import { Keyboard, PixelRatio, Platform, StyleSheet, Text } from 'react-native';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react-native';

import { Choice } from '@/components/Choice';
import { KeyboardSaveBar } from '@/components/KeyboardSaveBar';
import { SheetHeader } from '@/components/SheetHeader';
import { useKeyboardInset } from '@/lib/useKeyboardInset';

jest.mock('@react-native-community/netinfo', () => ({
  __esModule: true,
  default: { addEventListener: jest.fn(() => jest.fn()), configure: jest.fn() },
}));

const style = (el: { props: { style?: unknown } }) => StyleSheet.flatten(el.props.style as never) as Record<string, unknown> | undefined;

// Keyboard is mocked in jest: capture the listeners the hook registers and call them as the OS would.
function captureKeyboard(os: 'ios' | 'android') {
  Platform.OS = os;
  const handlers: Record<string, (e: unknown) => void> = {};
  jest.spyOn(Keyboard, 'addListener').mockImplementation(((event: string, cb: (e: unknown) => void) => {
    handlers[event] = cb;
    return { remove: jest.fn() };
  }) as never);
  return handlers;
}

afterEach(() => { jest.restoreAllMocks(); Platform.OS = 'ios'; });

describe('Choice', () => {
  it('is a 44pt chip that shares its row, exposes its selected state and presses', async () => {
    const onPress = jest.fn();
    await render(<Choice label="Fill level" selected onPress={onPress} />);
    const chip = screen.getByRole('button', { name: 'Fill level' });
    expect(style(chip)).toMatchObject({ minHeight: 44, flex: 1 });
    expect(chip.props.accessibilityState).toMatchObject({ selected: true });
    fireEvent.press(chip);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('never truncates its label', async () => {
    await render(<Choice label="Almost empty" selected={false} onPress={jest.fn()} />);
    expect(screen.getByText('Almost empty').props.numberOfLines).toBeUndefined();
  });
});

describe('Choice compact', () => {
  it('uses smaller label text for a dense filter row', async () => {
    await render(<Choice label="Soon" selected={false} onPress={jest.fn()} compact />);
    expect(screen.getByText('Soon').props.className).toContain('text-xs');
    await render(<Choice label="Later" selected={false} onPress={jest.fn()} />);
    expect(screen.getByText('Later').props.className).toContain('text-sm');
  });
});

describe('useKeyboardInset', () => {
  it('follows the keyboard height on iOS (will-show / will-hide)', async () => {
    const handlers = captureKeyboard('ios');
    const { result } = await renderHook(() => useKeyboardInset());
    expect(result.current).toBe(0);
    await act(async () => { handlers.keyboardWillShow({ endCoordinates: { height: 300 } }); });
    expect(result.current).toBe(300);
    await act(async () => { handlers.keyboardWillHide({}); });
    expect(result.current).toBe(0);
  });

  it('uses the did-show / did-hide events on Android', async () => {
    const handlers = captureKeyboard('android');
    const { result } = await renderHook(() => useKeyboardInset());
    await act(async () => { handlers.keyboardDidShow({ endCoordinates: { height: 250 } }); });
    expect(result.current).toBe(250);
    await act(async () => { handlers.keyboardDidHide({}); });
    expect(result.current).toBe(0);
  });
});

describe('KeyboardSaveBar', () => {
  const bar = () => screen.getByTestId('save-bar');

  it('shows its content and no Done button while the keyboard is down', async () => {
    await render(<KeyboardSaveBar keyboardHeight={0}><Text>Save here</Text></KeyboardSaveBar>);
    expect(screen.getByText('Save here')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Done' })).toBeNull();
    expect(style(bar())?.paddingBottom).toBeUndefined();
  });

  it('lifts by the keyboard height on iOS and offers Done, which dismisses the keyboard', async () => {
    const dismiss = jest.spyOn(Keyboard, 'dismiss');
    await render(<KeyboardSaveBar keyboardHeight={300}><Text>Save here</Text></KeyboardSaveBar>);
    expect(style(bar())?.paddingBottom).toBe(308);
    fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    expect(dismiss).toHaveBeenCalledTimes(1);
  });

  it('does not pad on Android', async () => {
    Platform.OS = 'android';
    await render(<KeyboardSaveBar keyboardHeight={300}><Text>Save here</Text></KeyboardSaveBar>);
    expect(style(bar())?.paddingBottom).toBeUndefined();
    expect(screen.getByRole('button', { name: 'Done' })).toBeTruthy();
  });

  it('rests at the given padding on iOS when the keyboard is down', async () => {
    await render(<KeyboardSaveBar keyboardHeight={0} restPadding={24}><Text>Save here</Text></KeyboardSaveBar>);
    expect(style(bar())?.paddingBottom).toBe(24);
  });

  it('shows an error above the content as an alert', async () => {
    await render(<KeyboardSaveBar keyboardHeight={0} error="Could not save"><Text>Save here</Text></KeyboardSaveBar>);
    expect(screen.getByRole('alert')).toHaveTextContent('Could not save');
  });
});

describe('SheetHeader', () => {
  it('shows the title as a header and Cancel calls onCancel', async () => {
    const onCancel = jest.fn();
    await render(<SheetHeader title="Add to pantry" onCancel={onCancel} />);
    expect(screen.getByRole('header')).toHaveTextContent('Add to pantry');
    fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('at accessibility text (font scale 2.5) lets the title shrink and keeps Cancel whole and 44pt', async () => {
    jest.spyOn(PixelRatio, 'getFontScale').mockReturnValue(2.5);
    await render(<SheetHeader title="Add to Breakfast, a very long meal slot name" titleTestID="title" onCancel={jest.fn()} />);
    expect(style(screen.getByTestId('title'))?.flexShrink).toBe(1);
    const cancel = screen.getByRole('button', { name: 'Cancel' });
    expect(style(cancel)).toMatchObject({ flexShrink: 0 });
    expect(screen.getByText('Cancel').props.numberOfLines).toBeUndefined();
    expect(screen.getByTestId('title').props.numberOfLines).toBeUndefined();
  });
});
