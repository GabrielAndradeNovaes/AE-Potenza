import { IsString, MaxLength, MinLength } from 'class-validator';

export class ResetUserPasswordDto {
  @IsString()
  @MinLength(8, { message: 'A senha temporária deve ter no mínimo 8 caracteres.' })
  @MaxLength(128)
  newPassword!: string;
}
