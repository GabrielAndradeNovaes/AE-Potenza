import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { ProblemDetails, ProblemDetailsErrorItem } from '@potenza/shared';
import { Prisma } from '@prisma/client';
import type { Request, Response } from 'express';

interface HttpExceptionBody {
  message?: string | string[];
  error?: string;
  code?: string;
  errors?: ProblemDetailsErrorItem[];
}

@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  private readonly logger = new Logger(ProblemDetailsFilter.name);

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

      if (status === HttpStatus.SERVICE_UNAVAILABLE && this.isProduction) {
        title = 'Servico temporariamente indisponivel';
        detail = 'Uma dependencia critica da aplicacao esta temporariamente indisponivel.';
        code = 'SERVICE_UNAVAILABLE';
      } else if (typeof rawBody === 'string') {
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
    } else if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      const mapped = this.mapPrismaKnownError(exception);
      status = mapped.status;
      title = mapped.title;
      detail = mapped.detail;
      code = mapped.code;
    } else if (
      exception instanceof Prisma.PrismaClientValidationError ||
      exception instanceof Prisma.PrismaClientInitializationError
    ) {
      status = HttpStatus.INTERNAL_SERVER_ERROR;
      title = 'Erro interno de persistencia';
      detail = 'Nao foi possivel concluir a operacao no momento.';
      code = 'INTERNAL_SERVER_ERROR';
    } else if (!this.isProduction && exception instanceof Error) {
      detail = exception.message;
    }

    const correlationHeader = request.headers['x-correlation-id'];
    const correlationId =
      request.id ?? (typeof correlationHeader === 'string' ? correlationHeader : undefined);

    if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
      const errMessage = exception instanceof Error ? exception.message : String(exception);
      this.logger.error(
        `HTTP ${status} ${code} em ${request.method ?? 'HTTP'} ${request.originalUrl || request.url} (correlationId=${correlationId ?? '-'}): ${errMessage}`,
      );
    }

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

  private mapPrismaKnownError(error: Prisma.PrismaClientKnownRequestError): {
    status: number;
    title: string;
    detail: string;
    code: string;
  } {
    switch (error.code) {
      case 'P2002':
        return {
          status: HttpStatus.CONFLICT,
          title: 'Registro duplicado',
          detail: 'Ja existe um registro cadastrado com os identificadores informados.',
          code: 'UNIQUE_CONSTRAINT_CONFLICT',
        };
      case 'P2025':
        return {
          status: HttpStatus.NOT_FOUND,
          title: 'Registro nao encontrado',
          detail: 'O recurso solicitado nao foi encontrado ou ja foi alterado.',
          code: 'RESOURCE_NOT_FOUND',
        };
      case 'P2003':
        return {
          status: HttpStatus.CONFLICT,
          title: 'Violacao de integridade referencial',
          detail: 'Nao foi possivel concluir a operacao devido a vinculos ativos no sistema.',
          code: 'REFERENTIAL_INTEGRITY_CONFLICT',
        };
      default:
        return {
          status: HttpStatus.INTERNAL_SERVER_ERROR,
          title: 'Erro interno do servidor',
          detail: 'Ocorreu um erro inesperado ao processar a requisicao.',
          code: 'INTERNAL_SERVER_ERROR',
        };
    }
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
      case HttpStatus.SERVICE_UNAVAILABLE:
        return 'SERVICE_UNAVAILABLE';
      default:
        return 'INTERNAL_SERVER_ERROR';
    }
  }
}
