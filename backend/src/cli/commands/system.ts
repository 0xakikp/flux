import chalk from 'chalk';
import { api } from '../client.js';
import { header, box, formatSize } from '../styles.js';

export async function showTorStatus(): Promise<void> {
  const data = await api('/api/v1/system/tor/status');

  console.log();
  console.log(header('Tor Status'));
  console.log();

  if (data.running) {
    box('Tor', [
      `${chalk.green('● Running')}`,
      `${chalk.gray('SOCKS proxy:')} ${chalk.cyan(data.proxy)}`,
    ].join('\n'), '#30D158');
  } else {
    box('Tor', [
      `${chalk.red('● Not reachable')}`,
      `${chalk.gray('Expected proxy:')} ${chalk.gray(data.proxy || '-')}`,
    ].join('\n'), '#FF453A');
  }
  console.log();
}

interface StorageCategory {
  bytes: number;
  count: number;
}

export async function showStorageBreakdown(): Promise<void> {
  const data = await api('/api/v1/system/storage/breakdown');
  const breakdown: Record<string, StorageCategory> = data.breakdown || {};

  console.log();
  console.log(header('Storage Breakdown'));
  console.log();

  const rows = [
    ['🎬 Video', breakdown.video],
    ['🎵 Audio', breakdown.audio],
    ['🖼  Image', breakdown.image],
    ['📦 Other', breakdown.other],
  ];

  const content = [
    ...rows.map(([label, cat]) => {
      const c = (cat as StorageCategory | undefined) || { bytes: 0, count: 0 };
      return `${label}  ${chalk.cyan(formatSize(c.bytes).padEnd(10))} ${chalk.gray(`${c.count} file${c.count === 1 ? '' : 's'}`)}`;
    }),
    '',
    `${chalk.bold('Total')}    ${chalk.cyan(formatSize(data.totalBytes || 0))}`,
    `${chalk.gray('Directory')} ${chalk.gray(data.dir || '-')}`,
  ].join('\n');

  box('Storage', content);
  console.log();
}
