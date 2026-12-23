import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('../../src/config/prisma.js', () => ({ prisma: { subscriptionPlan: { findFirst: vi.fn() } } }));
import { createEnquiryEmailProvider, createEnquiryService, enquiryEmailConfig, makeMessage, parseSenderAddress } from '../../src/modules/enquiries/enquiry.service.js';

const input = {
  requestId: '123e4567-e89b-42d3-a456-426614174000', type: 'Book a demo' as const,
  name: 'Asha Rai', restaurant: 'Sample Kitchen', email: 'asha@example.org',
  phone: '9876543210', message: '', website: '',
};
function configure() {
  vi.stubEnv('EMAIL_ENABLED', 'true');
  vi.stubEnv('EMAIL_PROVIDER', 'resend');
  vi.stubEnv('EMAIL_FROM', 'sender@example.org');
  vi.stubEnv('EMAIL_TO', 'team@example.org');
  vi.stubEnv('RESEND_API_KEY', 'test-key');
}
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
describe('HTTPS enquiry delivery', () => {
  it('requires explicit valid configuration', () => {
    configure();
    vi.stubEnv('EMAIL_FROM', 'invalid');
    expect(enquiryEmailConfig).toThrow();
    vi.stubEnv('EMAIL_FROM', 'sender@example.org');
    vi.stubEnv('RESEND_API_KEY', '');
    expect(enquiryEmailConfig).toThrow();
    vi.stubEnv('EMAIL_PROVIDER', 'unknown');
    expect(enquiryEmailConfig).toThrow();
  });
  it('sends to the configured inbox and retries with identical content and key', async () => {
    configure();
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response('', { status: 503 }))
      .mockResolvedValueOnce(Response.json({ id: 'provider-id' }));
    vi.stubGlobal('fetch', fetchMock);
    const service = createEnquiryService({ config: enquiryEmailConfig, provider: createEnquiryEmailProvider, validatePlan: async () => {} });
    await expect(service(input)).rejects.toMatchObject({ statusCode: 503 });
    await expect(service(input)).resolves.toEqual({ reference: 'BQ-123E4567' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [url, first] = fetchMock.mock.calls[0];
    const [, second] = fetchMock.mock.calls[1];
    expect(url).toBe('https://api.resend.com/emails');
    expect(first.body).toBe(second.body);
    expect(first.headers['Idempotency-Key']).toBe('enquiry/' + input.requestId);
    expect(second.headers['Idempotency-Key']).toBe(first.headers['Idempotency-Key']);
    expect(JSON.parse(first.body)).toMatchObject({ from: 'BuffetQR <sender@example.org>', to: ['team@example.org'], reply_to: input.email });
  });
  it('does not confirm a response without a provider message ID', async () => {
    configure();
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({})));
    const service = createEnquiryService({ config: enquiryEmailConfig, provider: createEnquiryEmailProvider, validatePlan: async () => {} });
    await expect(service(input)).rejects.toMatchObject({ statusCode: 503 });
  });
  it('accepts display-name EMAIL_FROM without double wrapping and rejects header injection', () => {
    configure();
    vi.stubEnv('EMAIL_FROM', 'BuffetQR <sender@example.org>');
    expect(enquiryEmailConfig().from).toBe('sender@example.org');
    expect(parseSenderAddress('Buffet QR <noreply@buffetqr.in>')).toBe('noreply@buffetqr.in');
    expect(parseSenderAddress('noreply@buffetqr.in')).toBe('noreply@buffetqr.in');
    expect(parseSenderAddress('BuffetQR <a@b.com\r\nBcc: x@y.com>')).toBeNull();
    expect(parseSenderAddress('a@b.com, c@d.com')).toBeNull();
  });
  it('handles Resend 403 unverified domain and network timeout with clean 503', async () => {
    configure();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response('Domain not verified', { status: 403 }))
      .mockRejectedValueOnce(Object.assign(new Error('timeout'), { name: 'TimeoutError' })));
    const service = createEnquiryService({ config: enquiryEmailConfig, provider: createEnquiryEmailProvider, validatePlan: async () => {} });
    await expect(service(input)).rejects.toMatchObject({ statusCode: 503 });
    await expect(service(input)).rejects.toMatchObject({ statusCode: 503 });
  });
  it('fails closed when EMAIL_ENABLED is false even with Resend configured', () => {
    configure();
    vi.stubEnv('EMAIL_ENABLED', 'false');
    expect(enquiryEmailConfig).toThrow();
  });
  it('renders BuffetQR PNG logo and omits empty Message row', () => {
    const emptyMsg = makeMessage({ ...input, message: '' }, 'BQ-123E4567', '', 'noreply@buffetqr.in', 'team@example.org');
    expect(emptyMsg.html).toContain('https://buffetqr.in/icons/icon-192.png');
    expect(emptyMsg.html).not.toContain('Not provided');
    expect(emptyMsg.text).not.toContain('Message:');
    const withMsg = makeMessage({ ...input, message: 'Need 30 tables' }, 'BQ-123E4567', '', 'noreply@buffetqr.in', 'team@example.org');
    expect(withMsg.html).toContain('Need 30 tables');
    expect(withMsg.text).toContain('Message: Need 30 tables');
  });
});
