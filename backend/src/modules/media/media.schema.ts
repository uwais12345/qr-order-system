import { z } from 'zod';

export const MEDIA_UPLOAD_PURPOSES = ['menu-item', 'restaurant-logo'] as const;

export const signMediaUploadSchema = z.object({
  purpose: z.enum(MEDIA_UPLOAD_PURPOSES).default('menu-item'),
});

export type SignMediaUploadInput = z.infer<typeof signMediaUploadSchema>;
