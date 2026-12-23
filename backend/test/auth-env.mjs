// Every engine a test starts gets FLUX_TOKEN=TOKEN, and fetch sends it unless a request sets its
// own Authorization header. rawFetch sends no token, for tests of refused requests.
import { randomBytes } from 'node:crypto';

export const TOKEN = randomBytes(32).toString('hex');
export const authEnv = { FLUX_TOKEN: TOKEN };
export const rawFetch = globalThis.fetch;

globalThis.fetch = (input, init = {}) => {
  const headers = new Headers(init.headers);
  if (!headers.has('authorization')) headers.set('authorization', 'Bearer ' + TOKEN);
  return rawFetch(input, { ...init, headers });
};
