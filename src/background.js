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
// Titles follow Chrome's UI language (ko, else en); rebuilt on startup so a language change
// is picked up after a browser restart.
const msg = (key, fallback) => chrome.i18n.getMessage(key) || fallback;
async function createMenus() {
  await chrome.contextMenus.removeAll();
  chrome.contextMenus.create({ id: "enable", title: msg("menuEnable", "Enable on this domain"), contexts: ["action"] });
  chrome.contextMenus.create({ id: "disable", title: msg("menuDisable", "Disable on this domain"), contexts: ["action"] });
}
chrome.runtime.onInstalled.addListener(() => {
  sync();
  createMenus();
});
chrome.runtime.onStartup.addListener(createMenus);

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

// Toolbar icon: gray by default (manifest). The content script only runs on enabled hosts and
// pings us on load, so we turn that tab's icon to color. Chrome may reset tab-specific state on
// navigation, so we re-apply it while the tab stays on the same (permitted) origin.
const iconPaths = Object.fromEntries([16, 32, 48, 128].map((n) => [n, `/icons/icon${n}.png`]));
const activeTabs = new Map(); // tabId -> origin (service worker lifetime only)

const colorize = (tabId) =>
  chrome.action.setIcon({ tabId, path: iconPaths }).catch((e) => console.error("[fiv] setIcon", e));

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg?.type !== "active" || sender.tab?.id == null) return;
  activeTabs.set(sender.tab.id, new URL(sender.url).origin);
  colorize(sender.tab.id);
});

chrome.tabs.onUpdated.addListener((tabId, _change, tab) => {
  const origin = activeTabs.get(tabId);
  if (!origin) return;
  // tab.url is only visible for hosts we hold permission for; otherwise the tab left our hosts.
  if (tab.url && new URL(tab.url).origin === origin) colorize(tabId);
  else activeTabs.delete(tabId);
});
chrome.tabs.onRemoved.addListener((tabId) => activeTabs.delete(tabId));
