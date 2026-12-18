import { getApi, loadSettings, saveSettings } from '../shared/defaults.js';

const api = getApi();
const form = document.getElementById('settingsForm');
const saveStatus = document.getElementById('saveStatus');
const domainCategoriesList = document.getElementById('domainCategoriesList');
const addDomainCategoryBtn = document.getElementById('addDomainCategoryBtn');
const sitePermissionsList = document.getElementById('sitePermissionsList');
const revokeAllPermissionsBtn = document.getElementById('revokeAllPermissionsBtn');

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
  domainInput.placeholder = 'Domain (e.g. audiobookbay.*)';
  domainInput.value = domain;

  const categoryInput = document.createElement('input');
  categoryInput.type = 'text';
  categoryInput.className = 'mapping-category';
  categoryInput.placeholder = 'qBittorrent category (e.g. movies)';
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

function getOriginPatterns(rawUrl) {
  try {
    const parsed = new URL((rawUrl || '').trim());
    if (parsed.protocol === 'https:') {
      return [`https://${parsed.host}/*`];
    }
    if (parsed.protocol === 'http:') {
      // Also request https in case http redirects to https
      return [`http://${parsed.host}/*`, `https://${parsed.host}/*`];
    }
  } catch {
    // invalid URL
  }
  return [];
}

async function ensureOriginPermission(origins) {
  const unique = [...new Set(origins.filter(Boolean))];
  if (unique.length === 0 || !api.permissions) return true;
  // Call permissions.request directly in the user gesture; Chrome returns true immediately if already granted
  return api.permissions.request({ origins: unique });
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
  const qbtOrigins = new Set(getOriginPatterns(els.qbtUrl.value));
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

    if (qbtOrigins.has(origin)) {
      const badge = document.createElement('span');
      badge.className = 'permission-badge';
      badge.textContent = 'qBittorrent';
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

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const updated = collectFormSettings();

  const originsToRequest = [];
  if (updated.activeClient === 'qbittorrent') {
    originsToRequest.push(...getOriginPatterns(updated.clients.qbittorrent.url));
  }

  let permissionGranted = true;
  if (originsToRequest.length > 0) {
    try {
      permissionGranted = await ensureOriginPermission(originsToRequest);
    } catch {
      permissionGranted = false;
    }
  }

  await saveSettings(updated);
  await renderSitePermissions();
  saveStatus.textContent = permissionGranted
    ? 'Saved!'
    : 'Saved (host permission was not granted)';
  setTimeout(() => {
    saveStatus.textContent = '';
  }, 3000);
});

document.querySelectorAll('.test-btn').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const clientName = btn.dataset.client;
    const resultEl = document.getElementById(`testResult-${clientName}`);
    const settings = collectFormSettings();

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
    }
  });
});

loadSettings().then((settings) => {
  populateForm(settings);
  renderSitePermissions();
});
