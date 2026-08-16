import chalk from 'chalk';
import { api, apiPost, apiDelete } from '../client.js';
import { header, box } from '../styles.js';

interface Credential {
  domain: string;
  username: string;
}

export async function listCredentials(): Promise<void> {
  const data = await api('/api/v1/settings/credentials');
  const credentials: Credential[] = data.credentials || [];

  console.log();
  console.log(header('Saved Credentials'));
  console.log();

  if (credentials.length === 0) {
    box('Credentials', chalk.gray('No credentials saved.\nAdd one with: kelex creds set <domain> <username> <password>'));
    return;
  }

  for (const c of credentials) {
    console.log(`  ${chalk.cyan(c.domain.padEnd(30))} ${chalk.white(c.username)}`);
  }
  console.log();
  console.log(chalk.gray('Passwords are never displayed.'));
  console.log();
}

export async function setCredential(domain: string, username: string, password: string): Promise<void> {
  await apiPost('/api/v1/settings/credentials', { domain, username, password });
  console.log();
  console.log(chalk.green(`✓ Credential saved for ${chalk.cyan(domain)} (${username})`));
  console.log();
}

export async function removeCredential(domain: string): Promise<void> {
  await apiDelete(`/api/v1/settings/credentials/${encodeURIComponent(domain)}`);
  console.log(chalk.gray(`🗑 Removed credential for ${domain}`));
}
