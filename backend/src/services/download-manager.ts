import { execFile } from 'node:child_process';
import { chmod, mkdir, unlink, lstat, stat, writeFile, rename, readdir, realpath, link, copyFile, rm } from 'node:fs/promises';
import { constants } from 'node:fs';
import { safeName, browserName, fileInfo, sessionJar } from './source-info.js';
import { promisify, stripVTControlCharacters } from 'node:util';
import { dirname, join, basename, extname, resolve, sep } from 'node:path';
import net from 'node:net';
import { randomUUID } from 'node:crypto';
import { logger } from '../utils/logger.js';
import { downloadRoot, env, partialPrefix, stateDir, stateDirNames } from '../utils/brand.js';
import { readJsonState, writeJsonDurably } from '../utils/durable.js';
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

const execFileAsync = promisify(execFile);
const logClock = new Intl.DateTimeFormat('en-GB', { timeStyle: 'medium', hour12: false });
const timeout = /timed?\s*out|timeout|network is unreachable|connection reset|curl:\s*\(28\)/i;
const permanent =
  /certificate|certificat|self.signed|unsupported url|not installed|ENOENT|HTTP(?: Error)? (?:400|401|404|410)|error: 404|requested format is not available|DRM protected|No peers sent data|unsupported proxy/i;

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
const STATE_VERSION = 5;
const PROGRESS_SAVE_MS = 15000;
// Seconds between checks while a transfer waits for its network; the last step repeats.
const NETWORK_BACKOFF_S = [5, 10, 20, 40, 60];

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
  private removing = new Set<string>();
  private sessions = new Map<string, BrowserCookie[]>();
  private retryAt = new Map<string, number>();
  private thumbnails = new Map<string, Promise<string | undefined>>();
  private thumbnailQueue: Promise<unknown> = Promise.resolve();
  private flushing = false;
  private stopping = false;
  private logs: Map<string, string[]> = new Map();
  private torRetried: Set<string> = new Set();
  private queue: string[] = [];
  /** Checks made in each transfer's current wait for the network, for the backoff. */
  private networkChecks = new Map<string, number>();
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
  // socks5h: names resolve through Tor, so DNS lookups do not leak outside it.
  private torProxy = env('TOR_PROXY') || 'socks5h://127.0.0.1:9050';
  // Settings chosen in the app and saved with the queue. A variable in `fixed` overrides one.
  private stored: EngineSettings = { ...settingDefaults };
  private readonly fixed = fixedSettings();

  getTorProxy(): string {
    return this.torProxy;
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
    for (const line of stripVTControlCharacters(chunk).split('\n')) {
      if (line.trim()) buf.push('[' + logClock.format(Date.now()) + '] ' + line.trimEnd());
    }
    while (buf.length > DownloadManager.MAX_LOG_LINES) buf.shift();
    this.logs.set(id, buf);
  }

  getLogs(id: string): string[] {
    return this.logs.get(id) || [];
  }

  checkTor(): Promise<boolean> {
    return probeTcp(this.torProxy);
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
    void this.ensureDownloadDir();
    void this.loadState().finally(this.begin);
    this.startQueueProcessor();
    setInterval(() => this.flushState(), 1000);
    return this.ready;
  }

  private async loadState() {
    try {
      const parsed = await readJsonState<any>(STATE_FILE, (details, message) => logger.error(details, message));
      if (!parsed) return;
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
          // Jobs saved with the old Tor default resolved names outside Tor.
          if (d.useTor && d.proxy === 'socks5://127.0.0.1:9050') d.proxy = this.torProxy;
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
    } catch (err: any) {
      if (err.code !== 'ENOENT') {
        logger.error({ err }, 'Failed to load download state');
      }
    } finally {
      this.loaded = true;
    }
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
        downloads: this.getAll(),
        queue: this.queue,
        active: this.quitActive ?? this.activeOrder(),
        speedLimitBps: this.speedLimitBps,
        uploadLimit: this.uploadLimit,
        highThroughput: this.highThroughput,
        updatedAt: new Date().toISOString(),
      };
      await writeJsonDurably(STATE_FILE, data);
      this.savedAt = Date.now();
    } catch (err) {
      this.dirty = true;
      logger.error({ err }, 'Failed to save download state');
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
    // Torrents cannot go through the gate, so web transfers sharing the total get what they leave.
    if (this.settings().totalLimit) {
      let torrents = 0;
      for (const d of this.downloads.values())
        if ((d.type === 'torrent' || d.type === 'magnet') && d.status === 'downloading') torrents += (d.speed || 0) * 1048576;
      bandwidthGate.setReserved(torrents);
    } else bandwidthGate.setReserved(0);
    while (this.running() < this.settings().maxConcurrent) {
      const index = this.queue.findIndex(
        (id) => !this.attempts.has(id) && (this.retryAt.get(id) || 0) <= Date.now(),
      );
      if (index < 0) break;
      const [id] = this.queue.splice(index, 1);
      const download = this.downloads.get(id);
      if (download?.status === 'queued') {
        const controller = new AbortController();
        const done = this.startDownload(download, controller);
        this.attempts.set(id, { controller, done });
      }
    }
  }

  async importTorrent(data: Buffer, filename: string) {
    const id = randomUUID();
    const path = torrentFile(id);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, data, { mode: 0o600, flag: 'wx' });
    try {
      const bin = await resolveBinary('aria2c');
      const { stdout } = await execFileAsync(bin, ['--no-conf', '--show-files', '--', path], {
        env: { ...process.env, LC_ALL: 'C' },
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
      const download = this.create({ url: magnet, type: 'torrent', filename }, id);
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
    // An explicit choice wins; the default covers downloads that do not say (the extension, the
    // CLI). Torrents never take the default: aria2 cannot carry peer traffic through Tor.
    const tor = input.useTor ?? (!torrentType && this.settings().torDefault);
    if (torrentType && (tor || /^socks/i.test(input.proxy || '')))
      throw new Error(
        tor
          ? 'Torrents cannot go through Tor: peer traffic would leave Tor. Turn Tor off for this download.'
          : 'Torrents cannot use a SOCKS proxy: aria2 does not route peer traffic through one.',
      );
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
      useTor: tor || undefined,
      proxy: input.proxy || (tor ? this.torProxy : undefined),
      seedTime: input.seedTime,
    };

    this.downloads.set(id, download);
    this.appendLog(id, 'Added to the download queue.');
    this.queue.push(id);
    this.sortQueue();
    logger.info({ id, host: url.hostname }, 'Download created');
    this.broadcast(download, true);
    this.saveState();
    return download;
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
    let settled = '';
    try {
      const cookieFile = await sessionJar(download.url, this.sessions.get(download.id));
      if (cookieFile) cookieDir = dirname(cookieFile);
      if (download.discoverFilename && !download.outputPath) {
        const info = await fileInfo(download, cookieFile, controller.signal).catch(() => null);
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
      const torrent = download.type === 'torrent' || download.type === 'magnet';
      if (this.settings().totalLimit && !torrent) {
        bandwidthGate.setLimit(this.speedLimitBps);
        let why = 'Its proxy cannot be chained through the shared limit';
        lease = await bandwidthGate
          .open(download.id, { upstream: download.proxy, ipv4: !!download.retries && !download.proxy })
          .catch((err: Error) => {
            why = 'The shared limit is unavailable (' + err.message + ')';
            return undefined;
          });
        controller.signal.throwIfAborted();
        shared = !!lease;
        if (!lease && this.speedLimitBps) this.appendLog(download.id, why + ', so this transfer is limited on its own.');
      }
      if (!lease && download.type === 'youtube') {
        lease = await this.carryRoute(download);
        controller.signal.throwIfAborted();
      }
      const context = {
        job: download,
        path: download.outputPath,
        torrentPath: download.importedTorrent ? torrentFile(download.id) : undefined,
        signal: controller.signal,
        cookieFile,
        limit: shared ? 0 : (download.torrentDownloadLimit ?? this.speedLimitBps),
        gate: lease,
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
      if (download.type === 'http' && (hasRoute(download) || lease)) {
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
          lease = await this.carryRoute(download);
          controller.signal.throwIfAborted();
        }
        saved = await transfer({ ...context, path: download.outputPath, gate: lease });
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
      let reason: string = err.cause?.message || err.message || 'Transfer failed';
      // Through the shared limit a tool sees only the gate's 502; the gate knows what failed.
      const gateFailure = lease?.failure();
      if (gateFailure && /\b502\b|Bad Gateway|Proxy connection failed/i.test(reason)) reason += ' (' + gateFailure + ')';
      this.appendLog(download.id, reason);
      const geo = /geo.restrict|not available in your country/i.test(reason);
      if (geo && !download.proxy && !this.torRetried.has(download.id) && (await this.checkTor())) {
        if (controller.signal.aborted) return;
        this.torRetried.add(download.id);
        download.proxy = this.torProxy;
        download.useTor = true;
        this.scheduleRetry(download, reason, 1000);
      } else if (!controller.signal.aborted) {
        const network = permanent.test(reason) ? undefined : networkFailure(reason);
        if (!permanent.test(reason) && !download.waiting && (download.retries || 0) < this.settings().maxRetries) {
          download.retries = (download.retries || 0) + 1;
          this.scheduleRetry(download, reason, Math.min(30000, 2000 * 2 ** (download.retries - 1)));
          if (timeout.test(reason) && download.type === 'youtube' && !download.proxy)
            this.appendLog(download.id, 'Retrying the connection over IPv4.');
        } else if (!network || !this.waitForNetwork(download, reason, network)) {
          const waited = download.waiting && network ? Date.now() - (Date.parse(download.waitingSince ?? '') || Date.now()) : 0;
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
      this.attempts.delete(download.id);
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
  private async carryRoute(download: Download): Promise<GateLease | undefined> {
    if (!download.proxy || /^http:\/\//i.test(download.proxy)) return undefined;
    const lease = await bandwidthGate.open(download.id, { upstream: download.proxy, metered: false }).catch(() => undefined);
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
    this.retryAt.set(download.id, Date.now() + delay);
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
    const now = Date.now();
    const since = (download.waiting && Date.parse(download.waitingSince ?? '')) || now;
    const until = since + limit;
    if (!(limit > 0) || now >= until) return false;
    const checks = this.networkChecks.get(download.id) ?? 0;
    this.networkChecks.set(download.id, checks + 1);
    // The last check comes when the wait ends, so it never fails early or runs long.
    const at = Math.min(now + NETWORK_BACKOFF_S[Math.min(checks, NETWORK_BACKOFF_S.length - 1)] * 1000, until);
    if (!download.waiting) {
      const route = download.useTor ? ' through Tor' : download.proxy ? ' through its proxy' : '';
      this.appendLog(
        download.id,
        describeNetworkFailure(kind) + '. Waiting for the network: FLUX tries this transfer again' + route +
          ' from time to time, and gives up after ' + span(limit) + '.',
      );
    }
    download.waiting = 'network';
    download.waitingSince = new Date(since).toISOString();
    download.waitingUntil = new Date(until).toISOString();
    download.nextAttemptAt = new Date(at).toISOString();
    download.status = 'queued';
    download.eta = 'Retrying';
    download.error = reason;
    this.retryAt.set(download.id, at);
    this.appendLog(download.id, 'Next check in ' + Math.ceil((at - now) / 1000) + 's.');
    this.requeue(download);
    return true;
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
    this.networkChecks.delete(download.id);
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
      this.networkChecks.delete(id);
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
