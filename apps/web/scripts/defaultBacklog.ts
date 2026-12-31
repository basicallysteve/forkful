/**
 * #938: give every issue on Project 3 a Status of Backlog when it has none.
 * Run by .github/workflows/default-backlog-status.yml.
 *   single issue: ISSUE_NUMBER=n [DRY_RUN=true] bun scripts/defaultBacklog.ts
 *   backfill:     BACKFILL=true [DRY_RUN=true] bun scripts/defaultBacklog.ts
 * Backfill: closed issues and merged PRs with an empty Status become Done, the rest Backlog (Steve, 2026-12-31).
 * Only an empty Status is ever written; an existing Status, Sprint and Size are never touched.
 */
const PROJECT_ID = 'PVT_kwHOAVzU784Br7BI'
const STATUS_FIELD_ID = 'PVTSSF_lAHOAVzU784Br7BIzhqLdDI'

export type ItemState = 'OPEN' | 'CLOSED' | 'MERGED' | null // null: a draft, treated as open
export type StatusItem = { id: string; label: string; status: string | null; state: ItemState }
export type Target = 'Backlog' | 'Done'
export type BacklogDecision = { addToProject: boolean; setBacklog: boolean }

/** Pure: add when absent from the project; set Backlog only when the Status is empty. */
export function decideBacklog(input: { inProject: boolean; status: string | null }): BacklogDecision {
  return { addToProject: !input.inProject, setBacklog: !input.status }
}

/** Pure: the items whose Status is empty, in order, with the Status to give them (closed or merged => Done, else Backlog). */
export function findEmptyStatusItems(items: StatusItem[]): (StatusItem & { target: Target })[] {
  return items.filter((i) => !i.status).map((i) => ({ ...i, target: i.state === 'CLOSED' || i.state === 'MERGED' ? 'Done' : 'Backlog' }))
}

type Gql = <T>(query: string, variables: Record<string, unknown>) => Promise<T>

function makeGql(token: string): Gql {
  return async (query, variables) => {
    const res = await fetch('https://api.github.com/graphql', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, variables }),
    })
    const json = (await res.json()) as { data?: unknown; errors?: { message: string }[] }
    if (!res.ok || json.errors) throw new Error(`GitHub GraphQL failed: ${JSON.stringify(json.errors ?? res.status)}`)
    return json.data as never
  }
}

const STATUS_VALUE = `fieldValueByName(name:"Status"){ ... on ProjectV2ItemFieldSingleSelectValue{ name } }`
const ISSUE_QUERY = `query($owner:String!,$repo:String!,$n:Int!){
  repository(owner:$owner,name:$repo){ issue(number:$n){ id projectItems(first:20){ nodes{ id project{ id } ${STATUS_VALUE} } } } } }`
const ITEMS_QUERY = `query($id:ID!,$after:String){
  node(id:$id){ ... on ProjectV2{ items(first:100,after:$after){ pageInfo{ hasNextPage endCursor } nodes{
    id content{ ... on Issue{ number state } ... on PullRequest{ number state } ... on DraftIssue{ title } } ${STATUS_VALUE}
  } } } } }`
const ADD_MUTATION = `mutation($p:ID!,$c:ID!){ addProjectV2ItemById(input:{projectId:$p,contentId:$c}){ item{ id } } }`
const SET_MUTATION = `mutation($p:ID!,$i:ID!,$f:ID!,$o:String!){ updateProjectV2ItemFieldValue(input:{projectId:$p,itemId:$i,fieldId:$f,value:{singleSelectOptionId:$o}}){ projectV2Item{ id } } }`

type ItemNode = {
  id: string
  content: { number?: number; title?: string; state?: 'OPEN' | 'CLOSED' | 'MERGED' } | null
  fieldValueByName: { name: string } | null
}

export async function run(opts: {
  token: string | undefined
  issueNumber?: number
  backfill?: boolean
  repo: string
  dryRun: boolean
  log?: (m: string) => void
}) {
  const log = opts.log ?? console.log
  if (!opts.token) {
    throw new Error('PROJECT_AUTOMATION_TOKEN is not set. Add a repo secret with that name holding a token with the `project` scope (the default GITHUB_TOKEN cannot edit a user Project).')
  }
  if (!opts.backfill && !opts.issueNumber) throw new Error('Give an issue number, or set backfill to true.')
  const gql = makeGql(opts.token)
  const field = await gql<{ node: { options: { id: string; name: string }[] } }>(
    `query($id:ID!){ node(id:$id){ ... on ProjectV2SingleSelectField{ options{ id name } } } }`, { id: STATUS_FIELD_ID })
  const backlog = field.node.options.find((o) => o.name === 'Backlog')
  if (!backlog) throw new Error('Status field has no "Backlog" option')
  const done = field.node.options.find((o) => o.name === 'Done')
  if (!done) throw new Error('Status field has no "Done" option')
  const setOption = (itemId: string, optionId: string) => gql(SET_MUTATION, { p: PROJECT_ID, i: itemId, f: STATUS_FIELD_ID, o: optionId })
  const setBacklog = (itemId: string) => setOption(itemId, backlog.id)

  if (opts.backfill) {
    const items: StatusItem[] = []
    let after: string | null = null
    for (;;) {
      const page: { node: { items: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: ItemNode[] } } } = await gql(ITEMS_QUERY, { id: PROJECT_ID, after })
      for (const n of page.node.items.nodes) {
        const label = n.content?.number ? `#${n.content.number}` : `draft "${n.content?.title ?? n.id}"`
        items.push({ id: n.id, label, status: n.fieldValueByName?.name ?? null, state: n.content?.state ?? null })
      }
      if (!page.node.items.pageInfo.hasNextPage) break
      after = page.node.items.pageInfo.endCursor
    }
    const empty = findEmptyStatusItems(items)
    for (const item of empty) {
      if (opts.dryRun) {
        log(`${item.label}: DRY RUN would set Status=${item.target}`)
        continue
      }
      await setOption(item.id, item.target === 'Done' ? done.id : backlog.id)
      log(`${item.label}: set Status=${item.target}`)
    }
    const toDone = empty.filter((i) => i.target === 'Done').length
    log(`${items.length} items checked, ${empty.length} with an empty Status: ${empty.length - toDone} to Backlog, ${toDone} to Done${opts.dryRun ? ' (dry run, nothing written)' : ''}`)
    return
  }

  const [owner, repo] = opts.repo.split('/')
  const data = await gql<{ repository: { issue: { id: string; projectItems: { nodes: { id: string; project: { id: string }; fieldValueByName: { name: string } | null }[] } } } }>(
    ISSUE_QUERY, { owner, repo, n: opts.issueNumber })
  const issue = data.repository.issue
  const item = issue.projectItems.nodes.find((i) => i.project.id === PROJECT_ID)
  const decision = decideBacklog({ inProject: !!item, status: item?.fieldValueByName?.name ?? null })
  const label = `#${opts.issueNumber}`
  if (!decision.addToProject && !decision.setBacklog) {
    log(`${label}: no change`)
    return
  }
  if (opts.dryRun) {
    log(`${label}: DRY RUN would ${decision.addToProject ? 'add to the project and ' : ''}set Status=Backlog`)
    return
  }
  let itemId = item?.id
  if (decision.addToProject) {
    const added = await gql<{ addProjectV2ItemById: { item: { id: string } } }>(ADD_MUTATION, { p: PROJECT_ID, c: issue.id })
    itemId = added.addProjectV2ItemById.item.id
  }
  await setBacklog(itemId!)
  log(`${label}: set Status=Backlog`)
}

if (import.meta.main) {
  run({
    token: process.env.PROJECT_AUTOMATION_TOKEN,
    issueNumber: process.env.ISSUE_NUMBER ? Number(process.env.ISSUE_NUMBER) : undefined,
    backfill: process.env.BACKFILL === 'true',
    repo: process.env.GITHUB_REPOSITORY ?? 'basicallysteve/forkful',
    dryRun: process.env.DRY_RUN === 'true',
  }).catch((e) => {
    console.error(e instanceof Error ? e.message : e)
    process.exit(1)
  })
}
