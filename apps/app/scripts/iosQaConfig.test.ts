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

const accountJson = JSON.stringify({ username: 'qa_user', email: 'qa@example.com', password: 's3cret-pw' });

describe('parseCredentials', () => {
  it('reads username and password from the account file', () => {
    expect(parseCredentials(accountJson)).toEqual({ username: 'qa_user', password: 's3cret-pw' });
  });

  it('throws without echoing the file when a field is missing', () => {
    const bad = JSON.stringify({ username: 'qa_user', password: '' });
    expect(() => parseCredentials(bad)).toThrow('username and password');
    expect(() => parseCredentials(bad)).not.toThrow(/qa_user/);
  });

  it('throws on invalid JSON without echoing it', () => {
    expect(() => parseCredentials('{"password": "s3cret-pw"')).not.toThrow(/s3cret-pw/);
    expect(() => parseCredentials('{"password": "s3cret-pw"')).toThrow();
  });
});

describe('buildMaestroEnv', () => {
  it('passes secrets as MAESTRO_ env vars (not CLI flags) and disables analytics', () => {
    const env = buildMaestroEnv({ username: 'u', password: 'p' }, { EXPO_URL: 'exp://localhost:8083' }, { PATH: '/bin' });
    expect(env.MAESTRO_USERNAME).toBe('u');
    expect(env.MAESTRO_PASSWORD).toBe('p');
    expect(env.MAESTRO_EXPO_URL).toBe('exp://localhost:8083');
    expect(env.MAESTRO_CLI_NO_ANALYTICS).toBe('1');
    expect(env.MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED).toBe('true');
    expect(env.PATH).toBe('/bin');
  });
});

describe('expoGoUrl', () => {
  it('builds the Expo Go deep link for a Metro port', () => {
    expect(expoGoUrl(8083)).toBe('exp://localhost:8083');
  });

  it('rejects invalid ports', () => {
    expect(() => expoGoUrl(0)).toThrow();
    expect(() => expoGoUrl(70000)).toThrow();
  });
});

describe('redact', () => {
  it('replaces every secret occurrence', () => {
    expect(redact('pw=s3cret-pw and s3cret-pw', ['s3cret-pw'])).toBe('pw=*** and ***');
  });

  it('ignores empty secrets', () => {
    expect(redact('abc', [''])).toBe('abc');
  });
});

describe('secretForms', () => {
  // A fake password with a quote, a backslash, a slash and non-ASCII characters.
  const tricky = 'pa"ss\\w/ord-é☃';

  it('includes the raw, JSON-escaped, URL-encoded and \\u-escaped forms', () => {
    const forms = secretForms(tricky);
    expect(forms).toContain(tricky);
    expect(forms).toContain(JSON.stringify(tricky).slice(1, -1));
    expect(forms).toContain(encodeURIComponent(tricky));
    expect(forms).toContain('pa\\"ss\\\\w/ord-\\u00e9\\u2603');
  });

  it('has no duplicates for a plain password', () => {
    expect(secretForms('plainpw')).toEqual(['plainpw']);
  });

  it('lets redact scrub a password inside Maestro commands.json', () => {
    const json = JSON.stringify({ inputText: tricky });
    expect(json).not.toContain(tricky);
    expect(redact(json, secretForms(tricky))).toBe('{"inputText":"***"}');
  });
});

describe('createCleanup', () => {
  it('redacts first, then stops children', async () => {
    const calls: string[] = [];
    const cleanup = createCleanup({
      redact: async () => void calls.push('redact'),
      stop: async () => void calls.push('stop'),
    });
    await cleanup();
    expect(calls).toEqual(['redact', 'stop']);
  });

  it('still stops children when redaction throws, and rethrows', async () => {
    const calls: string[] = [];
    const cleanup = createCleanup({
      redact: async () => {
        calls.push('redact');
        throw new Error('boom');
      },
      stop: async () => void calls.push('stop'),
    });
    await expect(cleanup()).rejects.toThrow('boom');
    expect(calls).toEqual(['redact', 'stop']);
  });

  it('runs only once however often it is called (signal plus finally)', async () => {
    let n = 0;
    const cleanup = createCleanup({ redact: async () => void n++, stop: async () => {} });
    await Promise.all([cleanup(), cleanup()]);
    await cleanup();
    expect(n).toBe(1);
  });
});

describe('EXPO_GO_BUNDLE_ID', () => {
  it('is the Expo Go app that is terminated before each run', () => {
    expect(EXPO_GO_BUNDLE_ID).toBe('host.exp.Exponent');
  });
});

describe('recorderProblem', () => {
  it('is fine when the recorder is still running and quiet', () => {
    expect(recorderProblem({ exited: false, stderr: '' })).toBeUndefined();
  });

  it('fails when the recorder exited early, with its stderr and a reboot hint', () => {
    const message = recorderProblem({ exited: true, stderr: 'boom' });
    expect(message).toContain('recorder failed');
    expect(message).toContain('boom');
    expect(message).toContain('reboot the Simulator');
  });

  it('fails on "already in progress" even if the process is still alive', () => {
    const message = recorderProblem({ exited: false, stderr: 'A recording is already in progress' });
    expect(message).toContain('already in progress');
    expect(message).toContain('reboot the Simulator');
  });
});

describe('videoProblem', () => {
  it('is fine for a non-empty video', () => {
    expect(videoProblem(1024)).toBeUndefined();
  });

  it('fails when the video is missing', () => {
    expect(videoProblem(undefined)).toContain('video.mp4');
  });

  it('fails when the video is empty', () => {
    expect(videoProblem(0)).toContain('empty');
  });
});

describe('softKeyboardCommands', () => {
  it('marks the Slide to Type intro as seen and the hardware keyboard as not seen, on the booted device', () => {
    expect(softKeyboardCommands()).toEqual([
      ['simctl', 'spawn', 'booted', 'defaults', 'write', 'com.apple.keyboard.preferences', 'DidShowContinuousPathIntroduction', '-bool', 'true'],
      ['simctl', 'spawn', 'booted', 'defaults', 'write', 'com.apple.keyboard.preferences', 'HardwareKeyboardLastSeen', '-bool', 'false'],
    ]);
  });
});
