import { describe, expect, it } from 'vitest';
import {
  formatCurrencyInput,
  maskCnpj,
  maskCpf,
  maskPhone,
  parseCurrencyInput,
  parsePercentageInput,
  sanitizeCnpjInput,
  sanitizeCpfInput,
  sanitizeCurrencyInput,
  sanitizeDigitsOnly,
  sanitizePercentageInput,
  sanitizePhoneInput,
  sanitizePlateOrChassisInput,
  sanitizeReferenceCodeInput,
  sanitizeStateRegistrationInput,
  sanitizeStoreCodeInput,
  toCanonicalCurrencyDecimal,
  toCanonicalPercentageDecimal,
  validateCnpjRule,
  validateCpfRule,
  validateCurrencyRule,
  validateEmailRule,
  validatePercentageRule,
  validatePhoneRule,
  validateStateRegistrationRule,
} from './input-masks';

describe('input-masks — sanitizacao, mascaras e validacao de formularios', () => {
  it('sanitizes and masks CPF blocking letters, trimming overflow to 11 digits and cleaning dirty pastes', () => {
    expect(sanitizeCpfInput('abc123.456-78901xyz999')).toBe('12345678901');
    expect(maskCpf('abc123.456-78901xyz')).toBe('123.456.789-01');
    expect(maskCpf('529982')).toBe('529.982');
    expect(maskCpf('letters-only')).toBe('');
    expect(validateCpfRule('529.982.247-25')).toBe(true);
    expect(validateCpfRule('111.111.111-11')).not.toBe(true);
    expect(validateCpfRule('123.456')).not.toBe(true);
  });

  it('sanitizes and masks CNPJ blocking letters, trimming overflow to 14 digits and validating Modulo 11', () => {
    expect(sanitizeCnpjInput('xx06.990.590/0001-23999')).toBe('06990590000123');
    expect(maskCnpj('xx06.990.590/0001-23yy')).toBe('06.990.590/0001-23');
    expect(maskCnpj('abc')).toBe('');
    expect(validateCnpjRule('06.990.590/0001-23')).toBe(true);
    expect(validateCnpjRule('11.222.333/0001-82')).not.toBe(true);
    expect(validateCnpjRule('')).toBe(true);
  });

  it('sanitizes and parses BRL currency blocking letters, e/E, +/-, negatives and multiple separators', () => {
    expect(sanitizeCurrencyInput('abc')).toBe('');
    expect(sanitizeCurrencyInput('12e5')).toBe('125');
    expect(sanitizeCurrencyInput('-50')).toBe('50');
    expect(sanitizeCurrencyInput('+10')).toBe('10');
    expect(sanitizeCurrencyInput('12,34,56')).toBe('12,34');
    expect(sanitizeCurrencyInput('R$ 1.250,50')).toBe('1250,50');
    expect(sanitizeCurrencyInput('1250,5678')).toBe('1250,56');

    expect(parseCurrencyInput('1.250,50')).toBe(1250.5);
    expect(parseCurrencyInput('1250,50')).toBe(1250.5);
    expect(parseCurrencyInput('1250.50')).toBe(1250.5);
    expect(parseCurrencyInput('0')).toBe(0);
    expect(parseCurrencyInput('abc')).toBeNull();
    expect(parseCurrencyInput('12e5')).toBeNull();
    expect(parseCurrencyInput('-50')).toBeNull();
    expect(parseCurrencyInput('+10')).toBeNull();

    expect(toCanonicalCurrencyDecimal('1.250,5')).toBe('1250.50');
    expect(formatCurrencyInput('450,5')).toBe('450.50');
    expect(validateCurrencyRule('450,00')).toBe(true);
    expect(validateCurrencyRule('-10')).not.toBe(true);
  });

  it('sanitizes and parses percentages strictly within 0..100 with up to 2 decimal places', () => {
    expect(sanitizePercentageInput('abc6,50%')).toBe('6,50');
    expect(sanitizePercentageInput('5e2')).toBe('52');
    expect(parsePercentageInput('6,50')).toBe(6.5);
    expect(parsePercentageInput('100')).toBe(100);
    expect(parsePercentageInput('0')).toBe(0);
    expect(parsePercentageInput('100.01')).toBeNull();
    expect(parsePercentageInput('-5')).toBeNull();
    expect(parsePercentageInput('abc')).toBeNull();
    expect(toCanonicalPercentageDecimal('6,5')).toBe('6.50');
    expect(validatePercentageRule('6,50')).toBe(true);
    expect(validatePercentageRule('105')).not.toBe(true);
  });

  it('sanitizes and masks Brazilian phone numbers for 10 and 11 digits blocking letters', () => {
    expect(sanitizePhoneInput('tel (21) 99999-8888abc99')).toBe('21999998888');
    expect(maskPhone('+55 (21) 98888-7777')).toBe('(21) 98888-7777');
    expect(maskPhone('(55) 99999-1234')).toBe('(55) 99999-1234');
    expect(maskPhone('2133334444')).toBe('(21) 3333-4444');
    expect(maskPhone('21999998888')).toBe('(21) 99999-8888');
    expect(maskPhone('abc')).toBe('');
    expect(validatePhoneRule('(21) 3333-4444')).toBe(true);
    expect(validatePhoneRule('(21) 99999-8888')).toBe(true);
    expect(validatePhoneRule('(21) 999')).not.toBe(true);
    expect(validatePhoneRule('')).toBe(true);
  });

  it('sanitizes integers and structured alphanumeric codes without breaking Mercosul plates, RC or ISENTO', () => {
    expect(sanitizeDigitsOnly('12a3e4-5', 4)).toBe('1234');
    expect(sanitizePlateOrChassisInput('abc-1d23!@#', 16)).toBe('ABC-1D23');
    expect(sanitizeReferenceCodeInput('RC-841 / DEMO-2601!@#')).toBe('RC-841 / DEMO-2601');
    expect(sanitizeStateRegistrationInput('isento123')).toBe('ISENTO');
    expect(sanitizeStateRegistrationInput('79.123.456-0abc')).toBe('79.123.456-0');
    expect(validateStateRegistrationRule('ISENTO')).toBe(true);
    expect(validateStateRegistrationRule('79.123.456')).toBe(true);
    expect(validateStateRegistrationRule('ISE')).not.toBe(true);
    expect(sanitizeStoreCodeInput('fiat barra!@#')).toBe('FIAT_BARRA');
    expect(validateEmailRule('gestor@aepotenza.com.br')).toBe(true);
    expect(validateEmailRule('invalido@')).not.toBe(true);
  });
});
