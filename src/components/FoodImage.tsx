import React, { useEffect, useState } from 'react';
import { UtensilsCrossed } from 'lucide-react';
import { getOptimizedMediaUrl, type MediaImagePreset } from '../services/mediaUpload';

interface FoodImageProps {
  src?: string;
  alt: string;
  className?: string;
  preset?: Exclude<MediaImagePreset, 'avatar'>;
}

export const FoodImage: React.FC<FoodImageProps> = ({
  src,
  alt,
  className = '',
  preset = 'card',
}) => {
  const optimizedSrc = getOptimizedMediaUrl(src, preset);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [optimizedSrc]);

  if (!optimizedSrc || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-slate-100 to-emerald-50 text-slate-500 ${className}`}
        role="img"
        aria-label={alt}
      >
        <UtensilsCrossed className="w-6 h-6 text-[#087F5B]/60 mb-1" />
        <span className="text-xs font-medium text-slate-600 px-2 text-center line-clamp-1">
          {alt}
        </span>
      </div>
    );
  }

  return (
    <img
      src={optimizedSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      loading="eager"
      decoding="sync"
      onError={() => setFailed(true)}
      className={`object-cover ${className}`}
    />
  );
};
