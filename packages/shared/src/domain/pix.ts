import { OrderType, PixKeyType, ServiceCategory, UserRole } from '../enums';
import { formatCentsToBrl, parseDecimalToCents } from './financial';
import { isValidCpf } from './identity';
import { normalizeDigits } from './masking';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_EVP_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Infere o tipo de chave Pix a partir do valor textual informado (ex.: importacao CSV).
 */
export function detectPixKeyType(rawValue: string): PixKeyType {
  const value = rawValue.trim();
  if (EMAIL_REGEX.test(value)) {
    return PixKeyType.EMAIL;
  }
  if (UUID_EVP_REGEX.test(value)) {
    return PixKeyType.EVP;
  }

  const digits = normalizeDigits(value);
  if (value.startsWith('+') && digits.length >= 10 && digits.length <= 13) {
    return PixKeyType.PHONE;
  }
  if (digits.length === 14) {
    return PixKeyType.CNPJ;
  }
  if (digits.length === 11) {
    return isValidCpf(digits) ? PixKeyType.CPF : PixKeyType.PHONE;
  }
  if (digits.length === 10 || digits.length === 12 || digits.length === 13) {
    return PixKeyType.PHONE;
  }
  return PixKeyType.EVP;
}

export interface WhatsAppMessageOrderInput {
  orderNumber: number;
  externalOrderRef?: string | null;
  rcReference?: string | null;
  storeName: string;
  brandName: string;
  serviceCategory: ServiceCategory;
  orderType: OrderType;
  vehicleModel: string;
  vehiclePlate?: string | null;
  vehicleChassis?: string | null;
  customerName?: string | null;
  serviceDate: string;
  serviceTime: string;
  deliveryDate: string;
  deliveryTime: string;
  isUrgent: boolean;
  urgencyJustification?: string | null;
  grossAmount?: string;
  vendorAcName?: string | null;
  vendorVeicName?: string | null;
  items: Array<{ serviceName: string; quantity: number }>;
  commercialNotes?: string | null;
}

function formatIsoDatePtBr(iso: string): string {
  const [year, month, day] = iso.split('-');
  if (!year || !month || !day) return iso;
  return `${day}/${month}/${year}`;
}

/**
 * Gera texto padronizado de Requisicao Eletronica WhatsApp (zero emojis, sem valor_rc/margem/Pix).
 */
export function buildWhatsAppOrderMessage(
  input: WhatsAppMessageOrderInput,
  actorRole: UserRole,
): string {
  const queueLabel =
    input.serviceCategory === ServiceCategory.INSULFILM
      ? 'Agenda Insulfilm'
      : 'Pátio & Agenda Geral';
  const vehicleId =
    [input.vehiclePlate, input.vehicleChassis].filter(Boolean).join(' / ') || 'Não informado';
  const itemsText = input.items
    .map((item) => `- ${item.serviceName}${item.quantity > 1 ? ` (x${item.quantity})` : ''}`)
    .join('\n');

  const lines: string[] = [
    `*REQUISIÇÃO ELETRÔNICA DE SERVIÇO — AE POTENZA*`,
    `O.S. Interna: #${input.orderNumber}${input.externalOrderRef ? ` | Pedido/O.S.: ${input.externalOrderRef}` : ''}${input.rcReference ? ` | RC: ${input.rcReference}` : ''}`,
    `Concessionária: ${input.storeName} (${input.brandName})`,
    `Fila Operacional: ${queueLabel}`,
    `Tipo: ${input.orderType}`,
    ``,
    `*VEÍCULO & CLIENTE*`,
    `Modelo: ${input.vehicleModel}`,
    `Placa / Chassi: ${vehicleId}`,
    ...(input.customerName ? [`Cliente: ${input.customerName}`] : []),
    ``,
    `*AGENDAMENTO (Horário de Brasília)*`,
    `Data do Serviço: ${formatIsoDatePtBr(input.serviceDate)} às ${input.serviceTime}`,
    `Previsão de Entrega: ${formatIsoDatePtBr(input.deliveryDate)} às ${input.deliveryTime}`,
    ...(input.isUrgent
      ? [
          `Prazo Urgente (< 36h): SIM${input.urgencyJustification ? ` — ${input.urgencyJustification}` : ''}`,
        ]
      : []),
    ``,
    `*SERVIÇOS SOLICITADOS*`,
    itemsText,
  ];

  // Valor bruto apenas para GESTOR e VENDEDOR (nunca RC/margem/Pix!)
  if (
    (actorRole === UserRole.GESTOR || actorRole === UserRole.VENDEDOR) &&
    input.grossAmount !== undefined
  ) {
    const formatted = formatCentsToBrl(parseDecimalToCents(input.grossAmount));
    lines.push(``, `Valor do Serviço: ${formatted}`);
  }

  if (input.vendorAcName || input.vendorVeicName) {
    lines.push(``, `*EQUIPE COMERCIAL*`);
    if (input.vendorAcName) lines.push(`Vendedor AC: ${input.vendorAcName}`);
    if (input.vendorVeicName) lines.push(`Vendedor Veic: ${input.vendorVeicName}`);
  }

  if (input.commercialNotes) {
    lines.push(``, `Observações: ${input.commercialNotes}`);
  }

  return lines.join('\n');
}
