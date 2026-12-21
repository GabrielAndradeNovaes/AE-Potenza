import { UserRole } from '@potenza/shared';
import {
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEmail,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';
import { IsCpfFormatField } from '../../../common/validators/domain.validators';

export class CreateUserDto {
  @IsString()
  @IsNotEmpty({ message: 'Informe o nome completo.' })
  @MinLength(3, { message: 'Nome completo deve ter ao menos 3 caracteres.' })
  @MaxLength(120)
  fullName!: string;

  @IsString()
  @IsNotEmpty({ message: 'Informe o CPF.' })
  @MaxLength(18)
  @IsCpfFormatField()
  cpf!: string;

  @IsEmail({}, { message: 'Informe um e-mail corporativo valido.' })
  @MaxLength(160)
  email!: string;

  @IsString()
  @MinLength(8, { message: 'Senha inicial deve ter no minimo 8 caracteres.' })
  @MaxLength(128)
  password!: string;

  @IsEnum(UserRole, { message: 'Perfil de acesso invalido.' })
  role!: UserRole;

  @IsBoolean()
  allStores!: boolean;

  @IsArray()
  @ArrayUnique()
  @IsUUID(undefined, { each: true, message: 'IDs de loja devem ser UUIDs validos.' })
  storeIds!: string[];

  @IsOptional()
  @IsBoolean()
  mustChangePassword?: boolean;
}
