import { IsOptional, IsUUID, Matches } from 'class-validator';

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export class DashboardReportQueryDto {
  @IsOptional()
  @Matches(ISO_DATE_REGEX, { message: 'startDate deve estar no formato YYYY-MM-DD.' })
  startDate?: string;

  @IsOptional()
  @Matches(ISO_DATE_REGEX, { message: 'endDate deve estar no formato YYYY-MM-DD.' })
  endDate?: string;

  @IsOptional()
  @IsUUID('4', { message: 'brandId deve ser um UUID valido.' })
  brandId?: string;

  @IsOptional()
  @IsUUID('4', { message: 'storeId deve ser um UUID valido.' })
  storeId?: string;
}
