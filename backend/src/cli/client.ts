import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, writeFileSync, readFileSync, unlinkSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import ora from 'ora';
import { debug, isDebug } from './debug.js';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { env } from '../utils/brand.js';
import { tokenFile } from '../utils/auth.js';
import { redactText } from '../utils/redact.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const BACKEND_ROOT = resolve(__dirname, '..', '..');

let API_PORT = Number(env('PORT')) || 3001;
// The desktop app uses the next port when 3001 is taken; the CLI looks there too unless a port is set.
let chosenPort = Boolean(Number(env('PORT')));
let API_HOST = env('HOST') || '127.0.0.1';
export let API_BASE = `http://${API_HOST}:${API_PORT}`;

/** --port and --host, which win over FLUX_PORT and FLUX_HOST (or KELEX_PORT and KELEX_HOST). */
export function useEngineAt(port?: string, host?: string): void {
  if (port !== undefined) {
    const value = Number(port);
    if (!Number.isInteger(value) || value < 1 || value > 65535) throw new Error(`--port must be a port number, not "${port}".`);
    API_PORT = value;
    chosenPort = true;
  }
  if (host !== undefined) API_HOST = host;
  API_BASE = `http://${API_HOST}:${API_PORT}`;
}

const PID_FILE = resolve(BACKEND_ROOT, '.flux-backend.pid');
// Written by the CLI before the FLUX rename; still honoured by `flx server stop`.
const LEGACY_PID_FILE = resolve(BACKEND_ROOT, '.kelex-backend.pid');

let backendProcess: ChildProcess | null = null;

function findBackendEntry(): [string, string[]] | null {
  const dist = resolve(BACKEND_ROOT, 'dist', 'index.js');
  if (existsSync(dist)) {
    return ['node', [dist]];
  }

  const tsx = resolve(BACKEND_ROOT, 'node_modules', '.bin', 'tsx');
  const src = resolve(BACKEND_ROOT, 'src', 'index.ts');
  if (existsSync(tsx) && existsSync(src)) {
    return [tsx, [src]];
  }

  return null;
}

async function waitForBackend(timeoutMs = 30000, exited?: () => number | null): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${API_BASE}/health`, { signal: AbortSignal.timeout(500) });
      if (res.ok) return true;
    } catch (err) {
      debug('health check failed:', err instanceof Error ? err.message : err);
    }
    if (exited?.() !== null && exited?.() !== undefined) return false;
    await new Promise(r => setTimeout(r, 250));
  }
  return false;
}

/** Whether a FLUX Engine (not some other program) answers on `port`. */
async function engineAt(port: number): Promise<boolean> {
  try {
    const res = await fetch(`http://${API_HOST}:${port}/health`, { signal: AbortSignal.timeout(500) });
    const health = (await res.json()) as { product?: string; service?: string };
    return res.ok && (health.product === 'flux' || health.service === 'kelex');
  } catch {
    return false;
  }
}

export async function ensureBackend(): Promise<void> {
  if (await waitForBackend(1000)) {
    debug('backend already running at', API_BASE);
    return;
  }
  // The app's engine, on the next port because something else had 3001.
  if (!chosenPort && API_PORT < 65535 && (await engineAt(API_PORT + 1))) {
    useEngineAt(String(API_PORT + 1));
    debug('backend already running at', API_BASE);
    return;
  }

  const entry = findBackendEntry();
  if (!entry) {
    throw new Error('Could not find backend entry point. Run from the backend directory.');
  }

  const spinner = ora('Starting FLUX Engine...').start();
  const [cmd, args] = entry;
  debug('spawning backend:', cmd, args.join(' '));

  backendProcess = spawn(cmd, args, {
    cwd: BACKEND_ROOT,
    stdio: isDebug() ? 'inherit' : 'ignore',
    detached: true,
    // The engine reads FLUX_PORT before PORT, so both name the port this CLI then waits on.
    env: { ...process.env, FLUX_PORT: String(API_PORT), PORT: String(API_PORT), HOST: API_HOST },
  });

  if (backendProcess.pid) {
    writeFileSync(PID_FILE, String(backendProcess.pid));
  }

  let exitCode: number | null = null;
  backendProcess.once('exit', (code) => (exitCode = code ?? -1));
  backendProcess.unref();

  const ready = await waitForBackend(30000, () => exitCode);
  if (!ready) {
    spinner.fail('Backend failed to start');
    // utils/engine-lock.ts: another engine is using the same download folder.
    if (exitCode === 75)
      throw new Error('Another FLUX Engine is already using this download folder. Quit it (flx server stop) or set FLUX_PORT to its port.');
    throw new Error('Backend failed to start in time. Run with --debug to see logs.');
  }
  spinner.succeed(`Backend ready at ${API_BASE}`);
}

export function stopBackend(): void {
  if (backendProcess && !backendProcess.killed) {
    try {
      backendProcess.kill('SIGTERM');
    } catch { /* ignore */ }
  }

  for (const file of [PID_FILE, LEGACY_PID_FILE]) {
    if (!existsSync(file)) continue;
    try {
      const pid = Number(readFileSync(file, 'utf8').trim());
      if (pid) {
        process.kill(pid, 'SIGTERM');
      }
    } catch { /* ignore */ }
    try {
      unlinkSync(file);
    } catch { /* ignore */ }
  }
}

let token: string | undefined;
/** The engine token: FLUX_TOKEN, else the owner-only file the engine writes on first start. */
export function engineToken(): string {
  if (token) return token;
  const configured = env('TOKEN');
  if (configured) return (token = configured);
  try {
    return (token = readFileSync(tokenFile(), 'utf8').trim());
  } catch {
    throw new Error(`Cannot read the FLUX Engine token at ${tokenFile()}. Start the engine with "flx server start" or open FLUX.`);
  }
}

export const authHeaders = (): Record<string, string> => ({ Authorization: 'Bearer ' + engineToken() });

let verified: Promise<void> | undefined;
/**
 * Confirms that the engine on API_PORT knows the token before the token is sent: it must answer a
 * random challenge with an HMAC bound to this port. Something else listening there learns nothing.
 */
export function verifyEngine(): Promise<void> {
  verified ??= (async () => {
    const challenge = randomBytes(16).toString('hex');
    let health: { auth?: string; proof?: string | null };
    let res: Response;
    try {
      res = await fetch(`${API_BASE}/health?challenge=${challenge}`, { signal: AbortSignal.timeout(3000) });
    } catch (err) {
      throw new Error(`Cannot reach backend at ${API_BASE}: ${extractErrorMessage(err)}`);
    }
    try {
      health = (await res.json()) as typeof health;
    } catch {
      throw new Error(`Port ${API_PORT} is used by another program, not the FLUX Engine. Set FLUX_PORT to the engine's port.`);
    }
    if (health.auth !== 'token')
      throw new Error(`The FLUX Engine on port ${API_PORT} is older than this CLI. Restart it: flx server stop, then flx server start.`);
    const key = createHash('sha256').update(engineToken()).digest();
    const expected = createHmac('sha256', key).update(`flux-proof:${API_PORT}:${challenge}`).digest('hex');
    if (health.proof !== expected)
      throw new Error(
        `Port ${API_PORT} is answered by a program that could not prove it is your FLUX Engine, so nothing was sent. ` +
          'If you restarted FLUX with a new token, run the command again.',
      );
  })().catch((err) => {
    verified = undefined;
    throw err;
  });
  return verified;
}

/** Request and response bodies for --debug, with passwords, tokens and logins in URLs replaced. */
export function redact(body: string): string {
  return redactText(body.replace(/("(?:password|token|secret)"\s*:\s*)"(?:[^"\\]|\\.)*"/gi, '$1"[hidden]"'));
}

function extractErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'string') return err;
  return JSON.stringify(err);
}

export async function api(path: string, options: RequestInit = {}): Promise<any> {
  const url = `${API_BASE}${path}`;
  debug(`${options.method || 'GET'} ${url}`);
  if (options.body) debug('body:', redact(String(options.body)));

  await verifyEngine();
  let res: Response;
  try {
    res = await fetch(url, { ...options, headers: { ...authHeaders(), ...(options.headers as Record<string, string>) } });
  } catch (err) {
    debug('fetch error:', err);
    throw new Error(`Cannot reach backend at ${API_BASE}: ${extractErrorMessage(err)}`);
  }

  const text = await res.text();
  debug(`response ${res.status}:`, redact(text.slice(0, 500)));

  if (!res.ok) {
    let message = text;
    try {
      const json = JSON.parse(text);
      message = json.message || json.error || JSON.stringify(json);
    } catch {
      // keep raw text
    }
    throw new Error(`HTTP ${res.status}: ${message}`);
  }

  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }
  return text;
}

export async function apiPost(path: string, body?: unknown): Promise<any> {
  const options: RequestInit = { method: 'POST' };
  if (body !== undefined) {
    options.headers = { 'Content-Type': 'application/json' };
    options.body = JSON.stringify(body);
  }
  return api(path, options);
}

export async function apiDelete(path: string): Promise<any> {
  return api(path, { method: 'DELETE' });
}
