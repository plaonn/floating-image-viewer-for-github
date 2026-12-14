import { enabledPatterns, DEFAULT_TARGET, normalizeUrl } from "./hosts.js";
import { t, fillText } from "./i18n.js";

const $ = (id) => document.getElementById(id);

// Localize static UI. Messages are only ever inserted as text, never parsed as HTML.
document.documentElement.lang = t("langCode", "en");
document.title = t("optionsTitle", document.title);
for (const el of document.querySelectorAll("[data-i18n]")) el.textContent = t(el.dataset.i18n, el.textContent);
for (const el of document.querySelectorAll("[data-i18n-placeholder]")) {
  el.placeholder = t(el.dataset.i18nPlaceholder, el.placeholder);
}
$("default").textContent = DEFAULT_TARGET;
fillText($("default-line"), "optionsDefault", [$("default")]);
fillText($("hosts-help"), "optionsHostsHelp", [
  Object.assign(document.createElement("code"), { textContent: "github.com" }),
  t("menuEnable", "Enable on this domain"),
]);

const { target = "" } = await chrome.storage.sync.get("target");
$("target").value = target;

$("form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const raw = $("target").value.trim();
  const v = normalizeUrl(raw);
  if (raw && !v) {
    $("msg").textContent = t("optionsInvalidUrl", "Only http(s) addresses are allowed.");
    return;
  }
  $("msg").textContent = "";
  $("target").value = v ?? "";
  await (v ? chrome.storage.sync.set({ target: v }) : chrome.storage.sync.remove("target"));
});

$("reset").onclick = async () => {
  await chrome.storage.sync.remove("target");
  $("target").value = "";
  $("msg").textContent = "";
};

async function renderHosts() {
  const list = $("list");
  list.textContent = "";
  const patterns = await enabledPatterns();
  if (!patterns.length) list.append(Object.assign(document.createElement("li"), { textContent: t("optionsNoHosts", "(none)") }));
  for (const p of patterns) {
    const li = document.createElement("li");
    const host = p.replace(/\/\*$/, "");
    li.append(host + " ");
    const b = document.createElement("button");
    b.textContent = t("optionsRemove", "Remove");
    b.setAttribute("aria-label", t("optionsRemoveHost", `Remove ${host}`, [host]));
    b.onclick = () => chrome.permissions.remove({ origins: [p] });
    li.append(b);
    list.append(li);
  }
}
chrome.permissions.onAdded.addListener(renderHosts);
chrome.permissions.onRemoved.addListener(renderHosts);
renderHosts();
