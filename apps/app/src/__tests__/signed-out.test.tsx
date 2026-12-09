import { render, screen } from '@testing-library/react-native';

import SignedOutScreen from '../app/index';

describe('signed-out screen', () => {
  it('shows the EatForkful heading and a sign-in prompt', async () => {
    await render(<SignedOutScreen />);
    expect(screen.getByRole('header', { name: 'EatForkful' })).toBeTruthy();
    expect(screen.getByText('Sign in to see your log and pantry.')).toBeTruthy();
  });
});
