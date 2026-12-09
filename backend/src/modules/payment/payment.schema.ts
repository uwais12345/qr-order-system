import { z } from 'zod';
import { MerchantOnboardingStatus } from '@prisma/client';

export const createGatewayOrderSchema = z.object({
  orderId: z.string().uuid('Valid orderId is required'),
  amount: z.coerce.number().positive('Payment amount must be positive').finite().optional(),
  idempotencyKey: z.string().min(8).max(120).optional(),
});

export const verifyGatewayPaymentSchema = z.object({
  orderId: z.string().uuid('Valid orderId is required'),
  razorpayOrderId: z.string().min(1, 'razorpayOrderId is required'),
  razorpayPaymentId: z.string().min(1, 'razorpayPaymentId is required'),
  razorpaySignature: z.string().min(1, 'razorpaySignature is required'),
});

export const settleOfflinePaymentSchema = z.object({
  channel: z.enum(['CASH', 'UPI_COUNTER', 'CARD_POS']).default('CASH'),
  amount: z.coerce.number().positive('Settlement amount must be positive').finite().optional(),
  reference: z.string().trim().max(120).optional(),
  idempotencyKey: z.string().trim().min(8).max(120).optional(),
});

export const settleCombinedOfflinePaymentSchema = z.object({
  orderIds: z.array(z.string().uuid('Valid orderId is required')).min(1).max(50),
  channel: z.enum(['CASH', 'UPI_COUNTER', 'CARD_POS']).default('CASH'),
  amount: z.coerce.number().positive('Settlement amount must be positive').finite().optional(),
  discountPercent: z.coerce.number().min(0).max(100).finite().optional().default(0),
  reference: z.string().trim().max(120).optional(),
  idempotencyKey: z.string().trim().min(8).max(120).optional(),
});

export const paymentSummaryQuerySchema = z.object({
  branchId: z.string().uuid().optional(),
});

export const paymentTransactionsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).default(0),
});

export const connectRouteAccountSchema = z.object({
  legalBusinessName: z.string().trim().min(4, 'Legal business name must be at least 4 characters').max(200),
  customerFacingBusinessName: z.string().trim().min(2).max(200).optional(),
  businessType: z.enum([
    'proprietorship',
    'partnership',
    'private_limited',
    'public_limited',
    'llp',
    'trust',
    'society',
    'ngo',
    'individual',
  ]),
  contactName: z.string().trim().min(4, 'Contact name must be at least 4 characters').max(200),
  contactEmail: z.string().trim().email('Valid business contact email is required'),
  contactPhone: z
    .string()
    .trim()
    .regex(/^\+?[0-9]{10,15}$/, 'Enter a valid 10–15 digit phone number'),
  pan: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/, 'Enter a valid 10-character PAN (e.g. ABCDE1234F)'),
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, 'Enter a valid 15-character GSTIN')
    .optional()
    .or(z.literal('')),
  address: z.object({
    street1: z.string().trim().min(4, 'Street address is required').max(200),
    street2: z.string().trim().max(200).optional(),
    city: z.string().trim().min(2, 'City is required').max(100),
    state: z.string().trim().min(2, 'State is required').max(100),
    postalCode: z.string().trim().regex(/^[0-9]{6}$/, 'Enter a valid 6-digit PIN code'),
  }),
  bankAccount: z.object({
    beneficiaryName: z.string().trim().min(2, 'Account holder name is required').max(150),
    accountNumber: z
      .string()
      .trim()
      .regex(/^[0-9]{9,18}$/, 'Bank account number must be 9 to 18 digits'),
    ifsc: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'Enter a valid 11-character IFSC code (e.g. HDFC0001234)'),
  }),
  tncAccepted: z.literal(true, {
    errorMap: () => ({ message: 'You must accept Razorpay Route terms & conditions to proceed' }),
  }),
});

export const updateRestaurantPaymentSettingsSchema = z
  .object({
    onlinePaymentEnabled: z.boolean().optional(),
    payAtRestaurantEnabled: z.boolean().optional(),
  })
  .refine(
    (data) => data.onlinePaymentEnabled !== undefined || data.payAtRestaurantEnabled !== undefined,
    { message: 'At least one payment setting field must be provided' }
  );

export const superAdminPaymentStatusQuerySchema = z.object({
  onboardingStatus: z.nativeEnum(MerchantOnboardingStatus).optional(),
  platformSuspended: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
  search: z.string().trim().max(100).optional(),
});

export const superAdminPaymentAccessSchema = z
  .object({
    platformSuspended: z.boolean().optional(),
    suspensionReason: z.string().trim().max(300).optional(),
    platformFeeBps: z.coerce.number().int().min(0).max(2500).optional(),
    settlementHoldHours: z.coerce.number().int().min(0).max(720).optional(),
  })
  .refine(
    (data) =>
      data.platformSuspended !== undefined ||
      data.platformFeeBps !== undefined ||
      data.settlementHoldHours !== undefined,
    { message: 'Provide platformSuspended, platformFeeBps, or settlementHoldHours' }
  );

export const guestPaymentParamsSchema = z.object({
  paymentId: z.string().trim().min(4).max(120),
});

export const recordGuestPaymentFailureSchema = z.object({
  code: z.string().trim().max(80).optional(),
  reason: z.string().trim().max(300).optional(),
  cancelled: z.boolean().optional(),
});

export type CreateGatewayOrderInput = z.infer<typeof createGatewayOrderSchema>;
export type VerifyGatewayPaymentInput = z.infer<typeof verifyGatewayPaymentSchema>;
export type GuestPaymentParams = z.infer<typeof guestPaymentParamsSchema>;
export type RecordGuestPaymentFailureInput = z.infer<typeof recordGuestPaymentFailureSchema>;
export type SettleOfflinePaymentInput = z.infer<typeof settleOfflinePaymentSchema>;
export type SettleCombinedOfflinePaymentInput = z.infer<
  typeof settleCombinedOfflinePaymentSchema
>;
export type ConnectRouteAccountInput = z.infer<typeof connectRouteAccountSchema>;
export type UpdateRestaurantPaymentSettingsInput = z.infer<
  typeof updateRestaurantPaymentSettingsSchema
>;
export type SuperAdminPaymentAccessInput = z.infer<typeof superAdminPaymentAccessSchema>;
