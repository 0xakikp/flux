// The Settings page's sections, shared with FLUX Command so it can open each one.
export const settingsSections = ['Transfers', 'Speed', 'Privacy', 'Browser', 'Appearance'] as const;
export type SettingsSection = (typeof settingsSections)[number];

/** Search words for each section in FLUX Command. */
export const sectionKeywords: Record<SettingsSection, string> = {
  Transfers:
    'download folder simultaneous concurrent parallel queue retries retry extractor yt-dlp update network offline outage connection wait resume launch startup restart',
  Speed: 'speed limit bandwidth upload throttle throughput connections',
  Privacy: 'tor proxy socks anonymous route',
  Browser: 'extension capture chrome brave edge pair connected',
  Appearance: 'theme dark light density rows layout',
};

/**
 * How long a transfer may wait for a lost network, as the Transfers section offers it (minutes;
 * 0 is off). Only the values within the engine's range, plus the current one if a variable set
 * something else, so the list always shows what applies.
 */
export function networkWaitChoices(current: number, range: readonly [number, number] = [0, 1440]) {
  const choices = [0, 5, 10, 15, 30, 60, 120, 240, 480, 1440].filter((n) => n >= range[0] && n <= range[1]);
  if (!choices.includes(current)) choices.push(current);
  return choices.sort((a, b) => a - b);
}

/** "Off", "45 seconds", "30 minutes", "1 hour", "2 hours" (from minutes). */
export function minutesLabel(minutes: number) {
  if (!(minutes > 0)) return 'Off';
  if (minutes < 1) {
    const seconds = Math.round(minutes * 60);
    return seconds + (seconds === 1 ? ' second' : ' seconds');
  }
  if (minutes < 60 || minutes % 60) return minutes + (minutes === 1 ? ' minute' : ' minutes');
  const hours = minutes / 60;
  return hours + (hours === 1 ? ' hour' : ' hours');
}
