import React, { useRef, useState } from 'react';
import { ImagePlus, Loader2, Trash2 } from 'lucide-react';
import { RestaurantBrandAvatar } from '../../components/RestaurantBrandAvatar';
import { uploadSuperAdminLogo } from '../../services/mediaUpload';

interface SuperAdminLogoFieldProps {
  restaurantName: string;
  logoText: string;
  logoColor: string;
  logoImageUrl?: string;
  restaurantId?: string;
  disabled?: boolean;
  onChange: (nextLogoUrl: string | undefined) => void;
}

export const SuperAdminLogoField: React.FC<SuperAdminLogoFieldProps> = ({
  restaurantName,
  logoText,
  logoColor,
  logoImageUrl,
  restaurantId,
  disabled = false,
  onChange,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const handleFileSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setUploadError(null);
    setUploading(true);
    try {
      const { url } = await uploadSuperAdminLogo(file, restaurantId);
      onChange(url);
    } catch (err) {
      setUploadError(
        err instanceof Error && err.message.trim()
          ? err.message
          : 'Unable to upload restaurant logo. Please try a PNG, JPG, WebP, or SVG image.'
      );
    } finally {
      setUploading(false);
      if (inputRef.current) {
        inputRef.current.value = '';
      }
    }
  };

  return (
    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3 min-w-0">
          <RestaurantBrandAvatar
            restaurant={{
              name: restaurantName || 'Restaurant',
              logoText: logoText || 'SR',
              logoColor: logoColor || '#087F5B',
              logoImageUrl,
            }}
            size="lg"
          />
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[#161412]">Restaurant Logo</p>
            <p className="text-[11px] text-slate-500">
              PNG, JPG, WebP, or SVG (max 5 MB). Optional—falls back to monogram if blank.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <input
            ref={inputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/svg+xml,.png,.jpg,.jpeg,.webp,.svg"
            onChange={handleFileSelected}
            disabled={disabled || uploading}
            aria-label="Upload restaurant logo"
            className="hidden"
          />
          <button
            type="button"
            disabled={disabled || uploading}
            onClick={() => inputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] text-xs font-semibold text-[#161412] bg-white border border-slate-300 hover:bg-slate-100 disabled:control-muted rounded-lg cursor-pointer"
          >
            {uploading ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#087F5B]" />
                <span>Uploading...</span>
              </>
            ) : (
              <>
                <ImagePlus className="w-3.5 h-3.5 text-[#087F5B]" />
                <span>{logoImageUrl ? 'Change Logo' : 'Upload Logo'}</span>
              </>
            )}
          </button>

          {logoImageUrl && !uploading && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                setUploadError(null);
                onChange(undefined);
              }}
              aria-label="Remove restaurant logo"
              className="inline-flex items-center gap-1 px-2.5 py-2 min-h-[38px] text-xs font-medium text-red-600 hover:bg-red-50 border border-red-200 bg-white rounded-lg cursor-pointer disabled:control-muted"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Remove</span>
            </button>
          )}
        </div>
      </div>

      {uploadError && (
        <p
          role="alert"
          className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2"
        >
          {uploadError}
        </p>
      )}
    </div>
  );
};
