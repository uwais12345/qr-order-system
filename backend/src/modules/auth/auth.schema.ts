import { z } from 'zod';

export const loginSchema = z.object({
  email: z.string().email('Invalid email address'),
  password: z.string().min(1, 'Password is required'),
});

export const refreshSchema = z.object({
  refreshToken: z.string().min(1, 'Refresh token is required'),
});

export const logoutSchema = z
  .object({
    refreshToken: z
      .string({ invalid_type_error: 'Refresh token must be a string' })
      .trim()
      .min(1, 'Refresh token cannot be empty')
      .optional(),
  })
  .optional()
  .default({});

export const requestPasswordResetSchema = z.object({
  email: z.string().email('Valid email address is required'),
});

export const confirmPasswordResetSchema = z.object({
  email: z.string().email('Valid email address is required'),
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Verification OTP must be a 6-digit numeric code'),
  newPassword: z
    .string()
    .min(8, 'New password must be at least 8 characters')
    .max(128, 'New password exceeds maximum length'),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: z
    .string()
    .min(8, 'New password must be at least 8 characters')
    .max(128, 'New password exceeds maximum length'),
});

export const inviteParamsSchema = z.object({
  inviteToken: z.string().trim().min(4, 'Invite token is required').max(80),
});

export const acceptInviteSchema = z.object({
  inviteToken: z.string().trim().min(4, 'Invite token is required').max(80),
  newPassword: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password exceeds maximum length'),
});

export type LoginInput = z.infer<typeof loginSchema>;
export type RefreshInput = z.infer<typeof refreshSchema>;
export type RequestPasswordResetInput = z.infer<typeof requestPasswordResetSchema>;
export type ConfirmPasswordResetInput = z.infer<typeof confirmPasswordResetSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
export type AcceptInviteInput = z.infer<typeof acceptInviteSchema>;
