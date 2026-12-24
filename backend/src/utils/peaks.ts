// Waveform levels for Media Studio, kept free of imports so tests can load it on its own
// (backend/test/studio-media.test.mjs). FFmpeg decodes the audio; this only folds the samples.
/** Samples per second FFmpeg decodes to for the waveform: plenty for a picture of the sound. */
export const waveformRate = 8000;
/** Buckets one decode keeps. Every smaller waveform folds from these, so a source decodes once. */
export const waveformPoints = 4000;
/**
 * Folds signed 16-bit samples (interleaved when there are several channels) into `points`
 * buckets over `total` expected frames: the largest magnitude (peak) and the root mean square
 * (rms) of each bucket across every channel, as fractions of full scale. Channels are not mixed
 * down, so a peak is a real sample's level. Chunks may split a sample; frames past `total` (a
 * duration read slightly short) land in the last bucket.
 */
export class PeakReducer {
  private readonly points: number;
  private readonly total: number;
  private readonly peak: Float64Array;
  private readonly squares: Float64Array;
  private readonly counts: Float64Array;
  private readonly channels: number;
  private carry: number | undefined;
  private index = 0;
  constructor(total: number, points: number, channels = 1) {
    this.points = points;
    this.channels = Math.max(1, Math.floor(channels));
    this.total = Math.max(1, total);
    this.peak = new Float64Array(points);
    this.squares = new Float64Array(points);
    this.counts = new Float64Array(points);
  }
  private add(sample: number) {
    const frame = Math.floor(this.index++ / this.channels);
    const bucket = Math.min(this.points - 1, Math.floor((frame * this.points) / this.total));
    const magnitude = Math.abs(sample) / 32768;
    if (magnitude > this.peak[bucket]) this.peak[bucket] = magnitude;
    this.squares[bucket] += magnitude * magnitude;
    this.counts[bucket]++;
  }
  push(chunk: Buffer) {
    let offset = 0;
    if (this.carry !== undefined && chunk.length) {
      this.add(Buffer.from([this.carry, chunk[0]]).readInt16LE(0));
      this.carry = undefined;
      offset = 1;
    }
    for (; offset + 1 < chunk.length; offset += 2) this.add(chunk.readInt16LE(offset));
    if (offset < chunk.length) this.carry = chunk[offset];
  }
  result() {
    const round = (v: number) => Math.round(v * 10000) / 10000;
    return {
      frames: Math.ceil(this.index / this.channels),
      peak: Array.from(this.peak, round),
      rms: Array.from(this.squares, (sum, i) => round(this.counts[i] ? Math.sqrt(sum / this.counts[i]) : 0)),
    };
  }
}

/**
 * Folds equal-sized buckets into `points`: the largest peak, and the rms of the samples the
 * merged buckets held (the root of their mean square).
 */
export function foldLevels(levels: { peak: number[]; rms: number[] }, points: number) {
  const n = levels.peak.length;
  if (points >= n) return { peak: levels.peak, rms: levels.rms };
  const peak: number[] = [],
    rms: number[] = [];
  const round = (v: number) => Math.round(v * 10000) / 10000;
  for (let i = 0; i < points; i++) {
    const from = Math.floor((i * n) / points),
      to = Math.floor(((i + 1) * n) / points);
    let top = 0,
      squares = 0;
    for (let j = from; j < to; j++) {
      if (levels.peak[j] > top) top = levels.peak[j];
      squares += levels.rms[j] * levels.rms[j];
    }
    peak.push(round(top));
    rms.push(round(Math.sqrt(squares / Math.max(1, to - from))));
  }
  return { peak, rms };
}
