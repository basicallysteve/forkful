const { tokens } = require('./src/theme/tokens.generated');

// Every --fork-* variable from the web theme becomes a colour: --fork-bg -> bg-fork-bg, text-fork-bg, border-fork-bg.
// `colors` is replaced (not extended), so Tailwind's own palette (bg-white, text-neutral-600) does not exist.
const colors = Object.fromEntries(Object.keys(tokens.light).map((name) => [name, `var(--${name})`]));

/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/**/*.{ts,tsx}'],
  presets: [require('nativewind/preset')],
  theme: { colors, extend: {} },
  plugins: [],
};
