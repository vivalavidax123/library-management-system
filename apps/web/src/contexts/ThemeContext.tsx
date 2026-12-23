import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

type StoredScheme = 'light' | 'dark' | null;
type ResolvedTheme = 'light' | 'dark';

interface ThemeContextValue {
  resolvedTheme: ResolvedTheme;
  storedScheme: StoredScheme;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

const STORAGE_KEY = 'color-scheme';

function getSystemTheme(): ResolvedTheme {
  if (typeof window === 'undefined' || !window.matchMedia) return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function readStoredScheme(): StoredScheme {
  try {
    const val = localStorage.getItem(STORAGE_KEY);
    return val === 'light' || val === 'dark' ? val : null;
  } catch {
    return null;
  }
}

function applySchemeToDocument(stored: StoredScheme, resolved: ResolvedTheme): void {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (meta) {
    meta.content = stored ?? 'light dark';
  }
  document.documentElement.dataset.theme = resolved;
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [storedScheme, setStoredScheme] = useState<StoredScheme>(() => readStoredScheme());
  const [systemTheme, setSystemTheme] = useState<ResolvedTheme>(() => getSystemTheme());

  const resolvedTheme: ResolvedTheme = storedScheme ?? systemTheme;

  useEffect(() => {
    applySchemeToDocument(storedScheme, resolvedTheme);
  }, [storedScheme, resolvedTheme]);

  // Listen for OS preference changes (never deletes an explicit stored override)
  useEffect(() => {
    if (!window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = (event: MediaQueryListEvent) => {
      setSystemTheme(event.matches ? 'dark' : 'light');
    };
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  // Cross-tab sync via storage event
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY) {
        setStoredScheme(readStoredScheme());
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  // Two-state toggle following Modern Web Guidance:
  // If toggling to match system preference, remove stored value so it reverts to system.
  const toggleTheme = useCallback(() => {
    const currentSystem = getSystemTheme();
    const currentResolved: ResolvedTheme = storedScheme ?? currentSystem;
    const target: ResolvedTheme = currentResolved === 'dark' ? 'light' : 'dark';

    const nextStored: StoredScheme = target === currentSystem ? null : target;
    try {
      if (nextStored === null) {
        localStorage.removeItem(STORAGE_KEY);
      } else {
        localStorage.setItem(STORAGE_KEY, nextStored);
      }
    } catch {
      // Still apply in-memory even if localStorage is blocked
    }
    setStoredScheme(nextStored);
  }, [storedScheme]);

  const value = useMemo(
    () => ({ resolvedTheme, storedScheme, toggleTheme }),
    [resolvedTheme, storedScheme, toggleTheme],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used within ThemeProvider');
  }
  return ctx;
}
