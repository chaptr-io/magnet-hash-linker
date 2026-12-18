const QBT_DNR_RULE_ID = 1001;

function normalizeBaseUrl(url) {
  return (url || '').trim().replace(/\/+$/, '');
}

async function ensureCsrfHeaderRule(baseUrl) {
  const dnr = globalThis.chrome?.declarativeNetRequest;
  if (!dnr?.updateSessionRules) return;

  let host;
  try {
    host = new URL(baseUrl).host;
  } catch {
    return;
  }

  await dnr.updateSessionRules({
    removeRuleIds: [QBT_DNR_RULE_ID],
    addRules: [
      {
        id: QBT_DNR_RULE_ID,
        priority: 1,
        action: {
          type: 'modifyHeaders',
          requestHeaders: [
            { header: 'Origin', operation: 'remove' },
            { header: 'Referer', operation: 'remove' }
          ]
        },
        condition: {
          urlFilter: `||${host}/api/v2/*`
        }
      }
    ]
  });
}

async function login(baseUrl, username, password) {
  await ensureCsrfHeaderRule(baseUrl);
  if (!username && !password) return;

  const body = new URLSearchParams({ username: username || '', password: password || '' });
  const res = await fetch(`${baseUrl}/api/v2/auth/login`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body
  });

  if (!res.ok) {
    throw new Error(`qBittorrent login failed (HTTP ${res.status})`);
  }

  const text = (await res.text()).trim();
  if (text !== 'Ok.') {
    throw new Error(`qBittorrent login rejected: ${text || 'Invalid credentials'}`);
  }
}

function parseMagnetInfo(magnetUri) {
  try {
    const url = new URL(magnetUri);
    const xtValues = url.searchParams.getAll('xt');
    let hash = '';
    for (const xt of xtValues) {
      const match = xt.match(/^urn:btih:([a-fA-F0-9]{40}|[a-zA-Z2-7]{32})$/i);
      if (match) {
        hash = match[1].toLowerCase();
        break;
      }
    }
    const trackers = [...new Set(url.searchParams.getAll('tr').map((t) => t.trim()).filter(Boolean))];
    return { hash, trackers };
  } catch {
    return { hash: '', trackers: [] };
  }
}

async function mergeTrackers(baseUrl, magnetUri) {
  const { hash, trackers } = parseMagnetInfo(magnetUri);
  if (!hash || trackers.length === 0) return false;

  const body = new URLSearchParams({
    hash,
    urls: trackers.join('\n')
  });

  const res = await fetch(`${baseUrl}/api/v2/torrents/addTrackers`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body
  });

  return res.ok;
}

async function handleAddResponse(res, { onConflict } = {}) {
  const text = (await res.text()).trim();

  if (res.status === 409) {
    if (onConflict) {
      return onConflict();
    }
    return { message: 'Torrent already exists in qBittorrent' };
  }

  if (!res.ok) {
    throw new Error(`qBittorrent add failed (HTTP ${res.status}${text ? `: ${text}` : ''})`);
  }

  if (text && text !== 'Ok.') {
    if (text.startsWith('{')) {
      let data;
      try {
        data = JSON.parse(text);
      } catch {
        // fall through to generic error
      }
      if (data && typeof data === 'object') {
        if (data.failure_count > 0 && !(data.added_torrent_ids?.length > 0)) {
          throw new Error(`qBittorrent failed to add torrent (${data.failure_count} failed)`);
        }
        return { message: 'Sent to qBittorrent' };
      }
    }
    throw new Error(`qBittorrent response: ${text}`);
  }

  return { message: 'Sent to qBittorrent' };
}

export async function addMagnet(magnetUri, config, { addPaused = false } = {}) {
  const baseUrl = normalizeBaseUrl(config.url);
  if (!baseUrl) throw new Error('qBittorrent URL is not configured.');

  await login(baseUrl, config.username, config.password);

  const form = new FormData();
  form.append('urls', magnetUri);
  if (config.category) form.append('category', config.category.trim());
  if (config.savePath) form.append('savepath', config.savePath.trim());
  if (addPaused) form.append('paused', 'true');

  const res = await fetch(`${baseUrl}/api/v2/torrents/add`, {
    method: 'POST',
    credentials: 'include',
    body: form
  });

  return handleAddResponse(res, {
    onConflict: async () => {
      const merged = await mergeTrackers(baseUrl, magnetUri);
      return {
        message: merged
          ? 'Torrent already exists — merged trackers'
          : 'Torrent already exists in qBittorrent'
      };
    }
  });
}

export async function addTorrentFile(fileBytes, filename, config, { addPaused = false } = {}) {
  const baseUrl = normalizeBaseUrl(config.url);
  if (!baseUrl) throw new Error('qBittorrent URL is not configured.');

  await login(baseUrl, config.username, config.password);

  const blob = fileBytes instanceof Blob
    ? fileBytes
    : new Blob([fileBytes], { type: 'application/x-bittorrent' });

  const form = new FormData();
  form.append('torrents', blob, filename || 'download.torrent');
  if (config.category) form.append('category', config.category.trim());
  if (config.savePath) form.append('savepath', config.savePath.trim());
  if (addPaused) form.append('paused', 'true');

  const res = await fetch(`${baseUrl}/api/v2/torrents/add`, {
    method: 'POST',
    credentials: 'include',
    body: form
  });

  return handleAddResponse(res);
}

export async function testConnection(config) {
  const baseUrl = normalizeBaseUrl(config.url);
  if (!baseUrl) throw new Error('qBittorrent URL is not configured.');

  await login(baseUrl, config.username, config.password);

  const res = await fetch(`${baseUrl}/api/v2/app/version`, {
    method: 'GET',
    credentials: 'include'
  });

  if (!res.ok) {
    throw new Error(`qBittorrent version check failed (HTTP ${res.status})`);
  }

  const version = (await res.text()).trim();
  return { message: `Connected to qBittorrent ${version}` };
}
