import chalk from 'chalk';
import { api, apiPost, apiDelete } from '../client.js';
import { header, box, divider, link, statusColors, statusEmojis, formatSize, formatSpeed, progressBar } from '../styles.js';
import type { Download } from '../types.js';
import { readPassword } from './creds.js';

/**
 * A proxy URL ready to send: a user name without a password asks for the password (typed without
 * echo, or read from standard input), so it never has to be on the command line, where it stays
 * in shell history and any account can read it with `ps` while flx runs. The engine keeps the
 * login in its credential store and the job only the address.
 */
export async function proxyWithLogin(proxy: string, warnInline = true): Promise<string> {
  let url: URL;
  try {
    url = new URL(proxy);
  } catch {
    throw new Error('The proxy address is not a valid URL, such as http://127.0.0.1:8080 or socks5h://127.0.0.1:9050.');
  }
  if (url.password) {
    if (warnInline)
      console.error(
        chalk.yellow(
          'A proxy password on the command line stays in your shell history, and other accounts can see it while flx runs. ' +
            'Give only the user name (http://user@host:port) to type it instead.',
        ),
      );
    return proxy;
  }
  if (!url.username) return proxy;
  const password = await readPassword('Proxy password for ' + decodeURIComponent(url.username) + ': ');
  if (!password) throw new Error('No proxy password given.');
  url.password = encodeURIComponent(password);
  return url.toString();
}

export async function listDownloads(activeOnly = false): Promise<void> {
  const [data, config] = await Promise.all([
    api(activeOnly ? '/api/v1/downloads/active' : '/api/v1/downloads'),
    api('/api/v1/system/config'),
  ]);
  const downloads: Download[] = data.downloads || [];

  console.log();
  console.log(header(activeOnly ? 'Active Downloads' : 'Downloads'));
  console.log(chalk.gray(`📁 ${config.downloadDir}`));
  console.log();

  if (downloads.length === 0) {
    box('Status', chalk.gray('No downloads in queue.\nAdd one with: flx download <url>'));
    return;
  }

  for (const d of downloads) {
    const color = statusColors[d.status] || chalk.white;
    const emoji = statusEmojis[d.status] || '•';
    const name = chalk.white(d.filename || d.url);
    const bar = progressBar(d.progress, 16);
    const percent = chalk.bold(`${d.progress.toFixed(1)}%`);

    const lines = [
      `${emoji} ${name}`,
      `   ${bar} ${percent}  ${formatSpeed(d.speed)}  ${formatSize(d.size)}`,
      `   ${color(d.status.toUpperCase())} · ${chalk.gray(d.id)}`,
    ];

    if (d.outputPath) {
      lines.push(`   💾 ${link(d.outputPath, `file://${d.outputPath}`)}`);
    }
    if (d.error) {
      lines.push(`   ⚠️  ${chalk.red(d.error)}`);
    }

    console.log(lines.join('\n'));
    console.log();
  }

  divider();
  console.log(chalk.gray(`Use "flx info <id>" for full details.`));
  console.log();
}

export async function showStats(): Promise<void> {
  const stats = await api('/api/v1/downloads/stats');

  console.log();
  console.log(header('Download Stats'));
  console.log();

  const content = [
    `${chalk.cyan('Active:')}    ${stats.active}`,
    `${chalk.yellow('Paused:')}    ${stats.paused}`,
    `${chalk.gray('Queued:')}    ${stats.queued}`,
    `${chalk.green('Completed:')} ${stats.completed}`,
    `${chalk.red('Failed:')}     ${stats.failed}`,
    `${chalk.white('Total:')}     ${stats.total}`,
    '',
    `${chalk.cyan('Total Speed:')} ${formatSpeed(stats.totalSpeed)}`,
  ].join('\n');

  box('Overview', content);
  console.log();
}

export function renderDownloadCard(download: Download, title = 'Download Added'): void {
  const color = statusColors[download.status] || chalk.cyan;
  const emoji = statusEmojis[download.status] || '⬇️';
  const name = chalk.bold(download.filename || download.url);
  const bar = progressBar(download.progress || 0, 20);
  const percent = chalk.bold(`${(download.progress || 0).toFixed(1)}%`);
  const typeBadge = chalk.cyan(`[${(download.type || 'http').toUpperCase()}]`);

  const lines = [
    `${emoji} ${name}`,
    `   ${bar} ${percent}  ${formatSpeed(download.speed || 0)}  ${formatSize(download.size || 0)}`,
    `   ${color((download.status || 'queued').toUpperCase())} · ${chalk.gray(download.id.slice(0, 8))} · ${typeBadge}`,
  ];

  if (download.outputPath) {
    lines.push(`   💾 ${chalk.gray(download.outputPath)}`);
  }

  box(title, lines.join('\n'));
}

export interface AddDownloadOptions {
  type?: string;
  filename?: string;
  cookiesFromBrowser?: string;
  proxy?: string;
  /** true: through Tor. false: directly (a torrent needs this when Tor is the default). */
  useTor?: boolean;
  seedTime?: number;
  force?: boolean;
  /** The FLUX shell keeps no history, so it does not warn about an inline proxy password. */
  warnInline?: boolean;
}

export async function addDownload(
  url: string,
  options: AddDownloadOptions = {},
): Promise<void> {
  const inferredType = options.type || inferType(url);
  const body: Record<string, string | number | boolean | undefined> = { url, type: inferredType };
  if (options.filename) body.filename = options.filename;
  if (options.cookiesFromBrowser) body.cookiesFromBrowser = options.cookiesFromBrowser;
  if (options.proxy) body.proxy = await proxyWithLogin(options.proxy, options.warnInline ?? true);
  if (options.useTor !== undefined) body.useTor = options.useTor;
  if (options.seedTime != null) body.seedTime = options.seedTime;
  if (options.force) body.force = true;

  const res: { duplicate?: boolean; download?: Download } & Download = await apiPost('/api/v1/downloads', body);
  console.log();

  if (res.duplicate && res.download) {
    const existing = res.download;
    const color = statusColors[existing.status] || chalk.white;
    console.log(chalk.yellow('⚠ Already in queue — duplicate skipped.'));
    console.log(chalk.gray(`   Existing download: ${chalk.white(existing.filename || existing.url)}`));
    console.log(`   ${color((existing.status || 'queued').toUpperCase())} · ${chalk.gray(existing.id)}`);
    console.log(chalk.gray('   Use --force to add it anyway.'));
    console.log();
    return;
  }

  renderDownloadCard(res, '✓ Download Started');
  console.log();
}

const CLEARABLE_STATUSES = ['queued', 'downloading', 'paused', 'completed', 'error', 'converting', 'seeding'] as const;

export async function clearDownloads(status: string, deleteFiles = false): Promise<void> {
  if (!CLEARABLE_STATUSES.includes(status as (typeof CLEARABLE_STATUSES)[number])) {
    console.log(chalk.red(`✕ Invalid status: ${status}`));
    console.log(chalk.gray(`  Allowed: ${CLEARABLE_STATUSES.join(', ')}`));
    return;
  }

  const data = await apiPost('/api/v1/downloads/clear', { status, files: deleteFiles ? 'all' : 'keep' });
  console.log();
  console.log(chalk.cyan(`🗑 Cleared ${data.cleared ?? 0} ${status} download${data.cleared === 1 ? '' : 's'}${deleteFiles ? ' and their files' : ' (files kept)'}.`));
  console.log();
}

export async function pauseDownload(id: string): Promise<void> {
  await apiPost(`/api/v1/downloads/${id}/pause`);
  console.log(chalk.yellow(`⏸ Paused ${id}`));
}

export async function resumeDownload(id: string): Promise<void> {
  await apiPost(`/api/v1/downloads/${id}/resume`);
  console.log(chalk.cyan(`▶ Resumed ${id}`));
}

export async function cancelDownload(id: string): Promise<void> {
  await apiPost(`/api/v1/downloads/${id}/cancel`);
  console.log(chalk.red(`✕ Cancelled ${id}`));
}

export async function retryDownload(id: string): Promise<void> {
  if (!id || id === 'all' || id === 'failed') {
    const data = await api('/api/v1/downloads');
    const failed = (data.downloads || []).filter((d: Download) => d.status === 'error');
    if (failed.length === 0) {
      console.log(chalk.gray('No failed downloads to retry.'));
      return;
    }
    for (const d of failed) {
      await apiPost(`/api/v1/downloads/${d.id}/retry`);
      console.log(chalk.cyan(`↻ Retrying ${d.filename || d.id}`));
    }
    return;
  }

  const data = await api('/api/v1/downloads');
  const match = (data.downloads || []).find(
    (d: Download) => d.id === id || d.id.startsWith(id) || d.filename === id || d.filename.startsWith(id)
  );

  const targetId = match ? match.id : id;
  await apiPost(`/api/v1/downloads/${targetId}/retry`);
  console.log(chalk.cyan(`↻ Retrying ${match?.filename || targetId}`));
}

export async function removeDownload(id: string, deleteFiles = false): Promise<void> {
  await apiDelete(`/api/v1/downloads/${encodeURIComponent(id)}?files=${deleteFiles ? 'all' : 'keep'}`);
  console.log(chalk.gray(`🗑 Removed ${id}${deleteFiles ? ' and its files' : ' (files kept)'}`));
}

export function inferType(url: string): string {
  if (url.startsWith('magnet:')) return 'magnet';
  if (/youtube\.com|youtu\.be/i.test(url)) return 'youtube';
  if (/\.torrent$/i.test(url) || url.startsWith('torrent:')) return 'torrent';
  return 'http';
}
