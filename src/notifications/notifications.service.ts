import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { ClientProxy, RpcException } from '@nestjs/microservices';
import { BasePrismaService } from 'src/common/base-prisma.service';
import { PaginationDto } from 'src/common/dto/pagination.dto';
import { NATS_SERVICE } from 'src/config/services';
import {
    NewNotification,
    NotificationChannel,
    NOTIFICATION_CHANNELS,
} from './channels/notification-channel.interface';

/** Formats an ISO-8601 UTC string as "DD/MM/YYYY HH:MM" (UTC). */
function formatDateTime(iso: string | Date | undefined): string {
    if (!iso) return '';
    const d = new Date(iso);
    const date = `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
    const time = `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
    return `${date} ${time}`;
}

@Injectable()
export class NotificationsService extends BasePrismaService {
    protected readonly logger = new Logger(NotificationsService.name);

    constructor(
        @Inject(NOTIFICATION_CHANNELS)
        private readonly channels: NotificationChannel[],
        @Inject(NATS_SERVICE) private readonly natsClient: ClientProxy,
    ) {
        super();
    }

    // ─────────────────────────────────────────────────────────────────────────────
    // Dispatch (business events → channels)
    // ─────────────────────────────────────────────────────────────────────────────

    /**
     * Fans a notification out to every registered channel.
     * A failing channel never blocks the others.
     */
    private async dispatch(notifications: NewNotification[]): Promise<void> {
        for (const notification of notifications) {
            for (const channel of this.channels) {
                try {
                    await channel.send(notification);
                } catch (err) {
                    this.logger.warn(
                        `Canal "${channel.name}" falló al entregar "${notification.type}" ` +
                        `para el usuario ${notification.userId}: ${err?.message ?? err}`,
                    );
                }
            }
        }
        new Set(notifications.map((n) => n.userId)).forEach((userId) => this.publishChanged(userId));
    }

    /**
     * Tells the gateway that a user's notifications changed so connected clients
     * refresh their bell in real time. Carries no notification content.
     */
    private publishChanged(userId: string): void {
        this.natsClient.emit('notification.changed', { userId }).subscribe({
            error: (err) => this.logger.warn(`No se pudo publicar notification.changed: ${err?.message ?? err}`),
        });
    }

    // ── Business event handlers ─────────────────────────────────────────────────

    async onReferralCreated(payload: any): Promise<void> {
        const when = formatDateTime(payload.startTime);
        await this.dispatch([
            {
                userId: payload.specialistId,
                type: 'referral.created',
                title: 'Nueva derivación pendiente de confirmar',
                body:
                    `${payload.patientName ?? 'Un paciente'} fue derivado a ${payload.specialtyName ?? 'tu especialidad'} ` +
                    `para el ${when}. Motivo: ${payload.reason}`,
                data: payload,
                dedupeKey: `referral.created:${payload.referralId}`,
            },
        ]);
    }

    async onReferralConfirmed(payload: any): Promise<void> {
        const when = formatDateTime(payload.startTime);
        await this.dispatch([
            {
                userId: payload.patientId,
                type: 'referral.confirmed',
                title: 'Tu derivación fue confirmada',
                body:
                    `Tu cita con el especialista en ${payload.specialtyName ?? 'la especialidad indicada'} ` +
                    `quedó confirmada para el ${when}.`,
                data: payload,
                dedupeKey: `referral.confirmed:${payload.referralId}`,
            },
        ]);
    }

    async onReferralRejected(payload: any): Promise<void> {
        const reason = payload.rejectionReason ? ` Motivo: ${payload.rejectionReason}` : '';
        await this.dispatch([
            {
                userId: payload.patientId,
                type: 'referral.rejected',
                title: 'Tu derivación fue rechazada',
                body:
                    `La cita con el especialista en ${payload.specialtyName ?? 'la especialidad indicada'} fue rechazada.${reason} ` +
                    `Tu médico tratante coordinará una nueva derivación.`,
                data: payload,
                dedupeKey: `referral.rejected:${payload.referralId}:patient`,
            },
            {
                userId: payload.referringDoctorId,
                type: 'referral.rejected',
                title: 'Una derivación que realizaste fue rechazada',
                body:
                    `La derivación de ${payload.patientName ?? 'tu paciente'} a ${payload.specialtyName ?? 'especialidad'} ` +
                    `fue rechazada por el especialista.${reason} Puedes re-derivar al paciente.`,
                data: payload,
                dedupeKey: `referral.rejected:${payload.referralId}:doctor`,
            },
        ]);
    }

    async onReferralRescheduled(payload: any): Promise<void> {
        const when = formatDateTime(payload.startTime);
        await this.dispatch([
            {
                userId: payload.specialistId,
                type: 'referral.rescheduled',
                title: 'El paciente reagendó su cita derivada',
                body:
                    `La cita derivada fue reagendada para el ${when}. ` +
                    `Debes confirmarla nuevamente.`,
                data: payload,
                dedupeKey: `referral.rescheduled:${payload.appointmentId}:${payload.startTime}`,
            },
        ]);
    }

    async onAppointmentReminderDue(payload: any): Promise<void> {
        const when = formatDateTime(payload.startTime);
        await this.dispatch([
            {
                userId: payload.patientId,
                type: 'appointment.reminder',
                title: 'Recordatorio de cita próxima',
                body: `Tienes una cita programada para el ${when}. Motivo: ${payload.reason}`,
                data: payload,
                dedupeKey: `appointment.reminder:${payload.appointmentId}:${payload.startTime}`,
            },
        ]);
    }

    // ── Messaging (chat-ms) ─────────────────────────────────────────────────────
    // Privacy: the notification never includes the message text — only who wrote.
    // Only the first unread message of a conversation notifies, so a burst of
    // messages produces a single notification until the recipient reads them.

    async onMessagingMessageCreated(payload: any): Promise<void> {
        if (!payload?.firstUnread || !payload?.recipientId || !payload?.message?.id) return;
        await this.dispatch([
            {
                userId: payload.recipientId,
                type: 'messaging.message',
                title: 'Nuevo mensaje',
                body: `${payload.senderName ?? 'Un contacto'} te envió un mensaje.`,
                data: {
                    conversationId: payload.message.conversationId,
                    messageId: payload.message.id,
                    senderId: payload.message.senderId,
                },
                dedupeKey: `messaging.message:${payload.message.id}`,
            },
        ]);
    }

    async onMessagingConversationRead(payload: any): Promise<void> {
        if (!payload?.readerId || !payload?.conversationId) return;
        const result = await this.notification.updateMany({
            where: {
                userId: payload.readerId,
                type: 'messaging.message',
                readAt: null,
                data: { path: ['conversationId'], equals: payload.conversationId },
            },
            data: { readAt: new Date(payload.readAt ?? Date.now()) },
        });
        if (result.count > 0) this.publishChanged(payload.readerId);
    }

    // ─────────────────────────────────────────────────────────────────────────────
    // Queries (bell / badge)
    // ─────────────────────────────────────────────────────────────────────────────

    async findByUser(userId: string, dto: PaginationDto) {
        const result = await this.findPaginated(this.notification, dto.page, dto.limit, {
            where: { userId },
            orderBy: { createdAt: 'desc' },
        });

        const unread = await this.notification.count({
            where: { userId, readAt: null },
        });

        return { ...result, meta: { ...result.meta, unread } };
    }

    async unreadCount(userId: string) {
        const unread = await this.notification.count({
            where: { userId, readAt: null },
        });
        return { unread };
    }

    async markRead(id: string, userId: string) {
        const result = await this.notification.updateMany({
            where: { id, userId, readAt: null },
            data: { readAt: new Date() },
        });

        if (result.count === 0) {
            const exists = await this.notification.findFirst({ where: { id, userId } });
            if (!exists) {
                throw new RpcException({
                    status: HttpStatus.NOT_FOUND,
                    message: `Notificación con ID ${id} no encontrada`,
                });
            }
        }

        this.publishChanged(userId);
        return this.notification.findUnique({ where: { id } });
    }

    async markAllRead(userId: string) {
        const result = await this.notification.updateMany({
            where: { userId, readAt: null },
            data: { readAt: new Date() },
        });
        if (result.count > 0) this.publishChanged(userId);
        return { marked: result.count };
    }
}
