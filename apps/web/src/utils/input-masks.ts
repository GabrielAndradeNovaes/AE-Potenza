import {
  formatCentsToDecimal,
  isValidCnpj,
  isValidCpf,
  parseDecimalToCents,
  parsePercentToBasisPoints,
} from '@potenza/shared';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MAX_CURRENCY_INTEGER_DIGITS = 10; // DECIMAL(12,2) -> ate 9.999.999.999,99

/**
 * Remove qualquer caractere nao numerico e opcionalmente limita o tamanho.
 */
export function sanitizeDigitsOnly(raw: string, maxLength?: number): string {
  const digits = raw.replace(/\D/g, '');
  return typeof maxLength === 'number' ? digits.slice(0, maxLength) : digits;
}

/**
 * Sincroniza tanto o estado reativo Vue quanto o valor DOM real do <input>,
 * garantindo bloqueio imediato de caracteres invalidos em digitacao e colagem (Ctrl+V)
 * mesmo quando o valor sanitizado e igual ao estado anterior.
 */
export function applyMaskedInputEvent(
  event: Event,
  sanitizer: (raw: string) => string,
  assign: (sanitized: string) => void,
): void {
  const target = event.target as HTMLInputElement | null;
  const raw = target?.value ?? '';
  const sanitized = sanitizer(raw);
  assign(sanitized);
  if (target && target.value !== sanitized) {
    target.value = sanitized;
  }
}

/**
 * Intercepta colagem (Ctrl+V) ANTES do truncamento por `maxlength` do navegador,
 * removendo prefixos/letras invalidas (ex.: "CPF: 529.982.247-25", "R$ 1.250,50",
 * "+55 (21) 98888-7777") e aplicando a mascara completa sem perder digitos finais.
 */
export function applyMaskedPasteEvent(
  event: ClipboardEvent,
  sanitizer: (raw: string) => string,
  assign: (sanitized: string) => void,
): void {
  const target = event.target as HTMLInputElement | null;
  const pasted = event.clipboardData?.getData('text');
  if (!target || typeof pasted !== 'string') {
    return;
  }
  event.preventDefault();
  const start = target.selectionStart ?? target.value.length;
  const end = target.selectionEnd ?? target.value.length;
  const combined = `${target.value.slice(0, start)}${pasted}${target.value.slice(end)}`;
  const sanitized = sanitizer(combined);
  assign(sanitized);
  if (target.value !== sanitized) {
    target.value = sanitized;
  }
  target.dispatchEvent(new Event('input', { bubbles: true }));
}

// -----------------------------------------------------------------------------
// CPF (11 digitos -> 000.000.000-00)
// -----------------------------------------------------------------------------

export function sanitizeCpfInput(raw: string): string {
  return sanitizeDigitsOnly(raw, 11);
}

export function maskCpf(raw: string): string {
  const digits = sanitizeCpfInput(raw);
  if (digits.length <= 3) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 3)}.${digits.slice(3)}`;
  if (digits.length <= 9) {
    return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6)}`;
  }
  return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9, 11)}`;
}

export function validateCpfRule(value: string, required = true): true | string {
  const digits = sanitizeCpfInput(value);
  if (!digits) {
    return required ? 'Informe o CPF (11 dígitos).' : true;
  }
  if (digits.length < 11) {
    return 'CPF incompleto. Informe os 11 dígitos.';
  }
  return isValidCpf(digits) ? true : 'CPF inválido. Verifique os números informados.';
}

// -----------------------------------------------------------------------------
// CNPJ (14 digitos -> 00.000.000/0001-00)
// -----------------------------------------------------------------------------

export function sanitizeCnpjInput(raw: string): string {
  return sanitizeDigitsOnly(raw, 14);
}

export function maskCnpj(raw: string): string {
  const digits = sanitizeCnpjInput(raw);
  if (digits.length <= 2) return digits;
  if (digits.length <= 5) return `${digits.slice(0, 2)}.${digits.slice(2)}`;
  if (digits.length <= 8) {
    return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5)}`;
  }
  if (digits.length <= 12) {
    return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8)}`;
  }
  return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12, 14)}`;
}

export function validateCnpjRule(value: string, required = false): true | string {
  const digits = sanitizeCnpjInput(value);
  if (!digits) {
    return required ? 'Informe o CNPJ (14 dígitos).' : true;
  }
  if (digits.length < 14) {
    return 'CNPJ incompleto. Informe os 14 dígitos.';
  }
  return isValidCnpj(digits) ? true : 'CNPJ inválido. Verifique os números informados.';
}

// -----------------------------------------------------------------------------
// MOEDA BRL (R$) — bloqueia letras, e/E, +, -, simbolos; ate 2 casas decimais
// -----------------------------------------------------------------------------

function sanitizeDecimalString(raw: string, maxIntegerDigits: number): string {
  const cleaned = raw.replace(/[^\d.,]/g, '');
  if (!cleaned) return '';

  const hasComma = cleaned.includes(',');
  const hasDot = cleaned.includes('.');

  // Colagem no padrao brasileiro com milhar e decimal (ex.: "1.250,50") ou US ("1,250.50")
  if (hasComma && hasDot) {
    const lastComma = cleaned.lastIndexOf(',');
    const lastDot = cleaned.lastIndexOf('.');
    const sepIdx = Math.max(lastComma, lastDot);
    const sepChar = cleaned[sepIdx]!;
    const intPart = cleaned.slice(0, sepIdx).replace(/[^\d]/g, '').slice(0, maxIntegerDigits);
    const fracPart = cleaned
      .slice(sepIdx + 1)
      .replace(/[^\d]/g, '')
      .slice(0, 2);
    return `${intPart || '0'}${sepChar}${fracPart}`;
  }

  const sepChar = hasComma ? ',' : hasDot ? '.' : null;
  if (!sepChar) {
    return cleaned.slice(0, maxIntegerDigits);
  }

  const parts = cleaned.split(sepChar);
  // Caso de colagem de milhares sem casa decimal (ex.: "1.250.000")
  if (
    sepChar === '.' &&
    parts.length > 2 &&
    parts.slice(1).every((segment) => segment.length === 3)
  ) {
    return parts.join('').slice(0, maxIntegerDigits);
  }

  const intPart = (parts[0] ?? '').slice(0, maxIntegerDigits);
  const fracPart = parts.slice(1).join('').slice(0, 2);
  return `${intPart || '0'}${sepChar}${fracPart}`;
}

/**
 * Sanitiza entrada monetaria em tempo real (digitacao e colagem):
 * remove letras (inclusive e/E), sinais (+/-) e simbolos, permitindo
 * apenas digitos e no maximo 1 separador decimal (',' ou '.') com ate 2 casas.
 */
export function sanitizeCurrencyInput(raw: string): string {
  return sanitizeDecimalString(raw, MAX_CURRENCY_INTEGER_DIGITS);
}

/**
 * Converte texto monetario para string decimal canonica ("1250.50") usando aritmetica
 * exata em centavos de @potenza/shared. Rejeita valores negativos, letras ou vazios.
 */
export function toCanonicalCurrencyDecimal(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // Rejeita explicitamente sinais negativos/positivos ou letras/notacao cientifica
  if (/[a-zA-Z+-]/.test(trimmed)) {
    return null;
  }

  const sanitized = sanitizeCurrencyInput(trimmed);
  if (!sanitized) return null;

  const normalized = sanitized.replace(',', '.');
  const withFraction = normalized.endsWith('.') ? `${normalized}00` : normalized;
  if (!/^\d{1,10}(?:\.\d{1,2})?$/.test(withFraction)) {
    return null;
  }

  try {
    const cents = parseDecimalToCents(withFraction);
    return formatCentsToDecimal(cents);
  } catch {
    return null;
  }
}

/**
 * Converte string monetaria (ex.: "1.250,50", "1250,50", "1250.50") para numero finito >= 0
 * sem ruido de ponto flutuante (baseado em centavos inteiros). Retorna null se invalido.
 */
export function parseCurrencyInput(raw: string): number | null {
  const canonical = toCanonicalCurrencyDecimal(raw);
  if (!canonical) return null;
  const cents = parseDecimalToCents(canonical);
  const value = cents / 100;
  return Number.isFinite(value) && value >= 0 ? value : null;
}

/**
 * Formata entrada monetaria valida para exibicao limpa no input (2 casas decimais, ex.: "1250.50").
 */
export function formatCurrencyInput(raw: string): string {
  const canonical = toCanonicalCurrencyDecimal(raw);
  return canonical ?? sanitizeCurrencyInput(raw);
}

export function validateCurrencyRule(value: string, required = true): true | string {
  const trimmed = value.trim();
  if (!trimmed) {
    return required ? 'Informe um valor monetário válido (ex.: 450.00).' : true;
  }
  return toCanonicalCurrencyDecimal(trimmed) !== null
    ? true
    : 'Informe um valor válido (maior ou igual a zero, até 2 casas decimais).';
}

// -----------------------------------------------------------------------------
// PERCENTUAIS (%) — 0.00 a 100.00, ate 2 casas decimais
// -----------------------------------------------------------------------------

export function sanitizePercentageInput(raw: string): string {
  return sanitizeDecimalString(raw, 3);
}

export function toCanonicalPercentageDecimal(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || /[a-zA-Z+-]/.test(trimmed)) {
    return null;
  }

  const sanitized = sanitizePercentageInput(trimmed);
  if (!sanitized) return null;

  const normalized = sanitized.replace(',', '.');
  const withFraction = normalized.endsWith('.') ? `${normalized}00` : normalized;
  if (!/^\d{1,3}(?:\.\d{1,2})?$/.test(withFraction)) {
    return null;
  }

  try {
    const bps = parsePercentToBasisPoints(withFraction);
    return formatCentsToDecimal(bps);
  } catch {
    return null;
  }
}

export function parsePercentageInput(raw: string): number | null {
  const canonical = toCanonicalPercentageDecimal(raw);
  if (!canonical) return null;
  const bps = parsePercentToBasisPoints(canonical);
  const value = bps / 100;
  return Number.isFinite(value) && value >= 0 && value <= 100 ? value : null;
}

export function validatePercentageRule(value: string, required = true): true | string {
  const trimmed = value.trim();
  if (!trimmed) {
    return required ? 'Informe um percentual entre 0 e 100.' : true;
  }
  return toCanonicalPercentageDecimal(trimmed) !== null
    ? true
    : 'Percentual inválido. Informe um valor entre 0 e 100 (até 2 casas decimais).';
}

// -----------------------------------------------------------------------------
// TELEFONE BRASILEIRO (10 ou 11 digitos -> (00) 0000-0000 / (00) 00000-0000)
// -----------------------------------------------------------------------------

export function sanitizePhoneInput(raw: string): string {
  const trimmed = raw.trim();
  const allDigits = trimmed.replace(/\D/g, '');
  if (
    trimmed.startsWith('+') &&
    allDigits.startsWith('55') &&
    allDigits.length >= 12 &&
    allDigits.length <= 13
  ) {
    return allDigits.slice(2, 13);
  }
  return allDigits.slice(0, 11);
}

export function maskPhone(raw: string): string {
  const digits = sanitizePhoneInput(raw);
  if (digits.length === 0) return '';
  if (digits.length <= 2) return `(${digits}`;
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7, 11)}`;
}

export function validatePhoneRule(value: string, required = false): true | string {
  const digits = sanitizePhoneInput(value);
  if (!digits) {
    return required ? 'Informe um telefone com DDD (10 ou 11 dígitos).' : true;
  }
  return digits.length === 10 || digits.length === 11
    ? true
    : 'Telefone incompleto. Informe DDD + 8 ou 9 dígitos.';
}

// -----------------------------------------------------------------------------
// CODIGOS ESTRUTURADOS (Placa/Chassi, Pedido/RC, IE, Codigo Loja, E-mail)
// -----------------------------------------------------------------------------

/**
 * Placa (Mercosul ou antiga) e Chassi: permite letras maiusculas, numeros e hifen.
 */
export function sanitizePlateOrChassisInput(raw: string, maxLength = 32): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, maxLength);
}

/**
 * N Pedido / O.S. e N RC: preserva letras, numeros, espacos, '.', '_', '-', '/'.
 */
export function sanitizeReferenceCodeInput(raw: string, maxLength = 64): string {
  return raw.replace(/[^A-Za-z0-9 ._\-/]/g, '').slice(0, maxLength);
}

/**
 * Inscricao Estadual (IE): aceita apenas digitos, '.', '-', '/' ou o literal "ISENTO".
 */
export function sanitizeStateRegistrationInput(raw: string): string {
  const trimmedStart = raw.replace(/^\s+/, '');
  if (/^[a-zA-Z]/.test(trimmedStart)) {
    const letters = trimmedStart.toUpperCase().replace(/[^A-Z]/g, '');
    const target = 'ISENTO';
    let prefix = '';
    for (let i = 0; i < letters.length && i < target.length; i += 1) {
      if (letters[i] === target[i]) {
        prefix += letters[i];
      } else {
        break;
      }
    }
    return prefix;
  }
  return trimmedStart.replace(/[^\d.\-/]/g, '').slice(0, 25);
}

export function validateStateRegistrationRule(value: string): true | string {
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (trimmed.toUpperCase() === 'ISENTO') return true;
  return /^[\d.\-/]+$/.test(trimmed) && /\d/.test(trimmed)
    ? true
    : 'Informe apenas números, pontuação ou ISENTO.';
}

/**
 * Codigo de loja/bandeira: normaliza maiusculas e permite letras, numeros, '_' e '-'.
 */
export function sanitizeStoreCodeInput(raw: string, maxLength = 32): string {
  return raw
    .toUpperCase()
    .replace(/\s+/g, '_')
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, maxLength);
}

export function validateEmailRule(value: string, required = true): true | string {
  const trimmed = value.trim().toLowerCase();
  if (!trimmed) {
    return required ? 'Informe o e-mail corporativo.' : true;
  }
  return EMAIL_REGEX.test(trimmed)
    ? true
    : 'Informe um e-mail válido (ex.: nome@aepotenza.com.br).';
}
