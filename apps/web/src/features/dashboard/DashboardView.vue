<script setup lang="ts">
import {
  mdiAlertCircleOutline,
  mdiBellAlertOutline,
  mdiCalendarRange,
  mdiCashMultiple,
  mdiChartBar,
  mdiCheck,
  mdiCheckCircleOutline,
  mdiClockAlertOutline,
  mdiGiftOutline,
  mdiMinus,
  mdiOpenInNew,
  mdiRefresh,
  mdiShieldAlertOutline,
  mdiTableEye,
  mdiTrendingDown,
  mdiTrendingUp,
} from '@mdi/js';
import { formatCentsToBrl, parseDecimalToCents } from '@potenza/shared';
import { useQuery } from '@tanstack/vue-query';
import {
  BarElement,
  CategoryScale,
  type ChartData,
  Chart as ChartJS,
  type ChartOptions,
  Legend,
  LinearScale,
  Title,
  Tooltip,
} from 'chart.js';
import { computed, ref, watch } from 'vue';
import { Bar } from 'vue-chartjs';
import WebPushBanner from '@/features/notifications/WebPushBanner.vue';
import OrderDetailDrawer from '@/features/orders/OrderDetailDrawer.vue';
import { formatIsoDateBr } from '@/features/orders/order-status.meta';
import { ApiError } from '@/services/api-client';
import { getDashboardReportApi } from '@/services/reports.api';
import { useScopeStore } from '@/stores/scope.store';
import { useThemeStore } from '@/stores/theme.store';
import {
  type DashboardPeriodPreset,
  getDefaultCustomDateRange,
  getPresetDateRange,
  validateDashboardDateRange,
} from './dashboard-period';

ChartJS.register(CategoryScale, LinearScale, BarElement, Title, Tooltip, Legend);

type RevenueGrouping = 'brand' | 'store';

const PERIOD_PRESETS: Array<{ value: DashboardPeriodPreset; label: string }> = [
  { value: 'month', label: 'Mês Atual' },
  { value: 'first-half', label: '1ª Quinz.' },
  { value: 'second-half', label: '2ª Quinz.' },
  { value: 'custom', label: 'Personalizado' },
];

const scopeStore = useScopeStore();
const themeStore = useThemeStore();

const initialMonth = getPresetDateRange('month');
const periodPreset = ref<DashboardPeriodPreset>('month');
const draftStartDate = ref(initialMonth.startDate);
const draftEndDate = ref(initialMonth.endDate);
const appliedStartDate = ref(initialMonth.startDate);
const appliedEndDate = ref(initialMonth.endDate);
const revenueGrouping = ref<RevenueGrouping>('brand');
const showRevenueTable = ref(false);
const showCourtesyTable = ref(false);
const drawerOrderId = ref<string | null>(null);

const dateRangeValidation = computed(() =>
  validateDashboardDateRange(draftStartDate.value, draftEndDate.value),
);

function selectPeriodPreset(preset: DashboardPeriodPreset): void {
  periodPreset.value = preset;
  if (preset === 'custom') {
    if (!dateRangeValidation.value.valid) {
      const fallback = getDefaultCustomDateRange();
      draftStartDate.value = fallback.startDate;
      draftEndDate.value = fallback.endDate;
      appliedStartDate.value = fallback.startDate;
      appliedEndDate.value = fallback.endDate;
    }
    return;
  }

  const range = getPresetDateRange(preset);
  draftStartDate.value = range.startDate;
  draftEndDate.value = range.endDate;
  appliedStartDate.value = range.startDate;
  appliedEndDate.value = range.endDate;
}

// No modo Personalizado, aplica automaticamente assim que o intervalo for valido
// (sem disparar requisicoes invalidas 400/422 durante digitacao parcial ou data invertida).
watch([draftStartDate, draftEndDate], ([nextStart, nextEnd]) => {
  if (periodPreset.value !== 'custom') {
    return;
  }
  const check = validateDashboardDateRange(nextStart, nextEnd);
  if (check.valid) {
    appliedStartDate.value = nextStart.trim();
    appliedEndDate.value = nextEnd.trim();
  }
});

function applyCustomDateRange(): void {
  if (!dateRangeValidation.value.valid) {
    return;
  }
  const nextStart = draftStartDate.value.trim();
  const nextEnd = draftEndDate.value.trim();
  const changed = appliedStartDate.value !== nextStart || appliedEndDate.value !== nextEnd;
  appliedStartDate.value = nextStart;
  appliedEndDate.value = nextEnd;
  if (!changed) {
    void refetch();
  }
}

const queryFilters = computed(() => ({
  startDate: appliedStartDate.value,
  endDate: appliedEndDate.value,
  brandId: scopeStore.activeBrandIdFilter,
  storeId: scopeStore.activeStoreIdFilter,
}));

const isAppliedRangeValid = computed(
  () => validateDashboardDateRange(appliedStartDate.value, appliedEndDate.value).valid,
);

const {
  data: report,
  isLoading,
  isFetching,
  isError,
  error,
  refetch,
} = useQuery({
  queryKey: ['reports', 'dashboard', queryFilters],
  queryFn: () => getDashboardReportApi(queryFilters.value),
  enabled: isAppliedRangeValid,
});

function formatMoney(val: string | undefined): string {
  if (!val) return 'R$ 0,00';
  try {
    return formatCentsToBrl(parseDecimalToCents(val));
  } catch {
    return 'R$ 0,00';
  }
}

function toChartNumber(val: string): number {
  return parseDecimalToCents(val) / 100;
}

const errorMessage = computed(() => {
  if (!isError.value) return null;
  const err = error.value;
  return err instanceof ApiError ? err.detail : 'Não foi possível carregar o Dashboard Executivo.';
});

const revenueSeriesRows = computed(() => {
  if (!report.value) return [];
  if (revenueGrouping.value === 'brand') {
    return report.value.byBrand.map((item) => ({
      key: item.brandId,
      label: item.brandName,
      grossRevenue: item.grossRevenue,
      rcTotal: item.rcTotal,
      netProfit: item.netProfit,
      marginPct: item.marginPct,
      salesCount: item.salesCount,
      courtesyCount: item.courtesyCount,
    }));
  }
  return report.value.byStore.map((item) => ({
    key: item.storeId,
    label: item.storeName,
    grossRevenue: item.grossRevenue,
    rcTotal: item.rcTotal,
    netProfit: item.netProfit,
    marginPct: item.marginPct,
    salesCount: item.salesCount,
    courtesyCount: item.courtesyCount,
  }));
});

const chartThemeTokens = computed(() => {
  if (themeStore.isDark) {
    return {
      textColor: '#CBD5E1',
      legendColor: '#E2E8F0',
      gridColor: 'rgba(148, 163, 184, 0.16)',
      tooltipBg: '#0F172A',
      tooltipTitle: '#F8FAFC',
      tooltipBody: '#E2E8F0',
      tooltipBorder: '#334155',
      revenueBar: '#38BDF8',
      profitBar: '#FB923C',
      salesBar: '#60A5FA',
      courtesyBar: '#FB923C',
    };
  }
  return {
    textColor: '#475569',
    legendColor: '#334155',
    gridColor: '#E2E8F0',
    tooltipBg: '#0F172A',
    tooltipTitle: '#F8FAFC',
    tooltipBody: '#E2E8F0',
    tooltipBorder: '#334155',
    revenueBar: '#0F172A',
    profitBar: '#C2410C',
    salesBar: '#1E293B',
    courtesyBar: '#EA580C',
  };
});

const revenueChartData = computed<ChartData<'bar'>>(() => ({
  labels: revenueSeriesRows.value.map((r) => r.label),
  datasets: [
    {
      label: 'Faturamento Bruto (R$)',
      data: revenueSeriesRows.value.map((r) => toChartNumber(r.grossRevenue)),
      backgroundColor: chartThemeTokens.value.revenueBar,
      borderRadius: 4,
    },
    {
      label: 'Lucro Líquido (R$)',
      data: revenueSeriesRows.value.map((r) => toChartNumber(r.netProfit)),
      backgroundColor: chartThemeTokens.value.profitBar,
      borderRadius: 4,
    },
  ],
}));

const revenueChartOptions = computed<ChartOptions<'bar'>>(() => {
  const tokens = chartThemeTokens.value;
  return {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: {
        position: 'bottom',
        labels: { boxWidth: 12, usePointStyle: true, color: tokens.legendColor },
      },
      tooltip: {
        backgroundColor: tokens.tooltipBg,
        titleColor: tokens.tooltipTitle,
        bodyColor: tokens.tooltipBody,
        borderColor: tokens.tooltipBorder,
        borderWidth: 1,
        callbacks: {
          label: (ctx) => {
            const val = typeof ctx.parsed.y === 'number' ? ctx.parsed.y : 0;
            return `${ctx.dataset.label}: ${new Intl.NumberFormat('pt-BR', {
              style: 'currency',
              currency: 'BRL',
            }).format(val)}`;
          },
        },
      },
    },
    scales: {
      x: {
        ticks: { color: tokens.textColor },
        grid: { color: tokens.gridColor },
      },
      y: {
        beginAtZero: true,
        ticks: {
          color: tokens.textColor,
          callback: (value) =>
            new Intl.NumberFormat('pt-BR', {
              style: 'currency',
              currency: 'BRL',
              maximumFractionDigits: 0,
            }).format(Number(value)),
        },
        grid: { color: tokens.gridColor },
      },
    },
  };
});

const courtesyChartData = computed<ChartData<'bar'>>(() => {
  const rows = report.value?.byBrand ?? [];
  return {
    labels: rows.map((b) => b.brandName),
    datasets: [
      {
        label: 'O.S. Venda (Margem 30%)',
        data: rows.map((b) => b.salesCount),
        backgroundColor: chartThemeTokens.value.salesBar,
        borderRadius: 4,
      },
      {
        label: 'O.S. Cortesia (Margem 0%)',
        data: rows.map((b) => b.courtesyCount),
        backgroundColor: chartThemeTokens.value.courtesyBar,
        borderRadius: 4,
      },
    ],
  };
});

const courtesyChartOptions = computed<ChartOptions<'bar'>>(() => {
  const tokens = chartThemeTokens.value;
  return {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: {
        position: 'bottom',
        labels: { boxWidth: 12, usePointStyle: true, color: tokens.legendColor },
      },
      tooltip: {
        backgroundColor: tokens.tooltipBg,
        titleColor: tokens.tooltipTitle,
        bodyColor: tokens.tooltipBody,
        borderColor: tokens.tooltipBorder,
        borderWidth: 1,
      },
    },
    scales: {
      x: {
        stacked: true,
        ticks: { color: tokens.textColor },
        grid: { color: tokens.gridColor },
      },
      y: {
        stacked: true,
        beginAtZero: true,
        ticks: { precision: 0, color: tokens.textColor },
        grid: { color: tokens.gridColor },
      },
    },
  };
});

const deltaMeta = computed(() => {
  const delta = report.value?.kpis.previousPeriodDeltaPct;
  if (delta === null || delta === undefined) {
    return { text: 'Sem base anterior', color: 'secondary', icon: mdiMinus };
  }
  if (delta > 0) {
    return { text: `+${delta.toFixed(1)}% vs. anterior`, color: 'success', icon: mdiTrendingUp };
  }
  if (delta < 0) {
    return { text: `${delta.toFixed(1)}% vs. anterior`, color: 'error', icon: mdiTrendingDown };
  }
  return { text: '0.0% vs. anterior', color: 'secondary', icon: mdiMinus };
});

function formatHoursRemaining(hours: number, isOverdue: boolean): string {
  if (isOverdue) {
    return `Atrasada ${Math.abs(hours).toFixed(1)}h`;
  }
  return `Restam ${hours.toFixed(1)}h`;
}
</script>

<template>
  <section aria-labelledby="dashboard-heading">
    <div class="d-flex flex-wrap align-center justify-space-between ga-4 mb-5">
      <div>
        <h1 id="dashboard-heading" class="text-h5 font-weight-bold mb-1">Dashboard Executivo</h1>
        <p class="text-body-2 text-medium-emphasis mb-0">
          Indicadores financeiros e operacionais consolidados em tempo real (horário de Brasília).
        </p>
      </div>

      <div class="d-flex flex-wrap align-center ga-2">
        <v-btn
          variant="outlined"
          color="secondary"
          :prepend-icon="mdiRefresh"
          :loading="isFetching"
          class="potenza-touch-target"
          @click="refetch()"
        >
          Atualizar
        </v-btn>
      </div>
    </div>

    <WebPushBanner class="mb-5" />

    <!-- Filtros rapidos de periodo -->
    <v-card class="pa-3 pa-sm-4 mb-5">
      <div class="d-flex flex-wrap align-center justify-space-between ga-3">
        <div
          class="d-flex flex-wrap align-center ga-2"
          role="group"
          aria-label="Selecionar período rápido do dashboard"
        >
          <v-btn
            v-for="preset in PERIOD_PRESETS"
            :key="preset.value"
            size="small"
            :variant="periodPreset === preset.value ? 'flat' : 'outlined'"
            :color="periodPreset === preset.value ? 'primary' : 'secondary'"
            :aria-pressed="periodPreset === preset.value"
            :data-testid="`dashboard-preset-${preset.value}`"
            class="text-none potenza-touch-target"
            @click="selectPeriodPreset(preset.value)"
          >
            {{ preset.label }}
          </v-btn>
        </div>

        <div
          class="d-inline-flex align-center ga-2 text-caption text-medium-emphasis tabular-nums"
          data-testid="dashboard-active-period-label"
        >
          <v-icon :icon="mdiCalendarRange" size="16" aria-hidden="true" />
          <span>
            {{ formatIsoDateBr(appliedStartDate) }} a {{ formatIsoDateBr(appliedEndDate) }}
          </span>
        </div>
      </div>

      <!-- Painel dedicado do intervalo Personalizado -->
      <div
        v-if="periodPreset === 'custom'"
        class="mt-3 pt-3 border-t"
        data-testid="dashboard-custom-range-panel"
      >
        <v-row dense align="center">
          <v-col cols="12" sm="5" md="4">
            <v-text-field
              v-model="draftStartDate"
              type="date"
              label="Data Inicial"
              density="compact"
              variant="outlined"
              hide-details
              :error="!dateRangeValidation.valid"
              data-testid="dashboard-start-date"
            />
          </v-col>
          <v-col cols="12" sm="5" md="4">
            <v-text-field
              v-model="draftEndDate"
              type="date"
              label="Data Final"
              density="compact"
              variant="outlined"
              hide-details
              :error="!dateRangeValidation.valid"
              data-testid="dashboard-end-date"
            />
          </v-col>
          <v-col cols="12" sm="2" md="4" class="d-flex justify-sm-start">
            <v-btn
              color="primary"
              :prepend-icon="mdiCheck"
              :disabled="!dateRangeValidation.valid"
              :loading="isFetching"
              class="potenza-touch-target text-none w-100 w-sm-auto"
              data-testid="dashboard-custom-apply-btn"
              @click="applyCustomDateRange"
            >
              Aplicar
            </v-btn>
          </v-col>
        </v-row>

        <v-alert
          v-if="!dateRangeValidation.valid && dateRangeValidation.error"
          type="warning"
          variant="tonal"
          density="compact"
          :icon="mdiAlertCircleOutline"
          class="mt-3"
          role="alert"
          data-testid="dashboard-date-error"
        >
          {{ dateRangeValidation.error }}
        </v-alert>
      </div>
    </v-card>

    <v-alert v-if="errorMessage" type="error" variant="tonal" class="mb-5" role="alert">
      {{ errorMessage }}
    </v-alert>

    <!-- 5 Cartoes KPI Executivos -->
    <v-row v-if="isLoading" class="mb-4">
      <v-col v-for="n in 5" :key="n" cols="12" sm="6" lg="4" xl="2">
        <v-skeleton-loader type="article" class="potenza-card" />
      </v-col>
    </v-row>

    <v-row v-else-if="report" dense class="mb-5">
      <!-- KPI 1: Faturamento Bruto -->
      <v-col cols="6" sm="6" md="4" xl="2">
        <v-card class="pa-3 pa-sm-4 h-100">
          <div class="d-flex align-center justify-space-between mb-2">
            <span class="text-caption text-medium-emphasis font-weight-semibold">
              Faturamento Bruto
            </span>
            <v-icon :icon="mdiCashMultiple" size="18" color="secondary" aria-hidden="true" />
          </div>
          <div class="text-subtitle-1 text-sm-h6 font-weight-bold tabular-nums mb-2">
            {{ formatMoney(report.kpis.grossRevenue) }}
          </div>
          <v-chip
            size="x-small"
            :color="deltaMeta.color"
            :prepend-icon="deltaMeta.icon"
            variant="tonal"
            class="font-weight-semibold tabular-nums"
          >
            {{ deltaMeta.text }}
          </v-chip>
          <div class="text-caption text-medium-emphasis mt-2 tabular-nums">
            {{ report.kpis.totalOrders }} O.S. ativas
          </div>
        </v-card>
      </v-col>

      <!-- KPI 2: Valor RC -->
      <v-col cols="6" sm="6" md="4" xl="2">
        <v-card class="pa-3 pa-sm-4 h-100">
          <div class="d-flex align-center justify-space-between mb-2">
            <span class="text-caption text-medium-emphasis font-weight-semibold">Valor RC</span>
            <v-icon :icon="mdiChartBar" size="18" color="secondary" aria-hidden="true" />
          </div>
          <div class="text-subtitle-1 text-sm-h6 font-weight-bold tabular-nums mb-2">
            {{ formatMoney(report.kpis.rcTotal) }}
          </div>
          <div class="text-caption text-medium-emphasis tabular-nums">
            70% vendas ({{ report.kpis.salesCount }}) + 100% cortesias
          </div>
        </v-card>
      </v-col>

      <!-- KPI 3: Margem Liquida -->
      <v-col cols="6" sm="6" md="4" xl="3">
        <v-card class="pa-3 pa-sm-4 h-100">
          <div class="d-flex align-center justify-space-between mb-2">
            <span class="text-caption text-medium-emphasis font-weight-semibold">
              Margem Líquida
            </span>
            <v-icon :icon="mdiCheckCircleOutline" size="18" color="success" aria-hidden="true" />
          </div>
          <div class="text-subtitle-1 text-sm-h6 font-weight-bold text-success tabular-nums mb-2">
            {{ formatMoney(report.kpis.netProfit) }}
          </div>
          <v-chip
            size="x-small"
            color="success"
            variant="tonal"
            class="font-weight-semibold tabular-nums"
          >
            Margem: {{ report.kpis.marginPct }}%
          </v-chip>
        </v-card>
      </v-col>

      <!-- KPI 4: Impacto de Cortesias -->
      <v-col cols="6" sm="6" md="6" xl="3">
        <v-card class="pa-3 pa-sm-4 h-100">
          <div class="d-flex align-center justify-space-between mb-2">
            <span class="text-caption text-medium-emphasis font-weight-semibold"> Cortesias </span>
            <v-icon :icon="mdiGiftOutline" size="18" color="primary-accent" aria-hidden="true" />
          </div>
          <div class="text-subtitle-1 text-sm-h6 font-weight-bold tabular-nums mb-2">
            {{ formatMoney(report.kpis.courtesyRcTotal) }}
          </div>
          <v-chip
            size="x-small"
            :color="report.kpis.courtesyCount > 0 ? 'warning' : 'secondary'"
            variant="tonal"
            class="font-weight-semibold tabular-nums"
          >
            {{ report.kpis.courtesyCount }} O.S. ({{ report.kpis.courtesySharePct }}%)
          </v-chip>
          <div class="text-caption text-medium-emphasis mt-2">Custo absorvido (0%)</div>
        </v-card>
      </v-col>

      <!-- KPI 5: Alertas de SLA & Aprovacoes -->
      <v-col cols="12" sm="12" md="6" xl="2">
        <v-card class="pa-3 pa-sm-4 h-100">
          <div class="d-flex align-center justify-space-between mb-2">
            <span class="text-caption text-medium-emphasis font-weight-semibold">
              Alertas Operacionais
            </span>
            <v-icon
              :icon="mdiShieldAlertOutline"
              size="18"
              :color="report.kpis.criticalSlaCount > 0 ? 'error' : 'secondary'"
              aria-hidden="true"
            />
          </div>
          <div class="d-flex align-baseline ga-2 mb-2">
            <span class="text-h6 font-weight-bold tabular-nums">
              {{ report.kpis.criticalSlaCount }}
            </span>
            <span class="text-caption text-medium-emphasis">Prazo crítico (&lt; 2h)</span>
          </div>
          <div class="text-caption font-weight-semibold tabular-nums">
            {{ report.kpis.pendingApprovalsCount }} aprovação(ões) &lt; 36h pendente(s)
          </div>
        </v-card>
      </v-col>
    </v-row>

    <!-- Graficos Principais + Painel Lateral de Alertas -->
    <v-row v-if="report">
      <v-col cols="12" lg="8">
        <!-- Grafico 1: Faturamento vs Lucro Liquido -->
        <v-card class="pa-5 mb-5">
          <div class="d-flex flex-wrap align-center justify-space-between ga-3 mb-4">
            <div>
              <h2 class="text-subtitle-1 font-weight-bold">Faturamento vs. Lucro Líquido</h2>
              <p class="text-caption text-medium-emphasis mb-0">
                Comparativo financeiro consolidado de
                {{ formatIsoDateBr(report.period.startDate) }} a
                {{ formatIsoDateBr(report.period.endDate) }} (exclui O.S. canceladas).
              </p>
            </div>
            <div class="d-flex align-center ga-2">
              <v-btn-toggle
                v-model="revenueGrouping"
                mandatory
                density="compact"
                color="primary"
                variant="outlined"
                aria-label="Agrupar gráfico por bandeira ou loja"
              >
                <v-btn value="brand" size="small" class="text-none">Por Bandeira</v-btn>
                <v-btn value="store" size="small" class="text-none">Por Loja</v-btn>
              </v-btn-toggle>
              <v-btn
                size="small"
                variant="text"
                :prepend-icon="mdiTableEye"
                class="text-none"
                @click="showRevenueTable = !showRevenueTable"
              >
                {{ showRevenueTable ? 'Ocultar tabela' : 'Ver tabela' }}
              </v-btn>
            </div>
          </div>

          <div
            v-if="revenueSeriesRows.length === 0"
            class="text-body-2 text-medium-emphasis py-10 text-center"
          >
            Nenhuma O.S. ativa encontrada neste período e filtro.
          </div>
          <div v-else class="chart-container">
            <Bar
              :key="`rev-${themeStore.resolvedTheme}`"
              :data="revenueChartData"
              :options="revenueChartOptions"
              :aria-label="`Gráfico de barras comparando Faturamento Bruto e Lucro Líquido ${revenueGrouping === 'brand' ? 'por bandeira' : 'por loja'} com ${revenueSeriesRows.length} itens.`"
            />
          </div>

          <div v-if="showRevenueTable && revenueSeriesRows.length > 0" class="mt-4 overflow-x-auto">
            <v-table density="compact">
              <thead>
                <tr>
                  <th scope="col">{{ revenueGrouping === 'brand' ? 'Bandeira' : 'Loja' }}</th>
                  <th scope="col" class="text-right">Faturamento</th>
                  <th scope="col" class="text-right">Valor RC</th>
                  <th scope="col" class="text-right">Lucro Líquido</th>
                  <th scope="col" class="text-right">Margem</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in revenueSeriesRows" :key="row.key">
                  <td class="font-weight-medium">{{ row.label }}</td>
                  <td class="text-right tabular-nums">{{ formatMoney(row.grossRevenue) }}</td>
                  <td class="text-right tabular-nums">{{ formatMoney(row.rcTotal) }}</td>
                  <td class="text-right tabular-nums text-success font-weight-semibold">
                    {{ formatMoney(row.netProfit) }}
                  </td>
                  <td class="text-right tabular-nums">{{ row.marginPct }}%</td>
                </tr>
              </tbody>
            </v-table>
          </div>
        </v-card>

        <!-- Grafico 2: Venda vs Cortesia por Bandeira -->
        <v-card class="pa-5 mb-5">
          <div class="d-flex flex-wrap align-center justify-space-between ga-3 mb-4">
            <div>
              <h2 class="text-subtitle-1 font-weight-bold">Venda vs. Cortesia por Bandeira</h2>
              <p class="text-caption text-medium-emphasis mb-0">
                Monitoramento de impacto na margem por volume de cortesias (margem 0%).
              </p>
            </div>
            <v-btn
              size="small"
              variant="text"
              :prepend-icon="mdiTableEye"
              class="text-none"
              @click="showCourtesyTable = !showCourtesyTable"
            >
              {{ showCourtesyTable ? 'Ocultar tabela' : 'Ver tabela' }}
            </v-btn>
          </div>

          <div
            v-if="report.byBrand.length === 0"
            class="text-body-2 text-medium-emphasis py-10 text-center"
          >
            Sem dados de bandeiras para o período selecionado.
          </div>
          <div v-else class="chart-container">
            <Bar
              :key="`crt-${themeStore.resolvedTheme}`"
              :data="courtesyChartData"
              :options="courtesyChartOptions"
              :aria-label="`Gráfico de barras empilhadas comparando quantidade de O.S. de Venda e Cortesia em ${report.byBrand.length} bandeiras.`"
            />
          </div>

          <div v-if="showCourtesyTable && report.byBrand.length > 0" class="mt-4 overflow-x-auto">
            <v-table density="compact">
              <thead>
                <tr>
                  <th scope="col">Bandeira</th>
                  <th scope="col" class="text-right">Vendas</th>
                  <th scope="col" class="text-right">Cortesias</th>
                  <th scope="col" class="text-right">Margem Efetiva</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="brand in report.byBrand" :key="brand.brandId">
                  <td class="font-weight-medium">{{ brand.brandName }}</td>
                  <td class="text-right tabular-nums">{{ brand.salesCount }}</td>
                  <td class="text-right tabular-nums">{{ brand.courtesyCount }}</td>
                  <td class="text-right tabular-nums">{{ brand.marginPct }}%</td>
                </tr>
              </tbody>
            </v-table>
          </div>
        </v-card>

        <!-- Rankings Top 5 Servicos e Top 5 Vendedores AC -->
        <v-row>
          <v-col cols="12" md="6">
            <v-card class="pa-5 h-100">
              <h2 class="text-subtitle-1 font-weight-bold mb-3">Top 5 Serviços no Período</h2>
              <div v-if="report.topServices.length === 0" class="text-body-2 text-medium-emphasis">
                Nenhum serviço registrado no período.
              </div>
              <v-list v-else density="compact" class="pa-0">
                <v-list-item
                  v-for="svc in report.topServices"
                  :key="svc.serviceId"
                  class="px-0 border-b"
                >
                  <v-list-item-title class="text-body-2 font-weight-medium">
                    {{ svc.serviceName }}
                  </v-list-item-title>
                  <v-list-item-subtitle class="text-caption tabular-nums">
                    {{ svc.serviceCode }} · {{ svc.category }} · {{ svc.quantity }} un.
                  </v-list-item-subtitle>
                  <template #append>
                    <span class="text-body-2 font-weight-bold tabular-nums">
                      {{ formatMoney(svc.grossRevenue) }}
                    </span>
                  </template>
                </v-list-item>
              </v-list>
            </v-card>
          </v-col>

          <v-col cols="12" md="6">
            <v-card class="pa-5 h-100">
              <h2 class="text-subtitle-1 font-weight-bold mb-3">Top 5 Vendedores AC</h2>
              <div v-if="report.topSellers.length === 0" class="text-body-2 text-medium-emphasis">
                Nenhum vendedor AC vinculado no período.
              </div>
              <v-list v-else density="compact" class="pa-0">
                <v-list-item
                  v-for="seller in report.topSellers"
                  :key="seller.vendorId"
                  class="px-0 border-b"
                >
                  <v-list-item-title class="text-body-2 font-weight-medium">
                    {{ seller.vendorName }}
                  </v-list-item-title>
                  <v-list-item-subtitle class="text-caption tabular-nums">
                    {{ seller.ordersCount }} O.S. no período
                  </v-list-item-subtitle>
                  <template #append>
                    <span class="text-body-2 font-weight-bold tabular-nums">
                      {{ formatMoney(seller.grossRevenue) }}
                    </span>
                  </template>
                </v-list-item>
              </v-list>
            </v-card>
          </v-col>
        </v-row>
      </v-col>

      <!-- Painel Lateral: Pendencias < 36h e Prazo Critico -->
      <v-col cols="12" lg="4">
        <v-card class="pa-5 mb-5">
          <div class="d-flex align-center justify-space-between mb-3">
            <div class="d-flex align-center ga-2">
              <v-icon
                :icon="mdiBellAlertOutline"
                size="20"
                color="primary-accent"
                aria-hidden="true"
              />
              <h2 class="text-subtitle-1 font-weight-bold">Aprovações Pendentes (&lt; 36h)</h2>
            </div>
            <v-btn
              to="/approvals"
              size="small"
              variant="text"
              color="primary"
              :append-icon="mdiOpenInNew"
              class="text-none"
            >
              Ver todas
            </v-btn>
          </div>

          <div
            v-if="report.pendingApprovals.length === 0"
            class="text-body-2 text-medium-emphasis py-4"
          >
            Nenhuma aprovação urgente pendente para o filtro selecionado.
          </div>
          <v-list v-else density="comfortable" role="none" class="pa-0">
            <v-list-item
              v-for="item in report.pendingApprovals"
              :key="item.approvalId"
              :to="`/approvals?orderId=${item.orderId}`"
              class="px-2 rounded mb-2 border"
            >
              <v-list-item-title class="text-body-2 font-weight-semibold">
                O.S. #{{ item.orderNumber }} · {{ item.vehicleModel }}
              </v-list-item-title>
              <v-list-item-subtitle class="text-caption">
                {{ item.storeName }} · Entrega {{ formatIsoDateBr(item.deliveryDate) }}
                {{ item.deliveryTime }}
              </v-list-item-subtitle>
              <template #append>
                <v-chip
                  size="x-small"
                  color="warning"
                  :prepend-icon="mdiClockAlertOutline"
                  variant="tonal"
                  class="font-weight-semibold tabular-nums"
                >
                  {{ item.hoursToDelivery }}h
                </v-chip>
              </template>
            </v-list-item>
          </v-list>
        </v-card>

        <v-card class="pa-5">
          <div class="d-flex align-center ga-2 mb-3">
            <v-icon :icon="mdiAlertCircleOutline" size="20" color="error" aria-hidden="true" />
            <h2 class="text-subtitle-1 font-weight-bold">Veículos com Prazo Crítico</h2>
          </div>

          <div
            v-if="report.criticalSlaOrders.length === 0"
            class="text-body-2 text-medium-emphasis py-4"
          >
            Nenhum veículo atrasado ou com entrega em menos de 2 horas.
          </div>
          <v-list v-else density="comfortable" class="pa-0">
            <v-list-item
              v-for="item in report.criticalSlaOrders"
              :key="item.orderId"
              class="px-2 rounded mb-2 border cursor-pointer"
              @click="drawerOrderId = item.orderId"
            >
              <v-list-item-title class="text-body-2 font-weight-semibold">
                O.S. #{{ item.orderNumber }} · {{ item.vehicleModel }}
              </v-list-item-title>
              <v-list-item-subtitle class="text-caption">
                {{ item.storeName }} · {{ item.serviceCategory }} ·
                {{ formatIsoDateBr(item.deliveryDate) }} {{ item.deliveryTime }}
              </v-list-item-subtitle>
              <template #append>
                <v-chip
                  size="x-small"
                  color="error"
                  :prepend-icon="mdiAlertCircleOutline"
                  variant="tonal"
                  class="font-weight-semibold tabular-nums"
                >
                  {{ formatHoursRemaining(item.hoursRemaining, item.isOverdue) }}
                </v-chip>
              </template>
            </v-list-item>
          </v-list>
        </v-card>
      </v-col>
    </v-row>

    <OrderDetailDrawer
      :order-id="drawerOrderId"
      @close="drawerOrderId = null"
      @select-order="drawerOrderId = $event"
    />
  </section>
</template>

<style scoped>
.chart-container {
  position: relative;
  height: 240px;
  width: 100%;
}

@media (min-width: 600px) {
  .chart-container {
    height: 290px;
  }
}
</style>
