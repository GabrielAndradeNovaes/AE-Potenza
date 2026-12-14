import { IsNotEmpty, IsOptional, IsString, IsUrl, MaxLength } from 'class-validator';

export class RegisterPushSubscriptionDto {
  @IsUrl(
    { protocols: ['https', 'http'], require_protocol: true },
    { message: 'Endpoint de push invalido.' },
  )
  @MaxLength(2048)
  endpoint!: string;

  @IsString()
  @IsNotEmpty({ message: 'Chave p256dh obrigatoria.' })
  @MaxLength(512)
  p256dh!: string;

  @IsString()
  @IsNotEmpty({ message: 'Segredo auth obrigatorio.' })
  @MaxLength(512)
  auth!: string;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  userAgent?: string | null;
}

export class UnsubscribePushDto {
  @IsOptional()
  @IsString()
  @MaxLength(2048)
  endpoint?: string;
}
