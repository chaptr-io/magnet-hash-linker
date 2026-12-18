function normalizeRpcUrl(rawUrl) {
  const trimmed = (rawUrl || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';

  try {
    const parsed = new URL(trimmed);
    const path = parsed.pathname.replace(/\/+$/, '');
    if (!path.endsWith('/json')) {
      parsed.pathname = `${path}/json`;
      return parsed.toString();
    }
    return trimmed;
  } catch {
    return trimmed;
  }
}

async function bytesToBase64(fileBytes) {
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

async function rpcCall(rpcUrl, method, params = []) {
  const res = await fetch(rpcUrl, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json'
    },
    body: JSON.stringify({
      id: Date.now() % 1000000,
      method,
      params
    })
  });

  if (!res.ok) {
    const text = (await res.text()).trim();
    throw new Error(`Deluge request failed (HTTP ${res.status}${text ? `: ${text}` : ''})`);
  }

  let data;
  try {
    data = await res.json();
  } catch {
    throw new Error('Deluge returned an invalid JSON response');
  }

  if (data.error) {
    const msg = typeof data.error === 'string'
      ? data.error
      : data.error.message || JSON.stringify(data.error);
    throw new Error(`Deluge error: ${msg}`);
  }

  return data.result;
}

async function ensureAuthenticatedAndConnected(config) {
  const rpcUrl = normalizeRpcUrl(config.url);
  if (!rpcUrl) {
    throw new Error('Deluge WebUI URL is not configured.');
  }

  const isSessionValid = await rpcCall(rpcUrl, 'auth.check_session', []);
  if (!isSessionValid) {
    const loggedIn = await rpcCall(rpcUrl, 'auth.login', [config.password || '']);
    if (!loggedIn) {
      throw new Error('Deluge login rejected: Invalid password');
    }
  }

  const isConnected = await rpcCall(rpcUrl, 'web.connected', []);
  if (!isConnected) {
    const hosts = await rpcCall(rpcUrl, 'web.get_hosts', []);
    if (!Array.isArray(hosts) || hosts.length === 0) {
      throw new Error('Deluge WebUI is not connected to any daemon.');
    }

    // Prefer an online host if status is reported, otherwise fall back to the first host
    const preferred = hosts.find((host) => host?.[3] === 'Online') || hosts[0];
    const hostId = preferred?.[0];
    if (!hostId) {
      throw new Error('Deluge WebUI has no valid daemon host configured.');
    }

    await rpcCall(rpcUrl, 'web.connect', [hostId]);
    const connectedAfter = await rpcCall(rpcUrl, 'web.connected', []);
    if (!connectedAfter) {
      throw new Error('Deluge WebUI failed to connect to the daemon.');
    }
  }

  return rpcUrl;
}

function buildTorrentOptions(config, { addPaused = false } = {}) {
  const options = {};
  if (addPaused) {
    options.add_paused = true;
  }
  if (config.savePath?.trim()) {
    options.download_location = config.savePath.trim();
  }
  return options;
}

async function applyLabelIfConfigured(rpcUrl, torrentId, category) {
  const label = (category || '').trim().toLowerCase();
  if (!torrentId || !label) return;

  try {
    await rpcCall(rpcUrl, 'label.set_torrent', [torrentId, label]);
  } catch {
    // Label may not exist yet; try creating it and retrying once
    try {
      await rpcCall(rpcUrl, 'label.add', [label]);
      await rpcCall(rpcUrl, 'label.set_torrent', [torrentId, label]);
    } catch {
      // Ignore if Label plugin is not enabled or label name is unsupported
    }
  }
}

function isDuplicateTorrentError(err) {
  return /torrent already in session/i.test(err?.message || '');
}

export async function addMagnet(magnetUri, config, { addPaused = false } = {}) {
  const rpcUrl = await ensureAuthenticatedAndConnected(config);
  const options = buildTorrentOptions(config, { addPaused });

  const method = /^https?:\/\//i.test(magnetUri)
    ? 'core.add_torrent_url'
    : 'core.add_torrent_magnet';

  let torrentId;
  try {
    torrentId = await rpcCall(rpcUrl, method, [magnetUri, options]);
  } catch (err) {
    if (isDuplicateTorrentError(err)) {
      return { message: 'Torrent already exists in Deluge' };
    }
    throw err;
  }

  if (!torrentId) {
    return { message: 'Torrent already exists in Deluge' };
  }

  await applyLabelIfConfigured(rpcUrl, torrentId, config.category);
  return { message: 'Sent to Deluge' };
}

export async function addTorrentFile(fileBytes, filename, config, { addPaused = false } = {}) {
  const rpcUrl = await ensureAuthenticatedAndConnected(config);
  const options = buildTorrentOptions(config, { addPaused });
  const base64 = await bytesToBase64(fileBytes);

  let torrentId;
  try {
    torrentId = await rpcCall(rpcUrl, 'core.add_torrent_file', [
      filename || 'download.torrent',
      base64,
      options
    ]);
  } catch (err) {
    if (isDuplicateTorrentError(err)) {
      return { message: 'Torrent already exists in Deluge' };
    }
    throw err;
  }

  if (!torrentId) {
    return { message: 'Torrent already exists in Deluge' };
  }

  await applyLabelIfConfigured(rpcUrl, torrentId, config.category);
  return { message: 'Sent to Deluge' };
}

export async function testConnection(config) {
  const rpcUrl = await ensureAuthenticatedAndConnected(config);
  let version = '';
  for (const method of ['daemon.get_version', 'daemon.info']) {
    try {
      const info = await rpcCall(rpcUrl, method, []);
      if (typeof info === 'string' && info.trim()) {
        version = ` ${info.trim()}`;
        break;
      }
    } catch {
      // Try next method
    }
  }
  return { message: `Connected to Deluge${version}` };
}
