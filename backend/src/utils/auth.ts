// Who may control the engine. The API listens on loopback, but other programs, other accounts on
// the same Mac and any browser extension can reach loopback too, so every request must carry a
// token:
//
// - The engine token, a random secret in ~/.flux/engine-token (owner-only). The desktop app and
//   the CLI read it and get full control.
// - A client token, issued to a browser extension after the user approves a pairing code in FLUX.
//   It can only send links and manage transfers (scope "capture").
// - A short-lived ticket in the query string, for the few URLs a browser cannot add headers to
//   (<video>, <img> and WebSocket). Tickets work only for those read-only routes.
//
// Clients check that they reached the real engine before sending a token: /health answers a
// random challenge with an HMAC keyed by the token and bound to the port the client dialled, so a
// program squatting on 3001 can neither answer it nor relay it from an engine on 3002.
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { env, toolsHome } from './brand.js';
import { readJsonState, writeJsonDurably } from './durable.js';
import { logger } from './logger.js';

export type Scope = 'full' | 'capture';

declare module 'fastify' {
  interface FastifyRequest {
    /** Who sent the request, set by the engine's auth hook: undefined for public and ticket routes. */
    fluxScope?: Scope;
  }
}

export interface Client {
  id: string;
  name: string;
  origin?: string;
  scope: Scope;
  /** sha256 of the token, hex. Doubles as the HMAC key for the client's /health proof. */
  key: string;
  createdAt: string;
  lastSeen?: string;
}

interface Pairing {
  id: string;
  name: string;
  origin: string;
  code: string;
  expiresAt: number;
  status: 'pending' | 'approved' | 'denied';
  token?: string;
  clientId?: string;
}

export interface Identity {
  scope: Scope;
  client?: Client;
}

const TICKET_LIFETIME = 12 * 60 * 60 * 1000;
const PAIRING_LIFETIME = 2 * 60 * 1000;
const MAX_PENDING = 3;
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

const sha256 = (value: string) => createHash('sha256').update(value).digest();
const hmac = (key: Buffer, message: string) => createHmac('sha256', key).update(message).digest('hex');
const same = (a: Buffer, b: Buffer) => a.length === b.length && timingSafeEqual(a, b);

let masterKey: Buffer | undefined;
let clientsFile = '';
const clients = new Map<string, Client>(); // by key
const pairings = new Map<string, Pairing>();
let onPairing: ((request: PublicPairing) => void) | undefined;

export type PublicPairing = Pick<Pairing, 'id' | 'name' | 'origin' | 'code' | 'expiresAt'>;

export function tokenFile(home = toolsHome()): string {
  return join(home, 'engine-token');
}

/** FLUX_TOKEN (tests and development), else the token file, created on first start. */
function engineToken(file: string): string {
  const configured = env('TOKEN');
  if (configured) {
    if (configured.length < 32) throw new Error('FLUX_TOKEN must be at least 32 characters.');
    return configured;
  }
  try {
    const saved = readFileSync(file, 'utf8').trim();
    if (/^[0-9a-f]{64}$/.test(saved)) {
      chmodSync(file, 0o600);
      return saved;
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
  }
  const token = randomBytes(32).toString('hex');
  mkdirSync(join(file, '..'), { recursive: true, mode: 0o700 });
  writeFileSync(file + '.tmp', token + '\n', { mode: 0o600 });
  renameSync(file + '.tmp', file);
  return token;
}

export async function initAuth(home = toolsHome()): Promise<void> {
  masterKey = sha256(engineToken(tokenFile(home)));
  clientsFile = join(home, 'clients.json');
  const saved = await readJsonState<{ clients?: Client[] }>(clientsFile, (d, m) => logger.error(d, m));
  for (const client of saved?.clients || [])
    if (client && typeof client.key === 'string' && /^[0-9a-f]{64}$/.test(client.key)) clients.set(client.key, client);
}

let saving: Promise<void> = Promise.resolve();
function saveClients() {
  const data = { clients: [...clients.values()] };
  saving = saving.then(() => writeJsonDurably(clientsFile, data)).catch((err) =>
    logger.error({ err }, 'Could not save connected clients'),
  );
  return saving;
}

/** Who sent this request, from its Authorization header. Undefined when it carries no valid token. */
export function identify(authorization: string | undefined, origin: string | undefined): Identity | undefined {
  if (!masterKey || !authorization?.startsWith('Bearer ')) return undefined;
  const key = sha256(authorization.slice(7).trim());
  if (same(key, masterKey)) return { scope: 'full' };
  const client = clients.get(key.toString('hex'));
  // A client token stays with the extension it was issued to.
  if (!client || (origin && client.origin && origin !== client.origin)) return undefined;
  const now = new Date();
  if (!client.lastSeen || now.getTime() - Date.parse(client.lastSeen) > 10 * 60 * 1000) {
    client.lastSeen = now.toISOString();
    void saveClients();
  }
  return { scope: client.scope, client };
}

/** HMAC answering a /health challenge, bound to the port the client connected to. */
export function proof(challenge: string, port: number, clientId?: string): string | undefined {
  if (!masterKey || !/^[0-9a-f]{32,128}$/i.test(challenge)) return undefined;
  const key = clientId ? [...clients.values()].find((c) => c.id === clientId)?.key : undefined;
  if (clientId && !key) return undefined;
  return hmac(key ? Buffer.from(key, 'hex') : masterKey, 'flux-proof:' + port + ':' + challenge.toLowerCase());
}

export function issueTicket(): { ticket: string; expiresAt: number } {
  const expiresAt = Date.now() + TICKET_LIFETIME;
  return { ticket: expiresAt + '.' + hmac(masterKey!, 'flux-ticket:' + expiresAt), expiresAt };
}

export function validTicket(ticket: string | undefined): boolean {
  const match = ticket?.match(/^(\d{13})\.([0-9a-f]{64})$/);
  if (!match || !masterKey || Number(match[1]) < Date.now()) return false;
  return same(Buffer.from(match[2], 'hex'), Buffer.from(hmac(masterKey, 'flux-ticket:' + match[1]), 'hex'));
}

// What a paired extension may do: send links, inspect them, and see and steer transfers.
const captureRoutes: [string, RegExp][] = [
  ['GET', /^\/api\/v1\/downloads(\/stats)?$/],
  ['POST', /^\/api\/v1\/downloads(\/inspect)?$/],
  ['POST', /^\/api\/v1\/downloads\/[^/]+\/(pause|resume|retry)$/],
];
export function allowed(scope: Scope, method: string, path: string): boolean {
  return scope === 'full' || captureRoutes.some(([m, route]) => m === method && route.test(path));
}

// URLs a page cannot attach headers to. GET only.
const ticketRoutes = [/^\/api\/v1\/files\/(stream|thumbnail)\//, /^\/api\/v1\/convert\/source\/[^/]+\/[a-z]+$/, /^\/ws\/progress$/];
export const ticketRoute = (path: string) => ticketRoutes.some((route) => route.test(path));

export function onPairingRequest(listener: (request: PublicPairing) => void) {
  onPairing = listener;
}

const publicPairing = ({ id, name, origin, code, expiresAt }: Pairing): PublicPairing => ({ id, name, origin, code, expiresAt });

function expire() {
  const now = Date.now();
  for (const [id, p] of pairings) if (p.expiresAt < now) pairings.delete(id);
}

export function requestPairing(name: string, origin: string): PublicPairing {
  expire();
  const waiting = [...pairings.values()].filter((p) => p.status === 'pending');
  if (waiting.length >= MAX_PENDING) throw new Error('Too many connection requests are waiting. Answer them in FLUX first.');
  let code = '';
  for (let i = 0; i < 6; i++) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  const pairing: Pairing = {
    id: randomBytes(16).toString('hex'),
    name: name.replace(/[\p{C}]/gu, '').trim().slice(0, 60) || 'Browser extension',
    origin,
    code: code.slice(0, 3) + '-' + code.slice(3),
    expiresAt: Date.now() + PAIRING_LIFETIME,
    status: 'pending',
  };
  pairings.set(pairing.id, pairing);
  onPairing?.(publicPairing(pairing));
  return publicPairing(pairing);
}

/** Polled by the extension. Hands over an approved token once. */
export function pairingStatus(id: string, origin: string | undefined) {
  expire();
  const pairing = pairings.get(id);
  // The id is a 128-bit secret only the requester saw. A browser may omit Origin on a GET; a
  // different Origin is refused.
  if (!pairing || (origin && pairing.origin !== origin)) return { status: 'expired' as const };
  if (pairing.status !== 'approved') return { status: pairing.status };
  pairings.delete(id);
  return { status: 'approved' as const, token: pairing.token, clientId: pairing.clientId };
}

export function pendingPairings(): PublicPairing[] {
  expire();
  return [...pairings.values()].filter((p) => p.status === 'pending').map(publicPairing);
}

export async function decidePairing(id: string, allow: boolean): Promise<boolean> {
  expire();
  const pairing = pairings.get(id);
  if (!pairing || pairing.status !== 'pending') return false;
  if (!allow) {
    pairing.status = 'denied';
    return true;
  }
  const token = randomBytes(32).toString('hex');
  const client: Client = {
    id: randomBytes(8).toString('hex'),
    name: pairing.name,
    origin: pairing.origin,
    scope: 'capture',
    key: sha256(token).toString('hex'),
    createdAt: new Date().toISOString(),
  };
  clients.set(client.key, client);
  await saveClients();
  Object.assign(pairing, { status: 'approved', token, clientId: client.id });
  return true;
}

export function listClients() {
  return [...clients.values()].map(({ key: _key, ...visible }) => visible);
}

export async function revokeClient(id: string): Promise<boolean> {
  const client = [...clients.values()].find((c) => c.id === id);
  if (!client) return false;
  clients.delete(client.key);
  await saveClients();
  return true;
}
