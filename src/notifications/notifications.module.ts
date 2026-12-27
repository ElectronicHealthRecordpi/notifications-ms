import { Module } from '@nestjs/common';
import { NatsModule } from 'src/transports/nats.module';
import { InAppChannel } from './channels/in-app.channel';
import { NOTIFICATION_CHANNELS } from './channels/notification-channel.interface';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';

@Module({
    imports: [NatsModule],
    controllers: [NotificationsController],
    providers: [
        NotificationsService,
        InAppChannel,
        // Delivery channels — to add SMS / mobile push later, create the adapter
        // implementing NotificationChannel and include it in this list.
        {
            provide: NOTIFICATION_CHANNELS,
            useFactory: (inApp: InAppChannel) => [inApp],
            inject: [InAppChannel],
        },
    ],
})
export class NotificationsModule { }
