// Registers the content script on user-registered GitHub Enterprise hosts.
// github.com itself is covered statically by manifest.json.
const ID_PREFIX = "fiv-";

async function doSync() {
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

// Serialize syncs: concurrent runs would register duplicate script IDs.
let chain = Promise.resolve();
function sync() {
  chain = chain.then(doSync).catch((e) => console.error("[fiv] sync failed", e));
  return chain;
}

chrome.runtime.onInstalled.addListener(sync);
chrome.runtime.onStartup.addListener(sync);
chrome.storage.onChanged.addListener((_, area) => area === "sync" && sync());
chrome.permissions.onAdded.addListener(sync);
chrome.permissions.onRemoved.addListener(sync);

// Toolbar icon click opens the options page (where GitHub hosts are registered).
chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());

// Right-click the toolbar icon on a page → enable/disable the viewer for that domain.
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: "enable", title: "Enable on this domain", contexts: ["action"] });
  chrome.contextMenus.create({ id: "disable", title: "Disable on this domain", contexts: ["action"] });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  let origin;
  try {
    const u = new URL(info.pageUrl || tab?.url);
    if (!/^https?:$/.test(u.protocol)) return;
    origin = u.origin;
  } catch {
    return;
  }
  if (origin === "https://github.com") return; // always enabled

  if (info.menuItemId === "enable") {
    // Call request() first (before any other await) so it stays inside the user gesture.
    const ok = await chrome.permissions.request({ origins: [`${origin}/*`] });
    if (!ok) return;
    const { hosts = [] } = await chrome.storage.sync.get("hosts");
    if (!hosts.includes(origin)) hosts.push(origin);
    await chrome.storage.sync.set({ hosts });
    await sync(); // register before reloading so the script is injected
    if (tab?.id) chrome.tabs.reload(tab.id);
  } else if (info.menuItemId === "disable") {
    const { hosts = [] } = await chrome.storage.sync.get("hosts");
    await chrome.storage.sync.set({ hosts: hosts.filter((h) => h !== origin) });
    await chrome.permissions.remove({ origins: [`${origin}/*`] });
    if (tab?.id) chrome.tabs.reload(tab.id);
  }
});
