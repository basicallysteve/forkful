/**
 * #886: when an issue closes, move every issue it was blocking from Backlog to Ready on Project 3,
 * provided ALL of that issue's blockers (GitHub's native "blocked by") are closed.
 * Run by .github/workflows/unblock-to-ready.yml. Usage: ISSUE_NUMBER=n [DRY_RUN=true] bun scripts/unblockToReady.ts
 */
const PROJECT_ID = 'PVT_kwHOAVzU784Br7BI'
const STATUS_FIELD_ID = 'PVTSSF_lAHOAVzU784Br7BIzhqLdDI'

export type Blocker = { number: number; state: 'OPEN' | 'CLOSED' }
export type Decision = { move: boolean; closedBlockers?: number[] }

/** Pure: move only an open Backlog issue that has at least one blocker and no open blocker. */
export function decideUnblock(input: { state: 'OPEN' | 'CLOSED'; status: string | null; blockedBy: Blocker[] }): Decision {
  const { state, status, blockedBy } = input
  if (state !== 'OPEN' || status !== 'Backlog' || blockedBy.length === 0) return { move: false }
  if (blockedBy.some((b) => b.state !== 'CLOSED')) return { move: false }
  return { move: true, closedBlockers: blockedBy.map((b) => b.number).sort((a, b) => a - b) }
}

export function unblockComment(closed: number[]): string {
  const refs = closed.map((n) => `#${n}`).join(', ')
  return `Unblocked: ${refs} ${closed.length === 1 ? 'is' : 'are'} closed. Moved to Ready.`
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

const BLOCKING_QUERY = `query($owner:String!,$repo:String!,$n:Int!){
  repository(owner:$owner,name:$repo){ issue(number:$n){ blocking(first:50){ pageInfo{ hasNextPage } nodes{
    id number state
    blockedBy(first:50){ pageInfo{ hasNextPage } nodes{ number state } }
    projectItems(first:10){ nodes{ id project{ id } fieldValueByName(name:"Status"){ ... on ProjectV2ItemFieldSingleSelectValue{ name } } } }
  } } } } }`

type BlockedNode = {
  id: string
  number: number
  state: 'OPEN' | 'CLOSED'
  blockedBy: { nodes: Blocker[]; pageInfo: { hasNextPage: boolean } }
  projectItems: { nodes: { id: string; project: { id: string }; fieldValueByName: { name: string } | null }[] }
}

export async function run(opts: { token: string | undefined; issueNumber: number; repo: string; dryRun: boolean; log?: (m: string) => void }) {
  const log = opts.log ?? console.log
  if (!opts.token) {
    throw new Error('PROJECT_AUTOMATION_TOKEN is not set. Add a repo secret with that name holding a token with the `project` scope (the default GITHUB_TOKEN cannot edit a user Project).')
  }
  const [owner, repo] = opts.repo.split('/')
  const gql = makeGql(opts.token)
  const data = await gql<{ repository: { issue: { blocking: { nodes: BlockedNode[]; pageInfo: { hasNextPage: boolean } } } } }>(BLOCKING_QUERY, { owner, repo, n: opts.issueNumber })
  const blocked = data.repository.issue.blocking.nodes
  if (data.repository.issue.blocking.pageInfo.hasNextPage) log('warning: more than 50 blocked issues; only the first 50 are checked')
  const field = await gql<{ node: { options: { id: string; name: string }[] } }>(
    `query($id:ID!){ node(id:$id){ ... on ProjectV2SingleSelectField{ options{ id name } } } }`, { id: STATUS_FIELD_ID })
  const ready = field.node.options.find((o) => o.name === 'Ready')
  if (!ready) throw new Error('Status field has no "Ready" option')

  for (const issue of blocked) {
    if (issue.blockedBy.pageInfo.hasNextPage) {
      log(`#${issue.number}: no change: more than 50 blockers`)
      continue
    }
    const item = issue.projectItems.nodes.find((i) => i.project.id === PROJECT_ID)
    const decision = decideUnblock({ state: issue.state, status: item?.fieldValueByName?.name ?? null, blockedBy: issue.blockedBy.nodes })
    if (!decision.move || !item) {
      log(`#${issue.number}: no change`)
      continue
    }
    const comment = unblockComment(decision.closedBlockers!)
    if (opts.dryRun) {
      log(`#${issue.number}: DRY RUN would set Status=Ready and comment "${comment}"`)
      continue
    }
    await gql(`mutation($p:ID!,$i:ID!,$f:ID!,$o:String!){ updateProjectV2ItemFieldValue(input:{projectId:$p,itemId:$i,fieldId:$f,value:{singleSelectOptionId:$o}}){ projectV2Item{ id } } }`,
      { p: PROJECT_ID, i: item.id, f: STATUS_FIELD_ID, o: ready.id })
    await gql(`mutation($s:ID!,$b:String!){ addComment(input:{subjectId:$s,body:$b}){ clientMutationId } }`, { s: issue.id, b: comment })
    log(`#${issue.number}: moved to Ready`)
  }
}

if (import.meta.main) {
  run({
    token: process.env.PROJECT_AUTOMATION_TOKEN,
    issueNumber: Number(process.env.ISSUE_NUMBER),
    repo: process.env.GITHUB_REPOSITORY ?? 'basicallysteve/forkful',
    dryRun: process.env.DRY_RUN === 'true',
  }).catch((e) => {
    console.error(e instanceof Error ? e.message : e)
    process.exit(1)
  })
}
