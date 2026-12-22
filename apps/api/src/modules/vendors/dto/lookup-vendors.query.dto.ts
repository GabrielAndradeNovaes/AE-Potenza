import { CommissionVendorRole } from '@potenza/shared';
import { IsEnum, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class LookupVendorsQueryDto {
  @IsUUID(undefined, { message: 'Selecione uma concessionária válida.' })
  storeId!: string;

  @IsEnum(CommissionVendorRole, { message: 'Informe o tipo AC ou Veic.' })
  type!: CommissionVendorRole;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  q?: string;
}
