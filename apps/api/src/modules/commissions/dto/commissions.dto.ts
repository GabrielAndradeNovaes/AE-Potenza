import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import {
  CommissionClosingStatus,
  DEFAULT_PAGE_LIMIT,
  MAX_PAGE_LIMIT,
  MIN_CANCELLATION_REASON_LENGTH,
} from '@potenza/shared';
import { IsValidPercentDecimal } from '../../../common/validators/domain.validators';

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export class UpdateCommissionSettingsDto {
  @IsString()
  @IsValidPercentDecimal({
    message: 'acPercentage deve ser um percentual valido entre 0.00 e 100.00 (ex.: "5.00").',
  })
  acPercentage!: string;

  @IsString()
  @IsValidPercentDecimal({
    message: 'veicPercentage deve ser um percentual valido entre 0.00 e 100.00 (ex.: "2.00").',
  })
  veicPercentage!: string;

  @IsOptional()
  @IsBoolean()
  courtesyAppliesCommission?: boolean;
}

export class CommissionPreviewQueryDto {
  @IsOptional()
  @Matches(ISO_DATE_REGEX, { message: 'startDate deve estar no formato YYYY-MM-DD.' })
  startDate?: string;

  @IsOptional()
  @Matches(ISO_DATE_REGEX, { message: 'endDate deve estar no formato YYYY-MM-DD.' })
  endDate?: string;

  @IsOptional()
  @IsUUID('4', { message: 'brandId deve ser um UUID valido.' })
  brandId?: string;

  @IsOptional()
  @IsUUID('4', { message: 'storeId deve ser um UUID valido.' })
  storeId?: string;
}

export class CreateCommissionBatchDto {
  @Matches(ISO_DATE_REGEX, { message: 'startDate deve estar no formato YYYY-MM-DD.' })
  startDate!: string;

  @Matches(ISO_DATE_REGEX, { message: 'endDate deve estar no formato YYYY-MM-DD.' })
  endDate!: string;

  @IsOptional()
  @IsUUID('4', { message: 'brandId deve ser um UUID valido.' })
  brandId?: string | null;

  @IsOptional()
  @IsUUID('4', { message: 'storeId deve ser um UUID valido.' })
  storeId?: string | null;
}

export class ListCommissionBatchesQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE_LIMIT)
  limit?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE_LIMIT)
  pageSize?: number;

  @IsOptional()
  @IsEnum(CommissionClosingStatus)
  status?: CommissionClosingStatus;

  @IsOptional()
  @IsUUID('4')
  brandId?: string;

  @IsOptional()
  @IsUUID('4')
  storeId?: string;

  get effectiveLimit(): number {
    return this.pageSize ?? this.limit ?? DEFAULT_PAGE_LIMIT;
  }
}

export class MarkCommissionEntryPaidDto {
  @IsOptional()
  @IsString()
  @MaxLength(120, { message: 'paymentReference deve ter no maximo 120 caracteres.' })
  paymentReference?: string | null;
}

export class ReverseCommissionEntryDto {
  @IsString({ message: 'Informe o motivo do estorno.' })
  @MinLength(MIN_CANCELLATION_REASON_LENGTH, {
    message: `O motivo do estorno deve ter no minimo ${MIN_CANCELLATION_REASON_LENGTH} caracteres.`,
  })
  @MaxLength(500, { message: 'O motivo do estorno deve ter no maximo 500 caracteres.' })
  reason!: string;
}
