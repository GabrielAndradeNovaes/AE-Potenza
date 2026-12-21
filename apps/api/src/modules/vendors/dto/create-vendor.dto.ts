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
  MaxLength,
  MinLength,
} from 'class-validator';
import {
  IsCpfFormatField,
  IsValidMoneyDecimal,
  IsValidPercentDecimal,
} from '../../../common/validators/domain.validators';

export class CreateVendorDto {
  @IsString()
  @IsNotEmpty({ message: 'Informe o nome do vendedor.' })
  @MinLength(2, { message: 'Nome deve ter ao menos 2 caracteres.' })
  @MaxLength(120)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(18)
  @IsCpfFormatField({ allowEmpty: true })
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

  @IsBoolean()
  allStores!: boolean;

  @IsArray()
  @ArrayUnique()
  @IsUUID(undefined, { each: true, message: 'IDs de loja devem ser UUIDs validos.' })
  storeIds!: string[];
}
