// Stub so the failing tests fail on assertions; implemented in the next commit.
export function configureApiClient(_options: { baseUrl: string; getToken: () => string | null | Promise<string | null> }): void {}
export function resetApiClient(): void {}
