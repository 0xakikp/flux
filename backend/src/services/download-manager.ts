import { chmod, mkdir, unlink, lstat, stat, writeFile, rename, readdir, realpath, link, copyFile, rm } from 'node:fs/promises';
import { constants } from 'node:fs';
import { safeName, browserName, fileInfo, sessionJar } from './source-info.js';
import { stripVTControlCharacters } from 'node:util';
import { dirname, join, basename, extname, resolve, sep } from 'node:path';
import net from 'node:net';
import { randomUUID } from 'node:crypto';
import { logger } from '../utils/logger.js';
import { downloadRoot, env, partialPrefix, stateDir, stateDirNames } from '../utils/brand.js';
import { blockWrites, readJsonState, UnreadableStateError, writeJsonDurably } from '../utils/durable.js';
import { quarantine } from '../utils/quarantine.js';
import { parseRate } from '../utils/rate.js';
import {
  effectiveSettings,
  fixedSettings,
  settingDefaults,
  settingValue,
  storedSettings,
  type EngineSettings,
  type SettingName,
} from '../utils/settings.js';
import type { BrowserCookie, Download, DownloadCreateInput } from '../models/download.js';
import { broadcastProgress, broadcastRemoved } from '../websocket/progress.js';
import { resolveBinary } from '../utils/dependencies.js';
import { availableName, directoryNames, fetchedTorrent, hasRoute, inferType, isMediaPage, transfer } from './transfer.js';
import { bandwidthGate, type GateLease } from './bandwidth.js';
import { describeNetworkFailure, networkFailure, type NetworkFailure } from '../utils/network-failure.js';
import { execTool, toolEnv } from '../utils/children.js';
import { AwakeClock } from '../utils/clock.js';
import { DestinationRefused, hostKind, isOrigin, storedPolicy } from '../utils/destinations.js';
import { NetworkWaits } from './network-wait.js';
import { credentialStore, newProxyKey, validProxyKey } from './credentials.js';
import { HIDDEN, ProxyAddressError, publicProxy, redactLogLine, redactText, rememberLogin, splitProxy, withLogin, type ProxyLogin } from '../utils/redact.js';
import { leaseProxy, routeProxy, type ToolProxy } from './tool-options.js';
import type { FetchRoute } from './routed-fetch.js';

/** Where the person turns the Tor default on or off, for messages. */
export const TOR_SETTING = 'Settings › Privacy › "Use Tor for new downloads"';

/**
 * A download FLUX will not add or start because its route cannot be kept: a torrent with Tor or a
 * proxy, a proxy address it cannot use, a proxy login that is gone. It is never started without
 * the route instead.
 */
export class RouteRefusal extends Error {}

// Short tools in their own process groups, so none outlives a killed engine (utils/children.ts).
const execFileAsync = execTool;
const logClock = new Intl.DateTimeFormat('en-GB', { timeStyle: 'medium', hour12: false });
const timeout = /timed?\s*out|timeout|network is unreachable|connection reset|curl:\s*\(28\)/i;
const permanent =
  /certificate|certificat|self.signed|unsupported url|not installed|ENOENT|HTTP(?: Error)? (?:400|401|404|410)|error: 404|requested format is not available|DRM protected|No peers sent data|unsupported proxy|does not give a browser session or site login to FFmpeg/i;

function legacyCookies(raw: string, url: URL): BrowserCookie[] {
  return raw.split(';').flatMap((pair) => {
    const eq = pair.indexOf('=');
    return eq < 1
      ? []
      : [
          {
            name: pair.slice(0, eq).trim(),
            value: pair.slice(eq + 1),
            secure: url.protocol === 'https:',
            path: url.pathname || '/',
          },
        ];
  });
}

// TCP-connect probe of a proxy's host:port (used to check whether Tor is up)
export function probeTcp(proxyUrl: string, timeoutMs = 3000): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const u = new URL(proxyUrl);
      const port = Number(u.port) || (u.protocol.startsWith('socks') ? 9050 : 8080);
      const socket = net.connect({ host: u.hostname, port }, () => {
        socket.destroy();
        resolve(true);
      });
      socket.setTimeout(timeoutMs, () => {
        socket.destroy();
        resolve(false);
      });
      socket.on('error', () => {
        socket.destroy();
        resolve(false);
      });
    } catch {
      resolve(false);
    }
  });
}

const DEFAULT_DOWNLOAD_DIR = downloadRoot();
const DOWNLOAD_DIR = DEFAULT_DOWNLOAD_DIR;
const STATE_DIR = stateDir(DOWNLOAD_DIR);
const THUMB_DIR = join(STATE_DIR, 'thumbnails');
const torrentFile = (id: string) => join(STATE_DIR, 'torrents', basename(id) + '.torrent');
const previewVideo = /\.(mp4|m4v|mkv|avi|mov|webm|flv)$/i;
const previewImage = /\.(png|jpe?g|gif|webp|avif|bmp|tiff?)$/i;
const STATE_FILE = join(STATE_DIR, 'state.json');
// 1: the queue and transfer limits. 2: adds `settings` (concurrency, retries, Tor default).
// Version 1 files load as they are, with default settings.
// 2: engine settings. 3: the queue's order. 4: settings.totalLimit (one download limit shared by
// all web downloads). Older files load with it off, which is how they behaved.
// 5: settings.networkWait and settings.resumeOnLaunch, `active` (the transfers running or waiting
// for the network when the file was saved, in the order they started), and per transfer the
// waiting fields. Older files load with a 30-minute wait and resumeOnLaunch off, which keeps how
// they started; without `active`, only transfers saved as running (after a crash) count as active.
// 6: a job's `proxy` is the address only; its login moved to the credential store, named by
// `proxyCredential` (docs/NETWORK_PRIVACY.md). Logins in older files move at load, on every load
// until the store has saved them, and the backup copy is rewritten without them. Torrents created
// from now on store `useTor: false` (direct), which older engines read as before.
const STATE_VERSION = 6;
const PROGRESS_SAVE_MS = 15000;

/** "9 seconds", "30 minutes", "2 hours". */
function span(ms: number) {
  const seconds = Math.max(1, Math.round(ms / 1000));
  if (seconds < 90) return seconds + (seconds === 1 ? ' second' : ' seconds');
  const minutes = Math.round(seconds / 60);
  if (minutes < 90) return minutes + (minutes === 1 ? ' minute' : ' minutes');
  const hours = Math.round(minutes / 6) / 10;
  return hours + (hours === 1 ? ' hour' : ' hours');
}

/** What the person is told when a routed or gated web download turns out to be a torrent or Metalink file. */
function keptNote(kind: 'torrent' | 'metalink', download: Download) {
  const route = download.useTor ? 'Tor' : download.proxy ? 'your proxy' : undefined;
  const without = download.useTor ? 'Tor' : 'the proxy';
  if (kind === 'metalink')
    return (
      'This link gave a Metalink file (a list of mirrors), not the file itself. FLUX saved it and did not follow it, because ' +
      (route ? 'the mirrors it lists might not be reached through ' + route : 'its mirrors would not share the total download limit') +
      '. Open the saved file to see the mirror links, and add the one you want.'
    );
  return (
    'This link gave a torrent file, not the file itself. FLUX saved it and did not start it, because ' +
    (route
      ? 'this download goes through ' + route + ' and BitTorrent peer traffic would not'
      : 'BitTorrent peer traffic cannot share the total download limit') +
    '. To download what it describes, add the saved file in New download as "Torrent file from device"' +
    (route ? '; that torrent then connects to peers directly, without ' + without + '.' : '.')
  );
}

/** A setting that cannot be changed, with the HTTP status that says why. */
export class SettingError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 409,
  ) {
    super(message);
  }
}

function getCategoryFolder(filename: string, type: string, category?: string): string {
  if (category && category !== 'General') return category;
  const ext = extname(filename).toLowerCase();

  if (type === 'torrent' || type === 'magnet' || ext === '.torrent') return 'Torrents';
  if (type === 'youtube' || ['.mp4', '.mkv', '.webm', '.avi', '.mov', '.flv', '.m4v'].includes(ext))
    return 'Videos';
  if (['.mp3', '.flac', '.wav', '.aac', '.m4a', '.ogg', '.opus'].includes(ext)) return 'Audio';
  if (
    [
      '.pdf',
      '.doc',
      '.docx',
      '.xls',
      '.xlsx',
      '.ppt',
      '.pptx',
      '.txt',
      '.zip',
      '.rar',
      '.7z',
      '.gz',
      '.iso',
      '.dmg',
    ].includes(ext)
  )
    return 'Documents';

  return 'General';
}

// Unpacking every archive was a hidden default that doubled disk use and could plant links that
// point outside the download folder. It is now opt-in (FLUX_AUTO_EXTRACT=1), and archives whose
// contents include links are refused.
async function tryExtractArchive(outputPath: string): Promise<string | null> {
  if (!/^(1|true|yes)$/i.test(env('AUTO_EXTRACT') || '')) return null;
  const ext = extname(outputPath).toLowerCase();
  if (ext !== '.zip' && ext !== '.gz' && ext !== '.tar.gz') return null;

  const dir = dirname(outputPath);
  const base = basename(outputPath, ext);
  const extractDir = join(dir, `${base}_extracted`);
  const staging = join(dir, `.${base}_extracting-${process.pid}`);
  try {
    await mkdir(staging, { recursive: true });
    if (ext === '.zip') await execFileAsync('unzip', ['-nq', outputPath, '-d', staging]);
    else await execFileAsync('tar', ['-xzf', outputPath, '-C', staging]);
    if (await containsLink(staging)) {
      logger.warn({ outputPath }, 'Archive not extracted: it contains links');
      return null;
    }
    await rename(staging, extractDir);
    await quarantine(extractDir);
    logger.info({ outputPath, extractDir }, 'Extracted archive');
    return extractDir;
  } catch (err: any) {
    logger.warn({ outputPath, err: err.message }, 'Archive extraction skipped');
    return null;
  } finally {
    await rm(staging, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function containsLink(dir: string): Promise<boolean> {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) return true;
    if (entry.isDirectory() && (await containsLink(join(dir, entry.name)))) return true;
  }
  return false;
}

class DownloadManager {
  private static MAX_LOG_LINES = 200;
  private downloads: Map<string, Download> = new Map();
  private attempts = new Map<string, { controller: AbortController; done: Promise<void> }>();
  private refusedSave = false;
  /** How far each transfer had got when it last failed (bytes), to tell a new failure from a repeat. */
  private progressMark = new Map<string, number>();
  private removing = new Set<string>();
  private sessions = new Map<string, BrowserCookie[]>();
  /**
   * Retries and network checks are timed on the awake clock (utils/clock.ts): sleep does not
   * count, and setting the wall clock neither brings them forward nor holds them back.
   */
  private clock = new AwakeClock();
  /** When each scheduled retry or network check is due, on the awake clock. */
  private retryAt = new Map<string, number>();
  private thumbnails = new Map<string, Promise<string | undefined>>();
  private thumbnailQueue: Promise<unknown> = Promise.resolve();
  private flushing = false;
  private stopping = false;
  private logs: Map<string, string[]> = new Map();
  private torRetried: Set<string> = new Set();
  private queue: string[] = [];
  /** Each transfer's current wait for the network: when it began and its backoff (services/network-wait.ts). */
  private networkWaits = new NetworkWaits(this.clock);
  /** The transfers running or waiting at quit, noted before shutdown pauses them (saved as `active`). */
  private quitActive?: string[];

  private loaded = false;
  private dirty = false;
  // Progress alone (bytes, speed, peers) is saved at most every PROGRESS_SAVE_MS. After a crash a
  // resumed transfer measures its partial file again, so stale progress costs nothing, while
  // rewriting a large queue every second did. Anything else is saved within a second.
  private moved = false;
  private savedAt = 0;
  private highThroughput = true;
  private uploadLimit: string = env('MAX_UPLOAD') || '1K';
  private speedLimitBps = 0; // 0 = unlimited
  // socks5h: names resolve through Tor, so DNS lookups do not leak outside it. FLUX_TOR_PROXY can
  // carry a login (for Tor's stream isolation): it stays in memory. Jobs, the API and logs get the
  // address only (torPublic), and routeOf() puts the login back for the tools.
  private torProxy = env('TOR_PROXY') || 'socks5h://127.0.0.1:9050';
  private readonly torPublic = publicProxy(this.torProxy) || this.torProxy;
  /**
   * Saved proxies (login included) whose login the credential store could not take at load, by
   * job id. They stay in state.json as they were, and FLUX tries again at the next start; the job
   * itself, and so the API and the socket, has the address only.
   */
  private unmovedLogins = new Map<string, string>();
  /** state.json.bak still holds proxy logins moved out of state.json: rewrite it after the next save. */
  private staleBackup = false;
  // Settings chosen in the app and saved with the queue. A variable in `fixed` overrides one.
  private stored: EngineSettings = { ...settingDefaults };
  private readonly fixed = fixedSettings();

  /** The Tor proxy's address, without any login. */
  getTorProxy(): string {
    return this.torPublic;
  }

  /** Whether another client can use the Tor proxy without knowing its login. */
  torProxyRequiresAuth(): boolean {
    try {
      return !!splitProxy(this.torProxy).login;
    } catch {
      // A client must refuse an unusable route, even if the public address still looks valid.
      return true;
    }
  }

  /**
   * The route of one of the engine's own requests (a feed check, the torrent search, a source
   * lookup, an extractor update): Tor when `useTor` is true or, when it is not given, when Tor is
   * the default for new downloads (TOR_SETTING). Undefined means direct. The route carries the
   * full Tor proxy, login included, for curl's standard input only.
   */
  lookupRoute(useTor?: boolean, chosen = 'the Tor choice for this request'): FetchRoute | undefined {
    if (!(useTor ?? this.settings().torDefault)) return undefined;
    return { proxy: this.torProxy, label: 'Tor', setting: useTor === undefined ? TOR_SETTING : chosen, address: 'FLUX_TOR_PROXY' };
  }

  /**
   * The proxy for a lookup outside a transfer (New download's source check, the video search),
   * as the tools take it: `proxy` when the caller gave one, otherwise Tor per lookupRoute(). For
   * yt-dlp (`extractor`), a route other than a plain http:// proxy without a login goes through
   * the gate, as media transfers do (carryRoute), so neither FFmpeg nor yt-dlp's JavaScript
   * runtime gets a SOCKS route it would ignore, or the person's login in its environment.
   * Throws RouteRefusal if the route cannot be kept. Call close() when the lookup ends.
   */
  async lookupProxy(
    options: { proxy?: string; useTor?: boolean; extractor?: boolean },
  ): Promise<{ proxy?: ToolProxy; close: () => void }> {
    const none = () => undefined;
    const route = options.proxy || this.lookupRoute(options.useTor)?.proxy;
    if (!route) return { close: none };
    let parts: ReturnType<typeof splitProxy>;
    try {
      parts = splitProxy(route);
    } catch (err) {
      throw new RouteRefusal(
        (err instanceof ProxyAddressError ? err.message : 'The proxy address is not valid.') +
          ' FLUX did not look the source up rather than connect without the proxy.',
      );
    }
    if (!options.extractor || (/^http:\/\//i.test(route) && !parts.login)) return { proxy: routeProxy(route), close: none };
    const lease = await bandwidthGate.open('lookup-' + randomUUID(), { upstream: route, metered: false }).catch(() => undefined);
    if (!lease)
      throw new RouteRefusal(
        'The video extractor cannot use this proxy, so FLUX did not look the source up rather than connect without it. ' +
          'Use Tor, an HTTP proxy or a SOCKS5 proxy.',
      );
    return { proxy: leaseProxy(lease), close: () => lease.close() };
  }

  /**
   * A transfer's route, login included, from memory: its proxy with the login from the credential
   * store, or the full Tor proxy. Throws RouteRefusal if the login is gone, so the transfer never
   * goes to the proxy without it, or around it.
   */
  private routeOf(download: Download): string | undefined {
    if (!download.proxy) return undefined;
    const unmoved = this.unmovedLogins.get(download.id);
    if (unmoved) return unmoved;
    if (download.useTor && download.proxy === this.torPublic) return this.torProxy;
    if (!download.proxyCredential) return download.proxy;
    const login = credentialStore.proxyLogin(download.proxyCredential);
    if (!login)
      throw new RouteRefusal(
        "The login for this download's proxy is no longer stored, so FLUX did not start it: without the login " +
          'the proxy would refuse it, and FLUX never connects directly instead. Add the download again with the proxy address and its login.',
      );
    return withLogin(download.proxy, { user: login.username, pass: login.password });
  }

  /** The stored key of a proxy login, reusing the key of a job with the same proxy and login. */
  private proxyKeyFor(address: string, login: ProxyLogin): { key: string; saved?: Promise<void> } {
    for (const other of this.downloads.values()) {
      if (other.proxy !== address || !other.proxyCredential) continue;
      const stored = credentialStore.proxyLogin(other.proxyCredential);
      if (stored && stored.username === login.user && stored.password === login.pass) return { key: other.proxyCredential };
    }
    const key = newProxyKey();
    return { key, saved: credentialStore.setProxyLogin(key, { username: login.user, password: login.pass }) };
  }

  /** Drops proxy logins no job names any more. */
  private async releaseProxyLogins(keys?: string[]) {
    const used = new Set([...this.downloads.values()].map((d) => d.proxyCredential).filter(Boolean));
    for (const key of keys ?? credentialStore.proxyKeys())
      if (!used.has(key))
        await credentialStore.removeProxyLogin(key).catch((err: Error) =>
          logger.warn({ error: redactText(err.message) }, 'Could not remove an unused proxy login'),
        );
  }

  /** The settings in effect. */
  settings(): EngineSettings {
    return effectiveSettings(this.stored, this.fixed);
  }

  /** Settings fixed by an environment variable, with the variable's name. */
  fixedSettings() {
    return this.fixed;
  }

  /**
   * Stores new settings. Throws, changing nothing, if a value is out of range or the setting is
   * fixed by an environment variable.
   */
  updateSettings(patch: Partial<EngineSettings>) {
    const next = { ...this.stored };
    for (const [name, raw] of Object.entries(patch) as [SettingName, unknown][]) {
      if (raw === undefined) continue;
      const fixed = this.fixed[name];
      if (fixed) throw new SettingError(name + ' is set by ' + fixed.variable + '. Remove that variable to change it here.', 409);
      const value = settingValue(name, raw);
      if (value === undefined) throw new SettingError('Invalid value for ' + name + '.', 400);
      (next as Record<SettingName, unknown>)[name] = value;
    }
    this.stored = next;
    this.saveState();
    // More transfers may start now.
    this.processQueue();
  }

  private appendLog(id: string, chunk: string) {
    const buf = this.logs.get(id) || [];
    // Tool output can echo a proxy URL, a login, a cookie or a signed link: the job log (API,
    // Copy activity log, flx logs) keeps each URL's host and path, without its query or login.
    for (const line of redactLogLine(stripVTControlCharacters(chunk)).split('\n')) {
      if (line.trim()) buf.push('[' + logClock.format(Date.now()) + '] ' + line.trimEnd());
    }
    while (buf.length > DownloadManager.MAX_LOG_LINES) buf.shift();
    this.logs.set(id, buf);
  }

  getLogs(id: string): string[] {
    return this.logs.get(id) || [];
  }

  checkTor(): Promise<boolean> {
    return probeTcp(this.torPublic);
  }

  private magnetInfoHash(url: string): string | null {
    const match = url.match(/xt=urn:btih:([a-zA-Z0-9]+)/i);
    return match ? match[1].toLowerCase() : null;
  }

  // Returns an existing non-terminal download for the same URL (or same magnet infohash)
  findDuplicate(
    url: string,
    options: Pick<DownloadCreateInput, 'sourceFormat' | 'quality' | 'format'> = {},
  ): Download | undefined {
    const hash = this.magnetInfoHash(url);
    for (const d of this.downloads.values()) {
      if (d.status === 'completed' || d.status === 'error') continue;
      if (
        d.url === url &&
        d.sourceFormat === options.sourceFormat &&
        (d.quality || 'best') === (options.quality || 'best') &&
        (d.format || '') === (options.format || '')
      )
        return d;
      if (hash && this.magnetInfoHash(d.url) === hash) return d;
    }
    return undefined;
  }

  /** Settles once saved history is loaded. The API waits for it, so no early request sees an empty queue. */
  readonly ready: Promise<void>;
  private begin!: () => void;
  private started = false;

  constructor() {
    // Importing this module does nothing on disk or on the network: a script that loads it with
    // the wrong HOME must not read, tighten or resume anyone's queue. The engine calls start().
    this.ready = new Promise((resolve) => (this.begin = resolve));
  }

  /** Load saved history and start working through the queue. Called once, by the engine at startup. */
  start(): Promise<void> {
    if (this.started) return this.ready;
    this.started = true;
    // A Tor login in FLUX_TOR_PROXY is removed from anything a tool prints.
    try {
      const { login } = splitProxy(this.torProxy);
      if (login) rememberLogin(login.user, login.pass);
    } catch {
      /* not a URL: a routed request says so when it is refused */
    }
    void this.ensureDownloadDir();
    void this.loadState().finally(this.begin);
    this.startQueueProcessor();
    setInterval(() => this.flushState(), 1000);
    return this.ready;
  }

  private async loadState() {
    // Proxy logins live in the credential store, so it loads first: no saved transfer resumes
    // before the logins it needs (and the site logins) are there.
    await credentialStore.start();
    try {
      const parsed = await readJsonState<any>(STATE_FILE, (details, message) => logger.error(details, message));
      if (!parsed) return void (await this.releaseProxyLogins());
      if (typeof parsed.version === 'number' && parsed.version > STATE_VERSION)
        logger.warn({ version: parsed.version }, 'The queue was saved by a newer FLUX; unknown fields are dropped on save');
      this.stored = storedSettings(parsed.settings);
      const resume = this.settings().resumeOnLaunch;
      // Version 5: what was running or waiting, in the order it started.
      const savedActive: string[] = Array.isArray(parsed.active)
        ? parsed.active.filter((id: unknown): id is string => typeof id === 'string')
        : [];
      const activeOrder = new Map(savedActive.map((id, i) => [id, i]));
      const wasActive: string[] = [];
      if (typeof parsed.highThroughput === 'boolean') this.highThroughput = parsed.highThroughput;
      if (typeof parsed.uploadLimit === 'string') this.uploadLimit = parsed.uploadLimit;
      if (Number.isSafeInteger(parsed.speedLimitBps) && parsed.speedLimitBps >= 0)
        this.speedLimitBps = parsed.speedLimitBps;
      if (parsed.downloads && Array.isArray(parsed.downloads)) {
        for (const d of parsed.downloads) {
          // Downloads that were active when the app crashed are recoverable,
          // so mark them paused so the user can resume them.
          if (d.cookiesFromBrowser && !browserName.test(d.cookiesFromBrowser)) {
            try {
              this.sessions.set(d.id, legacyCookies(d.cookiesFromBrowser, new URL(d.url)));
            } catch {
              /* stale URL */
            }
            delete d.cookiesFromBrowser;
            this.saveState();
          }
          if (typeof d.proxy === 'string' && d.proxy) await this.moveProxyLogin(d);
          else delete d.proxy;
          if (d.proxyCredential !== undefined && !validProxyKey(d.proxyCredential)) delete d.proxyCredential;
          // A feed item keeps its destination policy across restarts; anything else there goes.
          if (d.automated !== undefined) {
            const policy = storedPolicy(d.automated);
            if (policy) d.automated = policy;
            else delete d.automated;
          }
          if (d.type === 'convert' && (d.status === 'converting' || d.status === 'paused')) {
            d.status = 'error'; d.eta = 'Interrupted';
            d.error = 'Export interrupted. Open the source in Media Studio to export again.';
          }
          // A wait for the network starts over at launch: nothing was checking while FLUX was closed.
          const waited = d.waiting === 'network' && d.status === 'queued';
          delete d.waiting;
          delete d.waitingSince;
          delete d.waitingUntil;
          delete d.nextAttemptAt;
          // Running when the engine stopped: saved as running after a crash, or paused by a normal quit
          // and listed in `active`. Waiting for the network counts too. They resume only if the person
          // chose that; otherwise they come back paused, as FLUX always did.
          const active =
            d.status === 'downloading' || d.status === 'seeding' || waited || (d.status === 'paused' && activeOrder.has(d.id));
          if (active && resume && d.type !== 'convert') {
            d.status = 'queued';
            d.speed = 0;
            if (d.uploadSpeed !== undefined) d.uploadSpeed = 0;
            d.eta = 'Queued';
            d.error = undefined;
            wasActive.push(d.id);
            this.appendLog(d.id, 'Resumed at launch.');
          } else if (active) {
            d.status = 'paused';
            d.speed = 0;
            if (d.uploadSpeed !== undefined) d.uploadSpeed = 0;
            d.eta = 'Paused';
          } else if (d.status === 'queued') {
            this.queue.push(d.id);
          }
          this.downloads.set(d.id, d);
        }
        // Keep the saved order (version 3); older files, and anything missing from it, go oldest first.
        const saved: unknown[] = Array.isArray(parsed.queue) ? parsed.queue : [];
        const order = new Map(saved.filter((id): id is string => typeof id === 'string').map((id, i) => [id, i]));
        const created = (id: string) => Date.parse(this.downloads.get(id)?.createdAt ?? '') || 0;
        this.queue.sort(
          (a, b) => (order.get(a) ?? Infinity) - (order.get(b) ?? Infinity) || created(a) - created(b),
        );
        // Transfers that were active go first, in the order they started (version 5); older files and
        // anything missing from it go by their place in the queue, then oldest first.
        wasActive.sort(
          (a, b) =>
            (activeOrder.get(a) ?? Infinity) - (activeOrder.get(b) ?? Infinity) ||
            (order.get(a) ?? Infinity) - (order.get(b) ?? Infinity) ||
            created(a) - created(b),
        );
        this.queue = [...wasActive, ...this.queue];
        this.sortQueue();
        if (wasActive.length) logger.info({ count: wasActive.length }, 'Resuming the transfers that were active');
        logger.info({ count: this.downloads.size }, 'Loaded persisted download state');
      }
      if (this.unmovedLogins.size)
        logger.error(
          { count: this.unmovedLogins.size },
          'Proxy logins could not be moved to the credential store; they stay in state.json and FLUX tries again at the next start',
        );
      await this.releaseProxyLogins();
    } catch (err: any) {
      if (err.code !== 'ENOENT') {
        // What could not be loaded must not be replaced by what was: the queue is kept as it is.
        blockWrites(STATE_FILE, err.code ?? 'it could not be loaded');
        logger.error({ err }, 'Failed to load download state; FLUX will not overwrite state.json');
      }
    } finally {
      this.loaded = true;
    }
  }

  /**
   * Version 6: a saved job's proxy keeps its address; a login in it moves to the credential store.
   * The job keeps the login until the store has saved it, so a store that cannot save loses nothing.
   */
  private async moveProxyLogin(d: Download) {
    const proxy = d.proxy!;
    // Tor jobs: the login, if any, comes from FLUX_TOR_PROXY when they run. Jobs saved with the old
    // Tor default (socks5://) resolved names outside Tor.
    if (d.useTor && (proxy === this.torProxy || proxy === 'socks5://127.0.0.1:9050')) {
      if (proxy !== this.torPublic) {
        d.proxy = this.torPublic;
        if (proxy === this.torProxy) this.staleBackup = true;
        this.saveState();
      }
      return;
    }
    let parts: ReturnType<typeof splitProxy>;
    try {
      parts = splitProxy(proxy);
    } catch {
      // Not an address FLUX can use: the transfer says so if it starts. Nothing in it that looks
      // like a login is kept.
      // A login in a malformed address is whatever comes before its last @.
      let hidden = redactText(proxy);
      if (hidden.includes('@')) hidden = HIDDEN + hidden.slice(hidden.lastIndexOf('@'));
      if (hidden !== proxy) {
        d.proxy = hidden;
        this.staleBackup = true;
        this.saveState();
      }
      return;
    }
    if (!parts.login) return;
    const { key, saved } = this.proxyKeyFor(parts.address, parts.login);
    try {
      await saved;
    } catch (err) {
      credentialStore.forgetProxyLogin(key);
      this.unmovedLogins.set(d.id, proxy);
      rememberLogin(parts.login.user, parts.login.pass);
      d.proxy = parts.address;
      logger.error({ id: d.id, error: redactText((err as Error).message) }, 'Could not move a proxy login to the credential store');
      return;
    }
    d.proxy = parts.address;
    d.proxyCredential = key;
    this.staleBackup = true;
    this.saveState();
  }

  private saveState() {
    this.dirty = true;
  }

  private noteProgress() {
    this.moved = true;
  }

  private async flushState(force = false) {
    if (!this.loaded || this.flushing) return;
    if (!this.dirty && !(this.moved && (force || Date.now() - this.savedAt >= PROGRESS_SAVE_MS))) return;
    this.flushing = true;
    this.dirty = false;
    this.moved = false;
    try {
      const data = {
        version: STATE_VERSION,
        settings: this.stored,
        // A login the store could not take stays where it was (moveProxyLogin).
        downloads: this.unmovedLogins.size
          ? this.getAll().map((d) => (this.unmovedLogins.has(d.id) ? { ...d, proxy: this.unmovedLogins.get(d.id) } : d))
          : this.getAll(),
        queue: this.queue,
        active: this.quitActive ?? this.activeOrder(),
        speedLimitBps: this.speedLimitBps,
        uploadLimit: this.uploadLimit,
        highThroughput: this.highThroughput,
        updatedAt: new Date().toISOString(),
      };
      await writeJsonDurably(STATE_FILE, data);
      this.savedAt = Date.now();
      if (this.staleBackup) {
        // The copy made at load still held the logins that moved to the credential store.
        this.staleBackup = false;
        await writeJsonDurably(STATE_FILE + '.bak', data)
          .catch((err: Error) => {
            this.staleBackup = true;
            logger.warn({ error: err.message }, 'Could not rewrite the backup of the queue');
          });
      }
    } catch (err) {
      if (err instanceof UnreadableStateError) {
        // Said once: the save is refused every second until the engine restarts.
        if (!this.refusedSave) logger.error({ file: err.file }, err.message);
        this.refusedSave = true;
      } else {
        this.dirty = true;
        logger.error({ err }, 'Failed to save download state');
      }
    } finally {
      this.flushing = false;
    }
  }

  private async ensureDownloadDir() {
    try {
      await mkdir(DOWNLOAD_DIR, { recursive: true });
    } catch (err) {
      logger.error({ err }, 'Failed to create download directory');
    }
    // The engine's dot folder holds history, credentials, RSS passkeys and thumbnails: owner only.
    // Folders made by earlier versions were 0755.
    if (stateDirNames.includes(basename(STATE_DIR) as (typeof stateDirNames)[number]))
      await chmod(STATE_DIR, 0o700).catch(() => undefined);
  }

  private startQueueProcessor() {
    setInterval(() => this.processQueue(), 1000);
  }

  /** Transfers running (in the order they started), then those waiting for the network (in queue order). */
  private activeOrder() {
    const running = [...this.attempts.keys()].filter((id) => {
      const status = this.downloads.get(id)?.status;
      return status === 'downloading' || status === 'seeding';
    });
    return [...running, ...this.queue.filter((id) => this.downloads.get(id)?.waiting)];
  }

  /** Transfers holding a slot. A seeding torrent has its files and does not count. */
  private running() {
    let count = 0;
    for (const id of this.attempts.keys()) if (this.downloads.get(id)?.status !== 'seeding') count++;
    return count;
  }

  private processQueue() {
    if (this.stopping || !this.loaded) return;
    // Read every second, so the clock tells time asleep from time awake.
    if (this.clock.slept() > 0) this.woke();
    // Torrents cannot go through the gate, so web transfers sharing the total get what they leave.
    if (this.settings().totalLimit) {
      let torrents = 0;
      for (const d of this.downloads.values())
        if ((d.type === 'torrent' || d.type === 'magnet') && d.status === 'downloading') torrents += (d.speed || 0) * 1048576;
      bandwidthGate.setReserved(torrents);
    } else bandwidthGate.setReserved(0);
    while (this.running() < this.settings().maxConcurrent) {
      const index = this.queue.findIndex(
        (id) => !this.attempts.has(id) && (this.retryAt.get(id) || 0) <= this.clock.now(),
      );
      if (index < 0) break;
      const [id] = this.queue.splice(index, 1);
      const download = this.downloads.get(id);
      if (download?.status === 'queued') {
        // Registered before it starts: a transfer refused before its first await (an old torrent
        // with a route, a lost proxy login) finishes inside this call, and its finally must find
        // and remove this entry, or the entry would hold a slot until the engine restarts.
        const controller = new AbortController();
        const attempt = { controller, done: Promise.resolve() };
        this.attempts.set(id, attempt);
        attempt.done = this.startDownload(download, controller);
      }
    }
  }

  async importTorrent(data: Buffer, filename: string, useTor?: boolean) {
    // Refused before anything is written or read when the route rules it out.
    this.torrentRoute({ useTor });
    const id = randomUUID();
    const path = torrentFile(id);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, data, { mode: 0o600, flag: 'wx' });
    try {
      const bin = await resolveBinary('aria2c');
      const { stdout } = await execFileAsync(bin, ['--no-conf', '--show-files', '--', path], {
        env: toolEnv({ ...process.env, LC_ALL: 'C' }),
        maxBuffer: 16 * 1024 * 1024,
        timeout: 10000,
      }).catch(() => {
        throw new Error('Choose a valid BitTorrent v1 or hybrid .torrent file.');
      });
      const magnet = /^Magnet URI: (magnet:\?xt=urn:btih:[^\r\n]+)/im.exec(stdout)?.[1];
      if (!magnet) throw new Error('Choose a valid BitTorrent v1 or hybrid .torrent file.');
      const duplicate = this.findDuplicate(magnet);
      if (duplicate) {
        await unlink(path);
        return { download: duplicate, duplicate: true };
      }
      const download = this.create({ url: magnet, type: 'torrent', filename, useTor }, id);
      return { download, duplicate: false };
    } catch (err) {
      await unlink(path).catch(() => {});
      throw err;
    }
  }

  create(input: DownloadCreateInput, importedId?: string): Download {
    const id = importedId || randomUUID();
    const url = new URL(input.url);
    if (!['https:', 'http:', 'magnet:'].includes(url.protocol))
      throw new Error('Use an HTTP, HTTPS or magnet link.');
    const customizeMedia =
      (input.format || (input.quality && input.quality !== 'best')) &&
      /\.(mp4|webm|mkv|mov|avi|mp3|m4a|wav|flac|ogg)$/i.test(url.pathname);
    const type =
      url.protocol === 'magnet:' && !importedId
        ? 'magnet'
        : input.type || (customizeMedia ? 'youtube' : inferType(url));
    const torrentType = type === 'torrent' || type === 'magnet';
    if (torrentType) this.torrentRoute(input);
    // A link FLUX found on its own (a feed item) that names this Mac or the local network outright
    // is refused now; a name is checked when the transfer connects (services/bandwidth.ts).
    const automated = input.automated && storedPolicy(input.automated);
    if (automated && url.protocol !== 'magnet:') {
      const kind = hostKind(url.hostname);
      const port = Number(url.port) || (url.protocol === 'https:' ? 443 : 80);
      if (kind && kind !== 'public' && !(kind === 'private' && automated.private) && !isOrigin(automated, url.hostname, port))
        throw new DestinationRefused(
          'FLUX did not add ' + url.hostname + ': that address is ' +
            (kind === 'local' ? 'on this Mac, or is link-local, multicast or reserved' : 'on the local network, and this feed is not') +
            '. A feed item may lead only to the internet' + (automated.private ? ' or the local network.' : '.'),
        );
    }
    // The proxy's address and its login part here: the job, the API and state.json get the address.
    let route: ReturnType<typeof splitProxy> | undefined;
    try {
      route = input.proxy ? splitProxy(input.proxy) : undefined;
    } catch (err) {
      throw new RouteRefusal(err instanceof ProxyAddressError ? err.message : 'The proxy address is not valid.');
    }
    let proxyCredential: string | undefined;
    if (input.proxyCredential !== undefined) {
      // Download again: the login of an existing job, which stays in the store.
      const owner = route && !route.login && validProxyKey(input.proxyCredential)
        ? [...this.downloads.values()].find((d) => d.proxyCredential === input.proxyCredential && d.proxy === route!.address)
        : undefined;
      if (!owner || !credentialStore.proxyLogin(input.proxyCredential))
        throw new RouteRefusal('That proxy login is no longer stored. Enter the proxy address with its login again.');
      proxyCredential = input.proxyCredential;
    }
    // An explicit choice wins; the Tor default covers downloads that say neither Tor nor a proxy
    // (the extension, the CLI, a feed).
    const tor = input.useTor ?? (!route && this.settings().torDefault);
    let name =
      input.filename ||
      (type === 'youtube' ? 'Reading video title' : undefined) ||
      (type === 'magnet' ? url.searchParams.get('dn') : basename(url.pathname)) ||
      url.hostname ||
      'download';
    try {
      if (!input.filename) name = decodeURIComponent(name);
    } catch {
      /* Keep a literal percent */
    }
    const cleanName = safeName(name);
    const cookies =
      input.browserCookies ||
      (input.cookiesFromBrowser?.includes('=') ? legacyCookies(input.cookiesFromBrowser, url) : []);
    if (cookies.length) this.sessions.set(id, cookies);
    const category = input.category?.replace(/[^\p{L}\p{N}_ -]/gu, '').trim();
    const download: Download = {
      id,
      filename: cleanName,
      url: input.url,
      type,
      detectMedia:
        type === 'http' && (input.expectMedia || (!input.type && !/\.html?$/i.test(url.pathname))),
      mediaTemplate: 3,
      mediaTitle: type === 'youtube' && input.filename ? cleanName : undefined,
      discoverFilename: type === 'http' && !input.filename,
      sourceFormat: input.sourceFormat,
      status: 'queued',
      progress: 0,
      size: 0,
      downloaded: 0,
      speed: 0,
      speedHistory: [],
      importedTorrent: importedId ? true : undefined,
      connections: 0,
      eta: 'Queued',
      createdAt: new Date().toISOString(),
      priority: input.priority || 'normal',
      category: getCategoryFolder(
        cleanName,
        type,
        category ||
          (type === 'youtube' && (input.quality === 'audio' || input.format === 'mp3')
            ? 'Audio'
            : undefined),
      ),
      quality: input.quality,
      format: input.format,
      cookiesFromBrowser: [input.cookiesFromBrowser, env('DEFAULT_BROWSER')].find(
        (v) => v && browserName.test(v),
      ),
      referer: input.referer,
      userAgent: input.userAgent,
      // A torrent stores its direct route, so a later Download again or a changed default cannot
      // turn it into something it was not.
      useTor: tor || (torrentType ? false : undefined),
      proxy: route?.address || (tor ? this.torPublic : undefined),
      proxyCredential,
      seedTime: input.seedTime,
      automated,
    };
    if (route?.login) {
      const { key, saved } = this.proxyKeyFor(route.address, route.login);
      download.proxyCredential = key;
      // The login works at once (it is in memory); state.json names only its key.
      saved?.catch((err: Error) =>
        logger.error({ id, error: redactText(err.message) }, 'Could not save a proxy login; it lasts until the engine stops'),
      );
    }

    this.downloads.set(id, download);
    this.appendLog(id, 'Added to the download queue.');
    this.queue.push(id);
    this.sortQueue();
    logger.info({ id, host: url.hostname }, 'Download created');
    this.broadcast(download, true);
    this.saveState();
    return download;
  }

  /**
   * Torrents cannot keep a route: aria2 can send tracker requests through a proxy, but BitTorrent
   * peer traffic (TCP, uTP, DHT) always goes out directly. A torrent with Tor or a proxy is
   * refused, never started direct; so is one that does not say when Tor is the default. Only an
   * explicit direct choice (`useTor: false`) is downloaded.
   */
  private torrentRoute(input: Pick<DownloadCreateInput, 'useTor' | 'proxy' | 'proxyCredential'>) {
    if (input.proxy || input.proxyCredential)
      throw new RouteRefusal(
        'Torrents cannot use a proxy: BitTorrent peer traffic does not go through one, so part of the download would connect directly. ' +
          'FLUX did not add it. Remove the proxy to download this torrent directly.',
      );
    if (input.useTor === true)
      throw new RouteRefusal(
        'Torrents cannot go through Tor: peer traffic would leave Tor and connect directly. FLUX did not add it. ' +
          'Choose a direct connection for this download to download it without Tor.',
      );
    if (input.useTor === undefined && this.settings().torDefault)
      throw new RouteRefusal(
        'Tor is on for new downloads (' + TOR_SETTING + '), and torrents cannot go through Tor: peer traffic would connect directly. ' +
          'FLUX did not add this torrent. Choose a direct connection for it, or turn that setting off.',
      );
  }

  refreshBrowserContext(download: Download, input: DownloadCreateInput) {
    if (input.browserCookies?.length) this.sessions.set(download.id, input.browserCookies);
    if (input.userAgent && input.userAgent !== download.userAgent) {
      download.userAgent = input.userAgent;
      this.saveState();
    }
    if (input.referer && input.referer !== download.referer) {
      download.referer = input.referer;
      this.saveState();
    }
  }

  private sortQueue() {
    const priorityMap = { highest: 0, high: 1, normal: 2, low: 3, lowest: 4 };
    this.queue.sort((a, b) => {
      const da = this.downloads.get(a);
      const db = this.downloads.get(b);
      if (!da || !db) return 0;
      return priorityMap[da.priority] - priorityMap[db.priority];
    });
  }

  private async startDownload(download: Download, controller: AbortController) {
    download.status = 'downloading';
    download.eta = 'Connecting';
    if (download.waiting) {
      // A check for the network is the transfer itself, through its own route. The wait (and the
      // last error) stay visible until data arrives.
      delete download.nextAttemptAt;
      this.appendLog(download.id, 'Checking whether the network is back.');
    } else {
      download.error = undefined;
      this.appendLog(
        download.id,
        download.type === 'magnet' ? 'Looking for torrent metadata and peers.' : 'Starting transfer.',
      );
    }
    this.broadcast(download);
    let cookieDir: string | undefined;
    let lease: GateLease | undefined;
    /** The lease shares the total limit (rather than only carrying the route). */
    let shared = false;
    /** The lease is there only to check where a feed's transfer connects (no route, no shared limit). */
    let guardOnly = false;
    let settled = '';
    try {
      const torrent = download.type === 'torrent' || download.type === 'magnet';
      // A torrent saved with a route by an older FLUX (an HTTP proxy for its trackers) would now
      // connect directly: it is stopped instead, with the reason.
      if (torrent && (download.proxy || download.useTor))
        throw new RouteRefusal(
          'This torrent was added with ' + (download.useTor ? 'Tor' : 'a proxy') + ', and torrents cannot keep one: ' +
            'BitTorrent peer traffic would connect directly. FLUX did not start it. Add it again with a direct connection to download it.',
        );
      // The route with its login, in memory only. Throws if the login is gone.
      const route = this.routeOf(download);
      let routeTool: ToolProxy | undefined;
      try {
        routeTool = route ? routeProxy(route) : undefined;
      } catch (err) {
        throw new RouteRefusal(
          (err instanceof ProxyAddressError ? err.message : 'The proxy address is not valid.') +
            ' FLUX did not start this download rather than connect without its proxy.',
        );
      }
      const cookieFile = await sessionJar(download.url, this.sessions.get(download.id));
      if (cookieFile) cookieDir = dirname(cookieFile);
      // A transfer FLUX added on its own (a feed item) goes through the engine's loopback gate from
      // its first request, so every connection it makes (the name probe, redirects, a torrent file
      // and that torrent's HTTP trackers) is checked against where it may go (utils/destinations.ts).
      // Without the gate it does not start. BitTorrent peers and DHT do not use a proxy.
      if (download.automated) {
        const metered = !!this.settings().totalLimit && !torrent;
        if (metered) bandwidthGate.setLimit(this.speedLimitBps);
        lease = await bandwidthGate
          .open(download.id, {
            upstream: route,
            ipv4: !!download.retries && !download.proxy,
            metered,
            destinations: download.automated,
            onRefused: (message) => this.appendLog(download.id, message),
          })
          .catch(() => undefined);
        controller.signal.throwIfAborted();
        if (!lease)
          throw new RouteRefusal(
            'FLUX checks where a feed\'s downloads connect through its own loopback gate, which cannot use this route. FLUX did not start it.',
          );
        shared = metered;
        guardOnly = !metered;
      }
      if (download.discoverFilename && !download.outputPath) {
        // curl takes the route (or the gate) and its login on standard input.
        const info = await fileInfo(download, cookieFile, controller.signal, lease ? leaseProxy(lease) : routeTool).catch(() => null);
        controller.signal.throwIfAborted();
        if (info) {
          download.discoverFilename = false;
          download.filename = info.filename;
          download.size = info.size || download.size;
          if (download.category === 'General')
            download.category = getCategoryFolder(info.filename, download.type);
          this.broadcast(download);
        }
      }
      if (download.type === 'youtube')
        this.appendLog(download.id, 'Reading the video title and stream information.');
      const category = getCategoryFolder(download.filename, download.type, download.category);
      let dir = join(DOWNLOAD_DIR, basename(category));
      if (!download.outputPath && (download.type === 'torrent' || download.type === 'magnet'))
        dir = join(
          dir,
          download.filename.replace(/\.torrent$/i, '') + ' [' + download.id.slice(0, 8) + ']',
        );
      await mkdir(dir, { recursive: true });
      if (
        !download.outputPath &&
        ((download.type === 'youtube' && download.mediaTemplate === 3) || download.discoverFilename)
      )
        download.outputPath = join(dir, partialPrefix + download.id);
      if (!download.outputPath) {
        const names = await directoryNames(dir);
        for (const other of this.downloads.values()) {
          if (other.outputPath && dirname(other.outputPath) === dir)
            names.add(basename(other.outputPath).toLowerCase());
        }
        download.filename = availableName(download.filename, names);
        download.outputPath = join(dir, download.filename);
      }
      download.category = category;
      // With the total limit on, web transfers share one budget through the engine's loopback gate.
      // Torrents cannot: BitTorrent peer traffic does not use HTTP proxies. They keep their own limit.
      if (this.settings().totalLimit && !torrent && !lease) {
        bandwidthGate.setLimit(this.speedLimitBps);
        let why = 'Its proxy cannot be chained through the shared limit';
        lease = await bandwidthGate
          .open(download.id, { upstream: route, ipv4: !!download.retries && !download.proxy })
          .catch((err: Error) => {
            why = 'The shared limit is unavailable (' + err.message + ')';
            return undefined;
          });
        controller.signal.throwIfAborted();
        shared = !!lease;
        if (!lease && this.speedLimitBps) this.appendLog(download.id, why + ', so this transfer is limited on its own.');
      }
      if (!lease && download.type === 'youtube') {
        lease = await this.carryRoute(download, route);
        controller.signal.throwIfAborted();
      }
      const context = {
        job: download,
        path: download.outputPath,
        torrentPath: download.importedTorrent ? torrentFile(download.id) : undefined,
        signal: controller.signal,
        cookieFile,
        limit: shared ? 0 : (download.torrentDownloadLimit ?? this.speedLimitBps),
        // The gate, or the route itself; the tools get it, login included, on standard input.
        proxy: lease ? leaseProxy(lease) : routeTool,
        guardOnly,
        uploadLimit: download.torrentUploadLimit?.toString() ?? this.uploadLimit,
        highThroughput: this.highThroughput,
        ipv4: !!download.retries && !download.proxy,
        log: (line: string) => this.appendLog(download.id, line),
        onSeeding: () => {
          if (download.outputPath) void quarantine(download.outputPath);
        },
        update: () => {
          if (controller.signal.aborted) return;
          if (download.waiting && download.speed > 0) this.networkBack(download);
          download.speedHistory = [...(download.speedHistory || []).slice(-59), download.speed];
          if (download.uploadSpeed !== undefined)
            download.uploadHistory = [
              ...(download.uploadHistory || []).slice(-59),
              download.uploadSpeed,
            ];
          // A tool's progress line can also bring a status (seeding) or a name; save those promptly.
          const shape = download.status + '\n' + download.filename + '\n' + (download.mediaTitle ?? '');
          broadcastProgress(download);
          if (shape === settled) this.noteProgress();
          else {
            settled = shape;
            this.saveState();
          }
        },
      };
      let saved = await transfer(context);
      controller.signal.throwIfAborted();
      // aria2 saved a torrent or Metalink file instead of following it (a route, or the shared limit).
      if (download.type === 'http' && (hasRoute(download) || (lease && !guardOnly))) {
        const kept = await fetchedTorrent(saved);
        controller.signal.throwIfAborted();
        if (kept) {
          download.note = keptNote(kept, download);
          this.appendLog(download.id, download.note);
        }
      }
      if (download.detectMedia && download.type === 'http' && (await isMediaPage(saved))) {
        await unlink(saved);
        controller.signal.throwIfAborted();
        download.type = 'youtube';
        download.category = 'Videos';
        const videoDir = join(DOWNLOAD_DIR, 'Videos');
        await mkdir(videoDir, { recursive: true });
        download.outputPath = join(
          videoDir,
          download.mediaTemplate === 3 ? partialPrefix + download.id : download.filename,
        );
        download.progress = download.downloaded = download.size = 0;
        this.appendLog(download.id, 'Found a media page or manifest. Starting the video extractor.');
        if (!lease) {
          lease = await this.carryRoute(download, route);
          controller.signal.throwIfAborted();
        }
        saved = await transfer({ ...context, path: download.outputPath, proxy: lease ? leaseProxy(lease) : routeTool });
      }
      const stagedVideo = download.type === 'youtube' && download.mediaTemplate === 3;
      if (stagedVideo || (download.type === 'http' && download.discoverFilename)) {
        const dir = dirname(saved);
        const ext = stagedVideo ? extname(saved) : '';
        const title = safeName(download.mediaTitle || download.filename);
        const filename = title.toLowerCase().endsWith(ext.toLowerCase()) ? title : title + ext;
        const names = await directoryNames(dir);
        for (const other of this.downloads.values()) {
          if (other.id !== download.id && other.outputPath && dirname(other.outputPath) === dir)
            names.add(basename(other.outputPath).toLowerCase());
        }
        // Reserve the final name atomically. Parallel transfers may resolve to the same title.
        for (;;) {
          controller.signal.throwIfAborted();
          const name = availableName(filename, names);
          const target = join(dir, name);
          try {
            try {
              await link(saved, target);
            } catch (err: any) {
              if (!['EPERM', 'ENOTSUP', 'EXDEV'].includes(err.code)) throw err;
              await copyFile(saved, target, constants.COPYFILE_EXCL);
            }
            if (controller.signal.aborted) {
              await unlink(target);
              controller.signal.throwIfAborted();
            }
            await unlink(saved);
            saved = target;
            break;
          } catch (err: any) {
            if (err.code !== 'EEXIST') throw err;
            names.add(name.toLowerCase());
          }
        }
      }
      const file = await stat(saved);
      controller.signal.throwIfAborted();
      download.outputPath = saved;
      download.filename = basename(saved);
      download.size = file.isFile() ? file.size : download.size;
      download.downloaded = download.size;
      if (download.waiting) this.networkBack(download);
      download.status = 'completed';
      download.completedAt = new Date().toISOString();
      download.progress = 100;
      download.eta = 'Done';
      this.appendLog(download.id, 'Transfer complete.');
      this.sessions.delete(download.id);
      this.broadcast(download);
      void quarantine(saved);
      if (file.isFile()) {
        void tryExtractArchive(saved);
        if (previewVideo.test(saved) || previewImage.test(saved)) void this.getThumbnail(download.id);
      }
    } catch (err: any) {
      if (controller.signal.aborted) return;
      // Tool messages can echo a proxy URL or a login; the stored error and the log never keep one.
      let reason: string = redactText(err.cause?.message || err.message || 'Transfer failed');
      const refused = err instanceof RouteRefusal;
      // Through the shared limit a tool sees only the gate's 502; the gate knows what failed.
      const gateFailure = lease?.failure();
      if (gateFailure && /\b502\b|Bad Gateway|Proxy connection failed/i.test(reason)) reason += ' (' + redactText(gateFailure) + ')';
      // The gate refused a connection this feed's transfer may not make: that is why it stopped,
      // and trying again would be refused again.
      const destination = lease?.refusal();
      if (destination) reason = download.type === 'torrent' || download.type === 'magnet' ? reason + ' (' + destination + ')' : destination;
      this.appendLog(download.id, reason);
      const geo = /geo.restrict|not available in your country/i.test(reason);
      if (!refused && geo && !download.proxy && download.useTor !== false && !this.torRetried.has(download.id) && (await this.checkTor())) {
        if (controller.signal.aborted) return;
        this.torRetried.add(download.id);
        download.proxy = this.torPublic;
        download.useTor = true;
        this.scheduleRetry(download, reason, 1000);
      } else if (!controller.signal.aborted) {
        const final = refused || !!destination || permanent.test(reason);
        const network = final ? undefined : networkFailure(reason);
        // A failure after the transfer got well past where it last failed starts a new count, so
        // hours of good progress do not keep the retries an earlier hiccup used up.
        const reached = download.downloaded || 0;
        const mark = this.progressMark.get(download.id);
        if (mark !== undefined && download.retries && reached > mark + Math.max(1048576, (download.size || 0) / 100))
          download.retries = 0;
        this.progressMark.set(download.id, Math.max(mark ?? 0, reached));
        if (!final && !download.waiting && (download.retries || 0) < this.settings().maxRetries) {
          download.retries = (download.retries || 0) + 1;
          this.scheduleRetry(download, reason, Math.min(30000, 2000 * 2 ** (download.retries - 1)));
          if (timeout.test(reason) && download.type === 'youtube' && !download.proxy)
            this.appendLog(download.id, 'Retrying the connection over IPv4.');
        } else if (!network || !this.waitForNetwork(download, reason, network)) {
          const waited = download.waiting && network ? this.networkWaits.waited(download.id) : 0;
          this.clearWaiting(download);
          download.status = 'error';
          download.eta = '—';
          download.error = waited ? 'Gave up after waiting ' + span(waited) + ' for the network. Last error: ' + reason : reason;
          if (waited) this.appendLog(download.id, download.error);
        }
      }
    } finally {
      lease?.close();
      if (cookieDir) await rm(cookieDir, { recursive: true, force: true }).catch(() => {});
      if (this.attempts.get(download.id)?.controller === controller) this.attempts.delete(download.id);
      download.speed = 0;
      if (download.uploadSpeed !== undefined) download.uploadSpeed = 0;
      if (this.downloads.has(download.id)) this.broadcast(download);
    }
  }

  /**
   * yt-dlp hands some streams to FFmpeg, which takes only an http:// proxy and connects straight
   * out otherwise. A media transfer with any other route (Tor, a SOCKS or HTTPS proxy) therefore
   * goes through the engine's loopback gate, which chains to that route and is an http:// proxy
   * every tool can use. It does not hold the transfer back. A route the gate cannot chain stops the
   * transfer rather than letting part of it go around the route.
   */
  private async carryRoute(download: Download, route: string | undefined): Promise<GateLease | undefined> {
    // A plain http:// proxy without a login reaches FFmpeg as it is. One with a login goes through
    // the gate too: yt-dlp hands its proxy to FFmpeg (and to its JavaScript runtime) in their
    // environment, so the tools see only the gate's one-transfer login, never the person's.
    if (!route || (/^http:\/\//i.test(route) && !splitProxy(route).login)) return undefined;
    const lease = await bandwidthGate.open(download.id, { upstream: route, metered: false }).catch(() => undefined);
    if (lease) return lease;
    throw new Error(
      'This proxy is not supported for media downloads: FLUX cannot pass it to every tool a media source may need, ' +
        'so it did not start the download rather than let part of it go around the proxy. Use Tor, an HTTP proxy or a SOCKS5 proxy. (unsupported proxy)',
    );
  }

  private scheduleRetry(download: Download, reason: string, delay: number) {
    download.status = 'queued';
    download.error = reason;
    download.eta = 'Retrying';
    this.retryAt.set(download.id, this.clock.now() + delay);
    this.appendLog(download.id, 'Retry scheduled in ' + Math.ceil(delay / 1000) + 's.');
    this.requeue(download);
  }

  /**
   * A transfer that failed for lack of network, after its retries: it waits, without a slot, and
   * is tried again with backoff (5, 10, 20, 40, then every 60 seconds). The try is the transfer
   * itself, so it goes only to its own source through its own route (proxy, Tor or the gate) and
   * resumes from the partial file. Returns false once the wait has lasted `networkWait` minutes,
   * or if that setting is 0; the transfer then fails.
   */
  private waitForNetwork(download: Download, reason: string, kind: NetworkFailure): boolean {
    const limit = Math.round(this.settings().networkWait * 60000);
    // Time asleep does not count (utils/clock.ts): a Mac that slept through the wait still waits.
    const plan = this.networkWaits.plan(download.id, limit, !!download.waiting);
    if (!plan) return false;
    if (!download.waiting) {
      const route = download.useTor ? ' through Tor' : download.proxy ? ' through its proxy' : '';
      this.appendLog(
        download.id,
        describeNetworkFailure(kind) + '. Waiting for the network: FLUX tries this transfer again' + route +
          ' from time to time, and gives up after ' + span(limit) + '.',
      );
    }
    download.waiting = 'network';
    download.waitingSince = plan.since;
    download.waitingUntil = plan.until;
    download.nextAttemptAt = plan.next;
    download.status = 'queued';
    download.eta = 'Retrying';
    download.error = reason;
    this.retryAt.set(download.id, plan.at);
    this.appendLog(download.id, 'Next check in ' + Math.ceil((plan.at - this.clock.now()) / 1000) + 's.');
    this.requeue(download);
    return true;
  }

  /**
   * The Mac woke from sleep (or the engine was stopped for a while). Transfers waiting for the
   * network are checked within a few seconds, with their backoff from the start, rather than at
   * the end of an interval that began before the sleep. Their waits go on: sleep did not count,
   * so the times shown for them move on by the time asleep.
   */
  private woke() {
    const soon = this.networkWaits.woke();
    const now = this.clock.now();
    const wall = this.clock.wall();
    const limit = Math.round(this.settings().networkWait * 60000);
    for (const id of this.queue) {
      const download = this.downloads.get(id);
      if (!download?.waiting || this.attempts.has(id)) continue;
      const at = Math.min(this.retryAt.get(id) ?? soon, soon);
      this.retryAt.set(id, at);
      download.nextAttemptAt = new Date(wall + Math.round(at - now)).toISOString();
      const since = wall - Math.round(this.networkWaits.waited(id));
      download.waitingSince = new Date(since).toISOString();
      download.waitingUntil = new Date(since + limit).toISOString();
      this.appendLog(id, 'The Mac woke from sleep. Next check in ' + Math.max(1, Math.ceil((at - now) / 1000)) + 's.');
      this.broadcast(download);
    }
  }

  /** Data is arriving again: the wait is over. */
  private networkBack(download: Download) {
    this.clearWaiting(download);
    download.error = undefined;
    this.appendLog(download.id, 'The network is back. Resuming the transfer.');
    this.saveState();
  }

  private clearWaiting(download: Download) {
    delete download.waiting;
    delete download.waitingSince;
    delete download.waitingUntil;
    delete download.nextAttemptAt;
    this.networkWaits.clear(download.id);
  }

  /**
   * Back in the queue after a failed attempt, ahead of the transfers that have not started yet
   * (behind others coming back the same way), so a retry or a wait keeps its place.
   */
  private requeue(download: Download) {
    this.queue = this.queue.filter((id) => id !== download.id);
    let at = 0;
    while (at < this.queue.length && this.retryAt.has(this.queue[at])) at++;
    this.queue.splice(at, 0, download.id);
    this.sortQueue();
  }

  setSpeedLimit(limitStr: string): { limitBps: number; message: string } {
    const bps = parseRate(limitStr || 'off', 'M');
    if (bps === null) throw new Error('Invalid speed limit format. Use e.g. 5M, 1.5M, 500K, or off');
    // Web transfers that share the total follow a change at once; the rest take it when they start.
    bandwidthGate.setLimit(bps);
    const total = this.settings().totalLimit;
    if (bps === 0) {
      this.speedLimitBps = 0;
      this.saveState();
      return {
        limitBps: 0,
        message: total
          ? 'Download limit off. Web downloads sharing the total are no longer limited; others are not limited from their next start.'
          : 'Download limit off. Transfers that start or resume from now on are not limited.',
      };
    }
    this.speedLimitBps = bps;
    this.saveState();
    if (total)
      return {
        limitBps: bps,
        message: `Total download limit set to ${(bps / (1024 * 1024)).toFixed(2)} MB/s, shared by all web downloads. Running ones that share it follow it now. Torrents count toward it, and each is also limited to it on its own.`,
      };
    return {
      limitBps: this.speedLimitBps,
      message: `Download limit set to ${(this.speedLimitBps / (1024 * 1024)).toFixed(2)} MB/s per transfer. Transfers that start or resume from now on use it.`,
    };
  }

  setTorrentLimits(id:string, down:number|null, up:number|null) {
    const job=this.downloads.get(id);
    if(!job || !['torrent','magnet'].includes(job.type)) return false;
    job.torrentDownloadLimit=down ?? undefined;
    job.torrentUploadLimit=up ?? undefined;
    this.broadcast(job);
    return true;
  }
  getUploadLimit() { return this.uploadLimit; }
  setUploadLimit(value: string) {
    this.uploadLimit = value;
    this.saveState();
  }

  getHighThroughput() {
    return this.highThroughput;
  }
  setHighThroughput(value: boolean) {
    this.highThroughput = value;
    this.saveState();
  }

  prioritize(id: string) {
    const job = this.downloads.get(id);
    if (!job || job.status !== 'queued' || !this.queue.includes(id)) return false;
    job.priority = 'highest';
    this.queue = [id, ...this.queue.filter((entry) => entry !== id)];
    this.sortQueue();
    this.appendLog(id, 'Moved to the front of the queue.');
    this.broadcast(job);
    return true;
  }

  getSpeedLimitBps(): number {
    return this.speedLimitBps;
  }

  async getThumbnail(id: string): Promise<string | undefined> {
    const download = this.downloads.get(id);
    if (!download || download.status !== 'completed' || !/^[a-zA-Z0-9-]+$/.test(id)) return;
    const dest = join(THUMB_DIR, id + '.jpg');
    const cached = await stat(dest).catch(() => null);
    const completedAt = download.completedAt;
    if (cached?.isFile() && cached.size && cached.mtimeMs + 1 >= (Date.parse(completedAt || '') || 0))
      return dest;

    const source = download.outputPath;
    if (!source || (!previewVideo.test(source) && !previewImage.test(source))) return;
    const key = id + '@' + (completedAt || '');
    const pending = this.thumbnails.get(key);
    if (pending) return pending;

    const current = () =>
      this.downloads.get(id) === download &&
      download.status === 'completed' &&
      download.outputPath === source &&
      download.completedAt === completedAt;
    const work = this.thumbnailQueue
      .then(async () => {
        if (!current()) return;
        const tmp = join(THUMB_DIR, id + '.' + randomUUID() + '.jpg');
        try {
          const [file, root] = await Promise.all([realpath(source), realpath(DOWNLOAD_DIR)]);
          if (!file.startsWith(root + sep) || !(await stat(file)).isFile()) return;
          await mkdir(THUMB_DIR, { recursive: true });
          const binary = await resolveBinary('ffmpeg');
          // A seek beyond a short clip can fail or exit with no frames, depending on FFmpeg.
          for (const offset of previewVideo.test(source) ? [3, 0] : [0]) {
            try {
              await execFileAsync(
                binary,
                [
                  '-nostdin',
                  '-loglevel',
                  'error',
                  '-y',
                  '-protocol_whitelist',
                  'file',
                  '-format_whitelist',
                  'mov,matroska,webm,avi,flv,image2,jpeg_pipe,png_pipe,bmp_pipe,tiff_pipe,webp_pipe,gif,apng,avif',
                  ...(offset ? ['-ss', String(offset)] : []),
                  '-i',
                  file,
                  '-map',
                  '0:v:0',
                  '-vf',
                  'scale=480:320:force_original_aspect_ratio=decrease,thumbnail=24',
                  '-frames:v',
                  '1',
                  '-pix_fmt',
                  'yuvj420p',
                  '-q:v',
                  '3',
                  tmp,
                ],
                { timeout: 15000 },
              );
              if ((await stat(tmp)).size) break;
            } catch (err) {
              if (!offset) throw err;
            }
          }
          if (!(await stat(tmp)).size || !current()) return;
          await rename(tmp, dest);
          if (!current()) {
            await unlink(dest).catch(() => {});
            return;
          }
          download.thumbnailPath = dest;
          this.broadcast(download);
          return dest;
        } catch (err) {
          logger.debug({ id, err }, 'File preview unavailable');
          return undefined;
        } finally {
          await unlink(tmp).catch(() => {});
        }
      })
      .finally(() => this.thumbnails.delete(key));
    this.thumbnails.set(key, work);
    this.thumbnailQueue = work;
    return work;
  }

  pause(id: string): boolean {
    const download = this.downloads.get(id);
    if (
      !download ||
      this.removing.has(id) ||
      download.type === 'convert' ||
      !['downloading', 'queued', 'seeding'].includes(download.status)
    )
      return false;
    this.queue = this.queue.filter((queued) => queued !== id);
    this.clearWaiting(download);
    download.status = 'paused';
    if (download.uploadSpeed !== undefined) download.uploadSpeed = 0;
    download.speed = 0;
    download.eta = 'Paused';
    this.appendLog(id, 'Transfer paused.');
    this.attempts.get(id)?.controller.abort();
    this.broadcast(download);
    return true;
  }

  resume(id: string): boolean {
    const download = this.downloads.get(id);
    if (
      !download ||
      this.removing.has(id) ||
      download.status !== 'paused' ||
      download.type === 'convert'
    )
      return false;
    // Resuming is the person's choice: the transfer gets its whole retry budget again.
    download.retries = 0;
    this.progressMark.delete(id);
    this.enqueue(download);
    this.appendLog(id, 'Queued to resume.');
    return true;
  }

  private enqueue(download: Download) {
    this.retryAt.delete(download.id);
    this.clearWaiting(download);
    download.status = 'queued';
    download.error = undefined;
    download.eta = 'Queued';
    download.speed = 0;
    this.queue.push(download.id);
    this.sortQueue();
    this.broadcast(download);
  }

  cancel(id: string): boolean {
    const download = this.downloads.get(id);
    if (!download || this.removing.has(id)) return false;
    // A Media Studio export runs outside the queue: only one still encoding can be cancelled,
    // through the stop its exporter registered.
    if (download.type === 'convert') {
      const stop = this.stoppers.get(id);
      if (!stop || download.status !== 'converting') return false;
      stop();
    } else if (!['queued', 'downloading', 'paused'].includes(download.status)) {
      // A finished, seeding or failed transfer has nothing to cancel: its file stays complete and
      // it is not counted as failed.
      throw new SettingError('This transfer is not running or waiting, so there is nothing to cancel.', 409);
    }
    this.queue = this.queue.filter((queued) => queued !== id);
    this.attempts.get(id)?.controller.abort();
    this.clearWaiting(download);
    download.status = 'error';
    download.error = 'Cancelled by user';
    download.speed = 0;
    download.eta = '—';
    this.broadcast(download);
    return true;
  }

  private async removeFiles(download: Download, partials: boolean) {
    const path = download.outputPath;
    if (!path) return;
    const root = await realpath(DOWNLOAD_DIR);
    let parent: string;
    try {
      parent = await realpath(dirname(path));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw err;
    }
    const target = join(parent, basename(path));
    const inState = stateDirNames.some((name) => {
      const state = join(root, name);
      return target === state || target.startsWith(state + sep);
    });
    if (!target.startsWith(root + sep) || inState)
      throw new Error('File is outside the download folders.');
    if (
      partials &&
      download.type === 'youtube' &&
      download.mediaTemplate === 3 &&
      /^[\w-]+$/.test(download.id)
    ) {
      const stem = partialPrefix + download.id + '.';
      for (const entry of await readdir(parent, { withFileTypes: true })) {
        if (entry.isFile() && entry.name.startsWith(stem)) await unlink(join(parent, entry.name));
      }
      return;
    }
    // Keep the entry and its name reserved until cleanup finishes. Other records can
    // reference the same file after a legacy video download or conversion.
    const others = new Set<string>();
    for (const other of this.downloads.values()) {
      if (other.id !== download.id && other.outputPath) others.add(resolve(other.outputPath));
    }
    for (const suffix of partials ? ['.aria2', '.part', '.part-Frag1', ''] : ['']) {
      if (others.has(resolve(path + suffix))) {
        if (suffix === '')
          throw new Error('Another transfer uses this file. Remove the entry with files kept.');
        continue;
      }
      try {
        if ((await lstat(target + suffix)).isDirectory())
          throw new Error(
            'This transfer contains a folder. Remove the entry and manage the folder in your file manager.',
          );
        await unlink(target + suffix);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
      }
    }
  }

  async remove(id: string, files: 'keep' | 'completed' | 'all' = 'keep'): Promise<boolean> {
    const download = this.downloads.get(id);
    if (!download || this.removing.has(id) || download.status === 'converting') return false;
    this.removing.add(id);
    try {
      this.queue = this.queue.filter((queued) => queued !== id);
      const attempt = this.attempts.get(id);
      if (['queued', 'downloading', 'seeding'].includes(download.status)) {
        download.status = 'paused';
        download.eta = 'Paused';
        download.speed = 0;
        this.broadcast(download);
      }
      if (attempt) {
        attempt.controller.abort();
        await attempt.done;
      }
      if (files === 'all') {
        // Remove history even if the local file is already gone.
        await this.removeFiles(download, download.status !== 'completed').catch((err) =>
          logger.warn({ id, err }, 'Removed transfer with file cleanup incomplete'),
        );
      } else if (files === 'completed' && download.status === 'completed') {
        await this.removeFiles(download, false);
      }
      this.downloads.delete(id);
      if (download.importedTorrent) await unlink(torrentFile(id)).catch(() => {});
      if (/^[a-zA-Z0-9-]+$/.test(id)) void unlink(join(THUMB_DIR, id + '.jpg')).catch(() => {});
      this.logs.delete(id);
      this.sessions.delete(id);
      this.retryAt.delete(id);
      this.torRetried.delete(id);
      this.networkWaits.clear(id);
      // Its proxy login goes with the last job that names it.
      this.unmovedLogins.delete(id);
      if (download.proxyCredential) await this.releaseProxyLogins([download.proxyCredential]);
      broadcastRemoved(id);
      this.saveState();
      return true;
    } finally {
      this.removing.delete(id);
    }
  }

  retry(id: string): boolean {
    const download = this.downloads.get(id);
    if (
      !download ||
      this.removing.has(id) ||
      !['error', 'completed'].includes(download.status) ||
      download.type === 'convert'
    )
      return false;
    if (
      download.type === 'youtube' &&
      (download.status === 'completed' || (!download.downloaded && download.status === 'error'))
    ) {
      download.mediaTemplate = 3;
      download.outputPath = undefined;
    }
    if (download.status === 'completed') {
      download.outputPath = undefined;
      download.completedAt = undefined;
      download.thumbnailPath = undefined;
      download.note = undefined;
      download.progress = download.downloaded = download.size = 0;
    }
    download.retries = 0;
    this.progressMark.delete(id);
    this.torRetried.delete(id);
    this.enqueue(download);
    return true;
  }

  async shutdown() {
    this.stopping = true;
    // Noted before the pauses below, so the transfers that were running can resume at launch.
    this.quitActive = this.activeOrder();
    for (const id of this.attempts.keys()) this.pause(id);
    const deadline = Date.now() + 1800;
    while ((this.attempts.size || this.flushing) && Date.now() < deadline) {
      await new Promise((done) => setTimeout(done, 25));
    }
    await this.flushState(true);
    await bandwidthGate.stop();
  }

  get(id: string): Download | undefined {
    return this.downloads.get(id);
  }

  getAll(): Download[] {
    return Array.from(this.downloads.values()).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
  }

  getActive(): Download[] {
    return this.getAll().filter((d) => d.status === 'downloading');
  }

  getStats() {
    const all = this.getAll();
    return {
      total: all.length,
      active: all.filter((d) => d.status === 'downloading').length,
      paused: all.filter((d) => d.status === 'paused').length,
      queued: all.filter((d) => d.status === 'queued').length,
      /** Waiting for the network (also counted as queued, or as active while a check runs). */
      waiting: all.filter((d) => d.waiting).length,
      completed: all.filter((d) => d.status === 'completed').length,
      failed: all.filter((d) => d.status === 'error').length,
      totalSpeed: all.filter((d) => d.status === 'downloading').reduce((s, d) => s + d.speed, 0),
    };
  }

  /** Stops for jobs that run outside the queue (Media Studio exports), used by cancel(). */
  private stoppers = new Map<string, () => void>();
  onCancel(id: string, stop: (() => void) | undefined) {
    if (stop) this.stoppers.set(id, stop);
    else this.stoppers.delete(id);
  }

  // Allow external routes to inject directly tracked downloads (e.g., converter)
  /** A progress reading for an injected job: shown at once, saved with the next progress save. */
  injectProgress(download: Download) {
    if (this.downloads.get(download.id) !== download) return this.injectDownload(download);
    broadcastProgress(download);
    this.noteProgress();
  }

  injectDownload(download: Download, log?: string) {
    const created = !this.downloads.has(download.id);
    if (log) this.appendLog(download.id, log);
    this.downloads.set(download.id, download);
    this.broadcast(download, created);
  }

  pauseAll() {
    for (const id of this.downloads.keys()) {
      this.pause(id);
    }
  }

  resumeAll() {
    for (const id of this.downloads.keys()) {
      this.resume(id);
    }
  }

  // Bulk-remove every download with the given status (also deletes files, like remove())
  async clearByStatus(status: Download['status'], files: 'keep' | 'completed' | 'all' = 'keep'): Promise<number> {
    const targets = this.getAll().filter((d) => d.status === status);
    let cleared = 0;
    for (const d of targets) if (await this.remove(d.id, files)) cleared++;
    return cleared;
  }

  private broadcast(download: Download, created = false) {
    broadcastProgress(download, created);
    this.saveState();
  }
}

export const downloadManager = new DownloadManager();
