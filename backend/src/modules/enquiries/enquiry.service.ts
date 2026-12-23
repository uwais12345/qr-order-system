import { randomUUID, createHash } from 'node:crypto';
import nodemailer from 'nodemailer';
import { z } from 'zod';
import { AppError, BadRequestError, ConflictError } from '../../utils/errors.js';
import { prisma } from '../../config/prisma.js';
import { logger } from '../../utils/logger.js';
import { toPublicPlan } from '../demo/publicPlan.js';

const strictEmail = z.string().trim().max(160).email();
const CONTROL_CHAR_RE = /[\r\n\x00-\x1f\x7f]/;

/**
 * Extracts a validated bare email address from either `user@example.com` or
 * `Display Name <user@example.com>`. Rejects header injection, multiple addresses,
 * control characters, and malformed inputs.
 */
export function parseSenderAddress(raw: string | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || CONTROL_CHAR_RE.test(trimmed)) return null;
  const angleMatch = /^([^<>"]{1,80})<\s*([^<>\s]+)\s*>$/.exec(trimmed);
  const candidate = angleMatch ? angleMatch[2] : trimmed;
  if (candidate.includes(',') || candidate.includes(';') || candidate.includes('<') || candidate.includes('>')) {
    return null;
  }
  const parsed = strictEmail.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

function logEnquiryFailure(reason: string, details: Record<string, unknown> = {}) {
  // Never log secrets, SMTP passwords, API keys, raw provider bodies, or customer PII.
  logger.error({ module: 'enquiries', reason, ...details }, 'Public enquiry delivery failed');
}

const singleLine = (max: number) => z.string().trim().min(2).max(max).refine(v => !/[\r\n\x00-\x1f\x7f<>]/.test(v));
export const enquirySchema = z.object({
  requestId: z.string().uuid(),
  type: z.enum(['Book a demo', 'Contact sales', 'Get support', 'Report an issue', 'Submit a complaint']),
  name: singleLine(80).refine(v => /^[\p{L}\p{M} .’'-]+$/u.test(v)),
  restaurant: singleLine(120),
  email: z.string().trim().max(160).email().refine(v => !/[\r\n]/.test(v)),
  phone: z.string().trim().max(24).refine(v => /^(?:(?:0|\+?91)?[6-9]\d{9}|\+(?!91)[1-9]\d{7,14})$/.test(v.replace(/[ ()-]/g, ''))),
  message: z.string().trim().max(2000).refine(v => !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(v)).default(''),
  planCode: z.string().trim().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/).optional(),
  website: z.string().max(0).optional(),
}).strict().refine(v => ['Book a demo', 'Contact sales'].includes(v.type) || !!v.message, { message: 'Description required' });
export type EnquiryInput = z.infer<typeof enquirySchema>;
export interface EmailMessage { from: { name: string; address: string }; to: string; replyTo: string; subject: string; text: string; html: string }
export interface EmailProvider { send(message: EmailMessage, requestId?: string): Promise<void> }
const escapeHtml = (v: string) => v.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
export function makeMessage(input: EnquiryInput, reference: string, date: string, from: string, to: string): EmailMessage {
  const rows = [
    ['Enquiry', input.type], ['Name', input.name], ['Restaurant', input.restaurant],
    ['Email', input.email], ['Phone', input.phone], ...(input.planCode ? [['Plan', input.planCode]] : []),
    ['Message', input.message || 'Not provided'], ...(date ? [['Submitted (UTC)', date]] : []), ['Reference', reference],
  ];
  return {
    from: { name: 'BuffetQR', address: from }, to, replyTo: input.email,
    subject: '[BuffetQR] ' + input.type + ' — ' + input.restaurant,
    text: 'BuffetQR enquiry\n\n' + rows.map(([k, v]) => k + ': ' + v).join('\n'),
    html: '<!doctype html><html><body style="font-family:Arial,sans-serif;color:#182923;background:#f3f6f4;padding:20px"><div style="max-width:600px;margin:auto;background:white;padding:24px;border:1px solid #dce5df"><h1 style="font-size:24px;color:#087f5b">BuffetQR</h1><h2 style="font-size:18px">Customer enquiry</h2>' +
      rows.map(([k, v]) => '<p style="border-bottom:1px solid #e4e9e6;padding:8px 0"><strong>' + escapeHtml(k) + '</strong><br>' + escapeHtml(v).replace(/\n/g, '<br>') + '</p>').join('') + '</div></body></html>',
  };
}

export function smtpConfig() {
  const e = process.env;
  if (e.EMAIL_ENABLED !== 'true') {
    logEnquiryFailure('EMAIL_DISABLED', { provider: 'smtp' });
    throw new AppError('Email is unavailable', 503);
  }
  const from = parseSenderAddress(e.EMAIL_FROM);
  const to = strictEmail.safeParse(e.EMAIL_TO);
  const user = strictEmail.safeParse(e.SMTP_USER);
  const port = Number(e.SMTP_PORT || 465);
  const invalid: string[] = [];
  if (!from) invalid.push('EMAIL_FROM');
  if (!to.success) invalid.push('EMAIL_TO');
  if (!user.success) invalid.push('SMTP_USER');
  if (!e.SMTP_PASS) invalid.push('SMTP_PASS');
  if (!e.SMTP_HOST) invalid.push('SMTP_HOST');
  if (![465, 587].includes(port)) invalid.push('SMTP_PORT');
  if (!['true', 'false'].includes(e.SMTP_SECURE || '') ||
      (port === 465 && e.SMTP_SECURE !== 'true') || (port === 587 && e.SMTP_SECURE !== 'false')) {
    invalid.push('SMTP_SECURE');
  }
  if (invalid.length > 0 || !from || !to.success || !user.success) {
    logEnquiryFailure('INVALID_SMTP_CONFIG', { invalidVars: invalid });
    throw new AppError('Email is unavailable', 503);
  }
  return { host: e.SMTP_HOST!, port, secure: port === 465, requireTLS: port === 587,
    auth: { user: user.data, pass: e.SMTP_PASS! }, from, to: to.data };
}
export function createSmtpProvider(config: ReturnType<typeof smtpConfig>): EmailProvider {
  const { from: _from, to: _to, ...transport } = config;
  const mail = nodemailer.createTransport({ ...transport, connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 15000, logger: false, debug: false });
  return { async send(message) {
    try {
      const result = await mail.sendMail({ ...message, disableFileAccess: true, disableUrlAccess: true });
      if (!result.accepted?.length || result.rejected?.length) {
        logEnquiryFailure('SMTP_REJECTED', { acceptedCount: result.accepted?.length ?? 0, rejectedCount: result.rejected?.length ?? 0 });
        throw new Error('Delivery rejected');
      }
    } catch (err) {
      const code = err && typeof err === 'object' && 'code' in err && typeof err.code === 'string' ? err.code : 'UNKNOWN';
      const responseCode = err && typeof err === 'object' && 'responseCode' in err && typeof err.responseCode === 'number' ? err.responseCode : undefined;
      logEnquiryFailure('SMTP_SEND_ERROR', { smtpCode: code, ...(responseCode !== undefined ? { responseCode } : {}) });
      throw new Error('Email delivery could not be confirmed');
    }
  } };
}
async function validatePlan(code: string) {
  const plan = await prisma.subscriptionPlan.findFirst({ where: { code, status: 'ACTIVE' } });
  if (!plan || !toPublicPlan(plan)) throw new BadRequestError('Selected plan is unavailable');
}
// Bounded, process-local idempotency. Deployments with multiple instances need a shared store.
export function createEnquiryService<C extends { from: string; to: string }>(deps: {
  config: () => C;
  provider: (config: C) => EmailProvider;
  validatePlan: (code: string) => Promise<void>;
}) {
  const entries = new Map<string, { hash: string; expires: number; result: Promise<{ reference: string }> }>();
  return async (input: EnquiryInput) => {
    const now = Date.now();
    for (const [key, entry] of entries) if (entry.expires <= now) entries.delete(key);
    const hash = createHash('sha256').update(JSON.stringify(input)).digest('hex');
    const previous = entries.get(input.requestId);
    if (previous) {
      if (previous.hash !== hash) throw new ConflictError('Request identifier already used');
      return previous.result;
    }
    if (entries.size >= 5000) throw new AppError('Please try again later', 503);
    const config = deps.config();
    const result = (async () => {
      if (input.planCode) await deps.validatePlan(input.planCode);
      // Stable HTTPS content lets the provider deduplicate retries after a lost response.
      const stable = 'provider' in config && config.provider === 'resend';
      const reference = 'BQ-' + (stable ? input.requestId : randomUUID()).replace(/-/g, '').slice(0, 8).toUpperCase();
      try {
        await deps.provider(config).send(makeMessage(input, reference, stable ? '' : new Date().toISOString(), config.from, config.to), input.requestId);
      } catch {
        throw new AppError('Unable to submit enquiry. Please try again later.', 503);
      }
      return { reference };
    })();
    entries.set(input.requestId, { hash, expires: now + 30 * 60 * 1000, result });
    try { return await result; } catch (error) { entries.delete(input.requestId); throw error; }
  };
}
// Explicit selection preserves existing SMTP deployments. HTTPS works on Render Free.
export function enquiryEmailConfig() {
  const provider = (process.env.EMAIL_PROVIDER || 'smtp').trim().toLowerCase();
  if (provider === 'smtp') return { provider: 'smtp', ...smtpConfig() } as const;
  if (provider !== 'resend') {
    logEnquiryFailure('INVALID_EMAIL_PROVIDER', { allowedProviders: ['smtp', 'resend'] });
    throw new AppError('Email is unavailable', 503);
  }
  if (process.env.EMAIL_ENABLED !== 'true') {
    logEnquiryFailure('EMAIL_DISABLED', { provider: 'resend' });
    throw new AppError('Email is unavailable', 503);
  }
  const from = parseSenderAddress(process.env.EMAIL_FROM);
  const to = strictEmail.safeParse(process.env.EMAIL_TO);
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const invalid: string[] = [];
  if (!from) invalid.push('EMAIL_FROM');
  if (!to.success) invalid.push('EMAIL_TO');
  if (!apiKey || CONTROL_CHAR_RE.test(apiKey)) invalid.push('RESEND_API_KEY');
  if (invalid.length > 0 || !from || !to.success || !apiKey) {
    logEnquiryFailure('INVALID_RESEND_CONFIG', { invalidVars: invalid });
    throw new AppError('Email is unavailable', 503);
  }
  return { provider: 'resend', from, to: to.data, apiKey } as const;
}

export function createEnquiryEmailProvider(config: ReturnType<typeof enquiryEmailConfig>): EmailProvider {
  if (config.provider === 'smtp') {
    const { provider: _provider, ...smtp } = config;
    return createSmtpProvider(smtp);
  }
  return { async send(message, requestId) {
    // Do not log provider responses, credentials or customer contact details.
    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${config.apiKey}`, 'Content-Type': 'application/json',
          ...(requestId ? { 'Idempotency-Key': `enquiry/${requestId}` } : {}) },
        body: JSON.stringify({ from: `BuffetQR <${config.from}>`, to: [config.to],
          reply_to: message.replyTo, subject: message.subject, text: message.text, html: message.html }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) {
        logEnquiryFailure('RESEND_HTTP_ERROR', { providerStatus: response.status });
        throw new Error('Delivery rejected');
      }
      const result: unknown = await response.json();
      if (!result || typeof result !== 'object' || !('id' in result) || typeof result.id !== 'string' || !result.id.trim()) {
        logEnquiryFailure('RESEND_MISSING_ID');
        throw new Error('Delivery not confirmed');
      }
    } catch (err) {
      if (err instanceof Error && (err.message === 'Delivery rejected' || err.message === 'Delivery not confirmed')) {
        throw new Error('Email delivery could not be confirmed');
      }
      const isTimeout = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
      logEnquiryFailure(isTimeout ? 'RESEND_TIMEOUT' : 'RESEND_NETWORK_ERROR');
      throw new Error('Email delivery could not be confirmed');
    }
  } };
}

export const submitEnquiry = createEnquiryService({ config: enquiryEmailConfig, provider: createEnquiryEmailProvider, validatePlan });
