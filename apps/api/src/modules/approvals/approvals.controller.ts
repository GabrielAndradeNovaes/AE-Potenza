import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import {
  type ApprovalDecisionResponseDto,
  type ApprovalsListResponseDto,
  UserRole,
} from '@potenza/shared';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequestMeta } from '../../common/decorators/request-meta.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import type {
  AuthenticatedUser,
  RequestMetadata,
} from '../../common/interfaces/authenticated-user.interface';
import { ApprovalsService } from './approvals.service';
import { ApproveOrderDto, RejectOrderDto } from './dto/decision.dto';
import { ListApprovalsQueryDto } from './dto/list-approvals.query.dto';

@Controller({ path: 'approvals', version: '1' })
@Roles(UserRole.GESTOR)
export class ApprovalsController {
  constructor(private readonly approvalsService: ApprovalsService) {}

  @Get()
  list(
    @CurrentUser() actor: AuthenticatedUser,
    @Query() query: ListApprovalsQueryDto,
  ): Promise<ApprovalsListResponseDto> {
    return this.approvalsService.list(actor, query);
  }

  @Post(':orderId/approve')
  @HttpCode(HttpStatus.OK)
  approve(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: ApproveOrderDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @RequestMeta() meta: RequestMetadata,
  ): Promise<ApprovalDecisionResponseDto> {
    return this.approvalsService.approve(actor, orderId, dto, idempotencyKey, meta);
  }

  @Post(':orderId/reject')
  @HttpCode(HttpStatus.OK)
  reject(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: RejectOrderDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @RequestMeta() meta: RequestMetadata,
  ): Promise<ApprovalDecisionResponseDto> {
    return this.approvalsService.reject(actor, orderId, dto, idempotencyKey, meta);
  }
}
