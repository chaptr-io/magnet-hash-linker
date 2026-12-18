export const DEFAULT_TRACKERS = [
  'udp://tracker.opentrackr.org:1337/announce',
  'udp://open.stealth.si:80/announce',
  'udp://tracker.torrent.eu.org:451/announce',
  'udp://exodus.desync.com:6969/announce',
  'udp://tracker.moeking.me:6969/announce'
];

export const REMOTE_CLIENTS = ['qbittorrent', 'transmission', 'deluge'];
export const VALID_CLIENTS = [...REMOTE_CLIENTS, 'local'];

export const CLIENT_LABELS = {
  qbittorrent: 'qBittorrent',
  transmission: 'Transmission',
  deluge: 'Deluge',
  local: 'Local BitTorrent Client'
};

export const DEFAULT_SETTINGS = {
  enabled: true,
  activeClient: 'qbittorrent', // 'local' | 'qbittorrent' | 'transmission' | 'deluge'
  trackers: DEFAULT_TRACKERS,
  addPaused: false,
  interceptTorrentLinks: true,
  domainCategories: {},
  clients: {
    qbittorrent: {
      url: 'http://localhost:8080',
      username: '',
      password: '',
      category: '',
      savePath: ''
    },
    transmission: {
      url: 'http://localhost:9091/transmission/rpc',
      username: '',
      password: '',
      category: '',
      savePath: ''
    },
    deluge: {
      url: 'http://localhost:8112/json',
      password: '',
      category: '',
      savePath: ''
    }
  }
};

export const DEFAULT_FETCH_TIMEOUT_MS = 15000;
export const MAX_TORRENT_BYTES = 10 * 1024 * 1024; // 10 MiB

export function getApi() {
  return globalThis.browser ?? globalThis.chrome;
}

export function getOriginPattern(rawUrl) {
  try {
    const parsed = new URL((rawUrl || '').trim());
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      // Omit port for cross-browser match pattern compatibility (Firefox forbids ports)
      return `${parsed.protocol}//${parsed.hostname}/*`;
    }
  } catch {
    // invalid URL
  }
  return '';
}

export function getOriginPatterns(rawUrl) {
  const pattern = getOriginPattern(rawUrl);
  return pattern ? [pattern] : [];
}

export function validateHttpUrl(rawUrl, label = 'URL') {
  const trimmed = (rawUrl || '').trim().replace(/\/+$/, '');
  if (!trimmed) {
    throw new Error(`${label} is not configured.`);
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`${label} is not a valid URL.`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`${label} must start with http:// or https://.`);
  }
  return trimmed;
}

export async function fetchWithTimeout(url, options = {}, timeoutMs = DEFAULT_FETCH_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw new Error(`Request timed out after ${Math.round(timeoutMs / 1000)}s`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function bytesToBase64(fileBytes) {
  let bytes;
  if (fileBytes instanceof Uint8Array) {
    bytes = fileBytes;
  } else if (fileBytes instanceof Blob) {
    bytes = new Uint8Array(await fileBytes.arrayBuffer());
  } else {
    bytes = new Uint8Array(fileBytes);
  }

  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function extractFilenameFromDisposition(header) {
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

export function extractFilenameFromUrl(rawUrl) {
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

export function mergeSettings(stored = {}) {
  const activeClient = VALID_CLIENTS.includes(stored.activeClient)
    ? stored.activeClient
    : DEFAULT_SETTINGS.activeClient;

  return {
    ...DEFAULT_SETTINGS,
    ...stored,
    activeClient,
    domainCategories: {
      ...(stored.domainCategories && typeof stored.domainCategories === 'object'
        ? stored.domainCategories
        : {})
    },
    clients: {
      qbittorrent: {
        ...DEFAULT_SETTINGS.clients.qbittorrent,
        ...(stored.clients?.qbittorrent ?? {})
      },
      transmission: {
        ...DEFAULT_SETTINGS.clients.transmission,
        ...(stored.clients?.transmission ?? {})
      },
      deluge: {
        ...DEFAULT_SETTINGS.clients.deluge,
        ...(stored.clients?.deluge ?? {})
      }
    }
  };
}

export async function loadSettings() {
  const api = getApi();
  const data = await api.storage.local.get('settings');
  return mergeSettings(data?.settings);
}

export async function saveSettings(settings) {
  const api = getApi();
  const merged = mergeSettings(settings);
  await api.storage.local.set({ settings: merged });
  return merged;
}

export function matchesDomainPattern(hostname, rawPattern) {
  const host = (hostname || '').trim().toLowerCase();
  const pattern = (rawPattern || '').trim().toLowerCase();
  if (!host || !pattern) return false;

  if (!pattern.includes('*')) {
    return host === pattern || host.endsWith(`.${pattern}`);
  }

  const escaped = pattern
    .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.+');
  return new RegExp(`(?:^|\\.)${escaped}$`).test(host);
}

export function findMatchingDomainCategory(hostname, settings) {
  const host = (hostname || '').trim().toLowerCase();
  const mappings = settings?.domainCategories || {};

  let bestScore = -1;
  let bestMatch = null;

  if (host) {
    for (const [rawDomain, rawCategory] of Object.entries(mappings)) {
      const domain = rawDomain.trim().toLowerCase();
      const category = (rawCategory || '').trim();
      if (!domain || !category) continue;
      if (matchesDomainPattern(host, domain)) {
        const specificity = domain.replace(/\*/g, '').length + (domain.includes('*') ? 0 : 1000);
        if (specificity > bestScore) {
          bestScore = specificity;
          bestMatch = { domain: rawDomain, normalizedDomain: domain, category };
        }
      }
    }
  }

  return bestMatch;
}

export function getClientLabel(clientName) {
  return CLIENT_LABELS[clientName] || clientName || 'Torrent Client';
}

export function getCategoryForHost(hostname, settings, clientName = settings?.activeClient) {
  const match = findMatchingDomainCategory(hostname, settings);
  const defaultCategory = (settings?.clients?.[clientName]?.category || '').trim();
  return match?.category || defaultCategory;
}
