import { RuleTester } from 'eslint'
import tseslint from 'typescript-eslint'
// @ts-expect-error plain JS module without types
import rule from './eslint.submitGuardRule.js'

const tester = new RuleTester({
  languageOptions: {
    parser: tseslint.parser,
    parserOptions: { ecmaFeatures: { jsx: true } },
  },
})

const IMPORT = `import { useSubmitGuard } from '@/hooks/useSubmitGuard'\n`
const withHook = (jsx: string) =>
  `${IMPORT}export function A() { const g = useSubmitGuard(); return ${jsx} }`
const withoutHook = (jsx: string) => `export function A() { return ${jsx} }`

const baseline = ['src/views/Login/Login.tsx']
const opts = [{ baseline }]

tester.run('submit-guard', rule, {
  valid: [
    { code: withHook('<form onSubmit={() => g.tryStart()} />'), filename: 'src/views/New/New.tsx', options: opts },
    { code: withHook('<button type="submit">Save</button>'), filename: 'src/views/New/New.tsx', options: opts },
    { code: withoutHook('<div onClick={() => {}} />'), filename: 'src/views/New/New.tsx', options: opts },
    { code: withoutHook('<button type="button">x</button>'), filename: 'src/views/New/New.tsx', options: opts },
    // A baselined file may keep its form without the hook.
    { code: withoutHook('<form onSubmit={() => {}} />'), filename: '/repo/apps/web/src/views/Login/Login.tsx', options: opts },
  ],
  invalid: [
    { code: withoutHook('<form />'), filename: 'src/views/New/New.tsx', options: opts, errors: [{ messageId: 'missingGuard' }] },
    { code: withoutHook('<div onSubmit={() => {}} />'), filename: 'src/views/New/New.tsx', options: opts, errors: [{ messageId: 'missingGuard' }] },
    { code: withoutHook('<button type="submit">Save</button>'), filename: 'src/views/New/New.tsx', options: opts, errors: [{ messageId: 'missingGuard' }] },
    // Importing the hook without calling it is not using it.
    { code: `${IMPORT}export function A() { return <form /> }`, filename: 'src/views/New/New.tsx', options: opts, errors: [{ messageId: 'missingGuard' }] },
    // A baselined file that now uses the hook must come off the list.
    { code: withHook('<form onSubmit={() => g.tryStart()} />'), filename: '/repo/apps/web/src/views/Login/Login.tsx', options: opts, errors: [{ messageId: 'staleBaseline' }] },
  ],
})
