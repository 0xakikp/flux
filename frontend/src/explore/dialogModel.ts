// Direction D's dialogs (design review), apart from React. Pure, so the Node tests can load it.

/** What a torrent limit field means as typed, in KiB/s as the engine takes it; null if it is not a number. */
export function limitMeaning(text: string): string | null {
  const t = text.trim();
  // Empty is the engine default, which is the matching limit in Settings › Speed.
  if (t === '') return 'Engine default: the limit set in Settings › Speed';
  const kib = Number(t);
  if (!Number.isFinite(kib) || kib < 0) return null;
  if (kib === 0) return 'Unlimited';
  // 1 MiB/s is 1024 KiB/s; shown as well once a limit reaches it, so 2048 reads as 2 MiB/s.
  return kib >= 1024 ? Number((kib / 1024).toFixed(2)) + ' MiB/s' : Number(kib.toFixed(2)) + ' KiB/s';
}

/** When new torrent limits take effect, from the torrent's status. */
export function limitTiming(status: string) {
  if (status === 'downloading' || status === 'seeding')
    return 'It is running now, so they apply once you pause and resume it.';
  if (status === 'completed') return 'They apply the next time it starts.';
  return 'They apply when it starts or resumes.';
}

/** The components About lists, as text to paste into a report. */
export function versionsText(app: string, rows: readonly (readonly [string, string | null | undefined])[]) {
  return ['FLUX ' + app, ...rows.map(([name, value]) => name + ': ' + (value || 'Not installed'))].join('\n');
}
