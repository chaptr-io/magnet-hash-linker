(() => {
  if (window.__mhlInjected) return;
  window.__mhlInjected = true;

  const api = globalThis.browser ?? globalThis.chrome;

  const DEFAULT_TRACKERS = [
    'udp://tracker.opentrackr.org:1337/announce',
    'udp://open.stealth.si:80/announce',
    'udp://tracker.torrent.eu.org:451/announce',
    'udp://exodus.desync.com:6969/announce',
    'udp://tracker.moeking.me:6969/announce'
  ];

  const SKIP_TAGS = new Set([
    'A', 'BUTTON', 'SCRIPT', 'STYLE', 'NOSCRIPT',
    'TEXTAREA', 'INPUT', 'SELECT', 'OPTION', 'SVG', 'CANVAS'
  ]);

  // Matches either a plain-text magnet URI or a standalone 40-char hex SHA-1 infohash
  const HASH_REGEX = /(magnet:\?xt=urn:btih:[a-zA-Z0-9]{32,40}[^\s"'<>]*)|(?<![a-fA-F0-9])([a-fA-F0-9]{40})(?![a-fA-F0-9])/gi;

  let currentSettings = null;
  let observer = null;
  let toastTimer = null;
  let audioCtx = null;

  function getAudioContext() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      if (!audioCtx || audioCtx.state === 'closed') {
        audioCtx = new AudioCtx();
      }
      if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }
      return audioCtx;
    } catch {
      return null;
    }
  }

  function playSound(type) {
    try {
      const ctx = getAudioContext();
      if (!ctx) return;

      const now = ctx.currentTime;

      if (type === 'success') {
        // Pleasant ascending two-note chime (C5 -> G5)
        const notes = [
          { freq: 523.25, start: 0, duration: 0.14 },
          { freq: 783.99, start: 0.09, duration: 0.28 }
        ];
        for (const note of notes) {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(note.freq, now + note.start);

          gain.gain.setValueAtTime(0.0001, now + note.start);
          gain.gain.linearRampToValueAtTime(0.18, now + note.start + 0.015);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + note.start + note.duration);

          osc.connect(gain);
          gain.connect(ctx.destination);

          osc.start(now + note.start);
          osc.stop(now + note.start + note.duration + 0.02);
        }
      } else if (type === 'error') {
        // Distinct low descending two-tone error sound (A3 -> E3)
        const notes = [
          { freq: 220, start: 0, duration: 0.14 },
          { freq: 165, start: 0.13, duration: 0.24 }
        ];
        for (const note of notes) {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(note.freq, now + note.start);

          gain.gain.setValueAtTime(0.0001, now + note.start);
          gain.gain.linearRampToValueAtTime(0.2, now + note.start + 0.015);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + note.start + note.duration);

          osc.connect(gain);
          gain.connect(ctx.destination);

          osc.start(now + note.start);
          osc.stop(now + note.start + note.duration + 0.02);
        }
      }
    } catch {
      // Ignore audio playback errors
    }
  }

  const CLIENT_LABELS = {
    qbittorrent: 'qBittorrent',
    transmission: 'Transmission',
    deluge: 'Deluge',
    local: 'Local BitTorrent Client'
  };

  function getClientLabel(clientName) {
    return CLIENT_LABELS[clientName] || clientName || 'torrent client';
  }

  function isClientWebUi(settings) {
    const clients = settings?.clients || {};
    for (const clientCfg of Object.values(clients)) {
      const rawUrl = clientCfg?.url;
      if (!rawUrl) continue;
      try {
        if (new URL(rawUrl.trim()).origin === window.location.origin) {
          return true;
        }
      } catch {
        // ignore invalid URL
      }
    }
    return false;
  }

  function isActiveForPage(settings) {
    return Boolean(settings?.enabled) && !isClientWebUi(settings);
  }

  function buildMagnetUri(matchText, trackers) {
    const trimmed = matchText.trim();
    if (/^magnet:\?/i.test(trimmed)) {
      return trimmed;
    }

    const params = new URLSearchParams();
    const title = (document.title || '').trim();
    if (title) {
      params.append('dn', title);
    }
    for (const tr of trackers || []) {
      const clean = tr.trim();
      if (clean) params.append('tr', clean);
    }
    const query = params.toString();
    return `magnet:?xt=urn:btih:${trimmed.toLowerCase()}${query ? `&${query}` : ''}`;
  }

  function showToast(message, type = 'info') {
    let el = document.getElementById('mhl-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'mhl-toast';
      document.documentElement.appendChild(el);
    }

    el.textContent = message;
    el.className = `mhl-toast mhl-toast-${type} mhl-toast-visible`;

    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.classList.remove('mhl-toast-visible');
    }, 3500);
  }

  async function handleMagnetClick(event, magnetUri) {
    if (!currentSettings || currentSettings.activeClient === 'local') {
      // Let the browser open the magnet: URI in the OS-registered local client
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    // Unlock audio context during the user click gesture
    getAudioContext();
    showToast(`Sending to ${getClientLabel(currentSettings.activeClient)}...`, 'info');

    try {
      const response = await api.runtime.sendMessage({
        type: 'SEND_MAGNET',
        magnetUri,
        hostname: window.location.hostname
      });

      if (response?.ok) {
        playSound('success');
        showToast(response.message || 'Magnet sent!', 'success');
      } else {
        playSound('error');
        showToast(response?.error || 'Failed to send magnet', 'error');
      }
    } catch (err) {
      playSound('error');
      showToast(err?.message || 'Extension communication error', 'error');
    }
  }

  function shouldSkipNode(node) {
    let parent = node.parentElement;
    while (parent) {
      if (SKIP_TAGS.has(parent.tagName)) return true;
      if (parent.isContentEditable) return true;
      if (parent.dataset && parent.dataset.mhlProcessed === 'true') return true;
      parent = parent.parentElement;
    }
    return false;
  }

  function linkifyTextNode(textNode) {
    const text = textNode.nodeValue;
    if (!text || text.length < 40) return;

    HASH_REGEX.lastIndex = 0;
    if (!HASH_REGEX.test(text)) return;
    HASH_REGEX.lastIndex = 0;

    const fragment = document.createDocumentFragment();
    let lastIndex = 0;
    let match;

    while ((match = HASH_REGEX.exec(text)) !== null) {
      const fullMatch = match[0];
      const start = match.index;

      if (start > lastIndex) {
        fragment.appendChild(document.createTextNode(text.slice(lastIndex, start)));
      }

      const magnetUri = buildMagnetUri(fullMatch, currentSettings?.trackers ?? DEFAULT_TRACKERS);
      const link = document.createElement('a');
      link.href = magnetUri;
      link.className = 'mhl-magnet-link';
      link.dataset.mhlProcessed = 'true';
      link.title = currentSettings?.activeClient === 'local'
        ? 'Open in local BitTorrent client'
        : `Send to ${getClientLabel(currentSettings?.activeClient)}`;

      const badge = document.createElement('span');
      badge.className = 'mhl-badge';
      badge.textContent = '🧲';
      link.appendChild(badge);
      link.appendChild(document.createTextNode(fullMatch));

      link.addEventListener('click', (e) => handleMagnetClick(e, magnetUri));
      fragment.appendChild(link);

      lastIndex = start + fullMatch.length;
    }

    if (lastIndex < text.length) {
      fragment.appendChild(document.createTextNode(text.slice(lastIndex)));
    }

    textNode.parentNode.replaceChild(fragment, textNode);
  }

  function scanRoot(root) {
    if (!root) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue || node.nodeValue.length < 40) {
          return NodeFilter.FILTER_REJECT;
        }
        if (shouldSkipNode(node)) {
          return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      }
    });

    const nodes = [];
    let current;
    while ((current = walker.nextNode())) {
      nodes.push(current);
    }

    for (const node of nodes) {
      linkifyTextNode(node);
    }
  }

  function startObserver() {
    if (observer || !document.body) return;
    observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        for (const added of mutation.addedNodes) {
          if (added.nodeType === Node.TEXT_NODE) {
            if (!shouldSkipNode(added)) linkifyTextNode(added);
          } else if (added.nodeType === Node.ELEMENT_NODE) {
            if (added.id === 'mhl-toast') continue;
            scanRoot(added);
          }
        }
      }
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true
    });
  }

  function stopObserver() {
    if (observer) {
      observer.disconnect();
      observer = null;
    }
  }

  function isTorrentLink(href) {
    if (!href) return false;
    try {
      const url = new URL(href, window.location.href);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
      return url.pathname.toLowerCase().endsWith('.torrent');
    } catch {
      return false;
    }
  }

  function arrayBufferToBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    return btoa(binary);
  }

  function extractFilename(res, torrentUrl) {
    const disp = res.headers.get('content-disposition') || '';
    const utf8Match = disp.match(/filename\*\s*=\s*UTF-8''([^;\r\n]+)/i);
    if (utf8Match) {
      try {
        return decodeURIComponent(utf8Match[1].trim());
      } catch {
        // fall through
      }
    }
    const match = disp.match(/filename\s*=\s*"?([^";\r\n]+)"?/i);
    if (match) return match[1].trim();

    try {
      const base = decodeURIComponent(new URL(torrentUrl, window.location.href).pathname.split('/').pop() || '');
      if (base) return base;
    } catch {
      // ignore
    }
    return 'download.torrent';
  }

  async function handleTorrentClick(event, torrentUrl) {
    if (!currentSettings || currentSettings.activeClient === 'local') {
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    getAudioContext();
    showToast(`Sending .torrent to ${getClientLabel(currentSettings.activeClient)}...`, 'info');

    try {
      let response;
      try {
        const res = await fetch(torrentUrl, { credentials: 'include' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const contentType = (res.headers.get('content-type') || '').toLowerCase();
        if (contentType.includes('text/html')) {
          throw new Error('Link returned an HTML page instead of a .torrent file');
        }
        const buffer = await res.arrayBuffer();
        const dataBase64 = arrayBufferToBase64(buffer);
        const filename = extractFilename(res, torrentUrl);
        response = await api.runtime.sendMessage({
          type: 'SEND_TORRENT_FILE',
          dataBase64,
          filename,
          torrentUrl,
          hostname: window.location.hostname
        });
      } catch {
        // Cross-origin or fetch error: let service worker fetch or forward URL to qBittorrent
        response = await api.runtime.sendMessage({
          type: 'SEND_TORRENT_URL',
          torrentUrl,
          hostname: window.location.hostname
        });
      }

      if (response?.ok) {
        playSound('success');
        showToast(response.message || 'Torrent sent!', 'success');
      } else {
        playSound('error');
        showToast(response?.error || 'Failed to send .torrent', 'error');
      }
    } catch (err) {
      playSound('error');
      showToast(err?.message || 'Extension communication error', 'error');
    }
  }

  // Also intercept existing magnet: and .torrent links on active pages when using a remote client
  document.addEventListener('click', (event) => {
    if (!isActiveForPage(currentSettings)) return;
    if (currentSettings.activeClient === 'local') return;

    const anchor = event.target?.closest?.('a[href]');
    if (!anchor || anchor.dataset.mhlProcessed === 'true') return;

    const href = anchor.href;
    if (href.startsWith('magnet:')) {
      handleMagnetClick(event, href);
      return;
    }

    if (currentSettings.interceptTorrentLinks !== false && isTorrentLink(href)) {
      handleTorrentClick(event, href);
    }
  }, true);

  api.runtime.onMessage?.addListener((message) => {
    if (message?.type === 'SHOW_TOAST') {
      if (message.toastType === 'success' || message.toastType === 'error') {
        playSound(message.toastType);
      }
      showToast(message.message, message.toastType || 'info');
    }
  });

  async function init() {
    const data = await api.storage.local.get('settings');
    currentSettings = data?.settings ?? {
      enabled: true,
      activeClient: 'qbittorrent',
      trackers: DEFAULT_TRACKERS
    };

    if (isActiveForPage(currentSettings)) {
      scanRoot(document.body);
      startObserver();
    } else {
      stopObserver();
    }
  }

  api.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.settings) {
      currentSettings = changes.settings.newValue;
      if (isActiveForPage(currentSettings)) {
        scanRoot(document.body);
        startObserver();
      } else {
        stopObserver();
      }
    }
  });

  init();
})();
