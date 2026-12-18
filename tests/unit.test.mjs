import test from 'node:test';
import assert from 'node:assert/strict';

import {
  mergeSettings,
  matchesDomainPattern,
  findMatchingDomainCategory,
  getCategoryForHost,
  getOriginPattern,
  getOriginPatterns,
  validateHttpUrl,
  extractFilenameFromDisposition,
  extractFilenameFromUrl,
  bytesToBase64
} from '../src/shared/defaults.js';
import {
  base32ToHex,
  parseMagnetInfo,
  addMagnet as qbtAddMagnet
} from '../src/background/clients/qbittorrent.js';
import { normalizeRpcUrl as normalizeTransmissionUrl } from '../src/background/clients/transmission.js';
import { normalizeRpcUrl as normalizeDelugeUrl } from '../src/background/clients/deluge.js';

test('mergeSettings fills defaults and sanitizes invalid activeClient', () => {
  const merged = mergeSettings({ activeClient: 'invalid', clients: { qbittorrent: { url: 'http://10.0.0.2:8080' } } });
  assert.equal(merged.activeClient, 'qbittorrent');
  assert.equal(merged.clients.qbittorrent.url, 'http://10.0.0.2:8080');
  assert.equal(merged.clients.transmission.url, 'http://localhost:9091/transmission/rpc');
  assert.equal(merged.clients.deluge.url, 'http://localhost:8112/json');
});

test('matchesDomainPattern supports exact, subdomain, and wildcard patterns', () => {
  assert.equal(matchesDomainPattern('example.com', 'example.com'), true);
  assert.equal(matchesDomainPattern('sub.example.com', 'example.com'), true);
  assert.equal(matchesDomainPattern('notexample.com', 'example.com'), false);
  assert.equal(matchesDomainPattern('tracker.example.org', 'tracker.example.*'), true);
  assert.equal(matchesDomainPattern('sub.tracker.example.org', 'tracker.example.*'), true);
});

test('findMatchingDomainCategory prefers exact match over wildcard', () => {
  const settings = mergeSettings({
    activeClient: 'qbittorrent',
    clients: { qbittorrent: { category: 'default-cat' } },
    domainCategories: {
      'example.*': 'wildcard-cat',
      'tracker.example.com': 'exact-cat'
    }
  });
  const match = findMatchingDomainCategory('tracker.example.com', settings);
  assert.equal(match?.category, 'exact-cat');
  assert.equal(getCategoryForHost('other.example.net', settings), 'wildcard-cat');
  assert.equal(getCategoryForHost('unmatched.org', settings), 'default-cat');
});

test('getOriginPattern strips port for cross-browser match pattern compatibility', () => {
  assert.equal(getOriginPattern('http://localhost:8080/qbt'), 'http://localhost/*');
  assert.equal(getOriginPattern('https://nas.example.com:8443/path'), 'https://nas.example.com/*');
  assert.deepEqual(getOriginPatterns('http://192.168.1.10:9091/transmission/rpc'), ['http://192.168.1.10/*']);
  assert.equal(getOriginPattern('ftp://example.com'), '');
  assert.equal(getOriginPattern('not-a-url'), '');
});

test('validateHttpUrl validates scheme and strips trailing slashes', () => {
  assert.equal(validateHttpUrl('http://localhost:8080///', 'qBittorrent URL'), 'http://localhost:8080');
  assert.throws(() => validateHttpUrl('', 'Test URL'), /not configured/);
  assert.throws(() => validateHttpUrl('ftp://localhost', 'Test URL'), /http:\/\/ or https:\/\//);
  assert.throws(() => validateHttpUrl('not a url', 'Test URL'), /not a valid URL/);
});

test('extractFilenameFromDisposition and extractFilenameFromUrl parse filenames', () => {
  assert.equal(
    extractFilenameFromDisposition("attachment; filename*=UTF-8''my%20file.torrent"),
    'my file.torrent'
  );
  assert.equal(
    extractFilenameFromDisposition('attachment; filename="ubuntu.torrent"'),
    'ubuntu.torrent'
  );
  assert.equal(
    extractFilenameFromUrl('https://example.com/files/linux%20iso.torrent?token=1'),
    'linux iso.torrent'
  );
  assert.equal(extractFilenameFromUrl('https://example.com/download.php?id=42'), 'download.torrent');
});

test('bytesToBase64 encodes Uint8Array accurately', async () => {
  const bytes = new TextEncoder().encode('d8:announce4:teste');
  const b64 = await bytesToBase64(bytes);
  assert.equal(b64, Buffer.from(bytes).toString('base64'));
});

test('base32ToHex and parseMagnetInfo decode 32-char Base32 and 40-char hex btih', () => {
  // Known RFC 4648 / BitTorrent base32 -> 40-char hex vector (20 bytes of 0x00..0x13)
  const hexExpected = '000102030405060708090a0b0c0d0e0f10111213';
  const base32 = 'AAAQEAYEAUDAOCAJBIFQYDIOB4IBCEQT';
  assert.equal(base32ToHex(base32), hexExpected);

  const b32Magnet = `magnet:?xt=urn:btih:${base32}&tr=udp%3A%2F%2Fa.example%3A80&tr=udp%3A%2F%2Fa.example%3A80`;
  const parsedB32 = parseMagnetInfo(b32Magnet);
  assert.equal(parsedB32.hash, hexExpected);
  assert.deepEqual(parsedB32.trackers, ['udp://a.example:80']);

  const hexMagnet = `magnet:?xt=urn:btih:${hexExpected.toUpperCase()}&tr=udp%3A%2F%2Fb.example%3A80`;
  const parsedHex = parseMagnetInfo(hexMagnet);
  assert.equal(parsedHex.hash, hexExpected);
  assert.deepEqual(parsedHex.trackers, ['udp://b.example:80']);
});

test('qBittorrent addMagnet sends both paused and stopped flags and scopes DNR rule', async () => {
  let capturedRules = null;
  const fetchCalls = [];

  const origChrome = globalThis.chrome;
  const origFetch = globalThis.fetch;

  globalThis.chrome = {
    runtime: {
      getURL: () => 'chrome-extension://abcdefghijklmnop/'
    },
    declarativeNetRequest: {
      updateSessionRules: async (opts) => {
        capturedRules = opts;
      }
    }
  };

  globalThis.fetch = async (url, init) => {
    fetchCalls.push({ url, init });
    return new Response('Ok.', { status: 200 });
  };

  try {
    const res = await qbtAddMagnet(
      'magnet:?xt=urn:btih:000102030405060708090a0b0c0d0e0f10111213',
      { url: 'https://nas.example.com/qbt/', username: '', password: '', category: 'iso' },
      { addPaused: true }
    );
    assert.equal(res.message, 'Sent to qBittorrent');

    // Verify DNR rule preserves reverse-proxy subpath and scopes to extension initiator
    assert.equal(capturedRules.addRules[0].condition.urlFilter, '||nas.example.com/qbt/api/v2/*');
    assert.deepEqual(capturedRules.addRules[0].condition.initiatorDomains, ['abcdefghijklmnop']);
    assert.deepEqual(capturedRules.addRules[0].condition.resourceTypes, ['xmlhttprequest']);

    // Verify FormData contains both paused=true and stopped=true
    const addCall = fetchCalls.find((c) => c.url === 'https://nas.example.com/qbt/api/v2/torrents/add');
    assert.ok(addCall);
    assert.equal(addCall.init.body.get('paused'), 'true');
    assert.equal(addCall.init.body.get('stopped'), 'true');
    assert.equal(addCall.init.body.get('category'), 'iso');
  } finally {
    globalThis.chrome = origChrome;
    globalThis.fetch = origFetch;
  }
});

test('Transmission and Deluge normalizeRpcUrl handle root, subpath, and explicit endpoints', () => {
  assert.equal(normalizeTransmissionUrl('http://localhost:9091'), 'http://localhost:9091/transmission/rpc');
  assert.equal(normalizeTransmissionUrl('http://localhost:9091/transmission'), 'http://localhost:9091/transmission/rpc');
  assert.equal(normalizeTransmissionUrl('https://nas.local/custom/rpc'), 'https://nas.local/custom/rpc');

  assert.equal(normalizeDelugeUrl('http://localhost:8112'), 'http://localhost:8112/json');
  assert.equal(normalizeDelugeUrl('https://nas.local/deluge'), 'https://nas.local/deluge/json');
  assert.equal(normalizeDelugeUrl('https://nas.local/deluge/json'), 'https://nas.local/deluge/json');
});
