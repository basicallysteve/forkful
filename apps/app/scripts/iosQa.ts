/**
 * Runs a Maestro flow on the booted iOS Simulator and records it, locally only.
 *
 *   bun run qa:ios -- [--flow FILE] [--metro-port 8081] [--out DIR] [--runs N]
 *
 * --flow defaults to apps/app/.maestro/sign-in.yaml, whatever the current directory is.
 * Needs: a booted Simulator with Expo Go, Metro running (`expo start`), a local web dev server and
 * EXPO_PUBLIC_API_URL pointing at it. Credentials come from the test account file (main checkout,
 * `.claude/team/test-account.json`, or QA_ACCOUNT_FILE) and reach Maestro as MAESTRO_* env vars.
 * Per run it writes <out>/run-N/{video.mp4,video.webm?,app.log,maestro.log,maestro/,debug/}.
 * Everything Maestro writes goes inside the run dir (never ~/.maestro/tests) and is redacted in a
 * finally block and on SIGINT/SIGTERM.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createWriteStream, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync, type WriteStream } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import {
  buildMaestroEnv,
  createCleanup,
  EXPO_GO_BUNDLE_ID,
  expoGoUrl,
  parseCredentials,
  recorderProblem,
  redact,
  secretForms,
  softKeyboardCommands,
  videoProblem,
} from './iosQaConfig';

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
  return new Promise((done) => {
    if (child.exitCode !== null || child.signalCode !== null) return done();
    child.once('exit', () => done());
    child.kill('SIGINT');
  });
}

/** Ends a write stream and resolves once its data is flushed (the `close` event). */
function closeStream(stream: WriteStream): Promise<void> {
  return new Promise((done) => {
    if (stream.closed) return done();
    stream.once('close', () => done());
    stream.end();
  });
}

function fileSize(file: string): number | undefined {
  try {
    return statSync(file).size;
  } catch {
    return undefined;
  }
}

async function runOnce(n: number, flow: string, outDir: string, metroPort: number): Promise<number> {
  const creds = parseCredentials(readFileSync(accountFile(), 'utf8'));
  const dir = join(outDir, `run-${n}`);
  mkdirSync(dir, { recursive: true });
  const secrets = secretForms(creds.password);
  const write = (stream: WriteStream, d: unknown) => {
    if (!stream.writableEnded) stream.write(redact(String(d), secrets)); // children may outlive the first redact step
  };
  const children: ChildProcess[] = [];
  const streams: WriteStream[] = [];

  // Runs once from finally, SIGINT and SIGTERM: redact first, then stop only what this run started,
  // then redact again for anything written while the children shut down.
  const cleanup = createCleanup({
    redact: async () => {
      await Promise.all(streams.map(closeStream));
      redactTree(dir, secrets);
    },
    stop: async () => {
      await Promise.all(children.map(stop));
      redactTree(dir, secrets);
    },
  });
  const onSignal = (signal: NodeJS.Signals) => {
    void cleanup().finally(() => process.exit(signal === 'SIGINT' ? 130 : 143));
  };
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);

  try {
    // Expo Go keeps the previous JS bundle until it is terminated; "not running" is fine, so ignore the result.
    spawnSync('xcrun', ['simctl', 'terminate', 'booted', EXPO_GO_BUNDLE_ID]);
    for (const cmd of softKeyboardCommands()) spawnSync('xcrun', cmd); // soft keyboard, see #794

    // Device log (app and JS console) and screen recording, both through simctl: nothing leaves the Mac.
    const log = spawn('xcrun', ['simctl', 'spawn', 'booted', 'log', 'stream', '--style', 'compact', '--predicate', 'process == "Expo Go"']);
    children.push(log);
    const appLog = createWriteStream(join(dir, 'app.log'));
    streams.push(appLog);
    log.stdout.on('data', (d) => write(appLog, d));
    const video = spawn('xcrun', ['simctl', 'io', 'booted', 'recordVideo', '--codec=h264', '--force', join(dir, 'video.mp4')]);
    children.push(video);
    let recorderErr = '';
    video.stderr.on('data', (d) => (recorderErr += String(d)));
    await new Promise((r) => setTimeout(r, 1500));
    const problem = recorderProblem({ exited: video.exitCode !== null || video.signalCode !== null, stderr: recorderErr });
    if (problem) throw new Error(problem);

    const started = Date.now();
    const env = buildMaestroEnv(creds, { EXPO_URL: expoGoUrl(metroPort) }, process.env);
    // --debug-output keeps maestro.log and commands.json inside the run dir instead of ~/.maestro/tests.
    const maestroArgs = ['test', flow, '--test-output-dir', join(dir, 'maestro'), '--debug-output', join(dir, 'debug'), '--flatten-debug-output'];
    const maestro = spawn('maestro', maestroArgs, { env: env as NodeJS.ProcessEnv });
    children.push(maestro);
    const maestroLog = createWriteStream(join(dir, 'maestro.log'));
    streams.push(maestroLog);
    maestro.stdout.on('data', (d) => write(maestroLog, d));
    maestro.stderr.on('data', (d) => write(maestroLog, d));
    const code: number = await new Promise((r) => maestro.on('exit', (c) => r(c ?? 1)));
    const seconds = ((Date.now() - started) / 1000).toFixed(1);

    await cleanup();
    const missingVideo = videoProblem(fileSize(join(dir, 'video.mp4')));
    if (missingVideo) throw new Error(missingVideo);
    if (spawnSync('which', ['ffmpeg']).status === 0) {
      spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', join(dir, 'video.mp4'), '-c:v', 'libvpx-vp9', join(dir, 'video.webm')]);
    } else if (n === 1) {
      console.log('ffmpeg not installed: leaving video.mp4 (convert to .webm elsewhere)');
    }
    console.log(`run ${n}: ${code === 0 ? 'PASS' : 'FAIL'} in ${seconds}s -> ${dir}`);
    return code;
  } catch (error) {
    console.error(`run ${n}: error (${error instanceof Error ? error.message : 'unknown'})`);
    return 1;
  } finally {
    await cleanup();
    process.off('SIGINT', onSignal);
    process.off('SIGTERM', onSignal);
  }
}

async function main() {
  const flow = resolve(arg('flow', join(__dirname, '..', '.maestro', 'sign-in.yaml')));
  const outDir = arg('out', join(process.env.TMPDIR ?? '/tmp', 'forkful-ios-qa'));
  const metroPort = Number(arg('metro-port', '8081'));
  const runs = Number(arg('runs', '1'));
  let failures = 0;
  for (let n = 1; n <= runs; n++) if ((await runOnce(n, flow, outDir, metroPort)) !== 0) failures++;
  console.log(`${runs - failures}/${runs} passed`);
  process.exit(failures ? 1 : 0);
}

main();
