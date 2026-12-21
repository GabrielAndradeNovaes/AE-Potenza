import { parseDecimalToCents, parsePercentToBasisPoints } from '@potenza/shared';
import { type ValidationOptions, registerDecorator } from 'class-validator';

const CPF_FORMAT_REGEX = /^(?:\d{11}|\d{3}\.\d{3}\.\d{3}-\d{2})$/;
const CNPJ_FORMAT_REGEX = /^(?:\d{14}|\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2})$/;
const MONEY_DECIMAL_REGEX = /^\d{1,10}(?:\.\d{1,2})?$/;
const PERCENT_DECIMAL_REGEX = /^\d{1,3}(?:\.\d{1,2})?$/;
const PHONE_ALLOWED_CHARS_REGEX = /^[+\d()\s-]+$/;
const STATE_REGISTRATION_DIGITS_REGEX = /^[\d.\-/]+$/;

export interface AllowEmptyOptions {
  allowEmpty?: boolean;
}

/**
 * Valida formato numerico de CPF no DTO (11 digitos puros ou 000.000.000-00),
 * bloqueando letras, simbolos e comprimentos invalidos ja na camada HTTP (400).
 * A verificacao de digito verificador (Modulo 11) permanece no dominio (422).
 */
export function IsCpfFormatField(
  options?: AllowEmptyOptions,
  validationOptions?: ValidationOptions,
): PropertyDecorator {
  const allowEmpty = options?.allowEmpty ?? false;
  return (object: object, propertyName: string | symbol) => {
    registerDecorator({
      name: 'isCpfFormatField',
      target: object.constructor,
      propertyName: String(propertyName),
      options: {
        message: 'Informe um CPF numerico valido com 11 digitos (ex.: 000.000.000-00).',
        ...validationOptions,
      },
      validator: {
        validate(value: unknown): boolean {
          if (typeof value !== 'string') return false;
          const trimmed = value.trim();
          if (allowEmpty && trimmed === '') return true;
          return CPF_FORMAT_REGEX.test(trimmed);
        },
      },
    });
  };
}

/**
 * Valida formato numerico de CNPJ no DTO (14 digitos puros ou 00.000.000/0001-00),
 * bloqueando letras, simbolos e comprimentos invalidos ja na camada HTTP (400).
 * A verificacao de digito verificador (Modulo 11) permanece no dominio (422).
 */
export function IsCnpjFormatField(
  options?: AllowEmptyOptions,
  validationOptions?: ValidationOptions,
): PropertyDecorator {
  const allowEmpty = options?.allowEmpty ?? true;
  return (object: object, propertyName: string | symbol) => {
    registerDecorator({
      name: 'isCnpjFormatField',
      target: object.constructor,
      propertyName: String(propertyName),
      options: {
        message: 'Informe um CNPJ numerico valido com 14 digitos (ex.: 00.000.000/0001-00).',
        ...validationOptions,
      },
      validator: {
        validate(value: unknown): boolean {
          if (typeof value !== 'string') return false;
          const trimmed = value.trim();
          if (allowEmpty && trimmed === '') return true;
          return CNPJ_FORMAT_REGEX.test(trimmed);
        },
      },
    });
  };
}

/**
 * Valida valor monetario decimal nao negativo compativel com DECIMAL(12,2) em centavos inteiros.
 * Rejeita letras, notacao cientifica (e/E), negativos, +, NaN, Infinity e mais de 2 casas decimais.
 */
export function IsValidMoneyDecimal(validationOptions?: ValidationOptions): PropertyDecorator {
  return (object: object, propertyName: string | symbol) => {
    registerDecorator({
      name: 'isValidMoneyDecimal',
      target: object.constructor,
      propertyName: String(propertyName),
      options: {
        message:
          'Informe um valor monetario decimal nao negativo valido com ate 2 casas (ex.: 450.00).',
        ...validationOptions,
      },
      validator: {
        validate(value: unknown): boolean {
          if (typeof value !== 'string') return false;
          if (!MONEY_DECIMAL_REGEX.test(value)) return false;
          try {
            const cents = parseDecimalToCents(value);
            return Number.isSafeInteger(cents) && cents >= 0;
          } catch {
            return false;
          }
        },
      },
    });
  };
}

/**
 * Valida percentual decimal estritamente entre 0.00 e 100.00 com ate 2 casas decimais
 * usando basis points inteiros de @potenza/shared.
 */
export function IsValidPercentDecimal(validationOptions?: ValidationOptions): PropertyDecorator {
  return (object: object, propertyName: string | symbol) => {
    registerDecorator({
      name: 'isValidPercentDecimal',
      target: object.constructor,
      propertyName: String(propertyName),
      options: {
        message: 'Informe um percentual valido entre 0.00 e 100.00 com ate 2 casas decimais.',
        ...validationOptions,
      },
      validator: {
        validate(value: unknown): boolean {
          if (typeof value !== 'string') return false;
          if (!PERCENT_DECIMAL_REGEX.test(value)) return false;
          try {
            const bps = parsePercentToBasisPoints(value);
            return Number.isSafeInteger(bps) && bps >= 0 && bps <= 10000;
          } catch {
            return false;
          }
        },
      },
    });
  };
}

/**
 * Valida telefone brasileiro/internacional opcional, permitindo apenas digitos e
 * caracteres de formatacao (+, (, ), espaco e hifen) com 8 a 15 digitos.
 */
export function IsValidBrPhone(validationOptions?: ValidationOptions): PropertyDecorator {
  return (object: object, propertyName: string | symbol) => {
    registerDecorator({
      name: 'isValidBrPhone',
      target: object.constructor,
      propertyName: String(propertyName),
      options: {
        message:
          'Informe um telefone valido contendo apenas digitos e formatacao (ex.: (21) 99999-8888).',
        ...validationOptions,
      },
      validator: {
        validate(value: unknown): boolean {
          if (typeof value !== 'string') return false;
          const trimmed = value.trim();
          if (trimmed === '') return true;
          if (!PHONE_ALLOWED_CHARS_REGEX.test(trimmed)) return false;
          const digits = trimmed.replace(/\D/g, '');
          return digits.length >= 8 && digits.length <= 15;
        },
      },
    });
  };
}

/**
 * Valida Inscricao Estadual opcional: aceita "ISENTO" ou digitos com pontuacao (., -, /).
 */
export function IsValidStateRegistration(validationOptions?: ValidationOptions): PropertyDecorator {
  return (object: object, propertyName: string | symbol) => {
    registerDecorator({
      name: 'isValidStateRegistration',
      target: object.constructor,
      propertyName: String(propertyName),
      options: {
        message: 'Inscricao Estadual deve conter apenas numeros, ".", "-", "/" ou "ISENTO".',
        ...validationOptions,
      },
      validator: {
        validate(value: unknown): boolean {
          if (typeof value !== 'string') return false;
          const trimmed = value.trim();
          if (trimmed === '') return true;
          if (trimmed.toUpperCase() === 'ISENTO') return true;
          return STATE_REGISTRATION_DIGITS_REGEX.test(trimmed) && /\d/.test(trimmed);
        },
      },
    });
  };
}
