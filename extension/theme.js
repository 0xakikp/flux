// The appearance chosen in the extension's Settings. System (no value) follows the browser's
// prefers-color-scheme; Dark and Light fix it. Read before the page is drawn, so a page never
// flashes the other theme, and followed live by every open extension page.
const THEME_KEY = 'flux.capture.theme';
function applyTheme(value) {
  const root = document.documentElement;
  if (value === 'dark' || value === 'light') root.dataset.theme = value;
  else delete root.dataset.theme;
}
function storedTheme() {
  try {
    const value = localStorage.getItem(THEME_KEY);
    return value === 'dark' || value === 'light' ? value : 'system';
  } catch {
    return 'system';
  }
}
function saveTheme(value) {
  try {
    if (value === 'dark' || value === 'light') localStorage.setItem(THEME_KEY, value);
    else localStorage.removeItem(THEME_KEY);
  } catch {
    /* Storage unavailable: the choice lasts for this page only. */
  }
  applyTheme(value);
}
applyTheme(storedTheme());
addEventListener('storage', (event) => {
  if (event.key === THEME_KEY || event.key === null) applyTheme(storedTheme());
});
