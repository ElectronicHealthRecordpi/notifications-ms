/**
 * A notification as produced by the business layer ("what happened"),
 * completely agnostic of the delivery channel ("how it is delivered").
 */
export interface NewNotification {
    /** Recipient's profileId (patientId or doctorId — the JWT `sub` value). */
    userId: string;
    /** Business event type, e.g. 'referral.created'. */
    type: string;
    title: string;
    body: string;
    data?: Record<string, any>;
    /** Idempotency key — producers set a stable key to avoid duplicates. */
    dedupeKey?: string;
}

/**
 * Delivery channel adapter. The business logic only emits domain events;
 * each channel decides how to deliver them.
 *
 * To add a new channel (SMS, mobile push, web push...):
 *   1. Create a class implementing this interface.
 *   2. Register it as a provider with the NOTIFICATION_CHANNELS token
 *      (see notifications.module.ts).
 * No changes required in appointments/referrals logic.
 */
export interface NotificationChannel {
    readonly name: string;
    send(notification: NewNotification): Promise<void>;
}

export const NOTIFICATION_CHANNELS = 'NOTIFICATION_CHANNELS';
