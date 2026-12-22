import {
  getApi,
  loadSettings,
  saveSettings,
  getClientLabel,
  getOriginPatterns,
  REMOTE_CLIENTS
} from '../shared/defaults.js';

const api = getApi();

const extVersionEl = document.getElementById('extVersion');
if (extVersionEl && api?.runtime?.getManifest) {
  extVersionEl.textContent = `v${api.runtime.getManifest().version}`;
}

const form = document.getElementById('settingsForm');
const saveStatus = document.getElementById('saveStatus');
const domainCategoriesList = document.getElementById('domainCategoriesList');
const addDomainCategoryBtn = document.getElementById('addDomainCategoryBtn');
const sitePermissionsList = document.getElementById('sitePermissionsList');
const revokeAllPermissionsBtn = document.getElementById('revokeAllPermissionsBtn');
const addPermissionInput = document.getElementById('addPermissionInput');
const addPermissionBtn = document.getElementById('addPermissionBtn');
const addPermissionStatus = document.getElementById('addPermissionStatus');

const els = {
  enabled: document.getElementById('enabled'),
  addPaused: document.getElementById('addPaused'),
  interceptTorrentLinks: document.getElementById('interceptTorrentLinks'),
  activeClient: document.getElementById('activeClient'),
  qbtUrl: document.getElementById('qbtUrl'),
  qbtUsername: document.getElementById('qbtUsername'),
  qbtPassword: document.getElementById('qbtPassword'),
  qbtCategory: document.getElementById('qbtCategory'),
  qbtSavePath: document.getElementById('qbtSavePath'),
  transmissionUrl: document.getElementById('transmissionUrl'),
  transmissionUsername: document.getElementById('transmissionUsername'),
  transmissionPassword: document.getElementById('transmissionPassword'),
  transmissionCategory: document.getElementById('transmissionCategory'),
  transmissionSavePath: document.getElementById('transmissionSavePath'),
  delugeUrl: document.getElementById('delugeUrl'),
  delugePassword: document.getElementById('delugePassword'),
  delugeCategory: document.getElementById('delugeCategory'),
  delugeSavePath: document.getElementById('delugeSavePath'),
  trackers: document.getElementById('trackers')
};

function parseLines(value) {
  return value
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

function updateEmptyState() {
  const existingEmpty = domainCategoriesList.querySelector('.mapping-empty');
  const hasRows = domainCategoriesList.querySelector('.mapping-row') !== null;
  if (!hasRows && !existingEmpty) {
    const p = document.createElement('p');
    p.className = 'mapping-empty';
    p.textContent = 'No domain-specific categories configured. Click "+ Add Mapping" to add one.';
    domainCategoriesList.appendChild(p);
  } else if (hasRows && existingEmpty) {
    existingEmpty.remove();
  }
}

function addMappingRow(domain = '', category = '') {
  const row = document.createElement('div');
  row.className = 'mapping-row';

  const domainInput = document.createElement('input');
  domainInput.type = 'text';
  domainInput.className = 'mapping-domain';
  domainInput.placeholder = 'Domain (e.g. *.example.com)';
  domainInput.value = domain;

  const categoryInput = document.createElement('input');
  categoryInput.type = 'text';
  categoryInput.className = 'mapping-category';
  categoryInput.placeholder = 'Category / Label (e.g. movies)';
  categoryInput.value = category;

  const removeBtn = document.createElement('button');
  removeBtn.type = 'button';
  removeBtn.className = 'btn btn-remove';
  removeBtn.textContent = 'Remove';
  removeBtn.addEventListener('click', () => {
    row.remove();
    updateEmptyState();
  });

  row.appendChild(domainInput);
  row.appendChild(categoryInput);
  row.appendChild(removeBtn);
  domainCategoriesList.appendChild(row);
  updateEmptyState();
}

function collectDomainCategories() {
  const result = {};
  domainCategoriesList.querySelectorAll('.mapping-row').forEach((row) => {
    const domain = row.querySelector('.mapping-domain').value.trim().toLowerCase();
    const category = row.querySelector('.mapping-category').value.trim();
    if (domain && category) {
      result[domain] = category;
    }
  });
  return result;
}

function collectFormSettings() {
  return {
    enabled: els.enabled.checked,
    addPaused: els.addPaused.checked,
    interceptTorrentLinks: els.interceptTorrentLinks.checked,
    activeClient: els.activeClient.value,
    trackers: parseLines(els.trackers.value),
    domainCategories: collectDomainCategories(),
    clients: {
      qbittorrent: {
        url: els.qbtUrl.value.trim(),
        username: els.qbtUsername.value.trim(),
        password: els.qbtPassword.value,
        category: els.qbtCategory.value.trim(),
        savePath: els.qbtSavePath.value.trim()
      },
      transmission: {
        url: els.transmissionUrl.value.trim(),
        username: els.transmissionUsername.value.trim(),
        password: els.transmissionPassword.value,
        category: els.transmissionCategory.value.trim(),
        savePath: els.transmissionSavePath.value.trim()
      },
      deluge: {
        url: els.delugeUrl.value.trim(),
        password: els.delugePassword.value,
        category: els.delugeCategory.value.trim(),
        savePath: els.delugeSavePath.value.trim()
      }
    }
  };
}

function populateForm(settings) {
  els.enabled.checked = settings.enabled;
  els.addPaused.checked = settings.addPaused;
  els.interceptTorrentLinks.checked = settings.interceptTorrentLinks !== false;
  els.activeClient.value = settings.activeClient;

  els.qbtUrl.value = settings.clients.qbittorrent.url;
  els.qbtUsername.value = settings.clients.qbittorrent.username;
  els.qbtPassword.value = settings.clients.qbittorrent.password;
  els.qbtCategory.value = settings.clients.qbittorrent.category;
  els.qbtSavePath.value = settings.clients.qbittorrent.savePath;

  els.transmissionUrl.value = settings.clients.transmission.url;
  els.transmissionUsername.value = settings.clients.transmission.username;
  els.transmissionPassword.value = settings.clients.transmission.password;
  els.transmissionCategory.value = settings.clients.transmission.category;
  els.transmissionSavePath.value = settings.clients.transmission.savePath;

  els.delugeUrl.value = settings.clients.deluge.url;
  els.delugePassword.value = settings.clients.deluge.password;
  els.delugeCategory.value = settings.clients.deluge.category;
  els.delugeSavePath.value = settings.clients.deluge.savePath;

  els.trackers.value = (settings.trackers || []).join('\n');

  domainCategoriesList.innerHTML = '';
  const entries = Object.entries(settings.domainCategories || {});
  for (const [domain, category] of entries) {
    addMappingRow(domain, category);
  }
  updateEmptyState();
}

addDomainCategoryBtn.addEventListener('click', () => {
  addMappingRow();
});

async function ensureOriginPermission(origins) {
  const unique = [...new Set(origins.filter(Boolean))];
  if (unique.length === 0 || !api.permissions) return true;
  // Call permissions.request directly in the user gesture; browsers return true immediately if already granted
  return api.permissions.request({ origins: unique });
}

function isRemoteHttpUrl(rawUrl) {
  try {
    const parsed = new URL((rawUrl || '').trim());
    if (parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    return host !== 'localhost' && host !== '127.0.0.1' && host !== '::1' && host !== '[::1]';
  } catch {
    return false;
  }
}

function formatOriginLabel(originPattern) {
  return originPattern.replace(/\/\*$/, '');
}

let permissionsRenderSeq = 0;

async function renderSitePermissions() {
  const renderSeq = ++permissionsRenderSeq;

  if (!api.permissions?.getAll) {
    revokeAllPermissionsBtn.hidden = true;
    const p = document.createElement('p');
    p.className = 'mapping-empty';
    p.textContent = 'Site permissions cannot be managed from this browser.';
    sitePermissionsList.replaceChildren(p);
    return;
  }

  let origins = [];
  try {
    const granted = await api.permissions.getAll();
    origins = [...new Set(granted?.origins || [])].sort((a, b) => a.localeCompare(b));
  } catch {
    origins = [];
  }

  // Ignore stale renders if another render started while awaiting getAll()
  if (renderSeq !== permissionsRenderSeq) return;

  if (origins.length === 0) {
    revokeAllPermissionsBtn.hidden = true;
    const p = document.createElement('p');
    p.className = 'mapping-empty';
    p.textContent = 'No site permissions have been granted yet.';
    sitePermissionsList.replaceChildren(p);
    return;
  }

  revokeAllPermissionsBtn.hidden = origins.length < 2;
  const clientOriginBadges = new Map();
  const clientUrls = {
    qbittorrent: els.qbtUrl.value,
    transmission: els.transmissionUrl.value,
    deluge: els.delugeUrl.value
  };
  for (const clientName of REMOTE_CLIENTS) {
    for (const pattern of getOriginPatterns(clientUrls[clientName])) {
      const labels = clientOriginBadges.get(pattern) || [];
      labels.push(getClientLabel(clientName));
      clientOriginBadges.set(pattern, labels);
    }
  }
  const fragment = document.createDocumentFragment();

  for (const origin of origins) {
    const row = document.createElement('div');
    row.className = 'permission-row';

    const info = document.createElement('div');
    info.className = 'permission-info';

    const label = document.createElement('span');
    label.className = 'permission-origin';
    label.textContent = formatOriginLabel(origin);
    info.appendChild(label);

    const badges = clientOriginBadges.get(origin) || [];
    for (const badgeText of badges) {
      const badge = document.createElement('span');
      badge.className = 'permission-badge';
      badge.textContent = badgeText;
      info.appendChild(badge);
    }

    const revokeBtn = document.createElement('button');
    revokeBtn.type = 'button';
    revokeBtn.className = 'btn btn-remove';
    revokeBtn.textContent = 'Revoke';
    revokeBtn.addEventListener('click', async () => {
      try {
        await api.permissions.remove({ origins: [origin] });
      } finally {
        await renderSitePermissions();
      }
    });

    row.appendChild(info);
    row.appendChild(revokeBtn);
    fragment.appendChild(row);
  }

  sitePermissionsList.replaceChildren(fragment);
}

revokeAllPermissionsBtn.addEventListener('click', async () => {
  if (!api.permissions?.getAll || !api.permissions?.remove) return;
  try {
    const granted = await api.permissions.getAll();
    const origins = granted?.origins || [];
    if (origins.length > 0) {
      await api.permissions.remove({ origins });
    }
  } finally {
    await renderSitePermissions();
  }
});

function setAddPermissionStatus(message, isOk = false) {
  if (!addPermissionStatus) return;
  addPermissionStatus.className = message ? `test-result ${isOk ? 'ok' : 'err'}` : 'test-result';
  addPermissionStatus.textContent = message;
}

if (addPermissionBtn && addPermissionInput) {
  addPermissionBtn.addEventListener('click', async () => {
    const raw = addPermissionInput.value.trim();
    if (!raw) {
      setAddPermissionStatus('Enter a URL or domain (e.g. audiobookbay.lu).');
      return;
    }

    const normalized = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    const origins = getOriginPatterns(normalized);
    if (origins.length === 0) {
      setAddPermissionStatus('Enter a valid http(s) URL or domain.');
      return;
    }

    if (!api.permissions?.request) {
      setAddPermissionStatus('Browser permissions API is unavailable.');
      return;
    }

    try {
      const granted = await api.permissions.request({ origins });
      if (!granted) {
        setAddPermissionStatus(`✗ Permission not granted for ${origins[0]}`);
        return;
      }
      addPermissionInput.value = '';
      setAddPermissionStatus(`✓ Granted access to ${formatOriginLabel(origins[0])}`, true);
      await renderSitePermissions();
    } catch (err) {
      setAddPermissionStatus(`✗ ${err?.message || 'Permission request failed.'}`);
    }
  });
}

if (api.permissions?.onAdded) {
  api.permissions.onAdded.addListener(() => {
    renderSitePermissions();
  });
}

if (api.permissions?.onRemoved) {
  api.permissions.onRemoved.addListener(() => {
    renderSitePermissions();
  });
}

let saveStatusTimer = null;
let isSavingForm = false;

if (api.storage?.onChanged) {
  api.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.settings && !isSavingForm) {
      const next = changes.settings.newValue;
      if (next) {
        els.enabled.checked = Boolean(next.enabled);
        if (next.activeClient) els.activeClient.value = next.activeClient;
        domainCategoriesList.innerHTML = '';
        for (const [domain, category] of Object.entries(next.domainCategories || {})) {
          addMappingRow(domain, category);
        }
        updateEmptyState();
      }
    }
  });
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const updated = collectFormSettings();

  const originsToRequest = [];
  if (REMOTE_CLIENTS.includes(updated.activeClient)) {
    originsToRequest.push(...getOriginPatterns(updated.clients[updated.activeClient]?.url));
  }

  let permissionGranted = true;
  if (originsToRequest.length > 0) {
    try {
      permissionGranted = await ensureOriginPermission(originsToRequest);
    } catch {
      permissionGranted = false;
    }
  }

  isSavingForm = true;
  try {
    await saveSettings(updated);
  } finally {
    isSavingForm = false;
  }
  await renderSitePermissions();

  const activeClientCfg = updated.clients[updated.activeClient];
  const usesPlainHttp = REMOTE_CLIENTS.includes(updated.activeClient) &&
    isRemoteHttpUrl(activeClientCfg?.url) &&
    Boolean(activeClientCfg?.password);

  if (!permissionGranted) {
    saveStatus.textContent = 'Saved (host permission was not granted)';
  } else if (usesPlainHttp) {
    saveStatus.textContent = 'Saved! (Note: credentials are sent over unencrypted HTTP)';
  } else {
    saveStatus.textContent = 'Saved!';
  }

  if (saveStatusTimer) clearTimeout(saveStatusTimer);
  saveStatusTimer = setTimeout(() => {
    saveStatus.textContent = '';
    saveStatusTimer = null;
  }, 4000);
});

document.querySelectorAll('.test-btn').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const clientName = btn.dataset.client;
    const resultEl = document.getElementById(`testResult-${clientName}`);
    const settings = collectFormSettings();

    btn.disabled = true;
    resultEl.className = 'test-result';
    resultEl.textContent = 'Testing connection...';

    try {
      const originPatterns = getOriginPatterns(settings.clients[clientName]?.url);
      if (originPatterns.length > 0) {
        const granted = await ensureOriginPermission(originPatterns);
        if (!granted) {
          resultEl.className = 'test-result err';
          resultEl.textContent = `✗ Browser permission denied for ${originPatterns.join(', ')}`;
          return;
        }
      }

      const response = await api.runtime.sendMessage({
        type: 'TEST_CLIENT',
        clientName,
        config: settings.clients[clientName]
      });

      if (response?.ok) {
        resultEl.className = 'test-result ok';
        resultEl.textContent = `✓ ${response.message}`;
      } else {
        resultEl.className = 'test-result err';
        resultEl.textContent = `✗ ${response?.error || 'Connection failed'}`;
      }
    } catch (err) {
      resultEl.className = 'test-result err';
      resultEl.textContent = `✗ ${err?.message || 'Extension error'}`;
    } finally {
      btn.disabled = false;
    }
  });
});

async function init() {
  const settings = await loadSettings();
  populateForm(settings);
  await renderSitePermissions();
}

init();
