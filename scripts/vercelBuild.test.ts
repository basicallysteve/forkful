// @vitest-environment node
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const pkg = JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf8')) as { scripts: Record<string, string> }
const buildCommand = pkg.scripts['vercel-build']

let dir: string
let log: string

function stub(name: string, exitCode = 0) {
  const path = join(dir, name)
  writeFileSync(path, `#!/bin/sh\necho "${name} $*" >> "${log}"\nexit ${exitCode}\n`)
  chmodSync(path, 0o755)
}

function runBuild(vercelEnv: string | undefined) {
  const env: Record<string, string> = { PATH: `${dir}:/usr/bin:/bin` }
  if (vercelEnv !== undefined) env.VERCEL_ENV = vercelEnv
  const result = spawnSync('/bin/sh', ['-c', buildCommand], { env: env as NodeJS.ProcessEnv, encoding: 'utf8' })
  const calls = existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean) : []
  return { status: result.status, calls }
}

describe('vercel-build command', () => {
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'vercel-build-'))
    log = join(dir, 'calls.log')
    stub('bun')
    stub('next')
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it.each([['preview'], ['development'], [undefined]])('does not migrate with VERCEL_ENV=%s, and still builds', (vercelEnv) => {
    const { status, calls } = runBuild(vercelEnv)
    expect(status).toBe(0)
    expect(calls).toEqual(['next build'])
  })

  it('migrates before next build with VERCEL_ENV=production', () => {
    const { status, calls } = runBuild('production')
    expect(status).toBe(0)
    expect(calls).toEqual(['bun scripts/migrate.ts', 'next build'])
  })

  it('does not run next build when the migration fails', () => {
    stub('bun', 1)
    const { status, calls } = runBuild('production')
    expect(status).not.toBe(0)
    expect(calls).toEqual(['bun scripts/migrate.ts'])
  })
})
