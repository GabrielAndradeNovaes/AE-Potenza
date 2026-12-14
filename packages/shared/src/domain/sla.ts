import { OrderStatus } from '../enums';
import { parseSaoPauloDateTimeToUtcMs } from './schedule';

export const BoardSlaLevel = {
  CRITICAL: 'CRITICAL',
  WARNING: 'WARNING',
  NORMAL: 'NORMAL',
  DONE: 'DONE',
} as const;
export type BoardSlaLevel = (typeof BoardSlaLevel)[keyof typeof BoardSlaLevel];

export interface BoardSlaEvaluation {
  slaLevel: BoardSlaLevel;
  hoursRemaining: number;
  isOverdue: boolean;
}

/**
 * Avalia o indicador de SLA de um cartao no Kanban / Modo TV no fuso America/Sao_Paulo:
 * - DONE: O.S. concluida
 * - CRITICAL: atrasada (< 0h) ou entrega em menos de 2h
 * - WARNING: urgente aprovada (< 36h) ou entrega em menos de 4h
 * - NORMAL: prazo regular (>= 4h)
 */
export function evaluateBoardSla(params: {
  status: OrderStatus;
  deliveryDate: string;
  deliveryTime: string;
  isUrgent: boolean;
  referenceNow?: Date;
}): BoardSlaEvaluation {
  const { status, deliveryDate, deliveryTime, isUrgent, referenceNow = new Date() } = params;
  const deliveryMs = parseSaoPauloDateTimeToUtcMs(deliveryDate, deliveryTime);
  const diffHours = Number(((deliveryMs - referenceNow.getTime()) / (1000 * 60 * 60)).toFixed(2));
  const isOverdue = status !== OrderStatus.CONCLUIDO && diffHours < 0;

  if (status === OrderStatus.CONCLUIDO) {
    return {
      slaLevel: BoardSlaLevel.DONE,
      hoursRemaining: diffHours,
      isOverdue: false,
    };
  }

  if (diffHours < 2) {
    return {
      slaLevel: BoardSlaLevel.CRITICAL,
      hoursRemaining: diffHours,
      isOverdue,
    };
  }

  if (isUrgent || diffHours < 4) {
    return {
      slaLevel: BoardSlaLevel.WARNING,
      hoursRemaining: diffHours,
      isOverdue: false,
    };
  }

  return {
    slaLevel: BoardSlaLevel.NORMAL,
    hoursRemaining: diffHours,
    isOverdue: false,
  };
}
