import chalk from 'chalk';
import { api, apiDelete, apiPost } from '../client.js';
import { header } from '../styles.js';

interface Client { id: string; name: string; origin?: string; scope: string; createdAt: string; lastSeen?: string }
interface Pending { id: string; name: string; origin: string; code: string; expiresAt: number }

export async function listClients(): Promise<void> {
  const { clients, pending } = (await api('/api/v1/clients')) as { clients: Client[]; pending: Pending[] };
  console.log();
  console.log(header('Connected browsers'));
  console.log();
  if (!clients.length) console.log(chalk.gray('  None. Use "Connect to FLUX" in the FLUX Capture extension.'));
  for (const c of clients)
    console.log(`  ${chalk.cyan(c.id)}  ${chalk.white(c.name)}  ${chalk.gray(c.origin || '')}  ${chalk.gray('last used ' + (c.lastSeen || c.createdAt).slice(0, 10))}`);
  if (pending.length) {
    console.log();
    console.log(header('Waiting for approval'));
    console.log();
    for (const p of pending) console.log(`  ${chalk.yellow(p.code)}  ${chalk.white(p.name)}  ${chalk.gray(p.origin)}`);
    console.log();
    console.log(chalk.gray('  Approve only a code your extension shows: flx clients approve <code>'));
  }
  console.log();
}

async function decide(code: string, decision: 'approve' | 'deny'): Promise<void> {
  const { pending } = (await api('/api/v1/clients')) as { pending: Pending[] };
  const wanted = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const match = pending.find((p) => p.code.replace('-', '') === wanted);
  if (!match) throw new Error(`No waiting request has the code ${code}. Requests expire after two minutes.`);
  await apiPost(`/api/v1/clients/pending/${match.id}/${decision}`);
  console.log(decision === 'approve'
    ? chalk.green(`✓ ${match.name} can now send links to FLUX.`)
    : chalk.gray(`Declined ${match.name}.`));
}

export const approveClient = (code: string) => decide(code, 'approve');
export const denyClient = (code: string) => decide(code, 'deny');

export async function removeClient(id: string): Promise<void> {
  await apiDelete(`/api/v1/clients/${encodeURIComponent(id)}`);
  console.log(chalk.gray(`Disconnected ${id}. It must pair again to send links.`));
}
