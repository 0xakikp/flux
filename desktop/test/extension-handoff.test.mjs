import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';

const extensionScript = (name) => readFile(new URL('../../extension/' + name, import.meta.url), 'utf8');
const [links, engine] = await Promise.all([extensionScript('links.js'), extensionScript('engine.js')]);

test('YouTube embeds and short links queue the same full video', () => {
  const { youtubeWatchUrl } = vm.runInNewContext(links + '\n;({youtubeWatchUrl})', { URL });
  const id = 'jNQXAC9IVRw';
  for (const url of [
    'https://youtu.be/' + id + '?t=5',
    'https://m.youtube.com/watch?v=' + id + '&t=5',
    'https://www.youtube.com/shorts/' + id,
    'https://www.youtube-nocookie.com/embed/' + id,
  ])
    assert.equal(youtubeWatchUrl(url), 'https://www.youtube.com/watch?v=' + id);
  assert.equal(youtubeWatchUrl('https://example.org/watch?v=' + id), null);
  assert.equal(youtubeWatchUrl('https://youtube.com/watch?v=bad'), null);
});

for (const modern of [true, false]) {
  test('browser download payload for ' + (modern ? 'current' : 'older') + ' engines', async () => {
    const calls = [];
    const fetch = async (url, options) => {
      if (url.endsWith('/health')) {
        const current = modern && new URL(url).port === '3002';
        return {
          ok: true,
          json: async () => ({
            service: 'kelex',
            version: current ? '2.2.0' : '2.1.2',
            browserHandoff: current,
          }),
        };
      }
      calls.push({ url, body: JSON.parse(options.body) });
      return { ok: true, json: async () => ({ id: 'fixture' }) };
    };
    const request = vm.runInNewContext(engine + '\n;engineRequest', { fetch, AbortSignal });
    const body = {
      url: 'https://example.org/asset',
      expectMedia: true,
      userAgent: 'fixture',
      referer: 'https://example.org/',
    };
    assert.equal((await request('downloads', body)).id, 'fixture');
    assert.deepEqual(calls, [
      {
        url: 'http://127.0.0.1:' + (modern ? 3002 : 3001) + '/api/v1/downloads',
        body: modern ? body : { url: body.url, referer: body.referer },
      },
    ]);
    assert.equal(body.userAgent, 'fixture');
  });
}

test('the extension trusts engines that answer flux or kelex and no other service', async () => {
  const engineAt = (services) => {
    const calls = [];
    const fetch = async (url, options) => {
      if (url.endsWith('/health')) {
        const service = services[new URL(url).port];
        return { ok: true, json: async () => ({ service, version: '2.3.0', browserHandoff: true }) };
      }
      calls.push(url);
      return { ok: true, json: async () => ({ id: 'fixture' }) };
    };
    return { calls, request: vm.runInNewContext(engine + '\n;engineRequest', { fetch, AbortSignal }) };
  };
  const body = { url: 'https://example.org/asset' };
  for (const name of ['flux', 'kelex']) {
    const { calls, request } = engineAt({ 3001: 'something-else', 3002: name });
    await request('downloads', body);
    assert.deepEqual(calls, ['http://127.0.0.1:3002/api/v1/downloads']);
  }
  const { calls, request } = engineAt({ 3001: 'something-else', 3002: undefined });
  await assert.rejects(request('downloads', body), /Open the FLUX desktop app/);
  assert.deepEqual(calls, []);
});
