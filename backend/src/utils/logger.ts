import pino from 'pino';

// Engine logs go to stdout, which the desktop app reads through a pipe. When the app is killed
// the pipe breaks. pino's default writer buffers lines and, at exit, retries writing that buffer
// to the broken pipe forever, so the engine never exits. Writing each line at once leaves nothing
// to flush at exit, and pino turns later writes into no-ops once it sees the broken pipe.
export const logDestination = pino.destination({ dest: 1, sync: true });

const level = process.env.LOG_LEVEL || 'info';

export const logger =
  process.env.NODE_ENV !== 'production'
    ? pino({
        level,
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
