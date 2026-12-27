import { Controller, Logger } from '@nestjs/common';
import { EventPattern, MessagePattern, Payload } from '@nestjs/microservices';
import { PaginationDto } from 'src/common/dto/pagination.dto';
import { NotificationsService } from './notifications.service';

@Controller()
export class NotificationsController {
    private readonly logger = new Logger(NotificationsController.name);

    constructor(private readonly notificationsService: NotificationsService) { }

    // ── Business events (fire-and-forget) ───────────────────────────────────────
    // A failure here must never propagate back to the producer microservice.

    @EventPattern('referral.created')
    async onReferralCreated(@Payload() payload: any) {
        await this.safeHandle('referral.created', () =>
            this.notificationsService.onReferralCreated(payload),
        );
    }

    @EventPattern('referral.confirmed')
    async onReferralConfirmed(@Payload() payload: any) {
        await this.safeHandle('referral.confirmed', () =>
            this.notificationsService.onReferralConfirmed(payload),
        );
    }

    @EventPattern('referral.rejected')
    async onReferralRejected(@Payload() payload: any) {
        await this.safeHandle('referral.rejected', () =>
            this.notificationsService.onReferralRejected(payload),
        );
    }

    @EventPattern('referral.rescheduled')
    async onReferralRescheduled(@Payload() payload: any) {
        await this.safeHandle('referral.rescheduled', () =>
            this.notificationsService.onReferralRescheduled(payload),
        );
    }

    @EventPattern('appointment.reminder.due')
    async onAppointmentReminderDue(@Payload() payload: any) {
        await this.safeHandle('appointment.reminder.due', () =>
            this.notificationsService.onAppointmentReminderDue(payload),
        );
    }

    // ── Patient ↔ doctor messaging (chat-ms) ────────────────────────────────────

    @EventPattern('messaging.message.created')
    async onMessagingMessageCreated(@Payload() payload: any) {
        await this.safeHandle('messaging.message.created', () =>
            this.notificationsService.onMessagingMessageCreated(payload),
        );
    }

    @EventPattern('messaging.conversation.read')
    async onMessagingConversationRead(@Payload() payload: any) {
        await this.safeHandle('messaging.conversation.read', () =>
            this.notificationsService.onMessagingConversationRead(payload),
        );
    }

    private async safeHandle(event: string, handler: () => Promise<void>): Promise<void> {
        try {
            await handler();
        } catch (err) {
            this.logger.error(
                `Error procesando el evento ${event}`,
                err instanceof Error ? err.stack : undefined,
            );
        }
    }

    // ── Queries (gateway → bell/badge) ──────────────────────────────────────────

    @MessagePattern({ cmd: 'find-my-notifications' })
    findByUser(@Payload() data: { userId: string } & PaginationDto) {
        const { userId, ...pagination } = data;
        return this.notificationsService.findByUser(userId, pagination as PaginationDto);
    }

    @MessagePattern({ cmd: 'get-unread-notifications-count' })
    unreadCount(@Payload('userId') userId: string) {
        return this.notificationsService.unreadCount(userId);
    }

    @MessagePattern({ cmd: 'mark-notification-read' })
    markRead(@Payload() data: { id: string; userId: string }) {
        return this.notificationsService.markRead(data.id, data.userId);
    }

    @MessagePattern({ cmd: 'mark-all-notifications-read' })
    markAllRead(@Payload('userId') userId: string) {
        return this.notificationsService.markAllRead(userId);
    }
}
