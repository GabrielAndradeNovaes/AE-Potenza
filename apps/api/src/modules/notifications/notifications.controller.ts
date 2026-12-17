import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Post } from '@nestjs/common';
import {
  type TestPushResponseDto,
  UserRole,
  type VapidPublicKeyResponseDto,
} from '@potenza/shared';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequestMeta } from '../../common/decorators/request-meta.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import type {
  AuthenticatedUser,
  RequestMetadata,
} from '../../common/interfaces/authenticated-user.interface';
import { RegisterPushSubscriptionDto, UnsubscribePushDto } from './dto/push-subscription.dto';
import { NotificationsService } from './notifications.service';

@Controller({ path: 'notifications', version: '1' })
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get('vapid-public-key')
  getVapidPublicKey(): VapidPublicKeyResponseDto {
    return this.notificationsService.getVapidPublicKey();
  }

  @Post('subscriptions')
  @HttpCode(HttpStatus.CREATED)
  registerSubscription(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() dto: RegisterPushSubscriptionDto,
    @RequestMeta() meta: RequestMetadata,
  ): Promise<{ id: string; registered: boolean }> {
    return this.notificationsService.registerSubscription(actor, dto, meta.userAgent);
  }

  @Delete('subscriptions')
  @HttpCode(HttpStatus.OK)
  removeSubscription(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() dto?: UnsubscribePushDto,
  ): Promise<{ removed: number }> {
    return this.notificationsService.removeSubscription(actor, dto);
  }

  @Post('test')
  @Roles(UserRole.GESTOR, UserRole.VENDEDOR)
  @HttpCode(HttpStatus.OK)
  sendTestPush(@CurrentUser() actor: AuthenticatedUser): Promise<TestPushResponseDto> {
    return this.notificationsService.sendTestPush(actor);
  }
}
