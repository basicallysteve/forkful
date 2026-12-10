// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

// lib/usda.ts and lib/ai.ts are `server-only` (#649). Vitest stubs that package, so it can't see
// whether the bun CLI scripts still start. Bun needs `--conditions=react-server` to resolve
// `server-only` to its empty module.
const root = resolve(__dirname, '..')
const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as { scripts: Record<string, string> }

// Scripts that import lib/usda or lib/ai (directly or through productFoodLinker).
const AFFECTED = ['link-product-foods.ts', 'normalize-usda-food-names.ts', 'backfill-usda-density.ts']

describe('bun scripts that import server-only modules', () => {
  const scripts = Object.entries(pkg.scripts).filter(([, cmd]) => AFFECTED.some(f => cmd.includes(`scripts/${f}`)))

  it('finds the package.json scripts that run them', () => {
    expect(scripts.map(([name]) => name).sort()).toEqual(['link:product-foods', 'link:product-foods:prod', 'normalize:usda-names'])
  })

  it.each(scripts)('%s runs bun with --conditions=react-server', (_name, cmd) => {
    expect(cmd).toContain('--conditions=react-server')
  })

  // Imports only the library modules (never a script main body, which would touch the DB).
  const importModules = `await import('@/lib/usda'); await import('@/lib/ai'); await import('./scripts/productFoodLinker')`
  const run = (args: string[]) =>
    spawnSync('bun', [...args, '-e', importModules], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, USDA_API_KEY: '', ANTHROPIC_API_KEY: '' },
    })

  it('imports cleanly under --conditions=react-server', () => {
    const r = run(['--conditions=react-server'])
    expect(r.stderr).not.toContain('server-only')
    expect(r.status).toBe(0)
  })

  it('still refuses to import without the condition (the guard works)', () => {
    const r = run([])
    expect(r.stderr).toContain('Server Component')
    expect(r.status).not.toBe(0)
  })
})
