import chalk from 'chalk';
import { api } from '../client.js';
import { header } from '../styles.js';

export async function showDownloadLogs(id: string, maxLines = 50): Promise<void> {
  const data = await api(`/api/v1/downloads/${id}/logs`);
  const logs: string[] = data.logs || [];

  console.log();
  console.log(header(`Logs · ${id}`));
  console.log();

  if (logs.length === 0) {
    console.log(chalk.gray('No log output captured yet.'));
    console.log();
    return;
  }

  const tail = logs.slice(-maxLines);
  for (const line of tail) {
    console.log(chalk.gray(line));
  }

  if (logs.length > tail.length) {
    console.log();
    console.log(chalk.gray(`… showing last ${tail.length} of ${logs.length} lines`));
  }
  console.log();
}
