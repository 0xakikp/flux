// Run with: node --test frontend/test/*.test.ts
// About › Source on GitHub. The macOS app's WebView opens no windows, so there the link asks the
// shell to open the repository; in a browser and the demo it is a plain link.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { followRepository, repositoryUrl } from '../src/dialogModel.ts';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const click = () => {
  let prevented = 0;
  return { event: { preventDefault: () => void prevented++ }, prevented: () => prevented };
};

test('in a browser and the demo the link is followed as it is', () => {
  const { event, prevented } = click();
  let opened = 0;
  followRepository(event, false, async () => void opened++, assert.fail);
  assert.equal(prevented(), 0);
  assert.equal(opened, 0);
});

test('in the macOS app the shell opens the repository, and a failure is said', async () => {
  const { event, prevented } = click();
  let opened = 0;
  followRepository(event, true, async () => void opened++, assert.fail);
  assert.equal(prevented(), 1);
  assert.equal(opened, 1);
  const said: string[] = [];
  followRepository(click().event, true, () => Promise.reject(new Error('no browser')), (message) => said.push(message));
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(said, ['Could not open the browser: no browser']);
});

test('About, the API and the shell agree on the command and the address', () => {
  const about = read('../src/About.tsx');
  assert.match(about, /href=\{repositoryUrl\}/);
  assert.match(about, /onClick=\{\(event\) => followRepository\(event, isMacDesktop, openRepository, setCopied\)\}/);
  assert.match(read('../src/api.ts'), /invoke\('open_repository'\)/);
  // The command is registered with the shell, and it opens the address the link shows.
  const menu = read('../../desktop/src-tauri/src/menu.rs');
  assert.match(menu, /#\[tauri::command\]\s*pub fn open_repository\(\)/);
  assert.equal(/const REPOSITORY: &str = "([^"]+)";/.exec(menu)?.[1], repositoryUrl);
  assert.match(read('../../desktop/src-tauri/src/main.rs'), /generate_handler!\[[^\]]*\bmenu::open_repository\b/);
});

test('update routing waits for engine settings and refuses Tor without a usable route', async () => {
  const { updateRoute } = await import('../src/updates.ts');
  assert.ok('refused' in updateRoute(null));
  assert.ok('refused' in updateRoute({}));
  assert.deepEqual(updateRoute({ torDefault: false }), { proxy: null });
  assert.ok('refused' in updateRoute({ torDefault: true, torProxyRequiresAuth: false, torProxy: '  ' }));
  assert.ok('refused' in updateRoute({ torDefault: true, torProxyRequiresAuth: true, torProxy: 'socks5h://127.0.0.1:9050' }));
  assert.deepEqual(updateRoute({ torDefault: true, torProxyRequiresAuth: false, torProxy: 'socks5h://127.0.0.1:9050' }), {
    proxy: 'socks5h://127.0.0.1:9050',
  });
});

test('automatic checks are opt-in and run again after one day', async () => {
  const { checkDue, noteChecked, setAutomaticChecks } = await import('../src/updates.ts');
  const values = new Map<string, string>();
  const store = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
  const now = 345_000_000;
  assert.equal(checkDue(store, now), false);
  setAutomaticChecks(store, true);
  assert.equal(checkDue(store, now), true);
  noteChecked(store, now);
  assert.equal(checkDue(store, now + 86_399_999), false);
  assert.equal(checkDue(store, now + 86_400_000), true);
  setAutomaticChecks(store, false);
  assert.equal(checkDue(store, now + 86_400_000), false);
});
