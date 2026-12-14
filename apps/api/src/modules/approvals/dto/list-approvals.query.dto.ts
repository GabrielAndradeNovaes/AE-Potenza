import { ApprovalStatus, DEFAULT_PAGE_LIMIT, MAX_PAGE_LIMIT } from '@potenza/shared';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';

export class ListApprovalsQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE_LIMIT)
  limit?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE_LIMIT)
  pageSize?: number;

  @IsOptional()
  @IsIn([
    ApprovalStatus.PENDENTE,
    ApprovalStatus.APROVADO,
    ApprovalStatus.RECUSADO,
    'HISTORY',
    'ALL',
  ])
  status: ApprovalStatus | 'HISTORY' | 'ALL' = ApprovalStatus.PENDENTE;

  @IsOptional()
  @IsUUID()
  brandId?: string;

  @IsOptional()
  @IsUUID()
  storeId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  get effectiveLimit(): number {
    return this.pageSize ?? this.limit ?? DEFAULT_PAGE_LIMIT;
  }
}
