/**
 * In-memory Admin Session + CSRF Token manager.
 * Zero tokens are written to localStorage or sessionStorage.
 * Persistence across reloads relies strictly on the HttpOnly, SameSite cookie set by /api/admin/login.
 */

export interface AdminSessionUser {
  username: string;
  fullName: string;
  role: string;
}

export interface AdminStatusResponse {
  configured: boolean;
  needsSetup: boolean;
  envLocked: boolean;
  mfaEnabled?: boolean;
}

export interface AdminMfaLoginOptions {
  mfaCode?: string;
  recoveryCode?: string;
}

export class AdminMfaRequiredError extends Error {
  public readonly mfaRequired = true as const;
  public readonly status: number;

  constructor(message: string, status = 401) {
    super(message);
    this.name = 'AdminMfaRequiredError';
    this.status = status;
  }
}

export interface AdminVerifyResponse {
  authenticated: boolean;
  csrfToken?: string;
  user?: AdminSessionUser;
  error?: string;
}

let inMemoryBearerToken: string | null = null;
let inMemoryCsrfToken: string | null = null;

export function setInMemoryAdminTokens(token?: string | null, csrfToken?: string | null): void {
  if (token !== undefined) inMemoryBearerToken = token;
  if (csrfToken !== undefined) inMemoryCsrfToken = csrfToken;
}

export function clearInMemoryAdminTokens(): void {
  inMemoryBearerToken = null;
  inMemoryCsrfToken = null;
  // Cleanly purge any legacy browser-storage tokens left over from earlier versions
  try {
    localStorage.removeItem('niaz_admin_token');
    sessionStorage.removeItem('niaz_admin_token');
  } catch {
    // ignore storage errors
  }
}

export function hasInMemoryAdminSession(): boolean {
  return Boolean(inMemoryBearerToken || inMemoryCsrfToken);
}

export async function adminFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers || {});
  if (inMemoryBearerToken) {
    headers.set('Authorization', `Bearer ${inMemoryBearerToken}`);
  }
  const method = (init.method || 'GET').toUpperCase();
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) && inMemoryCsrfToken) {
    headers.set('X-CSRF-Token', inMemoryCsrfToken);
  }
  if (!headers.has('Content-Type') && init.body && typeof init.body === 'string') {
    headers.set('Content-Type', 'application/json');
  }

  return fetch(input, {
    ...init,
    credentials: 'include',
    headers,
  });
}

async function fetchWithTimeout(input: RequestInfo | URL, init: RequestInit = {}, timeoutMs = 6000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await adminFetch(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchAdminStatus(): Promise<AdminStatusResponse> {
  const res = await fetchWithTimeout('/api/admin/status', {}, 6000);
  if (!res.ok) {
    throw new Error('Failed to check admin security status');
  }
  return res.json();
}

export async function verifyAdminSession(): Promise<AdminVerifyResponse> {
  try {
    const res = await fetchWithTimeout('/api/admin/verify', {}, 6000);
    if (!res.ok) {
      if (res.status === 401) {
        clearInMemoryAdminTokens();
      }
      return { authenticated: false };
    }
    const data = (await res.json()) as AdminVerifyResponse;
    if (data.authenticated && data.csrfToken) {
      inMemoryCsrfToken = data.csrfToken;
    }
    return data;
  } catch {
    return { authenticated: false };
  }
}

export async function loginAdminSession(
  username: string,
  password: string,
  mfaOptions?: AdminMfaLoginOptions
): Promise<{ user: AdminSessionUser; csrfToken: string }> {
  const payload: Record<string, string> = {
    username: username.trim(),
    password,
  };
  const cleanMfaCode = mfaOptions?.mfaCode ? mfaOptions.mfaCode.replace(/\s+/g, '') : '';
  const cleanRecoveryCode = mfaOptions?.recoveryCode ? mfaOptions.recoveryCode.trim() : '';
  // Send at most one second-factor credential per request.
  if (cleanMfaCode) {
    payload.mfaCode = cleanMfaCode;
  } else if (cleanRecoveryCode) {
    payload.recoveryCode = cleanRecoveryCode;
  }

  const res = await adminFetch('/api/admin/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || !data.success) {
    if (data?.mfaRequired === true) {
      throw new AdminMfaRequiredError(
        data.error || 'Multi-factor authentication code is required.',
        res.status
      );
    }
    throw new Error(data.error || 'Invalid administrator username or password.');
  }
  setInMemoryAdminTokens(data.token || null, data.csrfToken || null);
  return { user: data.user, csrfToken: data.csrfToken };
}

export async function setupInitialAdminAccount(
  username: string,
  password: string,
  fullName: string
): Promise<{ user: AdminSessionUser; csrfToken: string }> {
  const res = await adminFetch('/api/admin/setup', {
    method: 'POST',
    body: JSON.stringify({ username: username.trim(), password, fullName: fullName.trim() }),
  });
  const data = await res.json();
  if (!res.ok || !data.success) {
    throw new Error(data.error || 'Failed to complete initial administrator setup.');
  }
  setInMemoryAdminTokens(data.token || null, data.csrfToken || null);
  return { user: data.user, csrfToken: data.csrfToken };
}

export async function changeAdminPassword(
  currentPassword: string,
  newPassword: string
): Promise<string> {
  const res = await adminFetch('/api/admin/change-password', {
    method: 'POST',
    body: JSON.stringify({ currentPassword, newPassword }),
  });
  const data = await res.json();
  if (!res.ok || !data.success) {
    throw new Error(data.error || 'Failed to update administrator password.');
  }
  setInMemoryAdminTokens(data.token || null, data.csrfToken || null);
  return data.message || 'Password updated successfully.';
}

export async function logoutAdminSession(): Promise<void> {
  try {
    await adminFetch('/api/admin/logout', { method: 'POST' });
  } catch {
    // always clear client state even if offline
  } finally {
    clearInMemoryAdminTokens();
  }
}
