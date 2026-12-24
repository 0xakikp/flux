import chalk from 'chalk';
import { api, apiPost, apiDelete } from '../client.js';
import { header, box } from '../styles.js';

interface RssFeed {
  id: string;
  name: string;
  url: string;
  checkIntervalMins: number;
  enabled: boolean;
  useTor?: boolean;
  lastCheckedAt?: string;
  lastError?: string;
  createdAt: string;
}

interface RssRule {
  id: string;
  pattern: string;
  feedId?: string;
  enabled: boolean;
  createdAt: string;
}

export async function listRssFeeds(): Promise<void> {
  const data = await api('/api/v1/rss/feeds');
  const feeds: RssFeed[] = data.feeds || data || [];

  console.log();
  console.log(header('RSS Feeds'));
  console.log();

  if (feeds.length === 0) {
    box('RSS', chalk.gray('No feeds configured.\nAdd one with: flx rss add-feed <name> <url>'));
    return;
  }

  for (const f of feeds) {
    const state = f.enabled ? chalk.green('enabled') : chalk.gray('disabled');
    const last = f.lastCheckedAt ? new Date(f.lastCheckedAt).toLocaleString() : 'never';
    console.log(`  ${chalk.bold(f.name)} ${chalk.gray(`(${f.id})`)}`);
    console.log(`    ${chalk.cyan(f.url)}`);
    const route = f.useTor === true ? 'through Tor' : f.useTor === false ? 'direct' : 'Tor default';
    console.log(`    ${chalk.gray(`every ${f.checkIntervalMins}m`)} · ${state} · ${chalk.gray(route)} · ${chalk.gray(`last checked: ${last}`)}`);
    if (f.lastError) console.log(`    ${chalk.yellow(f.lastError)}`);
    console.log();
  }
}

export async function addRssFeed(name: string, url: string, interval?: number, disabled?: boolean, useTor?: boolean): Promise<void> {
  const body: Record<string, unknown> = { name, url };
  if (interval != null) body.checkIntervalMins = interval;
  if (disabled) body.enabled = false;
  if (useTor !== undefined) body.useTor = useTor;

  const feed: RssFeed = await apiPost('/api/v1/rss/feeds', body);
  console.log();
  console.log(chalk.green(`✓ Feed added: ${feed.name} ${chalk.gray(`(${feed.id})`)}`));
  console.log();
}

/** How a feed is fetched and its items downloaded: tor, direct, or default (the Tor default decides). */
export async function setRssRoute(id: string, route: string): Promise<void> {
  const choice = { tor: true, direct: false, default: null }[route.toLowerCase()];
  if (choice === undefined) throw new Error('Choose tor, direct or default.');
  await api(`/api/v1/rss/feeds/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ useTor: choice }),
  });
  console.log(chalk.green(`✓ Feed ${id} now ${choice === null ? 'follows the Tor default' : choice ? 'goes through Tor' : 'connects directly'}.`));
}

export async function removeRssFeed(id: string): Promise<void> {
  await apiDelete(`/api/v1/rss/feeds/${id}`);
  console.log(chalk.gray(`🗑 Removed feed ${id}`));
}

export async function checkRssFeed(feedId: string): Promise<void> {
  const data = await apiPost(`/api/v1/rss/feeds/${feedId}/check`);
  console.log();
  console.log(chalk.cyan(`✓ Feed checked — ${data.matched ?? 0} item${data.matched === 1 ? '' : 's'} matched.`));
  console.log();
}

export async function listRssRules(): Promise<void> {
  const data = await api('/api/v1/rss/rules');
  const rules: RssRule[] = data.rules || data || [];

  console.log();
  console.log(header('RSS Rules'));
  console.log();

  if (rules.length === 0) {
    box('RSS', chalk.gray('No rules configured.\nAdd one with: flx rss add-rule <pattern>'));
    return;
  }

  for (const r of rules) {
    const state = r.enabled ? chalk.green('enabled') : chalk.gray('disabled');
    const scope = r.feedId ? chalk.cyan(`feed: ${r.feedId}`) : chalk.gray('all feeds');
    console.log(`  ${chalk.bold(r.pattern)} ${chalk.gray(`(${r.id})`)}`);
    console.log(`    ${scope} · ${state}`);
    console.log();
  }
}

export async function addRssRule(pattern: string, feedId?: string, disabled?: boolean): Promise<void> {
  const body: Record<string, unknown> = { pattern };
  if (feedId) body.feedId = feedId;
  if (disabled) body.enabled = false;

  const rule: RssRule = await apiPost('/api/v1/rss/rules', body);
  console.log();
  console.log(chalk.green(`✓ Rule added: ${rule.pattern} ${chalk.gray(`(${rule.id})`)}`));
  console.log();
}

export async function removeRssRule(id: string): Promise<void> {
  await apiDelete(`/api/v1/rss/rules/${id}`);
  console.log(chalk.gray(`🗑 Removed rule ${id}`));
}
