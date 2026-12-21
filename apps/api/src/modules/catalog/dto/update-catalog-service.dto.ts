import { ServiceCategory } from '@potenza/shared';
import { Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { IsValidMoneyDecimal } from '../../../common/validators/domain.validators';

export class UpdateCatalogServiceDto {
  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(140)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string | null;

  @IsOptional()
  @IsEnum(ServiceCategory)
  category?: ServiceCategory;

  @IsOptional()
  @IsString()
  @IsValidMoneyDecimal({
    message: 'Informe o preco-base em formato decimal nao negativo valido (ex.: 450.00).',
  })
  defaultPrice?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(5)
  @Max(2880)
  estimatedMinutes?: number;
}
