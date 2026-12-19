import { MerchantOnboardingStatus, PaymentMethod } from '@prisma/client';
import { Decimal } from 'decimal.js';
import { env } from '../../config/env.js';

export interface RestaurantPaymentConfigSnapshot {
  onboardingStatus: MerchantOnboardingStatus;
  linkedAccountId: string | null;
  onlinePaymentEnabled: boolean;
  platformSuspended: boolean;
  suspensionReason?: string | null;
}

export interface GuestPaymentAvailabilityResult {
  onlinePaymentAvailable: boolean;
  payAtRestaurantAvailable: boolean;
  availablePaymentMethods: PaymentMethod[];
  unavailableReason: string | null;
}

export interface RouteSplitCalculation {
  grossAmountDecimal: string;
  platformFeeDecimal: string;
  transferAmountDecimal: string;
  grossPaise: number;
  platformFeePaise: number;
  transferAmountPaise: number;
}

/**
 * Evaluates valid customer checkout payment options for a restaurant without
 * falling back to global platform credentials when a restaurant's Route account
 * is missing, unapproved, disabled, or platform-suspended.
 */
export function evaluateGuestPaymentMethods(params: {
  payAtRestaurantEnabled: boolean;
  paymentConfig?: RestaurantPaymentConfigSnapshot | null;
  currencyCode?: string;
  customerOnlinePaymentsEnabled?: boolean;
}): GuestPaymentAvailabilityResult {
  const onlineFeatureEnabled =
    params.customerOnlinePaymentsEnabled ?? env.IS_CUSTOMER_ONLINE_PAYMENTS_ENABLED;

  if (!onlineFeatureEnabled) {
    return {
      onlinePaymentAvailable: false,
      payAtRestaurantAvailable: true,
      availablePaymentMethods: [PaymentMethod.PAY_AT_RESTAURANT],
      unavailableReason: null,
    };
  }

  const cfg = params.paymentConfig ?? null;
  const currency = (params.currencyCode ?? 'INR').toUpperCase();

  let unavailableReason: string | null = null;
  let onlinePaymentAvailable = false;

  if (!cfg || cfg.onboardingStatus === MerchantOnboardingStatus.NOT_CONFIGURED) {
    unavailableReason = 'Online payment gateway is not configured for this restaurant.';
  } else if (cfg.platformSuspended) {
    unavailableReason =
      cfg.suspensionReason?.trim() || 'Online payments are temporarily suspended by platform administration.';
  } else if (cfg.onboardingStatus === MerchantOnboardingStatus.DISCONNECTED) {
    unavailableReason = 'Online payment gateway is disconnected for this restaurant.';
  } else if (
    cfg.onboardingStatus === MerchantOnboardingStatus.RESTRICTED ||
    cfg.onboardingStatus === MerchantOnboardingStatus.SUSPENDED
  ) {
    unavailableReason = 'Online payment account requires merchant verification before accepting payments.';
  } else if (cfg.onboardingStatus !== MerchantOnboardingStatus.ACTIVE || !cfg.linkedAccountId) {
    unavailableReason = 'Merchant payment onboarding is pending approval.';
  } else if (!cfg.onlinePaymentEnabled) {
    unavailableReason = 'Online payment is currently disabled by the restaurant.';
  } else if (currency !== 'INR') {
    unavailableReason = 'Online Route payments currently support INR currency only.';
  } else {
    onlinePaymentAvailable = true;
  }

  const availablePaymentMethods: PaymentMethod[] = [];
  if (onlinePaymentAvailable) {
    availablePaymentMethods.push(PaymentMethod.ONLINE);
  }
  if (params.payAtRestaurantEnabled) {
    availablePaymentMethods.push(PaymentMethod.PAY_AT_RESTAURANT);
  }

  return {
    onlinePaymentAvailable,
    payAtRestaurantAvailable: Boolean(params.payAtRestaurantEnabled),
    availablePaymentMethods,
    unavailableReason: availablePaymentMethods.length === 0 ? unavailableReason : null,
  };
}

/**
 * Computes deterministic integer-paise Route split amounts using arbitrary-precision Decimal math.
 */
export function calculateRouteTransferSplit(
  grandTotal: string | number | Decimal,
  platformFeeBps = 0
): RouteSplitCalculation {
  const totalDec = new Decimal(grandTotal);
  const grossPaise = totalDec.times(100).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
  const safeBps = Math.min(10_000, Math.max(0, Math.floor(platformFeeBps || 0)));
  const platformFeePaise = Math.floor((grossPaise * safeBps) / 10_000);
  const transferAmountPaise = Math.max(0, grossPaise - platformFeePaise);

  return {
    grossAmountDecimal: new Decimal(grossPaise).div(100).toFixed(2),
    platformFeeDecimal: new Decimal(platformFeePaise).div(100).toFixed(2),
    transferAmountDecimal: new Decimal(transferAmountPaise).div(100).toFixed(2),
    grossPaise,
    platformFeePaise,
    transferAmountPaise,
  };
}

export function maskLast4(value?: string | null): string | null {
  if (!value) return null;
  const cleaned = value.trim().toUpperCase();
  if (cleaned.length <= 4) return cleaned;
  return cleaned.slice(-4);
}

/**
 * Maps Razorpay Route product/account status values cleanly to ServeQR MerchantOnboardingStatus.
 */
export function mapRazorpayActivationStatus(
  productStatus?: string | null,
  accountStatus?: string | null
): MerchantOnboardingStatus {
  const acct = (accountStatus ?? '').toLowerCase();
  if (acct === 'suspended') {
    return MerchantOnboardingStatus.SUSPENDED;
  }

  switch ((productStatus ?? '').toLowerCase()) {
    case 'activated':
      return MerchantOnboardingStatus.ACTIVE;
    case 'under_review':
      return MerchantOnboardingStatus.UNDER_REVIEW;
    case 'needs_clarification':
      return MerchantOnboardingStatus.RESTRICTED;
    case 'suspended':
      return MerchantOnboardingStatus.SUSPENDED;
    case 'requested':
    default:
      return MerchantOnboardingStatus.ONBOARDING_PENDING;
  }
}
