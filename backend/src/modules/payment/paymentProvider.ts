import crypto from 'crypto';
import Razorpay from 'razorpay';
import { containsPlaceholderMarker, env } from '../../config/env.js';
import { AppError } from '../../utils/errors.js';

export interface RouteTransferInstruction {
  account: string;
  amountPaise: number;
  currency: string;
  onHold?: boolean;
  onHoldUntil?: number;
  notes?: Record<string, string>;
}

export interface CreateGatewayOrderInput {
  amountPaise: number;
  currency: string;
  receipt: string;
  notes?: Record<string, string>;
  transfers?: RouteTransferInstruction[];
}

export interface CreateGatewayOrderResult {
  providerOrderId: string;
  amountPaise: number;
  currency: string;
}

export interface VerifyCheckoutSignatureInput {
  providerOrderId: string;
  providerPaymentId: string;
  signature: string;
}

export interface CreateLinkedAccountInput {
  email: string;
  phone: string;
  referenceId: string;
  legalBusinessName: string;
  customerFacingBusinessName?: string;
  businessType: string;
  contactName: string;
  pan: string;
  gstin?: string;
  category?: string;
  subcategory?: string;
  address: {
    street1: string;
    street2?: string;
    city: string;
    state: string;
    postalCode: string;
    country?: string;
  };
}

export interface CreateStakeholderInput {
  name: string;
  email: string;
  phone: string;
  pan: string;
  executive?: boolean;
  director?: boolean;
}

export interface ConfigureRouteSettlementInput {
  beneficiaryName: string;
  accountNumber: string;
  ifsc: string;
  tncAccepted: boolean;
  ip?: string;
}

export interface LinkedAccountProviderResult {
  linkedAccountId: string;
  accountStatus?: string;
  requirements?: unknown[];
}

export interface RouteProductStatusResult {
  productConfigId: string;
  activationStatus: string;
  requirements?: unknown[];
}

export interface PaymentGatewayAdapter {
  readonly providerName: string;
  isGatewayConfigured(): boolean;
  createOrder(input: CreateGatewayOrderInput): Promise<CreateGatewayOrderResult>;
  verifyCheckoutSignature(input: VerifyCheckoutSignatureInput): boolean;
  verifyWebhookSignature(rawBody: Buffer, signatureHeader: string): boolean;
  createLinkedAccount(input: CreateLinkedAccountInput): Promise<LinkedAccountProviderResult>;
  fetchLinkedAccount(accountId: string): Promise<LinkedAccountProviderResult>;
  createStakeholder(accountId: string, input: CreateStakeholderInput): Promise<{ stakeholderId: string }>;
  requestRouteProduct(
    accountId: string,
    tncAccepted: boolean,
    ip?: string
  ): Promise<RouteProductStatusResult>;
  configureRouteSettlement(
    accountId: string,
    productId: string,
    input: ConfigureRouteSettlementInput
  ): Promise<RouteProductStatusResult>;
  fetchRouteProduct(accountId: string, productId: string): Promise<RouteProductStatusResult>;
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

export class RazorpayGatewayAdapter implements PaymentGatewayAdapter {
  readonly providerName = 'RAZORPAY';
  private client: Razorpay | null = null;

  isGatewayConfigured(): boolean {
    return (
      Boolean(env.RAZORPAY_KEY_ID) &&
      Boolean(env.RAZORPAY_KEY_SECRET) &&
      !containsPlaceholderMarker(env.RAZORPAY_KEY_ID) &&
      !containsPlaceholderMarker(env.RAZORPAY_KEY_SECRET)
    );
  }

  private getClient(): Razorpay {
    if (!this.isGatewayConfigured()) {
      throw new AppError(
        'Razorpay Route credentials are not configured or approved on this server.',
        503,
        { code: 'RAZORPAY_CREDENTIALS_UNCONFIGURED' }
      );
    }
    if (!this.client) {
      this.client = new Razorpay({
        key_id: env.RAZORPAY_KEY_ID,
        key_secret: env.RAZORPAY_KEY_SECRET,
      });
    }
    return this.client;
  }

  async createOrder(input: CreateGatewayOrderInput): Promise<CreateGatewayOrderResult> {
    if (input.transfers && input.transfers.length > 0 && input.currency !== 'INR') {
      throw new AppError('Razorpay Route transfers require INR currency.', 400);
    }

    try {
      const payload: Record<string, unknown> = {
        amount: input.amountPaise,
        currency: input.currency,
        receipt: input.receipt,
        notes: input.notes,
        partial_payment: false,
      };

      if (input.transfers && input.transfers.length > 0) {
        payload.transfers = input.transfers.map((tr) => ({
          account: tr.account,
          amount: tr.amountPaise,
          currency: tr.currency,
          on_hold: tr.onHold ? 1 : 0,
          ...(tr.onHoldUntil ? { on_hold_until: tr.onHoldUntil } : {}),
          ...(tr.notes ? { notes: tr.notes } : {}),
        }));
      }

      const order = await this.getClient().orders.create(payload as any);

      return {
        providerOrderId: order.id,
        amountPaise: Number(order.amount),
        currency: order.currency,
      };
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(
        'Payment gateway rejected or failed to initialize checkout order',
        502,
        error instanceof Error ? error.message : 'Gateway error'
      );
    }
  }

  verifyCheckoutSignature(input: VerifyCheckoutSignatureInput): boolean {
    const payload = `${input.providerOrderId}|${input.providerPaymentId}`;
    const expected = crypto
      .createHmac('sha256', env.RAZORPAY_KEY_SECRET)
      .update(payload)
      .digest('hex');

    return timingSafeHexCompare(expected, input.signature.trim().toLowerCase());
  }

  verifyWebhookSignature(rawBody: Buffer, signatureHeader: string): boolean {
    if (!signatureHeader || rawBody.length === 0) {
      return false;
    }

    const expected = crypto
      .createHmac('sha256', env.RAZORPAY_WEBHOOK_SECRET)
      .update(rawBody)
      .digest('hex');

    return timingSafeHexCompare(expected, signatureHeader.trim().toLowerCase());
  }

  async createLinkedAccount(input: CreateLinkedAccountInput): Promise<LinkedAccountProviderResult> {
    try {
      const created: any = await this.getClient().accounts.create({
        email: input.email,
        phone: input.phone,
        type: 'route',
        reference_id: input.referenceId,
        legal_business_name: input.legalBusinessName,
        customer_facing_business_name: input.customerFacingBusinessName || input.legalBusinessName,
        business_type: input.businessType,
        contact_name: input.contactName,
        profile: {
          category: input.category || 'food_and_beverages',
          subcategory: input.subcategory || 'restaurants',
          addresses: {
            registered: {
              street1: input.address.street1,
              ...(input.address.street2 ? { street2: input.address.street2 } : {}),
              city: input.address.city,
              state: input.address.state,
              postal_code: input.address.postalCode,
              country: input.address.country || 'IN',
            },
          },
        },
        legal_info: {
          pan: input.pan.trim().toUpperCase(),
          ...(input.gstin ? { gst: input.gstin.trim().toUpperCase() } : {}),
        },
      } as any);

      return {
        linkedAccountId: created.id,
        accountStatus: created.status,
        requirements: Array.isArray(created.requirements) ? created.requirements : [],
      };
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(
        'Razorpay Route Linked Account creation failed. Ensure Razorpay Route v2 APIs are enabled for this platform.',
        502,
        error instanceof Error ? error.message : 'Razorpay account error'
      );
    }
  }

  async fetchLinkedAccount(accountId: string): Promise<LinkedAccountProviderResult> {
    try {
      const account: any = await this.getClient().accounts.fetch(accountId);
      return {
        linkedAccountId: account.id,
        accountStatus: account.status,
        requirements: Array.isArray(account.requirements) ? account.requirements : [],
      };
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(
        'Unable to verify linked account status with Razorpay',
        502,
        error instanceof Error ? error.message : 'Razorpay account fetch error'
      );
    }
  }

  async createStakeholder(
    accountId: string,
    input: CreateStakeholderInput
  ): Promise<{ stakeholderId: string }> {
    try {
      const stakeholder: any = await this.getClient().stakeholders.create(accountId, {
        name: input.name,
        email: input.email,
        phone: { primary: input.phone },
        relationship: {
          executive: input.executive ?? true,
          director: input.director ?? false,
        },
        kyc: { pan: input.pan.trim().toUpperCase() },
      } as any);
      return { stakeholderId: stakeholder.id };
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(
        'Failed to register stakeholder KYC with Razorpay Route',
        502,
        error instanceof Error ? error.message : 'Razorpay stakeholder error'
      );
    }
  }

  async requestRouteProduct(
    accountId: string,
    tncAccepted: boolean,
    ip?: string
  ): Promise<RouteProductStatusResult> {
    try {
      const product: any = await this.getClient().products.requestProductConfiguration(accountId, {
        product_name: 'route',
        tnc_accepted: tncAccepted,
        ...(ip ? { ip } : {}),
      });
      return {
        productConfigId: product.id,
        activationStatus: product.activation_status || 'requested',
        requirements: Array.isArray(product.requirements) ? product.requirements : [],
      };
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(
        'Failed to request Razorpay Route product configuration',
        502,
        error instanceof Error ? error.message : 'Razorpay product error'
      );
    }
  }

  async configureRouteSettlement(
    accountId: string,
    productId: string,
    input: ConfigureRouteSettlementInput
  ): Promise<RouteProductStatusResult> {
    try {
      const updated: any = await this.getClient().products.edit(accountId, productId, {
        settlements: {
          account_number: input.accountNumber.trim(),
          ifsc_code: input.ifsc.trim().toUpperCase(),
          beneficiary_name: input.beneficiaryName.trim(),
        } as any,
        tnc_accepted: input.tncAccepted,
        ...(input.ip ? { ip: input.ip } : {}),
      });
      return {
        productConfigId: updated.id || productId,
        activationStatus: updated.activation_status || 'under_review',
        requirements: Array.isArray(updated.requirements) ? updated.requirements : [],
      };
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(
        'Failed to save bank settlement details with Razorpay Route',
        502,
        error instanceof Error ? error.message : 'Razorpay product update error'
      );
    }
  }

  async fetchRouteProduct(accountId: string, productId: string): Promise<RouteProductStatusResult> {
    try {
      const product: any = await this.getClient().products.fetch(accountId, productId);
      return {
        productConfigId: product.id || productId,
        activationStatus: product.activation_status || 'requested',
        requirements: Array.isArray(product.requirements) ? product.requirements : [],
      };
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(
        'Unable to fetch Route product activation status from Razorpay',
        502,
        error instanceof Error ? error.message : 'Razorpay product fetch error'
      );
    }
  }
}

export const paymentGatewayAdapter: PaymentGatewayAdapter = new RazorpayGatewayAdapter();
