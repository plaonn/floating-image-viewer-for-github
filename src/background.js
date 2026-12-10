// Registers the content script on user-registered GitHub Enterprise hosts.
// github.com itself is covered statically by manifest.json.
const ID_PREFIX = "fiv-";

async function sync() {
  const { hosts = [] } = await chrome.storage.sync.get("hosts");
  const registered = await chrome.scripting.getRegisteredContentScripts();
  const old = registered.filter((s) => s.id.startsWith(ID_PREFIX)).map((s) => s.id);
  if (old.length) await chrome.scripting.unregisterContentScripts({ ids: old });

  const scripts = [];
  for (const origin of hosts) {
    const pattern = `${origin}/*`;
    if (!(await chrome.permissions.contains({ origins: [pattern] }))) continue;
    scripts.push({
      id: ID_PREFIX + origin,
      matches: [pattern],
      js: ["src/content.js"],
      css: ["src/content.css"],
      runAt: "document_idle",
      persistAcrossSessions: true,
    });
  }
  if (scripts.length) await chrome.scripting.registerContentScripts(scripts);
}

chrome.runtime.onInstalled.addListener(sync);
chrome.runtime.onStartup.addListener(sync);
chrome.storage.onChanged.addListener((_, area) => area === "sync" && sync());
chrome.permissions.onAdded.addListener(sync);
chrome.permissions.onRemoved.addListener(sync);

// Toolbar icon click opens the options page (where GitHub hosts are registered).
chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());
