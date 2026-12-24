// Site logins for video sites, handed to yt-dlp through an owner-only options file
// (source-info.ts). Passwords are never returned by the API.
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
import { join } from 'node:path';
import { logger } from '../utils/logger.js';
import { env, stateDir } from '../utils/brand.js';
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

  /** Load saved logins. Called once, by the engine at startup, never on import. Never rejects. */
  start(paths = credentialPaths()): Promise<void> {
    this.starting ??= (async () => {
      try {
        this.backend = await openCredentialBackend(paths);
        const loaded = new Map<string, Credential>();
        for (const domain of await this.backend.list()) {
          const credential = await this.backend.get(domain);
          if (credential) loaded.set(normalizeDomain(domain), credential);
        }
        this.credentials = loaded;
        logger.info({ count: loaded.size, store: this.backend.kind }, 'Loaded stored site credentials');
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
    await (await this.ready()).set(key, { username, password });
    this.credentials.set(key, { username, password });
  }

  async remove(domain: string): Promise<boolean> {
    const key = normalizeDomain(domain);
    if (!this.credentials.has(key)) return false;
    await (await this.ready()).delete(key);
    return this.credentials.delete(key);
  }

  // Never exposes passwords
  list(): { domain: string; username: string }[] {
    return [...this.credentials.entries()].map(([domain, cred]) => ({
      domain,
      username: cred.username,
    }));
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
    if (exact) return exact;
    for (const [domain, cred] of this.credentials.entries()) {
      if (hostname.endsWith(`.${domain}`)) return cred;
    }
    return undefined;
  }
}

export const credentialStore = new CredentialStore();
