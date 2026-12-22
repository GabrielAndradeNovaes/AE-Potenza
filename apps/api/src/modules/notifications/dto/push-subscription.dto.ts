import { IsNotEmpty, IsOptional, IsString, IsUrl, MaxLength } from 'class-validator';

export class RegisterPushSubscriptionDto {
  @IsUrl(
    { protocols: ['https', 'http'], require_protocol: true },
    { message: 'Endereço de notificação inválido.' },
  )
  @MaxLength(2048)
  endpoint!: string;

  @IsString()
  @IsNotEmpty({ message: 'Chave de inscrição obrigatória.' })
  @MaxLength(512)
  p256dh!: string;

  @IsString()
  @IsNotEmpty({ message: 'Chave de autenticação obrigatória.' })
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
