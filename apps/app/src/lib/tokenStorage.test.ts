import * as SecureStore from 'expo-secure-store';

import { clearToken, getStoredToken, saveToken } from './tokenStorage';

jest.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'WHEN_UNLOCKED_THIS_DEVICE_ONLY',
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

const store = SecureStore as jest.Mocked<typeof SecureStore>;
const options = { keychainAccessible: 'WHEN_UNLOCKED_THIS_DEVICE_ONLY' };

beforeEach(() => jest.clearAllMocks());

describe('tokenStorage', () => {
  it('saves with the keychain accessible only when unlocked, on this device', async () => {
    await saveToken('tok');
    expect(store.setItemAsync).toHaveBeenCalledWith('forkful.accessToken', 'tok', options);
  });

  it('reads and deletes with the same explicit options', async () => {
    await getStoredToken();
    await clearToken();
    expect(store.getItemAsync).toHaveBeenCalledWith('forkful.accessToken', options);
    expect(store.deleteItemAsync).toHaveBeenCalledWith('forkful.accessToken', options);
  });
});
