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
  @IsUUID(undefined, { message: 'Informe um serviceId valido.' })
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
    message: 'unitPrice deve ser um valor decimal nao negativo valido (ex.: 450.00).',
  })
  unitPrice?: string;
}

export class CreateOrderDto {
  @IsUUID(undefined, { message: 'Selecione uma concessionaria valida.' })
  storeId!: string;

  @IsEnum(OrderType, { message: 'Tipo de O.S. invalido (VENDA ou CORTESIA).' })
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
  @IsNotEmpty({ message: 'Informe o modelo do veiculo.' })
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
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'serviceDate deve estar no formato YYYY-MM-DD.' })
  serviceDate!: string;

  @IsOptional()
  @IsString()
  @Matches(/^([01]\d|2[0-3]):([0-5]\d)$/, { message: 'serviceTime deve estar no formato HH:mm.' })
  serviceTime?: string;

  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'deliveryDate deve estar no formato YYYY-MM-DD.' })
  deliveryDate!: string;

  @IsString()
  @Matches(/^([01]\d|2[0-3]):([0-5]\d)$/, { message: 'deliveryTime deve estar no formato HH:mm.' })
  deliveryTime!: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  urgencyReason?: string | null;

  @IsOptional()
  @IsUUID(undefined, { message: 'sellerAcId deve ser um UUID valido.' })
  sellerAcId?: string | null;

  @IsOptional()
  @IsUUID(undefined, { message: 'sellerVeicId deve ser um UUID valido.' })
  sellerVeicId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  commercialNotes?: string | null;

  @IsArray()
  @ArrayMinSize(1, { message: 'Selecione ao menos um servico para a O.S.' })
  @ValidateNested({ each: true })
  @Type(() => CreateOrderItemDto)
  items!: CreateOrderItemDto[];
}
