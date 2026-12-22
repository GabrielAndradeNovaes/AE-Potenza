import { OrderType } from '@potenza/shared';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { IsValidBrPhone, IsValidMoneyDecimal } from '../../../common/validators/domain.validators';

export class CreateOrderItemDto {
  @IsUUID(undefined, { message: 'Selecione um serviço válido.' })
  serviceId!: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(99)
  quantity?: number;

  @IsOptional()
  @IsString()
  @IsValidMoneyDecimal({
    message: 'Informe um valor unitário válido (ex.: 450,00).',
  })
  unitPrice?: string;
}

export class CreateOrderDto {
  @IsUUID(undefined, { message: 'Selecione uma concessionária válida.' })
  storeId!: string;

  @IsEnum(OrderType, { message: 'Tipo de O.S. inválido (Venda ou Cortesia).' })
  orderType!: OrderType;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  externalOrderRef?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  rcReference?: string | null;

  @IsString()
  @IsNotEmpty({ message: 'Informe o modelo do veículo.' })
  @MinLength(2)
  @MaxLength(100)
  vehicleModel!: string;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  vehiclePlate?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  vehicleChassis?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  vehicleColor?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  customerName?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(24)
  @IsValidBrPhone()
  customerPhone?: string | null;

  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Informe uma data de serviço válida.' })
  serviceDate!: string;

  @IsOptional()
  @IsString()
  @Matches(/^([01]\d|2[0-3]):([0-5]\d)$/, { message: 'Informe um horário de serviço válido.' })
  serviceTime?: string;

  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Informe uma data de entrega válida.' })
  deliveryDate!: string;

  @IsString()
  @Matches(/^([01]\d|2[0-3]):([0-5]\d)$/, { message: 'Informe um horário de entrega válido.' })
  deliveryTime!: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  urgencyReason?: string | null;

  @IsOptional()
  @IsUUID(undefined, { message: 'Selecione um vendedor AC válido.' })
  sellerAcId?: string | null;

  @IsOptional()
  @IsUUID(undefined, { message: 'Selecione um vendedor de veículo válido.' })
  sellerVeicId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  commercialNotes?: string | null;

  @IsArray()
  @ArrayMinSize(1, { message: 'Selecione ao menos um serviço para a O.S.' })
  @ValidateNested({ each: true })
  @Type(() => CreateOrderItemDto)
  items!: CreateOrderItemDto[];
}
