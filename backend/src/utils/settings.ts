// Engine settings the person can change in the app: how many transfers run at once, how many
// times a failed transfer is retried, whether new downloads go through Tor, whether the
// download limit is shared by all web downloads (services/bandwidth.ts), how long a transfer
// waits for a lost network, and whether transfers that were running resume at launch. They are
// saved with the queue. An environment variable still sets each one, as it did before these were
// settings; it then wins, and the app shows the setting as fixed by that variable.

export interface EngineSettings {
  maxConcurrent: number;
  maxRetries: number;
  torDefault: boolean;
  /** The download limit is one total for all web downloads instead of a limit for each transfer. */
  totalLimit: boolean;
  /**
   * Minutes a transfer whose network is down keeps checking for it, after its automatic retries,
   * before it fails. 0 fails it after the retries, as before this setting.
   */
  networkWait: number;
  /** Transfers that were running, or waiting for the network, when FLUX quit start again at launch. */
  resumeOnLaunch: boolean;
}
export type SettingName = keyof EngineSettings;

export const settingDefaults: EngineSettings = {
  maxConcurrent: 5,
  maxRetries: 3,
  torDefault: false,
  totalLimit: false,
  networkWait: 30,
  // Off keeps how FLUX has always started: nothing reaches the network until the person resumes.
  resumeOnLaunch: false,
};
const switches = new Set<SettingName>(['torDefault', 'totalLimit', 'resumeOnLaunch']);
type NumericSetting = 'maxConcurrent' | 'maxRetries' | 'networkWait';

/** The values the app may choose. Variables may go beyond them, as they always could. */
export const settingRanges = { maxConcurrent: [1, 20], maxRetries: [0, 10], networkWait: [0, 1440] } as const;

/** The variables that fix each setting, strongest first (mirrors env(): FLUX_, then KELEX_). */
export const settingVariables: Record<SettingName, string[]> = {
  maxConcurrent: ['FLUX_MAX_CONCURRENT', 'KELEX_MAX_CONCURRENT', 'MAX_CONCURRENT'],
  maxRetries: ['FLUX_MAX_RETRIES', 'KELEX_MAX_RETRIES'],
  torDefault: ['FLUX_TOR_DEFAULT', 'KELEX_TOR_DEFAULT'],
  totalLimit: ['FLUX_TOTAL_LIMIT', 'KELEX_TOTAL_LIMIT'],
  networkWait: ['FLUX_NETWORK_WAIT', 'KELEX_NETWORK_WAIT'],
  resumeOnLaunch: ['FLUX_RESUME_ON_LAUNCH', 'KELEX_RESUME_ON_LAUNCH'],
};

/** A value the app may store for `name`, or undefined if `raw` is not one. */
export function settingValue<K extends SettingName>(name: K, raw: unknown): EngineSettings[K] | undefined {
  if (switches.has(name)) return (typeof raw === 'boolean' ? raw : undefined) as EngineSettings[K] | undefined;
  const [min, max] = settingRanges[name as NumericSetting];
  return (Number.isInteger(raw) && (raw as number) >= min && (raw as number) <= max ? raw : undefined) as
    | EngineSettings[K]
    | undefined;
}

function fromVariable(name: SettingName, raw: string): number | boolean | undefined {
  if (switches.has(name)) return /^(1|true|yes)$/i.test(raw.trim());
  const value = Number(raw);
  // Minutes may be a fraction here (FLUX_NETWORK_WAIT=0.5 is 30 seconds), like FLUX_TORRENT_TIMEOUT.
  if (name === 'networkWait') return Number.isFinite(value) && value >= 0 ? value : undefined;
  return Number.isInteger(value) && value >= settingRanges[name as NumericSetting][0] ? value : undefined;
}

export type FixedSettings = Partial<Record<SettingName, { value: number | boolean; variable: string }>>;

/** Settings an environment variable sets, with the variable that set each. Empty ones are unset. */
export function fixedSettings(source: Record<string, string | undefined> = process.env): FixedSettings {
  const fixed: FixedSettings = {};
  for (const name of Object.keys(settingVariables) as SettingName[]) {
    const variable = settingVariables[name].find((v) => source[v]?.trim());
    if (!variable) continue;
    const value = fromVariable(name, source[variable]!);
    if (value !== undefined) fixed[name] = { value, variable };
  }
  return fixed;
}

/** What applies: a variable's value where one is set, else the stored one. */
export function effectiveSettings(stored: EngineSettings, fixed: FixedSettings): EngineSettings {
  const result = { ...settingDefaults };
  for (const name of Object.keys(settingDefaults) as SettingName[])
    (result as Record<SettingName, unknown>)[name] = fixed[name]?.value ?? stored[name] ?? settingDefaults[name];
  return result;
}

/** Stored settings from a saved state file; anything missing or invalid keeps its default. */
export function storedSettings(saved: unknown): EngineSettings {
  const source = saved && typeof saved === 'object' ? (saved as Record<string, unknown>) : {};
  const result = { ...settingDefaults };
  for (const name of Object.keys(settingDefaults) as SettingName[]) {
    const value = settingValue(name, source[name]);
    if (value !== undefined) (result as Record<SettingName, unknown>)[name] = value;
  }
  return result;
}
