// Imported first by every engine and desktop test. Tests start engines and import engine modules,
// and none of that may run against the account's real home, where FLUX keeps its queue, logins
// and settings. `npm test` runs the suites in a scratch home; running a file directly needs
// HOME and DOWNLOAD_DIR set to scratch folders (see AGENTS.md).
import { realpathSync } from 'node:fs';
import os from 'node:os';

const real = (path) => {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
};

if (real(os.homedir()) === real(os.userInfo().homedir)) {
  console.error(
    'Refusing to run FLUX tests with your real HOME. Use `npm test`, which uses a scratch home, ' +
      'or set HOME and DOWNLOAD_DIR to scratch folders first.',
  );
  process.exit(1);
}
