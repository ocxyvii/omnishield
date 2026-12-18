import { useEffect, useState } from 'react';
import type { ThemePreference } from '@omnishield/shared';

type ResolvedTheme = 'dark' | 'light';

function systemTheme(): ResolvedTheme {
  if (typeof window === 'undefined') {
    return 'dark';
  }
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

export function useTheme(theme: ThemePreference): ResolvedTheme {
  const [resolved, setResolved] = useState<ResolvedTheme>(() =>
    theme === 'system' ? systemTheme() : theme,
  );

  useEffect(() => {
    const apply = (value: ResolvedTheme): void => {
      setResolved(value);
      document.documentElement.dataset.theme = value;
    };

    if (theme === 'system') {
      const media = window.matchMedia('(prefers-color-scheme: light)');
      apply(media.matches ? 'light' : 'dark');
      const onChange = (event: MediaQueryListEvent): void => {
        apply(event.matches ? 'light' : 'dark');
      };
      media.addEventListener('change', onChange);
      return () => {
        media.removeEventListener('change', onChange);
      };
    }

    apply(theme);
    return undefined;
  }, [theme]);

  return resolved;
}
