// Site logins for video sites, handed to yt-dlp on its standard input (source-info.ts), and the
// logins of proxies that transfers use (docs/NETWORK_PRIVACY.md). Passwords are never returned by
// the API.
//
// Proxy logins share the store under keys of their own, `flux-proxy:<uuid>`, which a transfer names
// in its `proxyCredential` field; the transfer itself keeps only the proxy's address. They are
// never listed as site logins and never matched against a site.
//
// Where they are kept (docs/design/CREDENTIAL_STORE.md):
// - By default, the owner-only credentials.json in the engine's state folder, as before.
// - FLUX_CREDENTIAL_STORE=keychain with FLUX_VAULT_SOCKET set: the macOS Keychain, reached through
//   the desktop app. Logins in the file are moved there first (credential-migration.ts) and the
//   file is removed once every one has been read back.
// - FLUX_CREDENTIAL_STORE=file while the app still offers its vault: logins are moved back from the
//   Keychain into the file.
//
// Nothing happens on import. The engine calls start() once at startup.
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { logger } from '../utils/logger.js';
import { env, stateDir } from '../utils/brand.js';
import { rememberLogin } from '../utils/redact.js';
import { readJsonState } from '../utils/durable.js';
import {
  FileCredentialBackend,
  normalizeDomain,
  VaultSocketBackend,
  type Credential,
  type CredentialBackend,
} from './credential-backends.js';
import { migrateToSecureStore, readJournal, rollbackToFile, type MigrationPaths } from './credential-migration.js';

export type { Credential } from './credential-backends.js';

const warn = (details: Record<string, unknown>, message: string) => logger.warn(details, message);

const PROXY_KEY = 'flux-proxy:';
/** Whether a store key holds a proxy login rather than a site login. */
export const isProxyKey = (key: string) => key.startsWith(PROXY_KEY);
/** A new key for a proxy login. */
export const newProxyKey = () => PROXY_KEY + randomUUID();
/** A key a transfer may name in `proxyCredential`. */
export const validProxyKey = (key: unknown): key is string =>
  typeof key === 'string' && /^flux-proxy:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(key);

export function credentialPaths(dir = stateDir()): MigrationPaths {
  return { file: join(dir, 'credentials.json'), journal: join(dir, 'credentials-migration.json') };
}

function fileBackend(paths: MigrationPaths) {
  return new FileCredentialBackend(paths.file, () =>
    readJsonState<Record<string, unknown>>(paths.file, (d, m) => logger.error(d, m)),
  );
}

/** Pick the backend for this run and move logins into it. Never throws: any trouble means the file. */
export async function openCredentialBackend(
  paths: MigrationPaths,
  mode = env('CREDENTIAL_STORE') ?? 'file',
  socket = env('VAULT_SOCKET'),
): Promise<CredentialBackend> {
  if (mode !== 'file' && mode !== 'keychain') {
    logger.error({ mode }, 'Unknown FLUX_CREDENTIAL_STORE; keeping site logins in the credentials file');
    return fileBackend(paths);
  }
  if (mode === 'keychain' && !socket) {
    logger.error('FLUX_CREDENTIAL_STORE=keychain needs the FLUX app (FLUX_VAULT_SOCKET); keeping site logins in the credentials file');
    return fileBackend(paths);
  }
  if (!socket) return fileBackend(paths);

  const vault = new VaultSocketBackend(socket);
  try {
    await vault.hello();
  } catch (err) {
    logger.error({ error: (err as Error).message }, 'The FLUX app did not answer for the Keychain; using the credentials file');
    vault.close();
    return fileBackend(paths);
  }

  if (mode === 'file') {
    const journal = await readJournal(paths.journal).catch(() => undefined);
    if (journal && (journal.state === 'done' || journal.state === 'verified' || journal.state === 'rolling-back')) {
      const result = await rollbackToFile(paths, vault, warn);
      logger.info({ status: result.status }, 'Site logins moved back from the Keychain');
    }
    vault.close();
    return fileBackend(paths);
  }

  const result = await migrateToSecureStore(paths, vault, warn);
  if (result.status === 'migrated')
    logger.info({ count: result.domains.length, resumed: result.resumed, skipped: result.skipped }, 'Site logins moved to the Keychain');
  if (result.status === 'source-unreadable' || result.status === 'failed') {
    vault.close();
    return fileBackend(paths);
  }
  return vault;
}

class CredentialStore {
  private credentials = new Map<string, Credential>();
  private backend?: CredentialBackend;
  private starting?: Promise<void>;
  /** Releases of the redaction registrations for each stored login (utils/redact.ts). */
  private hidden = new Map<string, () => void>();

  private keep(key: string, credential: Credential) {
    this.hidden.get(key)?.();
    this.credentials.set(key, credential);
    // Any log line or message that would echo the password has it removed.
    this.hidden.set(key, rememberLogin(credential.username, credential.password));
  }

  private drop(key: string) {
    this.hidden.get(key)?.();
    this.hidden.delete(key);
    return this.credentials.delete(key);
  }

  /** Load saved logins. Called once, by the engine at startup, never on import. Never rejects. */
  start(paths = credentialPaths()): Promise<void> {
    this.starting ??= (async () => {
      try {
        this.backend = await openCredentialBackend(paths);
        for (const domain of await this.backend.list()) {
          const credential = await this.backend.get(domain);
          if (credential) this.keep(normalizeDomain(domain), credential);
        }
        const proxies = [...this.credentials.keys()].filter(isProxyKey).length;
        logger.info({ count: this.credentials.size - proxies, proxies, store: this.backend.kind }, 'Loaded stored site credentials');
      } catch (err) {
        logger.error({ err }, 'Failed to load credentials');
      }
    })();
    return this.starting;
  }

  /** Where logins are kept in this run: 'file' or 'keychain'. */
  get kind() {
    return this.backend?.kind ?? 'file';
  }

  private async ready() {
    await this.start();
    if (!this.backend) throw new Error('Site logins are not available');
    return this.backend;
  }

  async set(domain: string, username: string, password: string) {
    const key = normalizeDomain(domain);
    if (isProxyKey(key)) throw new Error('That name is reserved for proxy logins.');
    await (await this.ready()).set(key, { username, password });
    this.keep(key, { username, password });
  }

  async remove(domain: string): Promise<boolean> {
    const key = normalizeDomain(domain);
    if (isProxyKey(key) || !this.credentials.has(key)) return false;
    await (await this.ready()).delete(key);
    return this.drop(key);
  }

  // Never exposes passwords, and never lists proxy logins.
  list(): { domain: string; username: string }[] {
    return [...this.credentials.entries()]
      .filter(([domain]) => !isProxyKey(domain))
      .map(([domain, cred]) => ({ domain, username: cred.username }));
  }

  /** A proxy login, by its key. */
  proxyLogin(key: string): Credential | undefined {
    return isProxyKey(key) ? this.credentials.get(key) : undefined;
  }

  /** Keys of the proxy logins in the store. */
  proxyKeys(): string[] {
    return [...this.credentials.keys()].filter(isProxyKey);
  }

  /**
   * Keeps a proxy login under `key`. It can be used at once; the returned promise settles when the
   * store has saved it (and rejects if it could not, in which case it lasts until the engine stops).
   */
  setProxyLogin(key: string, credential: Credential): Promise<void> {
    if (!isProxyKey(key)) return Promise.reject(new Error('Not a proxy login key'));
    this.keep(key, { username: credential.username, password: credential.password });
    return this.ready().then((backend) => backend.set(key, { username: credential.username, password: credential.password }));
  }

  /** Forgets a proxy login in memory only, after the store could not save it. */
  forgetProxyLogin(key: string) {
    if (isProxyKey(key)) this.drop(key);
  }

  async removeProxyLogin(key: string): Promise<void> {
    if (!isProxyKey(key) || !this.credentials.has(key)) return;
    await (await this.ready()).delete(key);
    this.drop(key);
  }

  // Matches exact hostname or a stored parent domain (example.com matches www.example.com)
  getForUrl(url: string): Credential | undefined {
    let hostname: string;
    try {
      hostname = new URL(url).hostname.toLowerCase();
    } catch {
      return undefined;
    }
    const exact = this.credentials.get(hostname);
    if (exact && !isProxyKey(hostname)) return exact;
    for (const [domain, cred] of this.credentials.entries()) {
      if (!isProxyKey(domain) && hostname.endsWith(`.${domain}`)) return cred;
    }
    return undefined;
  }
}

export const credentialStore = new CredentialStore();
