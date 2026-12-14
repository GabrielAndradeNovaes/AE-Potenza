import { MIN_CANCELLATION_REASON_LENGTH } from '@potenza/shared';
import { Transform, Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, MaxLength, Min, MinLength } from 'class-validator';

export class ApproveOrderDto {
  @Type(() => Number)
  @IsInt({ message: 'Informe a versao atual da O.S.' })
  @Min(1)
  version!: number;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(1000)
  decisionNotes?: string | null;
}

export class RejectOrderDto {
  @Type(() => Number)
  @IsInt({ message: 'Informe a versao atual da O.S.' })
  @Min(1)
  version!: number;

  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Informe o motivo da recusa.' })
  @MinLength(MIN_CANCELLATION_REASON_LENGTH, {
    message: `O motivo da recusa deve ter no minimo ${MIN_CANCELLATION_REASON_LENGTH} caracteres.`,
  })
  @MaxLength(1000)
  decisionNotes!: string;
}
