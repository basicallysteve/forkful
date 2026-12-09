/** Pure helpers for scripts/iosQa.ts (the Maestro iOS QA wrapper). No I/O, so they are unit tested. */

export type Credentials = { username: string; password: string };

/** Reads the dev test account file. Error messages never include the file's contents. */
export function parseCredentials(json: string): Credentials {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    throw new Error('Test account file is not valid JSON');
  }
  const { username, password } = (data ?? {}) as Record<string, unknown>;
  if (typeof username !== 'string' || !username || typeof password !== 'string' || !password) {
    throw new Error('Test account file needs a username and password');
  }
  return { username, password };
}

/**
 * Maestro exposes process env vars prefixed MAESTRO_ to flows (as ${MAESTRO_USERNAME}), so secrets
 * never appear in the command line (`ps`) the way `-e KEY=VALUE` would.
 */
export function buildMaestroEnv(
  creds: Credentials,
  extra: Record<string, string>,
  base: Record<string, string | undefined>,
): Record<string, string | undefined> {
  const prefixed = Object.fromEntries(Object.entries(extra).map(([k, v]) => [`MAESTRO_${k}`, v]));
  return {
    ...base,
    ...prefixed,
    MAESTRO_USERNAME: creds.username,
    MAESTRO_PASSWORD: creds.password,
    MAESTRO_CLI_NO_ANALYTICS: '1',
    MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED: 'true',
  };
}

export function expoGoUrl(metroPort: number): string {
  if (!Number.isInteger(metroPort) || metroPort < 1 || metroPort > 65535) {
    throw new Error(`Invalid Metro port: ${metroPort}`);
  }
  return `exp://localhost:${metroPort}`;
}

export function redact(text: string, secrets: string[]): string {
  return secrets.filter(Boolean).reduce((out, s) => out.split(s).join('***'), text);
}
