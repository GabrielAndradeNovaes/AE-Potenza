import { IsOptional, IsUUID, Matches } from 'class-validator';

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export class DashboardReportQueryDto {
  @IsOptional()
  @Matches(ISO_DATE_REGEX, { message: 'Informe uma data inicial válida.' })
  startDate?: string;

  @IsOptional()
  @Matches(ISO_DATE_REGEX, { message: 'Informe uma data final válida.' })
  endDate?: string;

  @IsOptional()
  @IsUUID('4', { message: 'Selecione uma bandeira válida.' })
  brandId?: string;

  @IsOptional()
  @IsUUID('4', { message: 'Selecione uma concessionária válida.' })
  storeId?: string;
}
