import { IsBoolean } from 'class-validator';

export class UpdateVendorStatusDto {
  @IsBoolean({ message: 'Informe isActive como booleano.' })
  isActive!: boolean;
}
