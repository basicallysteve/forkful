import { render, screen } from '@testing-library/react-native';

import { AuthProvider } from '@/lib/auth';
import ResetPasswordScreen from '../app/reset-password';

jest.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'WHEN_UNLOCKED_THIS_DEVICE_ONLY',
  getItemAsync: jest.fn().mockResolvedValue(null),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('../../global.css', () => ({}), { virtual: true });
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual('react-native');
  return { SafeAreaView: ({ children }: { children: React.ReactNode }) => <View>{children}</View> };
});

describe('reset screen at the largest accessibility font', () => {
  it('caps the title scale so its longest word fits the screen instead of breaking mid-word', async () => {
    await render(<AuthProvider><ResetPasswordScreen /></AuthProvider>);
    const title = await screen.findByRole('header');
    expect(title.props.maxFontSizeMultiplier).toBeLessThanOrEqual(1.5);
  });

  it('builds both password fields like the sign-in fields: padding sets the height, no min-height or vertical alignment that moves the placeholder', async () => {
    await render(<AuthProvider><ResetPasswordScreen /></AuthProvider>);
    for (const label of ['New password', 'Confirm password']) {
      const field = await screen.findByLabelText(label);
      expect(field.props.className).toContain('p-3');
      expect(field.props.className).not.toContain('min-h');
      expect(field.props.textAlignVertical).toBeUndefined();
    }
  });
});
