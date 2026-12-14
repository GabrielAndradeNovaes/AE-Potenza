import { IsNotEmpty, IsString, MaxLength, MinLength } from 'class-validator';

export class ChangePasswordDto {
  @IsString({ message: 'Informe a senha atual.' })
  @IsNotEmpty({ message: 'Informe a senha atual.' })
  @MaxLength(128)
  currentPassword!: string;

  @IsString({ message: 'Informe a nova senha.' })
  @MinLength(8, { message: 'A nova senha deve ter no minimo 8 caracteres.' })
  @MaxLength(128)
  newPassword!: string;
}
