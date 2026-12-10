const $ = (id) => document.getElementById(id);

function normalize(input) {
  const s = input.trim();
  const url = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
  return url.origin; // scheme + host + port
}

async function load() {
  const { hosts = [] } = await chrome.storage.sync.get("hosts");
  return hosts;
}

async function render() {
  const list = $("list");
  list.textContent = "";
  for (const origin of await load()) {
    const li = document.createElement("li");
    const granted = await chrome.permissions.contains({ origins: [`${origin}/*`] });
    li.append(`${origin}${granted ? "" : " (permission missing)"} `);
    const btn = document.createElement("button");
    btn.textContent = "Remove";
    btn.onclick = async () => {
      const hosts = (await load()).filter((h) => h !== origin);
      await chrome.storage.sync.set({ hosts });
      await chrome.permissions.remove({ origins: [`${origin}/*`] });
      render();
    };
    li.append(btn);
    list.append(li);
  }
}

$("form").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("msg").textContent = "";
  let origin;
  try {
    origin = normalize($("host").value);
  } catch {
    $("msg").textContent = "Invalid address.";
    return;
  }
  // Must be called directly from the user gesture.
  const ok = await chrome.permissions.request({ origins: [`${origin}/*`] });
  if (!ok) {
    $("msg").textContent = "Permission was not granted.";
    return;
  }
  const hosts = await load();
  if (!hosts.includes(origin)) hosts.push(origin);
  await chrome.storage.sync.set({ hosts });
  $("host").value = "";
  render();
});

render();
