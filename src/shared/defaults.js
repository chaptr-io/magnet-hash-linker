export const DEFAULT_TRACKERS = [
  'udp://tracker.opentrackr.org:1337/announce',
  'udp://open.stealth.si:80/announce',
  'udp://tracker.torrent.eu.org:451/announce',
  'udp://exodus.desync.com:6969/announce',
  'udp://tracker.moeking.me:6969/announce'
];

export const DEFAULT_SETTINGS = {
  enabled: true,
  activeClient: 'qbittorrent', // 'local' | 'qbittorrent'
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
    }
  }
};

export function getApi() {
  return globalThis.browser ?? globalThis.chrome;
}

export function mergeSettings(stored = {}) {
  const activeClient =
    stored.activeClient === 'local' || stored.activeClient === 'qbittorrent'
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

export function getCategoryForHost(hostname, settings) {
  const match = findMatchingDomainCategory(hostname, settings);
  return match?.category || (settings?.clients?.qbittorrent?.category || '').trim();
}
