import { PixKeyType, VendorCommissionMode, VendorRoleType } from '@potenza/shared';
import {
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

const DECIMAL_REGEX = /^\d+(?:\.\d{1,2})?$/;

export class UpdateVendorDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(18)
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
  @Matches(DECIMAL_REGEX, { message: 'Percentual de comissao invalido (ex.: "6.50").' })
  commissionRatePct?: string | null;

  @IsOptional()
  @IsString()
  @Matches(DECIMAL_REGEX, { message: 'Valor fixo de comissao invalido (ex.: "120.00").' })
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
