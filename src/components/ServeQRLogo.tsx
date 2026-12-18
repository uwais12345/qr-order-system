import React from 'react';

interface ServeQRLogoProps {
  variant?: 'light' | 'dark';
  darkColor?: string;
  size?: 'sm' | 'md' | 'lg';
  showTagline?: boolean;
}

export const ServeQRLogo: React.FC<ServeQRLogoProps> = ({
  variant = 'dark',
  darkColor = '#172B4D',
  size = 'md',
  showTagline = false,
}) => {
  const iconDim = size === 'sm' ? 28 : size === 'lg' ? 40 : 32;
  const wordmarkClass =
    size === 'sm' ? 'text-base' : size === 'lg' ? 'text-2xl' : 'text-lg';
  const textColor = variant === 'light' ? 'text-white' : '';
  const accentColor = variant === 'light' ? 'text-emerald-300' : 'text-[#087F5B]';
  const subColor = variant === 'light' ? 'text-slate-300' : 'text-slate-500';

  return (
    <span className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 select-none">
      <img src={variant === 'light' ? '/mark-light.svg' : '/mark.svg'} width={iconDim} height={iconDim} alt="" className="shrink-0" />

      <span className="inline-flex flex-col leading-none">
        <span
          className={`font-display font-bold tracking-tight ${wordmarkClass} ${textColor}`}
          style={variant === 'dark' ? { color: darkColor } : undefined}
        >
          Buffet<span className={accentColor}>QR</span>
        </span>
        {showTagline && (
          <span className={`text-[11px] font-medium mt-0.5 ${subColor}`}>
            Scan. Order. Enjoy.
          </span>
        )}
      </span>
    </span>
  );
};
