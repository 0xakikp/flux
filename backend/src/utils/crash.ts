// What the engine prints when it crashes, which the desktop app copies to engine.log: the error,
// redacted (utils/redact.ts), so a crash report never carries a proxy login, a gate login or a
// logged-in URL. Then the engine exits with status 1, as Node would. Nothing happens on import.
import { redactText } from './redact.js';

export function crashed(kind: string) {
  return (err: unknown) => {
    const text = err instanceof Error ? (err.stack ?? err.message) : String(err);
    process.stderr.write(kind + ': ' + redactText(text) + '\n');
    process.exit(1);
  };
}

/** Prints uncaught exceptions and unhandled rejections redacted, then exits. */
export function installCrashHandlers() {
  process.on('uncaughtException', crashed('Uncaught exception'));
  process.on('unhandledRejection', crashed('Unhandled rejection'));
}
