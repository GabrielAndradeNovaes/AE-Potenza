import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import {
  type CommissionBatchDetailDto,
  type CommissionBatchesListResponseDto,
  type CommissionEntryDto,
  type CommissionPreviewResponseDto,
  type CommissionSettingsDto,
  UserRole,
} from '@potenza/shared';
import type { Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequestMeta } from '../../common/decorators/request-meta.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import type {
  AuthenticatedUser,
  RequestMetadata,
} from '../../common/interfaces/authenticated-user.interface';
import { CommissionsService } from './commissions.service';
import {
  CommissionPreviewQueryDto,
  CreateCommissionBatchDto,
  ListCommissionBatchesQueryDto,
  MarkCommissionEntryPaidDto,
  ReverseCommissionEntryDto,
  UpdateCommissionSettingsDto,
} from './dto/commissions.dto';

@Controller({ path: 'commissions', version: '1' })
@Roles(UserRole.GESTOR)
export class CommissionsController {
  constructor(private readonly commissionsService: CommissionsService) {}

  @Get('settings')
  getSettings(): Promise<CommissionSettingsDto> {
    return this.commissionsService.getSettings();
  }

  @Patch('settings')
  updateSettings(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() dto: UpdateCommissionSettingsDto,
    @RequestMeta() meta: RequestMetadata,
  ): Promise<CommissionSettingsDto> {
    return this.commissionsService.updateSettings(actor, dto, meta);
  }

  @Get('preview')
  preview(
    @CurrentUser() actor: AuthenticatedUser,
    @Query() query: CommissionPreviewQueryDto,
  ): Promise<CommissionPreviewResponseDto> {
    return this.commissionsService.preview(actor, query);
  }

  @Get('batches')
  listBatches(
    @CurrentUser() actor: AuthenticatedUser,
    @Query() query: ListCommissionBatchesQueryDto,
  ): Promise<CommissionBatchesListResponseDto> {
    return this.commissionsService.listBatches(actor, query);
  }

  @Post('batches')
  @HttpCode(HttpStatus.CREATED)
  createBatch(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() dto: CreateCommissionBatchDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @RequestMeta() meta: RequestMetadata,
  ): Promise<CommissionBatchDetailDto> {
    return this.commissionsService.createBatch(actor, dto, idempotencyKey, meta);
  }

  @Get('batches/:id/export/csv')
  async exportBatchCsv(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Res() res: Response,
  ): Promise<void> {
    const { filename, csv } = await this.commissionsService.exportBatchCsv(actor, id);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.status(HttpStatus.OK).send(csv);
  }

  @Get('batches/:id/export/pdf')
  async exportBatchPdf(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Res() res: Response,
  ): Promise<void> {
    const { filename, pdf } = await this.commissionsService.exportBatchPdf(actor, id);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.status(HttpStatus.OK).send(pdf);
  }

  @Get('batches/:id')
  getBatchDetail(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<CommissionBatchDetailDto> {
    return this.commissionsService.getBatchDetail(actor, id);
  }

  @Post('entries/:id/mark-paid')
  @HttpCode(HttpStatus.OK)
  markEntryPaid(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MarkCommissionEntryPaidDto,
    @RequestMeta() meta: RequestMetadata,
  ): Promise<CommissionEntryDto> {
    return this.commissionsService.markEntryPaid(actor, id, dto, meta);
  }

  @Post('entries/:id/reverse')
  @HttpCode(HttpStatus.OK)
  reverseEntry(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReverseCommissionEntryDto,
    @RequestMeta() meta: RequestMetadata,
  ): Promise<CommissionEntryDto> {
    return this.commissionsService.reverseEntry(actor, id, dto, meta);
  }
}
