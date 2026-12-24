// Moving site logins from the plaintext file into a secure store, and back.
//
// Rules (docs/design/CREDENTIAL_STORE.md):
// - Nothing is lost if the process stops at any point. The file is removed only after every
//   login has been written to the store and read back identical.
// - Running it again is harmless: a stopped migration resumes, a finished one has nothing to do.
// - A file that cannot be read is left exactly as it is, and the store is not written.
// - A rollback writes the logins back to the file, reads it back, and only then empties the store.
//
// Progress is kept in a journal next to the file. It names domains only, never usernames or
// passwords, and is written like every other state file (atomic, 0600).
import { readFile, rm } from 'node:fs/promises';
import { writeJsonDurably } from '../utils/durable.js';
import {
  readCredentialsFile,
  removePlaintext,
  sameCredential,
  type Credential,
  type CredentialBackend,
} from './credential-backends.js';

export const MIGRATION_ID = 'credentials-file-to-secure-store';
export const MIGRATION_VERSION = 1;

type JournalState = 'copying' | 'verified' | 'done' | 'rolling-back' | 'rolled-back';

export interface Journal {
  migration: typeof MIGRATION_ID;
  version: number;
  target: string;
  state: JournalState;
  domains: string[];
  /** Entries in the file that were not a username and password, kept in `<file>.skipped.json`. */
  skipped: number;
  updatedAt: string;
}

export type MigrationResult =
  | { status: 'nothing-to-migrate' }
  | { status: 'migrated'; domains: string[]; resumed: boolean; skipped: number }
  | { status: 'source-unreadable'; error: string }
  | { status: 'failed'; error: string; copied: string[] };

export type RollbackResult =
  | { status: 'nothing-to-roll-back' }
  | { status: 'rolled-back'; domains: string[] }
  | { status: 'file-unreadable'; error: string }
  | { status: 'failed'; error: string };

export interface MigrationPaths {
  /** credentials.json */
  file: string;
  /** credentials-migration.json */
  journal: string;
}

type Log = (details: Record<string, unknown>, message: string) => void;

/** The journal, or undefined when there is none or it is not one of ours. Never writes. */
export async function readJournal(file: string): Promise<Journal | undefined> {
  let j: Partial<Journal>;
  try {
    j = JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return undefined;
  }
  if (!j || j.migration !== MIGRATION_ID || typeof j.version !== 'number' || !Array.isArray(j.domains)) return undefined;
  if (j.version > MIGRATION_VERSION) throw new Error(`the credential migration journal is from a newer FLUX (version ${j.version})`);
  return j as Journal;
}

async function writeJournal(paths: MigrationPaths, journal: Omit<Journal, 'migration' | 'version' | 'updatedAt'>) {
  const full: Journal = { migration: MIGRATION_ID, version: MIGRATION_VERSION, ...journal, updatedAt: new Date().toISOString() };
  await writeJsonDurably(paths.journal, full);
  return full;
}

/** Write each login to the store and read it back. Throws on the first one that does not match. */
async function copyVerified(entries: Map<string, Credential>, target: CredentialBackend, copied: string[]) {
  for (const [domain, credential] of entries) {
    await target.set(domain, credential);
    if (!sameCredential(await target.get(domain), credential))
      throw new Error(`the stored login for ${domain} did not read back as written`);
    copied.push(domain);
  }
  const present = new Set(await target.list());
  const missing = [...entries.keys()].filter((d) => !present.has(d));
  if (missing.length) throw new Error(`the store does not list ${missing.join(', ')}`);
}

/** Move every login in `paths.file` into `target`. Safe to call on every start. */
export async function migrateToSecureStore(paths: MigrationPaths, target: CredentialBackend, log: Log): Promise<MigrationResult> {
  const journal = await readJournal(paths.journal);
  const source = await readCredentialsFile(paths.file);

  if (source.state === 'unreadable') {
    log({ file: paths.file, error: source.error }, 'Site logins were not moved to the Keychain: the file could not be read and was left as it is');
    return { status: 'source-unreadable', error: source.error };
  }
  if (source.state === 'missing') {
    // Stopped after the copy was verified but before the journal said so: finish the clean-up.
    if (journal?.state === 'verified') {
      await removePlaintext(paths.file);
      await writeJournal(paths, { target: journal.target, state: 'done', domains: journal.domains, skipped: journal.skipped });
      return { status: 'migrated', domains: journal.domains, resumed: true, skipped: journal.skipped };
    }
    return { status: 'nothing-to-migrate' };
  }

  const resumed = journal?.state === 'copying' || journal?.state === 'verified';
  const domains = [...source.entries.keys()];
  const skipped = Object.keys(source.skipped).length;
  const copied: string[] = [];
  try {
    await writeJournal(paths, { target: target.kind, state: 'copying', domains, skipped });
    await copyVerified(source.entries, target, copied);
    if (skipped) await writeJsonDurably(paths.file.replace(/\.json$/, '') + '.skipped.json', source.skipped);
    await writeJournal(paths, { target: target.kind, state: 'verified', domains, skipped });
  } catch (err) {
    const error = (err as Error).message;
    log({ error, copied: copied.length, of: domains.length }, 'Moving site logins to the Keychain stopped; the file is kept and the move will be tried again');
    return { status: 'failed', error, copied };
  }
  await removePlaintext(paths.file);
  await writeJournal(paths, { target: target.kind, state: 'done', domains, skipped });
  return { status: 'migrated', domains, resumed, skipped };
}

/**
 * Put every login in `source` back into the plaintext file, then remove them from `source`.
 * Logins already in the file win: the file is only written while the secure store is not in use,
 * so anything in it is newer.
 */
export async function rollbackToFile(paths: MigrationPaths, source: CredentialBackend, log: Log): Promise<RollbackResult> {
  const existing = await readCredentialsFile(paths.file);
  if (existing.state === 'unreadable') {
    log({ file: paths.file, error: existing.error }, 'Site logins were not moved back from the Keychain: the file could not be read and was left as it is');
    return { status: 'file-unreadable', error: existing.error };
  }
  try {
    const domains = await source.list();
    if (!domains.length) {
      await rm(paths.journal, { force: true });
      return { status: 'nothing-to-roll-back' };
    }
    const merged = new Map<string, Credential>();
    for (const domain of domains) {
      const credential = await source.get(domain);
      if (credential) merged.set(domain, credential);
    }
    const kept: Record<string, unknown> = existing.state === 'ok' ? { ...existing.skipped } : {};
    if (existing.state === 'ok') for (const [domain, credential] of existing.entries) merged.set(domain, credential);
    await writeJournal(paths, { target: source.kind, state: 'rolling-back', domains: [...merged.keys()], skipped: 0 });
    await writeJsonDurably(paths.file, { ...kept, ...Object.fromEntries(merged) });
    const back = await readCredentialsFile(paths.file);
    if (back.state !== 'ok' || [...merged].some(([d, c]) => !sameCredential(back.entries.get(d), c)))
      throw new Error('the credentials file did not read back as written');
    for (const domain of domains) await source.delete(domain);
    await writeJournal(paths, { target: source.kind, state: 'rolled-back', domains: [...merged.keys()], skipped: 0 });
    return { status: 'rolled-back', domains: [...merged.keys()] };
  } catch (err) {
    const error = (err as Error).message;
    log({ error }, 'Moving site logins back to the file stopped; the Keychain copies are kept');
    return { status: 'failed', error };
  }
}
