import { PixKeyType } from '../enums';

/**
 * Remove caracteres nao numericos de CPF/CNPJ/telefone.
 */
export function normalizeDigits(value: string): string {
  return value.replace(/\D/g, '');
}

/**
 * Mascara CPF para exibicao conforme diretriz LGPD: "***.456.789-**".
 */
export function maskCpf(cpf: string): string {
  const digits = normalizeDigits(cpf);
  if (digits.length !== 11) {
    return '***';
  }
  return `***.${digits.slice(3, 6)}.${digits.slice(6, 9)}-**`;
}

/**
 * Mascara e-mail corporativo/pessoal: "jo***@dominio.com.br".
 */
export function maskEmail(email: string): string {
  const trimmed = email.trim();
  const atIndex = trimmed.indexOf('@');
  if (atIndex <= 0) {
    return '***';
  }
  const local = trimmed.slice(0, atIndex);
  const domain = trimmed.slice(atIndex);
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}***${domain}`;
}

/**
 * Mascara chave Pix para exibicao em listagens gerenciais.
 */
export function maskPixKey(key: string, type: PixKeyType): string {
  const trimmed = key.trim();
  if (!trimmed) {
    return '***';
  }
  switch (type) {
    case PixKeyType.CPF:
      return maskCpf(trimmed);
    case PixKeyType.EMAIL:
      return maskEmail(trimmed);
    case PixKeyType.PHONE: {
      const digits = normalizeDigits(trimmed);
      if (digits.length < 4) return '***';
      return `***${digits.slice(-4)}`;
    }
    case PixKeyType.CNPJ: {
      const digits = normalizeDigits(trimmed);
      if (digits.length !== 14) return '***';
      return `**.${digits.slice(2, 5)}.***/****-${digits.slice(12)}`;
    }
    case PixKeyType.EVP:
    default:
      if (trimmed.length <= 8) return '***';
      return `${trimmed.slice(0, 4)}***${trimmed.slice(-4)}`;
  }
}

const CSV_FORMULA_PREFIX_REGEX = /^[=+\-@\t\r]/;

/**
 * Protege celulas CSV contra Formula Injection (Excel / LibreOffice).
 */
export function sanitizeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) {
    return '';
  }
  const str = String(value);
  const safe = CSV_FORMULA_PREFIX_REGEX.test(str) ? `'${str}` : str;
  const escaped = safe.replace(/"/g, '""');
  return `"${escaped}"`;
}
