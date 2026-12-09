/**
 * Runs a Maestro flow on the booted iOS Simulator and records it, locally only.
 *
 *   bun run qa:ios -- [--flow .maestro/sign-in.yaml] [--metro-port 8081] [--out DIR] [--runs N]
 *
 * Needs: a booted Simulator with Expo Go, Metro running (`expo start`), a local web dev server and
 * EXPO_PUBLIC_API_URL pointing at it. Credentials come from the test account file (main checkout,
 * `.claude/team/test-account.json`, or QA_ACCOUNT_FILE) and reach Maestro as MAESTRO_* env vars.
 * Per run it writes <out>/run-N/{video.mp4,video.webm?,app.log,maestro.log,maestro/}.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createWriteStream, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { buildMaestroEnv, expoGoUrl, parseCredentials, redact } from './iosQaConfig';

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

function accountFile(): string {
  if (process.env.QA_ACCOUNT_FILE) return process.env.QA_ACCOUNT_FILE;
  const common = spawnSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8' });
  return join(dirname(common.stdout.trim()), '.claude/team/test-account.json');
}

/** Maestro's debug output (commands.json, maestro.log) echoes typed text, so scrub it after each run. */
function redactTree(dir: string, secrets: string[]) {
  for (const entry of readdirSync(dir, { withFileTypes: true, recursive: true })) {
    if (!entry.isFile() || !/\.(json|log|txt)$/.test(entry.name)) continue;
    const file = join(entry.parentPath, entry.name);
    writeFileSync(file, redact(readFileSync(file, 'utf8'), secrets));
  }
}

function stop(child: ChildProcess): Promise<void> {
  return new Promise((resolve) => {
    if (child.exitCode !== null) return resolve();
    child.once('exit', () => resolve());
    child.kill('SIGINT');
  });
}

async function runOnce(n: number, flow: string, outDir: string, metroPort: number): Promise<number> {
  const creds = parseCredentials(readFileSync(accountFile(), 'utf8'));
  const dir = join(outDir, `run-${n}`);
  mkdirSync(dir, { recursive: true });
  const secrets = [creds.password];

  // Device log (app and JS console) and screen recording, both through simctl: nothing leaves the Mac.
  const log = spawn('xcrun', ['simctl', 'spawn', 'booted', 'log', 'stream', '--style', 'compact', '--predicate', 'process == "Expo Go"']);
  const appLog = createWriteStream(join(dir, 'app.log'));
  log.stdout.on('data', (d) => appLog.write(redact(String(d), secrets)));
  const video = spawn('xcrun', ['simctl', 'io', 'booted', 'recordVideo', '--codec=h264', '--force', join(dir, 'video.mp4')]);
  await new Promise((r) => setTimeout(r, 1500));

  const started = Date.now();
  const env = buildMaestroEnv(creds, { EXPO_URL: expoGoUrl(metroPort) }, process.env);
  const maestro = spawn('maestro', ['test', flow, '--test-output-dir', join(dir, 'maestro')], { env: env as NodeJS.ProcessEnv });
  const maestroLog = createWriteStream(join(dir, 'maestro.log'));
  maestro.stdout.on('data', (d) => maestroLog.write(redact(String(d), secrets)));
  maestro.stderr.on('data', (d) => maestroLog.write(redact(String(d), secrets)));
  const code: number = await new Promise((r) => maestro.on('exit', (c) => r(c ?? 1)));
  const seconds = ((Date.now() - started) / 1000).toFixed(1);

  await stop(video);
  await stop(log);
  appLog.end();
  maestroLog.end();
  await new Promise((r) => setTimeout(r, 500));
  redactTree(dir, secrets);
  if (spawnSync('which', ['ffmpeg']).status === 0) {
    spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', join(dir, 'video.mp4'), '-c:v', 'libvpx-vp9', join(dir, 'video.webm')]);
  } else if (n === 1) {
    console.log('ffmpeg not installed: leaving video.mp4 (convert to .webm elsewhere)');
  }
  console.log(`run ${n}: ${code === 0 ? 'PASS' : 'FAIL'} in ${seconds}s -> ${dir}`);
  return code;
}

async function main() {
  const flow = arg('flow', '.maestro/sign-in.yaml');
  const outDir = arg('out', join(process.env.TMPDIR ?? '/tmp', 'forkful-ios-qa'));
  const metroPort = Number(arg('metro-port', '8081'));
  const runs = Number(arg('runs', '1'));
  let failures = 0;
  for (let n = 1; n <= runs; n++) if ((await runOnce(n, flow, outDir, metroPort)) !== 0) failures++;
  console.log(`${runs - failures}/${runs} passed`);
  process.exit(failures ? 1 : 0);
}

main();
