import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { openRazorpayCheckout } from './razorpayCheckout';

describe('openRazorpayCheckout', () => {
  const originalWindow = (globalThis as any).window;

  beforeEach(() => {
    (globalThis as any).window = {};
  });

  afterEach(() => {
    if (originalWindow === undefined) {
      delete (globalThis as any).window;
    } else {
      (globalThis as any).window = originalWindow;
    }
  });

  it('rejects cleanly when neither providerOrderId nor subscriptionId is provided', async () => {
    await assert.rejects(
      () =>
        openRazorpayCheckout({
          keyId: 'rzp_test_sample',
          amountPaise: 50000,
          currency: 'INR',
          restaurantName: 'Spice Garden',
          orderNumber: 'SQ-101',
          customerName: 'Asha',
          customerPhone: '9876543210',
        }),
      /Missing Razorpay order or subscription identifier/
    );
  });

  it('opens order_id checkout and returns verified payment signature payload', async () => {
    let capturedOptions: Record<string, any> | null = null;
    (globalThis as any).window = {
      Razorpay: function MockRazorpay(opts: Record<string, any>) {
        capturedOptions = opts;
        return {
          on: () => {},
          open: () => {
            opts.handler({
              razorpay_order_id: 'order_Test123',
              razorpay_payment_id: 'pay_Test456',
              razorpay_signature: 'sig_Test789',
            });
          },
        };
      },
    };

    const result = await openRazorpayCheckout({
      keyId: 'rzp_test_sample',
      amountPaise: 67200,
      currency: 'INR',
      restaurantName: 'Spice Garden',
      orderNumber: 'SQ-101',
      providerOrderId: 'order_Test123',
      customerName: 'Asha',
      customerPhone: '9876543210',
    });

    const passedOpts = capturedOptions as Record<string, any> | null;
    assert.equal(passedOpts?.order_id, 'order_Test123');
    assert.equal(passedOpts?.subscription_id, undefined);
    assert.equal(result.razorpayOrderId, 'order_Test123');
    assert.equal(result.razorpayPaymentId, 'pay_Test456');
    assert.equal(result.razorpaySignature, 'sig_Test789');
  });

  it('opens subscription_id Auto-Pay mandate checkout and resolves razorpaySubscriptionId', async () => {
    let capturedOptions: Record<string, any> | null = null;
    (globalThis as any).window = {
      Razorpay: function MockRazorpay(opts: Record<string, any>) {
        capturedOptions = opts;
        return {
          on: () => {},
          open: () => {
            opts.handler({
              razorpay_subscription_id: 'sub_Mandate123',
              razorpay_payment_id: 'pay_SubAuth456',
              razorpay_signature: 'sig_Sub789',
            });
          },
        };
      },
    };

    const result = await openRazorpayCheckout({
      keyId: 'rzp_test_sample',
      amountPaise: 349900,
      currency: 'INR',
      restaurantName: 'ServeQR Platform Billing',
      orderNumber: 'INV-SR001-010',
      subscriptionId: 'sub_Mandate123',
      customerName: 'Priya',
      customerPhone: '9876543210',
    });

    const passedOpts = capturedOptions as Record<string, any> | null;
    assert.equal(passedOpts?.subscription_id, 'sub_Mandate123');
    assert.equal(passedOpts?.order_id, undefined);
    assert.equal(result.razorpaySubscriptionId, 'sub_Mandate123');
    assert.equal(result.razorpayPaymentId, 'pay_SubAuth456');
    assert.equal(result.razorpaySignature, 'sig_Sub789');
  });

  it('rejects invalid or placeholder Razorpay keyId and zero amount before opening SDK', async () => {
    await assert.rejects(
      () =>
        openRazorpayCheckout({
          keyId: 'rzp_test_placeholder',
          amountPaise: 50000,
          currency: 'INR',
          restaurantName: 'Spice Garden',
          orderNumber: 'SQ-102',
          providerOrderId: 'order_Test123',
          customerName: 'Asha',
          customerPhone: '9876543210',
        }),
      /Razorpay public key is invalid or unconfigured/
    );

    await assert.rejects(
      () =>
        openRazorpayCheckout({
          keyId: 'rzp_test_sample',
          amountPaise: 0,
          currency: 'INR',
          restaurantName: 'Spice Garden',
          orderNumber: 'SQ-103',
          providerOrderId: 'order_Test123',
          customerName: 'Asha',
          customerPhone: '9876543210',
        }),
      /Invalid payment amount returned by server/
    );
  });
});
