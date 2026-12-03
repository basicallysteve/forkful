import { describe, it, expect, vi, afterEach } from 'vitest'

type Handler = (request: Request) => Promise<Response>

/**
 * Shared auth contract for every cron route (#478, ADR-0031: previews share production's
 * database variables, so a missing CRON_SECRET must never let a request through).
 * `work` is the mocked job the route runs once authorized.
 */
export function describeCronAuth(name: string, getHandler: () => Handler, work: () => ReturnType<typeof vi.fn>) {
  const call = (auth?: string) =>
    getHandler()(new Request(`http://localhost/api/cron/${name}`, { headers: auth ? { authorization: auth } : {} }))
  const original = process.env.CRON_SECRET

  describe(`cron auth: ${name}`, () => {
    afterEach(() => {
      vi.unstubAllEnvs()
      if (original === undefined) delete process.env.CRON_SECRET
      else process.env.CRON_SECRET = original
    })

    it('returns 401 for Bearer undefined when CRON_SECRET is unset', async () => {
      delete process.env.CRON_SECRET
      expect((await call('Bearer undefined')).status).toBe(401)
      expect(work()).not.toHaveBeenCalled()
    })

    it('returns 401 when CRON_SECRET is empty', async () => {
      vi.stubEnv('CRON_SECRET', '')
      expect((await call('Bearer ')).status).toBe(401)
      expect((await call()).status).toBe(401)
      expect(work()).not.toHaveBeenCalled()
    })

    it('returns 401 for a wrong or missing bearer', async () => {
      vi.stubEnv('CRON_SECRET', 'shh')
      expect((await call('Bearer wrong')).status).toBe(401)
      expect((await call()).status).toBe(401)
      expect(work()).not.toHaveBeenCalled()
    })

    it('returns 200 and runs the job for the correct bearer', async () => {
      vi.stubEnv('CRON_SECRET', 'shh')
      const res = await call('Bearer shh')
      expect(res.status).toBe(200)
      expect(work()).toHaveBeenCalled()
    })
  })
}
