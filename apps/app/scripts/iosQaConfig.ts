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

/** Every form a password can take in Maestro output: raw, JSON-escaped, URL-encoded, \uXXXX-escaped. */
export function secretForms(secret: string): string[] {
  const json = JSON.stringify(secret).slice(1, -1);
  const unicode = json.replace(/[^\x20-\x7e]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
  return [...new Set([secret, json, encodeURIComponent(secret), unicode])];
}

/**
 * Cleanup that runs once however many times it is called (finally plus a signal handler):
 * redact the output first, then stop the child processes, even when redaction throws.
 */
export function createCleanup(steps: { redact: () => Promise<void>; stop: () => Promise<void> }): () => Promise<void> {
  let running: Promise<void> | undefined;
  return () => {
    running ??= (async () => {
      try {
        await steps.redact();
      } finally {
        await steps.stop();
      }
    })();
    return running;
  };
}

/** Expo Go's bundle id; it is terminated before each run so `openLink` loads a fresh JS bundle. */
export const EXPO_GO_BUNDLE_ID = 'host.exp.Exponent';

/** Checks the simctl recorder a moment after it starts. Returns a message when video will not be written. */
export function recorderProblem(state: { exited: boolean; stderr: string }): string | undefined {
  const already = /already in progress/i.test(state.stderr);
  if (!state.exited && !already) return undefined;
  const detail = state.stderr.trim() || (already ? 'A recording is already in progress' : 'it exited early');
  return `recorder failed: ${detail}; reboot the Simulator and try again`;
}

/** Checks the finished recording. `size` is the file size in bytes, or undefined when the file is missing. */
export function videoProblem(size: number | undefined): string | undefined {
  if (size === undefined) return 'video.mp4 is missing: the recorder wrote nothing';
  if (size === 0) return 'video.mp4 is empty: the recorder wrote nothing';
  return undefined;
}

/**
 * simctl calls that keep the Simulator's soft keyboard usable (#794). Headless Simulators (no
 * Simulator.app) draw the soft keyboard, but the first-run "Slide to Type" sheet covers it until it is
 * dismissed, and a remembered hardware keyboard shrinks it to the Prev/Next/Done bar.
 */
export function softKeyboardCommands(): string[][] {
  const write = (key: string, value: 'true' | 'false') => [
    'simctl', 'spawn', 'booted', 'defaults', 'write', 'com.apple.keyboard.preferences', key, '-bool', value,
  ];
  return [write('DidShowContinuousPathIntroduction', 'true'), write('HardwareKeyboardLastSeen', 'false')];
}
