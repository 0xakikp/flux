// Where site logins are kept. The engine only ever talks to a CredentialBackend; which one is in
// use is decided in credentials.ts. See docs/design/CREDENTIAL_STORE.md.
//
// - FileCredentialBackend: the owner-only JSON file every FLUX version so far has used.
// - VaultSocketBackend: the macOS Keychain, reached through the desktop app over a private Unix
//   socket. The engine never touches the Keychain itself and passwords never appear in argv.
// - MemoryCredentialBackend: a stand-in for tests, with fault injection.
//
// Nothing here resolves a path or opens a file when the module is imported.
import { readdir, readFile, rm } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import net from 'node:net';
import { writeJsonDurably } from '../utils/durable.js';

export interface Credential {
  username: string;
  password: string;
}

export interface CredentialBackend {
  /** 'file', 'keychain' or 'memory', for logs and the settings API. */
  readonly kind: string;
  /** Domains with a stored login. */
  list(): Promise<string[]>;
  get(domain: string): Promise<Credential | undefined>;
  set(domain: string, credential: Credential): Promise<void>;
  /** True when something was removed. */
  delete(domain: string): Promise<boolean>;
}

export function isCredential(value: unknown): value is Credential {
  const c = value as Credential | null;
  return !!c && typeof c === 'object' && typeof c.username === 'string' && typeof c.password === 'string';
}

export function sameCredential(a: Credential | undefined, b: Credential | undefined): boolean {
  return !!a && !!b && a.username === b.username && a.password === b.password;
}

export function normalizeDomain(domain: string): string {
  return domain.toLowerCase().trim();
}

export type FileRead =
  | { state: 'missing' }
  | { state: 'unreadable'; error: string }
  | { state: 'ok'; entries: Map<string, Credential>; skipped: Record<string, unknown> };

/**
 * Read a credentials file without changing anything on disk: no backup copy, no mode change, no
 * renaming of a broken file. Entries that are not a username and password are returned apart.
 */
export async function readCredentialsFile(file: string): Promise<FileRead> {
  let raw: string;
  try {
    raw = await readFile(file, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { state: 'missing' };
    return { state: 'unreadable', error: (err as Error).message };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    return { state: 'unreadable', error: (err as Error).message };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
    return { state: 'unreadable', error: 'not an object of logins' };
  const entries = new Map<string, Credential>();
  const skipped: Record<string, unknown> = {};
  for (const [domain, value] of Object.entries(parsed as Record<string, unknown>)) {
    if (isCredential(value)) entries.set(normalizeDomain(domain), { username: value.username, password: value.password });
    else skipped[domain] = value;
  }
  return { state: 'ok', entries, skipped };
}

/** The owner-only JSON file: `{ "<domain>": { "username": "...", "password": "..." } }`. */
export class FileCredentialBackend implements CredentialBackend {
  readonly kind = 'file';
  private entries?: Map<string, Credential>;
  // One change at a time: each reads the entries, changes them and saves, so two at once would
  // each save without the other's login.
  private changing: Promise<unknown> = Promise.resolve();
  constructor(
    readonly file: string,
    private readonly load: () => Promise<Record<string, unknown> | undefined>,
  ) {}

  private async all() {
    if (!this.entries) {
      // Kept only once the file has been read: a file that cannot be read is not taken as empty.
      const entries = new Map<string, Credential>();
      for (const [domain, value] of Object.entries((await this.load()) ?? {}))
        if (isCredential(value)) entries.set(normalizeDomain(domain), { username: value.username, password: value.password });
      this.entries ??= entries;
    }
    return this.entries;
  }

  private change<T>(work: () => Promise<T>): Promise<T> {
    const result = this.changing.then(work, work);
    this.changing = result.catch(() => undefined);
    return result;
  }

  private async save(entries: Map<string, Credential>) {
    await writeJsonDurably(this.file, Object.fromEntries(entries));
  }

  async list() {
    return [...(await this.all()).keys()];
  }
  async get(domain: string) {
    return (await this.all()).get(normalizeDomain(domain));
  }
  set(domain: string, credential: Credential) {
    return this.change(async () => {
      const next = new Map(await this.all());
      next.set(normalizeDomain(domain), { username: credential.username, password: credential.password });
      await this.save(next);
      this.entries = next;
    });
  }
  delete(domain: string) {
    return this.change(async () => {
      const next = new Map(await this.all());
      if (!next.delete(normalizeDomain(domain))) return false;
      await this.save(next);
      this.entries = next;
      return true;
    });
  }
}

/** Remove a plaintext credentials file and the copies the durable writer and reader leave. */
export async function removePlaintext(file: string): Promise<void> {
  for (const name of [file, file + '.bak', file + '.tmp']) await rm(name, { force: true });
  // Temporary files of writes that a crash interrupted (utils/durable.ts names each one).
  const prefix = basename(file) + '.';
  const names = await readdir(dirname(file)).catch(() => [] as string[]);
  for (const name of names)
    if (name.startsWith(prefix) && /^[0-9a-f]{12}\.tmp$/.test(name.slice(prefix.length)))
      await rm(join(dirname(file), name), { force: true });
}

export interface MemoryFaults {
  /** Throw on the nth set() and every one after it (1-based), as if the process died there. */
  failSetFrom?: number;
  /** Store a different password than asked, to prove that writes are verified by reading back. */
  corruptWrites?: boolean;
  /** Throw on every call. */
  unavailable?: boolean;
}

/** A credential store kept in a Map. `data` can be shared between instances to model restarts. */
export class MemoryCredentialBackend implements CredentialBackend {
  readonly kind = 'memory';
  sets = 0;
  constructor(
    readonly data: Map<string, Credential> = new Map(),
    public faults: MemoryFaults = {},
  ) {}
  private check() {
    if (this.faults.unavailable) throw new Error('credential store unavailable');
  }
  async list() {
    this.check();
    return [...this.data.keys()];
  }
  async get(domain: string) {
    this.check();
    const c = this.data.get(normalizeDomain(domain));
    return c && { ...c };
  }
  async set(domain: string, credential: Credential) {
    this.check();
    this.sets++;
    if (this.faults.failSetFrom && this.sets >= this.faults.failSetFrom) throw new Error('interrupted');
    const stored = this.faults.corruptWrites ? { ...credential, password: credential.password + '?' } : { ...credential };
    this.data.set(normalizeDomain(domain), stored);
  }
  async delete(domain: string) {
    this.check();
    return this.data.delete(normalizeDomain(domain));
  }
}

/** Protocol version spoken with the desktop app's vault (desktop/src-tauri/src/vault.rs). */
export const VAULT_PROTOCOL = 1;

type VaultReply = { id: number; ok: boolean; error?: string; [key: string]: unknown };

/**
 * The Keychain, through the desktop app. The app creates a socket in a folder only this user can
 * open, accepts one connection and only from the engine process it started, and answers
 * newline-separated JSON requests:
 *   {"id":1,"op":"hello","version":1} -> {"id":1,"ok":true,"version":1,"store":"keychain"}
 *   {"id":2,"op":"list"} -> {"id":2,"ok":true,"domains":["example.com"]}
 *   {"id":3,"op":"get","domain":"example.com"} -> {"id":3,"ok":true,"credential":{...}|null}
 *   {"id":4,"op":"set","domain":"example.com","credential":{"username":"u","password":"p"}} -> {"id":4,"ok":true}
 *   {"id":5,"op":"delete","domain":"example.com"} -> {"id":5,"ok":true,"deleted":true}
 */
export class VaultSocketBackend implements CredentialBackend {
  readonly kind = 'keychain';
  private socket?: net.Socket;
  private connecting?: Promise<net.Socket>;
  private next = 1;
  private pending = new Map<number, { resolve: (r: VaultReply) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }>();
  private buffer = '';

  constructor(
    readonly path: string,
    private readonly timeoutMs = 10_000,
  ) {}

  private connect(): Promise<net.Socket> {
    if (this.socket && !this.socket.destroyed) return Promise.resolve(this.socket);
    if (this.connecting) return this.connecting;
    this.connecting = new Promise<net.Socket>((resolve, reject) => {
      const socket = net.createConnection(this.path);
      socket.setEncoding('utf8');
      socket.once('connect', () => {
        this.socket = socket;
        this.connecting = undefined;
        resolve(socket);
      });
      socket.on('data', (chunk: string) => this.receive(chunk));
      socket.on('error', (err) => {
        this.connecting = undefined;
        this.fail(err);
        reject(err);
      });
      socket.on('close', () => {
        if (this.socket === socket) this.socket = undefined;
        this.fail(new Error('the FLUX app closed the credential channel'));
      });
    });
    return this.connecting;
  }

  private receive(chunk: string) {
    this.buffer += chunk;
    let end: number;
    while ((end = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, end);
      this.buffer = this.buffer.slice(end + 1);
      let reply: VaultReply;
      try {
        reply = JSON.parse(line);
      } catch {
        continue;
      }
      const waiting = this.pending.get(reply.id);
      if (!waiting) continue;
      this.pending.delete(reply.id);
      clearTimeout(waiting.timer);
      waiting.resolve(reply);
    }
  }

  private fail(err: Error) {
    for (const [id, waiting] of this.pending) {
      clearTimeout(waiting.timer);
      waiting.reject(err);
      this.pending.delete(id);
    }
    this.buffer = '';
  }

  private async call(request: Record<string, unknown>): Promise<VaultReply> {
    const socket = await this.connect();
    const id = this.next++;
    const reply = await new Promise<VaultReply>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('the FLUX app did not answer the credential request'));
      }, this.timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      socket.write(JSON.stringify({ id, ...request }) + '\n');
    });
    if (!reply.ok) throw new Error(reply.error || 'credential request refused');
    return reply;
  }

  /** Check the app speaks this protocol before anything is moved into it. */
  async hello(): Promise<{ store: string }> {
    const reply = await this.call({ op: 'hello', version: VAULT_PROTOCOL });
    if (reply.version !== VAULT_PROTOCOL) throw new Error('unsupported credential protocol ' + String(reply.version));
    return { store: String(reply.store ?? 'keychain') };
  }
  async list() {
    const reply = await this.call({ op: 'list' });
    return Array.isArray(reply.domains) ? reply.domains.filter((d): d is string => typeof d === 'string') : [];
  }
  async get(domain: string) {
    const reply = await this.call({ op: 'get', domain: normalizeDomain(domain) });
    return isCredential(reply.credential) ? { username: reply.credential.username, password: reply.credential.password } : undefined;
  }
  async set(domain: string, credential: Credential) {
    await this.call({ op: 'set', domain: normalizeDomain(domain), credential: { username: credential.username, password: credential.password } });
  }
  async delete(domain: string) {
    return (await this.call({ op: 'delete', domain: normalizeDomain(domain) })).deleted === true;
  }
  close() {
    this.socket?.end();
    this.socket = undefined;
  }
}
