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

  @IsEmail({}, { message: 'Informe um e-mail corporativo válido.' })
  @MaxLength(160)
  email!: string;

  @IsString()
  @MinLength(8, { message: 'A senha inicial deve ter no mínimo 8 caracteres.' })
  @MaxLength(128)
  password!: string;

  @IsEnum(UserRole, { message: 'Perfil de acesso inválido.' })
  role!: UserRole;

  @IsBoolean()
  allStores!: boolean;

  @IsArray()
  @ArrayUnique()
  @IsUUID(undefined, { each: true, message: 'Selecione concessionárias válidas.' })
  storeIds!: string[];

  @IsOptional()
  @IsBoolean()
  mustChangePassword?: boolean;
}
