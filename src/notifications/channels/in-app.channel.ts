import { Injectable, Logger } from '@nestjs/common';
import { BasePrismaService } from 'src/common/base-prisma.service';
import {
    NewNotification,
    NotificationChannel,
} from './notification-channel.interface';

/**
 * In-app channel: persists the notification so the user can read it in the
 * web app (bell + badge). Always available, no browser permissions needed.
 */
@Injectable()
export class InAppChannel extends BasePrismaService implements NotificationChannel {
    protected readonly logger = new Logger(InAppChannel.name);
    readonly name = 'in-app';

    async send(notification: NewNotification): Promise<void> {
        // Idempotency: a stable dedupeKey collapses duplicate deliveries
        if (notification.dedupeKey) {
            await this.notification.upsert({
                where: { dedupeKey: notification.dedupeKey },
                create: {
                    userId: notification.userId,
                    type: notification.type,
                    title: notification.title,
                    body: notification.body,
                    data: notification.data,
                    dedupeKey: notification.dedupeKey,
                },
                update: {},
            });
            return;
        }

        await this.notification.create({
            data: {
                userId: notification.userId,
                type: notification.type,
                title: notification.title,
                body: notification.body,
                data: notification.data,
            },
        });
    }
}
