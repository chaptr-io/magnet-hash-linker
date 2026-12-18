# Privacy Policy for Magnet Hash Linker

Last updated: 2026-12-18

## What Data We Handle

Magnet Hash Linker only handles the configuration and link data necessary to send BitTorrent magnet links and `.torrent` files to your chosen torrent client:

- **Client configuration:** Server URLs, optional usernames/passwords, default categories/labels, and download paths you enter in the Settings page.
- **Preferences:** Enabled state, active client selection, default tracker list, paused-add preference, `.torrent` interception toggle, and per-domain category mappings.
- **Page content (opt-in sites only):** On websites where you explicitly grant site access, the extension scans visible page text locally in your browser to detect BitTorrent infohashes and plain-text `magnet:` links.

## How Data Is Stored

- All settings and client credentials are stored **locally on your device** in your browser's local extension storage (`storage.local`).
- Nothing is synced to external cloud servers by the extension.
- Temporary session tokens (such as Transmission's `X-Transmission-Session-Id`) are kept only in browser session memory (`storage.session`) and cleared when the browser closes.

## How Data Is Transmitted

- When you click a detected hash, magnet link, `.torrent` link, or use the right-click context menu, the extension sends that link or `.torrent` file directly from your browser to the torrent client server URL you configured (qBittorrent, Transmission, or Deluge) using the credentials you provided.
- If you select **Local BitTorrent Client**, no network requests are made by the extension; links are handed to your operating system's default `magnet:` handler.

## Third-Party Services & Data Sharing

- Magnet Hash Linker does **not** use analytics, telemetry, crash reporting, or third-party tracking services.
- We do **not** collect, sell, or share any user data with third parties.

## Data Retention and Deletion

- Settings remain on your device until you change them, revoke site permissions in the extension Settings/Popup, clear extension data, or uninstall the extension.

## Changes to This Policy

If this privacy policy changes, the updated version will be published in this repository with a new "Last updated" date.

## Contact

For privacy questions or issues, please open an issue at:
https://github.com/chaptr-io/magnet-hash-linker/issues
