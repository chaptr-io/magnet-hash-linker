/**
 * Build a standard magnet URI from an infohash (40-char hex or 32-char base32)
 * or pass through an existing magnet:? URI.
 */
export function buildMagnetUri(input, { displayName = '', trackers = [] } = {}) {
  const trimmed = input.trim();
  if (/^magnet:\?/i.test(trimmed)) {
    return trimmed;
  }

  const params = new URLSearchParams();
  if (displayName) {
    params.append('dn', displayName.trim());
  }
  for (const tr of trackers) {
    const clean = tr.trim();
    if (clean) params.append('tr', clean);
  }

  const query = params.toString();
  return `magnet:?xt=urn:btih:${trimmed.toLowerCase()}${query ? `&${query}` : ''}`;
}
