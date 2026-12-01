import { env } from '../../config/env.js';
import { logger } from '../../utils/logger.js';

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
        Body: `Your ServeQR verification code is ${code}. Valid for ${ttlMinutes} minutes.`,
      });

      const credentials = Buffer.from(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`).toString('base64');
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${credentials}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: body.toString(),
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        logger.error({ status: response.status, phone: maskPhone(phone) }, 'Twilio SMS OTP dispatch failed');
        throw new Error(`SMS delivery failed (${response.status}): ${text || 'Gateway error'}`);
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

    logger.warn({ phone: maskPhone(phone) }, 'SMS OTP requested in production without Twilio configuration');
    return { provider: 'console' };
  }

  async sendEmailOtp(
    email: string,
    code: string,
    subject: string,
    ttlMinutes: number,
    options: { allowDevOtp?: boolean } = {}
  ): Promise<OtpDispatchResult> {
    if (env.IS_EMAIL_OTP_CONFIGURED && env.RESEND_API_KEY && env.OTP_EMAIL_FROM) {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.RESEND_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: env.OTP_EMAIL_FROM,
          to: [email],
          subject,
          text: `Your ServeQR verification code is ${code}. It expires in ${ttlMinutes} minutes.`,
        }),
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        logger.error({ status: response.status, email: maskEmail(email) }, 'Resend email OTP dispatch failed');
        throw new Error(`Email OTP delivery failed (${response.status}): ${text || 'Gateway error'}`);
      }

      return { provider: 'resend' };
    }

    const exposeDevOtp = options.allowDevOtp !== false && env.NODE_ENV !== 'production';
    if (env.NODE_ENV !== 'production') {
      logger.info(
        { email: maskEmail(email), subject, ...(exposeDevOtp ? { devOtp: code } : {}), ttlMinutes },
        'DEV Email OTP generated (Resend not configured)'
      );
    } else {
      logger.warn({ email: maskEmail(email) }, 'Email OTP requested in production without Resend configuration');
    }

    return {
      provider: 'console',
      ...(exposeDevOtp ? { devOtp: code } : {}),
    };
  }
}

export const otpNotifier: OtpNotifier = new DefaultOtpNotifier();
