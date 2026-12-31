import { afterEach, describe, expect, it, vi } from 'vitest'
import { decideBacklog, findEmptyStatusItems, run } from './defaultBacklog'

describe('decideBacklog', () => {
  it('adds an issue that is not on the project and sets Backlog', () => {
    expect(decideBacklog({ inProject: false, status: null })).toEqual({ addToProject: true, setBacklog: true })
  })

  it('sets Backlog on an item already on the project with an empty Status', () => {
    expect(decideBacklog({ inProject: true, status: null })).toEqual({ addToProject: false, setBacklog: true })
  })

  it('treats a blank Status string as empty', () => {
    expect(decideBacklog({ inProject: true, status: '' }).setBacklog).toBe(true)
  })

  it.each(['Backlog', 'Ready', 'In progress', 'In review', 'Waiting on Steve', 'Done'])(
    'never overwrites an existing Status (%s)',
    (status) => {
      expect(decideBacklog({ inProject: true, status })).toEqual({ addToProject: false, setBacklog: false })
    },
  )
})

describe('findEmptyStatusItems', () => {
  const it0 = (id: string, status: string | null, state: 'OPEN' | 'CLOSED' | 'MERGED' | null) => ({ id, label: id, status, state })

  it('keeps only items with no Status, in order', () => {
    const items = [it0('a', 'Done', 'OPEN'), it0('b', null, 'OPEN'), it0('c', 'Backlog', 'OPEN'), it0('d', null, 'OPEN')]
    expect(findEmptyStatusItems(items).map((i) => i.id)).toEqual(['b', 'd'])
  })

  it('returns nothing when every item has a Status', () => {
    expect(findEmptyStatusItems([it0('a', 'Ready', 'CLOSED')])).toEqual([])
  })

  it('sends an open issue with an empty Status to Backlog', () => {
    expect(findEmptyStatusItems([it0('a', null, 'OPEN')])[0].target).toBe('Backlog')
  })

  it('sends a closed issue with an empty Status to Done', () => {
    expect(findEmptyStatusItems([it0('a', null, 'CLOSED')])[0].target).toBe('Done')
  })

  it('sends a merged PR with an empty Status to Done', () => {
    expect(findEmptyStatusItems([it0('a', null, 'MERGED')])[0].target).toBe('Done')
  })

  it('treats a draft (no state) as open and sends it to Backlog', () => {
    expect(findEmptyStatusItems([it0('a', null, null)])[0].target).toBe('Backlog')
  })

  it.each(['OPEN', 'CLOSED', 'MERGED'] as const)('never touches an existing Status on a %s item', (state) => {
    expect(findEmptyStatusItems([it0('a', 'Ready', state)])).toEqual([])
  })
})

// Fixtures follow the GraphQL shapes requested by run() (repository.issue, project items connection, Status options).
const PROJECT_ID = 'PVT_kwHOAVzU784Br7BI'
const OPTIONS = [
  { id: '2f80129c', name: 'Backlog' },
  { id: 'f73c990d', name: 'Ready' },
  { id: '0950f690', name: 'Done' },
]
type ProjectItem = { id: string; project?: { id: string }; fieldValueByName: { name: string } | null; content?: { number: number; state?: 'OPEN' | 'CLOSED' | 'MERGED' } }
function stubGithub(opts: {
  issueItems?: ProjectItem[] // project items of the issue (single mode)
  pages?: ProjectItem[][] // backfill pages
  options?: { id: string; name: string }[]
}) {
  const bodies: { query: string; variables: Record<string, unknown> }[] = []
  const fetchMock = vi.fn(async (_url: unknown, init?: { body?: string }) => {
    const body = JSON.parse(init?.body ?? '{}') as { query: string; variables: Record<string, unknown> }
    bodies.push(body)
    const q = body.query
    let data: unknown = {}
    if (q.includes('mutation') && q.includes('addProjectV2ItemById')) data = { addProjectV2ItemById: { item: { id: 'PVTI_new' } } }
    else if (q.includes('mutation')) data = {}
    else if (q.includes('options')) data = { node: { options: opts.options ?? OPTIONS } }
    else if (q.includes('issue(number')) data = { repository: { issue: { id: 'I_1', projectItems: { nodes: opts.issueItems ?? [] } } } }
    else if (q.includes('items(')) {
      const pages = opts.pages ?? [[]]
      const idx = body.variables.after ? Number(String(body.variables.after).replace('c', '')) : 0
      data = {
        node: {
          items: {
            pageInfo: { hasNextPage: idx < pages.length - 1, endCursor: `c${idx + 1}` },
            nodes: pages[idx],
          },
        },
      }
    }
    return { ok: true, status: 200, json: async () => ({ data }) }
  })
  vi.stubGlobal('fetch', fetchMock)
  return bodies
}
const mutations = <T extends { query: string }>(bodies: T[]) => bodies.filter((b) => b.query.includes('mutation'))
const base = { token: 'tok', repo: 'o/r' }

describe('run (single issue)', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('adds a new issue to the project and sets Backlog', async () => {
    const bodies = stubGithub({ issueItems: [] })
    await run({ ...base, issueNumber: 5, dryRun: false, log: vi.fn() })
    const m = mutations(bodies)
    expect(m.map((b) => (b.query.includes('addProjectV2ItemById') ? 'add' : 'set'))).toEqual(['add', 'set'])
    expect(m[1].variables).toMatchObject({ i: 'PVTI_new', o: '2f80129c' })
  })

  it('sets Backlog without re-adding when the item exists with an empty Status', async () => {
    const bodies = stubGithub({ issueItems: [{ id: 'PVTI_1', project: { id: PROJECT_ID }, fieldValueByName: null }] })
    await run({ ...base, issueNumber: 5, dryRun: false, log: vi.fn() })
    const m = mutations(bodies)
    expect(m).toHaveLength(1)
    expect(m[0].variables).toMatchObject({ i: 'PVTI_1', o: '2f80129c' })
  })

  it('writes nothing when a Status is already set (idempotent re-run)', async () => {
    const bodies = stubGithub({ issueItems: [{ id: 'PVTI_1', project: { id: PROJECT_ID }, fieldValueByName: { name: 'Ready' } }] })
    await run({ ...base, issueNumber: 5, dryRun: false, log: vi.fn() })
    expect(mutations(bodies)).toHaveLength(0)
  })

  it('ignores items that belong to a different project', async () => {
    const bodies = stubGithub({ issueItems: [{ id: 'PVTI_x', project: { id: 'PVT_other' }, fieldValueByName: { name: 'Done' } }] })
    await run({ ...base, issueNumber: 5, dryRun: false, log: vi.fn() })
    expect(mutations(bodies).map((b) => (b.query.includes('addProjectV2ItemById') ? 'add' : 'set'))).toEqual(['add', 'set'])
  })

  it('dry run reads but never sends a mutation', async () => {
    const bodies = stubGithub({ issueItems: [] })
    const log = vi.fn()
    await run({ ...base, issueNumber: 5, dryRun: true, log })
    expect(bodies.length).toBeGreaterThan(0)
    expect(mutations(bodies)).toHaveLength(0)
    expect(log).toHaveBeenCalledWith(expect.stringContaining('DRY RUN'))
  })

  it('rejects with a clear message when the token is missing, without any request', async () => {
    const bodies = stubGithub({})
    await expect(run({ ...base, token: undefined, issueNumber: 5, dryRun: false })).rejects.toThrow('PROJECT_AUTOMATION_TOKEN is not set')
    expect(bodies).toHaveLength(0)
  })

  it('rejects when the Status field has no Backlog option', async () => {
    stubGithub({ options: [{ id: 'x', name: 'Ready' }] })
    await expect(run({ ...base, issueNumber: 5, dryRun: false })).rejects.toThrow('no "Backlog" option')
  })

  it('rejects when neither an issue number nor backfill is given', async () => {
    stubGithub({})
    await expect(run({ ...base, dryRun: true })).rejects.toThrow('issue number')
  })
})

describe('run (backfill)', () => {
  afterEach(() => vi.unstubAllGlobals())
  const item = (id: string, status: string | null, number = 1, state: 'OPEN' | 'CLOSED' | 'MERGED' = 'OPEN'): ProjectItem => ({
    id,
    fieldValueByName: status ? { name: status } : null,
    content: { number, state },
  })

  it('pages through every page and lists empty-Status items with their target and totals in a dry run', async () => {
    const bodies = stubGithub({
      pages: [[item('a', null, 1), item('b', 'Done', 2), item('e', null, 5, 'CLOSED')], [item('c', null, 3, 'MERGED')], [item('d', 'Ready', 4)]],
    })
    const log = vi.fn()
    await run({ ...base, backfill: true, dryRun: true, log })
    expect(bodies.filter((b) => b.query.includes('items(')).length).toBe(3)
    expect(mutations(bodies)).toHaveLength(0)
    const lines = log.mock.calls.map((c) => String(c[0]))
    expect(lines).toContain('#1: DRY RUN would set Status=Backlog')
    expect(lines).toContain('#5: DRY RUN would set Status=Done')
    expect(lines).toContain('#3: DRY RUN would set Status=Done')
    expect(lines.some((l) => l.startsWith('#2:'))).toBe(false)
    expect(lines).toContain('5 items checked, 3 with an empty Status: 1 to Backlog, 2 to Done (dry run, nothing written)')
  })

  it('a live backfill sets Backlog on open and Done on closed items, only where Status is empty', async () => {
    const bodies = stubGithub({ pages: [[item('a', null), item('b', 'Done'), item('x', null, 9, 'CLOSED')], [item('c', null, 3, 'MERGED')]] })
    await run({ ...base, backfill: true, dryRun: false, log: vi.fn() })
    const m = mutations(bodies)
    expect(m.map((b) => [b.variables.i, b.variables.o])).toEqual([
      ['a', '2f80129c'],
      ['x', '0950f690'],
      ['c', '0950f690'],
    ])
  })

  it('rejects when the Status field has no Done option', async () => {
    stubGithub({ options: [{ id: '2f80129c', name: 'Backlog' }], pages: [[]] })
    await expect(run({ ...base, backfill: true, dryRun: true })).rejects.toThrow('no "Done" option')
  })
})
