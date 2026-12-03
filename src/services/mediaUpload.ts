import { ApiError, isBackendApiEnabled, serveqrApi } from './apiClient';

export type MediaUploadPurpose = 'menu-item' | 'restaurant-logo';
export type MediaImagePreset = 'avatar' | 'card' | 'sheet';

export const MAX_INLINE_DATA_URI_LENGTH = 180_000;
const SAFE_DATA_IMAGE_REGEX = /^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/;
const IMAGE_EXTENSION_REGEX = /\.(png|jpe?g|webp|gif|svg|avif|bmp)$/i;

const PRESET_TRANSFORMS: Record<MediaImagePreset, string> = {
  avatar: 'f_auto,q_auto,w_256,h_256,c_fill',
  card: 'f_auto,q_auto,w_480,h_360,c_fill',
  sheet: 'f_auto,q_auto,w_900,c_limit',
};

/**
 * Validates that a user-selected File is an image within the allowed size limit.
 */
export function validateImageFile(file: File, maxSizeMb = 5): string | null {
  const hasImageMime = Boolean(file.type && file.type.startsWith('image/'));
  const hasImageExt = Boolean(file.name && IMAGE_EXTENSION_REGEX.test(file.name));
  if (!hasImageMime && !hasImageExt) {
    return 'Please upload a PNG, JPG, SVG, or WebP image file.';
  }
  if (file.size > maxSizeMb * 1024 * 1024) {
    return `Image file must be smaller than ${maxSizeMb} MB.`;
  }
  return null;
}

export function isValidInlineImageUri(dataUri: string, maxLength = MAX_INLINE_DATA_URI_LENGTH): boolean {
  return dataUri.length <= maxLength && SAFE_DATA_IMAGE_REGEX.test(dataUri);
}

/**
 * Injects Cloudinary automatic format/quality and responsive sizing transformations
 * into res.cloudinary.com URLs while returning local/non-Cloudinary sources unchanged.
 */
export function getOptimizedMediaUrl(
  src?: string,
  preset: MediaImagePreset = 'card'
): string | undefined {
  if (!src) return src;
  if (!src.startsWith('https://res.cloudinary.com/') && !src.startsWith('http://res.cloudinary.com/')) {
    return src;
  }

  const marker = '/image/upload/';
  const idx = src.indexOf(marker);
  if (idx === -1) return src;

  const afterMarker = src.slice(idx + marker.length);
  if (afterMarker.startsWith('f_auto,')) {
    return src;
  }

  const transform = PRESET_TRANSFORMS[preset];
  return `${src.slice(0, idx + marker.length)}${transform}/${afterMarker}`;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Unable to read image file.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
}

/**
 * Compresses raster images on an offscreen canvas so inline fallback URIs stay lightweight
 * for localStorage demo mode and backend schema validation limits (<= 180 KB).
 */
export async function compressImageToDataUrl(
  file: File,
  opts: { maxDim?: number; quality?: number; maxLength?: number } = {}
): Promise<string> {
  const initialMaxDim = opts.maxDim ?? 720;
  const initialQuality = opts.quality ?? 0.82;
  const maxLength = opts.maxLength ?? MAX_INLINE_DATA_URI_LENGTH;
  const rawDataUrl = await readFileAsDataUrl(file);

  if (file.type === 'image/svg+xml' || typeof document === 'undefined') {
    if (!isValidInlineImageUri(rawDataUrl, maxLength)) {
      throw new Error('Image exceeds maximum inline size limit. Please choose a smaller image.');
    }
    return rawDataUrl;
  }

  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const dimSteps = [initialMaxDim, Math.min(initialMaxDim, 540), Math.min(initialMaxDim, 380)];
      const qualitySteps = [initialQuality, 0.68, 0.54, 0.4];

      for (const maxDim of dimSteps) {
        let width = img.width || maxDim;
        let height = img.height || maxDim;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.max(1, Math.round((height * maxDim) / width));
            width = maxDim;
          } else {
            width = Math.max(1, Math.round((width * maxDim) / height));
            height = maxDim;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          if (isValidInlineImageUri(rawDataUrl, maxLength)) {
            resolve(rawDataUrl);
            return;
          }
          reject(new Error('Unable to compress this image in the browser.'));
          return;
        }

        // Fill white background before JPEG encoding so transparent PNGs do not turn black
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);

        for (const quality of qualitySteps) {
          const encoded = canvas.toDataURL('image/jpeg', quality);
          if (isValidInlineImageUri(encoded, maxLength)) {
            resolve(encoded);
            return;
          }
        }
      }

      reject(new Error('Compressed image still exceeds maximum allowed size. Please pick a smaller photo.'));
    };
    img.onerror = () => {
      if (isValidInlineImageUri(rawDataUrl, maxLength)) {
        resolve(rawDataUrl);
      } else {
        reject(new Error('Unable to process this image. Please upload a PNG, JPG, or WebP file.'));
      }
    };
    img.src = rawDataUrl;
  });
}

/**
 * Uploads an image directly to Cloudinary using a backend-issued signature when live
 * backend + Cloudinary are enabled; falls back cleanly to compressed inline data URIs.
 */
export async function uploadRestaurantMedia(
  restaurantId: string,
  file: File,
  purpose: MediaUploadPurpose
): Promise<{ url: string; source: 'cloudinary' | 'inline' }> {
  const validationError = validateImageFile(file, 5);
  if (validationError) {
    throw new Error(validationError);
  }

  if (isBackendApiEnabled()) {
    let ticket: Awaited<ReturnType<typeof serveqrApi.restaurant.signMediaUpload>> | null = null;
    try {
      ticket = await serveqrApi.restaurant.signMediaUpload(restaurantId, purpose);
    } catch (err) {
      // If deployed backend does not yet expose /media/sign-upload, fall back to compressed inline upload
      if (!(err instanceof ApiError && err.statusCode === 404)) {
        throw err;
      }
    }
    if (
      ticket &&
      ticket.configured &&
      ticket.uploadUrl &&
      ticket.apiKey &&
      ticket.timestamp !== undefined &&
      ticket.folder &&
      ticket.signature
    ) {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('api_key', ticket.apiKey);
      formData.append('timestamp', String(ticket.timestamp));
      formData.append('folder', ticket.folder);
      formData.append('signature', ticket.signature);

      const uploadRes = await fetch(ticket.uploadUrl, {
        method: 'POST',
        body: formData,
      });

      if (!uploadRes.ok) {
        let detail = `Cloudinary upload failed (${uploadRes.status})`;
        try {
          const errJson = (await uploadRes.json()) as { error?: { message?: string } };
          if (errJson?.error?.message) {
            detail = errJson.error.message;
          }
        } catch {
          // ignore JSON parse failure on upstream error
        }
        throw new Error(detail);
      }

      const uploaded = (await uploadRes.json()) as { secure_url?: string };
      if (!uploaded?.secure_url) {
        throw new Error('Cloudinary upload completed without returning a secure_url.');
      }

      return { url: uploaded.secure_url, source: 'cloudinary' };
    }
  }

  const inlineUrl = await compressImageToDataUrl(file, {
    maxDim: purpose === 'restaurant-logo' ? 256 : 720,
    quality: purpose === 'restaurant-logo' ? 0.85 : 0.82,
  });

  return { url: inlineUrl, source: 'inline' };
}
