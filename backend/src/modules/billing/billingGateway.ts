import crypto from 'crypto';
import Razorpay from 'razorpay';
import { containsPlaceholderMarker, env } from '../../config/env.js';
import { prisma } from '../../config/prisma.js';
import { AppError } from '../../utils/errors.js';
import { decryptSecret, maskRazorpayKeyId } from '../../utils/secretVault.js';

export type BillingGatewaySource = 'DATABASE' | 'ENV' | 'NONE';
export type BillingGatewayMode = 'LIVE' | 'TEST' | 'UNCONFIGURED';

export interface PublicBillingGatewayStatus {
  configured: boolean;
  mode: BillingGatewayMode;
  source: BillingGatewaySource;
  keyIdMasked: string | null;
  secretConfigured: boolean;
  webhookSecretConfigured: boolean;
  receiverName: string;
  supportEmail: string;
  gstin: string | null;
  allowRestaurantSelfCancel: boolean;
  allowRestaurantOnlinePay: boolean;
  lastVerifiedAt: string | null;
}

export interface CreateBillingOrderInput {
  amountPaise: number;
  currency: string;
  receipt: string;
  notes?: Record<string, string>;
}

export interface CreateBillingOrderResult {
  providerOrderId: string;
  amountPaise: number;
  currency: string;
  keyId: string;
}

export interface VerifyBillingSignatureInput {
  providerOrderId: string;
  providerPaymentId: string;
  signature: string;
}

export interface PaymentMethodSummaryResult {
  paymentMethod: string;
  methodSummary: string;
}

export interface CreatePlanInput {
  name: string;
  description?: string;
  amountPaise: number;
  currency?: string;
  period: 'monthly' | 'yearly';
  interval?: number;
  notes?: Record<string, string>;
}

export interface CreateBillingSubscriptionInput {
  providerPlanId: string;
  totalCount: number;
  customerNotify?: 0 | 1;
  notes?: Record<string, string>;
}

export interface CreateBillingSubscriptionResult {
  providerSubscriptionId: string;
  providerPlanId: string;
  status: string;
  shortUrl: string | null;
  currentStart: number | null;
  currentEnd: number | null;
  chargeAt: number | null;
}

export interface VerifyBillingSubscriptionSignatureInput {
  providerSubscriptionId: string;
  providerPaymentId: string;
  signature: string;
}

export interface SubscriptionBillingGatewayAdapter {
  getPublicStatus(): Promise<PublicBillingGatewayStatus>;
  getPublicKeyId(): Promise<string>;
  createOrder(input: CreateBillingOrderInput): Promise<CreateBillingOrderResult>;
  verifyCheckoutSignature(input: VerifyBillingSignatureInput): Promise<boolean>;
  createPlan?(input: CreatePlanInput): Promise<{ providerPlanId: string }>;
  createSubscription?(
    input: CreateBillingSubscriptionInput
  ): Promise<CreateBillingSubscriptionResult>;
  fetchSubscription?(providerSubscriptionId: string): Promise<CreateBillingSubscriptionResult>;
  cancelSubscription?(
    providerSubscriptionId: string,
    cancelAtCycleEnd?: boolean
  ): Promise<CreateBillingSubscriptionResult>;
  verifySubscriptionSignature?(
    input: VerifyBillingSubscriptionSignatureInput
  ): Promise<boolean>;
  verifyWebhookSignature(rawBody: Buffer, signatureHeader: string): Promise<boolean>;
  fetchPaymentMethodDetails(providerPaymentId: string): Promise<PaymentMethodSummaryResult | null>;
  verifyGatewayCredentials(): Promise<PublicBillingGatewayStatus>;
}

interface ResolvedGatewayCredentials {
  configured: boolean;
  mode: BillingGatewayMode;
  source: BillingGatewaySource;
  keyId: string;
  keySecret: string;
  webhookSecret: string;
  receiverName: string;
  supportEmail: string;
  gstin: string | null;
  allowRestaurantSelfCancel: boolean;
  allowRestaurantOnlinePay: boolean;
  lastVerifiedAt: Date | null;
}

function timingSafeHexCompare(expectedHex: string, actualHex: string): boolean {
  if (!expectedHex || !actualHex || expectedHex.length !== actualHex.length) {
    return false;
  }
  try {
    return crypto.timingSafeEqual(
      Buffer.from(expectedHex, 'hex'),
      Buffer.from(actualHex, 'hex')
    );
  } catch {
    return false;
  }
}

function detectMode(keyId: string): BillingGatewayMode {
  if (keyId.startsWith('rzp_live_')) return 'LIVE';
  if (keyId.startsWith('rzp_test_')) return 'TEST';
  return 'UNCONFIGURED';
}

function formatPaymentMethodSummary(payment: any): PaymentMethodSummaryResult {
  const rawMethod = String(payment?.method || 'online').toUpperCase();
  if (rawMethod === 'CARD' && payment?.card) {
    const net = payment.card.network ? `${payment.card.network} ` : '';
    const last4 = payment.card.last4 ? `•••• ${payment.card.last4}` : 'Card';
    return { paymentMethod: 'CARD', methodSummary: `${net}${last4}`.trim() };
  }
  if (rawMethod === 'UPI') {
    const vpa = typeof payment?.vpa === 'string' && payment.vpa.trim() ? ` · ${payment.vpa.trim()}` : '';
    return { paymentMethod: 'UPI', methodSummary: `UPI${vpa}` };
  }
  if (rawMethod === 'NETBANKING') {
    const bank = payment?.bank ? ` (${payment.bank})` : '';
    return { paymentMethod: 'NETBANKING', methodSummary: `NetBanking${bank}` };
  }
  if (rawMethod === 'WALLET') {
    const wallet = payment?.wallet ? ` (${payment.wallet})` : '';
    return { paymentMethod: 'WALLET', methodSummary: `Wallet${wallet}` };
  }
  return { paymentMethod: 'RAZORPAY_CHECKOUT', methodSummary: 'Razorpay Checkout' };
}

export class RazorpayBillingGatewayAdapter implements SubscriptionBillingGatewayAdapter {
  private cachedClientKey = '';
  private cachedClient: Razorpay | null = null;

  private async resolveCredentials(): Promise<ResolvedGatewayCredentials> {
    let settings: any = null;
    try {
      if (typeof prisma.platformSettings?.findUnique === 'function') {
        settings = await prisma.platformSettings.findUnique({ where: { id: 'default' } });
      }
    } catch {
      settings = null;
    }

    const receiverName = settings?.billingReceiverName?.trim() || 'Buffet QR Platform Billing';
    const supportEmail = settings?.billingSupportEmail?.trim() || 'billing@serveqr.io';
    const gstin = settings?.billingGstin?.trim() || null;
    const allowRestaurantSelfCancel = settings?.allowRestaurantSelfCancel ?? true;
    const allowRestaurantOnlinePay = settings?.allowRestaurantOnlinePay ?? true;
    const lastVerifiedAt: Date | null = settings?.billingRazorpayVerifiedAt ?? null;

    // Resolve Webhook Secret cleanly (DB vault -> subscription webhook env -> shared webhook env)
    let webhookSecret = '';
    if (settings?.billingRazorpayWebhookSecretEnc) {
      try {
        webhookSecret = decryptSecret(settings.billingRazorpayWebhookSecretEnc);
      } catch {
        webhookSecret = '';
      }
    }
    if (!webhookSecret && env.RAZORPAY_SUBSCRIPTION_WEBHOOK_SECRET) {
      webhookSecret = env.RAZORPAY_SUBSCRIPTION_WEBHOOK_SECRET;
    }
    if (
      !webhookSecret &&
      env.RAZORPAY_WEBHOOK_SECRET &&
      !containsPlaceholderMarker(env.RAZORPAY_WEBHOOK_SECRET)
    ) {
      webhookSecret = env.RAZORPAY_WEBHOOK_SECRET;
    }

    // 1. Prefer encrypted Super Admin Vault credentials stored in PlatformSettings
    if (settings?.billingRazorpayKeyId && settings?.billingRazorpayKeySecretEnc) {
      try {
        const keySecret = decryptSecret(settings.billingRazorpayKeySecretEnc);
        const keyId = settings.billingRazorpayKeyId.trim();
        if (keyId && keySecret && !containsPlaceholderMarker(keyId) && !containsPlaceholderMarker(keySecret)) {
          return {
            configured: true,
            mode: detectMode(keyId),
            source: 'DATABASE',
            keyId,
            keySecret,
            webhookSecret,
            receiverName,
            supportEmail,
            gstin,
            allowRestaurantSelfCancel,
            allowRestaurantOnlinePay,
            lastVerifiedAt,
          };
        }
      } catch {
        // Fall through cleanly if DB vault key fails decryption
      }
    }

    // 2. Fallback to dedicated env billing credentials
    const subKeyId = env.RAZORPAY_SUBSCRIPTION_KEY_ID?.trim();
    const subSecret = env.RAZORPAY_SUBSCRIPTION_KEY_SECRET?.trim();
    if (
      subKeyId &&
      subSecret &&
      !containsPlaceholderMarker(subKeyId) &&
      !containsPlaceholderMarker(subSecret)
    ) {
      return {
        configured: true,
        mode: detectMode(subKeyId),
        source: 'ENV',
        keyId: subKeyId,
        keySecret: subSecret,
        webhookSecret,
        receiverName,
        supportEmail,
        gstin,
        allowRestaurantSelfCancel,
        allowRestaurantOnlinePay,
        lastVerifiedAt,
      };
    }

    // 3. Final fallback to primary platform Razorpay credentials when configured (non-placeholder)
    const fallbackId = env.RAZORPAY_KEY_ID?.trim();
    const fallbackSecret = env.RAZORPAY_KEY_SECRET?.trim();
    if (
      fallbackId &&
      fallbackSecret &&
      !containsPlaceholderMarker(fallbackId) &&
      !containsPlaceholderMarker(fallbackSecret)
    ) {
      return {
        configured: true,
        mode: detectMode(fallbackId),
        source: 'ENV',
        keyId: fallbackId,
        keySecret: fallbackSecret,
        webhookSecret,
        receiverName,
        supportEmail,
        gstin,
        allowRestaurantSelfCancel,
        allowRestaurantOnlinePay,
        lastVerifiedAt,
      };
    }

    return {
      configured: false,
      mode: 'UNCONFIGURED',
      source: 'NONE',
      keyId: '',
      keySecret: '',
      webhookSecret,
      receiverName,
      supportEmail,
      gstin,
      allowRestaurantSelfCancel,
      allowRestaurantOnlinePay,
      lastVerifiedAt,
    };
  }

  private getClient(creds: ResolvedGatewayCredentials): Razorpay {
    if (!creds.configured) {
      throw new AppError(
        'Platform Razorpay billing receiver credentials are not configured yet.',
        503,
        { code: 'BILLING_GATEWAY_UNCONFIGURED' }
      );
    }
    const cacheKey = `${creds.keyId}:${crypto
      .createHash('sha256')
      .update(creds.keySecret)
      .digest('hex')
      .slice(0, 12)}`;
    if (!this.cachedClient || this.cachedClientKey !== cacheKey) {
      this.cachedClient = new Razorpay({
        key_id: creds.keyId,
        key_secret: creds.keySecret,
      });
      this.cachedClientKey = cacheKey;
    }
    return this.cachedClient;
  }

  async getPublicStatus(): Promise<PublicBillingGatewayStatus> {
    const creds = await this.resolveCredentials();
    return {
      configured: creds.configured,
      mode: creds.mode,
      source: creds.source,
      keyIdMasked: creds.configured ? maskRazorpayKeyId(creds.keyId) : null,
      secretConfigured: creds.configured,
      webhookSecretConfigured: Boolean(creds.webhookSecret),
      receiverName: creds.receiverName,
      supportEmail: creds.supportEmail,
      gstin: creds.gstin,
      allowRestaurantSelfCancel: creds.allowRestaurantSelfCancel,
      allowRestaurantOnlinePay: creds.allowRestaurantOnlinePay,
      lastVerifiedAt: creds.lastVerifiedAt ? creds.lastVerifiedAt.toISOString() : null,
    };
  }

  async getPublicKeyId(): Promise<string> {
    const creds = await this.resolveCredentials();
    if (!creds.configured || !creds.keyId) {
      throw new AppError(
        'Platform Razorpay billing receiver credentials are not configured yet.',
        503,
        { code: 'BILLING_GATEWAY_UNCONFIGURED' }
      );
    }
    return creds.keyId;
  }

  async createOrder(input: CreateBillingOrderInput): Promise<CreateBillingOrderResult> {
    const creds = await this.resolveCredentials();
    const client = this.getClient(creds);
    try {
      const order: any = await client.orders.create({
        amount: input.amountPaise,
        currency: input.currency,
        receipt: input.receipt,
        notes: input.notes,
        partial_payment: false,
      });
      return {
        providerOrderId: order.id,
        amountPaise: Number(order.amount),
        currency: order.currency || input.currency,
        keyId: creds.keyId,
      };
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(
        'Payment gateway rejected or failed to initialize subscription checkout.',
        502
      );
    }
  }

  async verifyCheckoutSignature(input: VerifyBillingSignatureInput): Promise<boolean> {
    const creds = await this.resolveCredentials();
    if (!creds.configured || !creds.keySecret) {
      return false;
    }
    const payload = `${input.providerOrderId}|${input.providerPaymentId}`;
    const expected = crypto
      .createHmac('sha256', creds.keySecret)
      .update(payload)
      .digest('hex');
    return timingSafeHexCompare(expected, input.signature.trim().toLowerCase());
  }

  async createPlan(input: CreatePlanInput): Promise<{ providerPlanId: string }> {
    const creds = await this.resolveCredentials();
    const client = this.getClient(creds);
    try {
      const plan: any = await client.plans.create({
        period: input.period,
        interval: input.interval ?? 1,
        item: {
          name: input.name,
          amount: input.amountPaise,
          currency: input.currency ?? 'INR',
          description: input.description ?? `${input.name} Subscription`,
        },
        notes: input.notes,
      });
      return { providerPlanId: String(plan.id) };
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(
        'Razorpay rejected or failed to create recurring subscription plan.',
        502
      );
    }
  }

  async createSubscription(
    input: CreateBillingSubscriptionInput
  ): Promise<CreateBillingSubscriptionResult> {
    const creds = await this.resolveCredentials();
    const client = this.getClient(creds);
    try {
      const sub: any = await client.subscriptions.create({
        plan_id: input.providerPlanId,
        total_count: input.totalCount,
        customer_notify: input.customerNotify ?? 1,
        notes: input.notes,
      });
      return {
        providerSubscriptionId: String(sub.id),
        providerPlanId: String(sub.plan_id ?? input.providerPlanId),
        status: String(sub.status ?? 'created'),
        shortUrl: typeof sub.short_url === 'string' ? sub.short_url : null,
        currentStart: typeof sub.current_start === 'number' ? sub.current_start : null,
        currentEnd: typeof sub.current_end === 'number' ? sub.current_end : null,
        chargeAt: typeof sub.charge_at === 'number' ? sub.charge_at : null,
      };
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(
        'Razorpay rejected or failed to initialize recurring subscription mandate.',
        502
      );
    }
  }

  async fetchSubscription(
    providerSubscriptionId: string
  ): Promise<CreateBillingSubscriptionResult> {
    const creds = await this.resolveCredentials();
    const client = this.getClient(creds);
    try {
      const sub: any = await client.subscriptions.fetch(providerSubscriptionId);
      return {
        providerSubscriptionId: String(sub.id),
        providerPlanId: String(sub.plan_id ?? ''),
        status: String(sub.status ?? 'created'),
        shortUrl: typeof sub.short_url === 'string' ? sub.short_url : null,
        currentStart: typeof sub.current_start === 'number' ? sub.current_start : null,
        currentEnd: typeof sub.current_end === 'number' ? sub.current_end : null,
        chargeAt: typeof sub.charge_at === 'number' ? sub.charge_at : null,
      };
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError('Unable to fetch Razorpay subscription status.', 502);
    }
  }

  async cancelSubscription(
    providerSubscriptionId: string,
    cancelAtCycleEnd = true
  ): Promise<CreateBillingSubscriptionResult> {
    const creds = await this.resolveCredentials();
    const client = this.getClient(creds);
    try {
      const sub: any = await client.subscriptions.cancel(
        providerSubscriptionId,
        Boolean(cancelAtCycleEnd)
      );
      return {
        providerSubscriptionId: String(sub.id ?? providerSubscriptionId),
        providerPlanId: String(sub.plan_id ?? ''),
        status: String(sub.status ?? 'cancelled'),
        shortUrl: typeof sub.short_url === 'string' ? sub.short_url : null,
        currentStart: typeof sub.current_start === 'number' ? sub.current_start : null,
        currentEnd: typeof sub.current_end === 'number' ? sub.current_end : null,
        chargeAt: typeof sub.charge_at === 'number' ? sub.charge_at : null,
      };
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError('Unable to cancel Razorpay subscription on gateway.', 502);
    }
  }

  async verifySubscriptionSignature(
    input: VerifyBillingSubscriptionSignatureInput
  ): Promise<boolean> {
    const creds = await this.resolveCredentials();
    if (!creds.configured || !creds.keySecret) {
      return false;
    }
    const payload = `${input.providerPaymentId}|${input.providerSubscriptionId}`;
    const expected = crypto
      .createHmac('sha256', creds.keySecret)
      .update(payload)
      .digest('hex');
    return timingSafeHexCompare(expected, input.signature.trim().toLowerCase());
  }

  async verifyWebhookSignature(rawBody: Buffer, signatureHeader: string): Promise<boolean> {
    const creds = await this.resolveCredentials();
    if (!creds.webhookSecret || !signatureHeader || rawBody.length === 0) {
      return false;
    }
    const expected = crypto
      .createHmac('sha256', creds.webhookSecret)
      .update(rawBody)
      .digest('hex');
    return timingSafeHexCompare(expected, signatureHeader.trim().toLowerCase());
  }

  async fetchPaymentMethodDetails(
    providerPaymentId: string
  ): Promise<PaymentMethodSummaryResult | null> {
    try {
      const creds = await this.resolveCredentials();
      if (!creds.configured) return null;
      const client = this.getClient(creds);
      const payment = await client.payments.fetch(providerPaymentId);
      return formatPaymentMethodSummary(payment);
    } catch {
      return null;
    }
  }

  async verifyGatewayCredentials(): Promise<PublicBillingGatewayStatus> {
    const creds = await this.resolveCredentials();
    const client = this.getClient(creds);
    try {
      await client.orders.all({ count: 1 });
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(
        'Razorpay rejected the configured receiver Key ID / Secret. Please verify your API credentials.',
        502
      );
    }

    const now = new Date();
    if (typeof prisma.platformSettings?.upsert === 'function') {
      await prisma.platformSettings.upsert({
        where: { id: 'default' },
        update: { billingRazorpayVerifiedAt: now },
        create: {
          id: 'default',
          defaultCurrencyCode: 'INR',
          defaultCurrencySymbol: '₹',
          defaultTaxRate: 5,
          billingRazorpayVerifiedAt: now,
        },
      });
    }

    return this.getPublicStatus();
  }
}

let activeBillingGatewayAdapter: SubscriptionBillingGatewayAdapter =
  new RazorpayBillingGatewayAdapter();

export function getBillingGatewayAdapter(): SubscriptionBillingGatewayAdapter {
  return activeBillingGatewayAdapter;
}

export function setBillingGatewayAdapter(adapter: SubscriptionBillingGatewayAdapter): void {
  activeBillingGatewayAdapter = adapter;
}
