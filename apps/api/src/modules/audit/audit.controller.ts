import { Controller, Get, HttpStatus, Query, Res } from '@nestjs/common';
import { type AuditLogsListResponseDto, UserRole } from '@potenza/shared';
import type { Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { AuditService } from './audit.service';
import { ListAuditLogsQueryDto } from './dto/list-audit-logs.query.dto';

@Controller({ path: 'audit', version: '1' })
@Roles(UserRole.GESTOR)
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  @Get('export/csv')
  async exportCsv(
    @CurrentUser() actor: AuthenticatedUser,
    @Query() query: ListAuditLogsQueryDto,
    @Res() res: Response,
  ): Promise<void> {
    const csv = await this.auditService.exportCsv(actor, query);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="trilha-auditoria-potenza.csv"');
    res.setHeader('Cache-Control', 'no-store');
    res.status(HttpStatus.OK).send(csv);
  }

  @Get()
  list(
    @CurrentUser() actor: AuthenticatedUser,
    @Query() query: ListAuditLogsQueryDto,
  ): Promise<AuditLogsListResponseDto> {
    return this.auditService.list(actor, query);
  }
}
