import {
  getApi,
  loadSettings,
  getCategoryForHost,
  getClientLabel,
  getOriginPatterns,
  extractFilenameFromDisposition,
  extractFilenameFromUrl,
  fetchWithTimeout,
  REMOTE_CLIENTS,
  MAX_TORRENT_BYTES
} from '../shared/defaults.js';
import * as qbittorrent from './clients/qbittorrent.js';
import * as transmission from './clients/transmission.js';
import * as deluge from './clients/deluge.js';

const CLIENTS = {
  qbittorrent,
  transmission,
  deluge
};

const CONTENT_SCRIPT_ID = 'magnet-hash-linker';
const CONTEXT_MENU_ID = 'mhl-send-link';
const api = getApi();

let contextMenuQueue = Promise.resolve();
let contentScriptQueue = Promise.resolve();

function isExtensionPageSender(sender) {
  if (sender?.id && api.runtime?.id && sender.id !== api.runtime.id) {
    return false;
  }
  try {
    const extOrigin = api.runtime.getURL('');
    return typeof sender?.url === 'string' && sender.url.startsWith(extOrigin);
  } catch {
    return false;
  }
}

function isLikelyBencodedTorrent(bytes) {
  // Valid .torrent files are bencoded dictionaries: start with 'd' (0x64) and end with 'e' (0x65)
  return bytes.byteLength >= 2 && bytes[0] === 0x64 && bytes[bytes.byteLength - 1] === 0x65;
}

function isHttpUrl(rawUrl) {
  try {
    const parsed = new URL((rawUrl || '').trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function setupContextMenu() {
  if (!api.contextMenus) return Promise.resolve();
  contextMenuQueue = contextMenuQueue.then(async () => {
    try {
      const settings = await loadSettings();
      const title = settings.activeClient === 'local'
        ? 'Send to Torrent Client'
        : `Send to ${getClientLabel(settings.activeClient)}`;

      await api.contextMenus.removeAll();
      await new Promise((resolve) => {
        api.contextMenus.create(
          {
            id: CONTEXT_MENU_ID,
            title,
            contexts: ['link']
          },
          () => {
            // Consume lastError in Chrome if any
            void api.runtime?.lastError;
            resolve();
          }
        );
      });
    } catch (err) {
      console.warn('[Magnet Hash Linker] Failed to register context menu:', err);
    }
  });
  return contextMenuQueue;
}

function base64ToUint8Array(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function flashBadge(toastType) {
  if (!api.action?.setBadgeText) return;
  if (toastType !== 'success' && toastType !== 'error') return;
  try {
    const text = toastType === 'success' ? 'OK' : 'ERR';
    const color = toastType === 'success' ? '#15803d' : '#b91c1c';
    await api.action.setBadgeBackgroundColor({ color });
    await api.action.setBadgeText({ text });
    setTimeout(() => {
      api.action.setBadgeText({ text: '' }).catch(() => {});
    }, 2500);
  } catch {
    // Ignore badge errors
  }
}

async function injectFallbackToast(tabId, message, toastType) {
  if (!tabId || !api.scripting?.executeScript) return false;
  try {
    await api.scripting.executeScript({
      target: { tabId },
      args: [message, toastType],
      func: (msg, type) => {
        let el = document.getElementById('mhl-toast');
        if (!el) {
          el = document.createElement('div');
          el.id = 'mhl-toast';
          el.setAttribute('role', 'status');
          el.setAttribute('aria-live', 'polite');
          document.documentElement.appendChild(el);
        }
        const bg = type === 'success' ? '#15803d' : type === 'error' ? '#b91c1c' : '#1e293b';
        Object.assign(el.style, {
          position: 'fixed',
          right: '20px',
          bottom: '20px',
          zIndex: '2147483647',
          maxWidth: '360px',
          padding: '10px 14px',
          borderRadius: '8px',
          fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
          fontSize: '13px',
          fontWeight: '500',
          color: '#f8fafc',
          background: bg,
          boxShadow: '0 10px 25px rgba(0, 0, 0, 0.25)',
          opacity: '1',
          pointerEvents: 'none',
          transition: 'opacity 0.2s ease'
        });
        el.textContent = msg;
        clearTimeout(el.__mhlTimer);
        el.__mhlTimer = setTimeout(() => {
          el.style.opacity = '0';
        }, 3500);
      }
    });
    return true;
  } catch {
    return false;
  }
}

async function notifyTabToast(tabId, message, toastType = 'info') {
  if (tabId && api.tabs?.sendMessage) {
    try {
      await api.tabs.sendMessage(tabId, {
        type: 'SHOW_TOAST',
        message,
        toastType
      });
      return;
    } catch {
      // Content script is not injected on this tab; fall back below
    }
  }

  const shown = await injectFallbackToast(tabId, message, toastType);
  if (!shown) {
    await flashBadge(toastType);
  }
}

async function sendTorrentUrlToClient(torrentUrl, hostname, settings) {
  if (!isHttpUrl(torrentUrl)) {
    throw new Error('Only http:// and https:// torrent links are supported.');
  }

  const clientName = settings.activeClient;
  if (clientName === 'local') {
    throw new Error('Switch active client to a remote client (qBittorrent, Transmission, or Deluge) to send .torrent files.');
  }

  const adapter = CLIENTS[clientName];
  if (!adapter) {
    throw new Error(`Unknown client: ${clientName}`);
  }

  const clientConfig = {
    ...settings.clients[clientName],
    category: getCategoryForHost(hostname, settings)
  };

  // Try fetching with browser cookies first (supports private trackers)
  let fetchError = null;
  try {
    const res = await fetchWithTimeout(torrentUrl, { credentials: 'include' });
    if (res.ok) {
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (contentType.includes('text/html')) {
        throw new Error('Link returned an HTML page instead of a .torrent file.');
      }
      const buffer = await res.arrayBuffer();
      if (buffer.byteLength > MAX_TORRENT_BYTES) {
        throw new Error('File exceeds the 10 MB .torrent size limit.');
      }
      const bytes = new Uint8Array(buffer);
      if (!isLikelyBencodedTorrent(bytes)) {
        throw new Error('Link did not return a valid .torrent file.');
      }
      const dispName = extractFilenameFromDisposition(res.headers.get('content-disposition'));
      const filename = dispName || extractFilenameFromUrl(torrentUrl);
      return await adapter.addTorrentFile(
        bytes,
        filename,
        clientConfig,
        { addPaused: settings.addPaused }
      );
    }
    fetchError = new Error(`Failed to download .torrent (HTTP ${res.status})`);
  } catch (err) {
    // Re-throw validation errors so we don't forward HTML/non-torrent URLs to the client
    if (
      err?.message?.includes('HTML page') ||
      err?.message?.includes('size limit') ||
      err?.message?.includes('valid .torrent')
    ) {
      throw err;
    }
    fetchError = err;
  }

  // Only fall back to letting the remote client download the URL directly if it looks like a .torrent URL
  const looksLikeTorrentUrl = new URL(torrentUrl).pathname.toLowerCase().endsWith('.torrent');
  if (!looksLikeTorrentUrl) {
    throw fetchError || new Error('Could not fetch .torrent file from link.');
  }

  return await adapter.addMagnet(torrentUrl, clientConfig, { addPaused: settings.addPaused });
}

function syncContentScripts() {
  if (!api.scripting || !api.permissions) return Promise.resolve();

  contentScriptQueue = contentScriptQueue.then(async () => {
    try {
      const [{ origins = [] }, settings] = await Promise.all([
        api.permissions.getAll(),
        loadSettings()
      ]);

      const clientOrigins = new Set();
      for (const clientName of REMOTE_CLIENTS) {
        for (const pattern of getOriginPatterns(settings?.clients?.[clientName]?.url)) {
          clientOrigins.add(pattern);
        }
      }
      const matches = origins.filter(
        (origin) => /^(\*|https?):\/\//i.test(origin) && !clientOrigins.has(origin)
      );

      try {
        await api.scripting.unregisterContentScripts({ ids: [CONTENT_SCRIPT_ID] });
      } catch {
        // Ignore if not yet registered
      }

      if (matches.length > 0) {
        const scriptDef = {
          id: CONTENT_SCRIPT_ID,
          matches,
          js: ['src/content/content.js'],
          css: ['src/content/content.css'],
          runAt: 'document_idle',
          persistAcrossSessions: true
        };
        if (clientOrigins.size > 0) {
          scriptDef.excludeMatches = [...clientOrigins];
        }
        await api.scripting.registerContentScripts([scriptDef]);
      }
    } catch (err) {
      console.warn('[Magnet Hash Linker] Failed to sync content scripts:', err);
    }
  });
  return contentScriptQueue;
}

api.runtime.onInstalled?.addListener(() => {
  syncContentScripts();
  setupContextMenu();
});

api.runtime.onStartup?.addListener(() => {
  syncContentScripts();
  setupContextMenu();
});

api.contextMenus?.onClicked?.addListener(async (info, tab) => {
  if (info.menuItemId !== CONTEXT_MENU_ID || !info.linkUrl) return;

  const settings = await loadSettings();
  const hostname = tab?.url
    ? (() => { try { return new URL(tab.url).hostname; } catch { return ''; } })()
    : '';

  const clientLabel = getClientLabel(settings.activeClient);

  if (/^magnet:\?/i.test(info.linkUrl)) {
    if (settings.activeClient === 'local') {
      await notifyTabToast(tab?.id, 'Active client is set to local — switch to a remote client in Settings.', 'error');
      return;
    }
    const adapter = CLIENTS[settings.activeClient];
    if (!adapter) return;
    await notifyTabToast(tab?.id, `Sending to ${clientLabel}...`, 'info');
    try {
      const clientConfig = {
        ...settings.clients[settings.activeClient],
        category: getCategoryForHost(hostname, settings)
      };
      const result = await adapter.addMagnet(info.linkUrl, clientConfig, { addPaused: settings.addPaused });
      await notifyTabToast(tab?.id, result.message || `Sent to ${clientLabel}`, 'success');
    } catch (err) {
      await notifyTabToast(tab?.id, err?.message || 'Failed to send magnet', 'error');
    }
    return;
  }

  await notifyTabToast(tab?.id, `Sending .torrent to ${clientLabel}...`, 'info');
  try {
    const result = await sendTorrentUrlToClient(info.linkUrl, hostname, settings);
    await notifyTabToast(tab?.id, result.message || `Sent to ${clientLabel}`, 'success');
  } catch (err) {
    await notifyTabToast(tab?.id, err?.message || 'Failed to send .torrent', 'error');
  }
});

async function injectIntoMatchingTabs(addedOrigins = []) {
  if (!api.scripting || !api.tabs?.query || !Array.isArray(addedOrigins) || addedOrigins.length === 0) {
    return;
  }
  try {
    const settings = await loadSettings();
    if (!settings.enabled) return;

    const clientOrigins = new Set();
    for (const clientName of REMOTE_CLIENTS) {
      for (const pattern of getOriginPatterns(settings?.clients?.[clientName]?.url)) {
        clientOrigins.add(pattern);
      }
    }
    const targetOrigins = addedOrigins.filter(
      (origin) => /^(\*|https?):\/\//i.test(origin) && !clientOrigins.has(origin)
    );
    if (targetOrigins.length === 0) return;

    const tabs = await api.tabs.query({ url: targetOrigins });
    for (const tab of tabs) {
      if (tab?.id == null) continue;
      const tabOrigins = tab.url ? getOriginPatterns(tab.url) : [];
      if (tabOrigins.some((origin) => clientOrigins.has(origin))) continue;

      try {
        await api.scripting.insertCSS({
          target: { tabId: tab.id },
          files: ['src/content/content.css']
        });
        await api.scripting.executeScript({
          target: { tabId: tab.id },
          files: ['src/content/content.js']
        });
      } catch {
        // Ignore injection errors on restricted pages
      }
      try {
        await api.tabs.sendMessage(tab.id, { type: 'REACTIVATE' });
      } catch {
        // Ignore if not previously injected
      }
    }
  } catch {
    // Ignore tab query / injection errors
  }
}

api.permissions?.onAdded?.addListener((permissions) => {
  syncContentScripts();
  injectIntoMatchingTabs(permissions?.origins);
});

api.permissions?.onRemoved?.addListener(() => {
  syncContentScripts();
});

api.storage?.onChanged?.addListener((changes, area) => {
  if (area === 'local' && changes.settings) {
    syncContentScripts();
    setupContextMenu();
  }
});

function resolveHostname(message, sender) {
  if (message.hostname) return message.hostname;
  if (sender?.tab?.url) {
    try {
      return new URL(sender.tab.url).hostname;
    } catch {
      return '';
    }
  }
  return '';
}

async function handleMessage(message, sender) {
  if (!message || !message.type) return;

  if (message.type === 'SEND_MAGNET') {
    if (typeof message.magnetUri !== 'string' || !/^magnet:\?/i.test(message.magnetUri.trim())) {
      return { ok: false, error: 'Invalid magnet URI.' };
    }

    const settings = await loadSettings();
    const clientName = settings.activeClient;

    if (clientName === 'local') {
      return { ok: true, local: true, message: 'Opening in local BitTorrent client' };
    }

    const adapter = CLIENTS[clientName];
    if (!adapter) {
      return { ok: false, error: `Unknown client: ${clientName}` };
    }

    try {
      const hostname = resolveHostname(message, sender);
      const clientConfig = {
        ...settings.clients[clientName],
        category: getCategoryForHost(hostname, settings)
      };
      const result = await adapter.addMagnet(
        message.magnetUri.trim(),
        clientConfig,
        { addPaused: settings.addPaused }
      );
      return { ok: true, message: result.message };
    } catch (err) {
      return { ok: false, error: err?.message || String(err) };
    }
  }

  if (message.type === 'SEND_TORRENT_FILE') {
    if (typeof message.dataBase64 !== 'string' || message.dataBase64.length === 0) {
      return { ok: false, error: 'Missing .torrent file data.' };
    }

    const settings = await loadSettings();
    const clientName = settings.activeClient;

    if (clientName === 'local') {
      return {
        ok: false,
        error: 'Switch active client to a remote client (qBittorrent, Transmission, or Deluge) to send .torrent files.'
      };
    }

    const adapter = CLIENTS[clientName];
    if (!adapter) {
      return { ok: false, error: `Unknown client: ${clientName}` };
    }

    try {
      const hostname = resolveHostname(message, sender);
      const clientConfig = {
        ...settings.clients[clientName],
        category: getCategoryForHost(hostname, settings)
      };
      const bytes = base64ToUint8Array(message.dataBase64);
      if (bytes.byteLength > MAX_TORRENT_BYTES) {
        return { ok: false, error: 'File exceeds the 10 MB .torrent size limit.' };
      }
      if (!isLikelyBencodedTorrent(bytes)) {
        return { ok: false, error: 'Downloaded file is not a valid .torrent file.' };
      }
      const result = await adapter.addTorrentFile(
        bytes,
        message.filename || extractFilenameFromUrl(message.torrentUrl),
        clientConfig,
        { addPaused: settings.addPaused }
      );
      return { ok: true, message: result.message };
    } catch (err) {
      return { ok: false, error: err?.message || String(err) };
    }
  }

  if (message.type === 'SEND_TORRENT_URL') {
    const settings = await loadSettings();
    try {
      const hostname = resolveHostname(message, sender);
      const result = await sendTorrentUrlToClient(message.torrentUrl, hostname, settings);
      return { ok: true, message: result.message };
    } catch (err) {
      return { ok: false, error: err?.message || String(err) };
    }
  }

  if (message.type === 'TEST_CLIENT') {
    if (!isExtensionPageSender(sender)) {
      return { ok: false, error: 'Unauthorized request sender.' };
    }

    const adapter = CLIENTS[message.clientName];
    if (!adapter) {
      return { ok: false, error: `Unknown client: ${message.clientName}` };
    }

    try {
      const result = await adapter.testConnection(message.config);
      return { ok: true, message: result.message };
    } catch (err) {
      return { ok: false, error: err?.message || String(err) };
    }
  }
}

api.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    try {
      const response = await handleMessage(message, sender);
      sendResponse(response);
    } catch (err) {
      sendResponse({ ok: false, error: err?.message || String(err) });
    }
  })();
  return true; // keep message channel open for async response
});
