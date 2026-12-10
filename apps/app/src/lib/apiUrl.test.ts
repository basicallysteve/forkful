import { resolveApiUrl } from './apiUrl';

describe('resolveApiUrl', () => {
  it('falls back to localhost in development', () => {
    expect(resolveApiUrl(undefined, true)).toBe('http://localhost:3000');
  });

  it('allows an http URL in development', () => {
    expect(resolveApiUrl('http://192.168.1.5:3000', true)).toBe('http://192.168.1.5:3000');
  });

  it('accepts an https URL in a release build', () => {
    expect(resolveApiUrl('https://eatforkful.com', false)).toBe('https://eatforkful.com');
  });

  it('throws in a release build when the URL is missing', () => {
    expect(() => resolveApiUrl(undefined, false)).toThrow(/EXPO_PUBLIC_API_URL/);
  });

  it('throws in a release build when the URL is not https', () => {
    expect(() => resolveApiUrl('http://localhost:3000', false)).toThrow(/https/);
  });
});
