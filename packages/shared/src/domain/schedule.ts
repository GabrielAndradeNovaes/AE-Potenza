import { MIN_DELIVERY_HOUR, POTENZA_TIMEZONE, URGENCY_THRESHOLD_HOURS } from '../constants/domain';

const DATE_ISO_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const TIME_HHMM_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;

export type ScheduleValidationErrorCode =
  | 'ORDER_INVALID_DATE_FORMAT'
  | 'ORDER_INVALID_TIME_FORMAT'
  | 'ORDER_PAST_SERVICE_DATE'
  | 'ORDER_DELIVERY_BEFORE_SERVICE'
  | 'ORDER_DELIVERY_TIME_BEFORE_0800';

export interface ScheduleValidationResult {
  valid: boolean;
  errorCode?: ScheduleValidationErrorCode;
  hoursToDelivery?: number;
  isUrgent?: boolean;
}

/**
 * Retorna a data calendario atual (YYYY-MM-DD) no fuso oficial America/Sao_Paulo.
 */
export function getTodayInSaoPaulo(referenceNow: Date = new Date()): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: POTENZA_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(referenceNow);
}

/**
 * Converte uma data (YYYY-MM-DD) e horario (HH:mm) no fuso America/Sao_Paulo (UTC-03:00)
 * para timestamp em milissegundos UTC.
 */
export function parseSaoPauloDateTimeToUtcMs(dateIso: string, timeHhmm: string): number {
  if (!DATE_ISO_REGEX.test(dateIso)) {
    throw new Error(`Formato de data invalido: ${dateIso}`);
  }
  if (!TIME_HHMM_REGEX.test(timeHhmm)) {
    throw new Error(`Formato de horario invalido: ${timeHhmm}`);
  }
  // America/Sao_Paulo opera em UTC-03:00 (horario de verao suspenso no Brasil desde 2019).
  const ms = Date.parse(`${dateIso}T${timeHhmm}:00-03:00`);
  if (Number.isNaN(ms)) {
    throw new Error(`Data/hora invalida: ${dateIso} ${timeHhmm}`);
  }
  return ms;
}

/**
 * Valida todas as travas temporais da O.S. em America/Sao_Paulo:
 * 1. serviceDate >= hoje (America/Sao_Paulo)
 * 2. deliveryDate >= serviceDate
 * 3. deliveryTime >= 08:00
 * 4. Calcula intervalo em horas e sinaliza urgencia (< 36h)
 */
export function validateOrderSchedule(params: {
  serviceDate: string;
  serviceTime?: string;
  deliveryDate: string;
  deliveryTime: string;
  referenceNow?: Date;
}): ScheduleValidationResult {
  const {
    serviceDate,
    serviceTime = '08:00',
    deliveryDate,
    deliveryTime,
    referenceNow = new Date(),
  } = params;

  if (!DATE_ISO_REGEX.test(serviceDate) || !DATE_ISO_REGEX.test(deliveryDate)) {
    return { valid: false, errorCode: 'ORDER_INVALID_DATE_FORMAT' };
  }

  const timeMatch = TIME_HHMM_REGEX.exec(deliveryTime);
  if (!timeMatch || !TIME_HHMM_REGEX.test(serviceTime)) {
    return { valid: false, errorCode: 'ORDER_INVALID_TIME_FORMAT' };
  }

  const todaySp = getTodayInSaoPaulo(referenceNow);
  if (serviceDate < todaySp) {
    return { valid: false, errorCode: 'ORDER_PAST_SERVICE_DATE' };
  }

  if (deliveryDate < serviceDate) {
    return { valid: false, errorCode: 'ORDER_DELIVERY_BEFORE_SERVICE' };
  }

  const deliveryHour = Number(timeMatch[1]);
  if (deliveryHour < MIN_DELIVERY_HOUR) {
    return { valid: false, errorCode: 'ORDER_DELIVERY_TIME_BEFORE_0800' };
  }

  const serviceMs = parseSaoPauloDateTimeToUtcMs(serviceDate, serviceTime);
  const deliveryMs = parseSaoPauloDateTimeToUtcMs(deliveryDate, deliveryTime);
  if (deliveryMs < serviceMs) {
    return { valid: false, errorCode: 'ORDER_DELIVERY_BEFORE_SERVICE' };
  }

  const hoursToDelivery = Number(((deliveryMs - serviceMs) / (1000 * 60 * 60)).toFixed(2));
  const isUrgent = hoursToDelivery < URGENCY_THRESHOLD_HOURS;

  return {
    valid: true,
    hoursToDelivery,
    isUrgent,
  };
}

/**
 * Retorna o primeiro e ultimo dia (YYYY-MM-DD) do mes atual em America/Sao_Paulo.
 */
export function getCurrentMonthRangeInSaoPaulo(referenceNow: Date = new Date()): {
  startDate: string;
  endDate: string;
} {
  const today = getTodayInSaoPaulo(referenceNow);
  const [yearStr, monthStr] = today.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    startDate: `${yearStr}-${monthStr}-01`,
    endDate: `${yearStr}-${monthStr}-${String(lastDay).padStart(2, '0')}`,
  };
}

/**
 * Dado um intervalo [startDate, endDate] inclusivo (YYYY-MM-DD), retorna o periodo
 * imediatamente anterior com exatamente a mesma quantidade de dias calendario.
 */
export function getPreviousEqualDateRange(
  startDate: string,
  endDate: string,
): { startDate: string; endDate: string } {
  const startMs = Date.parse(`${startDate}T00:00:00.000Z`);
  const endMs = Date.parse(`${endDate}T00:00:00.000Z`);
  const dayMs = 24 * 60 * 60 * 1000;
  const inclusiveDays = Math.max(1, Math.round((endMs - startMs) / dayMs) + 1);
  const prevEndMs = startMs - dayMs;
  const prevStartMs = prevEndMs - (inclusiveDays - 1) * dayMs;
  return {
    startDate: new Date(prevStartMs).toISOString().slice(0, 10),
    endDate: new Date(prevEndMs).toISOString().slice(0, 10),
  };
}
