import { IsBoolean } from 'class-validator';

export class UpdateVendorStatusDto {
  @IsBoolean({ message: 'Informe um status válido (ativo ou inativo).' })
  isActive!: boolean;
}
