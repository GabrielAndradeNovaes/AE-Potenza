import { CommissionVendorRole } from '@potenza/shared';
import { IsEnum, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class LookupVendorsQueryDto {
  @IsUUID(undefined, { message: 'Informe um storeId valido.' })
  storeId!: string;

  @IsEnum(CommissionVendorRole, { message: 'Informe o tipo AC ou VEIC.' })
  type!: CommissionVendorRole;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  q?: string;
}
