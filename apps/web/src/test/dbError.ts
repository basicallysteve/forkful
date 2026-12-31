import { DrizzleQueryError } from 'drizzle-orm/errors'

/** The real shape drizzle-orm 0.45 throws: message `Failed query: <sql>\nparams: <values>`, the driver error as cause. */
export function drizzleQueryError(): DrizzleQueryError {
  return new DrizzleQueryError(
    'insert into "review_reports" ("id", "user_id", "review_id", "reason") values (default, $1, $2, $3)',
    [1, 5, 'spam'],
    Object.assign(new Error('duplicate key value violates unique constraint'), { code: '23505' }),
  )
}

/** Fails the test if a response body shows anything of the SQL, its params or the schema. */
export function expectNoLeak(body: unknown) {
  const text = JSON.stringify(body)
  for (const bad of ['Failed query', 'params', 'insert into', 'review_reports', 'user_id', 'duplicate key']) {
    if (text.includes(bad)) throw new Error(`response body leaks "${bad}": ${text}`)
  }
}
