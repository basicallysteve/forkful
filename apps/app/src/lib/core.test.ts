import type { Food } from '@forkful/core/types/Food';

describe('@forkful/core', () => {
  it('resolves from the app', () => {
    const food: Pick<Food, 'name'> = { name: 'Oats' };
    expect(food.name).toBe('Oats');
  });
});
