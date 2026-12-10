import { enabledPatterns, patternOf } from "./hosts.js";

const $ = (id) => document.getElementById(id);
const label = (p) => p.replace(/\/\*$/, "");

const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
const current = patternOf(tab?.url);
const fixed = chrome.runtime.getManifest().host_permissions ?? [];

async function render() {
  const enabled = await enabledPatterns();
  const list = $("list");
  list.textContent = "";
  if (!enabled.length) list.append(Object.assign(document.createElement("li"), { textContent: "(none)" }));
  for (const p of enabled) {
    const li = document.createElement("li");
    li.append(label(p) + " ");
    const b = document.createElement("button");
    b.textContent = "Remove";
    b.onclick = async () => {
      await chrome.permissions.remove({ origins: [p] });
      if (p === current && tab?.id) chrome.tabs.reload(tab.id);
      render();
    };
    li.append(b);
    list.append(li);
  }

  const btn = $("toggle");
  $("host").textContent = current ? label(current) : "This page";
  if (!current) {
    $("state").textContent = "Not an http(s) page.";
    btn.hidden = true;
  } else if (fixed.includes(current)) {
    $("state").textContent = "Always enabled.";
    btn.hidden = true;
  } else {
    const on = enabled.includes(current);
    $("state").textContent = on ? "Enabled on this domain." : "Disabled on this domain.";
    btn.hidden = false;
    btn.textContent = on ? "Disable on this domain" : "Enable on this domain";
    btn.onclick = async () => {
      if (on) {
        await chrome.permissions.remove({ origins: [current] });
        if (tab?.id) chrome.tabs.reload(tab.id);
        render();
      } else {
        // Background's onAdded syncs and reloads the tab (the popup may close on the prompt).
        await chrome.permissions.request({ origins: [current] });
        render();
      }
    };
  }
}
render();
