import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus } from '@nestjs/common';
import type { ProblemDetails, ProblemDetailsErrorItem } from '@potenza/shared';
import type { Request, Response } from 'express';

interface HttpExceptionBody {
  message?: string | string[];
  error?: string;
  code?: string;
  errors?: ProblemDetailsErrorItem[];
}

@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  constructor(private readonly isProduction: boolean) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request & { id?: string }>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let title = 'Erro interno do servidor';
    let detail = 'Ocorreu um erro inesperado ao processar a requisicao.';
    let code = 'INTERNAL_SERVER_ERROR';
    let errors: ProblemDetailsErrorItem[] | undefined;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const rawBody = exception.getResponse();

      if (typeof rawBody === 'string') {
        title = rawBody;
        detail = rawBody;
        code = this.defaultCodeForStatus(status);
      } else if (typeof rawBody === 'object' && rawBody !== null) {
        const body = rawBody as HttpExceptionBody;
        title = body.error ?? HttpStatus[status] ?? 'Erro HTTP';
        code = body.code ?? this.defaultCodeForStatus(status);

        if (Array.isArray(body.message)) {
          detail = 'Um ou mais campos da requisicao sao invalidos.';
          errors = body.message.map((msg) => ({ message: msg }));
        } else if (typeof body.message === 'string') {
          detail = body.message;
        } else {
          detail = title;
        }

        if (Array.isArray(body.errors)) {
          errors = body.errors;
        }
      }
    } else if (!this.isProduction && exception instanceof Error) {
      detail = exception.message;
    }

    const correlationHeader = request.headers['x-correlation-id'];
    const correlationId =
      request.id ?? (typeof correlationHeader === 'string' ? correlationHeader : undefined);

    const payload: ProblemDetails = {
      type: `https://api.potenza.internal/errors/${code}`,
      title,
      status,
      detail,
      instance: request.originalUrl || request.url,
      code,
      ...(correlationId ? { correlationId } : {}),
      timestamp: new Date().toISOString(),
      ...(errors && errors.length > 0 ? { errors } : {}),
    };

    response.status(status).type('application/problem+json').json(payload);
  }

  private defaultCodeForStatus(status: number): string {
    switch (status) {
      case HttpStatus.BAD_REQUEST:
        return 'BAD_REQUEST';
      case HttpStatus.UNAUTHORIZED:
        return 'UNAUTHORIZED';
      case HttpStatus.FORBIDDEN:
        return 'FORBIDDEN';
      case HttpStatus.NOT_FOUND:
        return 'RESOURCE_NOT_FOUND';
      case HttpStatus.CONFLICT:
        return 'CONFLICT';
      case HttpStatus.UNPROCESSABLE_ENTITY:
        return 'UNPROCESSABLE_ENTITY';
      case HttpStatus.TOO_MANY_REQUESTS:
        return 'RATE_LIMIT_EXCEEDED';
      default:
        return 'INTERNAL_SERVER_ERROR';
    }
  }
}
