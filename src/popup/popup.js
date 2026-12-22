import {
  getApi,
  loadSettings,
  saveSettings,
  findMatchingDomainCategory,
  getClientLabel,
  getOriginPattern,
  REMOTE_CLIENTS
} from '../shared/defaults.js';

const api = getApi();

const extVersionEl = document.getElementById('extVersion');
if (extVersionEl && api?.runtime?.getManifest) {
  extVersionEl.textContent = `v${api.runtime.getManifest().version}`;
}

const enabledToggle = document.getElementById('enabledToggle');
const currentDomainEl = document.getElementById('currentDomain');
const siteAccessBtn = document.getElementById('siteAccessBtn');
const siteHintEl = document.getElementById('siteHint');
const domainCategorySection = document.getElementById('domainCategorySection');
const domainCategoryForm = document.getElementById('domainCategoryForm');
const categoryDomainInput = document.getElementById('categoryDomainInput');
const categoryValueInput = document.getElementById('categoryValueInput');
const removeCategoryBtn = document.getElementById('removeCategoryBtn');
const categoryHintEl = document.getElementById('categoryHint');
const clientSelect = document.getElementById('clientSelect');
const openOptionsBtn = document.getElementById('openOptionsBtn');

let settings = null;
let currentTabId = null;
let currentHost = '';
let currentOrigin = '';
let currentOriginPattern = '';
let hasSitePermission = false;
let categoryStatusTimer = null;

async function refreshSitePermission() {
  if (!currentOriginPattern || !api.permissions) {
    hasSitePermission = false;
    return;
  }
  try {
    hasSitePermission = await api.permissions.contains({
      origins: [currentOriginPattern]
    });
  } catch {
    hasSitePermission = false;
  }
}

function getMatchingClientWebUi() {
  if (!currentOrigin) return '';
  for (const clientName of REMOTE_CLIENTS) {
    const rawUrl = settings?.clients?.[clientName]?.url;
    if (!rawUrl) continue;
    try {
      if (new URL(rawUrl.trim()).origin === currentOrigin) {
        return getClientLabel(clientName);
      }
    } catch {
      // ignore invalid URL
    }
  }
  return '';
}

function renderSiteState() {
  if (!currentHost) {
    currentDomainEl.textContent = 'Unavailable';
    siteAccessBtn.hidden = true;
    siteHintEl.textContent = 'Not a web page';
    return;
  }

  currentDomainEl.textContent = currentHost;

  const clientWebUi = getMatchingClientWebUi();
  if (clientWebUi) {
    siteAccessBtn.hidden = true;
    siteHintEl.textContent = `${clientWebUi} WebUI (excluded from scanning).`;
    return;
  }

  siteAccessBtn.hidden = false;

  if (!hasSitePermission) {
    siteAccessBtn.textContent = 'Grant Access';
    siteHintEl.textContent = 'No browser permission for this site yet.';
    return;
  }

  siteAccessBtn.textContent = 'Revoke';
  siteHintEl.textContent = settings.enabled
    ? 'Active on this site.'
    : 'Permission granted (extension is disabled).';
}

function setCategoryHint(message, isSuccess = false) {
  categoryHintEl.textContent = message;
  categoryHintEl.classList.toggle('is-success', isSuccess);
}

function renderDomainCategory(statusMessage = '') {
  if (!currentHost || getMatchingClientWebUi()) {
    domainCategorySection.hidden = true;
    return;
  }

  domainCategorySection.hidden = false;

  const match = findMatchingDomainCategory(currentHost, settings);
  const defaultCategory = (settings?.clients?.[settings.activeClient]?.category || '').trim();

  categoryDomainInput.value = match ? match.normalizedDomain : currentHost;
  categoryValueInput.value = match ? match.category : '';
  categoryValueInput.placeholder = defaultCategory
    ? `Default: ${defaultCategory}`
    : 'Category / Label (e.g. linux-isos)';

  removeCategoryBtn.hidden = !match;

  if (categoryStatusTimer) {
    clearTimeout(categoryStatusTimer);
    categoryStatusTimer = null;
  }

  if (statusMessage) {
    setCategoryHint(statusMessage, true);
    categoryStatusTimer = setTimeout(() => {
      renderDomainCategory();
    }, 2000);
    return;
  }

  if (match) {
    setCategoryHint(
      match.normalizedDomain === currentHost
        ? `Mapped to "${match.category}".`
        : `Matched by ${match.normalizedDomain} → "${match.category}".`
    );
  } else if (defaultCategory) {
    setCategoryHint(`Using default category: "${defaultCategory}".`);
  } else {
    setCategoryHint('No category set for this domain.');
  }
}

async function init() {
  settings = await loadSettings();
  enabledToggle.checked = settings.enabled;
  clientSelect.value = settings.activeClient;

  try {
    const [tab] = await api.tabs.query({ active: true, currentWindow: true });
    if (tab?.url && /^https?:\/\//i.test(tab.url)) {
      const parsed = new URL(tab.url);
      currentTabId = tab.id;
      currentHost = parsed.hostname.toLowerCase();
      currentOrigin = parsed.origin;
      currentOriginPattern = getOriginPattern(tab.url);
    }
  } catch {
    currentTabId = null;
    currentHost = '';
    currentOrigin = '';
    currentOriginPattern = '';
  }

  await refreshSitePermission();
  renderSiteState();
  renderDomainCategory();
}

siteAccessBtn.addEventListener('click', async () => {
  if (!currentOriginPattern || !api.permissions) {
    siteHintEl.textContent = 'Browser permissions API is unavailable here. Try Settings → Site Permissions.';
    return;
  }

  if (!hasSitePermission) {
    siteAccessBtn.disabled = true;
    siteHintEl.textContent = 'Requesting permission… (close popup if prompt is hidden)';
    let granted = false;
    try {
      granted = await api.permissions.request({
        origins: [currentOriginPattern]
      });
    } catch {
      siteHintEl.textContent = 'Permission prompt failed in popup. Try Settings → Site Permissions.';
      return;
    } finally {
      siteAccessBtn.disabled = false;
    }
    if (!granted) {
      siteHintEl.textContent = 'Permission not granted. Try Settings → Site Permissions or brave://extensions.';
      return;
    }

    // Inject immediately into the active tab so no reload is needed
    if (currentTabId != null) {
      if (api.scripting) {
        try {
          await api.scripting.insertCSS({
            target: { tabId: currentTabId },
            files: ['src/content/content.css']
          });
          await api.scripting.executeScript({
            target: { tabId: currentTabId },
            files: ['src/content/content.js']
          });
        } catch {
          // Ignore injection errors on restricted pages
        }
      }
      try {
        await api.tabs.sendMessage(currentTabId, { type: 'REACTIVATE' });
      } catch {
        // Ignore if not previously injected
      }
    }
  } else {
    try {
      await api.permissions.remove({
        origins: [currentOriginPattern]
      });
    } catch {
      siteHintEl.textContent = 'Could not revoke permission here. Try Settings → Site Permissions.';
      return;
    }
    if (currentTabId != null && api.tabs?.sendMessage) {
      try {
        await api.tabs.sendMessage(currentTabId, { type: 'DEACTIVATE' });
      } catch {
        // Ignore if content script is not present
      }
    }
  }

  await refreshSitePermission();
  renderSiteState();
});

domainCategoryForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const domain = categoryDomainInput.value.trim().toLowerCase();
  const category = categoryValueInput.value.trim();

  if (!domain) {
    setCategoryHint('Enter a domain or wildcard pattern.');
    return;
  }

  const nextMappings = { ...(settings.domainCategories || {}) };
  if (!category) {
    if (Object.prototype.hasOwnProperty.call(nextMappings, domain)) {
      delete nextMappings[domain];
      settings.domainCategories = nextMappings;
      settings = await saveSettings(settings);
      renderDomainCategory('Mapping removed.');
    } else {
      setCategoryHint('Enter a category name to save.');
    }
    return;
  }

  nextMappings[domain] = category;
  settings.domainCategories = nextMappings;
  settings = await saveSettings(settings);
  renderDomainCategory(`Saved: ${domain} → ${category}`);
});

removeCategoryBtn.addEventListener('click', async () => {
  const domain = categoryDomainInput.value.trim().toLowerCase();
  const match = findMatchingDomainCategory(currentHost, settings);
  const keyToDelete = Object.prototype.hasOwnProperty.call(settings.domainCategories || {}, domain)
    ? domain
    : match?.domain;

  if (!keyToDelete) return;

  const nextMappings = { ...(settings.domainCategories || {}) };
  delete nextMappings[keyToDelete];
  settings.domainCategories = nextMappings;
  settings = await saveSettings(settings);
  renderDomainCategory('Mapping removed.');
});

enabledToggle.addEventListener('change', async () => {
  settings.enabled = enabledToggle.checked;
  settings = await saveSettings(settings);
  renderSiteState();
});

clientSelect.addEventListener('change', async () => {
  settings.activeClient = clientSelect.value;
  settings = await saveSettings(settings);
  renderDomainCategory();
});

openOptionsBtn.addEventListener('click', () => {
  api.runtime.openOptionsPage();
});

init();
