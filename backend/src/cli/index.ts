#!/usr/bin/env node
import { Command } from 'commander';
import chalk from 'chalk';
import { basename } from 'path';
import { engineVersion } from '../version.js';
import { ensureBackend, stopBackend, useEngineAt } from './client.js';
import { startRepl } from './repl.js';
import { printAnimatedBanner } from './intro.js';
import { setDebug } from './debug.js';
import { qualityPattern } from './qualities.js';
import {
  listDownloads,
  showStats,
  addDownload,
  pauseDownload,
  resumeDownload,
  cancelDownload,
  retryDownload,
  removeDownload,
  youtubeInfo,
  youtubeSearch,
  youtubeDownload,
  addTorrent,
  listFiles,
  deleteFile,
  watchDownloads,
  showStatus,
  showConfig,
  startDashboardShell,
  showDownloadInfo,
  openDownload,
  openDownloadDir,
  installExtension,
  setSpeedLimit,
  changeTheme,
  searchTorrentsCLI,
  convertMediaCLI,
  showDownloadLogs,
  clearDownloads,
  showTorStatus,
  showStorageBreakdown,
  listClients,
  approveClient,
  denyClient,
  removeClient,
  listRssFeeds,
  addRssFeed,
  removeRssFeed,
  setRssRoute,
  checkRssFeed,
  listRssRules,
  addRssRule,
  removeRssRule,
  listCredentials,
  setCredential,
  removeCredential,
} from './commands/index.js';

const program = new Command();

// Installed as `flx` (alias `fluxctrl`). `flux` is Flux CD's command, so FLUX never takes that name by
// default. The kelex names still work, with a reminder on interactive terminals.
const invokedAs = basename(process.argv[1] || 'flx').replace(/\.js$/, '');
if (invokedAs.startsWith('kelex') && process.stderr.isTTY)
  console.error(chalk.gray(`Kelex is now FLUX. '${invokedAs}' still works; the new command is 'flx'.`));

program
  .name(invokedAs === 'index' || invokedAs.startsWith('kelex') ? 'flx' : invokedAs)
  .description('FLUX: downloads, torrents, media processing and local automation from the terminal')
  .version(engineVersion)
  // No defaults here: FLUX_PORT and FLUX_HOST (or their KELEX_ names) apply unless these are given.
  .option('-p, --port <port>', 'backend port (default: FLUX_PORT, else 3001)')
  .option('-h, --host <host>', 'backend host (default: FLUX_HOST, else 127.0.0.1)')
  .option('-d, --debug', 'show debug output', false);

program
  .command('download <url>')
  .alias('dl')
  .description('Add a new download')
  .option('-t, --type <type>', 'download type (http, youtube, magnet, torrent)')
  .option('-n, --filename <name>', 'custom filename')
  .option('--cookies-from-browser <browser>', 'browser to load cookies from (chrome, firefox, safari, edge, brave)')
  .option('--proxy <proxy>', 'proxy URL (e.g. http://127.0.0.1:8080); give user@ without a password to type it')
  .option('--tor', 'route download through Tor')
  .option('--direct', 'connect directly, even when Tor is the default (torrents need this then)')
  .option('--seed-time <minutes>', 'minutes to keep seeding after completion', (v: string) => Number(v))
  .option('--force', 'add even if the URL/magnet is already queued')
  .action(async (url, options) => {
    if (options.tor && options.direct) throw new Error('Choose --tor or --direct, not both.');
    await ensureBackend();
    await addDownload(url, {
      type: options.type,
      filename: options.filename,
      cookiesFromBrowser: options.cookiesFromBrowser,
      proxy: options.proxy,
      useTor: options.tor ? true : options.direct ? false : undefined,
      seedTime: options.seedTime,
      force: options.force,
    });
  });

program
  .command('list')
  .alias('ls')
  .description('List all downloads')
  .action(async () => {
    await ensureBackend();
    await listDownloads();
  });

program
  .command('active')
  .description('List active downloads')
  .action(async () => {
    await ensureBackend();
    await listDownloads(true);
  });

program
  .command('pause <id>')
  .description('Pause a download')
  .action(async (id) => {
    await ensureBackend();
    await pauseDownload(id);
  });

program
  .command('resume <id>')
  .description('Resume a download')
  .action(async (id) => {
    await ensureBackend();
    await resumeDownload(id);
  });

program
  .command('cancel <id>')
  .alias('stop')
  .description('Cancel / stop a download')
  .action(async (id) => {
    await ensureBackend();
    await cancelDownload(id);
  });

program
  .command('retry <id>')
  .description('Retry a failed download')
  .action(async (id) => {
    await ensureBackend();
    await retryDownload(id);
  });

program
  .command('remove <id>')
  .aliases(['rm', 'delete'])
  .description('Remove a download from the queue (files are kept unless --delete-files)')
  .option('--delete-files', 'also delete the downloaded and partial files')
  .action(async (id, opts) => {
    await ensureBackend();
    await removeDownload(id, Boolean(opts.deleteFiles));
  });

const youtube = program.command('youtube').description('YouTube commands');

youtube
  .command('info <url>')
  .description('Show YouTube video info and formats')
  .action(async (url) => {
    await ensureBackend();
    await youtubeInfo(url);
  });

youtube
  .command('search <query...>')
  .description('Search YouTube')
  .action(async (query) => {
    await ensureBackend();
    await youtubeSearch(query.join(' '));
  });

youtube
  .command('download <url>')
  .alias('dl')
  .description('Add a YouTube download')
  .option('--cookies-from-browser <browser>', 'browser to load cookies from (chrome, firefox, safari, edge, brave)')
  .option('-q, --quality <quality>', 'best, audio, or a height such as 720p (the source decides what exists)')
  .option('-f, --format <ext>', 'output container or audio format, such as mp4, mkv or mp3')
  .action(async (url, options) => {
    if (options.quality && !qualityPattern.test(options.quality)) {
      console.error(chalk.red('Use --quality best, audio, or a height such as 720p.'));
      process.exitCode = 1;
      return;
    }
    await ensureBackend();
    await youtubeDownload(url, options.cookiesFromBrowser, options.quality, options.format);
  });

program
  .command('torrent <url>')
  .description('Add a torrent or magnet link')
  .option('--direct', 'connect to peers directly; needed when Tor is the default, since torrents cannot use Tor')
  .action(async (url, options) => {
    await ensureBackend();
    await addTorrent(url, Boolean(options.direct));
  });

program
  .command('files')
  .description('List downloaded files')
  .action(async () => {
    await ensureBackend();
    await listFiles();
  });

program
  .command('file-delete <name>')
  .description('Delete a downloaded file')
  .action(async (name) => {
    await ensureBackend();
    await deleteFile(name);
  });

program
  .command('stats')
  .description('Show download statistics')
  .action(async () => {
    await ensureBackend();
    await showStats();
  });

program
  .command('info <id>')
  .description('Show detailed info for a download including saved path')
  .action(async (id) => {
    await ensureBackend();
    await showDownloadInfo(id);
  });

program
  .command('config')
  .description('Show configuration including download directory')
  .action(async () => {
    await ensureBackend();
    await showConfig();
  });

program
  .command('open <id>')
  .description('Open a downloaded file in the default app')
  .action(async (id) => {
    await ensureBackend();
    await openDownload(id);
  });

program
  .command('open-dir [id]')
  .alias('od')
  .description('Open the download directory (or a specific download\'s folder)')
  .action(async (id) => {
    await ensureBackend();
    await openDownloadDir(id);
  });

program
  .command('status')
  .alias('s')
  .description('Show live status dashboard of all downloads')
  .action(async () => {
    await ensureBackend();
    await showStatus();
  });

program
  .command('cli')
  .alias('shell')
  .alias('repl')
  .alias('dashboard')
  .description('Open the interactive FLUX workspace')
  .action(async () => {
    await printAnimatedBanner();
    await ensureBackend();
    await startRepl();
  });

program
  .command('watch')
  .description('Watch live download progress')
  .action(async () => {
    await ensureBackend();
    await watchDownloads();
  });

const extCmd = program.command('extension').description('Browser extension management');

extCmd
  .command('install [browser]')
  .alias('open')
  .description('Load the FLUX Capture extension in Brave/Chrome/Edge (e.g. flx extension install brave)')
  .action(async (browser) => {
    await installExtension(browser);
  });

program
  .command('limit <speed>')
  .description(
    'Set the download limit (e.g. flx limit 5M, 500K, or off). It applies to each transfer, and running transfers take it when resumed; with --total it is one limit shared by all web downloads, which running ones follow at once (torrents count toward it and are each limited to it on their own)',
  )
  .option('--total', 'share one limit between all web downloads')
  .option('--each', 'limit each transfer on its own (the default)')
  .action(async (speed, options: { total?: boolean; each?: boolean }) => {
    if (options.total && options.each) {
      console.log(chalk.yellow('Choose --total or --each, not both.'));
      process.exitCode = 1;
      return;
    }
    await ensureBackend();
    await setSpeedLimit(speed, options.total ? 'total' : options.each ? 'each' : undefined);
  });

program
  .command('theme [name]')
  .description('Switch UI color theme (cyber, dracula, matrix, nord, sunset)')
  .action(async (name) => {
    await changeTheme(name);
  });

program
  .command('search <query>')
  .description('Search public torrents from the terminal (through Tor when it is the default)')
  .option('--tor', 'search through Tor')
  .option('--direct', 'search directly, even when Tor is the default')
  .action(async (query, options) => {
    if (options.tor && options.direct) throw new Error('Choose --tor or --direct, not both.');
    await ensureBackend();
    await searchTorrentsCLI(query, options.tor ? true : options.direct ? false : undefined);
  });

program
  .command('convert <id> [format]')
  .description('Convert completed video download to MP3 audio or 720p/1080p MP4')
  .action(async (id, format) => {
    await ensureBackend();
    await convertMediaCLI(id, format || 'mp3');
  });

program
  .command('logs <id>')
  .description('Show recent yt-dlp/aria2c log output for a download')
  .action(async (id) => {
    await ensureBackend();
    await showDownloadLogs(id);
  });

program
  .command('clear <status>')
  .description('Clear all downloads with a status (queued, downloading, paused, completed, error, converting, seeding); files are kept unless --delete-files')
  .option('--delete-files', 'also delete the files of the cleared downloads')
  .action(async (status, opts) => {
    await ensureBackend();
    await clearDownloads(status, Boolean(opts.deleteFiles));
  });

program
  .command('tor')
  .description('Show Tor proxy status')
  .action(async () => {
    await ensureBackend();
    await showTorStatus();
  });

program
  .command('storage')
  .description('Show storage breakdown by file type')
  .action(async () => {
    await ensureBackend();
    await showStorageBreakdown();
  });

const rss = program.command('rss').description('RSS feed auto-download management');

rss
  .command('feeds')
  .description('List RSS feeds')
  .action(async () => {
    await ensureBackend();
    await listRssFeeds();
  });

rss
  .command('add-feed <name> <url>')
  .description('Add an RSS feed')
  .option('--interval <mins>', 'check interval in minutes', (v: string) => Number(v))
  .option('--disabled', 'add feed in disabled state')
  .option('--tor', 'fetch the feed and download its items through Tor')
  .option('--direct', 'fetch the feed and download its items directly, even when Tor is the default')
  .action(async (name, url, options) => {
    if (options.tor && options.direct) throw new Error('Choose --tor or --direct, not both.');
    await ensureBackend();
    await addRssFeed(name, url, options.interval, options.disabled, options.tor ? true : options.direct ? false : undefined);
  });

rss
  .command('route <feedId> <route>')
  .description('Set how a feed is fetched and its items downloaded: tor, direct, or default (follow the Tor default)')
  .action(async (feedId, route) => {
    await ensureBackend();
    await setRssRoute(feedId, route);
  });

rss
  .command('remove-feed <id>')
  .description('Remove an RSS feed')
  .action(async (id) => {
    await ensureBackend();
    await removeRssFeed(id);
  });

rss
  .command('check <feedId>')
  .description('Force-check a feed for new matching items')
  .action(async (feedId) => {
    await ensureBackend();
    await checkRssFeed(feedId);
  });

rss
  .command('rules')
  .description('List RSS auto-download rules')
  .action(async () => {
    await ensureBackend();
    await listRssRules();
  });

rss
  .command('add-rule <pattern>')
  .description('Add an RSS auto-download rule (regex or plain text match)')
  .option('--feed <feedId>', 'scope rule to a specific feed')
  .option('--disabled', 'add rule in disabled state')
  .action(async (pattern, options) => {
    await ensureBackend();
    await addRssRule(pattern, options.feed, options.disabled);
  });

rss
  .command('remove-rule <id>')
  .description('Remove an RSS rule')
  .action(async (id) => {
    await ensureBackend();
    await removeRssRule(id);
  });

const creds = program.command('creds').description('Saved site credentials management');

creds
  .command('list')
  .description('List saved credentials (domains and usernames)')
  .action(async () => {
    await ensureBackend();
    await listCredentials();
  });

creds
  .command('set <domain> <username> [password]')
  .description('Save credentials for a domain (asks for the password, or reads it from standard input)')
  .action(async (domain, username, password) => {
    await ensureBackend();
    await setCredential(domain, username, password);
  });

creds
  .command('remove <domain>')
  .alias('rm')
  .description('Remove saved credentials for a domain')
  .action(async (domain) => {
    await ensureBackend();
    await removeCredential(domain);
  });

const clientsCmd = program.command('clients').description('Browser extensions connected to FLUX');

clientsCmd
  .command('list', { isDefault: true })
  .description('List connected browsers and requests waiting for approval')
  .action(async () => {
    await ensureBackend();
    await listClients();
  });

clientsCmd
  .command('approve <code>')
  .description('Approve the connection request showing this code in your extension')
  .action(async (code) => {
    await ensureBackend();
    await approveClient(code);
  });

clientsCmd
  .command('deny <code>')
  .description('Decline a connection request')
  .action(async (code) => {
    await ensureBackend();
    await denyClient(code);
  });

clientsCmd
  .command('remove <id>')
  .alias('rm')
  .description('Disconnect a browser; it must pair again')
  .action(async (id) => {
    await ensureBackend();
    await removeClient(id);
  });

const server = program.command('server').description('Backend server management');

server
  .command('start')
  .description('Start the backend server')
  .action(async () => {
    await ensureBackend();
    console.log(chalk.gray('Backend is running. Use "flx server stop" to stop it.'));
  });

server
  .command('stop')
  .description('Stop the backend server')
  .action(async () => {
    stopBackend();
    console.log(chalk.gray('Backend stop signal sent.'));
  });

async function main() {
  program.hook('preAction', (thisCommand) => {
    const opts = thisCommand.opts();
    if (opts.debug) {
      setDebug(true);
    }
    useEngineAt(opts.port, opts.host);
  });

  const args = process.argv.slice(2);

  // Show banner for interactive mode
  const isInteractive = args.length === 0;
  if (isInteractive) {
    await printAnimatedBanner();
  }

  if (args.length === 0 || (args.length === 1 && (args[0] === '--help' || args[0] === '-h'))) {
    if (args.length === 0) {
      await ensureBackend();
      await startDashboardShell();
      return;
    }
  }

  await program.parseAsync(process.argv);
}

main().catch((err) => {
  if (process.argv.includes('--debug') || process.argv.includes('-d')) {
    console.error(chalk.red(err.stack || err.message));
  } else {
    console.error(chalk.red(`Error: ${err.message}`));
    console.error(chalk.gray('Run with --debug for more details.'));
  }
  process.exit(1);
});
