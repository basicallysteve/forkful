export async function apiForgotPassword(_email: string): Promise<never> { throw new Error('not implemented') }
export async function apiResetPassword(_d: { token?: string; newPassword: string }): Promise<{ passwordChangedAt?: string }> { throw new Error('not implemented') }
export async function apiSubmitOnboarding(_id: string, _d: unknown): Promise<void> { throw new Error('not implemented') }
