(() => {
  let capture = false;
  let showPlayer = true;
  let current;
  let host;
  let button;
  let label;
  let frame;
  let point;
  let pending = false;
  let reset;
  const videos = document.getElementsByTagName('video');

  // The two settings come from the service worker, now and when they change: this script runs in
  // the page's renderer, which may not read chrome.storage.local (the pairing token is there).
  function follow(settings) {
    if (!settings) return;
    capture = !!settings.captureFileLinks;
    const show = settings.showPlayerButton !== false;
    if (show !== showPlayer) {
      showPlayer = show;
      position();
    }
  }
  chrome.runtime.sendMessage({ action: 'captureSettings' }).then(follow, () => {
    /* The service worker is starting; a change still arrives below. */
  });
  chrome.runtime.onMessage.addListener((message, sender) => {
    if (sender.id === chrome.runtime.id && message?.action === 'captureSettings') follow(message.settings);
  });

  function mount() {
    host = document.createElement('div');
    host.style.cssText =
      'all:initial!important;position:fixed!important;z-index:2147483646!important;display:none!important;';
    const root = host.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    // Drawn over video, so the same in every theme (the app's --on-media): a dark pill, white text.
    style.textContent =
      ':host{--pill-bg:rgb(10 10 12 / 0.84);--pill-hover:rgb(28 28 32 / 0.92);--pill-edge:rgb(255 255 255 / 0.16);--on-media:#ffffff}' +
      'button{display:inline-flex;align-items:center;gap:6px;height:30px;padding:0 13px 0 10px;border:0;border-radius:999px;' +
      'background:var(--pill-bg);color:var(--on-media);box-shadow:inset 0 0 0 1px var(--pill-edge),0 4px 14px rgb(0 0 0 / 0.35);' +
      'font:500 12.5px/1 -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;letter-spacing:-0.005em;cursor:pointer;' +
      '-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}' +
      'button:hover{background:var(--pill-hover)}button:focus-visible{outline:2px solid var(--on-media);outline-offset:2px}' +
      'button:disabled{cursor:wait}svg{width:15px;height:15px;flex:none;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}';
    button = document.createElement('button');
    button.type = 'button';
    label = document.createElement('span');
    const glyph = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    glyph.setAttribute('viewBox', '0 0 20 20');
    glyph.setAttribute('aria-hidden', 'true');
    const arrow = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    arrow.setAttribute('d', 'M10 3.5v9m-4-3.5 4 4 4-4M4 16.5h12');
    glyph.append(arrow);
    button.append(glyph, label);
    label.textContent = 'Download with FLUX';
    root.append(style, button);
    document.documentElement.append(host);
    button.addEventListener('click', async (e) => {
      if (!e.isTrusted || !current || pending) return;
      e.stopPropagation();
      pending = button.disabled = true;
      clearTimeout(reset);
      label.textContent = 'Adding…';
      try {
        const response = await chrome.runtime.sendMessage({
          action: 'playerDownload',
          url: current.currentSrc || current.src,
        });
        if (!response?.success) throw new Error(response?.error || 'Open FLUX and try again.');
        label.textContent = response.review ? 'Choose a version in FLUX' : response.duplicate ? 'Already in FLUX' : 'Added to FLUX';
      } catch (err) {
        label.textContent = 'Could not add · Retry';
        button.title = err.message;
      } finally {
        pending = button.disabled = false;
        reset = setTimeout(() => {
          label.textContent = 'Download with FLUX';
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
        // The browser ignores another origin's download name, and so does FLUX.
        filename: (link.origin === location.origin && link.download) || undefined,
      });
      // Added, or declined by FLUX in its own words (the service worker shows them): either way the
      // browser does not download it. Only a FLUX that is not there hands the click back.
      if (!response?.success && !response?.refused) throw new Error('Desktop unavailable');
    } catch {
      // Replay only this user-initiated link; a synthetic click cannot be captured again.
      fallback.hidden = true;
      document.documentElement.append(fallback);
      fallback.click();
      fallback.remove();
    }
  });
})();
