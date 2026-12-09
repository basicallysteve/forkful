import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { apiCreateToken, apiRevokeToken } from '@forkful/core/lib/api/auth';
import { configureApiClient } from '@forkful/core/lib/api/client';

import { clearToken, getStoredToken, saveToken } from '@/lib/tokenStorage';

export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000';

export type AuthStatus = 'loading' | 'signedOut' | 'signedIn';

type AuthContextValue = {
  status: AuthStatus;
  /** Throws an ApiError with the server's message when sign-in is refused. */
  signIn: (username: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const tokenRef = useRef<string | null>(null);

  useEffect(() => {
    configureApiClient({ baseUrl: API_URL, getToken: () => tokenRef.current });
    let cancelled = false;
    getStoredToken().then((token) => {
      if (cancelled) return;
      tokenRef.current = token;
      setStatus(token ? 'signedIn' : 'signedOut');
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const signIn = useCallback(async (username: string, password: string) => {
    const { token } = await apiCreateToken(username, password);
    await saveToken(token);
    tokenRef.current = token;
    setStatus('signedIn');
  }, []);

  const signOut = useCallback(async () => {
    try {
      await apiRevokeToken();
    } catch {
      // Offline or server trouble: still sign out here; the token expires on its own.
    }
    await clearToken();
    tokenRef.current = null;
    setStatus('signedOut');
  }, []);

  const value = useMemo(() => ({ status, signIn, signOut }), [status, signIn, signOut]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
