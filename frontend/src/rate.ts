// Mirrors backend/src/utils/rate.ts: a number with an optional K, M or G
// (1K = 1024 bytes/s) and an optional B, or "off".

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

/** A limit in the largest unit that still shows it exactly: 524288000 → "500M", 1536 → "1.5K". */
export function formatRate(bps: number): string {
  if (!bps) return 'off';
  for (const [unit, scale] of [['G', 1024 ** 3], ['M', 1024 ** 2], ['K', 1024]] as const) {
    const value = bps / scale;
    if (value >= 1 && Math.abs(value * 100 - Math.round(value * 100)) < 1e-6) return +value.toFixed(2) + unit;
  }
  return bps + 'B';
}
