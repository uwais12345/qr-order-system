import { describe, it, expect, vi } from 'vitest';
vi.mock('../../src/config/prisma.js', () => ({ prisma: { subscriptionPlan: { findFirst: vi.fn() } } }));
import { createEnquiryService, enquirySchema, makeMessage, smtpConfig, type EmailMessage } from '../../src/modules/enquiries/enquiry.service.js';

const input = {
  requestId: '123e4567-e89b-42d3-a456-426614174000', type: 'Book a demo' as const,
  name: 'Asha Rai', restaurant: 'Sample Kitchen', email: 'asha@example.org',
  phone: '+91 98765 43210', message: '', website: '',
};
const config = { host: 'smtp.example.org', port: 465, secure: true, requireTLS: false,
  auth: { user: 'sender@example.org', pass: 'test' }, from: 'sender@example.org', to: 'admin@example.org' };
describe('public enquiries', () => {
  it('validates all five types and rejects malicious or extra fields', () => {
    for (const type of ['Book a demo', 'Contact sales', 'Get support', 'Report an issue', 'Submit a complaint']) {
      expect(enquirySchema.safeParse({ ...input, type, message: 'Help with orders' }).success).toBe(true);
    }
    for (const patch of [{ email: 'a@example.org\r\nBcc: x@example.org' }, { restaurant: 'Kitchen\r\nBcc: x' },
      { website: 'spam' }, { phone: '123' }, { price: 1 }, { message: 'x'.repeat(2001) },
      { type: 'Get support', message: '' }]) {
      expect(enquirySchema.safeParse({ ...input, ...patch }).success).toBe(false);
    }
  });
  it('escapes HTML and keeps the configured sender and recipient', () => {
    const message = makeMessage({ ...input, message: '<script>alert(1)</script>' }, 'BQ-test', 'today', config.from, config.to);
    expect(message.html).not.toContain('<script>');
    expect(message.html).toContain('&lt;script&gt;');
    expect(message.replyTo).toBe(input.email);
    expect(message.from.address).toBe(config.from);
    expect(message.to).toBe(config.to);
  });
  it('deduplicates concurrent and repeated accepted requests', async () => {
    const sent: EmailMessage[] = [];
    const send = vi.fn(async (msg: EmailMessage) => { sent.push(msg); });
    const service = createEnquiryService({ config: () => config, provider: () => ({ send }), validatePlan: async () => {} });
    const [a, b] = await Promise.all([service(input), service(input)]);
    expect(a).toEqual(b);
    expect(send).toHaveBeenCalledTimes(2);
    expect(sent[0].to).toBe(config.to);
    expect(sent[1].to).toBe(input.email);
    await expect(service({ ...input, name: 'Other Name' })).rejects.toMatchObject({ statusCode: 409 });
  });
  it('rejects invalid plans before sending and permits retry after SMTP failure', async () => {
    const send = vi.fn().mockRejectedValueOnce(new Error('private SMTP details')).mockResolvedValueOnce(undefined);
    const validatePlan = vi.fn(async (code: string) => { if (code === 'INVALID') throw new Error('invalid'); });
    const service = createEnquiryService({ config: () => config, provider: () => ({ send }), validatePlan });
    await expect(service({ ...input, planCode: 'INVALID' })).rejects.toThrow();
    expect(send).not.toHaveBeenCalled();
    await expect(service(input)).rejects.toMatchObject({ statusCode: 503 });
    await expect(service(input)).resolves.toHaveProperty('reference');
  });
  it('fails closed when delivery is disabled', () => {
    vi.stubEnv('EMAIL_ENABLED', 'false');
    try { expect(smtpConfig).toThrow(); } finally { vi.unstubAllEnvs(); }
  });
});
