import { PixKeyType, VendorCommissionMode, VendorRoleType } from '@potenza/shared';
import {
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
  IsValidMoneyDecimal,
  IsValidPercentDecimal,
} from '../../../common/validators/domain.validators';

export class QuickCreateVendorDto {
  @IsString()
  @IsNotEmpty({ message: 'Informe o nome do vendedor.' })
  @MinLength(2, { message: 'Nome deve ter ao menos 2 caracteres.' })
  @MaxLength(120)
  name!: string;

  @IsEnum(VendorRoleType, { message: 'Categoria inválida (AC, Veic ou Ambos).' })
  roleType!: VendorRoleType;

  @IsOptional()
  @IsEnum(PixKeyType, { message: 'Tipo de chave Pix inválido.' })
  pixKeyType?: PixKeyType;

  @IsString()
  @IsNotEmpty({ message: 'Informe a chave Pix do vendedor.' })
  @MaxLength(160)
  pixKey!: string;

  @IsUUID(undefined, { message: 'Selecione uma concessionária válida.' })
  storeId!: string;

  @IsOptional()
  @IsBoolean()
  allStores?: boolean;

  @IsOptional()
  @IsEnum(VendorCommissionMode, {
    message: 'Modelo de comissão inválido.',
  })
  commissionMode?: VendorCommissionMode;

  @IsOptional()
  @IsString()
  @IsValidPercentDecimal({
    message: 'O percentual de comissão deve estar entre 0,00% e 100,00% (ex.: 6,50).',
  })
  commissionRatePct?: string | null;

  @IsOptional()
  @IsString()
  @IsValidMoneyDecimal({
    message: 'O valor fixo de comissão deve ser um valor válido (ex.: 120,00).',
  })
  commissionFixedAmount?: string | null;
}
