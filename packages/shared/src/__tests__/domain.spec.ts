import { describe, expect, it } from 'vitest';
import {
  OrderStatus,
  OrderType,
  PixKeyType,
  ServiceCategory,
  UserRole,
  VendorCommissionMode,
  BoardSlaLevel,
  buildWhatsAppOrderMessage,
  calculateCommissionCents,
  calculateOrderFinancials,
  calculatePeriodDeltaPercent,
  calculateRatioPercent,
  calculateVendorCommissionCents,
  detectPixKeyType,
  evaluateBoardSla,
  evaluatePasswordStrength,
  formatCentsToDecimal,
  formatCnpj,
  formatCpf,
  formatVendorCommissionRuleLabel,
  getCurrentMonthRangeInSaoPaulo,
  getPreviousEqualDateRange,
  isValidCnpj,
  isValidCpf,
  maskCpf,
  maskEmail,
  maskPixKey,
  parseDecimalToCents,
  parsePercentToBasisPoints,
  sanitizeCsvCell,
  validateOrderSchedule,
} from '../index';

describe('Financial domain rules (exact integer cents)', () => {
  it('calculates VENDA as 70% RC and 30% margin without float drift', () => {
    const cents = parseDecimalToCents('1000.00');
    const result = calculateOrderFinancials(cents, OrderType.VENDA);

    expect(result.grossCents).toBe(100000);
    expect(result.rcCents).toBe(70000);
    expect(result.marginCents).toBe(30000);
    expect(result.grossAmount).toBe('1000.00');
    expect(result.rcAmount).toBe('700.00');
    expect(result.marginAmount).toBe('300.00');
    expect(result.marginPercent).toBe('30.00');
  });

  it('rounds tricky values deterministically with HALF_UP and preserves gross = rc + margin', () => {
    const cents = parseDecimalToCents('19.99');
    const result = calculateOrderFinancials(cents, OrderType.VENDA);

    // 1999 * 70 = 139930 -> 1399.30 -> HALF_UP = 1399 cents (13.99)
    expect(result.rcAmount).toBe('13.99');
    expect(result.marginAmount).toBe('6.00');
    expect(result.rcCents + result.marginCents).toBe(result.grossCents);
  });

  it('calculates CORTESIA as 100% RC and 0% margin', () => {
    const cents = parseDecimalToCents('450.75');
    const result = calculateOrderFinancials(cents, OrderType.CORTESIA);

    expect(result.rcAmount).toBe('450.75');
    expect(result.marginAmount).toBe('0.00');
    expect(result.marginPercent).toBe('0.00');
    expect(formatCentsToDecimal(result.rcCents)).toBe('450.75');
  });
});

describe('Schedule domain rules (America/Sao_Paulo)', () => {
  // 2026-12-14 13:00:00 America/Sao_Paulo = 2026-12-14T16:00:00Z
  const refNow = new Date('2026-12-14T16:00:00.000Z');

  it('blocks serviceDate earlier than today in America/Sao_Paulo', () => {
    const result = validateOrderSchedule({
      serviceDate: '2026-12-13',
      deliveryDate: '2026-12-15',
      deliveryTime: '10:00',
      referenceNow: refNow,
    });
    expect(result.valid).toBe(false);
    expect(result.errorCode).toBe('ORDER_PAST_SERVICE_DATE');
  });

  it('blocks deliveryDate earlier than serviceDate', () => {
    const result = validateOrderSchedule({
      serviceDate: '2026-12-16',
      deliveryDate: '2026-12-15',
      deliveryTime: '10:00',
      referenceNow: refNow,
    });
    expect(result.valid).toBe(false);
    expect(result.errorCode).toBe('ORDER_DELIVERY_BEFORE_SERVICE');
  });

  it('blocks deliveryTime earlier than 08:00', () => {
    const result = validateOrderSchedule({
      serviceDate: '2026-12-15',
      deliveryDate: '2026-12-17',
      deliveryTime: '07:59',
      referenceNow: refNow,
    });
    expect(result.valid).toBe(false);
    expect(result.errorCode).toBe('ORDER_DELIVERY_TIME_BEFORE_0800');
  });

  it('flags urgent delivery when interval is less than 36 hours', () => {
    const result = validateOrderSchedule({
      serviceDate: '2026-12-15',
      serviceTime: '08:00',
      deliveryDate: '2026-12-16',
      deliveryTime: '19:59',
      referenceNow: refNow,
    });
    expect(result.valid).toBe(true);
    expect(result.isUrgent).toBe(true);
    expect(result.hoursToDelivery).toBeLessThan(36);
  });

  it('marks delivery as non-urgent when interval is 36 hours or more', () => {
    const result = validateOrderSchedule({
      serviceDate: '2026-12-15',
      serviceTime: '08:00',
      deliveryDate: '2026-12-16',
      deliveryTime: '20:00',
      referenceNow: refNow,
    });
    expect(result.valid).toBe(true);
    expect(result.isUrgent).toBe(false);
    expect(result.hoursToDelivery).toBe(36);
  });
});

describe('LGPD masking & CSV formula injection protection', () => {
  it('masks CPF, email and Pix keys properly', () => {
    expect(maskCpf('123.456.789-01')).toBe('***.456.789-**');
    expect(maskEmail('gestor@potenza.com.br')).toBe('ge***@potenza.com.br');
    expect(maskPixKey('11999998888', PixKeyType.PHONE)).toBe('***8888');
  });

  it('neutralizes CSV formula payloads', () => {
    expect(sanitizeCsvCell('=CMD("calc")')).toBe('"\'=CMD(""calc"")"');
    expect(sanitizeCsvCell('+1+1')).toBe('"\'+1+1"');
    expect(sanitizeCsvCell('FIAT NP')).toBe('"FIAT NP"');
  });
});

describe('Identity validation (CPF & corporate password policy)', () => {
  it('validates and formats valid Brazilian CPFs and rejects invalid ones', () => {
    expect(isValidCpf('52998224725')).toBe(true);
    expect(isValidCpf('529.982.247-25')).toBe(true);
    expect(formatCpf('52998224725')).toBe('529.982.247-25');
    expect(isValidCpf('11111111111')).toBe(false);
    expect(isValidCpf('52998224726')).toBe(false);
  });

  it('enforces strong corporate password requirements', () => {
    expect(evaluatePasswordStrength('Potenza2026').valid).toBe(true);
    expect(evaluatePasswordStrength('potenza2026').valid).toBe(false);
    expect(evaluatePasswordStrength('POTENZA2026').valid).toBe(false);
    expect(evaluatePasswordStrength('Potenza').valid).toBe(false);
  });
});

describe('Pix detection and WhatsApp electronic request formatting', () => {
  it('detects Pix key types accurately', () => {
    expect(detectPixKeyType('529.982.247-25')).toBe(PixKeyType.CPF);
    expect(detectPixKeyType('vendedor@potenza.com.br')).toBe(PixKeyType.EMAIL);
    expect(detectPixKeyType('+5511999998888')).toBe(PixKeyType.PHONE);
    expect(detectPixKeyType('12.345.678/0001-99')).toBe(PixKeyType.CNPJ);
    expect(detectPixKeyType('a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d')).toBe(PixKeyType.EVP);
  });

  it('builds WhatsApp message without RC/margin secrets and omits gross value for INSTALADOR', () => {
    const base = {
      orderNumber: 1001,
      externalOrderRef: 'PED-99',
      rcReference: 'RC-44',
      storeName: 'FIAT NP',
      brandName: 'FIAT',
      serviceCategory: ServiceCategory.INSULFILM,
      orderType: OrderType.VENDA,
      vehicleModel: 'Fiat Fastback',
      vehiclePlate: 'ABC1D23',
      serviceDate: '2026-12-15',
      serviceTime: '08:00',
      deliveryDate: '2026-12-17',
      deliveryTime: '14:00',
      isUrgent: false,
      grossAmount: '1100.00',
      vendorAcName: 'Carlos Silva',
      items: [{ serviceName: 'INSULFILM NANO CERÂMICA TRAS E LATERAIS', quantity: 1 }],
    };

    const vendorMsg = buildWhatsAppOrderMessage(base, UserRole.VENDEDOR);
    expect(vendorMsg).toContain('FIAT NP');
    expect(vendorMsg).toContain('1.100,00');
    expect(vendorMsg).not.toContain('770,00');

    const installerMsg = buildWhatsAppOrderMessage(base, UserRole.INSTALADOR);
    expect(installerMsg).not.toContain('1.100,00');
    expect(installerMsg).toContain('Agenda Insulfilm');
  });
});

describe('Board SLA evaluation (America/Sao_Paulo)', () => {
  // 2026-12-15 10:00:00 America/Sao_Paulo = 2026-12-15T13:00:00Z
  const refNow = new Date('2026-12-15T13:00:00.000Z');

  it('classifies CRITICAL (< 2h or overdue), WARNING (< 4h or urgent), NORMAL and DONE', () => {
    const overdue = evaluateBoardSla({
      status: OrderStatus.EM_EXECUCAO,
      deliveryDate: '2026-12-15',
      deliveryTime: '09:30',
      isUrgent: false,
      referenceNow: refNow,
    });
    expect(overdue.slaLevel).toBe(BoardSlaLevel.CRITICAL);
    expect(overdue.isOverdue).toBe(true);

    const soon = evaluateBoardSla({
      status: OrderStatus.AGENDADO,
      deliveryDate: '2026-12-15',
      deliveryTime: '11:30',
      isUrgent: false,
      referenceNow: refNow,
    });
    expect(soon.slaLevel).toBe(BoardSlaLevel.CRITICAL);

    const urgentApproved = evaluateBoardSla({
      status: OrderStatus.AGENDADO,
      deliveryDate: '2026-12-16',
      deliveryTime: '16:00',
      isUrgent: true,
      referenceNow: refNow,
    });
    expect(urgentApproved.slaLevel).toBe(BoardSlaLevel.WARNING);

    const normal = evaluateBoardSla({
      status: OrderStatus.AGENDADO,
      deliveryDate: '2026-12-17',
      deliveryTime: '15:00',
      isUrgent: false,
      referenceNow: refNow,
    });
    expect(normal.slaLevel).toBe(BoardSlaLevel.NORMAL);

    const done = evaluateBoardSla({
      status: OrderStatus.CONCLUIDO,
      deliveryDate: '2026-12-15',
      deliveryTime: '09:00',
      isUrgent: true,
      referenceNow: refNow,
    });
    expect(done.slaLevel).toBe(BoardSlaLevel.DONE);
    expect(done.isOverdue).toBe(false);
  });
});

describe('Sprint 4 commission math & reporting period helpers', () => {
  it('calculates commissions in exact integer cents with HALF_UP rounding', () => {
    expect(parsePercentToBasisPoints('5.00')).toBe(500);
    expect(parsePercentToBasisPoints('2.5')).toBe(250);
    expect(calculateCommissionCents(100000, '5.00')).toBe(5000);
    expect(calculateCommissionCents(100000, '2.00')).toBe(2000);
    // 33.33 * 5.00% = 1.6665 -> HALF_UP = 1.67 (167 cents)
    expect(calculateCommissionCents(3333, '5.00')).toBe(167);
    // 0.10 * 5.00% = 0.005 -> HALF_UP = 0.01 (1 cent)
    expect(calculateCommissionCents(10, '5.00')).toBe(1);
    expect(calculateRatioPercent(30000, 100000)).toBe('30.00');
    expect(calculatePeriodDeltaPercent(120000, 100000)).toBe(20);
    expect(calculatePeriodDeltaPercent(80000, 100000)).toBe(-20);
    expect(calculatePeriodDeltaPercent(0, 0)).toBeNull();
  });

  it('computes month and equal-length previous periods accurately', () => {
    const month = getCurrentMonthRangeInSaoPaulo(new Date('2026-02-15T15:00:00.000Z'));
    expect(month).toEqual({ startDate: '2026-02-01', endDate: '2026-02-28' });

    const prevFortnight = getPreviousEqualDateRange('2026-12-16', '2026-12-30');
    expect(prevFortnight).toEqual({ startDate: '2026-12-01', endDate: '2026-12-15' });
  });
});

describe('Sprint 5 CNPJ Modulo 11 & personalized vendor commissions', () => {
  it('validates and formats Brazilian CNPJs with Modulo 11 check digits', () => {
    expect(isValidCnpj('11.222.333/0001-81')).toBe(true);
    expect(isValidCnpj('11222333000181')).toBe(true);
    expect(formatCnpj('11222333000181')).toBe('11.222.333/0001-81');
    expect(isValidCnpj('11.222.333/0001-82')).toBe(false);
    expect(isValidCnpj('00.000.000/0000-00')).toBe(false);
    expect(isValidCnpj('12345678901')).toBe(false);
  });

  it('calculates DEFAULT, PERCENT and FIXED_PER_ORDER commissions in exact cents and zeroes CORTESIA', () => {
    const defRes = calculateVendorCommissionCents({
      grossCents: 100000,
      orderType: OrderType.VENDA,
      defaultRatePercent: '5.00',
      commissionMode: VendorCommissionMode.DEFAULT,
    });
    expect(defRes.commissionCents).toBe(5000);
    expect(defRes.appliedMode).toBe(VendorCommissionMode.DEFAULT);
    expect(defRes.ruleLabel).toContain('5,0%');

    const pctRes = calculateVendorCommissionCents({
      grossCents: 100000,
      orderType: OrderType.VENDA,
      defaultRatePercent: '5.00',
      commissionMode: VendorCommissionMode.PERCENT,
      commissionRatePct: '6.50',
    });
    expect(pctRes.commissionCents).toBe(6500);
    expect(pctRes.appliedRatePercent).toBe('6.50');
    expect(pctRes.ruleLabel).toContain('6,5%');

    const fixedRes = calculateVendorCommissionCents({
      grossCents: 100000,
      orderType: OrderType.VENDA,
      defaultRatePercent: '5.00',
      commissionMode: VendorCommissionMode.FIXED_PER_ORDER,
      commissionFixedAmount: '120.00',
    });
    expect(fixedRes.commissionCents).toBe(12000);
    expect(fixedRes.appliedFixedAmount).toBe('120.00');
    expect(fixedRes.ruleLabel).toContain('120,00');

    const courtesyRes = calculateVendorCommissionCents({
      grossCents: 100000,
      orderType: OrderType.CORTESIA,
      defaultRatePercent: '5.00',
      commissionMode: VendorCommissionMode.FIXED_PER_ORDER,
      commissionFixedAmount: '120.00',
    });
    expect(courtesyRes.commissionCents).toBe(0);
    expect(
      formatVendorCommissionRuleLabel({
        commissionMode: VendorCommissionMode.DEFAULT,
      }),
    ).toBe('Padrao da Empresa');
  });
});
