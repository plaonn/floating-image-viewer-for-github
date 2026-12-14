// Options page and toolbar-menu localization, plus options behaviour (save, reset, invalid URL).
//
// Loads the real unpacked extension into a disposable headless Chromium (see lib/chromium.mjs)
// with a forced UI language, and drives the actual options page. No network is used.
//
// Run: npm test   (EXT_DIR=/path/to/extension overrides the extension under test)

import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { launchExtensionBrowser } from "./lib/chromium.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const EXT_DIR = path.resolve(process.env.EXT_DIR || ROOT);
const DEFAULT_TARGET = "https://github.com/plaonn/floating-image-viewer-for-github";

const messagesOf = (dir, loc) => JSON.parse(readFileSync(path.join(dir, "_locales", loc, "messages.json"), "utf8"));
const EN = messagesOf(EXT_DIR, "en");
const KO = messagesOf(EXT_DIR, "ko");

// Resolve a message the way chrome.i18n does for the named placeholders we use.
function render(messages, key, subs = []) {
  const { message, placeholders = {} } = messages[key];
  return message.replace(/\$([A-Za-z0-9_]+)\$/g, (_, name) => {
    const content = placeholders[name.toLowerCase()].content; // "$1"
    return subs[Number(content.slice(1)) - 1];
  });
}

// Strings a translator would recognise; hardcoded so the test is not just echoing the JSON.
const SPOT = {
  en: { save: "Save", reset: "Reset to default", none: "(none)", menu: "Enable on this domain", lang: "en" },
  ko: { save: "저장", reset: "기본값으로 재설정", none: "(없음)", menu: "이 도메인에서 사용", lang: "ko" },
};

const LOCALES = [
  // [Chrome UI language, expected messages, expected spot strings]
  ["en", EN, SPOT.en],
  ["ko", KO, SPOT.ko],
  ["ko-KR", KO, SPOT.ko],
  ["fr", EN, SPOT.en], // no French messages → manifest default_locale (en)
  ["ja", EN, SPOT.en],
];

async function openOptions(b, initScript) {
  const page = await b.context.newPage();
  if (initScript) await page.addInitScript(initScript);
  await page.goto(`chrome-extension://${b.extensionId}/src/options.html`);
  await page.waitForFunction(() => document.querySelector("#list li"));
  return page;
}

const snapshot = (page) =>
  page.evaluate(() => {
    const q = (s) => document.querySelector(s);
    const help = q("#hosts-help");
    return {
      lang: document.documentElement.lang,
      uiLanguage: chrome.i18n.getUILanguage(),
      title: document.title,
      headings: [...document.querySelectorAll("h2")].map((h) => h.textContent),
      toolbarHelp: q("[data-i18n=optionsToolbarHelp]").textContent,
      label: q("label[for=target]").textContent,
      placeholder: q("#target").placeholder,
      save: q("form button:not([type=button])").textContent,
      reset: q("#reset").textContent,
      defaultLine: q("#default-line").textContent,
      defaultSpan: q("#default")?.textContent,
      hostsHelp: help.textContent,
      hostsHelpNodes: [...help.childNodes].map((n) => (n.nodeType === 3 ? "#text" : n.nodeName)),
      code: [...help.querySelectorAll("code")].map((c) => c.textContent),
      list: [...document.querySelectorAll("#list li")].map((li) => li.textContent),
      bodyText: document.body.innerText,
    };
  });

for (const [uiLang, M, spot] of LOCALES) {
  describe(`options page, Chrome UI language ${uiLang}`, () => {
    let b;
    before(async () => { b = await launchExtensionBrowser({ extDir: EXT_DIR, lang: uiLang }); });
    after(async () => { await b?.close(); });

    test("all visible copy is localized and the document language is set", async () => {
      const page = await openOptions(b);
      const s = await snapshot(page);
      assert.ok(s.uiLanguage.toLowerCase().startsWith(uiLang.slice(0, 2)), `Chrome UI language ${s.uiLanguage}`);
      assert.equal(s.lang, spot.lang);
      assert.equal(s.title, render(M, "optionsTitle"));
      assert.deepEqual(s.headings, [render(M, "optionsToolbarHeading"), render(M, "optionsHostsHeading")]);
      assert.equal(s.toolbarHelp, render(M, "optionsToolbarHelp"));
      assert.equal(s.label, render(M, "optionsTargetLabel"));
      assert.equal(await page.getByLabel(render(M, "optionsTargetLabel")).getAttribute("id"), "target");
      assert.equal(s.placeholder, render(M, "optionsTargetPlaceholder"));
      assert.equal(s.save, spot.save);
      assert.equal(s.reset, spot.reset);
      // URL and inline code are inserted as text/elements around the localized sentence.
      assert.equal(s.defaultLine, render(M, "optionsDefault", [DEFAULT_TARGET]));
      assert.equal(s.defaultSpan, DEFAULT_TARGET);
      assert.equal(s.hostsHelp, render(M, "optionsHostsHelp", ["github.com", spot.menu]));
      assert.deepEqual(s.code, ["github.com"]);
      assert.deepEqual(s.hostsHelpNodes.filter((n) => n !== "#text"), ["CODE"], "only one element: the inline code");
      assert.deepEqual(s.list, [spot.none]);
      if (spot.lang === "ko") {
        for (const english of ["Toolbar icon", "Enabled hosts", "Save", "Reset", "Default:", "always enabled", "(none)"]) {
          assert.ok(!s.bodyText.includes(english), `English left in Korean UI: ${english}`);
        }
      }
      await page.close();
    });

    test("toolbar context-menu titles use the same language as the options help", async () => {
      const w = b.worker();
      const titles = await w.evaluate(() => [chrome.i18n.getMessage("menuEnable"), chrome.i18n.getMessage("menuDisable")]);
      assert.deepEqual(titles, [render(M, "menuEnable"), render(M, "menuDisable")]);
      assert.equal(titles[0], spot.menu);
    });

    test("invalid address shows a localized error and changes nothing", async () => {
      const page = await openOptions(b);
      await page.evaluate(() => chrome.storage.sync.clear());
      for (const bad of ["javascript:alert(1)", "ftp://example.com/x", "file:///etc/hosts"]) {
        await page.fill("#target", bad);
        await page.click("form button:not([type=button])");
        assert.equal(await page.textContent("#msg"), render(M, "optionsInvalidUrl"));
        assert.equal(await page.inputValue("#target"), bad, "input left for correction");
        assert.deepEqual(await page.evaluate(() => chrome.storage.sync.get("target")), {});
      }
      await page.close();
    });

    test("save normalizes and persists; reset and empty save clear it", async () => {
      let page = await openOptions(b);
      await page.evaluate(() => chrome.storage.sync.clear());
      await page.fill("#target", "javascript:void 0");
      await page.press("#target", "Enter");
      assert.equal(await page.textContent("#msg"), render(M, "optionsInvalidUrl"));

      await page.fill("#target", "  www.example.com/path ");
      await page.press("#target", "Enter"); // Enter submits like Save
      await page.waitForFunction(() => chrome.storage.sync.get("target").then((r) => !!r.target));
      assert.deepEqual(await page.evaluate(() => chrome.storage.sync.get("target")), { target: "https://www.example.com/path" });
      assert.equal(await page.inputValue("#target"), "https://www.example.com/path");
      assert.equal(await page.textContent("#msg"), "", "error cleared after a valid save");

      await page.reload();
      await page.waitForFunction(() => document.querySelector("#target").value);
      assert.equal(await page.inputValue("#target"), "https://www.example.com/path", "persists across reload");

      await page.fill("#target", "http://ghe.example.com:8080");
      await page.click("form button:not([type=button])");
      await page.waitForFunction(() => chrome.storage.sync.get("target").then((r) => r.target?.startsWith("http://ghe")));
      assert.deepEqual(await page.evaluate(() => chrome.storage.sync.get("target")), { target: "http://ghe.example.com:8080/" });

      await page.click("#reset");
      await page.waitForFunction(() => chrome.storage.sync.get("target").then((r) => !r.target));
      assert.equal(await page.inputValue("#target"), "");
      assert.equal(await page.textContent("#msg"), "");

      await page.fill("#target", "https://example.org");
      await page.click("form button:not([type=button])");
      await page.waitForFunction(() => chrome.storage.sync.get("target").then((r) => !!r.target));
      await page.fill("#target", "   ");
      await page.click("form button:not([type=button])");
      await page.waitForFunction(() => chrome.storage.sync.get("target").then((r) => !r.target));
      assert.equal(await page.inputValue("#target"), "");
      await page.close();
    });

    // Granting an optional host needs Chrome's native permission prompt, which a headless
    // test cannot answer, so the permissions API is stubbed here to render one granted host.
    test("enabled host row: localized Remove button (permissions API stubbed)", async () => {
      const page = await openOptions(b, () => {
        if (!location.href.startsWith("chrome-extension://")) return;
        const real = chrome.permissions.getAll.bind(chrome.permissions);
        chrome.permissions.getAll = async () => {
          const r = await real();
          return { ...r, origins: [...r.origins, "https://ghe.example.com/*"] };
        };
        chrome.permissions.remove = async (p) => { window.__removed = p; return true; };
      });
      const s = await snapshot(page);
      assert.deepEqual(s.list, [`https://ghe.example.com ${render(M, "optionsRemove")}`]);
      const btn = page.locator("#list button");
      assert.equal(await btn.textContent(), spot === SPOT.ko ? "제거" : "Remove");
      assert.equal(await btn.getAttribute("aria-label"), render(M, "optionsRemoveHost", ["https://ghe.example.com"]));
      await btn.click();
      assert.deepEqual(await page.evaluate(() => window.__removed), { origins: ["https://ghe.example.com/*"] });
      await page.close();
    });
  });
}

describe("locale files and manifest", () => {
  const srcFiles = ["src/options.html", "src/options.js", "src/background.js", "src/i18n.js", "src/content.js"];
  const src = Object.fromEntries(srcFiles.map((f) => [f, readFileSync(path.join(EXT_DIR, f), "utf8")]));

  test("en and ko define the same keys and placeholders", () => {
    assert.deepEqual(Object.keys(KO).sort(), Object.keys(EN).sort());
    for (const k of Object.keys(EN)) {
      assert.deepEqual(Object.keys(KO[k].placeholders ?? {}).sort(), Object.keys(EN[k].placeholders ?? {}).sort(), k);
      for (const [loc, M] of [["en", EN], ["ko", KO]]) {
        const used = [...M[k].message.matchAll(/\$([A-Za-z0-9_]+)\$/g)].map((m) => m[1].toLowerCase()).sort();
        assert.deepEqual(used, Object.keys(M[k].placeholders ?? {}).sort(), `${loc}.${k} placeholders`);
      }
    }
  });

  test("every key referenced by the extension exists in both locales", () => {
    const keys = new Set();
    for (const text of Object.values(src)) {
      for (const m of text.matchAll(/data-i18n(?:-placeholder)?="([A-Za-z0-9_]+)"/g)) keys.add(m[1]);
      for (const m of text.matchAll(/\b(?:t|msg|fillText\([^,]+,)\s*\(?\s*"([A-Za-z0-9_]+)"/g)) keys.add(m[1]);
    }
    const manifest = readFileSync(path.join(EXT_DIR, "manifest.json"), "utf8");
    for (const m of manifest.matchAll(/__MSG_([A-Za-z0-9_]+)__/g)) keys.add(m[1]);
    for (const k of ["menuEnable", "menuDisable", "optionsHostsHelp", "optionsDefault", "langCode"]) {
      assert.ok(keys.has(k), `expected reference to ${k}`);
    }
    for (const k of keys) {
      assert.ok(EN[k], `en missing ${k}`);
      assert.ok(KO[k], `ko missing ${k}`);
    }
  });

  test("context menus and the options page take their copy from i18n only", () => {
    const bg = src["src/background.js"];
    assert.match(bg, /title: msg\("menuEnable"/);
    assert.match(bg, /title: msg\("menuDisable"/);
    // Locale text is never parsed as HTML.
    for (const f of ["src/options.js", "src/i18n.js"]) {
      assert.doesNotMatch(src[f], /innerHTML|outerHTML|insertAdjacentHTML|document\.write|DOMParser/, f);
    }
  });

  test("manifest is self-contained: every referenced file ships in the package dirs", () => {
    const m = JSON.parse(readFileSync(path.join(EXT_DIR, "manifest.json"), "utf8"));
    const refs = [
      ...Object.values(m.icons),
      ...Object.values(m.action.default_icon),
      m.background.service_worker,
      ...m.content_scripts.flatMap((c) => [...c.js, ...c.css]),
      m.options_ui.page,
      `_locales/${m.default_locale}/messages.json`,
    ];
    // background.js also registers these and uses the colored icons at runtime.
    refs.push("src/content.js", "src/content.css", ...[16, 32, 48, 128].map((n) => `icons/icon${n}.png`));
    // Module imports of the shipped scripts.
    for (const f of ["src/background.js", "src/options.js"]) {
      for (const imp of src[f].matchAll(/from "\.\/([^"]+)"/g)) refs.push(`src/${imp[1]}`);
    }
    refs.push("src/hosts.js");
    // Local assets of the options page (stylesheet, header icon); remote URLs are not allowed.
    for (const [, url] of src["src/options.html"].matchAll(/(?:href|src)="([^"]+)"/g)) {
      assert.ok(!/^[a-z]+:|^\/\//i.test(url), `remote asset in options.html: ${url}`);
      refs.push(path.posix.normalize(`src/${url}`));
    }
    for (const r of refs) {
      assert.ok(/^(manifest\.json|_locales|src|icons)\//.test(r) || r === "manifest.json", `outside package dirs: ${r}`);
      assert.ok(existsSync(path.join(EXT_DIR, r)), `missing ${r}`);
    }
    assert.deepEqual(readdirSync(path.join(EXT_DIR, "_locales")).sort(), ["en", "ko"]);
  });
});

// Builds the same ZIP the release workflow builds and loads the extracted copy, proving the
// package works on its own (e.g. installed on another PC).
const hasZip = (() => {
  try { execFileSync("zip", ["-v"], { stdio: "ignore" }); execFileSync("unzip", ["-v"], { stdio: "ignore" }); return true; }
  catch { return false; }
})();

describe("release ZIP", { skip: !hasZip && "zip/unzip not available" }, () => {
  let dir, b;
  before(async () => {
    dir = mkdtempSync(path.join(tmpdir(), "fiv-zip-"));
    const zip = path.join(dir, "ext.zip");
    execFileSync("zip", ["-qr", zip, "manifest.json", "_locales", "src", "icons", "-x", "*.DS_Store"], { cwd: EXT_DIR });
    execFileSync("unzip", ["-q", zip, "-d", path.join(dir, "ext")]);
    b = await launchExtensionBrowser({ extDir: path.join(dir, "ext"), lang: "ko" });
  });
  after(async () => {
    await b?.close();
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  test("contains only extension files and loads with Korean options", async () => {
    const listing = execFileSync("unzip", ["-Z1", path.join(dir, "ext.zip")], { encoding: "utf8" }).split("\n").filter(Boolean);
    assert.ok(listing.every((f) => /^(manifest\.json|_locales\/|src\/|icons\/)/.test(f)), "unexpected file in ZIP");
    assert.ok(!listing.some((f) => /tests\/|node_modules|package/.test(f)));
    const page = await openOptions(b);
    const s = await snapshot(page);
    assert.equal(s.lang, "ko");
    assert.equal(s.save, "저장");
    assert.deepEqual(s.list, ["(없음)"]);
    await page.close();
  });
});
