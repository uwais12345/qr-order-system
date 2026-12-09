import { z } from 'zod';
import {
  planIdentifierSchema,
  restaurantIdentifierSchema,
} from '../super-admin/superAdmin.schema.js';

export { restaurantIdentifierSchema, planIdentifierSchema };

export const invoiceNumberSchema = z
  .string()
  .trim()
  .min(4)
  .max(60)
  .regex(/^[A-Z0-9_-]+$/i, 'Valid invoice number is required');

export const billingOverviewQuerySchema = z.object({
  status: z
    .enum(['ALL', 'SUCCEEDED', 'FAILED', 'PENDING', 'INITIATED', 'REFUNDED'])
    .optional()
    .default('ALL'),
  restaurantId: restaurantIdentifierSchema.optional(),
  month: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}$/, 'Month filter must follow YYYY-MM')
    .optional(),
  limit: z.coerce.number().int().min(1).max(200).optional().default(50),
});

export const updateGatewayConfigSchema = z
  .object({
    billingReceiverName: z.string().trim().min(2).max(120).optional(),
    billingSupportEmail: z.string().trim().email('Valid support email is required').optional(),
    billingGstin: z
      .string()
      .trim()
      .regex(/^[0-9A-Z]{15}$/i, 'GSTIN must be 15 alphanumeric characters')
      .optional()
      .nullable()
      .or(z.literal('')),
    allowRestaurantSelfCancel: z.boolean().optional(),
    allowRestaurantOnlinePay: z.boolean().optional(),
    razorpayKeyId: z
      .string()
      .trim()
      .regex(/^rzp_(live|test)_[A-Za-z0-9]{8,}$/, 'Razorpay Key ID must start with rzp_live_ or rzp_test_')
      .optional(),
    razorpayKeySecret: z.string().trim().min(12, 'Razorpay Key Secret must be at least 12 characters').optional(),
    razorpayWebhookSecret: z
      .string()
      .trim()
      .min(8, 'Webhook secret must be at least 8 characters')
      .optional(),
    clearCustomCredentials: z.boolean().optional(),
  })
  .refine(
    (data) => !(data.razorpayKeyId && !data.razorpayKeySecret) && !(data.razorpayKeySecret && !data.razorpayKeyId),
    {
      message: 'Both Razorpay Key ID and Key Secret are required together when updating credentials.',
      path: ['razorpayKeySecret'],
    }
  );

export const recordManualPaymentSchema = z.object({
  restaurantId: restaurantIdentifierSchema,
  planCode: z.string().trim().min(1),
  billingCycle: z.enum(['MONTHLY', 'ANNUAL']).default('MONTHLY'),
  amount: z.number().nonnegative('Amount cannot be negative').optional(),
  status: z.enum(['SUCCEEDED', 'PENDING', 'FAILED']).default('SUCCEEDED'),
  paymentMethod: z.string().trim().max(60).optional().default('MANUAL_SUPER_ADMIN'),
  providerReference: z.string().trim().max(160).optional(),
  failureReason: z.string().trim().max(240).optional(),
});

export const suspendReactivateSubscriptionSchema = z.object({
  action: z.enum(['SUSPEND', 'REACTIVATE']),
  reason: z.string().trim().max(240).optional(),
});

export const createSubscriptionCheckoutSchema = z.object({
  billingCycle: z.enum(['MONTHLY', 'ANNUAL']).optional(),
  planCode: z.string().trim().min(1).max(40).optional(),
  idempotencyKey: z.string().trim().min(8).max(120).optional(),
});

export const verifySubscriptionCheckoutSchema = z.object({
  razorpayOrderId: z.string().trim().min(6).max(120),
  razorpayPaymentId: z.string().trim().min(6).max(120),
  razorpaySignature: z.string().trim().min(10).max(256),
});

export const verifySubscriptionMandateSchema = z.object({
  razorpaySubscriptionId: z.string().trim().min(6).max(120),
  razorpayPaymentId: z.string().trim().min(6).max(120),
  razorpaySignature: z.string().trim().min(10).max(256),
});

export const subscriptionIdentifierParamsSchema = z.object({
  restaurantId: z.string().min(1),
  subscriptionId: z.string().trim().min(4).max(120),
});

export const recordSubscriptionFailureSchema = z.object({
  razorpayOrderId: z.string().trim().min(6).max(120).optional(),
  razorpaySubscriptionId: z.string().trim().min(6).max(120).optional(),
  failureCode: z.string().trim().max(80).optional(),
  failureReason: z.string().trim().max(300).optional(),
});

export const cancelRestaurantSubscriptionSchema = z.object({
  action: z.enum(['CANCEL_AT_PERIOD_END', 'RESUME']).default('CANCEL_AT_PERIOD_END'),
  reason: z.string().trim().max(240).optional(),
});

export type BillingOverviewQuery = z.infer<typeof billingOverviewQuerySchema>;
export type UpdateGatewayConfigInput = z.infer<typeof updateGatewayConfigSchema>;
export type RecordManualPaymentInput = z.infer<typeof recordManualPaymentSchema>;
export type SuspendReactivateSubscriptionInput = z.infer<typeof suspendReactivateSubscriptionSchema>;
export type CreateSubscriptionCheckoutInput = z.infer<typeof createSubscriptionCheckoutSchema>;
export type VerifySubscriptionCheckoutInput = z.infer<typeof verifySubscriptionCheckoutSchema>;
export type VerifySubscriptionMandateInput = z.infer<typeof verifySubscriptionMandateSchema>;
export type RecordSubscriptionFailureInput = z.infer<typeof recordSubscriptionFailureSchema>;
export type CancelRestaurantSubscriptionInput = z.infer<typeof cancelRestaurantSubscriptionSchema>;
