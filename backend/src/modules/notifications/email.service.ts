import { EmailDeliveryStatus, Prisma } from '@prisma/client';
import { env } from '../../config/env.js';
import { prisma } from '../../config/prisma.js';
import { logger } from '../../utils/logger.js';
import type { EmailType, RenderedEmail } from './email.templates.js';

const EMAIL_PROVIDER_TIMEOUT_MS = 10_000;
const FAILED_RETRY_COOLDOWN_MS = 15 * 60 * 1000;

export interface EmailTransportMessage {
  from: string;
  to: string;
  replyTo?: string;
  subject: string;
  html: string;
  text: string;
}

export interface EmailTransportResult {
  provider: string;
  providerMessageId?: string | null;
}

export type EmailTransport = (message: EmailTransportMessage) => Promise<EmailTransportResult>;

export interface SendEmailInput {
  type: EmailType;
  to: string;
  email: RenderedEmail;
  /** Makes the send idempotent: a SENT notification with the same key is never re-sent. */
  dedupeKey?: string;
  restaurantId?: string | null;
  demoRequestId?: string | null;
}

export interface SendEmailResult {
  status: 'SENT' | 'FAILED' | 'SKIPPED' | 'DUPLICATE';
  delivered: boolean;
  notificationId?: string;
}

export function maskEmailAddress(email: string): string {
  const [local, domain] = email.split('@');
  if (!domain) return '***';
  return `${local.slice(0, 2)}***@${domain}`;
}

function sanitizeProviderError(message: string): string {
  // Never persist anything that could carry credentials or link tokens.
  return message
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/re_[A-Za-z0-9_]{8,}/g, '[REDACTED]')
    .replace(/token=[^&\s"']+/gi, 'token=[REDACTED]')
    .slice(0, 500);
}

/** Default transport: Resend HTTP API (same provider already used for OTP email). */
export const resendTransport: EmailTransport = async (message) => {
  let response: Response;
  try {
    response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: message.from,
        to: [message.to],
        subject: message.subject,
        html: message.html,
        text: message.text,
        ...(message.replyTo ? { reply_to: message.replyTo } : {}),
      }),
      signal: AbortSignal.timeout(EMAIL_PROVIDER_TIMEOUT_MS),
    });
  } catch (err) {
    const isTimeout =
      err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
    throw new Error(isTimeout ? 'Email provider timed out' : 'Email provider network error');
  }

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(`Email provider rejected message (${response.status}): ${body.slice(0, 200)}`);
  }

  const payload = (await response.json().catch(() => ({}))) as { id?: string };
  return { provider: 'resend', providerMessageId: payload.id ?? null };
};

let activeTransport: EmailTransport | null = null;

/** Test hook: inject a transport (pass null to restore the default). */
export function setEmailTransport(transport: EmailTransport | null): void {
  activeTransport = transport;
}

function resolveTransport(): EmailTransport | null {
  if (activeTransport) return activeTransport;
  if (env.IS_TRANSACTIONAL_EMAIL_CONFIGURED) return resendTransport;
  return null;
}

export function isEmailDeliveryConfigured(): boolean {
  return resolveTransport() !== null;
}

async function claimNotification(input: SendEmailInput): Promise<{ id: string } | null> {
  const data = {
    type: input.type,
    recipient: input.to.toLowerCase(),
    subject: input.email.subject,
    status: EmailDeliveryStatus.PENDING,
    dedupeKey: input.dedupeKey ?? null,
    restaurantId: input.restaurantId ?? null,
    demoRequestId: input.demoRequestId ?? null,
  };

  try {
    return await prisma.emailNotification.create({ data, select: { id: true } });
  } catch (err) {
    if (
      input.dedupeKey &&
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === 'P2002'
    ) {
      // A notification with this key exists. Only a FAILED one past its cooldown may be retried,
      // and the conditional update guarantees a single concurrent winner.
      const existing = await prisma.emailNotification.findUnique({
        where: { dedupeKey: input.dedupeKey },
        select: { id: true, status: true, createdAt: true },
      });
      if (
        existing &&
        existing.status === EmailDeliveryStatus.FAILED &&
        Date.now() - existing.createdAt.getTime() > FAILED_RETRY_COOLDOWN_MS
      ) {
        const claimed = await prisma.emailNotification.updateMany({
          where: { id: existing.id, status: EmailDeliveryStatus.FAILED },
          data: { status: EmailDeliveryStatus.PENDING, errorMessage: null, createdAt: new Date() },
        });
        return claimed.count === 1 ? { id: existing.id } : null;
      }
      return null;
    }
    throw err;
  }
}

/**
 * Sends a transactional email and records it in `email_notifications`.
 * Never throws: email delivery failures must not roll back or fail business operations.
 */
export async function sendTransactionalEmail(input: SendEmailInput): Promise<SendEmailResult> {
  const masked = maskEmailAddress(input.to);
  let notificationId: string | undefined;

  try {
    const claimed = await claimNotification(input);
    if (!claimed) {
      return { status: 'DUPLICATE', delivered: false };
    }
    notificationId = claimed.id;

    const transport = resolveTransport();
    if (!transport) {
      const status =
        env.NODE_ENV === 'production' ? EmailDeliveryStatus.FAILED : EmailDeliveryStatus.SKIPPED;
      await prisma.emailNotification.update({
        where: { id: notificationId },
        data: {
          status,
          provider: 'none',
          errorMessage: 'Email provider not configured (set RESEND_API_KEY and EMAIL_FROM)',
        },
      });
      // Body is intentionally not logged: it may contain single-use activation links.
      const logFn = env.NODE_ENV === 'production' ? logger.error : logger.warn;
      logFn.call(
        logger,
        { type: input.type, to: masked, notificationId },
        'Transactional email not delivered: email provider not configured'
      );
      return { status: status === EmailDeliveryStatus.FAILED ? 'FAILED' : 'SKIPPED', delivered: false, notificationId };
    }

    const result = await transport({
      from: env.EFFECTIVE_EMAIL_FROM,
      to: input.to,
      replyTo: env.EMAIL_REPLY_TO || undefined,
      subject: input.email.subject,
      html: input.email.html,
      text: input.email.text,
    });

    await prisma.emailNotification.update({
      where: { id: notificationId },
      data: {
        status: EmailDeliveryStatus.SENT,
        provider: result.provider,
        providerMessageId: result.providerMessageId ?? null,
        sentAt: new Date(),
      },
    });
    logger.info({ type: input.type, to: masked, notificationId }, 'Transactional email sent');
    return { status: 'SENT', delivered: true, notificationId };
  } catch (err) {
    const message = sanitizeProviderError(err instanceof Error ? err.message : 'Unknown email error');
    logger.error({ type: input.type, to: masked, notificationId, error: message }, 'Transactional email failed');
    if (notificationId) {
      await prisma.emailNotification
        .update({
          where: { id: notificationId },
          data: { status: EmailDeliveryStatus.FAILED, errorMessage: message },
        })
        .catch(() => undefined);
    }
    return { status: 'FAILED', delivered: false, notificationId };
  }
}
