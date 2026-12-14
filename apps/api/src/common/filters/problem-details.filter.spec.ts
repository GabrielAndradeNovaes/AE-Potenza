import { HttpException, HttpStatus, type ArgumentsHost } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { PINO_REDACT_PATHS } from '../logging/pino.config';
import { ProblemDetailsFilter } from './problem-details.filter';

function createMockHost(requestOverrides: Record<string, unknown> = {}) {
  const json = vi.fn();
  const type = vi.fn().mockReturnValue({ json });
  const status = vi.fn().mockReturnValue({ type });

  const response = { status };
  const request = {
    originalUrl: '/api/v1/orders',
    url: '/api/v1/orders',
    headers: { 'x-correlation-id': 'corr-123' },
    ...requestOverrides,
  };

  const host = {
    switchToHttp: () => ({
      getResponse: () => response,
      getRequest: () => request,
    }),
  } as unknown as ArgumentsHost;

  return { host, status, type, json };
}

describe('ProblemDetailsFilter (RFC 7807)', () => {
  it('formats domain HttpExceptions using application/problem+json', () => {
    const filter = new ProblemDetailsFilter(true);
    const { host, status, type, json } = createMockHost();

    const exception = new HttpException(
      {
        error: 'Prazo urgente sem justificativa',
        message: 'Informe a justificativa de urgencia.',
        code: 'ORDER_URGENCY_JUSTIFICATION_REQUIRED',
      },
      HttpStatus.UNPROCESSABLE_ENTITY,
    );

    filter.catch(exception, host);

    expect(status).toHaveBeenCalledWith(422);
    expect(type).toHaveBeenCalledWith('application/problem+json');
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 422,
        code: 'ORDER_URGENCY_JUSTIFICATION_REQUIRED',
        correlationId: 'corr-123',
        instance: '/api/v1/orders',
      }),
    );
  });

  it('hides internal error messages in production mode', () => {
    const filter = new ProblemDetailsFilter(true);
    const { host, status, json } = createMockHost();

    filter.catch(new Error('SELECT * FROM users leaked SQL error'), host);

    expect(status).toHaveBeenCalledWith(500);
    const payload = json.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(payload.detail).not.toContain('leaked SQL');
    expect(payload.code).toBe('INTERNAL_SERVER_ERROR');
  });
});

describe('Pino LGPD redaction config', () => {
  it('redacts credentials, CPF, Pix keys and cookies', () => {
    expect(PINO_REDACT_PATHS).toContain('req.headers.authorization');
    expect(PINO_REDACT_PATHS).toContain('req.headers.cookie');
    expect(PINO_REDACT_PATHS).toContain('*.password');
    expect(PINO_REDACT_PATHS).toContain('*.cpf');
    expect(PINO_REDACT_PATHS).toContain('*.pixKey');
  });
});
