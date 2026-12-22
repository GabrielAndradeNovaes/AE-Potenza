import {
  IsBoolean,
  IsBooleanString,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import {
  IsCnpjFormatField,
  IsValidBrPhone,
  IsValidStateRegistration,
} from '../../../common/validators/domain.validators';

export class ListStoresQueryDto {
  @IsOptional()
  @IsBooleanString({ message: 'Parâmetro de inativos inválido.' })
  includeInactive?: string;
}

export class CreateStoreDto {
  @IsOptional()
  @IsUUID('4', { message: 'Selecione uma bandeira válida.' })
  brandId?: string;

  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(24)
  @Matches(/^[A-Za-z0-9_-]+$/, {
    message: 'O código da bandeira deve conter apenas letras, números, "_" ou "-".',
  })
  newBrandCode?: string;

  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(60)
  newBrandName?: string;

  @IsString()
  @IsNotEmpty({ message: 'Informe o código da loja (ex.: FIAT_NP).' })
  @MinLength(2)
  @MaxLength(32)
  @Matches(/^[A-Za-z0-9_-]+$/, {
    message: 'O código da loja deve conter apenas letras, números, "_" ou "-".',
  })
  code!: string;

  @IsString()
  @IsNotEmpty({ message: 'Informe o nome da concessionária.' })
  @MinLength(2)
  @MaxLength(80)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(180)
  legalName?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(24)
  @IsCnpjFormatField()
  cnpj?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  @IsValidStateRegistration()
  stateRegistration?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  address?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  @IsValidBrPhone()
  phone?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  managerName?: string | null;
}

export class UpdateStoreDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(180)
  legalName?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(24)
  @IsCnpjFormatField()
  cnpj?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  @IsValidStateRegistration()
  stateRegistration?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  address?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  @IsValidBrPhone()
  phone?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  managerName?: string | null;
}

export class UpdateStoreStatusDto {
  @IsBoolean({ message: 'Informe um status válido (ativo ou inativo).' })
  isActive!: boolean;
}
