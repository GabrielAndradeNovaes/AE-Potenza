import { IsBoolean } from 'class-validator';

export class UpdateCatalogStatusDto {
  @IsBoolean({ message: 'Informe um status válido (ativo ou inativo).' })
  isActive!: boolean;
}
