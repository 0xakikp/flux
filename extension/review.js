const el = (id) => document.getElementById(id);
let source;
async function request(action, options = {}) {
  const response = await chrome.runtime.sendMessage({ action, ...options });
  if (!response || response.error) throw new Error(response?.error || 'Open Kelex and try again.');
  return response.data;
}
async function inspect() {
  source = null;
  el('quality-label').hidden = el('retry').hidden = true;
  el('start').disabled = true;
  el('name').textContent = 'Reading source…';
  el('state').textContent = 'Checking the title and available formats.';
  try {
    source = await request('inspectReview');
    el('name').textContent = source.title;
    el('state').textContent = source.kind === 'video' ? 'Choose the version to save.' : 'Original file';
    if (source.kind === 'video') {
      const choices = [
        new Option('Best available', 'best'),
        ...source.qualities.map((q) => new Option(q.label, q.value)),
      ];
      if (source.hasAudio) choices.push(new Option('Audio only · MP3', 'audio'));
      el('quality').replaceChildren(...choices);
      el('quality-label').hidden = false;
    }
  } catch (err) {
    el('name').textContent = 'Preview unavailable';
    el('state').textContent = err.message;
    el('retry').hidden = false;
  } finally {
    el('start').disabled = false;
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
      quality: source?.kind === 'video' ? el('quality').value : undefined,
    });
    window.close();
  } catch (err) {
    el('state').textContent = err.message;
    el('start').disabled = false;
  }
};
void inspect();
