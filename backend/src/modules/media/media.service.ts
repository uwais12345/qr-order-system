import crypto from 'crypto';
import { env } from '../../config/env.js';
import { SignMediaUploadInput } from './media.schema.js';

/**
 * Computes Cloudinary's SHA-1 upload signature over alphabetically sorted params
 * followed directly by the API secret (excluding file, cloud_name, resource_type, and api_key).
 */
export function buildCloudinarySignature(
  params: Record<string, string | number>,
  apiSecret: string
): string {
  const serialized = Object.keys(params)
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join('&');

  return crypto.createHash('sha1').update(`${serialized}${apiSecret}`).digest('hex');
}

export class MediaService {
  createSignedUploadParams(restaurantId: string, input: SignMediaUploadInput) {
    if (
      !env.IS_CLOUDINARY_CONFIGURED ||
      !env.CLOUDINARY_CLOUD_NAME ||
      !env.CLOUDINARY_API_KEY ||
      !env.CLOUDINARY_API_SECRET
    ) {
      return {
        configured: false as const,
        provider: 'cloudinary' as const,
      };
    }

    const folderSegment = input.purpose === 'restaurant-logo' ? 'branding' : 'menu';
    const folder = `serveqr/restaurants/${restaurantId}/${folderSegment}`;
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = buildCloudinarySignature({ folder, timestamp }, env.CLOUDINARY_API_SECRET);

    return {
      configured: true as const,
      provider: 'cloudinary' as const,
      uploadUrl: `https://api.cloudinary.com/v1_1/${env.CLOUDINARY_CLOUD_NAME}/image/upload`,
      cloudName: env.CLOUDINARY_CLOUD_NAME,
      apiKey: env.CLOUDINARY_API_KEY,
      timestamp,
      folder,
      signature,
    };
  }
}

export const mediaService = new MediaService();
