import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import NetInfo from '@react-native-community/netinfo';
import { resetApiClient } from '@forkful/core/lib/api/client';

import { OnlineProvider } from '@/lib/online';

import ProfileScreen from '../app/(tabs)/profile';

jest.mock('@/lib/auth', () => ({
  API_URL: 'https://eatforkful.test',
  useAuth: () => ({ signOut: jest.fn() }),
}));

jest.mock('@react-native-community/netinfo', () => ({
  __esModule: true,
  default: { addEventListener: jest.fn(), configure: jest.fn() },
}));

const fetchMock = jest.fn();

const baseProfile = {
  id: '7', username: 'maya', email: 'maya@example.com', hasPassword: true,
  cuisinePreferences: [], dietaryRestrictions: [], mealSlots: ['Breakfast', 'Lunch', 'Dinner'], avatarUrl: null,
  marketingEmailOptIn: false, recipeSuggestionFrequency: 'weekly', pantryExpirationFrequency: 'daily',
  enableShoppingListPricingCollection: false,
  nutritionGoal: { calories: 2000, protein: null, carbs: 250, fat: null, fiber: 30 },
};

type Reply = { status: number; body?: unknown };
let profile: typeof baseProfile;
let patchReply: (body: Record<string, unknown>) => Reply;

function patches(action: string) {
  return fetchMock.mock.calls
    .filter(([, init]) => init?.method === 'PATCH')
    .map(([, init]) => JSON.parse(init.body))
    .filter((b) => b.action === action);
}

// Mirrors the real route: mealSlots echoes the list back; nutritionGoal answers 400 { error } for bad values.
beforeEach(() => {
  jest.resetAllMocks();
  resetApiClient();
  profile = { ...baseProfile };
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  patchReply = (body) => (body.action === 'mealSlots' ? { status: 200, body: { mealSlots: body.mealSlots } } : { status: 200, body: { ok: true } });
  fetchMock.mockImplementation(async (_url: string, init?: { method?: string; body?: string }) => {
    const r = init?.method === 'PATCH' ? patchReply(JSON.parse(init.body!)) : { status: 200, body: profile };
    return { ok: r.status < 300, status: r.status, json: async () => r.body };
  });
});

describe('meal slots card', () => {
  it('lists the slots in order', async () => {
    await render(<ProfileScreen />);
    await screen.findByText('Breakfast');
    expect(screen.getByRole('header', { name: 'Meal Slots' })).toBeTruthy();
    expect(screen.getByText('Lunch')).toBeTruthy();
    expect(screen.getByText('Dinner')).toBeTruthy();
  });

  it('adds a slot and saves the full list', async () => {
    await render(<ProfileScreen />);
    await fireEvent.changeText(await screen.findByLabelText('New meal slot name'), '  Snack ');
    await fireEvent.press(screen.getByRole('button', { name: 'Add meal slot' }));
    await waitFor(() => expect(patches('mealSlots')).toEqual([{ action: 'mealSlots', mealSlots: ['Breakfast', 'Lunch', 'Dinner', 'Snack'] }]));
    expect(await screen.findByText('Snack')).toBeTruthy();
    expect(screen.getByLabelText('New meal slot name').props.value).toBe('');
    expect((await screen.findAllByText('Saved ✓')).length).toBeGreaterThan(0);
  });

  it('does not add a blank or duplicate slot', async () => {
    await render(<ProfileScreen />);
    await fireEvent.changeText(await screen.findByLabelText('New meal slot name'), 'lunch');
    await fireEvent.press(screen.getByRole('button', { name: 'Add meal slot' }));
    expect(await screen.findByText('That meal slot already exists')).toBeTruthy();
    expect(patches('mealSlots')).toEqual([]);
  });

  it('moves a slot down and up, saving the new order each time', async () => {
    await render(<ProfileScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Move Breakfast down' }));
    await waitFor(() => expect(patches('mealSlots')[0].mealSlots).toEqual(['Lunch', 'Breakfast', 'Dinner']));
    await fireEvent.press(screen.getByRole('button', { name: 'Move Dinner up' }));
    await waitFor(() => expect(patches('mealSlots')[1].mealSlots).toEqual(['Lunch', 'Dinner', 'Breakfast']));
    expect((await screen.findAllByText('Saved ✓')).length).toBeGreaterThan(0);
  });

  it('keeps a reordered list after the screen is reopened', async () => {
    const first = await render(<ProfileScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Move Dinner up' }));
    await waitFor(() => expect(patches('mealSlots')).toHaveLength(1));
    await first.unmount();
    profile = { ...baseProfile, mealSlots: patches('mealSlots')[0].mealSlots };
    await render(<ProfileScreen />);
    await screen.findByText('Dinner');
    const names = screen.getAllByTestId('meal-slot-name').map((n) => n.props.children);
    expect(names).toEqual(['Breakfast', 'Dinner', 'Lunch']);
  });

  it('disables the edge move buttons', async () => {
    await render(<ProfileScreen />);
    expect(await screen.findByRole('button', { name: 'Move Breakfast up' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Move Dinner down' })).toBeDisabled();
  });

  it('removes a slot', async () => {
    await render(<ProfileScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Remove Lunch' }));
    await waitFor(() => expect(patches('mealSlots')).toEqual([{ action: 'mealSlots', mealSlots: ['Breakfast', 'Dinner'] }]));
  });

  it('cannot remove the last remaining slot and says why', async () => {
    profile = { ...baseProfile, mealSlots: ['Breakfast'] };
    await render(<ProfileScreen />);
    const remove = await screen.findByRole('button', { name: 'Remove Breakfast' });
    expect(remove).toBeDisabled();
    await fireEvent.press(remove);
    expect(patches('mealSlots')).toEqual([]);
    expect(screen.getByText('You need at least one meal slot.')).toBeTruthy();
  });

  it('shows the server message and restores the list when a save fails', async () => {
    patchReply = () => ({ status: 400, body: { error: 'You can have at most 20 meal slots' } });
    await render(<ProfileScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Remove Lunch' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('You can have at most 20 meal slots');
    expect(screen.getByText('Lunch')).toBeTruthy();
  });
});

describe('meal slots card, failure and edge cases', () => {
  it('limits the new slot name to 50 characters, the server limit', async () => {
    await render(<ProfileScreen />);
    expect((await screen.findByLabelText('New meal slot name')).props.maxLength).toBe(50);
  });

  it('keeps the typed name when adding fails, and clears it on success only', async () => {
    patchReply = () => ({ status: 400, body: { error: 'You can have at most 20 meal slots' } });
    await render(<ProfileScreen />);
    await fireEvent.changeText(await screen.findByLabelText('New meal slot name'), 'Snack');
    await fireEvent.press(screen.getByRole('button', { name: 'Add meal slot' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('You can have at most 20 meal slots');
    expect(screen.getByLabelText('New meal slot name').props.value).toBe('Snack');
  });

  it('hides the arrow and cross glyphs from accessibility, leaving the labelled buttons', async () => {
    await render(<ProfileScreen />);
    await screen.findByText('Breakfast');
    expect(screen.queryByText('✕')).toBeNull();
    expect(screen.queryByText('↑')).toBeNull();
    expect(screen.queryByText('↓')).toBeNull();
    expect(screen.getByRole('button', { name: 'Remove Lunch' })).toBeTruthy();
  });

  it('rolls the list back when a reorder fails', async () => {
    patchReply = () => ({ status: 500, body: { error: 'Server error' } });
    await render(<ProfileScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Move Breakfast down' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getAllByTestId('meal-slot-name').map((n) => n.props.children)).toEqual(['Breakfast', 'Lunch', 'Dinner']);
  });

  describe('drag to reorder', () => {
    const ROW = 50;
    const names = () => screen.getAllByTestId('meal-slot-name').map((n) => n.props.children);
    const drag = async (slot: string, rows: number) => {
      const handle = await screen.findByTestId(`meal-slot-handle-${slot}`, { includeHiddenElements: true });
      await fireEvent(screen.getByTestId(`meal-slot-row-${slot}`), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 300, height: ROW } } });
      await fireEvent(handle, 'responderGrant', { nativeEvent: { pageY: 200 } });
      await fireEvent(handle, 'responderMove', { nativeEvent: { pageY: 200 + rows * ROW } });
      await fireEvent(handle, 'responderRelease', { nativeEvent: { pageY: 200 + rows * ROW } });
    };

    it('has a handle on every slot, hidden from screen readers (the move buttons stay)', async () => {
      await render(<ProfileScreen />);
      for (const slot of ['Breakfast', 'Lunch', 'Dinner']) {
        const handle = await screen.findByTestId(`meal-slot-handle-${slot}`, { includeHiddenElements: true });
        expect(handle.props.importantForAccessibility).toBe('no-hide-descendants');
      }
      expect(screen.getByRole('button', { name: 'Move Lunch up' })).toBeTruthy();
    });

    it('drops a slot two rows down and saves the new order once', async () => {
      await render(<ProfileScreen />);
      await drag('Breakfast', 2);
      await waitFor(() => expect(patches('mealSlots')).toEqual([{ action: 'mealSlots', mealSlots: ['Lunch', 'Dinner', 'Breakfast'] }]));
      expect(names()).toEqual(['Lunch', 'Dinner', 'Breakfast']);
    });

    it('drops a slot one row up', async () => {
      await render(<ProfileScreen />);
      await drag('Dinner', -1);
      await waitFor(() => expect(patches('mealSlots')[0].mealSlots).toEqual(['Breakfast', 'Dinner', 'Lunch']));
    });

    it('clamps a drag past the ends to the first or last place', async () => {
      await render(<ProfileScreen />);
      await drag('Lunch', 9);
      await waitFor(() => expect(patches('mealSlots')[0].mealSlots).toEqual(['Breakfast', 'Dinner', 'Lunch']));
    });

    it('saves nothing when the slot is dropped where it started', async () => {
      await render(<ProfileScreen />);
      await drag('Lunch', 0);
      expect(patches('mealSlots')).toEqual([]);
      expect(names()).toEqual(['Breakfast', 'Lunch', 'Dinner']);
    });

    it('rolls the list back and shows the error when a drag save fails', async () => {
      patchReply = () => ({ status: 500, body: { error: 'Server error' } });
      await render(<ProfileScreen />);
      await drag('Breakfast', 1);
      expect(await screen.findByRole('alert')).toBeTruthy();
      expect(names()).toEqual(['Breakfast', 'Lunch', 'Dinner']);
    });

    it('snaps back and saves nothing when the drag is cancelled', async () => {
      await render(<ProfileScreen />);
      const handle = await screen.findByTestId('meal-slot-handle-Breakfast', { includeHiddenElements: true });
      await fireEvent(handle, 'responderGrant', { nativeEvent: { pageY: 200 } });
      await fireEvent(handle, 'responderMove', { nativeEvent: { pageY: 200 + 2 * ROW } });
      await fireEvent(handle, 'responderTerminate', { nativeEvent: { pageY: 200 + 2 * ROW } });
      expect(patches('mealSlots')).toEqual([]);
      expect(names()).toEqual(['Breakfast', 'Lunch', 'Dinner']);
      expect(screen.getByTestId('meal-slot-row-Breakfast', { includeHiddenElements: true }).props.style).toBeUndefined();
    });

    it('locks the screen scroll while a handle is held, and unlocks it on release', async () => {
      await render(<ProfileScreen />);
      const handle = await screen.findByTestId('meal-slot-handle-Breakfast', { includeHiddenElements: true });
      const scroll = () => screen.UNSAFE_getByType(require('react-native').ScrollView);
      expect(scroll().props.scrollEnabled).not.toBe(false);
      await fireEvent(handle, 'responderGrant', { nativeEvent: { pageY: 200 } });
      expect(scroll().props.scrollEnabled).toBe(false);
      await fireEvent(handle, 'responderTerminate', { nativeEvent: { pageY: 200 } });
      expect(scroll().props.scrollEnabled).not.toBe(false);
    });

    it('does not start a drag while offline', async () => {
      let emit: (s: { isConnected: boolean; isInternetReachable: boolean }) => void = () => {};
      (NetInfo.addEventListener as jest.Mock).mockImplementation((l: typeof emit) => { emit = (st) => act(() => l(st)); return jest.fn(); });
      await render(<OnlineProvider><ProfileScreen /></OnlineProvider>);
      await screen.findByText('Breakfast');
      await emit({ isConnected: false, isInternetReachable: false });
      await drag('Breakfast', 1);
      expect(patches('mealSlots')).toEqual([]);
    });

    it('keeps the last slot protected: a lone slot has nothing to drag past and its remove stays disabled', async () => {
      profile = { ...baseProfile, mealSlots: ['Breakfast'] };
      await render(<ProfileScreen />);
      await drag('Breakfast', 2);
      expect(patches('mealSlots')).toEqual([]);
      expect(screen.getByRole('button', { name: 'Remove Breakfast' })).toBeDisabled();
    });
  });

  it('applies rapid reorder taps in order and ends on the last order', async () => {
    await render(<ProfileScreen />);
    const down = await screen.findByRole('button', { name: 'Move Breakfast down' });
    await fireEvent.press(down);
    await fireEvent.press(screen.getByRole('button', { name: 'Move Breakfast down' }));
    await waitFor(() => {
      const sent = patches('mealSlots');
      expect(sent[sent.length - 1].mealSlots).toEqual(['Lunch', 'Dinner', 'Breakfast']);
    });
    expect(screen.getAllByTestId('meal-slot-name').map((n) => n.props.children)).toEqual(['Lunch', 'Dinner', 'Breakfast']);
  });
});

describe('nutrition goals card', () => {
  it('shows the saved goal with blanks for unset fields', async () => {
    await render(<ProfileScreen />);
    expect(await screen.findByLabelText('Daily calories (kcal)')).toHaveProp('value', '2000');
    expect(screen.getByLabelText('Protein (g)')).toHaveProp('value', '');
    expect(screen.getByLabelText('Carbs (g)')).toHaveProp('value', '250');
    expect(screen.getByLabelText('Fat (g)')).toHaveProp('value', '');
    expect(screen.getByLabelText('Fiber (g)')).toHaveProp('value', '30');
    expect(screen.getByText('Leave a field blank for no goal.')).toBeTruthy();
  });

  it('caps every goal field at 7 characters so a long value cannot overflow the box', async () => {
    await render(<ProfileScreen />);
    await screen.findByLabelText('Daily calories (kcal)');
    for (const label of ['Daily calories (kcal)', 'Protein (g)', 'Carbs (g)', 'Fat (g)', 'Fiber (g)']) {
      expect(screen.getByLabelText(label)).toHaveProp('maxLength', 7);
    }
  });

  it('saves numbers, sending blank fields as null', async () => {
    await render(<ProfileScreen />);
    await fireEvent.changeText(await screen.findByLabelText('Protein (g)'), '120.5');
    await fireEvent.changeText(screen.getByLabelText('Carbs (g)'), '');
    await fireEvent.press(screen.getByRole('button', { name: 'Save Nutrition Goal' }));
    await waitFor(() => expect(patches('nutritionGoal')).toEqual([
      { action: 'nutritionGoal', calories: 2000, protein: 120.5, carbs: null, fat: null, fiber: 30 },
    ]));
    expect((await screen.findAllByText('Saved ✓')).length).toBeGreaterThan(0);
  });

  it('shows the server validation message for a negative value', async () => {
    const message = 'Nutrition goal values must be non-negative numbers or blank (whole numbers for calories)';
    patchReply = () => ({ status: 400, body: { error: message } });
    await render(<ProfileScreen />);
    await fireEvent.changeText(await screen.findByLabelText('Daily calories (kcal)'), '-5');
    await fireEvent.press(screen.getByRole('button', { name: 'Save Nutrition Goal' }));
    expect(await screen.findByText(message)).toBeTruthy();
    expect(screen.queryByText('Saved ✓')).toBeNull();
  });

  it('does not send text that is not a number', async () => {
    await render(<ProfileScreen />);
    await fireEvent.changeText(await screen.findByLabelText('Fat (g)'), 'abc');
    await fireEvent.press(screen.getByRole('button', { name: 'Save Nutrition Goal' }));
    expect(await screen.findByText('Fat must be a number, or blank for no goal.')).toBeTruthy();
    expect(patches('nutritionGoal')).toEqual([]);
  });

  it('names the field in full when it is not a number', async () => {
    await render(<ProfileScreen />);
    await fireEvent.changeText(await screen.findByLabelText('Daily calories (kcal)'), 'abc');
    await fireEvent.press(screen.getByRole('button', { name: 'Save Nutrition Goal' }));
    expect(await screen.findByText('Daily calories must be a number, or blank for no goal.')).toBeTruthy();
  });

  it.each(['9'.repeat(400), 'Infinity'])('does not send a value that is not finite (%#)', async (huge) => {
    await render(<ProfileScreen />);
    await fireEvent.changeText(await screen.findByLabelText('Daily calories (kcal)'), huge);
    await fireEvent.press(screen.getByRole('button', { name: 'Save Nutrition Goal' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Daily calories must be a number, or blank for no goal.');
    expect(patches('nutritionGoal')).toEqual([]);
    expect(screen.queryByText('Saved ✓')).toBeNull();
  });

  it('disables Save Nutrition Goal while offline', async () => {
    let emit: (s: { isConnected: boolean; isInternetReachable: boolean }) => void = () => {};
    (NetInfo.addEventListener as jest.Mock).mockImplementation((l: typeof emit) => { emit = (s) => act(() => l(s)); return jest.fn(); });
    await render(<OnlineProvider><ProfileScreen /></OnlineProvider>);
    expect(await screen.findByRole('button', { name: 'Save Nutrition Goal' })).toBeEnabled();
    await emit({ isConnected: false, isInternetReachable: false });
    expect(screen.getByRole('button', { name: 'Save Nutrition Goal' })).toBeDisabled();
    await fireEvent.press(screen.getByRole('button', { name: 'Save Nutrition Goal' }));
    expect(patches('nutritionGoal')).toEqual([]);
  });
});
