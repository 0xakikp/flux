// The dialogs' wording, apart from React. Pure, so the Node tests can load it.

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

/** The repository About links to. The macOS shell opens the same address (REPOSITORY in menu.rs). */
export const repositoryUrl = 'https://github.com/0xakikp/flux';

/**
 * About's "Source on GitHub". In a browser and the demo it stays a plain link. The macOS app's
 * WebView opens no windows, so there the click asks the shell to open the repository (`open`), and
 * a failure is reported instead of the link doing nothing.
 */
export function followRepository(
  event: { preventDefault(): void },
  desktop: boolean,
  open: () => Promise<unknown>,
  failed: (message: string) => void,
) {
  if (!desktop) return;
  event.preventDefault();
  open().catch((err: unknown) => failed('Could not open the browser: ' + String((err as Error)?.message ?? err)));
}
