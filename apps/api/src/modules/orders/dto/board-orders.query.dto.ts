import { ServiceCategory } from '@potenza/shared';
import { IsEnum, IsOptional, IsString, IsUUID, Matches, MaxLength } from 'class-validator';

export class BoardOrdersQueryDto {
  @IsEnum(ServiceCategory, { message: 'Informe a categoria operacional (GERAL ou INSULFILM).' })
  category!: ServiceCategory;

  @IsOptional()
  @IsUUID()
  brandId?: string;

  @IsOptional()
  @IsUUID()
  storeId?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'date deve estar no formato YYYY-MM-DD.' })
  date?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;
}
