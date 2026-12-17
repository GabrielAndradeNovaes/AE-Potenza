<script setup lang="ts">
import {
  mdiAlertOutline,
  mdiBellCheckOutline,
  mdiBellOffOutline,
  mdiBellRingOutline,
  mdiCellphoneArrowDown,
  mdiSendOutline,
} from '@mdi/js';
import { computed, onMounted, ref } from 'vue';
import { ApiError } from '@/services/api-client';
import {
  getVapidPublicKeyApi,
  registerPushSubscriptionApi,
  removePushSubscriptionApi,
  sendTestPushApi,
  urlBase64ToUint8Array,
} from '@/services/notifications.api';
import { useUiStore } from '@/stores/ui.store';

const uiStore = useUiStore();

const loadingState = ref(true);
const actionLoading = ref(false);
const testLoading = ref(false);
const vapidEnabled = ref(false);
const vapidPublicKey = ref<string | null>(null);
const subscribed = ref(false);
const permissionDenied = ref(false);
const supported = ref(false);
const iosNeedsHomeScreen = ref(false);

const statusLabel = computed(() => {
  if (!supported.value) return 'Navegador sem suporte a Web Push';
  if (iosNeedsHomeScreen.value) return 'Safari iOS requer instalacao na Tela de Inicio';
  if (!vapidEnabled.value) return 'Chaves VAPID nao configuradas no servidor';
  if (permissionDenied.value) return 'Permissao bloqueada nas configuracoes do navegador';
  if (subscribed.value) return 'Alertas Push (< 36h) ativos neste dispositivo';
  return 'Ative alertas Push para aprovar prazos < 36h mesmo fora da aba';
});

function detectIosNonStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent;
  const isIos = /iPad|iPhone|iPod/.test(ua);
  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone);
  return isIos && !isStandalone;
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
    iosNeedsHomeScreen.value = detectIosNonStandalone();
    supported.value =
      typeof window !== 'undefined' &&
      'serviceWorker' in navigator &&
      'PushManager' in window &&
      'Notification' in window;

    const vapid = await getVapidPublicKeyApi();
    vapidEnabled.value = vapid.enabled;
    vapidPublicKey.value = vapid.publicKey;

    if (!supported.value) return;

    permissionDenied.value = Notification.permission === 'denied';
    const reg = await navigator.serviceWorker.getRegistration();
    const existing = await reg?.pushManager.getSubscription();
    subscribed.value = Boolean(existing);

    // Sincroniza silenciosamente a subscription ativa do navegador com o backend
    // (evita dessincronizacao apos re-login ou reinicializacao do banco local)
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
  if (!vapidPublicKey.value) return;
  actionLoading.value = true;
  try {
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
      applicationServerKey: urlBase64ToUint8Array(vapidPublicKey.value),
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
    uiStore.notify('Alertas Push (< 36h) ativados com sucesso neste dispositivo.', 'success');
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
    if (res.sent > 0) {
      uiStore.notify(`Push de teste enviado para ${res.sent} dispositivo(s).`, 'success');
    } else {
      uiStore.notify('Nenhum dispositivo ativo encontrado para enviar o teste.', 'warning');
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
  void inspectState();
});
</script>

<template>
  <v-card v-if="!loadingState" class="pa-4 mb-5">
    <div class="d-flex flex-wrap align-center justify-space-between ga-3">
      <div class="d-flex align-center ga-3">
        <v-avatar
          :color="subscribed ? 'success' : iosNeedsHomeScreen ? 'warning' : 'primary'"
          variant="tonal"
          size="38"
          rounded="md"
        >
          <v-icon
            :icon="
              subscribed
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
          <div class="text-subtitle-2 font-weight-bold">Notificacoes Web Push (PWA)</div>
          <div class="text-caption text-medium-emphasis">{{ statusLabel }}</div>
        </div>
      </div>

      <div class="d-flex flex-wrap ga-2">
        <template v-if="supported && vapidEnabled && !iosNeedsHomeScreen && !permissionDenied">
          <v-btn
            v-if="!subscribed"
            color="primary"
            size="small"
            :prepend-icon="mdiBellRingOutline"
            :loading="actionLoading"
            class="potenza-touch-target"
            @click="enablePush"
          >
            Ativar Alertas Push (&lt; 36h)
          </v-btn>
          <template v-else>
            <v-btn
              variant="outlined"
              color="secondary"
              size="small"
              :prepend-icon="mdiSendOutline"
              :loading="testLoading"
              class="potenza-touch-target"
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
              class="potenza-touch-target"
              @click="disablePush"
            >
              Desativar
            </v-btn>
          </template>
        </template>
      </div>
    </div>

    <v-alert
      v-if="iosNeedsHomeScreen"
      type="info"
      variant="tonal"
      :icon="mdiAlertOutline"
      density="compact"
      class="mt-3"
    >
      No <strong>Safari iOS 16.4+</strong>, toque no botao <strong>Compartilhar</strong> e escolha
      <strong>"Adicionar a Tela de Inicio"</strong>. Em seguida, abra a plataforma pelo icone
      instalado para habilitar alertas Push em segundo plano.
    </v-alert>
  </v-card>
</template>
