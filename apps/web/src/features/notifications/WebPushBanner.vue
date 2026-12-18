<script setup lang="ts">
import {
  mdiBellCheckOutline,
  mdiBellOffOutline,
  mdiBellRingOutline,
  mdiCellphoneArrowDown,
  mdiChevronDown,
  mdiChevronUp,
  mdiDownloadOutline,
  mdiExportVariant,
  mdiLockAlertOutline,
  mdiPlusBoxOutline,
  mdiSendOutline,
} from '@mdi/js';
import { UserRole } from '@potenza/shared';
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { ApiError } from '@/services/api-client';
import {
  getVapidPublicKeyApi,
  registerPushSubscriptionApi,
  removePushSubscriptionApi,
  sendTestPushApi,
  urlBase64ToUint8Array,
} from '@/services/notifications.api';
import { useAuthStore } from '@/stores/auth.store';
import { useUiStore } from '@/stores/ui.store';

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const props = withDefaults(
  defineProps<{
    compact?: boolean;
  }>(),
  { compact: false },
);

const authStore = useAuthStore();
const uiStore = useUiStore();

const isVendedor = computed(() => authStore.user?.role === UserRole.VENDEDOR);
const collapsed = ref(false);

const loadingState = ref(true);
const actionLoading = ref(false);
const testLoading = ref(false);
const installLoading = ref(false);
const vapidEnabled = ref(false);
const vapidPublicKey = ref<string | null>(null);
const subscribed = ref(false);
const permissionDenied = ref(false);
const supported = ref(false);
const isInsecureContext = ref(false);
const isStandalone = ref(false);
const iosNeedsHomeScreen = ref(false);
const deferredInstallPrompt = ref<BeforeInstallPromptEvent | null>(null);

const canShowInstallButton = computed(
  () => Boolean(deferredInstallPrompt.value) && !isStandalone.value && !iosNeedsHomeScreen.value,
);

const activateButtonLabel = computed(() =>
  isVendedor.value
    ? 'Ativar Alertas Push (Aprovacoes & Carro Pronto)'
    : 'Ativar Alertas Push (< 36h)',
);

const bannerTitle = computed(() =>
  isVendedor.value ? 'Alertas Push (Aprovacoes & Carro Pronto)' : 'Notificacoes Web Push (PWA)',
);

const statusLabel = computed(() => {
  if (isInsecureContext.value) return 'Acesso via HTTPS obrigatorio para Web Push no celular';
  if (iosNeedsHomeScreen.value) return 'Safari iOS requer instalacao na Tela de Inicio';
  if (!supported.value) return 'Navegador sem suporte a Web Push';
  if (!vapidEnabled.value) return 'Chaves VAPID nao configuradas no servidor';
  if (permissionDenied.value) return 'Permissao bloqueada nas configuracoes do navegador';
  if (subscribed.value) {
    return isVendedor.value
      ? 'Alertas Push (Aprovacoes & Carro Pronto) ativos neste dispositivo'
      : 'Alertas Push (< 36h) ativos neste dispositivo';
  }
  return isVendedor.value
    ? 'Receba aviso no celular ou PC quando o gestor decidir prazos < 36h ou a oficina concluir o veiculo'
    : 'Ative alertas Push para aprovar prazos < 36h mesmo com a tela bloqueada';
});

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone)
  );
}

function detectIosDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent;
  const isClassicIos = /iPad|iPhone|iPod/.test(ua);
  const isIpadOsDesktopUa =
    window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1;
  return isClassicIos || isIpadOsDesktopUa;
}

function handleBeforeInstallPrompt(event: Event): void {
  event.preventDefault();
  deferredInstallPrompt.value = event as BeforeInstallPromptEvent;
}

function handleAppInstalled(): void {
  deferredInstallPrompt.value = null;
  isStandalone.value = true;
  uiStore.notify('App AE Potenza instalado na tela inicial com sucesso.', 'success');
}

async function installApp(): Promise<void> {
  if (!deferredInstallPrompt.value) return;
  installLoading.value = true;
  try {
    await deferredInstallPrompt.value.prompt();
    const choice = await deferredInstallPrompt.value.userChoice;
    if (choice.outcome === 'accepted') {
      deferredInstallPrompt.value = null;
    }
  } catch {
    uiStore.notify('Nao foi possivel iniciar a instalacao do aplicativo.', 'warning');
  } finally {
    installLoading.value = false;
  }
}

async function waitForServiceWorkerReady(timeoutMs = 8000): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration();
  if (existing?.active) {
    return existing;
  }

  return new Promise<ServiceWorkerRegistration>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(
        new Error(
          'Service Worker PWA ainda nao esta ativo. Recarregue a pagina (F5) e tente novamente.',
        ),
      );
    }, timeoutMs);

    void navigator.serviceWorker.ready.then(
      (reg) => {
        window.clearTimeout(timer);
        resolve(reg);
      },
      (err: unknown) => {
        window.clearTimeout(timer);
        reject(err instanceof Error ? err : new Error('Service Worker indisponivel.'));
      },
    );
  });
}

async function inspectState(): Promise<void> {
  loadingState.value = true;
  try {
    isInsecureContext.value = typeof window !== 'undefined' && !window.isSecureContext;
    isStandalone.value = detectStandalone();
    iosNeedsHomeScreen.value = detectIosDevice() && !isStandalone.value;

    supported.value =
      typeof window !== 'undefined' &&
      !isInsecureContext.value &&
      'serviceWorker' in navigator &&
      'PushManager' in window &&
      'Notification' in window;

    // Prefetch obrigatorio da chave publica VAPID na montagem para que o clique no iOS
    // possa chamar Notification.requestPermission() diretamente dentro do gesto de toque.
    const vapid = await getVapidPublicKeyApi();
    vapidEnabled.value = vapid.enabled;
    vapidPublicKey.value = vapid.publicKey;

    if (!supported.value) return;

    permissionDenied.value = Notification.permission === 'denied';
    const reg = await navigator.serviceWorker.getRegistration();
    const existing = await reg?.pushManager.getSubscription();
    subscribed.value = Boolean(existing);
    if (props.compact && subscribed.value) {
      collapsed.value = true;
    }

    // Sincroniza silenciosamente a subscription ativa do navegador com o backend
    // mantendo suporte multi-dispositivo (Notebook + Android + iPhone)
    if (existing && vapid.enabled && Notification.permission === 'granted') {
      const json = existing.toJSON();
      if (json.endpoint && json.keys?.p256dh && json.keys?.auth) {
        await registerPushSubscriptionApi({
          endpoint: json.endpoint,
          p256dh: json.keys.p256dh,
          auth: json.keys.auth,
          userAgent: navigator.userAgent,
        }).catch(() => undefined);
      }
    }
  } catch {
    vapidEnabled.value = false;
  } finally {
    loadingState.value = false;
  }
}

async function enablePush(): Promise<void> {
  const publicKey = vapidPublicKey.value;
  if (!publicKey || isInsecureContext.value) return;

  actionLoading.value = true;
  try {
    // REGRA CRITICA SAFARI iOS 16.4+: Notification.requestPermission() DEVE ser a primeira
    // chamada direta do gesto de toque, antes de qualquer await de rede ou Service Worker.
    const permission = await Notification.requestPermission();
    permissionDenied.value = permission === 'denied';
    if (permission !== 'granted') {
      uiStore.notify('Permissao de notificacao nao concedida pelo navegador.', 'warning');
      return;
    }

    const registration = await waitForServiceWorkerReady();
    const existingSub = await registration.pushManager.getSubscription();
    if (existingSub) {
      await existingSub.unsubscribe().catch(() => undefined);
    }

    const subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey),
    });

    const json = subscription.toJSON();
    const p256dh = json.keys?.p256dh;
    const auth = json.keys?.auth;
    if (!json.endpoint || !p256dh || !auth) {
      throw new Error('Subscription incompleta retornada pelo navegador.');
    }

    await registerPushSubscriptionApi({
      endpoint: json.endpoint,
      p256dh,
      auth,
      userAgent: navigator.userAgent,
    });

    subscribed.value = true;
    uiStore.notify(
      isVendedor.value
        ? 'Alertas Push (Aprovacoes & Carro Pronto) ativados com sucesso neste dispositivo.'
        : 'Alertas Push (< 36h) ativados com sucesso neste dispositivo.',
      'success',
    );
  } catch (err: unknown) {
    uiStore.notify(
      err instanceof ApiError
        ? err.detail
        : err instanceof Error
          ? err.message
          : 'Nao foi possivel ativar alertas Push.',
      'error',
    );
  } finally {
    actionLoading.value = false;
  }
}

async function disablePush(): Promise<void> {
  actionLoading.value = true;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const existing = await reg?.pushManager.getSubscription();
    if (existing) {
      await removePushSubscriptionApi({ endpoint: existing.endpoint });
      await existing.unsubscribe();
    } else {
      await removePushSubscriptionApi();
    }
    subscribed.value = false;
    uiStore.notify('Alertas Push desativados neste dispositivo.', 'info');
  } catch (err: unknown) {
    uiStore.notify(
      err instanceof ApiError ? err.detail : 'Nao foi possivel desativar alertas Push.',
      'error',
    );
  } finally {
    actionLoading.value = false;
  }
}

async function sendTest(): Promise<void> {
  testLoading.value = true;
  try {
    const res = await sendTestPushApi();
    if (!res.enabled) {
      uiStore.notify('VAPID nao configurado no ambiente do servidor.', 'warning');
      return;
    }
    if (res.subscriptionsFound === 0) {
      uiStore.notify('Nenhum dispositivo ativo encontrado para enviar o teste.', 'warning');
      return;
    }
    if (res.sentCount > 0) {
      const failedSuffix = res.failedCount > 0 ? ` (${res.failedCount} falha(s))` : '';
      uiStore.notify(
        `Push de teste enviado para ${res.sentCount} de ${res.subscriptionsFound} dispositivo(s)${failedSuffix}.`,
        res.failedCount > 0 ? 'warning' : 'success',
      );
    } else {
      uiStore.notify(
        `Falha ao entregar o teste nos ${res.subscriptionsFound} dispositivo(s) registrado(s).`,
        'error',
      );
    }
  } catch (err: unknown) {
    uiStore.notify(
      err instanceof ApiError ? err.detail : 'Falha ao enviar Push de teste.',
      'error',
    );
  } finally {
    testLoading.value = false;
  }
}

onMounted(() => {
  if (typeof window !== 'undefined') {
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);
  }
  void inspectState();
});

onUnmounted(() => {
  if (typeof window !== 'undefined') {
    window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.removeEventListener('appinstalled', handleAppInstalled);
  }
});
</script>

<template>
  <v-card v-if="!loadingState" :class="compact ? 'pa-3 px-4 mb-4' : 'pa-4 mb-5'">
    <div class="d-flex flex-wrap align-center justify-space-between ga-3">
      <div class="d-flex align-center ga-3">
        <v-avatar
          :color="
            isInsecureContext
              ? 'error'
              : subscribed
                ? 'success'
                : iosNeedsHomeScreen
                  ? 'warning'
                  : 'primary'
          "
          variant="tonal"
          :size="compact ? 34 : 38"
          rounded="md"
        >
          <v-icon
            :icon="
              isInsecureContext
                ? mdiLockAlertOutline
                : subscribed
                  ? mdiBellCheckOutline
                  : iosNeedsHomeScreen
                    ? mdiCellphoneArrowDown
                    : mdiBellRingOutline
            "
            size="20"
            aria-hidden="true"
          />
        </v-avatar>
        <div>
          <div class="text-subtitle-2 font-weight-bold">{{ bannerTitle }}</div>
          <div class="text-caption text-medium-emphasis">{{ statusLabel }}</div>
        </div>
      </div>

      <div class="d-flex flex-wrap align-center ga-2">
        <v-btn
          v-if="compact"
          variant="text"
          color="secondary"
          size="small"
          :icon="collapsed ? mdiChevronDown : mdiChevronUp"
          :aria-label="
            collapsed ? 'Expandir controles de alerta Push' : 'Recolher controles de alerta Push'
          "
          class="potenza-touch-target"
          @click="collapsed = !collapsed"
        />

        <template v-if="!compact || !collapsed">
          <v-btn
            v-if="canShowInstallButton"
            variant="outlined"
            color="primary"
            size="small"
            :prepend-icon="mdiDownloadOutline"
            :loading="installLoading"
            class="potenza-touch-target text-none"
            @click="installApp"
          >
            Instalar App
          </v-btn>

          <template
            v-if="
              !isInsecureContext &&
              supported &&
              vapidEnabled &&
              !iosNeedsHomeScreen &&
              !permissionDenied
            "
          >
            <v-btn
              v-if="!subscribed"
              color="primary"
              size="small"
              :prepend-icon="mdiBellRingOutline"
              :loading="actionLoading"
              class="potenza-touch-target text-none"
              @click="enablePush"
            >
              {{ activateButtonLabel }}
            </v-btn>
            <template v-else>
              <v-btn
                variant="outlined"
                color="secondary"
                size="small"
                :prepend-icon="mdiSendOutline"
                :loading="testLoading"
                class="potenza-touch-target text-none"
                @click="sendTest"
              >
                Enviar Push de Teste
              </v-btn>
              <v-btn
                variant="text"
                color="error"
                size="small"
                :prepend-icon="mdiBellOffOutline"
                :loading="actionLoading"
                class="potenza-touch-target text-none"
                @click="disablePush"
              >
                Desativar
              </v-btn>
            </template>
          </template>
        </template>
      </div>
    </div>

    <!-- Aviso de contexto inseguro (ex.: celular via HTTP 192.168.x.x) -->
    <v-alert
      v-if="(!compact || !collapsed) && isInsecureContext"
      type="warning"
      variant="tonal"
      :icon="mdiLockAlertOutline"
      density="compact"
      class="mt-3"
      role="status"
    >
      <strong>Conexao HTTPS obrigatoria no celular:</strong> navegadores mobile bloqueiam Web Push e
      instalacao PWA em enderecos HTTP de rede local (como <code>http://192.168.x.x</code>). Acesse
      a plataforma por um endereco <strong>HTTPS</strong> (ex.: dominio de producao ou tunel HTTPS).
    </v-alert>

    <!-- Guia objetivo de 3 passos para Safari iOS 16.4+ fora da Tela de Inicio -->
    <div
      v-else-if="(!compact || !collapsed) && iosNeedsHomeScreen"
      class="ios-install-card mt-3 pa-3 rounded"
      role="region"
      aria-label="Instrucoes de instalacao PWA no iPhone e iPad"
    >
      <div class="text-caption font-weight-bold mb-2">
        Como ativar alertas Push no iPhone / iPad (iOS 16.4+):
      </div>
      <ol class="ios-steps-list text-caption mb-0">
        <li>
          <v-icon :icon="mdiExportVariant" size="15" class="mr-1" aria-hidden="true" />
          Toque no icone <strong>Compartilhar</strong> na barra do Safari;
        </li>
        <li>
          <v-icon :icon="mdiPlusBoxOutline" size="15" class="mr-1" aria-hidden="true" />
          Selecione <strong>Adicionar a Tela de Inicio</strong>;
        </li>
        <li>
          <v-icon :icon="mdiCellphoneArrowDown" size="15" class="mr-1" aria-hidden="true" />
          Abra o app pelo icone <strong>AE Potenza</strong> criado na tela inicial e toque em
          <strong>{{ activateButtonLabel }}</strong>.
        </li>
      </ol>
    </div>
  </v-card>
</template>

<style scoped>
.ios-install-card {
  background-color: var(--potenza-surface-subtle);
  border: 1px solid var(--potenza-border);
}

.ios-steps-list {
  padding-left: 1.25rem;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
</style>
