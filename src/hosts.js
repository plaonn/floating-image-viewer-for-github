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

export const DEFAULT_TARGET = "https://github.com/plaonn/floating-image-viewer-for-github";

export function isHttpUrl(s) {
  try {
    return /^https?:$/.test(new URL(s).protocol);
  } catch {
    return false;
  }
}

// User-configured toolbar-click address, falling back to the project page.
export async function targetUrl() {
  const { target } = await chrome.storage.sync.get("target");
  return target && isHttpUrl(target) ? target : DEFAULT_TARGET;
}
