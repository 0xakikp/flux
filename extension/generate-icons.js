// Generates extension/icons/icon{16,48,128,512}.png from icons/icon.svg.
// Uses headless Chrome/Brave/Chromium to rasterize the SVG and `sips` (macOS)
// to downscale. If no browser is found, existing PNGs are left untouched.
import { existsSync, copyFileSync } from 'fs';
import { join, dirname } from 'path';
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const iconsDir = join(__dirname, 'icons');
const svgPath = join(iconsDir, 'icon.svg');

const BROWSERS = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
];

function findBrowser() {
  if (process.platform === 'darwin') {
    return BROWSERS.find(p => existsSync(p)) || null;
  }
  // Linux: try common binaries
  for (const bin of ['google-chrome', 'brave-browser', 'chromium', 'chromium-browser']) {
    try {
      return execSync(`which ${bin}`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    } catch { /* try next */ }
  }
  return null;
}

const browser = findBrowser();
if (!browser) {
  console.warn('⚠️  No Chrome/Brave/Chromium found — keeping existing icon PNGs.');
  process.exit(0);
}

if (!existsSync(svgPath)) {
  console.warn(`⚠️  ${svgPath} not found — keeping existing icon PNGs.`);
  process.exit(0);
}

const tmp512 = join(iconsDir, '.icon512.tmp.png');
execSync(
  `${JSON.stringify(browser)} --headless --disable-gpu --screenshot=${JSON.stringify(tmp512)} --window-size=512,512 --hide-scrollbars "file://${svgPath}"`,
  { stdio: 'ignore' }
);

copyFileSync(tmp512, join(iconsDir, 'icon512.png'));

for (const size of [16, 48, 128]) {
  if (process.platform === 'darwin') {
    execSync(`sips -z ${size} ${size} ${JSON.stringify(tmp512)} --out ${JSON.stringify(join(iconsDir, `icon${size}.png`))}`, { stdio: 'ignore' });
  } else {
    // Linux: render each size directly instead of downscaling
    execSync(
      `${JSON.stringify(browser)} --headless --disable-gpu --screenshot=${JSON.stringify(join(iconsDir, `icon${size}.png`))} --window-size=${size},${size} --hide-scrollbars "file://${svgPath}"`,
      { stdio: 'ignore' }
    );
  }
  console.log(`Generated icons/icon${size}.png`);
}

execSync(`rm -f ${JSON.stringify(tmp512)}`);
console.log('✅ Icons generated from icon.svg');
