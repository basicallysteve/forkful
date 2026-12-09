import { render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import { ThemeProvider, themeVars } from './ThemeProvider';
import { tokens } from './tokens.generated';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const tailwindConfig = require('../../tailwind.config');

describe('tailwind config', () => {
  it('exposes every token as a fork-* colour backed by its CSS variable', () => {
    const colors = tailwindConfig.theme.colors;
    expect(colors['fork-bg']).toBe('var(--fork-bg)');
    expect(colors['fork-text']).toBe('var(--fork-text)');
    expect(Object.keys(colors).sort()).toEqual(Object.keys(tokens.light).sort());
  });
});

describe('themeVars', () => {
  it('gives light and dark different values for the same variable', () => {
    expect(themeVars.light['--fork-bg']).toBe(tokens.light['fork-bg']);
    expect(themeVars.dark['--fork-bg']).toBe(tokens.dark['fork-bg']);
    expect(themeVars.light['--fork-bg']).not.toBe(themeVars.dark['--fork-bg']);
  });
});

describe('ThemeProvider', () => {
  it('renders its children', async () => {
    await render(
      <ThemeProvider>
        <Text>inside</Text>
      </ThemeProvider>,
    );
    expect(screen.getByText('inside')).toBeTruthy();
  });
});
