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
    box('Credentials', chalk.gray('No credentials saved.\nAdd one with: flx creds set <domain> <username>'));
    return;
  }

  for (const c of credentials) {
    console.log(`  ${chalk.cyan(c.domain.padEnd(30))} ${chalk.white(c.username)}`);
  }
  console.log();
  console.log(chalk.gray('Passwords are never displayed.'));
  console.log();
}

/**
 * The password for `flx creds set` when it is not on the command line, where it would be kept in
 * shell history: typed without echo at a terminal, or read from standard input
 * (`pass show site | flx creds set example.com me`).
 */
export async function readPassword(prompt = 'Password: '): Promise<string> {
  const input = process.stdin;
  if (!input.isTTY) {
    let text = '';
    input.setEncoding('utf8');
    for await (const chunk of input) text += chunk;
    return text.replace(/\r?\n$/, '');
  }
  process.stderr.write(prompt);
  input.setRawMode(true);
  input.resume();
  input.setEncoding('utf8');
  return new Promise((resolve, reject) => {
    let typed = '';
    const done = (error?: Error) => {
      input.setRawMode(false);
      input.pause();
      input.off('data', onData);
      process.stderr.write('\n');
      if (error) reject(error);
      else resolve(typed);
    };
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n' || ch === '\u0004') return done();
        if (ch === '\u0003') return done(new Error('Cancelled'));
        if (ch === '\u007f' || ch === '\b') typed = typed.slice(0, -1);
        else typed += ch;
      }
    };
    input.on('data', onData);
  });
}

/** `warnInline`: the FLUX shell (flx with no command) keeps no history, so it does not warn. */
export async function setCredential(domain: string, username: string, password?: string, warnInline = true): Promise<void> {
  if (password !== undefined) {
    if (warnInline)
      console.error(chalk.yellow('A password on the command line stays in your shell history. Leave it out to type it instead.'));
  } else {
    password = await readPassword();
  }
  if (!password) throw new Error('No password given.');
  const saved = await apiPost('/api/v1/settings/credentials', { domain, username, password });
  console.log();
  const where = saved?.store === 'keychain' ? ' in the Keychain' : '';
  console.log(chalk.green(`✓ Credential saved for ${chalk.cyan(domain)} (${username})${where}`));
  console.log();
}

export async function removeCredential(domain: string): Promise<void> {
  await apiDelete(`/api/v1/settings/credentials/${encodeURIComponent(domain)}`);
  console.log(chalk.gray(`🗑 Removed credential for ${domain}`));
}
