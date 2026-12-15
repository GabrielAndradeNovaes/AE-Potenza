import { COURTESY_RC_RATE_PERCENT, SALE_RC_RATE_PERCENT } from '../constants/domain';
import { OrderType, VendorCommissionMode } from '../enums';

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

/**
 * Converte um percentual decimal canonico (0.00 a 100.00, ex.: "5.00" ou "2.5")
 * para basis points inteiros (1% = 100 bps, 100% = 10000 bps) sem ponto flutuante.
 */
export function parsePercentToBasisPoints(percentValue: string): number {
  const trimmed = percentValue.trim();
  if (!DECIMAL_MONEY_REGEX.test(trimmed)) {
    throw new Error(`Percentual invalido: "${percentValue}"`);
  }
  const [wholePart, fractionalPart = ''] = trimmed.split('.');
  const bps = Number(wholePart) * 100 + Number(fractionalPart.padEnd(2, '0'));
  if (!Number.isSafeInteger(bps) || bps < 0 || bps > 10000) {
    throw new Error(`Percentual fora do intervalo permitido (0.00 a 100.00): "${percentValue}"`);
  }
  return bps;
}

/**
 * Calcula comissao em centavos inteiros com arredondamento HALF_UP.
 * Exemplo: grossCents = 100000 (R$ 1000,00) e ratePercent = "5.00" -> 5000 (R$ 50,00).
 */
export function calculateCommissionCents(grossCents: number, ratePercent: string): number {
  if (!Number.isSafeInteger(grossCents) || grossCents < 0) {
    throw new Error(`Valor bruto em centavos invalido: ${grossCents}`);
  }
  const bps = parsePercentToBasisPoints(ratePercent);
  return Math.floor((grossCents * bps + 5000) / 10000);
}

function formatPercentBrLabel(ratePercent: string): string {
  const bps = parsePercentToBasisPoints(ratePercent);
  const canonical = formatCentsToDecimal(bps);
  const compact =
    canonical.endsWith('0') && !canonical.endsWith('.00')
      ? canonical.slice(0, -1)
      : canonical.endsWith('.00')
        ? canonical.slice(0, -1)
        : canonical;
  return `${compact.replace('.', ',')}%`;
}

export interface VendorCommissionRuleLabelInput {
  commissionMode: VendorCommissionMode;
  commissionRatePct?: string | null;
  commissionFixedAmount?: string | null;
  defaultRatePercent?: string | null;
}

/**
 * Produz rotulo legivel para a regra de comissao aplicada (UI, PDF, CSV e snapshots).
 */
export function formatVendorCommissionRuleLabel(input: VendorCommissionRuleLabelInput): string {
  if (input.commissionMode === VendorCommissionMode.PERCENT && input.commissionRatePct) {
    return `${formatPercentBrLabel(input.commissionRatePct)} (Personalizada)`;
  }
  if (
    input.commissionMode === VendorCommissionMode.FIXED_PER_ORDER &&
    input.commissionFixedAmount
  ) {
    const fixedCents = parseDecimalToCents(input.commissionFixedAmount);
    return `${formatCentsToBrl(fixedCents)} / O.S.`;
  }
  if (input.defaultRatePercent) {
    return `${formatPercentBrLabel(input.defaultRatePercent)} (Padrao)`;
  }
  return 'Padrao da Empresa';
}

export interface CalculateVendorCommissionInput {
  grossCents: number;
  orderType: OrderType;
  courtesyAppliesCommission?: boolean;
  defaultRatePercent: string;
  commissionMode: VendorCommissionMode;
  commissionRatePct?: string | null;
  commissionFixedAmount?: string | null;
}

export interface CalculateVendorCommissionResult {
  commissionCents: number;
  appliedMode: VendorCommissionMode;
  appliedRatePercent: string | null;
  appliedFixedAmount: string | null;
  ruleLabel: string;
}

/**
 * Calcula comissao individual de uma O.S. em centavos inteiros (HALF_UP), suportando:
 * - DEFAULT: usa percentual global da empresa (AC / Veic)
 * - PERCENT: usa percentual personalizado do vendedor sobre grossCents
 * - FIXED_PER_ORDER: aplica valor fixo em centavos por O.S. elegivel
 * Sempre retorna 0 em CORTESIA quando courtesyAppliesCommission = false.
 */
export function calculateVendorCommissionCents(
  input: CalculateVendorCommissionInput,
): CalculateVendorCommissionResult {
  if (!Number.isSafeInteger(input.grossCents) || input.grossCents < 0) {
    throw new Error(`Valor bruto em centavos invalido: ${input.grossCents}`);
  }

  const normalizedDefaultRate = formatCentsToDecimal(
    parsePercentToBasisPoints(input.defaultRatePercent),
  );

  if (input.orderType === OrderType.CORTESIA && !input.courtesyAppliesCommission) {
    return {
      commissionCents: 0,
      appliedMode: input.commissionMode,
      appliedRatePercent:
        input.commissionMode === VendorCommissionMode.PERCENT && input.commissionRatePct
          ? formatCentsToDecimal(parsePercentToBasisPoints(input.commissionRatePct))
          : input.commissionMode === VendorCommissionMode.DEFAULT
            ? normalizedDefaultRate
            : null,
      appliedFixedAmount:
        input.commissionMode === VendorCommissionMode.FIXED_PER_ORDER && input.commissionFixedAmount
          ? formatCentsToDecimal(parseDecimalToCents(input.commissionFixedAmount))
          : null,
      ruleLabel: '0,0% (Cortesia)',
    };
  }

  if (input.commissionMode === VendorCommissionMode.PERCENT && input.commissionRatePct) {
    const rate = formatCentsToDecimal(parsePercentToBasisPoints(input.commissionRatePct));
    return {
      commissionCents: calculateCommissionCents(input.grossCents, rate),
      appliedMode: VendorCommissionMode.PERCENT,
      appliedRatePercent: rate,
      appliedFixedAmount: null,
      ruleLabel: formatVendorCommissionRuleLabel({
        commissionMode: VendorCommissionMode.PERCENT,
        commissionRatePct: rate,
      }),
    };
  }

  if (
    input.commissionMode === VendorCommissionMode.FIXED_PER_ORDER &&
    input.commissionFixedAmount !== null &&
    input.commissionFixedAmount !== undefined
  ) {
    const fixedCents = parseDecimalToCents(input.commissionFixedAmount);
    const fixedDecimal = formatCentsToDecimal(fixedCents);
    return {
      commissionCents: fixedCents,
      appliedMode: VendorCommissionMode.FIXED_PER_ORDER,
      appliedRatePercent: null,
      appliedFixedAmount: fixedDecimal,
      ruleLabel: formatVendorCommissionRuleLabel({
        commissionMode: VendorCommissionMode.FIXED_PER_ORDER,
        commissionFixedAmount: fixedDecimal,
      }),
    };
  }

  return {
    commissionCents: calculateCommissionCents(input.grossCents, normalizedDefaultRate),
    appliedMode: VendorCommissionMode.DEFAULT,
    appliedRatePercent: normalizedDefaultRate,
    appliedFixedAmount: null,
    ruleLabel: formatVendorCommissionRuleLabel({
      commissionMode: VendorCommissionMode.DEFAULT,
      defaultRatePercent: normalizedDefaultRate,
    }),
  };
}

/**
 * Calcula participacao percentual (0.00 a 100.00) em aritmetica inteira (HALF_UP).
 */
export function calculateRatioPercent(numerator: number, denominator: number): string {
  if (denominator <= 0 || numerator <= 0) {
    return '0.00';
  }
  const bps = Math.floor((numerator * 10000 + Math.floor(denominator / 2)) / denominator);
  const whole = Math.floor(bps / 100);
  const fraction = String(bps % 100).padStart(2, '0');
  return `${whole}.${fraction}`;
}

/**
 * Calcula variacao percentual frente ao periodo anterior (ex.: +12.50 ou -8.33).
 * Retorna null quando ambos os periodos sao zero.
 */
export function calculatePeriodDeltaPercent(
  currentCents: number,
  previousCents: number,
): number | null {
  if (previousCents === 0) {
    if (currentCents === 0) return null;
    return 100;
  }
  const diff = currentCents - previousCents;
  const sign = diff < 0 ? -1 : 1;
  const absDiff = Math.abs(diff);
  const bps = Math.floor((absDiff * 10000 + Math.floor(previousCents / 2)) / previousCents);
  return Number(((sign * bps) / 100).toFixed(2));
}
