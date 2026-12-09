import { buildMaestroEnv, expoGoUrl, parseCredentials, redact } from './iosQaConfig';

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
