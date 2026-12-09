import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

// packages/core is the code shared with the Expo app (#344, ADR-0039; boundary first added in #493), so it may
// only import portable code. Server, Next.js, DOM and UI imports are banned here. Core never uses the `@/`
// alias (that is apps/web's); use relative paths.
export default defineConfig([
  globalIgnores(['**/dist/**', '**/node_modules/**']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
    ],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['**/*.test.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['next', 'next/**', 'next-auth', 'next-auth/**'], message: 'Not portable: Next.js stays out of the portable core.' },
            { group: ['react-dom', 'react-dom/**', 'primereact', 'primereact/**'], message: 'Not portable: no DOM or PrimeReact UI in the portable core.' },
            { group: ['@sentry/nextjs', 'server-only'], message: 'Not portable: server or Next.js only.' },
            { group: ['@/db', '@/db/**'], message: 'Not portable: the database is server-only.' },
            { group: ['@/**'], message: 'Not portable: core does not use the apps/web "@/" alias; use relative paths.' },
            { group: ['**/*.scss'], message: 'Not portable: no stylesheets in the portable core.' },
          ],
        },
      ],
      'no-restricted-globals': [
        'error',
        { name: 'window', message: 'Not portable: no DOM globals in the portable core.' },
        { name: 'document', message: 'Not portable: no DOM globals in the portable core.' },
        { name: 'localStorage', message: 'Not portable: no DOM globals in the portable core.' },
      ],
    },
  },
  // Known exception found when the boundary was added (#648). A TODO, not a pattern to copy.
  {
    // TODO: reads window.location for the login redirect; take the search string as a parameter so it is portable.
    files: ['src/utils/callbackUrl.ts'],
    rules: { 'no-restricted-globals': 'off' },
  },
])
