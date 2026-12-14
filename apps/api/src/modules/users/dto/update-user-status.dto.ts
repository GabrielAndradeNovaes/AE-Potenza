import { IsBoolean } from 'class-validator';

export class UpdateUserStatusDto {
  @IsBoolean({ message: 'Informe isActive como booleano.' })
  isActive!: boolean;
}
