# Magnet Hash Linker

A zero-build Manifest V3 browser extension for **Chrome/Chromium** and **Firefox** that detects BitTorrent infohashes (40-character SHA-1 hex hashes) and plain-text `magnet:?` URIs on web pages, turns them into clickable links, and sends them directly to your torrent client.

## Supported Clients

- **qBittorrent** (WebUI v2 API — ideal for Docker setups)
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
   - Enable/disable the extension
   - Add or remove the current website from your allowlist
   - Switch between qBittorrent, Transmission, Deluge, and your local BitTorrent client
2. Click **Settings & Client Setup** to configure your WebUI URL, credentials, optional category/download path, default trackers, and test your connection.

### qBittorrent Docker Tip
If qBittorrent rejects requests with `401` or `403`, check **Options → Web UI → Security** in qBittorrent:
- Ensure your WebUI URL matches the host/port exposed by Docker (e.g., `http://192.168.1.10:8080` or `http://localhost:8080`).
- If accessing via a custom hostname or reverse proxy, disable **Enable Host header validation** or **Enable Cross-Site Request Forgery (CSRF) protection** if needed.
