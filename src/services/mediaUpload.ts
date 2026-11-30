import { isBackendApiEnabled, serveqrApi } from './apiClient';

export type MediaUploadPurpose = 'menu-item' | 'restaurant-logo';
export type MediaImagePreset = 'avatar' | 'card' | 'sheet';

const PRESET_TRANSFORMS: Record<MediaImagePreset, string> = {
  avatar: 'f_auto,q_auto,w_256,h_256,c_fill',
  card: 'f_auto,q_auto,w_480,h_360,c_fill',
  sheet: 'f_auto,q_auto,w_900,c_limit',
};

/**
 * Validates that a user-selected File is an image within the allowed size limit.
 */
export function validateImageFile(file: File, maxSizeMb = 5): string | null {
  if (!file.type.startsWith('image/')) {
    return 'Please upload a PNG, JPG, SVG, or WebP image file.';
  }
  if (file.size > maxSizeMb * 1024 * 1024) {
    return `Image file must be smaller than ${maxSizeMb} MB.`;
  }
  return null;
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
 * for localStorage demo mode and schema validation limits.
 */
export async function compressImageToDataUrl(
  file: File,
  opts: { maxDim?: number; quality?: number } = {}
): Promise<string> {
  const maxDim = opts.maxDim ?? 720;
  const quality = opts.quality ?? 0.82;
  const rawDataUrl = await readFileAsDataUrl(file);

  if (file.type === 'image/svg+xml' || typeof document === 'undefined') {
    return rawDataUrl;
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      let width = img.width;
      let height = img.height;
      if (width > maxDim || height > maxDim) {
        if (width > height) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        } else {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
      }

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(rawDataUrl);
        return;
      }

      ctx.drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => resolve(rawDataUrl);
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
    const ticket = await serveqrApi.restaurant.signMediaUpload(restaurantId, purpose);
    if (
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
