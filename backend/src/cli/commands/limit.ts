import chalk from 'chalk';
import { apiPost } from '../client.js';

/**
 * Sets the download limit. `scope` also chooses what it applies to: 'each' transfer on its own, or
 * a 'total' shared by all web downloads (torrents keep a limit of their own). Without a scope the
 * engine keeps its current choice.
 */
export async function setSpeedLimit(limit: string, scope?: 'each' | 'total'): Promise<void> {
  if (scope) await apiPost('/api/v1/system/settings', { totalLimit: scope === 'total' });
  const data = await apiPost('/api/v1/system/speed-limit', { limit });
  console.log();
  console.log(chalk.cyan(`⚡ ${data.message || `Speed limit set to ${limit}`}`));
  console.log();
}
