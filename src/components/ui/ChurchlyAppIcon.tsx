// © 2026 Jonathan. All Rights Reserved.
// Official Theme-Aware Churchly Bold Signature Geometric C Brand Mark — Ocean Luxury Edition.
import React from 'react';
import { useUITheme, type UITheme } from '../../context/ThemeContext';

export interface ChurchlyAppIconProps {
  size?: number | string;
  forceTheme?: UITheme;
  className?: string;
  alt?: string;
  withFrame?: boolean;
}

/**
 * Renders the official Churchly Bold Signature geometric "C" mark in Ocean Luxury:
 * - Light Mode: Ocean Blue (#176B87) + Vibrant Turquoise (#20B8B0) on crisp white frame
 * - Dark Mode:  Soft Aqua (#65D5CB) + Warm Orange beacon (#F2A65A) on Deep Blue Charcoal (#202D3A) frame
 */
export const ChurchlyAppIcon: React.FC<ChurchlyAppIconProps> = ({
  size = 32,
  forceTheme,
  className = '',
  alt = 'Churchly',
  withFrame = true,
}) => {
  const { theme } = useUITheme();
  const effectiveTheme: UITheme = forceTheme || theme || 'dark';
  const isDark = effectiveTheme === 'dark';

  const primaryStroke = isDark ? '#65D5CB' : '#176B87';
  const dotAccent = isDark ? '#F2A65A' : '#20B8B0';
  const frameBg = isDark ? '#202D3A' : '#FFFFFF';
  const frameBorder = isDark ? 'rgba(101, 213, 203, 0.30)' : 'rgba(23, 107, 135, 0.20)';
  const dimension = typeof size === 'number' ? `${size}px` : size;

  return (
    <span
      role="img"
      aria-label={alt}
      data-testid="churchly-app-icon"
      data-theme={effectiveTheme}
      style={{
        width: dimension,
        height: dimension,
        backgroundColor: withFrame ? frameBg : 'transparent',
        borderColor: withFrame ? frameBorder : 'transparent',
      }}
      className={`inline-flex items-center justify-center shrink-0 select-none ${
        withFrame ? 'rounded-xl border shadow-[var(--shadow-sm)]' : ''
      } transition-colors duration-200 ${className}`}
    >
      <svg
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={withFrame ? 'w-[74%] h-[74%]' : 'w-full h-full'}
        aria-hidden="true"
      >
        <path
          d="M44.5 19.5A18.5 18.5 0 1 0 44.5 44.5"
          stroke={primaryStroke}
          strokeWidth="8.5"
          strokeLinecap="round"
        />
        <circle cx="45.5" cy="32" r="4.5" fill={dotAccent} />
      </svg>
    </span>
  );
};
