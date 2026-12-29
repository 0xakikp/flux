import { join } from 'path';
import { randomUUID } from 'node:crypto';
import { logger } from '../utils/logger.js';
import { downloadManager, RouteRefusal } from './download-manager.js';
import { stateDir } from '../utils/brand.js';
import { blockWrites, readJsonState, UnreadableStateError, writeJsonDurably } from '../utils/durable.js';
import { loggableUrl, redactText } from '../utils/redact.js';
import { FetchError, RouteError, routedFetch, type FetchRoute } from './routed-fetch.js';
import { DestinationRefused, feedPolicy, type DestinationPolicy } from '../utils/destinations.js';

const STATE_DIR = stateDir();
const RSS_FILE = join(STATE_DIR, 'rss.json');
// 1 (no version field): feeds, rules and the links seen per feed. 2: a feed may carry `useTor`
// (true: through Tor, false: direct). Feeds from version 1 have none, so they follow the Tor
// default for new downloads, as every request FLUX makes for the person now does.
const RSS_VERSION = 2;
// A feed is text: 8 MB is far beyond any real one, and the limit holds on every route.
const FEED_MAX_BYTES = 8 * 1024 * 1024;
// 10 s before routing; a Tor circuit to a new host can take most of that, so 20 s on every route.
const FEED_TIMEOUT_MS = 20_000;
const FEED_MAX_REDIRECTS = 5;

export interface RssFeed {
  id: string;
  name: string;
  url: string;
  checkIntervalMins: number;
  enabled: boolean;
  /**
   * How the feed is fetched and its items downloaded: true through Tor, false directly. Without
   * it, the Tor default for new downloads decides. Torrent items never go through Tor (their peer
   * traffic cannot), so they are added only when this is false or Tor is not the default.
   */
  useTor?: boolean;
  lastCheckedAt?: string;
  createdAt: string;
}

/** A feed as the API shows it: with why its last check failed or added nothing, in this run. */
export type ListedFeed = RssFeed & { lastError?: string };

/** The outcome of one check. `status` is the HTTP status an API reply should use for `error`. */
export interface FeedCheck {
  /** The feed was fetched (through its route) and read. */
  fetched: boolean;
  matched: number;
  error?: string;
  status?: number;
}

export interface RssRule {
  id: string;
  pattern: string;
  feedId?: string;
  enabled: boolean;
  createdAt: string;
}

interface RssState {
  version?: number;
  feeds: RssFeed[];
  rules: RssRule[];
  // persisted seen item links per feed so restarts don't re-queue
  seen: Record<string, string[]>;
}

interface FeedItem {
  title: string;
  link: string;
}

const MAX_ITEMS_PER_FEED = 50;
const MAX_SEEN_PER_FEED = 500;
const CHECK_LOOP_MS = 60_000;
const STARTUP_DELAY_MS = 10_000;

// Minimal hand-rolled XML extraction (RSS <item> and Atom <entry> blocks)
function parseItems(xml: string): FeedItem[] {
  const items: FeedItem[] = [];
  const blocks: string[] = [];
  for (const re of [/<item[\s>]([\s\S]*?)<\/item>/gi, /<entry[\s>]([\s\S]*?)<\/entry>/gi]) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(xml)) !== null) blocks.push(m[1]);
  }

  const stripCdata = (s: string) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').trim();
  const decode = (s: string) =>
    s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&');

  for (const block of blocks.slice(0, MAX_ITEMS_PER_FEED)) {
    const titleMatch = block.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const title = decode(stripCdata(titleMatch ? titleMatch[1] : ''));

    let link: string | undefined;
    // RSS: <link>text</link>
    const rssLink = block.match(/<link[^>]*>([\s\S]*?)<\/link>/i);
    if (rssLink && rssLink[1].trim() && !/^<[^>]*>$/.test(rssLink[1].trim())) {
      link = decode(stripCdata(rssLink[1]));
    }
    // Atom: <link href="..."/>
    if (!link) {
      const atomLink = block.match(/<link[^>]*href=["']([^"']+)["'][^>]*\/?>/i);
      if (atomLink) link = decode(atomLink[1]);
    }
    // Enclosure fallback: <enclosure url="..."/>
    if (!link) {
      const enclosure = block.match(/<enclosure[^>]*url=["']([^"']+)["'][^>]*\/?>/i);
      if (enclosure) link = decode(enclosure[1]);
    }
    // Magnet link anywhere in the block
    if (!link) {
      const magnet = block.match(/magnet:\?[^\s"'<>]+/i);
      if (magnet) link = decode(magnet[0]);
    }

    if (link) items.push({ title, link });
  }
  return items;
}

class RssManager {
  private feeds: Map<string, RssFeed> = new Map();
  private rules: Map<string, RssRule> = new Map();
  private seen: Map<string, Set<string>> = new Map();
  private invalidRuleWarned: Set<string> = new Set();
  private dirty = false;
  private refusedSave = false;
  private checking = false;
  /** Why each feed's last check failed or left matches out, kept in memory for the API. */
  private problems = new Map<string, string>();

  private started = false;
  /** rss.json being read at startup. Nothing is listed or saved before it is done, so a feed added
   * in the first moments cannot replace the file with only itself. */
  private loading: Promise<void> = Promise.resolve();

  /** Load feeds and rules and start checking them. Called once, by the engine at startup, never on
   * import: a script that loads this module must not fetch anyone's feeds (see download-manager.ts). */
  start() {
    if (this.started) return;
    this.started = true;
    this.loading = this.loadState();
    // Delay the checker loop so the download manager has loaded state first
    setTimeout(() => {
      this.checkAllFeeds().catch((err) => logger.warn({ err }, 'RSS initial check failed'));
      setInterval(() => {
        this.checkAllFeeds().catch((err) => logger.warn({ err }, 'RSS check cycle failed'));
      }, CHECK_LOOP_MS);
    }, STARTUP_DELAY_MS);
  }

  private async loadState() {
    try {
      const parsed = (await readJsonState<Partial<RssState>>(RSS_FILE, (d, m) => logger.error(d, m))) ?? {};
      if (Array.isArray(parsed.feeds)) {
        for (const f of parsed.feeds) {
          if (f.useTor !== undefined && typeof f.useTor !== 'boolean') delete f.useTor;
          this.feeds.set(f.id, f);
        }
      }
      if (Array.isArray(parsed.rules)) {
        for (const r of parsed.rules) this.rules.set(r.id, r);
      }
      if (parsed.seen && typeof parsed.seen === 'object') {
        for (const [feedId, links] of Object.entries(parsed.seen)) {
          if (Array.isArray(links)) this.seen.set(feedId, new Set(links.slice(-MAX_SEEN_PER_FEED)));
        }
      }
      logger.info({ feeds: this.feeds.size, rules: this.rules.size }, 'Loaded RSS state');
    } catch (err: any) {
      if (err.code !== 'ENOENT') {
        blockWrites(RSS_FILE, err.code ?? 'it could not be loaded');
        logger.error({ err }, 'Failed to load RSS state; FLUX will not overwrite rss.json');
      }
    }
  }

  /** Resolves once rss.json has been read (at once if the manager was never started). */
  ready(): Promise<void> {
    return this.loading;
  }

  private async flushState() {
    await this.loading;
    if (!this.dirty) return;
    this.dirty = false;
    try {
      const seen: Record<string, string[]> = {};
      for (const [feedId, links] of this.seen.entries()) {
        seen[feedId] = [...links].slice(-MAX_SEEN_PER_FEED);
      }
      const data: RssState = {
        version: RSS_VERSION,
        feeds: [...this.feeds.values()],
        rules: [...this.rules.values()],
        seen,
      };
      await writeJsonDurably(RSS_FILE, data);
    } catch (err) {
      if (err instanceof UnreadableStateError) {
        if (!this.refusedSave) logger.error({ file: err.file }, err.message);
        this.refusedSave = true;
      } else logger.error({ err }, 'Failed to save RSS state');
    }
  }

  private save() {
    this.dirty = true;
    void this.flushState();
  }

  // ---- Feed CRUD ----

  listFeeds(): ListedFeed[] {
    return [...this.feeds.values()].map((feed) => this.listed(feed));
  }

  listed(feed: RssFeed): ListedFeed {
    const problem = this.problems.get(feed.id);
    return problem ? { ...feed, lastError: problem } : feed;
  }

  getFeed(id: string): RssFeed | undefined {
    return this.feeds.get(id);
  }

  addFeed(input: { name: string; url: string; checkIntervalMins?: number; enabled?: boolean; useTor?: boolean }): RssFeed {
    const feed: RssFeed = {
      id: randomUUID(),
      name: input.name,
      url: input.url,
      checkIntervalMins: input.checkIntervalMins ?? 60,
      enabled: input.enabled ?? true,
      useTor: input.useTor,
      createdAt: new Date().toISOString(),
    };
    this.feeds.set(feed.id, feed);
    this.save();
    return feed;
  }

  updateFeed(
    id: string,
    patch: Partial<Pick<RssFeed, 'name' | 'url' | 'checkIntervalMins' | 'enabled'>> & { useTor?: boolean | null },
  ): RssFeed | undefined {
    const feed = this.feeds.get(id);
    if (!feed) return undefined;
    if (patch.name !== undefined) feed.name = patch.name;
    if (patch.url !== undefined) feed.url = patch.url;
    // null: follow the Tor default again.
    if (patch.useTor === null) delete feed.useTor;
    else if (patch.useTor !== undefined) feed.useTor = patch.useTor;
    if (patch.url !== undefined || patch.useTor !== undefined) this.problems.delete(id);
    if (patch.checkIntervalMins !== undefined) feed.checkIntervalMins = patch.checkIntervalMins;
    if (patch.enabled !== undefined) feed.enabled = patch.enabled;
    this.save();
    return feed;
  }

  removeFeed(id: string): boolean {
    const ok = this.feeds.delete(id);
    if (ok) {
      this.seen.delete(id);
      this.problems.delete(id);
      this.save();
    }
    return ok;
  }

  // ---- Rule CRUD ----

  listRules(): RssRule[] {
    return [...this.rules.values()];
  }

  getRule(id: string): RssRule | undefined {
    return this.rules.get(id);
  }

  addRule(input: { pattern: string; feedId?: string; enabled?: boolean }): RssRule {
    const rule: RssRule = {
      id: randomUUID(),
      pattern: input.pattern,
      feedId: input.feedId,
      enabled: input.enabled ?? true,
      createdAt: new Date().toISOString(),
    };
    this.rules.set(rule.id, rule);
    this.save();
    return rule;
  }

  updateRule(id: string, patch: { pattern?: string; feedId?: string; enabled?: boolean }): RssRule | undefined {
    const rule = this.rules.get(id);
    if (!rule) return undefined;
    if (patch.pattern !== undefined) rule.pattern = patch.pattern;
    if (patch.feedId !== undefined) rule.feedId = patch.feedId || undefined;
    if (patch.enabled !== undefined) rule.enabled = patch.enabled;
    this.save();
    return rule;
  }

  removeRule(id: string): boolean {
    const ok = this.rules.delete(id);
    if (ok) this.save();
    return ok;
  }

  // ---- Background checking ----

  private matchesRules(feedId: string, title: string): boolean {
    for (const rule of this.rules.values()) {
      if (!rule.enabled) continue;
      if (rule.feedId && rule.feedId !== feedId) continue;
      try {
        if (new RegExp(rule.pattern, 'i').test(title)) return true;
      } catch {
        if (!this.invalidRuleWarned.has(rule.id)) {
          this.invalidRuleWarned.add(rule.id);
          logger.warn({ ruleId: rule.id, pattern: rule.pattern }, 'Skipping invalid RSS rule regex');
        }
      }
    }
    return false;
  }

  /**
   * Fetches a feed through its route (Tor, by the feed's choice or the default), with a size,
   * time and redirect limit on every route. Throws RouteError if the route cannot be used: the
   * feed is then not fetched at all, never fetched directly instead.
   */
  private async fetchFeed(feed: RssFeed, route: FetchRoute | undefined, destinations: DestinationPolicy): Promise<string> {
    const res = await routedFetch(feed.url, {
      route,
      timeoutMs: FEED_TIMEOUT_MS,
      maxBytes: FEED_MAX_BYTES,
      maxRedirects: FEED_MAX_REDIRECTS,
      headers: { 'User-Agent': 'FLUX RSS/2.0' },
      what: 'The feed',
      // The feed's address is the person's; where it redirects is not (utils/destinations.ts).
      destinations,
    });
    if (res.status < 200 || res.status >= 300) throw new FetchError('The feed answered HTTP ' + res.status + '.');
    return res.body.toString('utf8');
  }

  async checkAllFeeds(): Promise<number> {
    if (this.checking) return 0;
    this.checking = true;
    try {
      let matched = 0;
      const now = Date.now();
      for (const feed of this.feeds.values()) {
        if (!feed.enabled) continue;
        const last = feed.lastCheckedAt ? Date.parse(feed.lastCheckedAt) : 0;
        if (last && now - last < feed.checkIntervalMins * 60_000) continue;
        matched += (await this.checkFeed(feed.id)).matched;
      }
      return matched;
    } finally {
      this.checking = false;
    }
  }

  /** Checks one feed: how many new downloads were queued, and why it failed or left matches out. */
  async checkFeed(feedId: string): Promise<FeedCheck> {
    const feed = this.feeds.get(feedId);
    if (!feed) return { fetched: false, matched: 0 };
    let xml: string;
    // What the feed brings in (its redirects, its items and theirs) may reach the internet, the
    // feed's own origin, and the local network only if the feed is on it (utils/destinations.ts).
    // The feed's name is looked up here only when no route resolves it.
    let policy: DestinationPolicy;
    try {
      const route = downloadManager.lookupRoute(feed.useTor, "this feed's Tor choice");
      policy = await feedPolicy(feed.url, !route);
      xml = await this.fetchFeed(feed, route, policy);
    } catch (err) {
      const error = redactText(err instanceof Error ? err.message : String(err));
      const status = err instanceof RouteError ? 409 : err instanceof DestinationRefused ? 403 : 502;
      this.problems.set(feed.id, error);
      // A feed address can carry a passkey: logs get it without the query string.
      logger.warn({ feedId: feed.id, url: loggableUrl(feed.url), err: error }, 'Failed to fetch RSS feed');
      return { fetched: false, matched: 0, error, status };
    }
    this.problems.delete(feed.id);

    feed.lastCheckedAt = new Date().toISOString();
    const seenSet = this.seen.get(feed.id) ?? new Set<string>();
    this.seen.set(feed.id, seenSet);

    let matched = 0;
    const refused: string[] = [];
    const blocked: string[] = [];
    const items = parseItems(xml);
    for (const item of items) {
      if (seenSet.has(item.link)) continue;
      const matches = this.matchesRules(feed.id, item.title);
      if (matches && !downloadManager.findDuplicate(item.link)) {
        try {
          // Items take the feed's route. A torrent refused for it stays unseen, so it is added once
          // the feed is set to connect directly.
          downloadManager.create({
            url: item.link,
            type: item.link.startsWith('magnet:') ? 'magnet' : undefined,
            category: 'Torrents',
            useTor: feed.useTor,
            automated: policy,
          });
          matched++;
          logger.info({ feedId: feed.id, title: item.title, link: loggableUrl(item.link) }, 'RSS auto-queued download');
        } catch (err) {
          const why = redactText(err instanceof Error ? err.message : String(err));
          if (err instanceof RouteRefusal) {
            refused.push(why);
            continue;
          }
          // Never allowed for this feed: seen, so it is not tried again.
          if (err instanceof DestinationRefused) blocked.push(why);
          logger.warn({ feedId: feed.id, link: loggableUrl(item.link), err: why }, 'RSS match could not be added');
        }
      } else if (matches) logger.info({ feedId: feed.id, link: loggableUrl(item.link) }, 'RSS match skipped: already queued');
      seenSet.add(item.link);
      while (seenSet.size > MAX_SEEN_PER_FEED) {
        const first = seenSet.values().next().value;
        if (first === undefined) break;
        seenSet.delete(first);
      }
    }
    this.save();
    if (!refused.length && !blocked.length) return { fetched: true, matched };
    const notAdded = (list: string[]) => list.length + (list.length === 1 ? ' matching item was' : ' matching items were') + ' not added: ';
    const error = [
      ...(refused.length ? [notAdded(refused) + refused[0] + ' To add them, set this feed to connect directly.'] : []),
      ...(blocked.length ? [notAdded(blocked) + blocked[0]] : []),
    ].join(' ');
    this.problems.set(feed.id, error);
    if (refused.length) logger.warn({ feedId: feed.id, count: refused.length }, 'RSS matches not added: their route cannot be kept');
    if (blocked.length) logger.warn({ feedId: feed.id, count: blocked.length }, 'RSS matches not added: they lead to this Mac or the local network');
    return { fetched: true, matched, error, status: 409 };
  }
}

export const rssManager = new RssManager();
