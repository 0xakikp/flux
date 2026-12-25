// Media Studio's requests to the engine, with the longer timeout encoding and probing need. A
// refusal reads as the engine's own sentence (refusal.ts), which the Studio shows and picks the next
// step from.
import { apiUrl, authHeaders, request } from './api';
import { demo } from './demo';
import { refusal } from './refusal';

const fallback = 'The engine could not complete this request.';
export async function studioRequest<T>(path: string, method = 'GET', body?: unknown, signal?: AbortSignal): Promise<T> {
  if (demo !== null) return request<T>(path, method, body, signal);
  // Encoding, probing and decoding can be slow on a long file; a request that hangs still ends.
  const timeout = AbortSignal.timeout(120_000);
  let res: Response;
  try {
    res = await fetch(apiUrl('/api/v1' + path), {
      method,
      signal: signal && 'any' in AbortSignal ? AbortSignal.any([signal, timeout]) : (signal ?? timeout),
      headers: body === undefined ? authHeaders() : { ...authHeaders(), 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (err) {
    if ((err as Error).name === 'TimeoutError') throw new Error('The engine did not answer in time. Try again.');
    throw err;
  }
  const text = await res.text();
  let data: { error?: string; message?: string; statusCode?: number } | undefined;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    /* an HTML error page or an empty body */
  }
  if (!res.ok) throw new Error(refusal(data) || res.statusText || fallback);
  if (data === undefined) throw new Error(fallback);
  return data as T;
}
