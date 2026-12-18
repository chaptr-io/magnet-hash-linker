# Magnet Hash Linker

A zero-build Manifest V3 browser extension for **Chrome/Chromium** and **Firefox** that detects BitTorrent infohashes (40-character SHA-1 hex hashes) and plain-text `magnet:?` URIs on web pages, turns them into clickable links, and sends them directly to your torrent client.

## Features

- **Opt-in per-site permissions:** Uses `optional_host_permissions` so you grant and revoke access site-by-site from the toolbar popup or Settings.
- **Auto-linking:** Detects standalone 40-character SHA-1 infohashes and plain-text `magnet:?` URIs (including BitTorrent v1 and v2 magnets) as pages load or update dynamically.
- **Link interception & context menu:** Intercepts existing `magnet:` and `.torrent` links on enabled sites (including cookie-authenticated downloads), and adds a right-click **Send to [Client]** menu on links across any page.
- **Per-domain categories/labels:** Assign default categories or labels per domain with subdomain and wildcard matching (e.g., `*.example.com`).
- **Add paused/stopped:** Optionally add remote torrents in a paused/stopped state (supports both qBittorrent v4 and v5+).
- **Visual & audio feedback:** Displays toast notifications and subtle sound cues on success or error.

## Supported Clients

- **qBittorrent** (WebUI v2 API — supports v4.x, v5.x, Docker, and reverse-proxy subpaths)
- **Transmission** (RPC API)
- **Deluge** (Web JSON-RPC API)
- **Local BitTorrent Client** (native `magnet:` OS protocol handler)

## Loading the Extension

### Chrome / Edge / Brave
1. Open `chrome://extensions`
2. Enable **Developer mode** (top right)
3. Click **Load unpacked** and select this directory

### Firefox
1. Open `about:debugging#/runtime/this-firefox`
2. Click **Load Temporary Add-on…**
3. Select `manifest.json` inside this directory

## Configuration

1. Click the extension icon in your browser toolbar to:
   - Enable or disable the extension
   - **Grant Access** or **Revoke** browser permission for the current site
   - Set or remove a per-domain category/label mapping
   - Switch between qBittorrent, Transmission, Deluge, and your local BitTorrent client
2. Click **Settings & Client Setup** to configure your WebUI URL, credentials, optional category/download path, default trackers, site permissions, and test your connection.

### qBittorrent Docker & Reverse-Proxy Tip
Magnet Hash Linker automatically strips `Origin` and `Referer` headers on its own requests to your qBittorrent API endpoint so CSRF checks pass without affecting normal browser tabs. If qBittorrent still rejects requests with `401` or `403`, verify in **Options → Web UI → Security** that your configured URL matches the host/port exposed by Docker or your reverse proxy (including any subpath like `https://nas.example.com/qbt`).

## Development & Tests

Run the built-in Node unit tests (Node 20+, zero dependencies):

```bash
node --test tests/*.test.mjs
```

## Privacy

See [PRIVACY.md](PRIVACY.md). All settings and credentials stay locally in your browser (`storage.local`) and are only sent to the torrent client server you configure.
