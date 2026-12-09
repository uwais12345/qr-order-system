export interface RazorpayCheckoutOptions {
  keyId: string;
  amountPaise: number;
  currency: string;
  restaurantName: string;
  orderNumber: string;
  providerOrderId?: string;
  subscriptionId?: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  description?: string;
}

export interface RazorpayCheckoutResult {
  razorpayOrderId: string;
  razorpaySubscriptionId?: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => {
      open: () => void;
      on: (event: string, handler: (resp: any) => void) => void;
    };
  }
}

let scriptPromise: Promise<boolean> | null = null;

function isValidPublicRazorpayKey(keyId: string | undefined): keyId is string {
  if (!keyId) return false;
  const trimmed = keyId.trim();
  if (!trimmed || trimmed.includes('*') || /placeholder|replace_me/i.test(trimmed)) {
    return false;
  }
  return trimmed.startsWith('rzp_test_') || trimmed.startsWith('rzp_live_');
}

export function loadRazorpaySdk(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.Razorpay) return Promise.resolve(true);
  if (scriptPromise) return scriptPromise;

  scriptPromise = new Promise((resolve) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => {
      resolve(Boolean(window.Razorpay));
    };
    script.onerror = () => {
      scriptPromise = null;
      script.remove();
      resolve(false);
    };
    document.body.appendChild(script);
  });

  return scriptPromise;
}

export function preloadRazorpaySdk(): void {
  if (typeof window === 'undefined' || window.Razorpay) return;
  void loadRazorpaySdk();
}

export async function openRazorpayCheckout(
  opts: RazorpayCheckoutOptions
): Promise<RazorpayCheckoutResult> {
  if (!opts.providerOrderId && !opts.subscriptionId) {
    throw new Error('Missing Razorpay order or subscription identifier.');
  }
  if (!isValidPublicRazorpayKey(opts.keyId)) {
    throw new Error(
      'Razorpay public key is invalid or unconfigured. Please contact restaurant or platform support.'
    );
  }
  if (!Number.isFinite(opts.amountPaise) || opts.amountPaise <= 0) {
    throw new Error('Invalid payment amount returned by server.');
  }

  const loaded = await loadRazorpaySdk();
  if (!loaded || !window.Razorpay) {
    throw new Error('Unable to load Razorpay Checkout SDK. Please verify network connectivity.');
  }

  return new Promise((resolve, reject) => {
    const rzp = new window.Razorpay!({
      key: opts.keyId,
      amount: opts.amountPaise,
      currency: opts.currency,
      name: opts.restaurantName,
      description: opts.description || `Order ${opts.orderNumber}`,
      ...(opts.subscriptionId
        ? { subscription_id: opts.subscriptionId }
        : { order_id: opts.providerOrderId }),
      prefill: {
        name: opts.customerName,
        contact: opts.customerPhone,
        ...(opts.customerEmail ? { email: opts.customerEmail } : {}),
      },
      theme: { color: '#087F5B' },
      handler: (response: {
        razorpay_order_id?: string;
        razorpay_subscription_id?: string;
        razorpay_payment_id: string;
        razorpay_signature: string;
      }) => {
        resolve({
          razorpayOrderId: response.razorpay_order_id || opts.providerOrderId || '',
          ...(response.razorpay_subscription_id || opts.subscriptionId
            ? {
                razorpaySubscriptionId:
                  response.razorpay_subscription_id || opts.subscriptionId,
              }
            : {}),
          razorpayPaymentId: response.razorpay_payment_id,
          razorpaySignature: response.razorpay_signature,
        });
      },
      modal: {
        ondismiss: () => {
          reject(new Error('Payment cancelled by user before completion.'));
        },
      },
    });

    rzp.on('payment.failed', (resp: { error?: { description?: string } }) => {
      reject(new Error(resp?.error?.description || 'Payment failed at gateway.'));
    });

    rzp.open();
  });
}
