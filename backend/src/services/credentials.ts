import { mkdir, readFile, writeFile, rename } from 'fs/promises';
import { join } from 'path';
import os from 'os';
import { logger } from '../utils/logger.js';

const DOWNLOAD_DIR = process.env.DOWNLOAD_DIR || join(os.homedir(), 'kelex-downloads');
const STATE_DIR = join(DOWNLOAD_DIR, '.kelex');
const CREDENTIALS_FILE = join(STATE_DIR, 'credentials.json');

interface StoredCredential {
  username: string;
  password: string;
}

class CredentialStore {
  private credentials: Map<string, StoredCredential> = new Map();

  constructor() {
    this.loadState();
  }

  private async loadState() {
    try {
      const raw = await readFile(CREDENTIALS_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Record<string, StoredCredential>;
      for (const [domain, cred] of Object.entries(parsed)) {
        if (cred && typeof cred.username === 'string' && typeof cred.password === 'string') {
          this.credentials.set(domain.toLowerCase(), cred);
        }
      }
      logger.info({ count: this.credentials.size }, 'Loaded stored site credentials');
    } catch (err: any) {
      if (err.code !== 'ENOENT') {
        logger.error({ err }, 'Failed to load credentials');
      }
    }
  }

  private async flushState() {
    try {
      await mkdir(STATE_DIR, { recursive: true });
      const data: Record<string, StoredCredential> = {};
      for (const [domain, cred] of this.credentials.entries()) {
        data[domain] = cred;
      }
      const tmp = `${CREDENTIALS_FILE}.tmp`;
      await writeFile(tmp, JSON.stringify(data, null, 2));
      await rename(tmp, CREDENTIALS_FILE);
    } catch (err) {
      logger.error({ err }, 'Failed to save credentials');
    }
  }

  set(domain: string, username: string, password: string) {
    this.credentials.set(domain.toLowerCase().trim(), { username, password });
    void this.flushState();
  }

  remove(domain: string): boolean {
    const ok = this.credentials.delete(domain.toLowerCase().trim());
    if (ok) void this.flushState();
    return ok;
  }

  // Never exposes passwords
  list(): { domain: string; username: string }[] {
    return [...this.credentials.entries()].map(([domain, cred]) => ({
      domain,
      username: cred.username,
    }));
  }

  // Matches exact hostname or a stored parent domain (example.com matches www.example.com)
  getForUrl(url: string): StoredCredential | undefined {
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
