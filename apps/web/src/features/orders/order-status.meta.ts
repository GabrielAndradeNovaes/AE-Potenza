import {
  mdiCalendarClock,
  mdiCancel,
  mdiCheckCircleOutline,
  mdiClockAlertOutline,
  mdiWrenchClock,
} from '@mdi/js';
import { OrderStatus } from '@potenza/shared';

export interface OrderStatusVisual {
  label: string;
  color: string;
  icon: string;
}

export const ORDER_STATUS_META: Record<OrderStatus, OrderStatusVisual> = {
  [OrderStatus.AGUARDANDO_APROVACAO]: {
    label: 'Aguardando Aprovacao',
    color: 'warning',
    icon: mdiClockAlertOutline,
  },
  [OrderStatus.AGENDADO]: {
    label: 'Agendado',
    color: 'info',
    icon: mdiCalendarClock,
  },
  [OrderStatus.EM_EXECUCAO]: {
    label: 'Em Execucao',
    color: 'primary',
    icon: mdiWrenchClock,
  },
  [OrderStatus.CONCLUIDO]: {
    label: 'Concluido',
    color: 'success',
    icon: mdiCheckCircleOutline,
  },
  [OrderStatus.CANCELADO]: {
    label: 'Cancelado',
    color: 'error',
    icon: mdiCancel,
  },
};

export function formatIsoDateBr(iso: string): string {
  const [y, m, d] = iso.split('-');
  return y && m && d ? `${d}/${m}/${y}` : iso;
}
