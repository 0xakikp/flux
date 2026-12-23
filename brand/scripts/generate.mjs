// Generates every platform asset from the canonical SVGs in brand/source.
//
//   node brand/scripts/geometry.mjs   # 1. rewrite brand/source/*.svg from the geometry
//   node brand/scripts/generate.mjs   # 2. rasterize them into the app, extension and installer
//
// Needs Google Chrome (or set CHROME to a Chromium-based browser) for rasterizing, and macOS
// `iconutil` for the .icns. No npm dependencies. Output paths are listed in brand/README.md.
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = (name) => readFileSync(join(repo, 'brand', 'source', name), 'utf8');
const at = (...p) => join(repo, ...p);
const chromePath =
  process.env.CHROME ||
  ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium'].find(
    (p) => {
      try {
        execFileSync('test', ['-x', p]);
        return true;
      } catch {
        return false;
      }
    },
  );
if (!chromePath) throw new Error('Set CHROME to a Chromium-based browser to rasterize the icons.');

// --- One headless browser; each raster is drawn through a canvas so transparency is exact. ---
const profile = mkdtempSync(join(tmpdir(), 'flux-brand-'));
const port = 9500 + Math.floor(Math.random() * 300);
const chrome = spawn(chromePath, ['--headless=new', '--disable-gpu', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, 'about:blank'], {
  stdio: 'ignore',
});
let send;
try {
  let target;
  for (let i = 0; i < 60 && !target; i++) {
    await delay(150);
    try {
      target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page');
    } catch {
      /* not up yet */
    }
  }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  let id = 0;
  const pending = new Map();
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) (pending.get(m.id)(m), pending.delete(m.id));
  });
  send = (method, params = {}) =>
    new Promise((resolve) => {
      const n = ++id;
      pending.set(n, resolve);
      ws.send(JSON.stringify({ id: n, method, params }));
    });

  /** Draw an SVG at width x height; returns PNG bytes, or raw RGBA when raw is true. */
  async function raster(svg, width, height = width, { raw = false, background = null } = {}) {
    const expression = `(async () => {
      const img = new Image();
      img.src = 'data:image/svg+xml;base64,' + ${JSON.stringify(Buffer.from(svg).toString('base64'))};
      await img.decode();
      const c = document.createElement('canvas'); c.width = ${width}; c.height = ${height};
      const g = c.getContext('2d');
      ${background ? `g.fillStyle = ${JSON.stringify(background)}; g.fillRect(0, 0, ${width}, ${height});` : ''}
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, 0, 0, ${width}, ${height});
      if (${raw}) { const d = g.getImageData(0, 0, ${width}, ${height}).data; let s = ''; for (let i = 0; i < d.length; i += 0x8000) s += String.fromCharCode.apply(null, d.subarray(i, i + 0x8000)); return btoa(s); }
      return c.toDataURL('image/png').slice(22);
    })()`;
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'raster failed');
    return Buffer.from(r.result.result.value, 'base64');
  }

  const write = (path, bytes) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, bytes);
    console.log('  ' + path.replace(repo + '/', ''));
  };

  // ICO: PNG-compressed entries (Windows Vista and later).
  function ico(images) {
    const head = Buffer.alloc(6 + 16 * images.length);
    head.writeUInt16LE(0, 0);
    head.writeUInt16LE(1, 2);
    head.writeUInt16LE(images.length, 4);
    let offset = head.length;
    images.forEach(({ size, png }, i) => {
      const e = 6 + 16 * i;
      head.writeUInt8(size >= 256 ? 0 : size, e);
      head.writeUInt8(size >= 256 ? 0 : size, e + 1);
      head.writeUInt16LE(1, e + 4);
      head.writeUInt16LE(32, e + 6);
      head.writeUInt32LE(png.length, e + 8);
      head.writeUInt32LE(offset, e + 12);
      offset += png.length;
    });
    return Buffer.concat([head, ...images.map((x) => x.png)]);
  }
  // 24-bit BMP for the Windows installer (NSIS does not take PNG).
  function bmp(rgba, width, height) {
    const row = Math.ceil((width * 3) / 4) * 4;
    const out = Buffer.alloc(54 + row * height);
    out.write('BM', 0);
    out.writeUInt32LE(out.length, 2);
    out.writeUInt32LE(54, 10);
    out.writeUInt32LE(40, 14);
    out.writeInt32LE(width, 18);
    out.writeInt32LE(height, 22);
    out.writeUInt16LE(1, 26);
    out.writeUInt16LE(24, 28);
    out.writeUInt32LE(row * height, 34);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const s = ((height - 1 - y) * width + x) * 4;
        const d = 54 + y * row + x * 3;
        out[d] = rgba[s + 2];
        out[d + 1] = rgba[s + 1];
        out[d + 2] = rgba[s];
      }
    return out;
  }

  const mac = src('app-icon-macos.svg');
  const tile = src('app-icon-tile.svg');
  const small = src('app-icon-small.svg');
  const pick = (size) => (size <= 32 ? small : mac);

  console.log('Desktop app (Tauri):');
  const icons = at('desktop', 'src-tauri', 'icons');
  write(join(icons, '32x32.png'), await raster(small, 32));
  write(join(icons, '128x128.png'), await raster(mac, 128));
  write(join(icons, '128x128@2x.png'), await raster(mac, 256));
  write(join(icons, 'icon.png'), await raster(mac, 512));
  writeFileSync(join(icons, 'source.svg'), mac);

  const iconset = mkdtempSync(join(tmpdir(), 'flux-iconset-')) + '/flux.iconset';
  mkdirSync(iconset);
  for (const base of [16, 32, 128, 256, 512]) {
    writeFileSync(join(iconset, `icon_${base}x${base}.png`), await raster(pick(base), base));
    writeFileSync(join(iconset, `icon_${base}x${base}@2x.png`), await raster(pick(base * 2), base * 2));
  }
  execFileSync('iconutil', ['-c', 'icns', iconset, '-o', join(icons, 'icon.icns')]);
  console.log('  desktop/src-tauri/icons/icon.icns');
  rmSync(dirname(iconset), { recursive: true, force: true });

  const winSizes = [16, 24, 32, 48, 64, 128, 256];
  write(join(icons, 'icon.ico'), ico(await Promise.all(winSizes.map(async (size) => ({ size, png: await raster(size <= 48 ? small : tile, size) })))));

  // Menu bar (template: macOS recolours it) and tray (Windows/Linux, light glyph).
  write(join(icons, 'tray', 'trayTemplate.png'), await raster(src('tray-template.svg'), 18));
  write(join(icons, 'tray', 'trayTemplate@2x.png'), await raster(src('tray-template.svg'), 36));
  write(join(icons, 'tray', 'tray-32.png'), await raster(src('tray-white.svg'), 32));

  console.log('Installers:');
  const dmg = src('installer-dmg.svg');
  write(at('desktop', 'src-tauri', 'installer', 'dmg-background.png'), await raster(dmg, 660, 400));
  write(at('desktop', 'src-tauri', 'installer', 'dmg-background@2x.png'), await raster(dmg, 1320, 800));
  write(at('desktop', 'src-tauri', 'installer', 'nsis-header.bmp'), bmp(await raster(src('installer-nsis-header.svg'), 150, 57, { raw: true, background: '#ffffff' }), 150, 57));
  write(at('desktop', 'src-tauri', 'installer', 'nsis-sidebar.bmp'), bmp(await raster(src('installer-nsis-sidebar.svg'), 164, 314, { raw: true, background: '#0b0b0d' }), 164, 314));

  console.log('Browser extension:');
  for (const size of [16, 32, 48]) write(at('extension', 'icons', `icon${size}.png`), await raster(small, size));
  for (const size of [128, 512]) write(at('extension', 'icons', `icon${size}.png`), await raster(mac, size));
  writeFileSync(at('extension', 'icons', 'icon.svg'), small);

  console.log('Web UI:');
  writeFileSync(at('frontend', 'public', 'favicon.svg'), small);
  console.log('  frontend/public/favicon.svg');

  console.log('Exports:');
  write(at('brand', 'export', 'app-icon-1024.png'), await raster(mac, 1024));
  write(at('brand', 'export', 'social-preview.png'), await raster(src('social-preview.svg'), 1280, 640));
  ws.close();
} finally {
  const exited = new Promise((r) => chrome.once('exit', r));
  chrome.kill();
  await Promise.race([exited, delay(3000)]);
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
