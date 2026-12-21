import { PixKeyType, VendorCommissionMode, VendorRoleType } from '@potenza/shared';
import {
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';
import {
  IsCpfFormatField,
  IsValidMoneyDecimal,
  IsValidPercentDecimal,
} from '../../../common/validators/domain.validators';

export class UpdateVendorDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(18)
  @IsCpfFormatField({ allowEmpty: true })
  cpf?: string | null;

  @IsOptional()
  @IsEnum(VendorRoleType)
  roleType?: VendorRoleType;

  @IsOptional()
  @IsEnum(PixKeyType)
  pixKeyType?: PixKeyType;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  pixKey?: string;

  @IsOptional()
  @IsEnum(VendorCommissionMode)
  commissionMode?: VendorCommissionMode;

  @IsOptional()
  @IsString()
  @IsValidPercentDecimal({
    message: 'Percentual de comissao deve estar entre 0.00 e 100.00 (ex.: "6.50").',
  })
  commissionRatePct?: string | null;

  @IsOptional()
  @IsString()
  @IsValidMoneyDecimal({
    message: 'Valor fixo de comissao deve ser um decimal nao negativo valido (ex.: "120.00").',
  })
  commissionFixedAmount?: string | null;

  @IsOptional()
  @IsBoolean()
  allStores?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  storeIds?: string[];
}
