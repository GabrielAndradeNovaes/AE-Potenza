import { normalizeDigits } from './masking';

/**
 * Normaliza CPF para 11 digitos numericos.
 */
export function normalizeCpf(value: string): string {
  return normalizeDigits(value);
}

/**
 * Valida CPF brasileiro usando algoritmo oficial dos digitos verificadores (Modulo 11).
 */
export function isValidCpf(value: string): boolean {
  const digits = normalizeCpf(value);
  if (digits.length !== 11) {
    return false;
  }
  if (/^(\d)\1{10}$/.test(digits)) {
    return false;
  }

  let sum = 0;
  for (let i = 0; i < 9; i += 1) {
    sum += Number(digits[i]) * (10 - i);
  }
  let check1 = (sum * 10) % 11;
  if (check1 === 10) check1 = 0;
  if (check1 !== Number(digits[9])) {
    return false;
  }

  sum = 0;
  for (let i = 0; i < 10; i += 1) {
    sum += Number(digits[i]) * (11 - i);
  }
  let check2 = (sum * 10) % 11;
  if (check2 === 10) check2 = 0;
  return check2 === Number(digits[10]);
}

/**
 * Formata CPF (11 digitos) como "000.000.000-00".
 */
export function formatCpf(value: string): string {
  const digits = normalizeCpf(value);
  if (digits.length !== 11) {
    return value;
  }
  return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`;
}

/**
 * Normaliza CNPJ para 14 digitos numericos.
 */
export function normalizeCnpj(value: string): string {
  return normalizeDigits(value);
}

/**
 * Valida CNPJ brasileiro usando algoritmo oficial dos digitos verificadores (Modulo 11).
 */
export function isValidCnpj(value: string): boolean {
  const digits = normalizeCnpj(value);
  if (digits.length !== 14) {
    return false;
  }
  if (/^(\d)\1{13}$/.test(digits)) {
    return false;
  }

  const weights1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  let sum = 0;
  for (let i = 0; i < 12; i += 1) {
    sum += Number(digits[i]) * weights1[i]!;
  }
  const rem1 = sum % 11;
  const check1 = rem1 < 2 ? 0 : 11 - rem1;
  if (check1 !== Number(digits[12])) {
    return false;
  }

  const weights2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  sum = 0;
  for (let i = 0; i < 13; i += 1) {
    sum += Number(digits[i]) * weights2[i]!;
  }
  const rem2 = sum % 11;
  const check2 = rem2 < 2 ? 0 : 11 - rem2;
  return check2 === Number(digits[13]);
}

/**
 * Formata CNPJ (14 digitos) como "00.000.000/0001-00".
 */
export function formatCnpj(value: string): string {
  const digits = normalizeCnpj(value);
  if (digits.length !== 14) {
    return value;
  }
  return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12)}`;
}

/**
 * Normaliza e-mail para formato canonico lowercase sem espacos.
 */
export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export interface PasswordStrengthResult {
  valid: boolean;
  hasMinLength: boolean;
  hasUppercase: boolean;
  hasLowercase: boolean;
  hasDigit: boolean;
}

/**
 * Valida politica minima corporativa de senha:
 * minimo 8 caracteres, 1 letra maiuscula, 1 minuscula e 1 numero.
 */
export function evaluatePasswordStrength(password: string): PasswordStrengthResult {
  const hasMinLength = password.length >= 8;
  const hasUppercase = /[A-Z]/.test(password);
  const hasLowercase = /[a-z]/.test(password);
  const hasDigit = /\d/.test(password);

  return {
    valid: hasMinLength && hasUppercase && hasLowercase && hasDigit,
    hasMinLength,
    hasUppercase,
    hasLowercase,
    hasDigit,
  };
}
