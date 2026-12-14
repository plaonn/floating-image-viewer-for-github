// Options page layout: narrow/wide viewports, light/dark, English/Korean, error and focus
// states. Drives the real options page of the unpacked extension in a disposable headless
// Chromium (see lib/chromium.mjs). FIV_SCREENSHOTS=1 also writes PNGs to test-results/.

import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { launchExtensionBrowser } from "./lib/chromium.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const EXT_DIR = path.resolve(process.env.EXT_DIR || ROOT);
const SHOTS = process.env.FIV_SCREENSHOTS === "1" && path.join(ROOT, "test-results");
const LONG_HOST = "https://a-rather-long-subdomain-used-to-check-wrapping.internal-enterprise-ghe.example.com:8443";
const HOSTS = ["https://ghe.example.com", LONG_HOST];

// Render a couple of granted hosts: a real grant needs Chrome's native prompt, which a
// headless test cannot answer.
const stubHosts = (hosts) => {
  if (!location.href.startsWith("chrome-extension://")) return;
  const real = chrome.permissions.getAll.bind(chrome.permissions);
  chrome.permissions.getAll = async () => {
    const r = await real();
    return { ...r, origins: [...r.origins, ...hosts.map((h) => `${h}/*`)] };
  };
};

function luminance(rgb) {
  const [r, g, b] = rgb.match(/[\d.]+/g).slice(0, 3).map(Number).map((c) => {
    c /= 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a, b) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

async function measure(page) {
  return page.evaluate(() => {
    const cs = (sel, el = document.querySelector(sel)) => getComputedStyle(el);
    const W = document.documentElement.clientWidth;
    const outside = [...document.querySelectorAll("body *")]
      .filter((el) => el.getClientRects().length)
      .filter((el) => { const r = el.getBoundingClientRect(); return r.left < -0.5 || r.right > W + 0.5; })
      .map((el) => el.id || el.className || el.tagName);
    const panels = [...document.querySelectorAll(".panel")].map((p) => p.getBoundingClientRect());
    const rowOf = (i) => document.querySelectorAll("#list li")[i];
    const longRow = rowOf(1).getBoundingClientRect();
    const longBtn = rowOf(1).querySelector("button").getBoundingClientRect();
    const img = document.querySelector(".page-header img");
    return {
      scrollW: document.documentElement.scrollWidth, W, outside,
      panels: panels.map((r) => ({ left: r.left, right: r.right, top: r.top, bottom: r.bottom })),
      htmlBg: cs("html").backgroundColor, panelBg: cs(".panel").backgroundColor,
      text: cs("body").color, muted: cs(".help").color, msg: cs("#msg").color, msgBg: cs("#msg").backgroundColor,
      msgShown: document.querySelector("#msg").getClientRects().length > 0,
      save: { bg: cs(".actions .primary").backgroundColor, fg: cs(".actions .primary").color,
        h: document.querySelector(".actions .primary").offsetHeight },
      reset: { bg: cs("#reset").backgroundColor, fg: cs("#reset").color, h: document.querySelector("#reset").offsetHeight },
      remove: { bg: cs("#list button").backgroundColor, fg: cs("#list button").color },
      longRowH: longRow.height, longBtnInside: longBtn.left >= longRow.left && longBtn.right <= longRow.right,
      icon: img.complete && img.naturalWidth > 0, h1: document.querySelector("h1").textContent,
    };
  });
}

const VIEWPORTS = [["narrow", 360, 740], ["wide", 1280, 800]];
const SCHEMES = ["light", "dark"];

for (const lang of ["en", "ko"]) {
  describe(`options layout (${lang})`, () => {
    let b;
    const M = JSON.parse(readFileSync(path.join(EXT_DIR, "_locales", lang, "messages.json"), "utf8"));
    before(async () => { b = await launchExtensionBrowser({ extDir: EXT_DIR, lang }); });
    after(async () => { await b?.close(); });

    for (const [vpName, w, h] of VIEWPORTS) {
      for (const scheme of SCHEMES) {
        test(`${vpName} ${w}px, ${scheme}: no overflow, hierarchy, contrast, error state`, async () => {
          const page = await b.context.newPage();
          await page.setViewportSize({ width: w, height: h });
          await page.emulateMedia({ colorScheme: scheme });
          await page.addInitScript(stubHosts, HOSTS);
          await page.goto(`chrome-extension://${b.extensionId}/src/options.html`);
          await page.waitForFunction(() => document.querySelectorAll("#list li").length === 2, null, { timeout: 15000 });

          let m = await measure(page);
          assert.equal(m.h1, M.extName.message);
          assert.ok(m.icon, "header icon loads from the package");
          assert.equal(m.msgShown, false, "empty error line takes no space");
          assert.equal(m.panels.length, 2);
          assert.ok(m.panels[1].top >= m.panels[0].bottom, "panels stack in one column");
          assert.ok(Math.abs(m.panels[0].left - m.panels[1].left) < 1 && Math.abs(m.panels[0].right - m.panels[1].right) < 1);
          if (w >= 1000) assert.ok(m.panels[0].right - m.panels[0].left <= 640, "readable measure on wide screens");

          // Save is the strongest control; Reset and Remove stay quiet.
          assert.notEqual(m.save.bg, m.reset.bg);
          assert.ok(m.save.h >= m.reset.h);
          assert.match(m.reset.bg, /rgba\(0, 0, 0, 0\)|transparent/);
          assert.match(m.remove.bg, /rgba\(0, 0, 0, 0\)|transparent/);
          assert.ok(contrast(m.save.fg, m.save.bg) >= 4.5, `Save contrast ${contrast(m.save.fg, m.save.bg)}`);
          assert.ok(contrast(m.text, m.panelBg) >= 7, "body text contrast");
          assert.ok(contrast(m.muted, m.panelBg) >= 4.5, "help text contrast");
          assert.ok(contrast(m.reset.fg, m.panelBg) >= 4.5, "Reset contrast");
          assert.ok(contrast(m.remove.fg, m.panelBg) >= 4.5, "Remove contrast");
          if (scheme === "dark") assert.ok(luminance(m.htmlBg) < 0.05 && luminance(m.text) > 0.6, "dark scheme applied");
          else assert.ok(luminance(m.htmlBg) > 0.85, "light scheme applied");

          // Long host wraps inside its row and keeps its Remove button in view.
          assert.ok(m.longBtnInside, "Remove stays inside the long host row");
          if (w <= 400) assert.ok(m.longRowH > 50, "long host wraps onto several lines at narrow width");

          // Error state.
          await page.fill("#target", "javascript:alert(1)");
          await page.press("#target", "Enter");
          m = await measure(page);
          assert.equal(await page.textContent("#msg"), M.optionsInvalidUrl.message);
          assert.ok(m.msgShown, "error is visible");
          assert.ok(contrast(m.msg, m.msgBg) >= 4.5, `error contrast ${contrast(m.msg, m.msgBg)}`);

          // Nothing overflows horizontally, in normal or error state.
          assert.equal(m.scrollW, m.W, "no horizontal scrolling");
          assert.deepEqual(m.outside, [], "no element extends past the viewport");

          if (SHOTS) {
            mkdirSync(SHOTS, { recursive: true });
            await page.screenshot({ path: path.join(SHOTS, `options-${lang}-${vpName}-${scheme}.png`), fullPage: true });
          }
          await page.close();
        });
      }
    }

    test("keyboard focus is clearly visible on every control", async () => {
      const page = await b.context.newPage();
      await page.setViewportSize({ width: 360, height: 740 });
      await page.addInitScript(stubHosts, HOSTS);
      await page.goto(`chrome-extension://${b.extensionId}/src/options.html`);
      await page.waitForFunction(() => document.querySelectorAll("#list li").length === 2, null, { timeout: 15000 });
      const order = [];
      for (let i = 0; i < 5; i++) {
        await page.keyboard.press("Tab");
        order.push(await page.evaluate(() => {
          const el = document.activeElement;
          const s = getComputedStyle(el);
          return { id: el.id, outline: s.outlineStyle, width: parseFloat(s.outlineWidth), text: el.textContent };
        }));
      }
      assert.deepEqual(order.map((o) => o.id || o.text),
        ["target", M.optionsSave.message, "reset", M.optionsRemove.message, M.optionsRemove.message]);
      for (const o of order) {
        assert.notEqual(o.outline, "none", `focus outline on ${o.id || o.text}`);
        assert.ok(o.width >= 2, `outline width on ${o.id || o.text}`);
      }
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `options-${lang}-focus.png`), fullPage: true });
      await page.close();
    });
  });
}
