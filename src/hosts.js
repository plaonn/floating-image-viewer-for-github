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

// Accepts "www.example.com" (assumes https://) and returns a normalized http(s) URL, or null.
// Other schemes (javascript:, file:, chrome:, ...) are rejected.
export function normalizeUrl(input) {
  const s = (input ?? "").trim();
  if (!s) return null;
  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(s) && !/^[^/]*:\d+(\/|$)/.test(s); // "host:8080" is not a scheme
  try {
    const u = new URL(hasScheme ? s : `https://${s}`);
    return /^https?:$/.test(u.protocol) ? u.href : null;
  } catch {
    return null;
  }
}

// User-configured toolbar-click address, falling back to the project page.
export async function targetUrl() {
  const { target } = await chrome.storage.sync.get("target");
  return normalizeUrl(target) ?? DEFAULT_TARGET;
}
