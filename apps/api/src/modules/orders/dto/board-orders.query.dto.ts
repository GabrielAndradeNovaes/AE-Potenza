import { ServiceCategory } from '@potenza/shared';
import { IsEnum, IsOptional, IsString, IsUUID, Matches, MaxLength } from 'class-validator';

export class BoardOrdersQueryDto {
  @IsEnum(ServiceCategory, { message: 'Informe uma fila operacional válida (Geral ou Insulfilm).' })
  category!: ServiceCategory;

  @IsOptional()
  @IsUUID()
  brandId?: string;

  @IsOptional()
  @IsUUID()
  storeId?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Informe uma data válida.' })
  date?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;
}
