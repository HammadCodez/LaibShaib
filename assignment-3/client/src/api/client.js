/**
 * Thin fetch wrapper for the LabShaib REST API.
 * - Same-origin requests with credentials, so the HttpOnly auth cookie is sent automatically.
 * - Every non-2xx response becomes an ApiError carrying status, code, field errors and details.
 */
export class ApiError extends Error {
  constructor(status, code, message, { fields, details } = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields ?? {};
    this.details = details ?? null;
  }
}

const listeners = new Set();
/** Lets the auth context react when any request finds the session gone (401). */
export function onUnauthenticated(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function toQuery(params) {
  if (!params) return '';
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '' && v !== 'ALL') q.set(k, v);
  }
  const s = q.toString();
  return s ? `?${s}` : '';
}

async function request(method, path, { body, params, signal } = {}) {
  let res;
  try {
    res = await fetch(`/api${path}${toQuery(params)}`, {
      method,
      credentials: 'same-origin',
      headers: body !== undefined ? { 'Content-Type': 'application/json', Accept: 'application/json' } : { Accept: 'application/json' },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    });
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new ApiError(0, 'NETWORK_ERROR', 'Cannot reach the LabShaib server. Check that the API is running and try again.');
  }

  if (res.status === 204) return { data: null };
  let payload = null;
  try { payload = await res.json(); } catch { /* non-JSON (e.g. proxy error page) */ }

  if (!res.ok || !payload?.ok) {
    const e = payload?.error ?? {};
    const error = new ApiError(res.status, e.code ?? 'HTTP_ERROR', e.message ?? `Request failed (${res.status}).`, { fields: e.fields, details: e.details });
    if (res.status === 401 && !path.startsWith('/auth/login') && !path.startsWith('/auth/register')) {
      listeners.forEach((fn) => fn(error));
    }
    throw error;
  }
  return payload;
}

export const api = {
  get: (path, opts) => request('GET', path, opts),
  post: (path, body, opts) => request('POST', path, { ...opts, body: body ?? {} }),
  put: (path, body, opts) => request('PUT', path, { ...opts, body: body ?? {} }),
  patch: (path, body, opts) => request('PATCH', path, { ...opts, body: body ?? {} }),
  del: (path, opts) => request('DELETE', path, opts),
};
