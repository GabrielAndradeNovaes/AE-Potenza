import { UserRole } from '@potenza/shared';
import {
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEmail,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';

export class UpdateUserDto {
  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(120)
  fullName?: string;

  @IsOptional()
  @IsEmail({}, { message: 'Informe um e-mail valido.' })
  @MaxLength(160)
  email?: string;

  @IsOptional()
  @IsEnum(UserRole, { message: 'Perfil de acesso invalido.' })
  role?: UserRole;

  @IsOptional()
  @IsBoolean()
  allStores?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsUUID(undefined, { each: true, message: 'IDs de loja devem ser UUIDs validos.' })
  storeIds?: string[];
}
