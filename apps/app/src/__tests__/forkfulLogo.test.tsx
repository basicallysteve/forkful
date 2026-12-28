import { render, screen } from '@testing-library/react-native';
import * as SecureStore from 'expo-secure-store';

import { AuthProvider } from '@/lib/auth';
import { ForkfulLogo, LOGO_SIZE, logoSource } from '@/components/ForkfulLogo';
import ResetPasswordScreen from '../app/reset-password';
import SignInScreen from '../app/index';

let mockScheme: 'light' | 'dark' | undefined = 'light';
jest.mock('nativewind', () => ({
  ...jest.requireActual('nativewind'),
  useColorScheme: () => ({ colorScheme: mockScheme }),
}));
jest.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'WHEN_UNLOCKED_THIS_DEVICE_ONLY',
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('@/lib/sentry', () => ({ initSentry: jest.fn() }));
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual('react-native');
  return { SafeAreaView: ({ children }: { children: React.ReactNode }) => <View>{children}</View> };
});

const store = SecureStore as jest.Mocked<typeof SecureStore>;

beforeEach(() => {
  mockScheme = 'light';
  store.getItemAsync.mockResolvedValue(null);
});

describe('ForkfulLogo', () => {
  it('is an image labelled "Forkful logo", 76 pt square', async () => {
    await render(<ForkfulLogo />);
    const logo = screen.getByRole('image', { name: 'Forkful logo' });
    expect(logo.props.style).toEqual(expect.objectContaining({ width: LOGO_SIZE, height: LOGO_SIZE }));
    expect(LOGO_SIZE).toBe(76);
  });

  it('uses the primary icon in light mode and the inverse icon in dark mode', async () => {
    expect(logoSource('light')).not.toBe(logoSource('dark'));
    await render(<ForkfulLogo />);
    expect(screen.getByRole('image', { name: 'Forkful logo' }).props.source).toBe(logoSource('light'));
    mockScheme = 'dark';
    await render(<ForkfulLogo />);
    expect(screen.getAllByRole('image', { name: 'Forkful logo' })[1].props.source).toBe(logoSource('dark'));
  });

  it('falls back to the light icon when the scheme is unknown', () => {
    expect(logoSource(undefined)).toBe(logoSource('light'));
  });
});

describe('screens show the logo', () => {
  it.each(['light', 'dark'] as const)('sign-in, in %s mode', async (scheme) => {
    mockScheme = scheme;
    await render(<AuthProvider><SignInScreen /></AuthProvider>);
    expect(screen.getByRole('image', { name: 'Forkful logo' }).props.source).toBe(logoSource(scheme));
  });

  it.each(['light', 'dark'] as const)('reset-password, in %s mode', async (scheme) => {
    mockScheme = scheme;
    store.getItemAsync.mockResolvedValue('tok-saved');
    await render(<AuthProvider><ResetPasswordScreen /></AuthProvider>);
    expect(screen.getByRole('image', { name: 'Forkful logo' }).props.source).toBe(logoSource(scheme));
    expect(screen.getByRole('link', { name: 'Sign out' })).toBeTruthy();
  });
});
