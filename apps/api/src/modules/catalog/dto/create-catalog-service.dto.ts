import { ServiceCategory } from '@potenza/shared';
import { Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class CreateCatalogServiceDto {
  @IsOptional()
  @IsString()
  @MaxLength(32)
  code?: string;

  @IsString()
  @IsNotEmpty({ message: 'Informe o nome do servico.' })
  @MinLength(3, { message: 'Nome do servico deve ter ao menos 3 caracteres.' })
  @MaxLength(140)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string | null;

  @IsEnum(ServiceCategory, { message: 'Categoria operacional invalida (GERAL ou INSULFILM).' })
  category!: ServiceCategory;

  @IsString()
  @Matches(/^\d+(?:\.\d{1,2})?$/, {
    message: 'Informe o preco-base em formato decimal valido (ex.: 450.00).',
  })
  defaultPrice!: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(5)
  @Max(2880)
  estimatedMinutes?: number;
}
