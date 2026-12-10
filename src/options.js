import { enabledPatterns, DEFAULT_TARGET, normalizeUrl } from "./hosts.js";

const $ = (id) => document.getElementById(id);
$("default").textContent = DEFAULT_TARGET;

const { target = "" } = await chrome.storage.sync.get("target");
$("target").value = target;

$("form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const raw = $("target").value.trim();
  const v = normalizeUrl(raw);
  if (raw && !v) {
    $("msg").textContent = "Only http(s) addresses are allowed.";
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
  if (!patterns.length) list.append(Object.assign(document.createElement("li"), { textContent: "(none)" }));
  for (const p of patterns) {
    const li = document.createElement("li");
    li.append(p.replace(/\/\*$/, "") + " ");
    const b = document.createElement("button");
    b.textContent = "Remove";
    b.onclick = () => chrome.permissions.remove({ origins: [p] });
    li.append(b);
    list.append(li);
  }
}
chrome.permissions.onAdded.addListener(renderHosts);
chrome.permissions.onRemoved.addListener(renderHosts);
renderHosts();
