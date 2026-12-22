import { Transform, Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, MaxLength, Min } from 'class-validator';

export class TransitionOrderDto {
  @IsIn(['AGENDADO', 'EM_EXECUCAO', 'CONCLUIDO'], {
    message: 'Status de destino inválido (Agendado, Em Execução ou Concluído).',
  })
  targetStatus!: 'AGENDADO' | 'EM_EXECUCAO' | 'CONCLUIDO';

  @Type(() => Number)
  @IsInt({ message: 'Informe a versão atual da O.S.' })
  @Min(1)
  version!: number;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(1000)
  technicalNotes?: string | null;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(1000)
  reason?: string | null;
}
