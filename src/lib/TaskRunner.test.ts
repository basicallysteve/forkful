import { describe, it, expect, vi } from 'vitest'
import * as Sentry from '@sentry/nextjs'
import { TaskRunner, taskRunner } from './TaskRunner'

vi.mock('@sentry/nextjs', () => ({
  startSpan: vi.fn((_opts: unknown, fn: () => unknown) => fn()),
}))

describe('TaskRunner', () => {
  it('runs a task and returns its result', async () => {
    const runner = new TaskRunner()
    const result = await runner.run(async () => 42, 'test.result')
    expect(result).toBe(42)
  })

  it('propagates errors from the task', async () => {
    const runner = new TaskRunner()
    await expect(
      runner.run(async () => { throw new Error('Task failed') }, 'test.error')
    ).rejects.toThrow('Task failed')
  })

  it('wraps the task in a db.write span named by the required name', async () => {
    const runner = new TaskRunner()
    expect(await runner.run(async () => 'ok', 'recipe.create')).toBe('ok')
    expect(Sentry.startSpan).toHaveBeenCalledWith({ name: 'recipe.create', op: 'db.write' }, expect.any(Function))
  })

  it('requires a span name at compile time', () => {
    const runner = new TaskRunner()
    // @ts-expect-error the name is required
    void runner.run(async () => 1)
  })

  it('taskRunner singleton is a TaskRunner instance', () => {
    expect(taskRunner).toBeInstanceOf(TaskRunner)
  })

  it('runs multiple tasks sequentially', async () => {
    const runner = new TaskRunner()
    const results = await Promise.all([
      runner.run(async () => 1, 'test.one'),
      runner.run(async () => 2, 'test.two'),
      runner.run(async () => 3, 'test.three'),
    ])
    expect(results).toEqual([1, 2, 3])
  })
})
