// © 2026 Jonathan. All Rights Reserved.
// Official Theme-Aware Churchly Application Icon Component.
import React from 'react';
import { useUITheme, type UITheme } from '../../context/ThemeContext';

export const CHURCHLY_ICON_LIGHT = '/churchly-icon-light.png';
export const CHURCHLY_ICON_DARK = '/churchly-icon-dark.png';

export function getChurchlyIconSrc(theme: UITheme): string {
  return theme === 'dark' ? CHURCHLY_ICON_DARK : CHURCHLY_ICON_LIGHT;
}

export interface ChurchlyAppIconProps extends React.ImgHTMLAttributes<HTMLImageElement> {
  size?: number | string;
  forceTheme?: UITheme;
  priority?: boolean;
}

/**
 * Renders the official Churchly application icon:
 * - Emerald & Sage icon on Light Mode (/churchly-icon-light.png)
 * - Ivory & Sage icon on Dark Mode (/churchly-icon-dark.png)
 *
 * Automatically updates synchronously when the user toggles the application theme.
 */
export const ChurchlyAppIcon: React.FC<ChurchlyAppIconProps> = ({
  size = 32,
  className = '',
  alt = 'Churchly',
  forceTheme,
  priority = true,
  style,
  ...rest
}) => {
  const { theme } = useUITheme();
  const effectiveTheme: UITheme = forceTheme || theme || 'dark';
  const iconSrc = getChurchlyIconSrc(effectiveTheme);

  const dimension = typeof size === 'number' ? `${size}px` : size;

  return (
    <img
      src={iconSrc}
      alt={alt}
      width={typeof size === 'number' ? size : undefined}
      height={typeof size === 'number' ? size : undefined}
      loading={priority ? 'eager' : 'lazy'}
      decoding="async"
      draggable={false}
      data-testid="churchly-app-icon"
      data-theme={effectiveTheme}
      style={{
        width: dimension,
        height: dimension,
        aspectRatio: '1 / 1',
        objectFit: 'contain',
        ...style,
      }}
      className={`shrink-0 select-none transition-opacity duration-150 ${className}`}
      {...rest}
    />
  );
};
