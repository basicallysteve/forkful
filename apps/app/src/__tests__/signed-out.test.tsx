import { render, screen } from '@testing-library/react-native';

import SignedOutScreen from '../app/index';

describe('signed-out screen', () => {
  it('shows the Forkful heading and a sign-in prompt', async () => {
    await render(<SignedOutScreen />);
    expect(screen.getByRole('header', { name: 'Forkful' })).toBeTruthy();
    expect(screen.getByText('Sign in to see your log and pantry.')).toBeTruthy();
  });
});
