// Disposable test browser: Playwright's bundled Chromium, headless, with a throwaway profile
// and the extension under test loaded unpacked. Never touches the user's browsers or profiles.
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium } from "playwright";

export async function launchExtensionBrowser({ extDir, lang }) {
  // Spawn Playwright's bundled Chromium directly (headless, throwaway profile) so the
  // UI locale can be forced, then attach over CDP. macOS Chromium ignores --lang and
  // reads AppleLanguages, which Playwright's launcher refuses as a positional arg.
  const profile = await mkdtemp(path.join(tmpdir(), "fiv-test-profile-"));
  const proc = spawn(chromium.executablePath(), [
    "--headless",
    "--remote-debugging-port=0",
    `--user-data-dir=${profile}`,
    `--disable-extensions-except=${extDir}`,
    `--load-extension=${extDir}`,
    `--lang=${lang}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-sync",
    "--password-store=basic",
    "--use-mock-keychain",
    "--window-size=1280,800",
    // Hermetic: no DNS at all. Tests answer the requests they need with context.route.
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
  const extensionId = new URL(context.serviceWorkers().find(ours).url()).host;
  return {
    browser,
    context,
    extensionId,
    worker: () => context.serviceWorkers().find(ours),
    async close() {
      await browser.newBrowserCDPSession()
        .then((cdp) => cdp.send("Browser.close"))
        .catch(() => {});
      await dispose();
    },
  };
}
