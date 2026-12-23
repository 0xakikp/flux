(() => {
  let capture = false;
  let showPlayer = true;
  let current;
  let host;
  let button;
  let frame;
  let point;
  let pending = false;
  let reset;
  const videos = document.getElementsByTagName('video');

  chrome.storage.local.get(['captureFileLinks', 'showPlayerButton']).then((s) => {
    capture = !!s.captureFileLinks;
    showPlayer = s.showPlayerButton !== false;
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.captureFileLinks) capture = !!changes.captureFileLinks.newValue;
    if (changes.showPlayerButton) {
      showPlayer = changes.showPlayerButton.newValue !== false;
      position();
    }
  });

  function mount() {
    host = document.createElement('div');
    host.style.cssText =
      'all:initial!important;position:fixed!important;z-index:2147483646!important;display:none!important;';
    const root = host.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    style.textContent =
      'button{background:#111015;color:#fff;border:1px solid #79717f;border-radius:6px;padding:6px 10px;font:600 12px/16px system-ui;cursor:pointer;box-shadow:0 2px 8px #0006}button:focus-visible{outline:2px solid #c1acff}button:disabled{cursor:wait}';
    button = document.createElement('button');
    button.type = 'button';
    button.textContent = '↓ Download with Kelex';
    root.append(style, button);
    document.documentElement.append(host);
    button.addEventListener('click', async (e) => {
      if (!e.isTrusted || !current || pending) return;
      e.stopPropagation();
      pending = button.disabled = true;
      clearTimeout(reset);
      button.textContent = 'Adding…';
      try {
        const response = await chrome.runtime.sendMessage({
          action: 'playerDownload',
          url: current.currentSrc || current.src,
        });
        if (!response?.success) throw new Error(response?.error || 'Open Kelex and try again.');
        button.textContent = response.review ? 'Choose quality in Kelex' : response.duplicate ? 'Already queued' : 'Queued in Kelex';
      } catch (err) {
        button.textContent = 'Could not add · Retry';
        button.title = err.message;
      } finally {
        pending = button.disabled = false;
        reset = setTimeout(() => {
          button.textContent = '↓ Download with Kelex';
          button.title = '';
        }, 3000);
      }
    });
  }

  function position() {
    frame = 0;
    if (!pending) {
      current =
        showPlayer &&
        point &&
        Array.from(videos).find((v) => {
          if (v.mediaKeys) return false;
          const box = v.getBoundingClientRect();
          return (
            box.width >= 180 &&
            box.height >= 96 &&
            point.x >= box.left &&
            point.x < box.right &&
            point.y >= box.top &&
            point.y < box.bottom
          );
        });
    }
    if (!current || !current.isConnected) {
      host?.style.setProperty('display', 'none', 'important');
      return;
    }
    if (!host) mount();
    const box = current.getBoundingClientRect();
    host.style.setProperty('top', Math.max(4, box.top + 7) + 'px', 'important');
    host.style.setProperty('right', Math.max(4, innerWidth - box.right + 7) + 'px', 'important');
    host.style.setProperty('display', 'block', 'important');
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(position);
  }
  document.addEventListener(
    'pointermove',
    (e) => {
      if (!videos.length && !current) return;
      point = { x: e.clientX, y: e.clientY };
      schedule();
    },
    { passive: true },
  );
  document.addEventListener(
    'pointerout',
    (e) => {
      if (!e.relatedTarget) {
        point = null;
        schedule();
      }
    },
    { passive: true },
  );
  document.addEventListener('focusin', (e) => {
    if (e.target instanceof HTMLVideoElement) {
      const b = e.target.getBoundingClientRect();
      point = { x: b.left + b.width / 2, y: b.top + b.height / 2 };
      schedule();
    }
  });
  window.addEventListener('scroll', schedule, { capture: true, passive: true });
  window.addEventListener('resize', schedule);

  document.addEventListener('click', async (e) => {
    if (
      !capture ||
      !e.isTrusted ||
      !e.cancelable ||
      e.defaultPrevented ||
      e.button !== 0 ||
      e.ctrlKey ||
      e.metaKey ||
      e.shiftKey ||
      e.altKey
    )
      return;
    const link = e.composedPath().find((el) => el instanceof HTMLAnchorElement);
    if (
      !link ||
      !/^https?:\/\//i.test(link.href) ||
      (!link.hasAttribute('download') && !fileLink(link.href))
    )
      return;
    const fallback = document.createElement('a');
    fallback.href = link.href;
    for (const attr of ['download', 'target', 'rel', 'referrerpolicy']) {
      if (link.hasAttribute(attr)) fallback.setAttribute(attr, link.getAttribute(attr));
    }
    e.preventDefault();
    try {
      const response = await chrome.runtime.sendMessage({
        action: 'fileClick',
        url: link.href,
        filename: link.download || undefined,
      });
      if (!response?.success) throw new Error('Desktop unavailable');
    } catch {
      // Replay only this user-initiated link; a synthetic click cannot be captured again.
      fallback.hidden = true;
      document.documentElement.append(fallback);
      fallback.click();
      fallback.remove();
    }
  });
})();
