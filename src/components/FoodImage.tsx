import React, { useEffect, useState } from 'react';
import { UtensilsCrossed } from 'lucide-react';
import { responsiveMedia, type MediaImagePreset } from '../services/mediaUpload';

interface FoodImageProps {
  src?: string;
  alt: string;
  className?: string;
  preset?: Exclude<MediaImagePreset, 'avatar'>;
  priority?: boolean;
  compact?: boolean;
  sizes?: string;
}

export const FoodImage: React.FC<FoodImageProps> = React.memo(({
  src,
  alt,
  className = '',
  preset = 'card',
  priority = false,
  compact = false,
  sizes = 'auto, (min-width: 1280px) 25vw, (min-width: 1024px) 50vw, 100vw',
}) => {
  const image = responsiveMedia(src, preset, sizes);
  const optimizedSrc = image.src;
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [optimizedSrc]);

  if (!optimizedSrc || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center ${
          compact
            ? 'bg-slate-100 text-slate-400'
            : 'bg-gradient-to-br from-slate-100 to-emerald-50 text-slate-500'
        } ${className}`}
        role="img"
        aria-label={alt}
      >
        <UtensilsCrossed className={compact ? 'w-4 h-4 text-slate-400' : 'w-6 h-6 text-[#087F5B]/60 mb-1'} />
        {!compact && (
          <span className="text-xs font-medium text-slate-600 px-2 text-center line-clamp-1">
            {alt}
          </span>
        )}
      </div>
    );
  }

  return (
    <img
      {...image}
      alt={alt}
      referrerPolicy="no-referrer"
      loading={priority ? 'eager' : 'lazy'}
      decoding="async"
      onError={() => setFailed(true)}
      className={`object-cover ${className}`}
    />
  );
});
