// Transfer-rate parsing shared by the download and upload limits, so both accept
// the same input: a number with an optional K, M or G (1K = 1024 bytes/s) and an
// optional trailing B, or "off". A number with no unit uses the caller's default.

const RATE = /^(\d+(?:\.\d+)?)\s*([KMG]?)(B?)(?:\/S)?$/i;
const SCALE: Record<string, number> = { '': 1, K: 1024, M: 1024 ** 2, G: 1024 ** 3 };

/** Bytes per second (0 for off), or null when the text is not a rate. */
export function parseRate(text: string, defaultUnit: '' | 'K' | 'M'): number | null {
  const value = text.trim();
  if (/^(off|unlimited|0)$/i.test(value)) return 0;
  const match = value.match(RATE);
  if (!match) return null;
  const unit = match[2] ? match[2].toUpperCase() : match[3] ? '' : defaultUnit;
  const bytes = Math.round(Number(match[1]) * SCALE[unit]);
  return Number.isFinite(bytes) && bytes <= 1024 ** 4 ? bytes : null;
}

/** The rate in aria2's notation, which takes whole K or M only: 1.5M → "1536K". */
export function aria2Rate(bps: number): string {
  if (bps && bps % 1024 ** 2 === 0) return bps / 1024 ** 2 + 'M';
  if (bps && bps % 1024 === 0) return bps / 1024 + 'K';
  return String(bps);
}
