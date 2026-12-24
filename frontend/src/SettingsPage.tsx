// Settings: the engine, privacy, the browser extension and appearance on one page. Every control
// changes something real. Engine settings are sent the moment they change and show what the
// engine answered; a setting an environment variable fixes is shown with the variable's name.
import { useId, useState, type ReactNode } from 'react';
import { FolderOpen, Info, Puzzle, RefreshCw, PanelsTopLeft } from 'lucide-react';
import { isTauri, request, reveal } from './api';
import type { Config, FixableSetting } from './downloads';
import { DensityPicker, ThemePicker } from './LayoutDialog';
import type { ChangeLayout, Layout } from './layout-model';
import { ConnectedBrowsers } from './Pairing';
import { formatRate, parseRate } from './rate';
import { minutesLabel, networkWaitChoices, settingsSections, type SettingsSection } from './settingsModel';
import { TabList } from './Tabs';
import { tabPanel } from './tabModel';
import type { Theme } from './theme';
import './Settings.css';

interface Props {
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

/** One setting: its name and explanation on the left, its control on the right. */
function Setting({
  label,
  note,
  fixedBy,
  children,
}: {
  label: string;
  note?: ReactNode;
  fixedBy?: string;
  children: (ids: { 'aria-labelledby': string; 'aria-describedby'?: string }) => ReactNode;
}) {
  const id = useId();
  const described = note || fixedBy ? id + '-note' : undefined;
  return (
    <div className="setting">
      <div className="setting-text">
        <span className="setting-label" id={id + '-label'}>
          {label}
        </span>
        {(note || fixedBy) && (
          <p id={described}>
            {fixedBy ? 'Set by ' + fixedBy + '. Remove that variable to change it here. ' : ''}
            {note}
          </p>
        )}
      </div>
      <div className="setting-control">{children({ 'aria-labelledby': id + '-label', 'aria-describedby': described })}</div>
    </div>
  );
}

/** A limit typed as 500K, 1.5M or off; sent when the field loses focus or Enter is pressed. */
function RateField({
  value,
  save,
  ids,
}: {
  value: string;
  save(text: string): Promise<boolean>;
  ids: { 'aria-labelledby': string; 'aria-describedby'?: string };
}) {
  const [text, setText] = useState(value);
  const [shown, setShown] = useState(value);
  // The engine's answer replaces what was typed.
  if (value !== shown) {
    setShown(value);
    setText(value);
  }
  const commit = () => {
    if (text.trim() !== value) void save(text);
  };
  return (
    <input
      {...ids}
      className="setting-input"
      value={text}
      placeholder="off"
      spellCheck={false}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit();
        if (e.key === 'Escape' && text !== value) {
          e.stopPropagation();
          setText(value);
        }
      }}
    />
  );
}

function Range({
  value,
  range,
  disabled,
  save,
  ids,
}: {
  value: number;
  range: [number, number];
  disabled: boolean;
  save(value: number): void;
  ids: { 'aria-labelledby': string; 'aria-describedby'?: string };
}) {
  const options = Array.from({ length: range[1] - range[0] + 1 }, (_, i) => range[0] + i);
  // A variable may set a value outside the range the app offers.
  if (!options.includes(value)) options.push(value);
  return (
    <select {...ids} className="setting-select" value={value} disabled={disabled} onChange={(e) => save(Number(e.target.value))}>
      {options.map((n) => (
        <option key={n} value={n}>
          {n}
        </option>
      ))}
    </select>
  );
}

export function SettingsPage({
  section,
  setSection,
  config,
  setConfig,
  tor,
  theme,
  setTheme,
  layout,
  change,
  open,
}: Props) {
  const tabs = useId();
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [updating, setUpdating] = useState(false);
  // Engines from before /system/settings report no concurrency; they take limits on the old route.
  const current = config?.maxConcurrent !== undefined;
  const fixed = (name: FixableSetting) => config?.fixed?.[name];

  async function save(patch: Record<string, unknown>, what: string) {
    if (!config) return false;
    setStatus('');
    setError('');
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

  const engine = config ? null : (
    <p className="settings-empty">Engine settings appear when FLUX is connected to its engine.</p>
  );

  return (
    <main className="settings-page" aria-labelledby={tabs + '-title'}>
      <div className="content settings-content">
        <div className="heading">
          <h1 id={tabs + '-title'}>Settings</h1>
          <button className="btn small" onClick={() => open('about')}>
            <Info size={14} /> About FLUX
          </button>
        </div>
        <TabList
          id={tabs}
          className="settings-tabs"
          label="Settings sections"
          tabs={settingsSections}
          selected={section}
          select={(next) => {
            setSection(next);
            setStatus('');
            setError('');
          }}
        />
        <section {...tabPanel(tabs, section)} className="settings-section">
          {section === 'Transfers' &&
            (engine ?? (
              <>
                <Setting
                  label="Download folder"
                  note="Chosen when the engine starts. To use another folder, start FLUX with FLUX_DOWNLOAD_DIR set to it."
                >
                  {(ids) => (
                    <div className="setting-folder">
                      <span {...ids} className="setting-path" title={config!.downloadDir}>
                        {config!.downloadDir}
                      </span>
                      {isTauri && (
                        <button className="btn small" onClick={() => void reveal().catch((e) => setError(String(e)))}>
                          <FolderOpen size={14} /> Show in Finder
                        </button>
                      )}
                    </div>
                  )}
                </Setting>
                {config!.maxConcurrent !== undefined && (
                  <Setting
                    label="Transfers at once"
                    note="Downloads beyond this number wait in the queue. Lowering it lets running transfers finish first."
                    fixedBy={fixed('maxConcurrent')}
                  >
                    {(ids) => (
                      <Range
                        ids={ids}
                        value={config!.maxConcurrent!}
                        range={config!.ranges?.maxConcurrent ?? [1, 20]}
                        disabled={!!fixed('maxConcurrent')}
                        save={(maxConcurrent) => void save({ maxConcurrent }, 'Transfers at once')}
                      />
                    )}
                  </Setting>
                )}
                {config!.maxRetries !== undefined && (
                  <Setting
                    label="Automatic retries"
                    note="A failed transfer tries again after 2 seconds, then waits twice as long each time, up to 30 seconds. Errors that cannot recover, such as a missing file, are not retried."
                    fixedBy={fixed('maxRetries')}
                  >
                    {(ids) => (
                      <Range
                        ids={ids}
                        value={config!.maxRetries!}
                        range={config!.ranges?.maxRetries ?? [0, 10]}
                        disabled={!!fixed('maxRetries')}
                        save={(maxRetries) => void save({ maxRetries }, 'Automatic retries')}
                      />
                    )}
                  </Setting>
                )}
                {config!.networkWait !== undefined && (
                  <Setting
                    label="Wait for the network"
                    note="When the network or a proxy goes away, a transfer waits for it after its retries instead of failing, and frees its place among transfers at once. It tries again after 5, 10, 20 and 40 seconds, then every minute, through its own proxy or Tor, and carries on from where it stopped. It fails if the network is still down after this long."
                    fixedBy={fixed('networkWait')}
                  >
                    {(ids) => (
                      <select
                        {...ids}
                        className="setting-select"
                        value={config!.networkWait}
                        disabled={!!fixed('networkWait')}
                        onChange={(e) => void save({ networkWait: Number(e.target.value) }, 'Network wait')}
                      >
                        {networkWaitChoices(config!.networkWait!, config!.ranges?.networkWait).map((minutes) => (
                          <option key={minutes} value={minutes}>
                            {minutesLabel(minutes)}
                          </option>
                        ))}
                      </select>
                    )}
                  </Setting>
                )}
                {config!.resumeOnLaunch !== undefined && (
                  <Setting
                    label="Resume transfers at launch"
                    note="Transfers that were running, or waiting for the network, when FLUX quit start again in the order they started, within transfers at once. Off, they come back paused until you resume them."
                    fixedBy={fixed('resumeOnLaunch')}
                  >
                    {(ids) => (
                      <input
                        {...ids}
                        type="checkbox"
                        className="setting-check"
                        checked={config!.resumeOnLaunch}
                        disabled={!!fixed('resumeOnLaunch')}
                        onChange={(e) => void save({ resumeOnLaunch: e.target.checked }, 'Resume at launch')}
                      />
                    )}
                  </Setting>
                )}
                <Setting label="Video extractor" note="yt-dlp reads video pages. Sites change often, so keep it current.">
                  {(ids) => (
                    <button
                      {...ids}
                      className="btn small"
                      disabled={updating}
                      onClick={async () => {
                        setUpdating(true);
                        setStatus('');
                        setError('');
                        try {
                          const result = await request<{ version: string }>('/system/extractor/update', 'POST');
                          setStatus('Video extractor is up to date (' + result.version + ').');
                        } catch (err) {
                          setError((err as Error).message);
                        } finally {
                          setUpdating(false);
                        }
                      }}
                    >
                      <RefreshCw size={14} /> {updating ? 'Checking…' : 'Check for updates'}
                    </button>
                  )}
                </Setting>
              </>
            ))}
          {section === 'Speed' &&
            (engine ?? (
              <>
                {config!.totalLimit !== undefined && (
                  <Setting
                    label="Download limit applies to"
                    note="Together: file and video downloads share one limit and follow a change at once. Torrents count toward it but are each limited on their own. The choice applies when a transfer starts or resumes."
                    fixedBy={fixed('totalLimit')}
                  >
                    {(ids) => (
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
                            aria-checked={config!.totalLimit === total}
                            disabled={!!fixed('totalLimit')}
                            onClick={() => config!.totalLimit !== total && void save({ totalLimit: total }, 'Limit choice')}
                          >
                            {name}
                          </button>
                        ))}
                      </div>
                    )}
                  </Setting>
                )}
                <Setting
                  label={config!.totalLimit ? 'Total download limit' : 'Download limit per transfer'}
                  note={
                    config!.totalLimit
                      ? 'For example 500K, 1.5M or off; a number alone means MB/s. Web downloads share it and follow a change at once; torrents count toward it, and each is limited to it on its own.'
                      : 'For example 500K, 1.5M or off; a number alone means MB/s. Applies when a transfer starts or resumes.'
                  }
                >
                  {(ids) => (
                    <RateField
                      ids={ids}
                      value={formatRate(config!.limitBps ?? 0)}
                      save={(text) => {
                        const bps = parseRate(text || 'off', 'M');
                        if (bps === null) {
                          setError('Use a limit such as 500K, 1.5M or off.');
                          return Promise.resolve(false);
                        }
                        return save({ limit: formatRate(bps) }, 'Download limit');
                      }}
                    />
                  )}
                </Setting>
                {config!.uploadLimit !== undefined && (
                  <Setting
                    label="Torrent upload limit per transfer"
                    note="How fast each torrent shares with other peers. Same units; applies when a torrent starts or resumes."
                  >
                    {(ids) => {
                      const stored = parseRate(config!.uploadLimit!, '');
                      return (
                        <RateField
                          ids={ids}
                          value={stored === null ? config!.uploadLimit! : formatRate(stored)}
                              save={(text) => {
                            const bps = parseRate(text || 'off', 'M');
                            if (bps === null) {
                              setError('Use a limit such as 500K, 1.5M or off.');
                              return Promise.resolve(false);
                            }
                            return save({ uploadLimit: formatRate(bps) }, 'Upload limit');
                          }}
                        />
                      );
                    }}
                  </Setting>
                )}
                {config!.highThroughput !== undefined && (
                  <Setting
                    label="Bandwidth mode"
                    note="Maximize throughput uses up to 16 connections per file or 8 stream fragments at once. Applies when a transfer starts or resumes."
                  >
                    {(ids) => (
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
                            aria-checked={config!.highThroughput === fast}
                            onClick={() => config!.highThroughput !== fast && void save({ highThroughput: fast }, 'Bandwidth mode')}
                          >
                            {name}
                          </button>
                        ))}
                      </div>
                    )}
                  </Setting>
                )}
              </>
            ))}
          {section === 'Privacy' &&
            (engine ?? (
              <>
                <Setting
                  label="Tor proxy"
                  note={
                    (config!.torProxy ? config!.torProxy + '. ' : '') +
                    'Start Tor yourself; FLUX uses it but does not run it. Set FLUX_TOR_PROXY for another address.'
                  }
                >
                  {(ids) => (
                    <span {...ids} className={'setting-state' + (tor ? ' on' : '')}>
                      <i aria-hidden="true" />
                      {tor === null ? 'Unknown' : tor ? 'Available' : 'Offline'}
                    </span>
                  )}
                </Setting>
                {config!.torDefault !== undefined && (
                  <Setting
                    label="Use Tor for new downloads"
                    note="The starting choice in New download, and what links from the browser extension and the CLI use unless they say otherwise. Torrents never use Tor: their peer traffic would leave it."
                    fixedBy={fixed('torDefault')}
                  >
                    {(ids) => (
                      <input
                        {...ids}
                        type="checkbox"
                        className="setting-check"
                        checked={config!.torDefault}
                        disabled={!!fixed('torDefault')}
                        onChange={(e) => void save({ torDefault: e.target.checked }, 'Tor choice')}
                      />
                    )}
                  </Setting>
                )}
              </>
            ))}
          {section === 'Browser' && (
            <>
              <Setting
                label="FLUX Capture"
                note="The browser extension sends links and videos from Brave, Chrome or Edge to this queue. It can add and control transfers, but not change settings or read files."
              >
                {(ids) => (
                  <button {...ids} className="btn small" onClick={() => open('extension')}>
                    <Puzzle size={14} /> Set up
                  </button>
                )}
              </Setting>
              {config ? <ConnectedBrowsers /> : engine}
            </>
          )}
          {section === 'Appearance' && (
            <>
              <div className="setting setting-wide">
                <div className="setting-text">
                  <span className="setting-label">Theme</span>
                </div>
                <ThemePicker theme={theme} setTheme={setTheme} />
              </div>
              <Setting label="Density" note="Row height and list text size. Fine-tune both in Layout.">
                {() => (
                  <div className="setting-density">
                    <DensityPicker layout={layout} change={change} />
                  </div>
                )}
              </Setting>
              <Setting label="Layout" note="Columns, charts, the inspector and the status bar. Saved on this device.">
                {(ids) => (
                  <button {...ids} className="btn small" onClick={() => open('layout')}>
                    <PanelsTopLeft size={14} /> Customize
                  </button>
                )}
              </Setting>
            </>
          )}
          <p className="settings-status" role="status">
            {status}
          </p>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
        </section>
      </div>
    </main>
  );
}
