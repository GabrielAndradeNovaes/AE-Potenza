import { Global, Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { WEB_PUSH_CHANNEL } from './channels/notification-channel.interface';
import { WebPushChannel } from './channels/web-push.channel';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';
import { RealtimeGateway } from './realtime.gateway';

@Global()
@Module({
  imports: [AuthModule],
  controllers: [NotificationsController],
  providers: [
    RealtimeGateway,
    WebPushChannel,
    {
      provide: WEB_PUSH_CHANNEL,
      useExisting: WebPushChannel,
    },
    NotificationsService,
  ],
  exports: [RealtimeGateway, NotificationsService, WEB_PUSH_CHANNEL],
})
export class NotificationsModule {}
