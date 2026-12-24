// The review window: what FLUX found at a link (yt-dlp's title and versions for a video, curl's
// name, size and type for a file) before anything is queued. Only the draft's own key, from this
// window's address, is used; the service worker resolves cookies at the time of each request.
const el = (id) => document.getElementById(id);
let source;
async function request(action, options = {}) {
  const response = await chrome.runtime.sendMessage({ action, ...options });
  if (!response || response.error) throw new Error(response?.error || 'Open FLUX and try again.');
  return response.data;
}

const kinds = { VIDEO: ['Video', 'video'], AUDIO: ['Audio', 'audio'], STREAM: ['Stream', 'video'], PAGE: ['From a page', 'video'] };
let draftKind;
function setKind(label, glyph) {
  el('kind').textContent = label;
  el('kind-icon').firstElementChild.setAttribute('href', '#i-' + glyph);
}
async function describeDraft() {
  try {
    const key = location.hash.slice(1);
    const draft = (await chrome.storage.session.get(key))[key];
    if (!draft) return;
    el('source-host').textContent = new URL(draft.url).hostname.replace(/^www\./, '');
    draftKind = draft.media?.kind;
    const [label, glyph] = kinds[draftKind] || ['Video', 'video'];
    setKind(label, glyph);
  } catch {
    /* The inspection below reports an expired draft. */
  }
}

function facts(list) {
  const box = el('facts');
  box.replaceChildren();
  for (const [term, value] of list) {
    if (!value) continue;
    const row = document.createElement('div');
    const dt = document.createElement('dt');
    const dd = document.createElement('dd');
    dt.textContent = term;
    dd.textContent = value;
    if (term === 'Length' || term === 'Size') dd.className = 'figure';
    row.append(dt, dd);
    box.append(row);
  }
  box.hidden = !box.children.length;
}
function choice(label, value, checked) {
  const row = document.createElement('label');
  row.className = 'choice';
  const input = document.createElement('input');
  input.type = 'radio';
  input.name = 'quality';
  input.value = value;
  input.checked = checked;
  const text = document.createElement('span');
  text.textContent = label;
  row.append(input, text);
  return row;
}
const selected = () => document.querySelector('input[name="quality"]:checked')?.value || 'best';

// The window opens at one size for every source; fit it to what was found.
async function fit() {
  try {
    const win = await chrome.windows.getCurrent();
    const chromeHeight = Math.max(0, outerHeight - innerHeight);
    // The page's natural height: the body stops filling the window while it is measured.
    document.body.classList.add('measuring');
    const content = Math.ceil(document.body.getBoundingClientRect().height);
    document.body.classList.remove('measuring');
    const height = Math.max(280, Math.min(620, content + chromeHeight));
    if (Math.abs(height - (win.height || 0)) > 4) await chrome.windows.update(win.id, { height });
  } catch {
    /* Keep the window as it opened. */
  }
}

async function inspect() {
  source = null;
  document.body.dataset.state = 'reading';
  el('quality-label').hidden = el('retry').hidden = el('facts').hidden = true;
  el('reading').hidden = false;
  el('start').disabled = true;
  el('start').querySelector('span').textContent = 'Add download';
  el('name').textContent = 'Reading source…';
  el('state').textContent = 'Checking the title and available formats.';
  try {
    source = await request('inspectReview');
    document.body.dataset.state = 'ready';
    el('name').textContent = source.title;
    if (source.kind === 'video') {
      setKind(draftKind === 'STREAM' ? 'Stream' : 'Video', 'video');
      el('state').textContent = 'Choose the version to save.';
      facts([['Length', duration(source.duration)]]);
      const choices = [
        choice('Best available', 'best', true),
        ...source.qualities.map((q) => choice(q.label, q.value, false)),
      ];
      if (source.hasAudio) choices.push(choice('Audio only · MP3', 'audio', false));
      el('quality').replaceChildren(...choices);
      el('quality-label').hidden = false;
    } else {
      const audio = /^audio\//i.test(source.contentType || '');
      const video = /^video\//i.test(source.contentType || '');
      setKind(audio ? 'Audio file' : video ? 'Video file' : 'File', audio ? 'audio' : video ? 'video' : 'file');
      el('state').textContent = 'Saved as the original file.';
      facts([
        ['Size', source.size ? bytes(source.size) : ''],
        ['Type', source.contentType],
        ['Saved as', source.filename !== source.title ? source.filename : ''],
      ]);
    }
  } catch (err) {
    document.body.dataset.state = 'failed';
    el('name').textContent = 'Preview unavailable';
    el('state').textContent = err.message;
    el('retry').hidden = false;
    el('start').querySelector('span').textContent = 'Add anyway';
  } finally {
    el('reading').hidden = true;
    el('start').disabled = false;
    void fit();
  }
}
el('cancel').onclick = () => window.close();
el('retry').onclick = inspect;
el('start').onclick = async () => {
  el('start').disabled = true;
  try {
    await request('queueReview', {
      video: source?.kind === 'video',
      name: source?.filename,
      quality: source?.kind === 'video' ? selected() : undefined,
    });
    window.close();
  } catch (err) {
    document.body.dataset.state = 'failed';
    el('state').textContent = err.message;
    el('start').disabled = false;
  }
};
addEventListener('keydown', (e) => {
  if (e.key === 'Escape') window.close();
});
void describeDraft();
void inspect();
