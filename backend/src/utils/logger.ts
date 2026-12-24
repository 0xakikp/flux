import pino, { type DestinationStream } from 'pino';
import { redactText } from './redact.js';

// Engine logs go to stdout, which the desktop app reads through a pipe. When the app is killed
// the pipe breaks. pino's default writer buffers lines and, at exit, retries writing that buffer
// to the broken pipe forever, so the engine never exits. Writing each line at once leaves nothing
// to flush at exit, and pino turns later writes into no-ops once it sees the broken pipe.
const stdout = pino.destination({ dest: 1, sync: true });

// Every line passes through redaction on its way out, whoever wrote it (the engine or Fastify):
// a proxy login, a gate login or a Basic credential never reaches the log or the desktop app's
// engine.log (docs/NETWORK_PRIVACY.md).
export const logDestination: DestinationStream = { write: (line: string) => stdout.write(redactText(line)) };

const level = process.env.LOG_LEVEL || 'info';

export const logger =
  process.env.NODE_ENV !== 'production'
    ? pino({
        level,
        // The pretty transport writes from a worker; lines are redacted before they are sent to it.
        hooks: { streamWrite: redactText },
        transport: {
          target: 'pino-pretty',
          options: {
            colorize: true,
            translateTime: 'HH:MM:ss Z',
            ignore: 'pid,hostname',
          },
        },
      })
    : pino({ level }, logDestination);
