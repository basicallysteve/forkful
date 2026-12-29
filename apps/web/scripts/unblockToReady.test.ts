import { describe, expect, it } from 'vitest'
import { decideUnblock, unblockComment } from './unblockToReady'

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
