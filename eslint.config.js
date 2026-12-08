import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  // Match these anywhere in the tree, not just at the repo root: agent isolation runs leave full repo
  // copies (each with their own build output) under .claude/worktrees, and those must not be linted.
  globalIgnores(['**/dist/**', '**/.next/**', '.claude/**']),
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
  // Portable core (#493, ADR-0016): these folders are the shared-package candidates for the Expo app (#344),
  // so they may only import portable code. Server, Next.js, DOM and UI imports are banned here.
  {
    files: ['src/{utils,types,stores,lib/api}/**/*.{ts,tsx}'],
    ignores: ['**/*.test.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['next', 'next/*', 'next-auth', 'next-auth/*'], message: 'Not portable: Next.js stays out of the portable core.' },
            { group: ['react-dom', 'react-dom/*', 'primereact', 'primereact/*'], message: 'Not portable: no DOM or PrimeReact UI in the portable core.' },
            { group: ['@sentry/nextjs', 'server-only'], message: 'Not portable: server or Next.js only.' },
            { group: ['@/db', '@/db/*'], message: 'Not portable: the database is server-only.' },
            { group: ['@/lib/*', '!@/lib/api', '!@/lib/api/*'], message: 'Not portable: only @/lib/api is client-safe; other @/lib modules are server code.' },
            { group: ['@/views/*', '@/components/*'], message: 'Not portable: UI belongs outside the portable core.' },
            { group: ['*.scss'], message: 'Not portable: no stylesheets in the portable core.' },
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
  // Known exceptions found when the boundary above was added (#648). Each is a TODO, not a pattern to copy.
  {
    // TODO: stale duplicate of src/lib/TaskRunner.ts that imports the db; only its own test uses it. Delete or move to src/lib.
    files: ['src/utils/TaskRunner.ts'],
    rules: { 'no-restricted-imports': 'off' },
  },
  {
    // TODO: reads window.location for the login redirect; take the search string as a parameter so it is portable.
    files: ['src/utils/callbackUrl.ts'],
    rules: { 'no-restricted-globals': 'off' },
  },
])
