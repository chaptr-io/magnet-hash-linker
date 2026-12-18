import {
  getApi,
  loadSettings,
  getCategoryForHost,
  getClientLabel,
  REMOTE_CLIENTS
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

async function setupContextMenu() {
  if (!api.contextMenus) return;
  try {
    const settings = await loadSettings();
    const title = settings.activeClient === 'local'
      ? 'Send to Torrent Client'
      : `Send to ${getClientLabel(settings.activeClient)}`;

    api.contextMenus.removeAll(() => {
      api.contextMenus.create({
        id: CONTEXT_MENU_ID,
        title,
        contexts: ['link']
      });
    });
  } catch (err) {
    console.warn('[Magnet Hash Linker] Failed to register context menu:', err);
  }
}

function base64ToUint8Array(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function extractFilenameFromUrl(rawUrl) {
  try {
    const pathname = new URL(rawUrl).pathname;
    const base = decodeURIComponent(pathname.split('/').pop() || '');
    if (base && base.toLowerCase().endsWith('.torrent')) {
      return base;
    }
  } catch {
    // ignore
  }
  return 'download.torrent';
}

function extractFilenameFromDisposition(header) {
  if (!header) return '';
  const utf8Match = header.match(/filename\*\s*=\s*UTF-8''([^;\r\n]+)/i);
  if (utf8Match) {
    try {
      return decodeURIComponent(utf8Match[1].trim());
    } catch {
      // fall through
    }
  }
  const match = header.match(/filename\s*=\s*"?([^";\r\n]+)"?/i);
  return match ? match[1].trim() : '';
}

async function notifyTabToast(tabId, message, toastType = 'info') {
  if (!tabId || !api.tabs?.sendMessage) return;
  try {
    await api.tabs.sendMessage(tabId, {
      type: 'SHOW_TOAST',
      message,
      toastType
    });
  } catch {
    // Content script may not be injected on this tab
  }
}

async function sendTorrentUrlToClient(torrentUrl, hostname, settings) {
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
  try {
    const res = await fetch(torrentUrl, { credentials: 'include' });
    if (res.ok) {
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (!contentType.includes('text/html')) {
        const buffer = await res.arrayBuffer();
        if (buffer.byteLength > 0) {
          const dispName = extractFilenameFromDisposition(res.headers.get('content-disposition'));
          const filename = dispName || extractFilenameFromUrl(torrentUrl);
          return await adapter.addTorrentFile(
            new Uint8Array(buffer),
            filename,
            clientConfig,
            { addPaused: settings.addPaused }
          );
        }
      }
    }
  } catch {
    // Fall back to letting qBittorrent download the URL directly
  }

  return await adapter.addMagnet(torrentUrl, clientConfig, { addPaused: settings.addPaused });
}

function getOriginPatterns(rawUrl) {
  try {
    const parsed = new URL((rawUrl || '').trim());
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return [`http://${parsed.host}/*`, `https://${parsed.host}/*`];
    }
  } catch {
    // invalid URL
  }
  return [];
}

async function syncContentScripts() {
  if (!api.scripting || !api.permissions) return;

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

  if (info.linkUrl.startsWith('magnet:')) {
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

api.permissions?.onAdded?.addListener(() => {
  syncContentScripts();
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
        message.magnetUri,
        clientConfig,
        { addPaused: settings.addPaused }
      );
      return { ok: true, message: result.message };
    } catch (err) {
      return { ok: false, error: err?.message || String(err) };
    }
  }

  if (message.type === 'SEND_TORRENT_FILE') {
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
    const response = await handleMessage(message, sender);
    sendResponse(response);
  })();
  return true; // keep message channel open for async response
});
