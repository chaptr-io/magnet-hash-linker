import { getApi } from '../../shared/defaults.js';

const SESSION_KEY_PREFIX = 'transmission_session_id:';

function normalizeRpcUrl(rawUrl) {
  const trimmed = (rawUrl || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';

  try {
    const parsed = new URL(trimmed);
    const path = parsed.pathname.replace(/\/+$/, '');
    if (!path) {
      parsed.pathname = '/transmission/rpc';
      return parsed.toString();
    }
    if (path.endsWith('/transmission')) {
      parsed.pathname = `${path}/rpc`;
      return parsed.toString();
    }
    return trimmed;
  } catch {
    return trimmed;
  }
}

function encodeBasicAuth(username, password) {
  const raw = `${username || ''}:${password || ''}`;
  const bytes = new TextEncoder().encode(raw);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return `Basic ${btoa(binary)}`;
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

async function getStoredSessionId(rpcUrl) {
  const storage = getApi()?.storage?.session;
  if (!storage) return '';
  try {
    const key = `${SESSION_KEY_PREFIX}${rpcUrl}`;
    const data = await storage.get(key);
    return data?.[key] || '';
  } catch {
    return '';
  }
}

async function setStoredSessionId(rpcUrl, sessionId) {
  const storage = getApi()?.storage?.session;
  if (!storage || !sessionId) return;
  try {
    await storage.set({ [`${SESSION_KEY_PREFIX}${rpcUrl}`]: sessionId });
  } catch {
    // Ignore session storage errors
  }
}

async function rpcCall(config, method, args = {}) {
  const rpcUrl = normalizeRpcUrl(config.url);
  if (!rpcUrl) {
    throw new Error('Transmission RPC URL is not configured.');
  }

  const baseHeaders = {
    'Content-Type': 'application/json'
  };

  if (config.username || config.password) {
    baseHeaders.Authorization = encodeBasicAuth(config.username, config.password);
  }

  let sessionId = await getStoredSessionId(rpcUrl);
  const body = JSON.stringify({ method, arguments: args });

  for (let attempt = 0; attempt < 2; attempt++) {
    const headers = { ...baseHeaders };
    if (sessionId) {
      headers['X-Transmission-Session-Id'] = sessionId;
    }

    const res = await fetch(rpcUrl, {
      method: 'POST',
      headers,
      body
    });

    if (res.status === 409) {
      const nextSessionId = res.headers.get('X-Transmission-Session-Id');
      if (!nextSessionId || attempt === 1) {
        throw new Error('Transmission rejected session token (HTTP 409)');
      }
      sessionId = nextSessionId;
      await setStoredSessionId(rpcUrl, sessionId);
      continue;
    }

    if (res.status === 401 || res.status === 403) {
      throw new Error(`Transmission authentication failed (HTTP ${res.status})`);
    }

    if (!res.ok) {
      const text = (await res.text()).trim();
      throw new Error(`Transmission RPC failed (HTTP ${res.status}${text ? `: ${text}` : ''})`);
    }

    let data;
    try {
      data = await res.json();
    } catch {
      throw new Error('Transmission returned an invalid JSON response');
    }

    if (data.result !== 'success') {
      throw new Error(`Transmission error: ${data.result || 'Unknown error'}`);
    }

    return data.arguments || {};
  }

  throw new Error('Transmission RPC request failed');
}

function buildTorrentAddArgs(config, { addPaused = false } = {}) {
  const args = {
    paused: Boolean(addPaused)
  };
  if (config.savePath?.trim()) {
    args['download-dir'] = config.savePath.trim();
  }
  if (config.category?.trim()) {
    args.labels = [config.category.trim()];
  }
  return args;
}

function formatAddResult(result) {
  if (result?.['torrent-duplicate']) {
    return { message: 'Torrent already exists in Transmission' };
  }
  if (result?.['torrent-added']) {
    return { message: 'Sent to Transmission' };
  }
  return { message: 'Sent to Transmission' };
}

export async function addMagnet(magnetUri, config, { addPaused = false } = {}) {
  const args = {
    ...buildTorrentAddArgs(config, { addPaused }),
    filename: magnetUri
  };

  const result = await rpcCall(config, 'torrent-add', args);
  return formatAddResult(result);
}

export async function addTorrentFile(fileBytes, filename, config, { addPaused = false } = {}) {
  const metainfo = await bytesToBase64(fileBytes);
  const args = {
    ...buildTorrentAddArgs(config, { addPaused }),
    metainfo
  };

  const result = await rpcCall(config, 'torrent-add', args);
  return formatAddResult(result);
}

export async function testConnection(config) {
  const result = await rpcCall(config, 'session-get', {
    fields: ['version', 'rpc-version']
  });
  const version = result?.version ? ` ${result.version}` : '';
  return { message: `Connected to Transmission${version}` };
}
