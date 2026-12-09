import * as Sentry from '@sentry/react-native';

import { initSentry } from './sentry';

jest.mock('@sentry/react-native', () => ({ init: jest.fn() }));

const init = Sentry.init as jest.Mock;

describe('initSentry', () => {
  beforeEach(() => init.mockClear());

  it('is a no-op without a DSN', () => {
    expect(initSentry(undefined)).toBe(false);
    expect(init).not.toHaveBeenCalled();
  });

  it('initialises with no PII and no replay when a DSN is set', () => {
    expect(initSentry('https://key@example.ingest.sentry.io/1')).toBe(true);
    expect(init).toHaveBeenCalledTimes(1);
    const options = init.mock.calls[0][0];
    expect(options.dsn).toBe('https://key@example.ingest.sentry.io/1');
    expect(options.sendDefaultPii).toBe(false);
    expect(options.replaysSessionSampleRate ?? 0).toBe(0);
    expect(options.replaysOnErrorSampleRate ?? 0).toBe(0);
    expect(options.integrations).toBeUndefined();
  });
});
