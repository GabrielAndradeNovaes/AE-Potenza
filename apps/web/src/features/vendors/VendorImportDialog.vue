<script setup lang="ts">
import {
  mdiAlertCircleOutline,
  mdiCheckCircleOutline,
  mdiClose,
  mdiDownloadOutline,
  mdiFileDelimitedOutline,
  mdiUploadOutline,
} from '@mdi/js';
import type { VendorCsvImportReportDto } from '@potenza/shared';
import { onBeforeUnmount, ref, watch } from 'vue';
import { useDisplay } from 'vuetify';
import { ApiError } from '@/services/api-client';
import { downloadVendorTemplateCsvApi, importVendorsCsvApi } from '@/services/vendors.api';
import { useUiStore } from '@/stores/ui.store';

const props = defineProps<{
  modelValue: boolean;
}>();

const emit = defineEmits<{
  'update:modelValue': [value: boolean];
  imported: [];
}>();

const uiStore = useUiStore();
const { xs } = useDisplay();

watch(
  () => props.modelValue && xs.value,
  (locked) => {
    uiStore.setScrollLock('vendor-import-dialog', locked);
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  uiStore.setScrollLock('vendor-import-dialog', false);
});

const selectedFiles = ref<File[] | File | null>(null);
const importing = ref(false);
const downloadingTemplate = ref(false);
const errorMessage = ref<string | null>(null);
const report = ref<VendorCsvImportReportDto | null>(null);

watch(
  () => props.modelValue,
  (open) => {
    if (open) {
      selectedFiles.value = null;
      errorMessage.value = null;
      report.value = null;
    }
  },
);

async function handleDownloadTemplate(): Promise<void> {
  downloadingTemplate.value = true;
  errorMessage.value = null;
  try {
    await downloadVendorTemplateCsvApi();
  } catch (err: unknown) {
    errorMessage.value =
      err instanceof ApiError ? err.detail : 'Não foi possível baixar o modelo CSV.';
  } finally {
    downloadingTemplate.value = false;
  }
}

async function handleImport(): Promise<void> {
  errorMessage.value = null;
  report.value = null;

  const file = Array.isArray(selectedFiles.value) ? selectedFiles.value[0] : selectedFiles.value;
  if (!file) {
    errorMessage.value = 'Selecione um arquivo .csv para importar.';
    return;
  }

  importing.value = true;
  try {
    report.value = await importVendorsCsvApi(file);
    emit('imported');
  } catch (err: unknown) {
    errorMessage.value = err instanceof ApiError ? err.detail : 'Falha ao processar o arquivo CSV.';
  } finally {
    importing.value = false;
  }
}
</script>

<template>
  <v-dialog
    :model-value="modelValue"
    :fullscreen="xs"
    max-width="640"
    scrollable
    aria-labelledby="vendor-import-title"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <v-card>
      <div class="d-flex align-center justify-space-between px-6 py-4 border-b">
        <div class="d-flex align-center ga-3">
          <v-avatar color="primary" variant="tonal" size="38" rounded="md">
            <v-icon :icon="mdiFileDelimitedOutline" size="20" aria-hidden="true" />
          </v-avatar>
          <div>
            <h2 id="vendor-import-title" class="text-h6 font-weight-bold mb-0">
              Importação em Lote via CSV
            </h2>
            <p class="text-caption text-medium-emphasis mb-0">
              Aceita <code>Nome;Categoria;Chave Pix;Loja</code> ou formato simplificado
              <code>Nome;Chave Pix</code>.
            </p>
          </div>
        </div>
        <v-btn
          :icon="mdiClose"
          variant="text"
          size="small"
          aria-label="Fechar"
          @click="emit('update:modelValue', false)"
        />
      </div>

      <v-card-text class="pa-6 potenza-drawer-scroll">
        <div class="d-flex flex-wrap align-center justify-space-between ga-3 mb-4">
          <span class="text-body-2 text-medium-emphasis">
            Precisa do layout oficial? Baixe a planilha modelo pronta para Excel.
          </span>
          <v-btn
            variant="outlined"
            color="secondary"
            size="small"
            :prepend-icon="mdiDownloadOutline"
            :loading="downloadingTemplate"
            @click="handleDownloadTemplate"
          >
            Baixar Modelo CSV
          </v-btn>
        </div>

        <v-alert
          v-if="errorMessage"
          type="error"
          variant="tonal"
          :icon="mdiAlertCircleOutline"
          class="mb-4"
          role="alert"
        >
          {{ errorMessage }}
        </v-alert>

        <v-file-input
          v-model="selectedFiles"
          label="Selecionar arquivo .csv (máx. 2 MB)"
          accept=".csv,text/csv"
          :prepend-icon="mdiUploadOutline"
          variant="outlined"
          show-size
          :disabled="importing"
          class="mb-4"
        />

        <!-- Relatorio pos-importacao -->
        <div v-if="report" class="potenza-card pa-4" role="status" aria-live="polite">
          <div class="d-flex align-center ga-2 mb-3">
            <v-icon :icon="mdiCheckCircleOutline" color="success" size="20" aria-hidden="true" />
            <span class="text-subtitle-2 font-weight-bold">
              Resultado da Importação ({{ report.totalLines }} linha(s) analisadas)
            </span>
          </div>

          <div class="d-flex flex-wrap ga-2 mb-3">
            <v-chip color="success" variant="tonal" size="small" class="tabular-nums">
              Criados: {{ report.created }}
            </v-chip>
            <v-chip color="info" variant="tonal" size="small" class="tabular-nums">
              Atualizados: {{ report.updated }}
            </v-chip>
            <v-chip color="secondary" variant="tonal" size="small" class="tabular-nums">
              Inalterados: {{ report.skipped }}
            </v-chip>
            <v-chip
              :color="report.errors.length > 0 ? 'error' : 'secondary'"
              variant="tonal"
              size="small"
              class="tabular-nums"
            >
              Erros: {{ report.errors.length }}
            </v-chip>
          </div>

          <v-table v-if="report.errors.length > 0" density="compact" class="border rounded">
            <thead>
              <tr>
                <th scope="col" class="text-left">Linha</th>
                <th scope="col" class="text-left">Motivo</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="err in report.errors" :key="`${err.line}-${err.reason}`">
                <td class="font-weight-bold tabular-nums">{{ err.line }}</td>
                <td class="text-error text-caption">{{ err.reason }}</td>
              </tr>
            </tbody>
          </v-table>
        </div>
      </v-card-text>

      <v-divider />

      <div class="d-flex justify-end ga-2 px-6 py-4">
        <v-btn
          variant="outlined"
          color="secondary"
          :disabled="importing"
          @click="emit('update:modelValue', false)"
        >
          Fechar
        </v-btn>
        <v-btn
          color="primary"
          :prepend-icon="mdiUploadOutline"
          :loading="importing"
          class="potenza-touch-target"
          @click="handleImport"
        >
          Processar Importação
        </v-btn>
      </div>
    </v-card>
  </v-dialog>
</template>
