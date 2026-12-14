import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class LoginDto {
  @IsString({ message: 'Informe CPF ou e-mail valido.' })
  @IsNotEmpty({ message: 'Informe CPF ou e-mail.' })
  @MaxLength(160)
  identifier!: string;

  @IsString({ message: 'Informe a senha.' })
  @IsNotEmpty({ message: 'Informe a senha.' })
  @MaxLength(128)
  password!: string;
}
