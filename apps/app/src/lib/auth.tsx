import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { apiCreateToken, apiRevokeToken } from '@forkful/core/lib/api/auth';
import { configureApiClient } from '@forkful/core/lib/api/client';

import * as Sentry from '@sentry/react-native';

import { resolveApiUrl } from '@/lib/apiUrl';
import { clearToken, getStoredToken, saveToken } from '@/lib/tokenStorage';

export const API_URL = resolveApiUrl(process.env.EXPO_PUBLIC_API_URL, __DEV__);

/** Keychain errors we swallow so the user still ends signed out; reported (no PII, never the token) so they are not invisible. */
function reportKeychainError(err: unknown): void {
  Sentry.captureException(err);
}

export type AuthStatus = 'loading' | 'signedOut' | 'signedIn';

type AuthContextValue = {
  status: AuthStatus;
  /** Throws an ApiError with the server's message when sign-in is refused. */
  signIn: (username: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  /** The server answered 403 password_reset_required: the root layout shows the reset screen until it is saved. */
  passwordResetRequired: boolean;
  /** Called when the forced reset was saved: lifts the gate so the tabs show. */
  completePasswordReset: () => void;
  /** True after the server revoked or expired the token (not after the user's own sign-out): the sign-in screen says so. */
  signedOutNotice: boolean;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [passwordResetRequired, setPasswordResetRequired] = useState(false);
  const [signedOutNotice, setSignedOutNotice] = useState(false);
  const tokenRef = useRef<string | null>(null);

  useEffect(() => {
    configureApiClient({
      baseUrl: API_URL,
      getToken: () => tokenRef.current,
      // An expired or revoked token: forget it and go back to sign-in. Only authenticated 401s get here,
      // so a wrong password (no token yet) shows its message instead.
      onUnauthorized: (sentToken) => {
        // A late 401 for an old token must not sign out a newer session.
        if (tokenRef.current !== sentToken) return;
        tokenRef.current = null;
        setPasswordResetRequired(false);
        setSignedOutNotice(true);
        setStatus('signedOut');
        clearToken().catch(reportKeychainError);
      },
      onPasswordResetRequired: (sentToken) => {
        // A late 403 for a signed-out or replaced session must not send the next user to the reset screen.
        if (!sentToken || tokenRef.current !== sentToken) return;
        setPasswordResetRequired(true);
      },
    });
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
    tokenRef.current = token;
    try {
      await saveToken(token);
    } catch (err) {
      // The server issued a token we could not keep: revoke it (best effort) and surface the error.
      await apiRevokeToken().catch(() => {});
      tokenRef.current = null;
      throw err;
    }
    setSignedOutNotice(false);
    setPasswordResetRequired(false);
    setStatus('signedIn');
  }, []);

  const signOut = useCallback(async () => {
    try {
      await apiRevokeToken();
    } catch {
      // Offline or server trouble: still sign out here; the token expires on its own.
    }
    try {
      await clearToken();
    } catch (err) {
      reportKeychainError(err);
      // Keychain trouble: the token stays on disk but is forgotten here, and it expires or is revoked server-side.
    } finally {
      // Always end signed out locally, even if the keychain throws.
      tokenRef.current = null;
      setPasswordResetRequired(false);
      setStatus('signedOut');
    }
  }, []);

  const completePasswordReset = useCallback(() => setPasswordResetRequired(false), []);

  const value = useMemo(
    () => ({ status, signIn, signOut, passwordResetRequired, completePasswordReset, signedOutNotice }),
    [status, signIn, signOut, passwordResetRequired, completePasswordReset, signedOutNotice],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
