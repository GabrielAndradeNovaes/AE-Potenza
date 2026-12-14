import { HttpException, HttpStatus } from '@nestjs/common';
import type { ProblemDetailsErrorItem } from '@potenza/shared';

export class DomainException extends HttpException {
  constructor(params: {
    status: HttpStatus;
    code: string;
    title: string;
    detail: string;
    errors?: ProblemDetailsErrorItem[];
  }) {
    super(
      {
        error: params.title,
        message: params.detail,
        code: params.code,
        ...(params.errors && params.errors.length > 0 ? { errors: params.errors } : {}),
      },
      params.status,
    );
  }
}
