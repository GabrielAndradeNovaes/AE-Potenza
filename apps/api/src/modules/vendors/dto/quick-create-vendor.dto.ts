import { PixKeyType, VendorCommissionMode, VendorRoleType } from '@potenza/shared';
import {
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

const DECIMAL_REGEX = /^\d+(?:\.\d{1,2})?$/;

export class QuickCreateVendorDto {
  @IsString()
  @IsNotEmpty({ message: 'Informe o nome do vendedor.' })
  @MinLength(2, { message: 'Nome deve ter ao menos 2 caracteres.' })
  @MaxLength(120)
  name!: string;

  @IsEnum(VendorRoleType, { message: 'Categoria invalida (AC, VEIC ou AMBOS).' })
  roleType!: VendorRoleType;

  @IsOptional()
  @IsEnum(PixKeyType, { message: 'Tipo de chave Pix invalido.' })
  pixKeyType?: PixKeyType;

  @IsString()
  @IsNotEmpty({ message: 'Informe a chave Pix do vendedor.' })
  @MaxLength(160)
  pixKey!: string;

  @IsUUID(undefined, { message: 'storeId deve ser um UUID valido.' })
  storeId!: string;

  @IsOptional()
  @IsBoolean()
  allStores?: boolean;

  @IsOptional()
  @IsEnum(VendorCommissionMode, {
    message: 'Modelo de comissao invalido (DEFAULT, PERCENT ou FIXED_PER_ORDER).',
  })
  commissionMode?: VendorCommissionMode;

  @IsOptional()
  @IsString()
  @Matches(DECIMAL_REGEX, { message: 'Percentual de comissao deve ser numerico (ex.: "6.50").' })
  commissionRatePct?: string | null;

  @IsOptional()
  @IsString()
  @Matches(DECIMAL_REGEX, { message: 'Valor fixo de comissao deve ser numerico (ex.: "120.00").' })
  commissionFixedAmount?: string | null;
}
