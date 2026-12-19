import { env } from '../../config/env.js';
import { AppError } from '../../utils/errors.js';
import { logger } from '../../utils/logger.js';

const OTP_PROVIDER_TIMEOUT_MS = 10_000;

export type OtpDeliveryProvider = 'twilio' | 'resend' | 'console';

export interface OtpDispatchResult {
  provider: OtpDeliveryProvider;
  devOtp?: string;
}

export interface OtpNotifier {
  sendSmsOtp(phone: string, code: string, ttlMinutes: number): Promise<OtpDispatchResult>;
  sendEmailOtp(
    email: string,
    code: string,
    subject: string,
    ttlMinutes: number,
    options?: { allowDevOtp?: boolean }
  ): Promise<OtpDispatchResult>;
}

function maskPhone(phone: string): string {
  return phone.length >= 4 ? `******${phone.slice(-4)}` : '****';
}

function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!domain) return '***';
  return `${local.slice(0, 2)}***@${domain}`;
}

export class DefaultOtpNotifier implements OtpNotifier {
  async sendSmsOtp(phone: string, code: string, ttlMinutes: number): Promise<OtpDispatchResult> {
    if (env.IS_SMS_OTP_CONFIGURED && env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_FROM_NUMBER) {
      const url = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(
        env.TWILIO_ACCOUNT_SID
      )}/Messages.json`;
      const body = new URLSearchParams({
        To: `+91${phone}`,
        From: env.TWILIO_FROM_NUMBER,
        Body: `Your Buffet QR verification code is ${code}. Valid for ${ttlMinutes} minutes.`,
      });

      const credentials = Buffer.from(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`).toString('base64');
      let response: Response;
      try {
        response = await fetch(url, {
          method: 'POST',
          headers: {
            Authorization: `Basic ${credentials}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: body.toString(),
          signal: AbortSignal.timeout(OTP_PROVIDER_TIMEOUT_MS),
        });
      } catch (err) {
        const isTimeout =
          err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
        logger.error(
          { phone: maskPhone(phone), timeout: isTimeout, errName: err instanceof Error ? err.name : 'UnknownError' },
          'Twilio SMS OTP network/timeout error'
        );
        throw new AppError(
          isTimeout
            ? 'SMS OTP delivery timed out. Please try again.'
            : 'SMS OTP delivery failed due to a network error.',
          503
        );
      }

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        logger.error({ status: response.status, phone: maskPhone(phone) }, 'Twilio SMS OTP dispatch failed');
        throw new AppError(`SMS delivery failed (${response.status}): ${text || 'Gateway error'}`, 502);
      }

      return { provider: 'twilio' };
    }

    if (env.NODE_ENV !== 'production') {
      logger.info(
        { phone: maskPhone(phone), devOtp: code, ttlMinutes },
        'DEV SMS OTP generated (Twilio not configured)'
      );
      return { provider: 'console', devOtp: code };
    }

    logger.error({ phone: maskPhone(phone) }, 'SMS OTP requested in production without Twilio configuration');
    throw new AppError('SMS OTP delivery service is not configured in production', 503);
  }

  async sendEmailOtp(
    email: string,
    code: string,
    subject: string,
    ttlMinutes: number,
    options: { allowDevOtp?: boolean } = {}
  ): Promise<OtpDispatchResult> {
    if (env.IS_EMAIL_OTP_CONFIGURED && env.RESEND_API_KEY && env.OTP_EMAIL_FROM) {
      let response: Response;
      try {
        response = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${env.RESEND_API_KEY}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: env.OTP_EMAIL_FROM,
            to: [email],
            subject,
            text: `Your Buffet QR verification code is ${code}. It expires in ${ttlMinutes} minutes.`,
          }),
          signal: AbortSignal.timeout(OTP_PROVIDER_TIMEOUT_MS),
        });
      } catch (err) {
        const isTimeout =
          err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
        logger.error(
          { email: maskEmail(email), timeout: isTimeout, errName: err instanceof Error ? err.name : 'UnknownError' },
          'Resend email OTP network/timeout error'
        );
        throw new AppError(
          isTimeout
            ? 'Email OTP delivery timed out. Please try again.'
            : 'Email OTP delivery failed due to a network error.',
          503
        );
      }

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        logger.error({ status: response.status, email: maskEmail(email) }, 'Resend email OTP dispatch failed');
        throw new AppError(`Email OTP delivery failed (${response.status}): ${text || 'Gateway error'}`, 502);
      }

      return { provider: 'resend' };
    }

    if (env.NODE_ENV === 'production') {
      logger.error({ email: maskEmail(email) }, 'Email OTP requested in production without Resend configuration');
      throw new AppError('Email OTP delivery service is not configured in production', 503);
    }

    const exposeDevOtp = options.allowDevOtp !== false;
    logger.info(
      { email: maskEmail(email), subject, ...(exposeDevOtp ? { devOtp: code } : {}), ttlMinutes },
      'DEV Email OTP generated (Resend not configured)'
    );

    return {
      provider: 'console',
      ...(exposeDevOtp ? { devOtp: code } : {}),
    };
  }
}

export const otpNotifier: OtpNotifier = new DefaultOtpNotifier();
