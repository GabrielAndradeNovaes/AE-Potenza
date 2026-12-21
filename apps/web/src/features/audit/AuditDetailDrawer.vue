<script setup lang="ts">
import {
  mdiCheckCircleOutline,
  mdiClose,
  mdiCodeJson,
  mdiContentCopy,
  mdiDelta,
  mdiMinusCircleOutline,
  mdiOpenInNew,
  mdiPlusCircleOutline,
  mdiShieldLockOutline,
} from '@mdi/js';
import { AuditEntity, type AuditLogItemDto } from '@potenza/shared';
import { computed, onUnmounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { useDisplay } from 'vuetify';
import { ROLE_META } from '@/config/navigation';
import { useUiStore } from '@/stores/ui.store';
import {
  type AuditDiffStatus,
  buildAuditDiffRows,
  formatAuditDateTimeBr,
  getAuditActionMeta,
  getAuditEntityMeta,
} from './audit.meta';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const props = defineProps<{
  item: AuditLogItemDto | null;
}>();

const emit = defineEmits<{
  close: [];
}>();

const { xs } = useDisplay();
const router = useRouter();
const uiStore = useUiStore();

const onlyChangedFields = ref(false);
const showRawJson = ref(false);

const isOpen = computed({
  get: () => props.item !== null,
  set: (val: boolean) => {
    if (!val) emit('close');
  },
});

function handleWindowKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && isOpen.value) {
    emit('close');
  }
}

// Trava de rolagem no html/body e fechamento por tecla Escape enquanto o drawer estiver aberto (WCAG/Mobile UX)
watch(
  isOpen,
  (open) => {
    uiStore.setScrollLock('audit-detail-drawer', open);
    if (typeof window !== 'undefined') {
      if (open) {
        window.addEventListener('keydown', handleWindowKeydown);
      } else {
        window.removeEventListener('keydown', handleWindowKeydown);
      }
    }
    if (open) {
      onlyChangedFields.value = false;
      showRawJson.value = false;
    }
  },
  { immediate: true },
);

onUnmounted(() => {
  uiStore.setScrollLock('audit-detail-drawer', false);
  if (typeof window !== 'undefined') {
    window.removeEventListener('keydown', handleWindowKeydown);
  }
});

const entityMeta = computed(() => (props.item ? getAuditEntityMeta(props.item.entity) : null));
const actionMeta = computed(() => (props.item ? getAuditActionMeta(props.item.action) : null));
const actorRoleMeta = computed(() =>
  props.item?.actorRole ? ROLE_META[props.item.actorRole] : null,
);

const canOpenServiceOrder = computed(() => {
  if (!props.item) return false;
  return props.item.entity === AuditEntity.ServiceOrder && UUID_REGEX.test(props.item.entityId);
});

const diffRows = computed(() => {
  if (!props.item) return [];
  return buildAuditDiffRows(props.item.beforeJson, props.item.afterJson);
});

const hasBeforeAndAfter = computed(
  () => props.item?.beforeJson !== null && props.item?.afterJson !== null,
);

const changedCount = computed(
  () => diffRows.value.filter((row) => row.status !== 'unchanged').length,
);

const visibleDiffRows = computed(() => {
  if (!onlyChangedFields.value) return diffRows.value;
  return diffRows.value.filter((row) => row.status !== 'unchanged');
});

const DIFF_STATUS_META: Record<
  AuditDiffStatus,
  { label: string; color: string; icon: string; rowClass: string }
> = {
  changed: {
    label: 'Alterado',
    color: 'warning',
    icon: mdiDelta,
    rowClass: 'audit-diff-row--changed',
  },
  added: {
    label: 'Adicionado',
    color: 'success',
    icon: mdiPlusCircleOutline,
    rowClass: 'audit-diff-row--added',
  },
  removed: {
    label: 'Removido',
    color: 'error',
    icon: mdiMinusCircleOutline,
    rowClass: 'audit-diff-row--removed',
  },
  unchanged: {
    label: 'Mantido',
    color: 'secondary',
    icon: mdiCheckCircleOutline,
    rowClass: '',
  },
};

function openServiceOrder(): void {
  if (!props.item || !canOpenServiceOrder.value) return;
  const targetId = props.item.entityId;
  emit('close');
  void router.push({ path: '/orders', query: { orderId: targetId } });
}

async function copyText(text: string, label: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    uiStore.notify(`${label} copiado para a area de transferencia.`, 'success');
  } catch {
    uiStore.notify(`Nao foi possivel copiar ${label.toLowerCase()}.`, 'warning');
  }
}

function formatJsonBlock(val: unknown): string {
  if (val === null || val === undefined) return 'null';
  return JSON.stringify(val, null, 2);
}
</script>

<template>
  <v-navigation-drawer
    v-model="isOpen"
    location="right"
    temporary
    :width="xs ? undefined : 640"
    class="potenza-audit-drawer"
    :class="{ 'potenza-audit-drawer--fullscreen': xs }"
    :role="isOpen ? 'dialog' : undefined"
    :aria-modal="isOpen ? 'true' : undefined"
    :aria-labelledby="isOpen ? 'audit-drawer-title' : undefined"
  >
    <div v-if="item && entityMeta && actionMeta" class="d-flex flex-column h-100">
      <!-- Cabecalho fixo do Drawer -->
      <div class="pa-4 pa-sm-5 border-b d-flex align-start justify-space-between ga-3">
        <div class="min-w-0">
          <div class="d-flex flex-wrap align-center ga-2 mb-1">
            <v-chip
              size="small"
              :color="actionMeta.color"
              :prepend-icon="actionMeta.icon"
              variant="tonal"
              class="font-weight-semibold"
            >
              {{ actionMeta.label }}
            </v-chip>
            <v-chip
              size="x-small"
              :color="entityMeta.color"
              :prepend-icon="entityMeta.icon"
              variant="outlined"
              class="font-weight-medium"
            >
              {{ entityMeta.label }}
            </v-chip>
          </div>
          <h2 id="audit-drawer-title" class="text-subtitle-1 font-weight-bold mb-1">
            Inspecao de Evento de Auditoria
          </h2>
          <div class="text-caption text-medium-emphasis tabular-nums">
            {{ formatAuditDateTimeBr(item.createdAt) }} (America/Sao_Paulo)
          </div>
        </div>

        <v-btn
          :icon="mdiClose"
          variant="text"
          size="small"
          class="potenza-touch-target"
          aria-label="Fechar painel de inspecao de auditoria"
          @click="emit('close')"
        />
      </div>

      <!-- Conteudo rolavel com overscroll-behavior: contain -->
      <div class="flex-grow-1 overflow-y-auto pa-4 pa-sm-5 potenza-drawer-scroll">
        <!-- Atalho para Ordem de Servico quando aplicavel -->
        <div
          v-if="canOpenServiceOrder"
          class="potenza-card pa-3 mb-4 d-flex flex-wrap align-center justify-space-between ga-2"
        >
          <div class="text-caption">
            <strong class="d-block text-body-2">Ordem de Servico vinculada</strong>
            <span class="text-medium-emphasis">
              Abra o painel completo da O.S. para consultar itens, historico e status atual.
            </span>
          </div>
          <v-btn
            color="primary"
            size="small"
            :append-icon="mdiOpenInNew"
            class="potenza-touch-target text-none"
            data-testid="audit-open-order-btn"
            @click="openServiceOrder"
          >
            Abrir O.S.
          </v-btn>
        </div>

        <!-- Resumo legivel -->
        <div class="potenza-card pa-4 mb-4">
          <div class="text-caption font-weight-bold text-medium-emphasis text-uppercase mb-1">
            Resumo do Evento
          </div>
          <p class="text-body-2 font-weight-medium mb-0">{{ item.summary }}</p>
        </div>

        <!-- Metadados completos -->
        <div class="potenza-card pa-4 mb-4">
          <h3 class="text-subtitle-2 font-weight-bold mb-3">Metadados &amp; Rastreabilidade</h3>
          <dl class="text-body-2 d-flex flex-column ga-2 mb-0">
            <div class="d-flex flex-wrap justify-space-between ga-2">
              <dt class="text-medium-emphasis">Autor</dt>
              <dd class="text-right mb-0">
                <div class="font-weight-semibold">{{ item.actorName || 'Sistema' }}</div>
                <div v-if="item.actorEmail" class="text-caption text-medium-emphasis">
                  {{ item.actorEmail }}
                </div>
              </dd>
            </div>

            <div class="d-flex flex-wrap justify-space-between align-center ga-2">
              <dt class="text-medium-emphasis">Perfil do Autor</dt>
              <dd class="mb-0">
                <v-chip
                  v-if="actorRoleMeta"
                  size="x-small"
                  :color="actorRoleMeta.color"
                  :prepend-icon="actorRoleMeta.icon"
                  variant="tonal"
                  class="font-weight-semibold"
                >
                  {{ actorRoleMeta.label }}
                </v-chip>
                <span v-else class="text-caption text-medium-emphasis">Sistema / Anonimo</span>
              </dd>
            </div>

            <div class="d-flex flex-wrap justify-space-between ga-2">
              <dt class="text-medium-emphasis">Unidade / Bandeira</dt>
              <dd class="text-right font-weight-medium mb-0">
                <template v-if="item.storeName">
                  {{ item.storeName }}
                  <span v-if="item.brandName" class="text-caption text-medium-emphasis">
                    ({{ item.brandName }})
                  </span>
                </template>
                <template v-else>Escopo Global (sem loja especifica)</template>
              </dd>
            </div>

            <div class="d-flex flex-wrap justify-space-between ga-2">
              <dt class="text-medium-emphasis">Entidade / Acao</dt>
              <dd class="text-right mb-0">
                <code class="potenza-inline-code">{{ item.entity }}</code>
                <span class="mx-1 text-medium-emphasis">/</span>
                <code class="potenza-inline-code">{{ item.action }}</code>
              </dd>
            </div>

            <div class="d-flex flex-wrap justify-space-between align-center ga-2">
              <dt class="text-medium-emphasis">ID do Registro</dt>
              <dd class="d-flex align-center ga-1 mb-0">
                <code class="potenza-inline-code tabular-nums">{{ item.entityId }}</code>
                <v-btn
                  :icon="mdiContentCopy"
                  variant="text"
                  size="x-small"
                  aria-label="Copiar ID do registro"
                  @click="copyText(item.entityId, 'ID do registro')"
                />
              </dd>
            </div>

            <div v-if="item.ipAddress" class="d-flex flex-wrap justify-space-between ga-2">
              <dt class="text-medium-emphasis">Endereco IP</dt>
              <dd class="tabular-nums mb-0">{{ item.ipAddress }}</dd>
            </div>

            <div v-if="item.correlationId" class="d-flex flex-wrap justify-space-between ga-2">
              <dt class="text-medium-emphasis">Correlation ID</dt>
              <dd class="mb-0">
                <code class="potenza-inline-code tabular-nums">{{ item.correlationId }}</code>
              </dd>
            </div>

            <div v-if="item.userAgent" class="pt-2 border-t">
              <dt class="text-caption text-medium-emphasis mb-1">Dispositivo / User-Agent</dt>
              <dd class="text-caption text-break mb-0">{{ item.userAgent }}</dd>
            </div>
          </dl>
        </div>

        <!-- Comparativo Antes vs. Depois -->
        <div class="potenza-card pa-4 mb-4">
          <div class="d-flex flex-wrap align-center justify-space-between ga-2 mb-3">
            <div>
              <h3 class="text-subtitle-2 font-weight-bold mb-0">
                Estado Anterior (Antes) vs. Estado Novo (Depois)
              </h3>
              <div class="text-caption text-medium-emphasis">
                {{ diffRows.length }} campo(s) auditado(s) · {{ changedCount }} alteracao(oes)
              </div>
            </div>

            <v-switch
              v-if="hasBeforeAndAfter && changedCount < diffRows.length"
              v-model="onlyChangedFields"
              label="Somente alterados"
              density="compact"
              color="primary"
              hide-details
            />
          </div>

          <div
            v-if="visibleDiffRows.length === 0"
            class="text-body-2 text-medium-emphasis py-4 text-center"
          >
            Nenhum snapshot estruturado (Antes/Depois) registrado neste evento.
          </div>

          <div v-else class="d-flex flex-column ga-2">
            <div
              v-for="row in visibleDiffRows"
              :key="row.key"
              class="audit-diff-item pa-3 rounded"
              :class="DIFF_STATUS_META[row.status].rowClass"
            >
              <div class="d-flex flex-wrap align-center justify-space-between ga-2 mb-2">
                <code class="font-weight-bold text-caption">{{ row.key }}</code>
                <v-chip
                  size="x-small"
                  :color="DIFF_STATUS_META[row.status].color"
                  :prepend-icon="DIFF_STATUS_META[row.status].icon"
                  variant="tonal"
                  class="font-weight-semibold"
                >
                  {{ DIFF_STATUS_META[row.status].label }}
                </v-chip>
              </div>

              <v-row dense>
                <v-col cols="12" sm="6">
                  <div class="text-caption font-weight-semibold text-medium-emphasis mb-1">
                    Antes
                  </div>
                  <pre class="audit-diff-value mb-0">{{ row.beforeValue }}</pre>
                </v-col>
                <v-col cols="12" sm="6">
                  <div class="text-caption font-weight-semibold text-medium-emphasis mb-1">
                    Depois
                  </div>
                  <pre class="audit-diff-value mb-0">{{ row.afterValue }}</pre>
                </v-col>
              </v-row>
            </div>
          </div>
        </div>

        <!-- Payload JSON bruto sanitizado (opcional para auditoria tecnica) -->
        <div class="potenza-card pa-4">
          <div class="d-flex align-center justify-space-between ga-2">
            <div class="d-flex align-center ga-2">
              <v-icon :icon="mdiCodeJson" size="18" color="secondary" aria-hidden="true" />
              <span class="text-subtitle-2 font-weight-bold">Payload JSON Sanitizado (LGPD)</span>
            </div>
            <v-btn
              size="small"
              variant="text"
              color="primary"
              class="text-none"
              @click="showRawJson = !showRawJson"
            >
              {{ showRawJson ? 'Ocultar JSON' : 'Exibir JSON' }}
            </v-btn>
          </div>

          <div v-if="showRawJson" class="mt-3 d-flex flex-column ga-3">
            <div>
              <div class="text-caption font-weight-semibold text-medium-emphasis mb-1">
                beforeJson
              </div>
              <pre class="audit-json-pre mb-0">{{ formatJsonBlock(item.beforeJson) }}</pre>
            </div>
            <div>
              <div class="text-caption font-weight-semibold text-medium-emphasis mb-1">
                afterJson
              </div>
              <pre class="audit-json-pre mb-0">{{ formatJsonBlock(item.afterJson) }}</pre>
            </div>
            <div v-if="item.metadataJson !== null">
              <div class="text-caption font-weight-semibold text-medium-emphasis mb-1">
                metadataJson
              </div>
              <pre class="audit-json-pre mb-0">{{ formatJsonBlock(item.metadataJson) }}</pre>
            </div>
          </div>

          <div
            class="mt-3 pt-2 border-t d-flex align-center ga-2 text-caption text-medium-emphasis"
          >
            <v-icon :icon="mdiShieldLockOutline" size="16" aria-hidden="true" />
            <span>
              Registro append-only imutavel. Senhas, hashes e segredos sao redigidos
              automaticamente.
            </span>
          </div>
        </div>
      </div>
    </div>
  </v-navigation-drawer>
</template>

<style scoped>
.potenza-audit-drawer--fullscreen {
  width: 100vw !important;
  max-width: 100vw !important;
}

.potenza-inline-code {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 0.78rem;
  padding: 2px 6px;
  border-radius: 4px;
  background-color: var(--potenza-surface-subtle);
  color: var(--potenza-text-primary);
  word-break: break-all;
}

.audit-diff-item {
  border: 1px solid var(--potenza-border);
  background-color: var(--potenza-surface);
}

.audit-diff-row--changed {
  border-color: var(--potenza-diff-changed-border);
  background-color: var(--potenza-diff-changed-bg);
}

.audit-diff-row--added {
  border-color: var(--potenza-diff-added-border);
  background-color: var(--potenza-diff-added-bg);
}

.audit-diff-row--removed {
  border-color: var(--potenza-diff-removed-border);
  background-color: var(--potenza-diff-removed-bg);
}

.audit-diff-value,
.audit-json-pre {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 0.78rem;
  line-height: 1.45;
  white-space: pre-wrap;
  word-break: break-word;
  padding: 8px 10px;
  border-radius: 6px;
  background-color: var(--potenza-surface-subtle);
  color: var(--potenza-text-primary);
  border: 1px solid var(--potenza-border);
  overflow-x: auto;
}
</style>
