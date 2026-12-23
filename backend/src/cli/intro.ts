import chalk from 'chalk';
import boxen from 'boxen';

// FLUX in block letters. Solid blocks print in the foreground colour and the outline
// characters in gray, so the banner reads well on dark and light terminals.
const FLUX_BANNER = `
███████╗██╗     ██╗   ██╗██╗  ██╗
██╔════╝██║     ██║   ██║╚██╗██╔╝
█████╗  ██║     ██║   ██║ ╚███╔╝
██╔══╝  ██║     ██║   ██║ ██╔██╗
██║     ███████╗╚██████╔╝██╔╝ ██╗
╚═╝     ╚══════╝ ╚═════╝ ╚═╝  ╚═╝
`;

const TAGLINE = 'Control the flow.';
const BRAND = '#7AA5FF';

const paint = (line: string) =>
  line.replace(/█+|[^█\s]+/g, (run) => (run[0] === '█' ? chalk.bold(run) : chalk.gray(run)));

function tagline() {
  console.log(chalk.gray('  ' + TAGLINE));
  console.log();
}

export function printBanner(): void {
  console.clear();
  for (const line of FLUX_BANNER.split('\n')) console.log(line ? '  ' + paint(line) : line);
  tagline();
}

export async function printAnimatedBanner(): Promise<void> {
  if (!process.stdout.isTTY) return printBanner();
  console.clear();
  console.log();
  for (const line of FLUX_BANNER.split('\n').filter(Boolean)) {
    console.log('  ' + paint(line));
    await new Promise((r) => setTimeout(r, 25));
  }
  console.log();
  tagline();
}

export function printBox(title: string, content: string, color: string = BRAND): void {
  console.log(
    boxen(content, {
      title,
      titleAlignment: 'left',
      padding: 1,
      borderStyle: 'round',
      borderColor: color as any,
      dimBorder: false,
    })
  );
}

export function printDivider(color: string = '#1E1E1E'): void {
  const width = process.stdout.columns || 80;
  console.log(chalk.hex(color)('─'.repeat(width)));
}
