# Chrome Web Store Listing — Magnet Hash Linker

> Last Updated: 2026-12-18

## Store Listing

**Extension Name** [REQUIRED]
Magnet Hash Linker

**Short Description** [REQUIRED]
Auto-link BitTorrent infohashes on web pages and send them to qBittorrent, Transmission, Deluge, or your local client.

**Detailed Description** [REQUIRED]
Magnet Hash Linker turns plain-text BitTorrent infohashes and magnet URIs on web pages into one-click links and sends them directly to your torrent client.

Key Features:
- Automatically detects 40-character SHA-1 infohashes and plain-text magnet links on sites you choose to enable.
- One-click sending to qBittorrent, Transmission, Deluge, or your local desktop BitTorrent client.
- Intercepts existing magnet: and .torrent links on enabled sites, including authenticated downloads from private sites.
- Right-click any magnet or .torrent link on any page to send it straight to your remote client.
- Per-domain categories and labels with subdomain and wildcard matching (for example, *.example.com).
- Optional paused/stopped mode when adding torrents, customizable default trackers, and instant visual/audio confirmation.

How to Use:
1. Open Settings & Client Setup from the toolbar popup and enter your qBittorrent, Transmission, or Deluge server URL and credentials, then click Test Connection.
2. Visit any site where you want infohashes linked, click the toolbar icon, and click Grant Access.
3. Click any highlighted infohash, magnet link, or .torrent link to send it straight to your client.

Privacy First:
Magnet Hash Linker never requests access to all websites by default. You grant and revoke access site-by-site, and all settings and credentials stay locally in your browser and are only sent to the torrent client you configure.

Support & Source Code:
https://github.com/chaptr-io/magnet-hash-linker/issues

**Category** [REQUIRED]
Tools (under Productivity)

**Single Purpose** [REQUIRED]
Detects BitTorrent infohashes and magnet/.torrent links on user-approved web pages and sends them to the user's configured torrent client.

**Primary Language** [REQUIRED]
English

## Graphics & Assets

| Asset | Dimensions | Status | Filename |
|-------|-----------|--------|----------|
| Store Icon [REQUIRED] | 128×128 PNG | ✅ Ready | `store-assets/store-icon-128x128.png` |
| Screenshot 1 [REQUIRED] | 1280×800 | 🟡 Verify against latest UI | `store-assets/screenshot-1-demo.png` |
| Screenshot 2 [RECOMMENDED] | 1280×800 | 🟡 Refresh (neutral placeholder) | `store-assets/screenshot-2-popup.png` |
| Screenshot 3 [RECOMMENDED] | 1280×800 | 🟡 Refresh (neutral placeholder) | `store-assets/screenshot-3-options.png` |
| Small Promo Tile [RECOMMENDED] | 440×280 | ✅ Ready | `store-assets/promo-small-440x280.png` |
| Marquee Promo Tile | 1400×560 | ✅ Ready | `store-assets/promo-marquee-1400x560.png` |

### Screenshot Notes
- `screenshot-2-popup.png` and `screenshot-3-options.png` should be checked/retaken if they still show the old `audiobookbay.*` placeholder text.

## Permissions Justification

| Permission | Type | Justification |
|------------|------|---------------|
| `storage` | permissions | Stores user preferences, configured torrent client URLs/credentials, default trackers, and per-domain category mappings locally on the device. |
| `activeTab` | permissions | Reads the active tab's hostname when the user opens the toolbar popup (to display site access status and domain category controls) or clicks the right-click context menu (to apply domain categories and show confirmation feedback). |
| `scripting` | permissions | Registers and injects the infohash-linking script only on websites the user explicitly approves, and displays confirmation toast feedback after right-click context menu actions. |
| `contextMenus` | permissions | Adds a "Send to [Client]" item to the link right-click menu so users can send magnet and .torrent links to their configured torrent client from any page. |
| `declarativeNetRequestWithHostAccess` | permissions | Removes browser `Origin` and `Referer` headers strictly on extension-initiated API requests to the user's configured qBittorrent WebUI (for which the user has granted host access) so authenticated requests succeed without weakening CSRF protection for normal browser tabs. |
| `http://*/*`, `https://*/*` | optional_host_permissions | Requested dynamically on a per-site basis only when the user explicitly clicks "Grant Access" for a website or saves/tests a remote torrent client URL. Never granted automatically for all sites. |

## Privacy & Data Use

### Data Collection

**Does the extension collect user data?** No (all configuration and credentials remain in local browser storage and are transmitted only to the user's own configured torrent client).

| Data Type | Collected? | Transmitted Off-Device? | Purpose | Shared with Third Parties? |
|-----------|-----------|------------------------|---------|---------------------------|
| Personally identifiable info | No | No | — | No |
| Health info | No | No | — | No |
| Financial info | No | No | — | No |
| Authentication info | Stored locally only | Sent only to user-configured torrent client URL | Authenticating with user's qBittorrent/Transmission/Deluge server | No |
| Personal communications | No | No | — | No |
| Location | No | No | — | No |
| Web history | No | No | — | No |
| User activity | No | No | — | No |
| Website content | Scanned locally on opt-in sites only | Selected magnet/.torrent sent only to user-configured client | Linking BitTorrent infohashes and sending torrents | No |

### Data Use Certification
- [x] Data is NOT sold to third parties
- [x] Data is NOT used for purposes unrelated to the extension's core functionality
- [x] Data is NOT used for creditworthiness or lending purposes

## Privacy Policy

**Privacy Policy URL** [REQUIRED]
https://github.com/chaptr-io/magnet-hash-linker/blob/main/PRIVACY.md

## Distribution

**Visibility**: Public
**Regions**: All regions

## Developer Info

**Publisher Name** [REQUIRED]
chaptr-io

**Contact Email** [REQUIRED]
*(Fill in monitored developer contact email in Chrome Developer Dashboard)*

**Support URL / Email** [RECOMMENDED]
https://github.com/chaptr-io/magnet-hash-linker/issues

**Homepage URL** [RECOMMENDED]
https://github.com/chaptr-io/magnet-hash-linker

## Version History

| Version | Date | Changes | Status |
|---------|------|---------|--------|
| 1.0.6 | 2026-12-19 | Replace `audiobooks` placeholder examples with `linux-isos` in popup and options UI. | Draft |
| 1.0.5 | 2026-12-19 | Fix Test Connection sender validation for options tab; switch to `declarativeNetRequestWithHostAccess`. | Draft |
| 1.0.4 | 2026-12-18 | Patch version bump. | Published |
| 1.0.3 | 2026-12-18 | Firefox MV3 compatibility fixes; qBittorrent v5 `stopped` support and scoped DNR rules; hardened context menu & toast feedback; content script performance and UX fixes. | Published |
| 1.0.2 | 2026-12-18 | Display extension version in popup and settings UI. | Published |
| 1.0.1 | 2026-12-18 | Shortened manifest description for Chrome Web Store. | Published |
| 1.0.0 | 2026-12-02 | Initial release. | Published |

## Review Notes

### Known Issues / Limitations
- For Mozilla Add-ons (AMO) publication, consider updating `browser_specific_settings.gecko.id` from `magnet-hash-linker@local` to a domain-scoped ID or UUID before first public AMO submission.
