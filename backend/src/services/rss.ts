import { join } from 'path';
import { randomUUID } from 'node:crypto';
import { logger } from '../utils/logger.js';
import { downloadManager } from './download-manager.js';
import { stateDir } from '../utils/brand.js';
import { readJsonState, writeJsonDurably } from '../utils/durable.js';

const STATE_DIR = stateDir();
const RSS_FILE = join(STATE_DIR, 'rss.json');

export interface RssFeed {
  id: string;
  name: string;
  url: string;
  checkIntervalMins: number;
  enabled: boolean;
  lastCheckedAt?: string;
  createdAt: string;
}

export interface RssRule {
  id: string;
  pattern: string;
  feedId?: string;
  enabled: boolean;
  createdAt: string;
}

interface RssState {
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
  private checking = false;

  private started = false;

  /** Load feeds and rules and start checking them. Called once, by the engine at startup, never on
   * import: a script that loads this module must not fetch anyone's feeds (see download-manager.ts). */
  start() {
    if (this.started) return;
    this.started = true;
    void this.loadState();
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
        for (const f of parsed.feeds) this.feeds.set(f.id, f);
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
        logger.error({ err }, 'Failed to load RSS state');
      }
    }
  }

  private async flushState() {
    if (!this.dirty) return;
    this.dirty = false;
    try {
      const seen: Record<string, string[]> = {};
      for (const [feedId, links] of this.seen.entries()) {
        seen[feedId] = [...links].slice(-MAX_SEEN_PER_FEED);
      }
      const data: RssState = {
        feeds: [...this.feeds.values()],
        rules: [...this.rules.values()],
        seen,
      };
      await writeJsonDurably(RSS_FILE, data);
    } catch (err) {
      logger.error({ err }, 'Failed to save RSS state');
    }
  }

  private save() {
    this.dirty = true;
    void this.flushState();
  }

  // ---- Feed CRUD ----

  listFeeds(): RssFeed[] {
    return [...this.feeds.values()];
  }

  getFeed(id: string): RssFeed | undefined {
    return this.feeds.get(id);
  }

  addFeed(input: { name: string; url: string; checkIntervalMins?: number; enabled?: boolean }): RssFeed {
    const feed: RssFeed = {
      id: randomUUID(),
      name: input.name,
      url: input.url,
      checkIntervalMins: input.checkIntervalMins ?? 60,
      enabled: input.enabled ?? true,
      createdAt: new Date().toISOString(),
    };
    this.feeds.set(feed.id, feed);
    this.save();
    return feed;
  }

  updateFeed(id: string, patch: Partial<Pick<RssFeed, 'name' | 'url' | 'checkIntervalMins' | 'enabled'>>): RssFeed | undefined {
    const feed = this.feeds.get(id);
    if (!feed) return undefined;
    if (patch.name !== undefined) feed.name = patch.name;
    if (patch.url !== undefined) feed.url = patch.url;
    if (patch.checkIntervalMins !== undefined) feed.checkIntervalMins = patch.checkIntervalMins;
    if (patch.enabled !== undefined) feed.enabled = patch.enabled;
    this.save();
    return feed;
  }

  removeFeed(id: string): boolean {
    const ok = this.feeds.delete(id);
    if (ok) {
      this.seen.delete(id);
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

  private async fetchFeed(url: string): Promise<string> {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(10_000),
      headers: { 'user-agent': 'FLUX RSS/2.0' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.text();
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
        matched += await this.checkFeed(feed.id);
      }
      return matched;
    } finally {
      this.checking = false;
    }
  }

  // Checks one feed; returns how many new downloads were queued
  async checkFeed(feedId: string): Promise<number> {
    const feed = this.feeds.get(feedId);
    if (!feed) return 0;
    let xml: string;
    try {
      xml = await this.fetchFeed(feed.url);
    } catch (err: any) {
      logger.warn({ feedId: feed.id, url: feed.url, err: err.message }, 'Failed to fetch RSS feed');
      return 0;
    }

    feed.lastCheckedAt = new Date().toISOString();
    const seenSet = this.seen.get(feed.id) ?? new Set<string>();
    this.seen.set(feed.id, seenSet);

    let matched = 0;
    const items = parseItems(xml);
    for (const item of items) {
      if (seenSet.has(item.link)) continue;
      seenSet.add(item.link);
      while (seenSet.size > MAX_SEEN_PER_FEED) {
        const first = seenSet.values().next().value;
        if (first === undefined) break;
        seenSet.delete(first);
      }
      if (!this.matchesRules(feed.id, item.title)) continue;
      if (downloadManager.findDuplicate(item.link)) {
        logger.info({ feedId: feed.id, link: item.link }, 'RSS match skipped: already queued');
        continue;
      }
      downloadManager.create({
        url: item.link,
        type: item.link.startsWith('magnet:') ? 'magnet' : undefined,
        category: 'Torrents',
      });
      matched++;
      logger.info({ feedId: feed.id, title: item.title, link: item.link }, 'RSS auto-queued download');
    }
    this.save();
    return matched;
  }
}

export const rssManager = new RssManager();
