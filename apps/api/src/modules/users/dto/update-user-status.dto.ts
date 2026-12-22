import { IsBoolean } from 'class-validator';

export class UpdateUserStatusDto {
  @IsBoolean({ message: 'Informe um status válido (ativo ou inativo).' })
  isActive!: boolean;
}
