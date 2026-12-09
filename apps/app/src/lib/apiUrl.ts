const DEV_FALLBACK = 'http://localhost:3000';

/** The API origin for this build. Release builds must be told an https URL: no localhost fallback in a shipped App. */
export function resolveApiUrl(envUrl: string | undefined, isDev: boolean): string {
  if (isDev) return envUrl ?? DEV_FALLBACK;
  if (!envUrl?.startsWith('https://')) {
    throw new Error('EXPO_PUBLIC_API_URL must be an https URL in a release build');
  }
  return envUrl;
}
