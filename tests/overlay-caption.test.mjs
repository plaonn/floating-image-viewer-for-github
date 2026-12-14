// End-to-end regression tests for the viewer's alt-text caption.
//
// Loads the real unpacked extension into Playwright's own Chromium with a throwaway
// profile (never the user's browser or profile). Every request is intercepted:
// https://github.com/fiv-test/* is served from the local fixture below and everything
// else is aborted, so the content script runs exactly as it would on github.com
// without touching the network.
//
// Run: npm test   (EXT_DIR=/path/to/extension overrides the extension under test)

import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const EXT_DIR = path.resolve(process.env.EXT_DIR || ROOT);
const ONLY_BASELINE = process.env.FIV_BASELINE === "1"; // run only no-caption checks
const PAGE_URL = "https://github.com/fiv-test/issue";

const LONG =
  "A long description of a screenshot that shows the settings dialog, the sidebar with " +
  "several sections expanded, the toolbar with its overflow menu open, and a highlighted " +
  "warning banner near the bottom explaining that the configuration could not be saved.";
const HUGE = Array.from({ length: 60 }, (_, i) => `Sentence ${i + 1} of a very long alt text.`).join(" ");
const TOKEN = "x".repeat(600);
const HTMLISH = `<b onmouseover="window.__pwned=1">bold</b> & "quotes" <img src=x onerror="window.__pwned=1">`;
// Fits on two lines at 1280px but needs more at 360px.
const MEDIUM =
  "Medium description that fits comfortably within two lines on a wide desktop window " +
  "but needs to wrap onto more lines on a phone.";

// [id, alt attribute (null = absent), wrapping link?]
const IMAGES = [
  ["short", "Short caption", false],
  ["long", LONG, false],
  ["none", null, false],
  ["empty", "", false],
  ["blank", "   \n\t  ", false],
  ["html", HTMLISH, false],
  ["token", TOKEN, false],
  ["huge", HUGE, false],
  ["medium", MEDIUM, false],
  ["linked", "Linked image caption", true],
];

const escAttr = (s) =>
  s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const FIXTURE = `<!doctype html><html><head><meta charset="utf-8"><title>fixture</title>
<style>body{margin:0;font:14px sans-serif} .markdown-body img{width:160px;height:90px;display:block;margin:8px}</style>
</head><body><div style="height:60px">header</div><div class="markdown-body">
${IMAGES.map(([id, alt, linked]) => {
  const altAttr = alt === null ? "" : ` alt="${escAttr(alt)}"`;
  const img = `<img id="${id}" src="/fiv-test/img/${id}.svg"${altAttr}>`;
  return linked ? `<a href="https://example.com/${id}" target="_blank">${img}</a>` : img;
}).join("\n")}
</div><div style="height:2000px"></div></body></html>`;

const svg = (id) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1000" viewBox="0 0 1600 1000">` +
  `<rect width="1600" height="1000" fill="#3b82f6"/><text x="80" y="200" font-size="120" fill="#fff">${id}</text></svg>`;

async function launch(lang) {
  // Spawn Playwright's bundled Chromium directly (headless, throwaway profile) so the
  // UI locale can be forced, then attach over CDP. macOS Chromium ignores --lang and
  // reads AppleLanguages, which Playwright's launcher refuses as a positional arg.
  const profile = await mkdtemp(path.join(tmpdir(), "fiv-test-profile-"));
  const proc = spawn(chromium.executablePath(), [
    "--headless",
    "--remote-debugging-port=0",
    `--user-data-dir=${profile}`,
    `--disable-extensions-except=${EXT_DIR}`,
    `--load-extension=${EXT_DIR}`,
    `--lang=${lang}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-sync",
    "--password-store=basic",
    "--use-mock-keychain",
    "--window-size=1280,800",
    // Hermetic: no DNS at all. Fixture requests are answered by context.route below.
    "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
    "--disable-background-networking",
    "--disable-component-update",
    // Last on purpose: Chromium also reads this pair as its single start-up target.
    ...(process.platform === "darwin" ? ["-AppleLanguages", `(${lang})`] : ["about:blank"]),
  ], { stdio: "ignore" });
  const exited = new Promise((r) => (proc.exitCode !== null ? r() : proc.once("exit", r)));
  const dispose = async () => {
    // Prefer a graceful shutdown (attach() asks via CDP) so renderer helpers exit with it.
    const timedOut = await Promise.race([exited.then(() => false), new Promise((r) => setTimeout(r, 5000, true).unref())]);
    if (timedOut) {
      proc.kill();
      await exited;
    }
    await rm(profile, { recursive: true, force: true });
  };
  try {
    return await attach(proc, profile, dispose);
  } catch (e) {
    await dispose();
    throw e;
  }
}

async function attach(proc, profile, dispose) {
  const portFile = path.join(profile, "DevToolsActivePort");
  let port;
  for (let i = 0; i < 200 && !port; i++) {
    port = await readFile(portFile, "utf8").then((t) => t.split("\n")[0]).catch(() => null);
    if (!port) await new Promise((r) => setTimeout(r, 50));
  }
  if (!port) throw new Error("Chromium did not start");
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  const context = browser.contexts()[0];
  // Content scripts are registered once the extension is up; pages loaded before that
  // would never get the viewer.
  const ours = (w) => /^chrome-extension:\/\/[a-p]{32}\/src\/background\.js$/.test(w.url());
  if (!context.serviceWorkers().some(ours)) {
    await context.waitForEvent("serviceworker", { predicate: ours, timeout: 10000 });
  }
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin === "https://github.com" && url.pathname === "/fiv-test/issue") {
      return route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: FIXTURE });
    }
    const m = url.origin === "https://github.com" && url.pathname.match(/^\/fiv-test\/img\/(\w+)\.svg$/);
    if (m) return route.fulfill({ status: 200, contentType: "image/svg+xml", body: svg(m[1]) });
    return route.abort();
  });
  return {
    context,
    async close() {
      await browser.newBrowserCDPSession()
        .then((cdp) => cdp.send("Browser.close"))
        .catch(() => {});
      await dispose();
    },
  };
}

async function openPage(context, viewport = { width: 1280, height: 800 }) {
  const page = await context.newPage();
  await page.setViewportSize(viewport);
  await page.goto(PAGE_URL);
  await page.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth));
  return page;
}

async function openViewer(page, id) {
  // Wait for the content script, then use the real entry point: a click on the image.
  for (let attempt = 0; attempt < 2; attempt++) {
    await page.locator(`#${id}`).scrollIntoViewIfNeeded();
    for (let i = 0; i < 20; i++) {
      await page.click(`#${id}`);
      if (await page.locator("#fiv-overlay").count()) break;
      await page.waitForTimeout(100);
    }
    if (await page.locator("#fiv-overlay").count()) break;
    await page.reload(); // content script missed this page load; try a fresh one
    await page.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth));
  }
  await page.waitForSelector("#fiv-overlay");
  await waitForViewerImage(page);
}

const waitForViewerImage = (page) =>
  page.waitForFunction(() => {
    const img = document.querySelector("#fiv-overlay img");
    return img && img.complete && img.naturalWidth > 0;
  });

// Snapshot of everything the assertions need, read from the live DOM.
const state = (page) =>
  page.evaluate(() => {
    const q = (s) => document.querySelector(s);
    const rect = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height };
    };
    const visible = (el) => !!el && getComputedStyle(el).display !== "none" && el.getClientRects().length > 0;
    const overlay = q("#fiv-overlay");
    if (!overlay) return { open: false };
    const img = q("#fiv-overlay img");
    const text = q("#fiv-overlay .fiv-caption-text");
    const toggle = q("#fiv-overlay .fiv-caption-toggle");
    const counter = q("#fiv-overlay .fiv-counter");
    const caption = q("#fiv-overlay .fiv-caption");
    const m = /scale\(([^)]+)\)/.exec(img.style.transform);
    const t = /translate\(([-\d.]+)px, ([-\d.]+)px\)/.exec(img.style.transform);
    const cs = getComputedStyle(img);
    return {
      open: true,
      vw: innerWidth,
      vh: innerHeight,
      hasCaptionClass: overlay.classList.contains("fiv-has-caption"),
      captionVisible: visible(caption),
      text: text?.textContent,
      textChildElements: text?.childElementCount,
      textAriaHidden: text?.getAttribute("aria-hidden"),
      textScrollHeight: text?.scrollHeight,
      textClientHeight: text?.clientHeight,
      textScrollWidth: text?.scrollWidth,
      textClientWidth: text?.clientWidth,
      textScrollTop: text?.scrollTop,
      toggleVisible: visible(toggle),
      toggleText: toggle?.textContent,
      toggleExpanded: toggle?.getAttribute("aria-expanded"),
      imgHasAlt: img.hasAttribute("alt"),
      imgAlt: img.getAttribute("alt"),
      imgSrc: img.getAttribute("src"),
      scale: m ? parseFloat(m[1]) : NaN,
      tx: t ? parseFloat(t[1]) : NaN,
      imgMaxW: cs.maxWidth,
      imgMaxH: cs.maxHeight,
      imgRect: rect(img),
      stageRect: rect(q("#fiv-overlay .fiv-stage") || overlay),
      footerRect: rect(q("#fiv-overlay .fiv-footer")),
      captionRect: visible(caption) ? rect(caption) : null,
      textRect: visible(caption) ? rect(text) : null,
      counterVisible: visible(counter),
      counterText: counter.textContent,
      counterRect: rect(counter),
      counterPosition: getComputedStyle(counter).position,
      counterBottom: getComputedStyle(counter).bottom,
      pwned: window.__pwned,
      docScrollWidth: document.documentElement.scrollWidth,
    };
  });

const LINE = 19; // caption line-height in px

function assertImageClearOfCaption(s) {
  assert.ok(s.captionRect, "caption should be visible");
  // The stage (which clips the image) ends where the footer starts.
  assert.ok(s.stageRect.bottom <= s.footerRect.top + 0.5, "stage must end above the footer");
  assert.ok(s.imgRect.bottom <= s.captionRect.top + 0.5, `image bottom ${s.imgRect.bottom} overlaps caption top ${s.captionRect.top}`);
  assert.ok(s.footerRect.bottom <= s.vh + 0.5, "footer must stay inside the viewport");
}

// --- No-caption behaviour must match the original viewer. These checks also pass
// against the pre-change extension (FIV_BASELINE=1 EXT_DIR=<old checkout>).
function assertOriginalNoCaptionLayout(s) {
  assert.ok(Math.abs(parseFloat(s.imgMaxW) - s.vw * 0.92) < 0.01, `max-width ${s.imgMaxW}`);
  assert.ok(Math.abs(parseFloat(s.imgMaxH) - s.vh * 0.92) < 0.01, `max-height ${s.imgMaxH}`);
  // 1600x1000 image limited by 92vh (or 92vw) and centered in the full viewport.
  const k = Math.min((s.vw * 0.92) / 1600, (s.vh * 0.92) / 1000);
  assert.ok(Math.abs(s.imgRect.width - 1600 * k) < 1, `img width ${s.imgRect.width}`);
  assert.ok(Math.abs(s.imgRect.height - 1000 * k) < 1, `img height ${s.imgRect.height}`);
  assert.ok(Math.abs((s.imgRect.top + s.imgRect.bottom) / 2 - s.vh / 2) < 1, "img vertically centered");
  assert.ok(Math.abs((s.imgRect.left + s.imgRect.right) / 2 - s.vw / 2) < 1, "img horizontally centered");
  assert.equal(s.counterPosition, "fixed");
  assert.equal(s.counterBottom, "12px");
  assert.ok(Math.abs(s.counterRect.bottom - (s.vh - 12)) < 1, "counter 12px from bottom");
  assert.ok(Math.abs((s.counterRect.left + s.counterRect.right) / 2 - s.vw / 2) < 1, "counter centered");
}

describe("overlay caption (en)", () => {
  let browser;
  before(async () => { browser = await launch("en"); });
  after(async () => { await browser?.close(); });

  for (const [id, label] of [["none", "missing"], ["empty", "empty"], ["blank", "whitespace-only"]]) {
    test(`${label} alt: no caption, original layout and counter`, async () => {
      const page = await openPage(browser.context);
      await openViewer(page, id);
      const s = await state(page);
      assertOriginalNoCaptionLayout(s);
      assert.equal(s.counterVisible, true);
      assert.equal(s.counterText, `${IMAGES.findIndex((x) => x[0] === id) + 1} / ${IMAGES.length}`);
      if (!ONLY_BASELINE) {
        assert.equal(s.hasCaptionClass, false);
        assert.equal(s.captionVisible, false);
        assert.equal(s.toggleVisible, false);
        assert.equal(s.text, "", "no filename or other substitute text");
        // Enlarged image mirrors the source alt attribute exactly.
        const src = IMAGES.find((x) => x[0] === id)[1];
        assert.equal(s.imgHasAlt, src !== null);
        if (src !== null) assert.equal(s.imgAlt, src);
      }
      await page.close();
    });
  }

  test("no caption: zoom, pan, reset, navigation and Esc still work", async () => {
    const page = await openPage(browser.context);
    await openViewer(page, "none");
    let s = await state(page);
    const cx = s.vw / 2, cy = s.vh / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.wheel(0, -100);
    s = await state(page);
    assert.ok(s.scale > 1, `wheel zoom: ${s.scale}`);
    await page.keyboard.press("0");
    assert.equal((await state(page)).scale, 1);
    // Wheel over the counter zooms too, as before.
    const c = (await state(page)).counterRect;
    await page.mouse.move((c.left + c.right) / 2, (c.top + c.bottom) / 2);
    await page.mouse.wheel(0, -100);
    assert.ok((await state(page)).scale > 1, "wheel over counter zooms");
    await page.keyboard.press("0");
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + 80, cy + 10, { steps: 4 });
    await page.mouse.up();
    s = await state(page);
    assert.ok(Math.abs(s.tx - 80) < 1, `pan tx ${s.tx}`);
    await page.keyboard.press("ArrowRight");
    assert.equal((await state(page)).imgSrc.endsWith("/empty.svg"), true);
    await page.keyboard.press("Escape");
    assert.equal((await state(page)).open, false);
    await page.close();
  });

  if (ONLY_BASELINE) return;

  test("short alt: one-line caption above counter, no toggle, stage reflows", async () => {
    const page = await openPage(browser.context);
    await openViewer(page, "short");
    const s = await state(page);
    assert.equal(s.hasCaptionClass, true);
    assert.equal(s.captionVisible, true);
    assert.equal(s.text, "Short caption");
    assert.equal(s.textAriaHidden, "true");
    assert.equal(s.imgAlt, "Short caption");
    assert.equal(s.toggleVisible, false);
    assert.ok(Math.abs(s.textRect.height - LINE) < 1, `one line: ${s.textRect.height}`);
    assertImageClearOfCaption(s);
    // Counter sits below the caption, still bottom-centered.
    assert.equal(s.counterPosition, "static");
    assert.ok(s.counterRect.top >= s.captionRect.bottom - 0.5);
    assert.ok(Math.abs(s.counterRect.bottom - (s.vh - 12)) < 1);
    assert.ok(Math.abs((s.counterRect.left + s.counterRect.right) / 2 - s.vw / 2) < 1);
    // Image is 92% of the (shorter) stage, centered in it.
    assert.ok(Math.abs(s.imgRect.height - s.stageRect.height * 0.92) < 1);
    assert.ok(Math.abs((s.imgRect.top + s.imgRect.bottom) / 2 - (s.stageRect.top + s.stageRect.bottom) / 2) < 1);
    await page.close();
  });

  test("long alt: clamped to two lines, More/Less expands within one-third viewport", async () => {
    const page = await openPage(browser.context);
    await openViewer(page, "long");
    let s = await state(page);
    assert.equal(s.text, LONG);
    assert.equal(s.toggleVisible, true);
    assert.equal(s.toggleText, "More");
    assert.equal(s.toggleExpanded, "false");
    assert.ok(Math.abs(s.textRect.height - 2 * LINE) < 1, `two lines: ${s.textRect.height}`);
    assertImageClearOfCaption(s);
    const collapsedImgH = s.imgRect.height;

    await page.click("#fiv-overlay .fiv-caption-toggle");
    s = await state(page);
    assert.equal(s.open, true, "toggle click must not close the viewer");
    assert.equal(s.toggleText, "Less");
    assert.equal(s.toggleExpanded, "true");
    assert.ok(s.textRect.height > 2 * LINE + 1, `expanded: ${s.textRect.height}`);
    assert.ok(s.footerRect.height <= s.vh / 3 + 1, `footer ${s.footerRect.height} <= vh/3`);
    assertImageClearOfCaption(s);
    assert.ok(s.imgRect.height < collapsedImgH, "stage shrinks so the image stays fully visible");

    await page.click("#fiv-overlay .fiv-caption-toggle");
    s = await state(page);
    assert.equal(s.toggleText, "More");
    assert.equal(s.toggleExpanded, "false");
    assert.ok(Math.abs(s.textRect.height - 2 * LINE) < 1);
    await page.close();
  });

  test("toggle is keyboard operable (Tab focus, Enter, Space) and Esc still closes", async () => {
    const page = await openPage(browser.context);
    await openViewer(page, "long");
    await page.focus("#fiv-overlay .fiv-caption-toggle");
    assert.equal(await page.evaluate(() => document.activeElement.className), "fiv-caption-toggle");
    await page.keyboard.press("Enter");
    assert.equal((await state(page)).toggleExpanded, "true");
    await page.keyboard.press("Space");
    assert.equal((await state(page)).toggleExpanded, "false");
    // Tab order: the toggle is reachable by Tab from the previous focusable element.
    await page.evaluate(() => {
      const b = document.createElement("button");
      b.id = "before-toggle";
      document.querySelector("#fiv-overlay .fiv-footer").prepend(b);
      b.focus();
    });
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement.className), "fiv-caption-toggle");
    await page.keyboard.press("Escape");
    assert.equal((await state(page)).open, false);
    await page.close();
  });

  test("huge alt: expanded text scrolls; wheel over text never zooms; arrows scroll text", async () => {
    const page = await openPage(browser.context);
    await openViewer(page, "huge");
    await page.click("#fiv-overlay .fiv-caption-toggle");
    let s = await state(page);
    assert.ok(s.footerRect.height <= s.vh / 3 + 1, `footer ${s.footerRect.height} capped`);
    assert.ok(s.footerRect.height >= s.vh / 3 - 2, "uses the available third");
    assert.ok(s.textScrollHeight > s.textClientHeight, "text scrollable");
    assertImageClearOfCaption(s);

    const tx = (s.textRect.left + s.textRect.right) / 2, ty = (s.textRect.top + s.textRect.bottom) / 2;
    const pageY = await page.evaluate(() => scrollY);
    await page.mouse.move(tx, ty);
    await page.mouse.wheel(0, 120);
    await page.waitForFunction(() => document.querySelector(".fiv-caption-text").scrollTop > 0);
    s = await state(page);
    assert.equal(s.scale, 1, "wheel over caption must not zoom");
    assert.equal(await page.evaluate(() => scrollY), pageY, "page behind must not scroll");

    // Wheel over the toggle (not scrollable) does nothing either.
    const box = await page.locator("#fiv-overlay .fiv-caption-toggle").boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, -120);
    assert.equal((await state(page)).scale, 1);

    const before = (await state(page)).textScrollTop;
    await page.keyboard.press("ArrowDown");
    await page.waitForFunction((b) => document.querySelector(".fiv-caption-text").scrollTop > b, before);
    assert.equal((await state(page)).imgSrc.endsWith("/huge.svg"), true, "ArrowDown does not navigate");

    // Wheel over the image still zooms.
    await page.mouse.move(s.vw / 2, (s.stageRect.top + s.stageRect.bottom) / 2);
    await page.mouse.wheel(0, -100);
    assert.ok((await state(page)).scale > 1);
    await page.close();
  });

  test("collapsed caption: wheel over text does not zoom or scroll the page", async () => {
    const page = await openPage(browser.context);
    await openViewer(page, "long");
    const s = await state(page);
    const pageY = await page.evaluate(() => scrollY);
    await page.mouse.move((s.textRect.left + s.textRect.right) / 2, (s.textRect.top + s.textRect.bottom) / 2);
    await page.mouse.wheel(0, 200);
    await page.waitForTimeout(100);
    const s2 = await state(page);
    assert.equal(s2.scale, 1);
    assert.equal(s2.textScrollTop, 0);
    assert.equal(await page.evaluate(() => scrollY), pageY);
    await page.close();
  });

  test("switching images resets expansion and updates or hides the caption", async () => {
    const page = await openPage(browser.context);
    await openViewer(page, "long");
    await page.click("#fiv-overlay .fiv-caption-toggle");
    assert.equal((await state(page)).toggleExpanded, "true");

    await page.keyboard.press("ArrowRight"); // -> none (missing alt)
    await waitForViewerImage(page);
    let s = await state(page);
    assert.ok(s.imgSrc.endsWith("/none.svg"));
    assert.equal(s.hasCaptionClass, false);
    assert.equal(s.captionVisible, false);
    assert.equal(s.imgHasAlt, false);
    assertOriginalNoCaptionLayout(s);

    await page.keyboard.press("ArrowLeft"); // back -> long
    await waitForViewerImage(page);
    s = await state(page);
    assert.equal(s.text, LONG);
    assert.equal(s.toggleExpanded, "false", "expanded state resets on navigation");
    assert.equal(s.toggleText, "More");
    assert.ok(Math.abs(s.textRect.height - 2 * LINE) < 1);

    await page.keyboard.press("ArrowLeft"); // -> short
    s = await state(page);
    assert.equal(s.text, "Short caption");
    assert.equal(s.imgAlt, "Short caption");
    assert.equal(s.toggleVisible, false);

    // Expand huge, scroll it, navigate away and back: scroll position resets too.
    for (let i = 0; i < 7; i++) await page.keyboard.press("ArrowRight"); // short -> huge
    s = await state(page);
    assert.ok(s.imgSrc.endsWith("/huge.svg"));
    await page.click("#fiv-overlay .fiv-caption-toggle");
    await page.evaluate(() => { document.querySelector(".fiv-caption-text").scrollTop = 200; });
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowLeft");
    s = await state(page);
    assert.equal(s.toggleExpanded, "false");
    assert.equal(s.textScrollTop, 0);

    // Wrap-around navigation from the first to the last image.
    await page.keyboard.press("Escape");
    await openViewer(page, "short");
    await page.keyboard.press("ArrowLeft");
    s = await state(page);
    assert.equal(s.text, "Linked image caption");
    await page.close();
  });

  test("alt is rendered as inert text, never markup", async () => {
    const page = await openPage(browser.context);
    await openViewer(page, "html");
    const s = await state(page);
    assert.equal(s.text, HTMLISH);
    assert.equal(s.textChildElements, 0);
    assert.equal(s.imgAlt, HTMLISH);
    assert.equal(await page.locator("#fiv-overlay .fiv-caption-text *").count(), 0);
    assert.equal(s.pwned, undefined);
    await page.close();
  });

  test("long unbroken token wraps without horizontal overflow", async () => {
    const page = await openPage(browser.context);
    await openViewer(page, "token");
    let s = await state(page);
    assert.ok(s.textScrollWidth <= s.textClientWidth + 1, `${s.textScrollWidth} > ${s.textClientWidth}`);
    assert.ok(s.captionRect.right <= s.vw && s.captionRect.left >= 0);
    assert.equal(s.toggleVisible, true, "600 chars overflow two lines");
    await page.click("#fiv-overlay .fiv-caption-toggle");
    s = await state(page);
    assert.ok(s.textScrollWidth <= s.textClientWidth + 1);
    assertImageClearOfCaption(s);
    await page.close();
  });

  test("zoomed and panned image never covers the caption", async () => {
    const page = await openPage(browser.context);
    await openViewer(page, "long");
    let s = await state(page);
    const cx = s.vw / 2, cy = (s.stageRect.top + s.stageRect.bottom) / 2;
    await page.mouse.move(cx, cy);
    for (let i = 0; i < 15; i++) await page.mouse.wheel(0, -100);
    await page.mouse.down();
    await page.mouse.move(cx, cy + 300, { steps: 5 }); // drag image down toward the caption
    await page.mouse.up();
    s = await state(page);
    assert.ok(s.scale > 3, `zoomed: ${s.scale}`);
    const hit = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.className, [
      (s.textRect.left + s.textRect.right) / 2, (s.textRect.top + s.textRect.bottom) / 2,
    ]);
    assert.equal(hit, "fiv-caption-text", "caption stays on top/clear of the zoomed image");
    await page.click("#fiv-overlay .fiv-caption-toggle");
    s = await state(page);
    assert.equal(s.toggleExpanded, "true");
    assert.ok(s.scale > 3, "expanding does not reset zoom");
    await page.keyboard.press("0");
    s = await state(page);
    await page.mouse.dblclick(s.vw / 2, (s.stageRect.top + s.stageRect.bottom) / 2);
    assert.equal((await state(page)).scale, 2, "double-click toggles 2x");
    await page.mouse.dblclick(s.vw / 2, (s.stageRect.top + s.stageRect.bottom) / 2);
    s = await state(page);
    assert.equal(s.scale, 1);
    assertImageClearOfCaption(s);
    await page.close();
  });

  test("clicks: backdrop closes, caption text/toggle/counter do not", async () => {
    const page = await openPage(browser.context);
    await openViewer(page, "long");
    await page.click("#fiv-overlay .fiv-caption-text");
    assert.equal((await state(page)).open, true);
    await page.click("#fiv-overlay .fiv-counter");
    assert.equal((await state(page)).open, true);
    let s = await state(page);
    // Empty footer area to the side of the caption behaves like the backdrop.
    await page.mouse.click(5, s.footerRect.top + 5);
    assert.equal((await state(page)).open, false);
    await openViewer(page, "long");
    s = await state(page);
    await page.mouse.click(5, s.stageRect.top + 5);
    assert.equal((await state(page)).open, false);
    await page.close();
  });

  test("close and reopen resets caption state", async () => {
    const page = await openPage(browser.context);
    await openViewer(page, "long");
    await page.click("#fiv-overlay .fiv-caption-toggle");
    await page.click("#fiv-overlay .fiv-close");
    assert.equal((await state(page)).open, false);
    await openViewer(page, "long");
    const s = await state(page);
    assert.equal(s.toggleExpanded, "false");
    assert.equal(s.toggleText, "More");
    assert.equal(await page.locator("#fiv-overlay").count(), 1);
    await page.close();
  });

  test("linked image keeps its link button alongside the caption", async () => {
    const page = await openPage(browser.context);
    await openViewer(page, "linked");
    const s = await state(page);
    assert.equal(s.text, "Linked image caption");
    assert.equal(await page.locator("#fiv-overlay .fiv-link").isVisible(), true);
    assert.equal(await page.locator("#fiv-overlay .fiv-link").getAttribute("href"), "https://example.com/linked");
    await page.close();
  });

  test("resize: toggle appears/disappears as overflow changes; expanded collapses when it fits", async () => {
    const page = await openPage(browser.context);
    await openViewer(page, "medium");
    let s = await state(page);
    assert.equal(s.toggleVisible, false, "fits two lines at 1280px");
    await page.setViewportSize({ width: 360, height: 640 });
    await page.waitForFunction(() => !document.querySelector(".fiv-caption-toggle").hidden);
    await page.click("#fiv-overlay .fiv-caption-toggle");
    s = await state(page);
    assert.equal(s.toggleExpanded, "true");
    assertImageClearOfCaption(s);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForFunction(() => document.querySelector(".fiv-caption-toggle").hidden);
    s = await state(page);
    assert.equal(s.toggleExpanded, "false");
    assert.equal(s.toggleVisible, false);
    assertImageClearOfCaption(s);
    await page.close();
  });

  test("narrow viewport (360x640): caption, toggle and image stay within bounds", async () => {
    const page = await openPage(browser.context, { width: 360, height: 640 });
    for (const id of ["short", "long", "huge", "token"]) {
      await openViewer(page, id);
      let s = await state(page);
      assertImageClearOfCaption(s);
      assert.ok(s.captionRect.left >= 0 && s.captionRect.right <= s.vw);
      assert.ok(s.docScrollWidth <= s.vw, "no horizontal page overflow");
      if (s.toggleVisible) {
        await page.click("#fiv-overlay .fiv-caption-toggle");
        s = await state(page);
        assert.ok(s.footerRect.height <= s.vh / 3 + 1);
        assertImageClearOfCaption(s);
      }
      await page.keyboard.press("Escape");
    }
    await page.close();
  });
});

describe("overlay caption: short viewports", { skip: ONLY_BASELINE }, () => {
  let browser;
  before(async () => { browser = await launch("en"); });
  after(async () => { await browser?.close(); });

  for (const vp of [{ width: 800, height: 300 }, { width: 360, height: 240 }, { width: 360, height: 150 }]) {
    test(`${vp.width}x${vp.height}: rest keeps two full lines; expanding never shrinks text`, async () => {
      const page = await openPage(browser.context, vp);
      await openViewer(page, "huge");
      let s = await state(page);
      assert.ok(Math.abs(s.textRect.height - 2 * LINE) < 1, `rest text ${s.textRect.height}`);
      assert.ok(s.stageRect.height > 0 && s.footerRect.bottom <= s.vh + 0.5);
      assertImageClearOfCaption(s);
      const restFooter = s.footerRect.height;
      await page.click("#fiv-overlay .fiv-caption-toggle");
      s = await state(page);
      assert.ok(s.textRect.height >= 2 * LINE - 0.5, `expanded text ${s.textRect.height}`);
      assert.ok(s.footerRect.height <= Math.max(s.vh / 3, restFooter) + 1, "capped");
      assert.ok(s.textScrollHeight > s.textClientHeight, "remaining text scrolls");
      assert.ok(s.textRect.bottom <= s.captionRect.bottom + 0.5, "text inside caption box");
      const t = await page.locator("#fiv-overlay .fiv-caption-toggle").boundingBox();
      assert.ok(t.y >= s.textRect.bottom - 0.5 && t.y + t.height <= s.counterRect.top + 0.5, "toggle not overlapping");
      assertImageClearOfCaption(s);
      await page.keyboard.press("Escape");
      // Short one-line caption is shown in full, without a toggle.
      await openViewer(page, "short");
      s = await state(page);
      assert.ok(Math.abs(s.textRect.height - LINE) < 1 && s.textScrollHeight <= s.textClientHeight);
      assert.equal(s.toggleVisible, false);
      assertImageClearOfCaption(s);
      await page.keyboard.press("Escape");
      // Two-line caption (at 360px) or one-line (at 800px): never clipped, toggle only if > 2 lines.
      await openViewer(page, "medium");
      s = await state(page);
      assert.ok(s.textScrollHeight <= s.textClientHeight + 1 || s.toggleVisible, "clipped without a toggle");
      assert.ok(s.textRect.height >= Math.min(2 * LINE, s.textScrollHeight) - 0.5);
      await page.close();
    });
  }
});

describe("overlay caption (ko locale)", { skip: ONLY_BASELINE }, () => {
  let browser;
  before(async () => { browser = await launch("ko"); });
  after(async () => { await browser?.close(); });

  test("toggle label is localized", async () => {
    const page = await openPage(browser.context);
    await openViewer(page, "long");
    assert.equal((await state(page)).toggleText, "더 보기");
    await page.click("#fiv-overlay .fiv-caption-toggle");
    assert.equal((await state(page)).toggleText, "접기");
    await page.close();
  });
});
