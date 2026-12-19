import React, { useEffect, useState } from 'react';
import type { Restaurant } from '../domain/types';
import { responsiveMedia } from '../services/mediaUpload';

interface RestaurantBrandAvatarProps {
  restaurant: Pick<Restaurant, 'name' | 'logoText' | 'logoColor' | 'logoImageUrl'>;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
  priority?: boolean;
}

const SIZE_CLASSES: Record<NonNullable<RestaurantBrandAvatarProps['size']>, string> = {
  xs: 'w-7 h-7 rounded-md text-[11px]',
  sm: 'w-8 h-8 rounded-lg text-xs',
  md: 'w-9 h-9 rounded-lg text-xs',
  lg: 'w-12 h-12 rounded-xl text-base',
  xl: 'w-16 h-16 rounded-2xl text-xl',
};

export const RestaurantBrandAvatar: React.FC<RestaurantBrandAvatarProps> = ({
  restaurant,
  size = 'md',
  className = '',
  priority = false,
}) => {
  const sizeCls = SIZE_CLASSES[size];
  const pixels = { xs: 28, sm: 32, md: 36, lg: 48, xl: 64 }[size];
  const image = responsiveMedia(restaurant.logoImageUrl, 'avatar', pixels + 'px');
  const optimizedLogoUrl = image.src;
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [optimizedLogoUrl]);

  if (optimizedLogoUrl && !imgFailed) {
    return (
      <span
        className={`inline-flex items-center justify-center overflow-hidden bg-white border border-slate-200/90 shrink-0 ${sizeCls} ${className}`}
      >
        <img
          {...image} width={pixels} height={pixels}
          alt={`${restaurant.name} logo`}
          className="w-full h-full object-cover"
          loading={priority ? 'eager' : 'lazy'}
          decoding="async"
          onError={() => setImgFailed(true)}
        />
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center justify-center text-white font-display font-bold shrink-0 select-none ${sizeCls} ${className}`}
      style={{ backgroundColor: restaurant.logoColor || '#087F5B' }}
      aria-label={`${restaurant.name} initials`}
    >
      {restaurant.logoText || restaurant.name.slice(0, 2).toUpperCase()}
    </span>
  );
};
