import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';

export type UITheme = 'light' | 'dark';

const THEME_STORAGE_KEY = 'churchly_ui_theme';

const DARK_FAVICON_URI =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#202D3A"/><path d="M44 20.5A18 18 0 1 0 44 43.5" fill="none" stroke="#65D5CB" stroke-width="8" stroke-linecap="round"/><circle cx="45" cy="32" r="4.2" fill="#F2A65A"/></svg>'
  );

const LIGHT_FAVICON_URI =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#F7F9FC"/><path d="M44 20.5A18 18 0 1 0 44 43.5" fill="none" stroke="#176B87" stroke-width="8" stroke-linecap="round"/><circle cx="45" cy="32" r="4.2" fill="#20B8B0"/></svg>'
  );

interface ThemeContextValue {
  theme: UITheme;
  isDark: boolean;
  setTheme: (next: UITheme, origin?: { x: number; y: number }) => void;
  toggleTheme: (e?: React.MouseEvent<HTMLElement>) => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: 'dark',
  isDark: true,
  setTheme: () => {},
  toggleTheme: () => {},
});

function getInitialTheme(): UITheme {
  if (typeof window === 'undefined') return 'dark';
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // ignore storage access issues
  }
  return document.documentElement.classList.contains('dark') ? 'dark' : 'light';
}

function applyThemeToDom(theme: UITheme) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const isDark = theme === 'dark';
  if (isDark) {
    root.classList.add('dark');
    root.style.colorScheme = 'dark';
  } else {
    root.classList.remove('dark');
    root.style.colorScheme = 'light';
  }

  const themeMeta = document.getElementById('churchly-theme-color');
  if (themeMeta) {
    themeMeta.setAttribute('content', isDark ? '#202D3A' : '#F7F9FC');
  }

  const favIcon = document.getElementById('churchly-favicon') as HTMLLinkElement | null;
  if (favIcon) {
    favIcon.setAttribute('type', 'image/svg+xml');
    favIcon.href = isDark ? DARK_FAVICON_URI : LIGHT_FAVICON_URI;
  }

  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // ignore storage quota errors
  }
}

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setThemeState] = useState<UITheme>(getInitialTheme);

  useEffect(() => {
    applyThemeToDom(theme);
  }, [theme]);

  const setTheme = useCallback((next: UITheme, origin?: { x: number; y: number }) => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const docWithVT = document as Document & {
      startViewTransition?: (cb: () => void) => {
        ready: Promise<void>;
        finished: Promise<void>;
      };
    };

    if (!prefersReduced && typeof docWithVT.startViewTransition === 'function') {
      const root = document.documentElement;
      const x = origin?.x ?? window.innerWidth / 2;
      const y = origin?.y ?? 28;
      const maxRadius = Math.hypot(
        Math.max(x, window.innerWidth - x),
        Math.max(y, window.innerHeight - y)
      );
      root.style.setProperty('--theme-vt-x', `${x}px`);
      root.style.setProperty('--theme-vt-y', `${y}px`);
      root.style.setProperty('--theme-vt-r', `${Math.ceil(maxRadius)}px`);
      root.classList.add('theme-vt-active');

      const transition = docWithVT.startViewTransition(() => {
        applyThemeToDom(next);
        setThemeState(next);
      });

      transition.ready.catch(() => {});
      transition.finished
        .catch(() => {})
        .finally(() => {
          root.classList.remove('theme-vt-active');
        });
      return;
    }

    applyThemeToDom(next);
    setThemeState(next);
  }, []);

  const toggleTheme = useCallback(
    (e?: React.MouseEvent<HTMLElement>) => {
      const next: UITheme = theme === 'dark' ? 'light' : 'dark';
      if (e) {
        const rect = e.currentTarget.getBoundingClientRect();
        setTheme(next, {
          x: rect.left + rect.width / 2,
          y: rect.top + rect.height / 2,
        });
      } else {
        setTheme(next);
      }
    },
    [theme, setTheme]
  );

  return (
    <ThemeContext.Provider value={{ theme, isDark: theme === 'dark', setTheme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
};

export function useUITheme() {
  return useContext(ThemeContext);
}
