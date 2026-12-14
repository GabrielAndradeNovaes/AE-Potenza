import { COURTESY_RC_RATE_PERCENT, SALE_RC_RATE_PERCENT } from '../constants/domain';
import { OrderType } from '../enums';

export interface OrderFinancialBreakdown {
  grossCents: number;
  rcCents: number;
  marginCents: number;
  grossAmount: string;
  rcAmount: string;
  marginAmount: string;
  marginPercent: string;
}

const DECIMAL_MONEY_REGEX = /^\d+(?:\.\d{1,2})?$/;

/**
 * Converte uma string decimal canonica (ex.: "1250.50") para centavos inteiros
 * sem qualquer operacao em ponto flutuante.
 */
export function parseDecimalToCents(value: string): number {
  const trimmed = value.trim();
  if (!DECIMAL_MONEY_REGEX.test(trimmed)) {
    throw new Error(`Valor monetario invalido: "${value}"`);
  }

  const [wholePart, fractionalPart = ''] = trimmed.split('.');
  const paddedFraction = fractionalPart.padEnd(2, '0');
  const cents = Number(wholePart) * 100 + Number(paddedFraction);

  if (!Number.isSafeInteger(cents) || cents < 0) {
    throw new Error(`Valor monetario fora do intervalo seguro: "${value}"`);
  }

  return cents;
}

/**
 * Converte centavos inteiros para string decimal canonica com 2 casas (ex.: "1250.50").
 */
export function formatCentsToDecimal(cents: number): string {
  if (!Number.isSafeInteger(cents)) {
    throw new Error(`Centavos devem ser um inteiro seguro: ${cents}`);
  }
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  const whole = Math.floor(abs / 100);
  const fraction = String(abs % 100).padStart(2, '0');
  return `${sign}${whole}.${fraction}`;
}

/**
 * Formata centavos inteiros para moeda brasileira (pt-BR).
 */
export function formatCentsToBrl(cents: number): string {
  const decimal = Number(formatCentsToDecimal(cents));
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(decimal);
}

/**
 * Calcula Valor RC e Margem em aritmetica inteira de centavos (arredondamento HALF_UP).
 * - VENDA: valor_rc = 70%, margem = 30%
 * - CORTESIA: valor_rc = 100%, margem = 0%
 */
export function calculateOrderFinancials(
  grossCents: number,
  orderType: OrderType,
): OrderFinancialBreakdown {
  if (!Number.isSafeInteger(grossCents) || grossCents < 0) {
    throw new Error(`Valor bruto em centavos invalido: ${grossCents}`);
  }

  const rcRate = orderType === OrderType.VENDA ? SALE_RC_RATE_PERCENT : COURTESY_RC_RATE_PERCENT;
  // Arredondamento HALF_UP exato em aritmetica inteira: floor((gross * rate + 50) / 100)
  const rcCents = Math.floor((grossCents * rcRate + 50) / 100);
  const marginCents = grossCents - rcCents;
  const marginPercent = orderType === OrderType.VENDA ? '30.00' : '0.00';

  return {
    grossCents,
    rcCents,
    marginCents,
    grossAmount: formatCentsToDecimal(grossCents),
    rcAmount: formatCentsToDecimal(rcCents),
    marginAmount: formatCentsToDecimal(marginCents),
    marginPercent,
  };
}
