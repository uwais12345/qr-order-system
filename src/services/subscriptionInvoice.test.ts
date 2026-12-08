import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPrintableInvoiceHtml } from './subscriptionInvoice.ts';

test('buildPrintableInvoiceHtml formats invoice fields cleanly and escapes HTML/XSS inputs', () => {
  const html = buildPrintableInvoiceHtml({
    invoiceNumber: 'INV-SR001-001',
    status: 'SUCCEEDED',
    currency: 'INR',
    amountInr: 4499,
    billingCycle: 'Monthly',
    issuedAt: '2026-12-09T10:00:00.000Z',
    paidAt: '2026-12-09T10:02:00.000Z',
    failedAt: null,
    periodStart: '2026-12-09T00:00:00.000Z',
    periodEnd: '2027-01-09T00:00:00.000Z',
    paymentMethod: 'CARD',
    methodSummary: 'Visa •••• 4242',
    providerOrderRef: 'order_123',
    providerPaymentRef: 'pay_456',
    failureReason: null,
    seller: {
      name: 'ServeQR Platform Billing',
      email: 'billing@serveqr.io',
      gstin: '29ABCDE1234F1Z5',
    },
    buyer: {
      restaurantId: 'SR001',
      restaurantName: 'Spice <script>alert(1)</script> Kitchen',
      ownerName: 'Priya',
      email: 'priya@spice.in',
      phone: '+91 9845099881',
      address: '42 Church Street, Bengaluru',
    },
    lineItems: [
      {
        description: 'ServeQR Pro Subscription (Monthly Plan)',
        planCode: 'PROFESSIONAL',
        periodStart: '2026-12-09',
        periodEnd: '2027-01-09',
        amountInr: 4499,
      },
    ],
  });

  assert.equal(html.includes('INV-SR001-001'), true);
  assert.equal(html.includes('pay_456'), true);
  assert.equal(html.includes('29ABCDE1234F1Z5'), true);
  assert.equal(html.includes('<script>alert(1)</script>'), false);
  assert.equal(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'), true);
});
