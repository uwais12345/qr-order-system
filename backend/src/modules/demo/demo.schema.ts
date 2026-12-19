import { z } from 'zod';
import { DemoRequestStatus } from '@prisma/client';
import { isValidIndianMobile, normalizeIndianMobile } from '../../utils/phone.js';

export const RESTAURANT_TYPES = [
  'Buffet Restaurant',
  'Fine Dining',
  'Casual Dining',
  'Quick Service / Fast Food',
  'Cafe / Bakery',
  'Cloud Kitchen',
  'Food Court',
  'Bar / Pub / Lounge',
  'Hotel Restaurant',
  'Other',
] as const;

const PERSON_NAME_REGEX = /^[\p{L}][\p{L}\p{M} .'-]*$/u;

/** Indian 10-digit mobile (normalized) or an international E.164 number. */
export const demoPhoneSchema = z
  .string()
  .trim()
  .min(8, 'Phone number is required')
  .max(20, 'Phone number is too long')
  .transform((raw, ctx) => {
    if (isValidIndianMobile(raw)) return normalizeIndianMobile(raw);
    const compact = raw.replace(/[\s()-]/g, '');
    if (/^\+[1-9]\d{7,14}$/.test(compact)) return compact;
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Enter a valid 10-digit mobile number or an international number starting with +',
    });
    return z.NEVER;
  });

export const createDemoRequestSchema = z.object({
  businessName: z
    .string()
    .trim()
    .min(2, 'Restaurant / business name must be at least 2 characters')
    .max(120, 'Restaurant / business name is too long'),
  ownerName: z
    .string()
    .trim()
    .min(2, 'Owner name must be at least 2 characters')
    .max(80, 'Owner name is too long')
    .regex(PERSON_NAME_REGEX, 'Owner name contains invalid characters'),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(160, 'Email address is too long')
    .email('Enter a valid email address'),
  phone: demoPhoneSchema,
  branchCount: z.coerce
    .number({ invalid_type_error: 'Number of branches must be a number' })
    .int('Number of branches must be a whole number')
    .min(1, 'At least 1 branch is required')
    .max(500, 'For more than 500 branches please contact sales directly'),
  restaurantType: z.enum(RESTAURANT_TYPES, {
    errorMap: () => ({ message: 'Select a valid restaurant type' }),
  }),
  requirements: z
    .string()
    .trim()
    .max(2000, 'Additional requirements must be 2000 characters or fewer')
    .optional()
    .transform((v) => (v ? v : undefined)),
  /** Honeypot: hidden from humans. Bots that fill it are silently accepted but not stored. */
  website: z.string().max(200).optional(),
});

export const demoRequestIdParamsSchema = z.object({
  demoRequestId: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[A-Za-z0-9-]+$/, 'Invalid demo request identifier'),
});

export const listDemoRequestsQuerySchema = z.object({
  status: z.nativeEnum(DemoRequestStatus).optional(),
  search: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const updateDemoRequestNotesSchema = z.object({
  internalNotes: z.string().trim().max(4000, 'Notes must be 4000 characters or fewer'),
});

export const approveDemoRequestSchema = z
  .object({
    restaurantName: z.string().trim().min(2).max(120).optional(),
    slug: z
      .string()
      .trim()
      .toLowerCase()
      .min(3)
      .max(60)
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug may contain lowercase letters, numbers and hyphens')
      .optional(),
    internalNotes: z.string().trim().max(4000).optional(),
  })
  .default({});

export const rejectDemoRequestSchema = z
  .object({
    reason: z.string().trim().max(1000).optional(),
    notifyCustomer: z.boolean().default(true),
    internalNotes: z.string().trim().max(4000).optional(),
  })
  .default({});

export type CreateDemoRequestInput = z.infer<typeof createDemoRequestSchema>;
export type ListDemoRequestsQuery = z.infer<typeof listDemoRequestsQuerySchema>;
export type ApproveDemoRequestInput = z.infer<typeof approveDemoRequestSchema>;
export type RejectDemoRequestInput = z.infer<typeof rejectDemoRequestSchema>;
