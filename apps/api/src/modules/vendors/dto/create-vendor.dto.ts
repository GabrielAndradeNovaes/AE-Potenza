import { PixKeyType, VendorCommissionMode, VendorRoleType } from '@potenza/shared';
import {
  ArrayUnique,
  IsArray,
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

export class CreateVendorDto {
  @IsString()
  @IsNotEmpty({ message: 'Informe o nome do vendedor.' })
  @MinLength(2, { message: 'Nome deve ter ao menos 2 caracteres.' })
  @MaxLength(120)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(18)
  cpf?: string | null;

  @IsEnum(VendorRoleType, { message: 'Categoria invalida (AC, VEIC ou AMBOS).' })
  roleType!: VendorRoleType;

  @IsOptional()
  @IsEnum(PixKeyType, { message: 'Tipo de chave Pix invalido.' })
  pixKeyType?: PixKeyType;

  @IsString()
  @IsNotEmpty({ message: 'Informe a chave Pix do vendedor.' })
  @MaxLength(160)
  pixKey!: string;

  @IsOptional()
  @IsEnum(VendorCommissionMode, {
    message: 'Modelo de comissao invalido (DEFAULT, PERCENT ou FIXED_PER_ORDER).',
  })
  commissionMode?: VendorCommissionMode;

  @IsOptional()
  @IsString()
  @Matches(DECIMAL_REGEX, { message: 'Percentual de comissao invalido (ex.: "6.50").' })
  commissionRatePct?: string | null;

  @IsOptional()
  @IsString()
  @Matches(DECIMAL_REGEX, { message: 'Valor fixo de comissao invalido (ex.: "120.00").' })
  commissionFixedAmount?: string | null;

  @IsBoolean()
  allStores!: boolean;

  @IsArray()
  @ArrayUnique()
  @IsUUID(undefined, { each: true, message: 'IDs de loja devem ser UUIDs validos.' })
  storeIds!: string[];
}
