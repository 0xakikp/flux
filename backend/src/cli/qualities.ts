// The qualities a source really offers, from yt-dlp's format list. Nothing is listed
// that the source did not report.

export interface SourceFormat {
  resolution?: string;
  vcodec?: string;
  acodec?: string;
}

/** For example ["2160p", "1080p", "720p", "audio"], highest first; empty when unknown. */
export function offeredQualities(formats: SourceFormat[] | undefined): string[] {
  const heights = new Set<number>();
  let audio = false;
  for (const f of formats ?? []) {
    const height = Number(/^\d+x(\d+)$/.exec(f.resolution ?? '')?.[1]);
    if (f.vcodec && f.vcodec !== 'none' && height > 0) heights.add(height);
    if (f.acodec && f.acodec !== 'none') audio = true;
  }
  return [...[...heights].sort((a, b) => b - a).map((h) => h + 'p'), ...(audio ? ['audio'] : [])];
}

/** Values the engine accepts for --quality. */
export const qualityPattern = /^(best|audio|\d{2,4}p?)$/i;
