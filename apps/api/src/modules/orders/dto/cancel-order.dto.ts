import { MIN_CANCELLATION_REASON_LENGTH } from '@potenza/shared';
import { Transform, Type } from 'class-transformer';
import { IsInt, IsString, MaxLength, Min, MinLength } from 'class-validator';

export class CancelOrderDto {
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Informe o motivo do cancelamento.' })
  @MinLength(MIN_CANCELLATION_REASON_LENGTH, {
    message: `O motivo do cancelamento deve ter no minimo ${MIN_CANCELLATION_REASON_LENGTH} caracteres.`,
  })
  @MaxLength(1000)
  reason!: string;

  @Type(() => Number)
  @IsInt({ message: 'Informe a versao atual da O.S.' })
  @Min(1)
  version!: number;
}
