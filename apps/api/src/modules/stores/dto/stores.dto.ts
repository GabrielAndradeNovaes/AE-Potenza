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
  @IsBooleanString({ message: 'includeInactive deve ser "true" ou "false".' })
  includeInactive?: string;
}

export class CreateStoreDto {
  @IsOptional()
  @IsUUID('4', { message: 'brandId deve ser um UUID valido.' })
  brandId?: string;

  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(24)
  @Matches(/^[A-Za-z0-9_-]+$/, {
    message: 'Codigo da bandeira deve conter apenas letras, numeros, "_" ou "-".',
  })
  newBrandCode?: string;

  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(60)
  newBrandName?: string;

  @IsString()
  @IsNotEmpty({ message: 'Informe o codigo da loja (ex.: FIAT_NP).' })
  @MinLength(2)
  @MaxLength(32)
  @Matches(/^[A-Za-z0-9_-]+$/, {
    message: 'Codigo da loja deve conter apenas letras, numeros, "_" ou "-".',
  })
  code!: string;

  @IsString()
  @IsNotEmpty({ message: 'Informe o nome da concessionaria.' })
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
  @IsBoolean({ message: 'isActive deve ser booleano.' })
  isActive!: boolean;
}
