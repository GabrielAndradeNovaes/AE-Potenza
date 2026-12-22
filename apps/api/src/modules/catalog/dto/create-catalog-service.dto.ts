import { ServiceCategory } from '@potenza/shared';
import { Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { IsValidMoneyDecimal } from '../../../common/validators/domain.validators';

export class CreateCatalogServiceDto {
  @IsOptional()
  @IsString()
  @MaxLength(32)
  code?: string;

  @IsString()
  @IsNotEmpty({ message: 'Informe o nome do serviço.' })
  @MinLength(3, { message: 'O nome do serviço deve ter ao menos 3 caracteres.' })
  @MaxLength(140)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string | null;

  @IsEnum(ServiceCategory, { message: 'Fila operacional inválida (Geral ou Insulfilm).' })
  category!: ServiceCategory;

  @IsString()
  @IsValidMoneyDecimal({
    message: 'Informe um preço-base válido (ex.: 450,00).',
  })
  defaultPrice!: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(5)
  @Max(2880)
  estimatedMinutes?: number;
}
