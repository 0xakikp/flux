// Engine settings the person can change in the app: how many transfers run at once, how many
// times a failed transfer is retried, whether new downloads go through Tor, and whether the
// download limit is shared by all web downloads (services/bandwidth.ts). They are saved
// with the queue. An environment variable still sets each one, as it did before these were
// settings; it then wins, and the app shows the setting as fixed by that variable.

export interface EngineSettings {
  maxConcurrent: number;
  maxRetries: number;
  torDefault: boolean;
  /** The download limit is one total for all web downloads instead of a limit for each transfer. */
  totalLimit: boolean;
}
export type SettingName = keyof EngineSettings;

export const settingDefaults: EngineSettings = { maxConcurrent: 5, maxRetries: 3, torDefault: false, totalLimit: false };
const switches = new Set<SettingName>(['torDefault', 'totalLimit']);

/** The values the app may choose. Variables may go beyond them, as they always could. */
export const settingRanges = { maxConcurrent: [1, 20], maxRetries: [0, 10] } as const;

/** The variables that fix each setting, strongest first (mirrors env(): FLUX_, then KELEX_). */
export const settingVariables: Record<SettingName, string[]> = {
  maxConcurrent: ['FLUX_MAX_CONCURRENT', 'KELEX_MAX_CONCURRENT', 'MAX_CONCURRENT'],
  maxRetries: ['FLUX_MAX_RETRIES', 'KELEX_MAX_RETRIES'],
  torDefault: ['FLUX_TOR_DEFAULT', 'KELEX_TOR_DEFAULT'],
  totalLimit: ['FLUX_TOTAL_LIMIT', 'KELEX_TOTAL_LIMIT'],
};

/** A value the app may store for `name`, or undefined if `raw` is not one. */
export function settingValue<K extends SettingName>(name: K, raw: unknown): EngineSettings[K] | undefined {
  if (switches.has(name)) return (typeof raw === 'boolean' ? raw : undefined) as EngineSettings[K] | undefined;
  const [min, max] = settingRanges[name as 'maxConcurrent' | 'maxRetries'];
  return (Number.isInteger(raw) && (raw as number) >= min && (raw as number) <= max ? raw : undefined) as
    | EngineSettings[K]
    | undefined;
}

function fromVariable(name: SettingName, raw: string): number | boolean | undefined {
  if (switches.has(name)) return /^(1|true|yes)$/i.test(raw.trim());
  const value = Number(raw);
  return Number.isInteger(value) && value >= settingRanges[name as 'maxConcurrent' | 'maxRetries'][0] ? value : undefined;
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
  return {
    maxConcurrent: (fixed.maxConcurrent?.value as number | undefined) ?? stored.maxConcurrent,
    maxRetries: (fixed.maxRetries?.value as number | undefined) ?? stored.maxRetries,
    torDefault: (fixed.torDefault?.value as boolean | undefined) ?? stored.torDefault,
    totalLimit: (fixed.totalLimit?.value as boolean | undefined) ?? stored.totalLimit,
  };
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
