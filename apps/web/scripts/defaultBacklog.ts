// Stub so the failing tests assert behavior; the implementation follows in the next commit.
export type StatusItem = { id: string; label: string; status: string | null }
export type BacklogDecision = { addToProject: boolean; setBacklog: boolean }
export function decideBacklog(_input: { inProject: boolean; status: string | null }): BacklogDecision {
  return { addToProject: false, setBacklog: false }
}
export function findEmptyStatusItems(_items: StatusItem[]): StatusItem[] {
  return []
}
export async function run(_opts: {
  token: string | undefined
  issueNumber?: number
  backfill?: boolean
  repo: string
  dryRun: boolean
  log?: (m: string) => void
}): Promise<void> {}
