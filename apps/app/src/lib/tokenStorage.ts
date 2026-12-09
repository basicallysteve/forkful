import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const KEY = 'forkful.accessToken';
// Readable only while unlocked, and never restored onto another device from a backup.
const OPTIONS = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

// Expo web has no SecureStore. The token is kept in memory only (gone on reload) and never goes to
// localStorage: persisting it on web is an open decision (#737).
let webToken: string | null = null;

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
