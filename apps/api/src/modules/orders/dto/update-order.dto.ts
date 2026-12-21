import { OrderType } from '@potenza/shared';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { CreateOrderItemDto } from './create-order.dto';
import { IsValidBrPhone } from '../../../common/validators/domain.validators';

export class UpdateOrderDto {
  @Type(() => Number)
  @IsInt({ message: 'Informe a versao atual da O.S. para controle de concorrencia.' })
  @Min(1)
  version!: number;

  @IsOptional()
  @IsEnum(OrderType)
  orderType?: OrderType;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  externalOrderRef?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  rcReference?: string | null;

  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  vehicleModel?: string;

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

  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  serviceDate?: string;

  @IsOptional()
  @IsString()
  @Matches(/^([01]\d|2[0-3]):([0-5]\d)$/)
  serviceTime?: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  deliveryDate?: string;

  @IsOptional()
  @IsString()
  @Matches(/^([01]\d|2[0-3]):([0-5]\d)$/)
  deliveryTime?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  urgencyReason?: string | null;

  @IsOptional()
  @IsUUID()
  sellerAcId?: string | null;

  @IsOptional()
  @IsUUID()
  sellerVeicId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  commercialNotes?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => CreateOrderItemDto)
  items?: CreateOrderItemDto[];
}
