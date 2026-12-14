import { IsString, MaxLength, MinLength } from 'class-validator';

export class ResetUserPasswordDto {
  @IsString()
  @MinLength(8, { message: 'A senha temporaria deve ter no minimo 8 caracteres.' })
  @MaxLength(128)
  newPassword!: string;
}
