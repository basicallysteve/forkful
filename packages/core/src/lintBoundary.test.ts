import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { ESLint } from 'eslint'

// Proves the portable-core lint boundary (#652, ADR-0039) is enforced for packages/core,
// the same way #493 enforced it for the old src folders.
const coreRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

async function lint(code: string, file = 'src/utils/boundaryFixture.ts') {
  const eslint = new ESLint({ cwd: coreRoot })
  const [result] = await eslint.lintText(code, { filePath: path.join(coreRoot, file) })
  return result.messages.map(m => `${m.ruleId}: ${m.message}`).join('\n')
}

describe('packages/core lint boundary', () => {
  it('rejects next/navigation', async () => {
    const messages = await lint("import { useRouter } from 'next/navigation'\nexport const r = useRouter\n")
    expect(messages).toContain('no-restricted-imports')
    expect(messages).toContain('Next.js')
  })

  it('rejects @/db', async () => {
    const messages = await lint("import { db } from '@/db'\nexport const d = db\n")
    expect(messages).toContain('no-restricted-imports')
    expect(messages).toContain('database')
  })

  it('rejects window in stores', async () => {
    const messages = await lint('export const w = window.location\n', 'src/stores/boundaryFixture.ts')
    expect(messages).toContain('no-restricted-globals')
  })

  it('accepts portable imports', async () => {
    const messages = await lint("import { create } from 'zustand'\nexport const s = create\n")
    expect(messages).toBe('')
  })
})
