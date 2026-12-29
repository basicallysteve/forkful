import { afterEach, describe, expect, it, vi } from 'vitest'
import { decideUnblock, run, unblockComment } from './unblockToReady'

const closed = (number: number) => ({ number, state: 'CLOSED' as const })
const open = (number: number) => ({ number, state: 'OPEN' as const })

describe('decideUnblock', () => {
  it('moves a Backlog issue whose only blocker is closed', () => {
    expect(decideUnblock({ state: 'OPEN', status: 'Backlog', blockedBy: [closed(1)] })).toEqual({
      move: true,
      closedBlockers: [1],
    })
  })

  it('moves when every one of several blockers is closed', () => {
    const d = decideUnblock({ state: 'OPEN', status: 'Backlog', blockedBy: [closed(2), closed(1)] })
    expect(d).toEqual({ move: true, closedBlockers: [1, 2] })
  })

  it('does not move while any blocker is still open', () => {
    const d = decideUnblock({ state: 'OPEN', status: 'Backlog', blockedBy: [closed(1), open(2)] })
    expect(d.move).toBe(false)
  })

  it.each(['Ready', 'In progress', 'In review', 'Waiting on Steve', 'Done', null])(
    'never touches an issue whose status is %s',
    (status) => {
      expect(decideUnblock({ state: 'OPEN', status, blockedBy: [closed(1)] }).move).toBe(false)
    },
  )

  it('does not move a closed issue', () => {
    expect(decideUnblock({ state: 'CLOSED', status: 'Backlog', blockedBy: [closed(1)] }).move).toBe(false)
  })

  it('does not move an issue with no blockers', () => {
    expect(decideUnblock({ state: 'OPEN', status: 'Backlog', blockedBy: [] }).move).toBe(false)
  })
})

describe('unblockComment', () => {
  it('lists the closed blockers', () => {
    expect(unblockComment([1, 2])).toBe('Unblocked: #1, #2 are closed. Moved to Ready.')
  })

  it('uses singular for one blocker', () => {
    expect(unblockComment([7])).toBe('Unblocked: #7 is closed. Moved to Ready.')
  })
})

// Fixtures follow the real GraphQL shapes requested by run() (blocking / blockedBy connections, Status options).
const PROJECT_ID = 'PVT_kwHOAVzU784Br7BI'
function blockedNode(blockedBy: { number: number; state: 'OPEN' | 'CLOSED' }[], hasNextPage = false) {
  return {
    id: 'I_1',
    number: 20,
    state: 'OPEN',
    blockedBy: { nodes: blockedBy, pageInfo: { hasNextPage } },
    projectItems: { nodes: [{ id: 'PVTI_1', project: { id: PROJECT_ID }, fieldValueByName: { name: 'Backlog' } }] },
  }
}
function stubGithub(opts: { nodes: unknown[]; hasNextPage?: boolean; options?: { id: string; name: string }[] }) {
  const bodies: string[] = []
  const fetchMock = vi.fn(async (_url: unknown, init?: { body?: string }) => {
    const body = init?.body ?? ''
    bodies.push(body)
    const { query } = JSON.parse(body) as { query: string }
    const data = query.includes('blocking(')
      ? { repository: { issue: { blocking: { nodes: opts.nodes, pageInfo: { hasNextPage: opts.hasNextPage ?? false } } } } }
      : query.includes('options')
        ? { node: { options: opts.options ?? [{ id: 'f73c990d', name: 'Ready' }] } }
        : {}
    return { ok: true, status: 200, json: async () => ({ data }) }
  })
  vi.stubGlobal('fetch', fetchMock)
  return bodies
}
const base = { token: 'tok', issueNumber: 10, repo: 'o/r' }

describe('run', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('dry run reads but never sends a mutation', async () => {
    const bodies = stubGithub({ nodes: [blockedNode([{ number: 10, state: 'CLOSED' }])] })
    const log = vi.fn()
    await run({ ...base, dryRun: true, log })
    expect(bodies.length).toBeGreaterThan(0)
    expect(bodies.some((b) => b.includes('mutation'))).toBe(false)
    expect(log).toHaveBeenCalledWith(expect.stringContaining('DRY RUN'))
  })

  it('a live run sends the move and the comment', async () => {
    const bodies = stubGithub({ nodes: [blockedNode([{ number: 10, state: 'CLOSED' }])] })
    await run({ ...base, dryRun: false, log: vi.fn() })
    expect(bodies.filter((b) => b.includes('mutation')).length).toBe(2)
  })

  it('rejects with a clear message when the token is missing', async () => {
    const bodies = stubGithub({ nodes: [] })
    await expect(run({ ...base, token: undefined, dryRun: false })).rejects.toThrow('PROJECT_AUTOMATION_TOKEN is not set')
    expect(bodies).toHaveLength(0)
  })

  it('rejects when the Status field has no Ready option', async () => {
    stubGithub({ nodes: [], options: [{ id: 'x', name: 'Backlog' }] })
    await expect(run({ ...base, dryRun: false })).rejects.toThrow('no "Ready" option')
  })

  it('takes no action when an issue has more than 50 blockers', async () => {
    const bodies = stubGithub({ nodes: [blockedNode([{ number: 10, state: 'CLOSED' }], true)] })
    const log = vi.fn()
    await run({ ...base, dryRun: false, log })
    expect(bodies.some((b) => b.includes('mutation'))).toBe(false)
    expect(log).toHaveBeenCalledWith(expect.stringContaining('more than 50'))
  })

  it('logs and still handles the first 50 when more than 50 issues are blocked', async () => {
    stubGithub({ nodes: [], hasNextPage: true })
    const log = vi.fn()
    await run({ ...base, dryRun: false, log })
    expect(log).toHaveBeenCalledWith(expect.stringContaining('more than 50 blocked issues'))
  })
})
