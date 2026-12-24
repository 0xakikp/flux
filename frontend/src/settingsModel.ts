// The Settings page's sections, shared with FLUX Command so it can open each one.
export const settingsSections = ['Transfers', 'Speed', 'Privacy', 'Browser', 'Appearance'] as const;
export type SettingsSection = (typeof settingsSections)[number];

/** Search words for each section in FLUX Command. */
export const sectionKeywords: Record<SettingsSection, string> = {
  Transfers: 'download folder simultaneous concurrent parallel queue retries retry extractor yt-dlp update',
  Speed: 'speed limit bandwidth upload throttle throughput connections',
  Privacy: 'tor proxy socks anonymous route',
  Browser: 'extension capture chrome brave edge pair connected',
  Appearance: 'theme dark light density rows layout',
};
