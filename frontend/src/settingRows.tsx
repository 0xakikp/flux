// Settings rows and their saving, for the Settings page (SettingsPage.tsx) and its search: every
// row is defined once here, with its explanation and its control, and saved through one hook. Engine rows appear only once the engine reports them, so an older
// engine still works.
import { useState, type ReactNode } from 'react';
import { FolderOpen, Puzzle, RefreshCw, PanelsTopLeft } from 'lucide-react';
import { isTauri, request, reveal } from './api';
import type { Config, FixableSetting } from './downloads';
import { DensityPicker, ThemePicker } from './LayoutDialog';
import type { ChangeLayout, Layout } from './layout-model';
import { formatRate, parseRate } from './rate';
import { RateField, Range } from './SettingControls';
import { minutesLabel, networkWaitChoices, type SettingText, type SettingsSection } from './settingsModel';
import type { Theme } from './theme';

export interface SettingsProps {
  section: SettingsSection;
  setSection(section: SettingsSection): void;
  config: Config | null;
  setConfig(config: Config): void;
  tor: boolean | null;
  theme: Theme;
  setTheme(theme: Theme): void;
  layout: Layout;
  change: ChangeLayout;
  open(dialog: 'layout' | 'extension' | 'about'): void;
}

export type ControlIds = { 'aria-labelledby': string; 'aria-describedby'?: string };

/** One row of Settings, as both layouts show it. */
export interface SettingRow extends SettingText {
  fixedBy?: string;
  /** As wide as the page, with its control under the name (the theme picker). */
  wide?: boolean;
  control(ids: ControlIds): ReactNode;
}

/** Saving to the engine, and the last thing it answered (with the row it was about). */
export function useEngineSettings(config: Config | null, setConfig: (config: Config) => void) {
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  // The row the message is about; the page shows the message there.
  const [about, setAbout] = useState('');
  const [updating, setUpdating] = useState(false);
  // Engines from before /system/settings report no concurrency; they take limits on the old route.
  const current = config?.maxConcurrent !== undefined;
  const fixed = (name: FixableSetting) => config?.fixed?.[name];

  async function save(patch: Record<string, unknown>, what: string, row = '') {
    if (!config) return false;
    setStatus('');
    setError('');
    setAbout(row);
    try {
      const result = current
        ? await request<Config>('/system/settings', 'POST', patch)
        : await request<Partial<Config>>('/system/speed-limit', 'POST', {
            limit: formatRate(config.limitBps ?? 0),
            uploadLimit: config.uploadLimit,
            highThroughput: config.highThroughput,
            ...patch,
          });
      setConfig({ ...config, ...result });
      setStatus(what + ' saved.');
      return true;
    } catch (err) {
      setError((err as Error).message);
      return false;
    }
  }
  async function updateExtractor() {
    setUpdating(true);
    setStatus('');
    setError('');
    setAbout('extractor');
    try {
      const result = await request<{ version: string }>('/system/extractor/update', 'POST');
      setStatus('Video extractor is up to date (' + result.version + ').');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setUpdating(false);
    }
  }
  return {
    status,
    error,
    about,
    updating,
    fixed,
    save,
    updateExtractor,
    /** An error found here rather than by the engine. */
    fail(message: string, row = '') {
      setAbout(row);
      setError(message);
    },
    clear() {
      setStatus('');
      setError('');
    },
  };
}
export type EngineSettings = ReturnType<typeof useEngineSettings>;

/** Every row Settings shows, in page order. Engine rows appear only once the engine reports them. */
export function settingRows(
  { config, tor, theme, setTheme, layout, change, open }: SettingsProps,
  engine: EngineSettings,
): SettingRow[] {
  const { fixed, save } = engine;
  const rows: SettingRow[] = [];
  const limitText = (text: string) => {
    const bps = parseRate(text || 'off', 'M');
    return bps === null ? null : formatRate(bps);
  };
  if (config) {
    rows.push({
      id: 'folder',
      section: 'Transfers',
      group: 'Storage',
      label: 'Download folder',
      note: 'Chosen when the engine starts. To use another folder, start FLUX with FLUX_DOWNLOAD_DIR set to it.',
      keywords: 'location path directory save finder',
      control: (ids) => (
        <div className="setting-folder">
          <span {...ids} className="setting-path" title={config.downloadDir}>
            {config.downloadDir}
          </span>
          {isTauri && (
            <button className="btn small" onClick={() => void reveal().catch((e) => engine.fail(String(e), 'folder'))}>
              <FolderOpen size={14} /> Show in Finder
            </button>
          )}
        </div>
      ),
    });
    if (config.maxConcurrent !== undefined)
      rows.push({
        id: 'maxConcurrent',
        section: 'Transfers',
        group: 'Queue',
        label: 'Transfers at once',
        note: 'Downloads beyond this number wait in the queue. Lowering it lets running transfers finish first.',
        keywords: 'simultaneous concurrent parallel slots',
        fixedBy: fixed('maxConcurrent'),
        control: (ids) => (
          <Range
            ids={ids}
            value={config.maxConcurrent!}
            range={config.ranges?.maxConcurrent ?? [1, 20]}
            disabled={!!fixed('maxConcurrent')}
            save={(maxConcurrent) => void save({ maxConcurrent }, 'Transfers at once', 'maxConcurrent')}
          />
        ),
      });
    if (config.maxRetries !== undefined)
      rows.push({
        id: 'maxRetries',
        section: 'Transfers',
        group: 'Queue',
        label: 'Automatic retries',
        note: 'A failed transfer tries again after 2 seconds, then waits twice as long each time, up to 30 seconds. Errors that cannot recover, such as a missing file, are not retried.',
        keywords: 'retry again failed errors',
        fixedBy: fixed('maxRetries'),
        control: (ids) => (
          <Range
            ids={ids}
            value={config.maxRetries!}
            range={config.ranges?.maxRetries ?? [0, 10]}
            disabled={!!fixed('maxRetries')}
            save={(maxRetries) => void save({ maxRetries }, 'Automatic retries', 'maxRetries')}
          />
        ),
      });
    if (config.networkWait !== undefined)
      rows.push({
        id: 'networkWait',
        section: 'Transfers',
        group: 'Recovery',
        label: 'Wait for the network',
        note: 'When the network or a proxy goes away, a transfer waits for it after its retries instead of failing, and frees its place among transfers at once. It tries again after 5, 10, 20 and 40 seconds, then every minute, through its own proxy or Tor, and carries on from where it stopped. It fails if the network is still down after this long.',
        keywords: 'offline outage connection lost wifi',
        fixedBy: fixed('networkWait'),
        control: (ids) => (
          <select
            {...ids}
            className="setting-select"
            value={config.networkWait}
            disabled={!!fixed('networkWait')}
            onChange={(e) => void save({ networkWait: Number(e.target.value) }, 'Network wait', 'networkWait')}
          >
            {networkWaitChoices(config.networkWait!, config.ranges?.networkWait).map((minutes) => (
              <option key={minutes} value={minutes}>
                {minutesLabel(minutes)}
              </option>
            ))}
          </select>
        ),
      });
    if (config.resumeOnLaunch !== undefined)
      rows.push({
        id: 'resumeOnLaunch',
        section: 'Transfers',
        group: 'Recovery',
        label: 'Resume transfers at launch',
        note: 'Transfers that were running, or waiting for the network, when FLUX quit start again in the order they started, within transfers at once. Off, they come back paused until you resume them.',
        keywords: 'startup restart quit open',
        fixedBy: fixed('resumeOnLaunch'),
        control: (ids) => (
          <input
            {...ids}
            type="checkbox"
            className="setting-check"
            checked={config.resumeOnLaunch}
            disabled={!!fixed('resumeOnLaunch')}
            onChange={(e) => void save({ resumeOnLaunch: e.target.checked }, 'Resume at launch', 'resumeOnLaunch')}
          />
        ),
      });
    rows.push({
      id: 'extractor',
      section: 'Transfers',
      group: 'Tools',
      label: 'Video extractor',
      note: 'yt-dlp reads video pages. Sites change often, so keep it current.',
      keywords: 'yt-dlp update version',
      control: (ids) => (
        <button {...ids} className="btn small" disabled={engine.updating} onClick={() => void engine.updateExtractor()}>
          <RefreshCw size={14} /> {engine.updating ? 'Checking…' : 'Check for updates'}
        </button>
      ),
    });

    if (config.totalLimit !== undefined)
      rows.push({
        id: 'totalLimit',
        section: 'Speed',
        group: 'Download limit',
        label: 'Download limit applies to',
        note: 'Together: file and video downloads share one limit and follow a change at once. Torrents count toward it but are each limited on their own. The choice applies when a transfer starts or resumes.',
        keywords: 'total global shared each',
        fixedBy: fixed('totalLimit'),
        control: (ids) => (
          <div className="segmented" role="radiogroup" {...ids}>
            {(
              [
                [false, 'Each transfer'],
                [true, 'All web downloads together'],
              ] as const
            ).map(([total, name]) => (
              <button
                key={name}
                role="radio"
                aria-checked={config.totalLimit === total}
                disabled={!!fixed('totalLimit')}
                onClick={() => config.totalLimit !== total && void save({ totalLimit: total }, 'Limit choice', 'totalLimit')}
              >
                {name}
              </button>
            ))}
          </div>
        ),
      });
    rows.push({
      id: 'limit',
      section: 'Speed',
      group: 'Download limit',
      label: config.totalLimit ? 'Total download limit' : 'Download limit per transfer',
      note: config.totalLimit
        ? 'For example 500K, 1.5M or off; a number alone means MB/s. Web downloads share it and follow a change at once; torrents count toward it, and each is limited to it on its own.'
        : 'For example 500K, 1.5M or off; a number alone means MB/s. Applies when a transfer starts or resumes.',
      keywords: 'throttle cap rate',
      control: (ids) => (
        <RateField
          ids={ids}
          value={formatRate(config.limitBps ?? 0)}
          save={(text) => {
            const limit = limitText(text);
            if (limit === null) {
              engine.fail('Use a limit such as 500K, 1.5M or off.', 'limit');
              return Promise.resolve(false);
            }
            return save({ limit }, 'Download limit', 'limit');
          }}
        />
      ),
    });
    if (config.uploadLimit !== undefined)
      rows.push({
        id: 'uploadLimit',
        section: 'Speed',
        group: 'Torrents',
        label: 'Torrent upload limit per transfer',
        note: 'How fast each torrent shares with other peers. Same units; applies when a torrent starts or resumes.',
        keywords: 'seed share peers',
        control: (ids) => {
          const stored = parseRate(config.uploadLimit!, '');
          return (
            <RateField
              ids={ids}
              value={stored === null ? config.uploadLimit! : formatRate(stored)}
              save={(text) => {
                const uploadLimit = limitText(text);
                if (uploadLimit === null) {
                  engine.fail('Use a limit such as 500K, 1.5M or off.', 'uploadLimit');
                  return Promise.resolve(false);
                }
                return save({ uploadLimit }, 'Upload limit', 'uploadLimit');
              }}
            />
          );
        },
      });
    if (config.highThroughput !== undefined)
      rows.push({
        id: 'highThroughput',
        section: 'Speed',
        group: 'Connections',
        label: 'Bandwidth mode',
        note: 'Maximize throughput uses up to 16 connections per file or 8 stream fragments at once. Applies when a transfer starts or resumes.',
        keywords: 'fragments parallel fast balanced',
        control: (ids) => (
          <div className="segmented" role="radiogroup" {...ids}>
            {(
              [
                [true, 'Maximize throughput'],
                [false, 'Balanced'],
              ] as const
            ).map(([fast, name]) => (
              <button
                key={name}
                role="radio"
                aria-checked={config.highThroughput === fast}
                onClick={() => config.highThroughput !== fast && void save({ highThroughput: fast }, 'Bandwidth mode', 'highThroughput')}
              >
                {name}
              </button>
            ))}
          </div>
        ),
      });

    rows.push({
      id: 'torProxy',
      section: 'Privacy',
      group: 'Tor',
      label: 'Tor proxy',
      note:
        (config.torProxy ? config.torProxy + '. ' : '') +
        'Start Tor yourself; FLUX uses it but does not run it. Set FLUX_TOR_PROXY for another address.',
      keywords: 'socks onion anonymous',
      control: (ids) => (
        <span {...ids} className={'setting-state' + (tor ? ' on' : '')}>
          <i aria-hidden="true" />
          {tor === null ? 'Unknown' : tor ? 'Available' : 'Offline'}
        </span>
      ),
    });
    if (config.torDefault !== undefined)
      rows.push({
        id: 'torDefault',
        section: 'Privacy',
        group: 'Tor',
        label: 'Use Tor for new downloads',
        note: 'The starting choice in New download, and what links from the browser extension and the CLI use unless they say otherwise. Feed checks, the torrent search, source lookups and extractor updates go through Tor too, and are refused with the reason when it is not running. Tor cannot carry torrents: while this is on, a torrent starts only after you choose and confirm a direct connection for it in New download.',
        keywords: 'default route anonymous torrent direct feeds rss',
        fixedBy: fixed('torDefault'),
        control: (ids) => (
          <input
            {...ids}
            type="checkbox"
            className="setting-check"
            checked={config.torDefault}
            disabled={!!fixed('torDefault')}
            onChange={(e) => void save({ torDefault: e.target.checked }, 'Tor choice', 'torDefault')}
          />
        ),
      });
  }
  rows.push(
    {
      id: 'capture',
      section: 'Browser',
      group: 'Extension',
      label: 'FLUX Capture',
      note: 'The browser extension sends links and videos from Brave, Chrome or Edge to this queue. It can add and control transfers, but not change settings or read files.',
      keywords: 'install pair developer mode',
      control: (ids) => (
        <button {...ids} className="btn small" onClick={() => open('extension')}>
          <Puzzle size={14} /> Set up
        </button>
      ),
    },
    {
      id: 'theme',
      section: 'Appearance',
      group: 'Theme',
      label: 'Theme',
      note: 'System follows macOS between Obsidian and Light.',
      keywords: 'dark light obsidian graphite color colour',
      wide: true,
      control: () => <ThemePicker theme={theme} setTheme={setTheme} />,
    },
    {
      id: 'density',
      section: 'Appearance',
      group: 'Workspace',
      label: 'Density',
      note: 'Row height and list text size. Fine-tune both in Layout.',
      keywords: 'compact balanced relaxed rows font',
      control: () => (
        <div className="setting-density">
          <DensityPicker layout={layout} change={change} />
        </div>
      ),
    },
    {
      id: 'layout',
      section: 'Appearance',
      group: 'Workspace',
      label: 'Layout',
      note: 'Columns, charts, the inspector and the status bar. Saved on this device.',
      keywords: 'columns charts inspector status bar customize',
      control: (ids) => (
        <button {...ids} className="btn small" onClick={() => open('layout')}>
          <PanelsTopLeft size={14} /> Customize
        </button>
      ),
    },
  );
  return rows;
}
