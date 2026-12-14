import { IsBoolean } from 'class-validator';

export class UpdateCatalogStatusDto {
  @IsBoolean({ message: 'Informe isActive como booleano.' })
  isActive!: boolean;
}
