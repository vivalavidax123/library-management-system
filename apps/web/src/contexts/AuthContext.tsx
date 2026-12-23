import type { LoginRequest, RegisterRequest, UserSummary } from '@lms/shared';
import { useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { flushSync } from 'react-dom';
import { authApi, onAuthFailure, setAccessToken } from '../lib/api';

interface AuthContextValue {
  user: UserSummary | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  isStaff: boolean;
  isAdmin: boolean;
  login: (credentials: LoginRequest) => Promise<UserSummary>;
  register: (payload: RegisterRequest) => Promise<UserSummary>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<UserSummary | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const SESSION_HINT_KEY = 'athenaeum_has_session';

function readSessionHint(): boolean {
  try {
    return localStorage.getItem(SESSION_HINT_KEY) === '1';
  } catch {
    return false;
  }
}

function writeSessionHint(hasSession: boolean): void {
  try {
    if (hasSession) {
      localStorage.setItem(SESSION_HINT_KEY, '1');
    } else {
      localStorage.removeItem(SESSION_HINT_KEY);
    }
  } catch {
    // Ignore storage restriction errors
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<UserSummary | null>(null);
  const [isLoading, setIsLoading] = useState(() => readSessionHint());

  useEffect(() => {
    let active = true;

    async function bootstrap() {
      if (!readSessionHint()) {
        if (active) setIsLoading(false);
        return;
      }

      try {
        const refreshed = await authApi.refresh();
        if (!active) return;
        if (refreshed) {
          setUser(refreshed.user);
        } else {
          writeSessionHint(false);
          setUser(null);
        }
      } catch {
        writeSessionHint(false);
        if (active) setUser(null);
      } finally {
        if (active) setIsLoading(false);
      }
    }

    void bootstrap();

    const unsubscribe = onAuthFailure(() => {
      writeSessionHint(false);
      if (active) {
        void queryClient.cancelQueries();
        setUser(null);
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [queryClient]);

  // Remove authenticated query caches only after React has committed user === null
  useEffect(() => {
    if (!user && !isLoading) {
      for (const key of ['notifications', 'my', 'staff', 'admin', 'policy']) {
        queryClient.removeQueries({ queryKey: [key] });
      }
    }
  }, [user, isLoading, queryClient]);

  const login = useCallback(
    async (credentials: LoginRequest): Promise<UserSummary> => {
      const res = await authApi.login(credentials);
      setAccessToken(res.accessToken);
      writeSessionHint(true);
      setUser(res.user);
      queryClient.clear();
      return res.user;
    },
    [queryClient],
  );

  const register = useCallback(
    async (payload: RegisterRequest): Promise<UserSummary> => {
      const res = await authApi.register(payload);
      setAccessToken(res.accessToken);
      writeSessionHint(true);
      setUser(res.user);
      queryClient.clear();
      return res.user;
    },
    [queryClient],
  );

  const logout = useCallback(async () => {
    await queryClient.cancelQueries();
    try {
      await authApi.logout();
    } catch {
      // Clear local session state even if network request fails
    } finally {
      writeSessionHint(false);
      setAccessToken(null);
      flushSync(() => {
        setUser(null);
      });
      queryClient.clear();
    }
  }, [queryClient]);

  const refreshUser = useCallback(async (): Promise<UserSummary | null> => {
    try {
      const res = await authApi.me();
      setUser(res.user);
      return res.user;
    } catch {
      return null;
    }
  }, []);

  const value = useMemo<AuthContextValue>(() => {
    const role = user?.role;
    return {
      user,
      isLoading,
      isAuthenticated: Boolean(user),
      isStaff: role === 'LIBRARIAN' || role === 'ADMIN',
      isAdmin: role === 'ADMIN',
      login,
      register,
      logout,
      refreshUser,
    };
  }, [user, isLoading, login, register, logout, refreshUser]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
