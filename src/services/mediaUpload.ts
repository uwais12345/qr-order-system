import { ApiError, isBackendApiEnabled, serveqrApi } from './apiClient';

export type MediaUploadPurpose = 'menu-item' | 'restaurant-logo';
export type MediaImagePreset = 'avatar' | 'card' | 'sheet';

export const MAX_INLINE_DATA_URI_LENGTH = 180_000;
const SAFE_DATA_IMAGE_REGEX = /^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/;
const IMAGE_EXTENSION_REGEX = /\.(png|jpe?g|webp|gif|svg|avif|bmp)$/i;

const MEDIA_WIDTHS = {
  avatar: [32, 48, 64, 96, 128, 192, 256],
  card: [64, 96, 128, 160, 224, 320, 480, 640, 960],
  sheet: [320, 480, 640, 900, 1280],
} as const;

function transformation(preset: MediaImagePreset, width: number) {
  const base = 'f_auto,q_auto,w_' + width;
  if (preset === 'sheet') return base + ',c_limit';
  return base + ',h_' + (preset === 'avatar' ? width : width * 0.75) + ',c_fill';
}

// Only rewrite plain public uploads. Never mutate signatures, auth tokens,
// existing transformation chains or private/authenticated delivery URLs.
function publicUpload(src?: string) {
  if (!src || !src.includes('res.cloudinary.com/')) return;
  return /^(https?:\/\/res\.cloudinary\.com\/[\w-]+\/image\/upload\/)((?:v\d+\/|serveqr\/|(?=[^/?#]+$))[^?#\s,]+)$/.exec(src);
}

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

const MAX_INLINE_SVG_BYTES = 180_000;
const UNSAFE_SVG_PATTERN = /<script\b|<foreignObject\b|\bon[a-z]+\s*=|javascript:/i;

function isSafeSvgDataUrl(dataUrl: string): boolean {
  const base64Prefix = 'data:image/svg+xml;base64,';
  if (!dataUrl.startsWith(base64Prefix)) return false;
  if (typeof atob !== 'function') return true;
  try {
    const decoded = atob(dataUrl.slice(base64Prefix.length));
    return decoded.length <= MAX_INLINE_SVG_BYTES && !UNSAFE_SVG_PATTERN.test(decoded);
  } catch {
    return false;
  }
}

export function isValidInlineImageUri(dataUri: string, maxLength = MAX_INLINE_DATA_URI_LENGTH): boolean {
  if (dataUri.length > maxLength || !SAFE_DATA_IMAGE_REGEX.test(dataUri)) {
    return false;
  }
  if (dataUri.startsWith('data:image/svg+xml;base64,')) {
    return isSafeSvgDataUrl(dataUri);
  }
  return true;
}

export function getOptimizedMediaUrl(src?: string, preset: MediaImagePreset = 'card') {
  const match = publicUpload(src);
  const width = { avatar: 256, card: 480, sheet: 900 }[preset];
  return match ? match[1] + transformation(preset, width) + '/' + match[2] : src;
}

export function responsiveMedia(src: string | undefined, preset: MediaImagePreset, sizes: string) {
  const match = publicUpload(src);
  if (!match) return { src };
  const url = (width: number) => match[1] + transformation(preset, width) + '/' + match[2];
  return {
    src: url(preset === 'avatar' ? 128 : preset === 'sheet' ? 900 : 320),
    srcSet: MEDIA_WIDTHS[preset].map(width => url(width) + ' ' + width + 'w').join(', '),
    sizes,
  };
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

        const preserveTransparency = file.type === 'image/png' || file.type === 'image/webp';
        if (preserveTransparency) {
          ctx.clearRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0, width, height);
          const pngEncoded = canvas.toDataURL('image/png');
          if (isValidInlineImageUri(pngEncoded, maxLength)) {
            resolve(pngEncoded);
            return;
          }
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
        reject(new Error('Unable to process this image. Please upload a PNG, JPG, SVG, or WebP file.'));
      }
    };
    img.src = rawDataUrl;
  });
}

type MediaSignTicket = Awaited<ReturnType<typeof serveqrApi.restaurant.signMediaUpload>>;

async function uploadWithTicketOrInline(
  file: File,
  purpose: MediaUploadPurpose,
  signFn: () => Promise<MediaSignTicket>
): Promise<{ url: string; source: 'cloudinary' | 'inline' }> {
  const validationError = validateImageFile(file, 5);
  if (validationError) {
    throw new Error(validationError);
  }

  if (isBackendApiEnabled()) {
    let ticket: MediaSignTicket | null = null;
    try {
      ticket = await signFn();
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

      let uploadRes: Response;
      try {
        uploadRes = await fetch(ticket.uploadUrl, {
          method: 'POST',
          body: formData,
        });
      } catch {
        throw new Error('Unable to reach image storage service. Please check your connection and try again.');
      }

      if (!uploadRes.ok) {
        let detail = `Logo upload failed (${uploadRes.status}). Please try again.`;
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
        throw new Error('Image storage service did not return a valid image URL.');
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

/**
 * Uploads an image directly to Cloudinary using a backend-issued signature when live
 * backend + Cloudinary are enabled; falls back cleanly to compressed inline data URIs.
 */
export async function uploadRestaurantMedia(
  restaurantId: string,
  file: File,
  purpose: MediaUploadPurpose
): Promise<{ url: string; source: 'cloudinary' | 'inline' }> {
  return uploadWithTicketOrInline(file, purpose, () =>
    serveqrApi.restaurant.signMediaUpload(restaurantId, purpose)
  );
}

/**
 * Super Admin logo upload helper that works both for existing restaurants (active or pending)
 * and for brand-new draft restaurants in the Add Restaurant wizard before an ID exists.
 */
export async function uploadSuperAdminLogo(
  file: File,
  restaurantId?: string
): Promise<{ url: string; source: 'cloudinary' | 'inline' }> {
  return uploadWithTicketOrInline(file, 'restaurant-logo', () =>
    serveqrApi.superAdmin.signMediaUpload('restaurant-logo', restaurantId)
  );
}
