import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const KEY = 'forkful.accessToken';
// Readable only while unlocked, and never restored onto another device from a backup.
const OPTIONS = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

// Expo web has no SecureStore. The token is kept in memory only (gone on reload) and never goes to
// localStorage: persisting it on web is an open decision (#737).
let webToken: string | null = null;
let webResetFlag = false;

export async function getStoredToken(): Promise<string | null> {
  if (Platform.OS === 'web') return webToken;
  return SecureStore.getItemAsync(KEY, OPTIONS);
}

export async function saveToken(token: string): Promise<void> {
  if (Platform.OS === 'web') {
    webToken = token;
    return;
  }
  await SecureStore.setItemAsync(KEY, token, OPTIONS);
}

export async function clearToken(): Promise<void> {
  if (Platform.OS === 'web') {
    webToken = null;
    return;
  }
  await SecureStore.deleteItemAsync(KEY, OPTIONS);
}

const RESET_KEY = 'forkful.passwordResetRequired';

/**
 * Whether the server last said this session must reset its password. Kept next to the token (same keychain
 * options) so a cold start offline can show the reset screen. UX only: the server still refuses the data.
 */
export async function getResetRequiredFlag(): Promise<boolean> {
  if (Platform.OS === 'web') return webResetFlag;
  return (await SecureStore.getItemAsync(RESET_KEY, OPTIONS)) === '1';
}

export async function saveResetRequiredFlag(): Promise<void> {
  if (Platform.OS === 'web') {
    webResetFlag = true;
    return;
  }
  await SecureStore.setItemAsync(RESET_KEY, '1', OPTIONS);
}

export async function clearResetRequiredFlag(): Promise<void> {
  if (Platform.OS === 'web') {
    webResetFlag = false;
    return;
  }
  await SecureStore.deleteItemAsync(RESET_KEY, OPTIONS);
}
