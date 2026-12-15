import { fireEvent, render, screen } from '@testing-library/react-native';

import { LoadFailure } from '@/components/LoadFailure';

describe('LoadFailure', () => {
  it('shows the title, the message and a Try again button inside an alert', async () => {
    await render(<LoadFailure title="Couldn't load your profile" message="Check your connection and try again." onRetry={jest.fn()} />);
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.getByText("Couldn't load your profile")).toBeTruthy();
    expect(screen.getByText('Check your connection and try again.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('calls onRetry once per press', async () => {
    const onRetry = jest.fn();
    await render(<LoadFailure title="t" message="m" onRetry={onRetry} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledTimes(2);
  });

  it('keeps Try again enabled while offline, since retrying is the point', async () => {
    await render(<LoadFailure title="t" message="m" onRetry={jest.fn()} />);
    expect(screen.getByRole('button', { name: 'Try again' }).props.accessibilityState?.disabled).not.toBe(true);
  });
});
