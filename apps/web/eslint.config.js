import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'
import submitGuardRule from './eslint.submitGuardRule.js'
import submitGuardBaseline from './eslint.submitGuardBaseline.js'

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
  // Client code reaches the server only through API routes (ADR-0016, #649).
  {
    files: ['src/components/**/*.{ts,tsx}', 'src/views/**/*.{ts,tsx}'],
    ignores: ['**/*.test.{ts,tsx}'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{
          group: ['@/lib/usda', '@/lib/pantry', '@/lib/openFoodFacts', '@/lib/ai'],
          message: 'Server-only modules: call the API through @forkful/core/lib/api/* instead.',
        }],
      }],
    },
  },
  // A form must use useSubmitGuard (#887); files that predate the rule are on a shrinking baseline.
  {
    files: ['src/**/*.tsx'],
    ignores: ['**/*.test.tsx'],
    plugins: { local: { rules: { 'submit-guard': submitGuardRule } } },
    rules: { 'local/submit-guard': ['error', { baseline: submitGuardBaseline }] },
  },
  // The portable-code boundary (#493) now lives in packages/core/eslint.config.js (#652).
])
