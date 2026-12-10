// Chrome's granted permissions are the single source of truth for enabled hosts.
export async function enabledPatterns() {
  const { origins = [] } = await chrome.permissions.getAll();
  const fixed = new Set(chrome.runtime.getManifest().host_permissions ?? []);
  return origins.filter((o) => !fixed.has(o)); // e.g. "https://ghe.example.com/*"
}

export function patternOf(url) {
  try {
    const u = new URL(url);
    return /^https?:$/.test(u.protocol) ? `${u.origin}/*` : null;
  } catch {
    return null;
  }
}
