import readline from 'node:readline';
import chalk from 'chalk';
import { isDebug } from './debug.js';
import { header } from './styles.js';
import {
  listDownloads,
  showStats,
  showStatusLive,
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
  showConfig,
  showDownloadInfo,
  openDownload,
  openDownloadDir,
  setSpeedLimit,
  changeTheme,
  searchTorrentsCLI,
  convertMediaCLI,
  installExtension,
  showDownloadLogs,
  clearDownloads,
  showTorStatus,
  showStorageBreakdown,
  listRssFeeds,
  addRssFeed,
  removeRssFeed,
  checkRssFeed,
  listRssRules,
  addRssRule,
  removeRssRule,
  listCredentials,
  setCredential,
  removeCredential,
} from './commands/index.js';

const COMMANDS = [
  'download', 'dl',
  'list', 'ls', 'active',
  'pause', 'resume', 'cancel', 'stop', 'retry', 'remove', 'rm', 'delete',
  'youtube info', 'youtube search', 'youtube download',
  'torrent add', 'search',
  'limit', 'convert', 'logs',
  'theme', 'extension',
  'files', 'file delete',
  'stats', 'status', 's', 'tor', 'storage',
  'rss feeds', 'rss add-feed', 'rss remove-feed', 'rss check',
  'rss rules', 'rss add-rule', 'rss remove-rule',
  'creds list', 'creds set', 'creds remove',
  'info', 'config', 'open', 'open-dir', 'od',
  'watch', 'clear', 'help', 'quit', 'exit',
];

function printHelp(): void {
  console.log();
  console.log(header('Available FLUX commands'));
  console.log();
  const cmds = [
    ['download <url>', 'Add new HTTP, video, or magnet download'],
    ['youtube download <url>', 'Download YouTube video/audio'],
    ['search <query>', 'Search public torrents directly'],
    ['torrent add <magnet>', 'Add magnet link or torrent'],
    ['convert <id> <format>', 'Convert video to MP3 or 720p/1080p MP4'],
    ['logs <id>', 'Show recent downloader log output'],
    ['clear <status>', 'Bulk-clear downloads by status (completed, error, ...)'],
    ['tor', 'Show Tor proxy status'],
    ['storage', 'Show storage breakdown by file type'],
    ['rss feeds / rules', 'List RSS feeds and auto-download rules'],
    ['rss add-feed <name> <url>', 'Add an RSS feed'],
    ['rss add-rule <pattern>', 'Add an RSS auto-download rule'],
    ['rss check <feedId>', 'Force-check a feed'],
    ['rss remove-feed / remove-rule', 'Remove a feed or rule by id'],
    ['creds list', 'List saved site credentials'],
    ['creds set <domain> <user> <pass>', 'Save credentials for a domain'],
    ['creds remove <domain>', 'Remove saved credentials'],
    ['limit <speed>', 'Download limit per transfer, or --total for one shared by web downloads (e.g. 5M, off)'],
    ['theme [name]', 'Switch UI theme (cyber, dracula, matrix, nord, sunset)'],
    ['extension install', 'Auto-load extension in Brave/Chrome/Edge'],
    ['list / ls', 'List all queued/completed downloads'],
    ['active', 'List active downloading items'],
    ['status / s', 'Show engine overview & storage health'],
    ['info <id>', 'Show detailed download info & saved path'],
    ['pause <id>', 'Pause an active download'],
    ['resume <id>', 'Resume a paused download'],
    ['retry <id|all>', 'Retry a failed download or all failed'],
    ['cancel / stop <id>', 'Cancel an active download'],
    ['remove / rm <id>', 'Remove download entry'],
    ['open <id>', 'Open downloaded file'],
    ['open-dir / od', 'Open download directory in Finder/Explorer'],
    ['config', 'Show system configuration'],
    ['clear', 'Clear screen'],
    ['help / ?', 'Show this command reference'],
    ['quit / exit', 'Exit interactive shell'],
  ];
  for (const [cmd, desc] of cmds) {
    console.log(`  ${chalk.cyan(cmd.padEnd(25))} ${chalk.gray(desc)}`);
  }
  console.log();
}

export async function executeLine(line: string): Promise<boolean> {
  const parts = line.trim().split(/\s+/);
  if (parts.length === 0 || parts[0] === '') return true;

  const [cmd, ...args] = parts;

  try {
    switch (cmd.toLowerCase()) {
      case 'download':
      case 'dl': {
        if (!args[0]) { console.log(chalk.yellow('Usage: download <url> [--cookies-from-browser <browser>] [--proxy <proxy>] [--tor | --direct] [--seed-time <mins>] [--force]')); break; }
        const url = args[0];
        const cbIdx = args.indexOf('--cookies-from-browser');
        const proxyIdx = args.indexOf('--proxy');
        const seedIdx = args.indexOf('--seed-time');
        await addDownload(url, {
          cookiesFromBrowser: cbIdx >= 0 ? args[cbIdx + 1] : undefined,
          proxy: proxyIdx >= 0 ? args[proxyIdx + 1] : undefined,
          useTor: args.includes('--tor') ? true : args.includes('--direct') ? false : undefined,
          seedTime: seedIdx >= 0 ? Number(args[seedIdx + 1]) : undefined,
          force: args.includes('--force'),
          warnInline: false,
        });
        break;
      }

      case 'limit':
        if (!args[0]) { console.log(chalk.yellow('Usage: limit <5M|500K|off> [--total|--each]')); break; }
        await setSpeedLimit(args[0], args.includes('--total') ? 'total' : args.includes('--each') ? 'each' : undefined);
        break;

      case 'theme':
        await changeTheme(args[0]);
        break;

      case 'search':
        if (!args[0]) { console.log(chalk.yellow('Usage: search <query>')); break; }
        await searchTorrentsCLI(args.join(' '));
        break;

      case 'convert':
        if (!args[0]) { console.log(chalk.yellow('Usage: convert <id> [mp3|720p|1080p]')); break; }
        await convertMediaCLI(args[0], args[1] || 'mp3');
        break;

      case 'extension':
        await installExtension(args[1] || args[0]);
        break;

      case 'list':
      case 'ls':
        await listDownloads();
        break;

      case 'active':
        await listDownloads(true);
        break;

      case 'pause':
        if (!args[0]) { console.log(chalk.yellow('Usage: pause <id>')); break; }
        await pauseDownload(args[0]);
        break;

      case 'resume':
        if (!args[0]) { console.log(chalk.yellow('Usage: resume <id>')); break; }
        await resumeDownload(args[0]);
        break;

      case 'cancel':
      case 'stop':
        if (!args[0]) { console.log(chalk.yellow('Usage: cancel <id>')); break; }
        await cancelDownload(args[0]);
        break;

      case 'retry':
        if (!args[0]) { console.log(chalk.yellow('Usage: retry <id|all>')); break; }
        await retryDownload(args[0]);
        break;

      case 'remove':
      case 'rm':
      case 'delete':
        if (!args[0]) { console.log(chalk.yellow('Usage: remove <id> [--delete-files]')); break; }
        await removeDownload(args[0], args.includes('--delete-files'));
        break;

      case 'youtube': {
        const sub = args[0]?.toLowerCase();
        if (sub === 'info') {
          if (!args[1]) { console.log(chalk.yellow('Usage: youtube info <url>')); break; }
          await youtubeInfo(args[1]);
        } else if (sub === 'search') {
          if (!args[1]) { console.log(chalk.yellow('Usage: youtube search <query>')); break; }
          await youtubeSearch(args.slice(1).join(' '));
        } else if (sub === 'download' || sub === 'dl') {
          if (!args[1]) { console.log(chalk.yellow('Usage: youtube download <url> [quality]')); break; }
          const url = args[1];
          const quality = args[2] && !args[2].startsWith('--') ? args[2] : undefined;
          const cbIdx = args.indexOf('--cookies-from-browser');
          const cookies = cbIdx >= 0 ? args[cbIdx + 1] : undefined;
          await youtubeDownload(url, cookies, quality);
        } else {
          console.log(chalk.yellow('Usage: youtube <info|search|download> ...'));
        }
        break;
      }

      case 'torrent': {
        const sub = args[0]?.toLowerCase();
        if (sub === 'add') {
          if (!args[1]) { console.log(chalk.yellow('Usage: torrent add <url> [--direct]')); break; }
          await addTorrent(args[1], args.includes('--direct'));
        } else {
          console.log(chalk.yellow('Usage: torrent add <url> [--direct]'));
        }
        break;
      }

      case 'files':
        await listFiles();
        break;

      case 'file': {
        const sub = args[0]?.toLowerCase();
        if (sub === 'delete' || sub === 'rm') {
          if (!args[1]) { console.log(chalk.yellow('Usage: file delete <name>')); break; }
          await deleteFile(args[1]);
        } else {
          console.log(chalk.yellow('Usage: file delete <name>'));
        }
        break;
      }

      case 'stats':
        await showStats();
        break;

      case 'status':
      case 's':
        await showStatusLive();
        break;

      case 'info':
        if (!args[0]) { console.log(chalk.yellow('Usage: info <id>')); break; }
        await showDownloadInfo(args[0]);
        break;

      case 'config':
        await showConfig();
        break;

      case 'open':
        if (!args[0]) { console.log(chalk.yellow('Usage: open <id>')); break; }
        await openDownload(args[0]);
        break;

      case 'open-dir':
      case 'od':
        await openDownloadDir(args[0]);
        break;

      case 'watch':
        await showStatusLive();
        break;

      case 'logs':
        if (!args[0]) { console.log(chalk.yellow('Usage: logs <id>')); break; }
        await showDownloadLogs(args[0]);
        break;

      case 'tor':
        await showTorStatus();
        break;

      case 'storage':
        await showStorageBreakdown();
        break;

      case 'rss': {
        const sub = args[0]?.toLowerCase();
        if (sub === 'feeds') {
          await listRssFeeds();
        } else if (sub === 'add-feed') {
          if (!args[1] || !args[2]) { console.log(chalk.yellow('Usage: rss add-feed <name> <url> [--interval <mins>] [--disabled]')); break; }
          const intIdx = args.indexOf('--interval');
          await addRssFeed(args[1], args[2], intIdx >= 0 ? Number(args[intIdx + 1]) : undefined, args.includes('--disabled'));
        } else if (sub === 'remove-feed') {
          if (!args[1]) { console.log(chalk.yellow('Usage: rss remove-feed <id>')); break; }
          await removeRssFeed(args[1]);
        } else if (sub === 'check') {
          if (!args[1]) { console.log(chalk.yellow('Usage: rss check <feedId>')); break; }
          await checkRssFeed(args[1]);
        } else if (sub === 'rules') {
          await listRssRules();
        } else if (sub === 'add-rule') {
          if (!args[1]) { console.log(chalk.yellow('Usage: rss add-rule <pattern> [--feed <feedId>] [--disabled]')); break; }
          const feedIdx = args.indexOf('--feed');
          await addRssRule(args[1], feedIdx >= 0 ? args[feedIdx + 1] : undefined, args.includes('--disabled'));
        } else if (sub === 'remove-rule') {
          if (!args[1]) { console.log(chalk.yellow('Usage: rss remove-rule <id>')); break; }
          await removeRssRule(args[1]);
        } else {
          console.log(chalk.yellow('Usage: rss <feeds|add-feed|remove-feed|check|rules|add-rule|remove-rule> ...'));
        }
        break;
      }

      case 'creds': {
        const sub = args[0]?.toLowerCase();
        if (sub === 'list') {
          await listCredentials();
        } else if (sub === 'set') {
          if (!args[1] || !args[2] || !args[3]) { console.log(chalk.yellow('Usage: creds set <domain> <username> <password>')); break; }
          await setCredential(args[1], args[2], args[3], false);
        } else if (sub === 'remove' || sub === 'rm') {
          if (!args[1]) { console.log(chalk.yellow('Usage: creds remove <domain>')); break; }
          await removeCredential(args[1]);
        } else {
          console.log(chalk.yellow('Usage: creds <list|set|remove> ...'));
        }
        break;
      }

      case 'clear':
        if (args[0]) {
          await clearDownloads(args[0], args.includes('--delete-files'));
        } else {
          console.clear();
        }
        break;

      case 'help':
      case '?':
        printHelp();
        break;

      case 'quit':
      case 'exit':
        return false;

      default:
        console.log(chalk.yellow(`Unknown command: ${cmd}. Type "help" for available commands.`));
    }
  } catch (err: any) {
    if (isDebug() && err.stack) {
      console.error(chalk.red(err.stack));
    } else {
      console.error(chalk.red(`Error: ${err.message}`));
    }
  }

  return true;
}

function startFallbackRepl(): void {
  console.log(header('Interactive Mode'));
  console.log(chalk.gray('Type a command and press Enter.'));
  console.log();

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    prompt: chalk.bold.hex('#7AA5FF')('flx ') + chalk.gray('❯ '),
    completer: (line: string) => {
      const hits = COMMANDS.filter(c => c.startsWith(line.toLowerCase()));
      return [hits.length ? hits : COMMANDS, line];
    },
  });

  rl.prompt();

  rl.on('line', async (line) => {
    rl.pause();
    const continueRepl = await executeLine(line);
    if (!continueRepl) {
      rl.close();
      return;
    }
    rl.prompt();
    rl.resume();
  });

  rl.on('close', () => {
    console.log(chalk.gray('\nGoodbye.'));
    process.exit(0);
  });
}

export async function startRepl(): Promise<void> {
  if (!process.stdin.isTTY) {
    startFallbackRepl();
    return;
  }
  // Unified interactive shell: live dashboard + boxed command output + prompt.
  const { startDashboardShell } = await import('./commands/dashboard-shell.js');
  await startDashboardShell();
}
