import { z } from 'zod';
import { PaymentMethod } from '@prisma/client';
import { isValidIndianMobile } from '../../utils/phone.js';

export const createGuestSessionSchema = z.object({
  token: z.string().min(1, 'QR token is required'),
  restaurantSlug: z.string().min(1).optional(),
  tableCode: z.string().min(1).optional(),
});

export const addCartItemSchema = z.object({
  menuItemId: z.string().uuid('Valid menuItemId is required'),
  quantity: z.coerce.number().int().min(1, 'Quantity must be at least 1').max(50).default(1),
  modifierOptionIds: z.array(z.string().uuid()).optional().default([]),
  notes: z.string().max(300).optional().default(''),
});

export const updateCartItemSchema = z.object({
  quantity: z.coerce.number().int().min(0).max(50).optional(),
  notes: z.string().max(300).optional(),
});

export const checkoutItemSchema = z.object({
  menuItemId: z.string().min(1),
  quantity: z.number().int().min(1).max(50),
  modifierOptionIds: z.array(z.string().min(1)).max(20).optional().default([]),
  notes: z.string().max(250).optional(),
});

export const placeOrderSchema = z.object({
  customerName: z.string().trim().min(2, 'Customer name must be at least 2 characters').max(100),
  customerPhone: z
    .string()
    .trim()
    .refine((val) => isValidIndianMobile(val), 'Please enter a valid 10-digit Indian mobile number'),
  paymentMethod: z.nativeEnum(PaymentMethod).default(PaymentMethod.PAY_AT_RESTAURANT),
  notes: z.string().max(400).optional(),
  idempotencyKey: z.string().min(8).max(120).optional(),
  acceptPriceChanges: z.boolean().optional().default(false),
  quotedGrandTotal: z.string().regex(/^\d+(\.\d{1,2})?$/).optional(),
  quoteFingerprint: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  items: z.array(checkoutItemSchema).min(1).max(100).optional(),
});

export const sendGuestOtpSchema = z.object({
  phone: z
    .string()
    .trim()
    .refine((val) => isValidIndianMobile(val), 'Please enter a valid 10-digit Indian mobile number'),
});

export const verifyGuestOtpSchema = z.object({
  phone: z
    .string()
    .trim()
    .refine((val) => isValidIndianMobile(val), 'Please enter a valid 10-digit Indian mobile number'),
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Verification OTP must be a 6-digit numeric code'),
});

export type CreateGuestSessionInput = z.infer<typeof createGuestSessionSchema>;
export type AddCartItemInput = z.infer<typeof addCartItemSchema>;
export type UpdateCartItemInput = z.infer<typeof updateCartItemSchema>;
export type PlaceOrderInput = z.infer<typeof placeOrderSchema>;
export type SendGuestOtpInput = z.infer<typeof sendGuestOtpSchema>;
export type VerifyGuestOtpInput = z.infer<typeof verifyGuestOtpSchema>;
