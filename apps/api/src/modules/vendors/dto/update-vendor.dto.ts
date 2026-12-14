import { PixKeyType, VendorRoleType } from '@potenza/shared';
import {
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';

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
  @IsBoolean()
  allStores?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  storeIds?: string[];
}
