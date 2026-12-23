import { basename } from 'node:path';
import { exportSchema, probe, startExport } from './media-studio.js';

// The original CLI and transfer inspector wait for a finished file.
export async function convertMedia(inputPath: string, targetFormat: string) {
  const height = targetFormat === '720p' ? 720 : targetFormat === '1080p' ? 1080 : undefined;
  const options = exportSchema.parse({
    outputFormat: height ? 'mp4' : targetFormat,
    resolution: height ? '-2:' + height : undefined,
  });
  const info = await probe(inputPath, basename(inputPath));
  const job = await startExport(inputPath, info, options, () => {}, true);
  if (job.status !== 'completed') throw new Error(job.error || 'Export failed.');
  return { outputPath: job.outputPath, format: targetFormat };
}
