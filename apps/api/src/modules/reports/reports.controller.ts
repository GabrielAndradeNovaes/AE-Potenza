import { Controller, Get, Query } from '@nestjs/common';
import { type DashboardReportDto, UserRole } from '@potenza/shared';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { DashboardReportQueryDto } from './dto/dashboard-report.query.dto';
import { ReportsService } from './reports.service';

@Controller({ path: 'reports', version: '1' })
@Roles(UserRole.GESTOR)
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get('dashboard')
  getDashboard(
    @CurrentUser() actor: AuthenticatedUser,
    @Query() query: DashboardReportQueryDto,
  ): Promise<DashboardReportDto> {
    return this.reportsService.getDashboard(actor, query);
  }
}
