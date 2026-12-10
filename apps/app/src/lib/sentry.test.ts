import * as Sentry from '@sentry/react-native';

import { initSentry, scrubBreadcrumb, scrubEvent } from './sentry';

jest.mock('@sentry/react-native', () => ({ init: jest.fn() }));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { version: '1.2.3' } } }));

const init = Sentry.init as jest.Mock;

describe('initSentry', () => {
  beforeEach(() => init.mockClear());

  it('is a no-op without a DSN', () => {
    expect(initSentry(undefined)).toBe(false);
    expect(init).not.toHaveBeenCalled();
  });

  it('initialises error capture only, with no PII, an environment and a release', () => {
    expect(initSentry('https://key@example.ingest.sentry.io/1')).toBe(true);
    expect(init).toHaveBeenCalledTimes(1);
    const options = init.mock.calls[0][0];
    expect(options.dsn).toBe('https://key@example.ingest.sentry.io/1');
    expect(options.sendDefaultPii).toBe(false);
    expect(options.environment).toBe('development'); // jest runs with __DEV__ true
    expect(options.release).toBe('forkful-app@1.2.3');
    expect(options.tracesSampleRate ?? 0).toBe(0);
    expect(options.replaysSessionSampleRate ?? 0).toBe(0);
    expect(options.replaysOnErrorSampleRate ?? 0).toBe(0);
    expect(options.integrations).toBeUndefined();
    expect(options.beforeSend).toBe(scrubEvent);
    expect(options.beforeBreadcrumb).toBe(scrubBreadcrumb);
  });

  it('does not pick up a DSN from the test environment', () => {
    expect(process.env.EXPO_PUBLIC_SENTRY_DSN).toBeUndefined();
  });
});

describe('scrubEvent', () => {
  it('removes the bearer token, credentials and email from request, extra and user', () => {
    const event = {
      request: {
        url: 'https://www.eatforkful.com/api/auth/token',
        headers: { Authorization: 'Bearer secret-token', 'Content-Type': 'application/json' },
        data: { username: 'maya', password: 'hunter2', token: 'secret-token', note: 'keep' },
      },
      extra: { email: 'maya@example.com', token: 'secret-token', keep: 1, nested: { password: 'x' } },
      user: { email: 'maya@example.com', username: 'maya' },
    };
    const out = scrubEvent(event as never) as typeof event;
    const json = JSON.stringify(out);
    for (const secret of ['secret-token', 'hunter2', 'maya@example.com', '"maya"']) expect(json).not.toContain(secret);
    expect(out.request.headers).toEqual({ 'Content-Type': 'application/json' });
    expect(out.request.data.note).toBe('keep');
    expect(out.extra.keep).toBe(1);
    expect(out.request.url).toBe('https://www.eatforkful.com/api/auth/token');
  });

  it('removes a lowercase authorization header too', () => {
    const out = scrubEvent({ request: { headers: { authorization: 'Bearer abc' } } } as never) as { request: { headers: object } };
    expect(out.request.headers).toEqual({});
  });
});

describe('scrubBreadcrumb', () => {
  it('removes the Authorization header and sensitive fields from breadcrumb data', () => {
    const crumb = {
      category: 'fetch',
      data: { url: '/api/x', headers: { Authorization: 'Bearer secret-token' }, token: 'secret-token', email: 'a@b.co', password: 'pw', status_code: 401 },
    };
    const out = scrubBreadcrumb(crumb as never) as typeof crumb;
    const json = JSON.stringify(out);
    for (const secret of ['secret-token', 'a@b.co', '"pw"']) expect(json).not.toContain(secret);
    expect(out.data.status_code).toBe(401);
    expect(out.data.url).toBe('/api/x');
  });

  it('passes a breadcrumb without data through', () => {
    expect(scrubBreadcrumb({ message: 'hi' } as never)).toEqual({ message: 'hi' });
  });
});
