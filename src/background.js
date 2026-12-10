import { enabledPatterns, patternOf, targetUrl } from "./hosts.js";

// Registers the content script on every host the user granted.
// github.com itself is covered statically by manifest.json.
const ID_PREFIX = "fiv-";

async function doSync() {
  const registered = await chrome.scripting.getRegisteredContentScripts();
  const old = registered.filter((s) => s.id.startsWith(ID_PREFIX)).map((s) => s.id);
  if (old.length) await chrome.scripting.unregisterContentScripts({ ids: old });

  const scripts = (await enabledPatterns()).map((pattern) => ({
    id: ID_PREFIX + pattern,
    matches: [pattern],
    js: ["src/content.js"],
    css: ["src/content.css"],
    runAt: "document_idle",
    persistAcrossSessions: true,
  }));
  if (scripts.length) await chrome.scripting.registerContentScripts(scripts);
}

// Serialize syncs: concurrent runs would register duplicate script IDs.
let chain = Promise.resolve();
const sync = () => (chain = chain.then(doSync).catch((e) => console.error("[fiv] sync failed", e)));

chrome.runtime.onStartup.addListener(sync);
chrome.permissions.onRemoved.addListener(sync);
chrome.permissions.onAdded.addListener(async ({ origins = [] }) => {
  await sync();
  // Already-open tabs don't get newly registered scripts until reloaded.
  const tabs = await chrome.tabs.query({ url: origins });
  tabs.forEach((t) => chrome.tabs.reload(t.id));
});

// Right-click the toolbar icon on a page → enable/disable the viewer for that domain.
chrome.runtime.onInstalled.addListener(() => {
  sync();
  chrome.contextMenus.create({ id: "enable", title: "Enable on this domain", contexts: ["action"] });
  chrome.contextMenus.create({ id: "disable", title: "Disable on this domain", contexts: ["action"] });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  const pattern = patternOf(info.pageUrl || tab?.url);
  if (!pattern) return;
  if (info.menuItemId === "enable") {
    await chrome.permissions.request({ origins: [pattern] }); // onAdded does the rest
  } else {
    await chrome.permissions.remove({ origins: [pattern] });
    if (tab?.id) chrome.tabs.reload(tab.id);
  }
});

// Left-click the toolbar icon → open the configured address (default: this project's page).
chrome.action.onClicked.addListener(async () => chrome.tabs.create({ url: await targetUrl() }));

// Toolbar icon: colored when the viewer is active on the tab's host, gray otherwise.
// tab.url is only visible for hosts we hold permission for, so unknown hosts stay gray.
const iconPaths = (prefix) => Object.fromEntries([16, 32, 48, 128].map((n) => [n, `icons/${prefix}${n}.png`]));

async function updateIcon(tab) {
  if (tab?.id == null) return;
  const active = new Set([...(await enabledPatterns()), ...(chrome.runtime.getManifest().host_permissions ?? [])]);
  const pattern = patternOf(tab.url);
  const on = !!pattern && active.has(pattern);
  chrome.action.setIcon({ tabId: tab.id, path: iconPaths(on ? "icon" : "icon-gray") }).catch(() => {});
}

async function updateAllIcons() {
  (await chrome.tabs.query({})).forEach(updateIcon);
}

chrome.tabs.onUpdated.addListener((_id, _change, tab) => updateIcon(tab));
chrome.tabs.onActivated.addListener(async ({ tabId }) => updateIcon(await chrome.tabs.get(tabId)));
chrome.permissions.onAdded.addListener(updateAllIcons);
chrome.permissions.onRemoved.addListener(updateAllIcons);
chrome.runtime.onStartup.addListener(updateAllIcons);
chrome.runtime.onInstalled.addListener(updateAllIcons);
