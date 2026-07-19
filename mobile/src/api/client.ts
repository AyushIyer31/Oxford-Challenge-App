import Constants from 'expo-constants';

/**
 * API client. Base URL resolution:
 *  1. EXPO_PUBLIC_API_URL (explicit override)
 *  2. the Metro host's LAN address on port 4000 (device ↔ dev machine)
 *  3. localhost fallback (simulator / web)
 */
function resolveBaseUrl(): string {
  const explicit = process.env.EXPO_PUBLIC_API_URL;
  if (explicit) return explicit.replace(/\/$/, '');
  const hostUri: string | undefined = Constants.expoConfig?.hostUri;
  if (hostUri) {
    const host = hostUri.split(':')[0];
    if (host) return `http://${host}:4000`;
  }
  return 'http://localhost:4000';
}

export const BASE_URL = resolveBaseUrl();

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public body?: unknown,
  ) {
    super(message);
  }
}

/** Set by AuthContext; read by every request. */
let authToken: string | null = null;
export function setAuthToken(token: string | null): void {
  authToken = token;
}
export function getAuthToken(): string | null {
  return authToken;
}

export interface RequestResult<T> {
  data: T;
  /** measured client round-trip in ms */
  roundTripMs: number;
}

async function request<T>(path: string, init?: RequestInit): Promise<RequestResult<T>> {
  const started = Date.now();
  let res: Response;
  try {
    res = await fetch(`${BASE_URL}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        ...(init?.headers ?? {}),
      },
    });
  } catch (err) {
    throw new ApiError(0, 'network', `Cannot reach the SymbioOS backend at ${BASE_URL}.`, err);
  }
  const roundTripMs = Date.now() - started;
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    // non-JSON error body
  }
  if (!res.ok) {
    const e = body as { error?: string; message?: string } | null;
    throw new ApiError(res.status, e?.error ?? 'request_failed', e?.message ?? `Request failed (${res.status}).`, body);
  }
  return { data: body as T, roundTripMs };
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, payload?: unknown) =>
    request<T>(path, { method: 'POST', body: payload === undefined ? undefined : JSON.stringify(payload) }),
};

export const SITE_ID = 'site_cherwell';
