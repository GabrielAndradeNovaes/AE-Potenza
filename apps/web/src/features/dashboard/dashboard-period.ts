import { getCurrentMonthRangeInSaoPaulo, getTodayInSaoPaulo } from '@potenza/shared';

export type DashboardPeriodPreset = 'month' | 'first-half' | 'second-half' | 'custom';

const ISO_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Valida se uma string representa uma data calendario real no formato YYYY-MM-DD.
 */
export function isValidIsoCalendarDate(value: string): boolean {
  const match = ISO_DATE_REGEX.exec(value.trim());
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

export interface DashboardDateRangeValidation {
  valid: boolean;
  error: string | null;
}

/**
 * Valida o intervalo personalizado do Dashboard antes de disparar chamadas a API.
 * Bloqueia datas incompletas, datas inexistentes ou intervalo invertido (startDate > endDate).
 */
export function validateDashboardDateRange(
  startDate: string,
  endDate: string,
): DashboardDateRangeValidation {
  const start = startDate.trim();
  const end = endDate.trim();

  if (!start || !end) {
    return {
      valid: false,
      error: 'Informe a Data Inicial e a Data Final completas para consultar o periodo.',
    };
  }

  if (!isValidIsoCalendarDate(start) || !isValidIsoCalendarDate(end)) {
    return {
      valid: false,
      error: 'Informe datas validas no formato DD/MM/AAAA.',
    };
  }

  if (start > end) {
    return {
      valid: false,
      error: 'A Data Inicial nao pode ser posterior a Data Final.',
    };
  }

  return { valid: true, error: null };
}

/**
 * Calcula o intervalo [startDate, endDate] dos presets rapidos no fuso America/Sao_Paulo.
 */
export function getPresetDateRange(
  preset: Exclude<DashboardPeriodPreset, 'custom'>,
  referenceNow: Date = new Date(),
): { startDate: string; endDate: string } {
  const month = getCurrentMonthRangeInSaoPaulo(referenceNow);
  const ym = month.startDate.slice(0, 7);

  if (preset === 'month') {
    return month;
  }
  if (preset === 'first-half') {
    return {
      startDate: `${ym}-01`,
      endDate: `${ym}-15`,
    };
  }
  return {
    startDate: `${ym}-16`,
    endDate: month.endDate,
  };
}

/**
 * Intervalo padrao valido ao ativar "Personalizado" sem datas validas previas:
 * inicio do mes atual ate a data de hoje no fuso America/Sao_Paulo.
 */
export function getDefaultCustomDateRange(referenceNow: Date = new Date()): {
  startDate: string;
  endDate: string;
} {
  const month = getCurrentMonthRangeInSaoPaulo(referenceNow);
  const todaySp = getTodayInSaoPaulo(referenceNow);
  const endDate = todaySp >= month.startDate ? todaySp : month.endDate;
  return {
    startDate: month.startDate,
    endDate,
  };
}
