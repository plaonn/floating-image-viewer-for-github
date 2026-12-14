// Release gate (scripts/release.mjs) run as the workflow runs it, against a fake `gh` on PATH
// that keeps release state in a JSON file. No GitHub or Chrome Web Store calls are made.

import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = path.join(ROOT, "scripts", "release.mjs");
const TAG = "v9.9.9";
const ZIP = `floating-image-viewer-for-github-${TAG}.zip`;
const NOTES = "## What's new\n\n- **Captions:** Image descriptions appear below the image.\n\nNo new permissions are required.\n\n**Full Changelog**: https://github.com/o/r/compare/v9.9.8...v9.9.9\n";
const COMPARE_ONLY = "**Full Changelog**: https://github.com/o/r/compare/v9.9.8...v9.9.9";

// Fake gh: supports exactly the calls release.mjs makes; logs every call.
const FAKE_GH = `#!/usr/bin/env node
const fs = require("fs");
const S = process.env.FAKE_GH_STATE;
const st = JSON.parse(fs.readFileSync(S, "utf8"));
const a = process.argv.slice(2);
st.calls.push(a.join(" "));
const save = () => fs.writeFileSync(S, JSON.stringify(st));
const opt = (n) => a[a.indexOf(n) + 1];
const out = (code, o, e) => { save(); if (o) process.stdout.write(o); if (e) process.stderr.write(e); process.exit(code); };
if (st.failView) out(1, "", "HTTP 401: Bad credentials\\n");
const [g, cmd, tag] = a;
const rel = st.release;
if (g !== "release") out(2, "", "unexpected\\n");
if (cmd === "view") {
  if (!rel || rel.tagName !== tag) out(1, "", "release not found\\n");
  out(0, JSON.stringify({ ...rel, url: "https://example.invalid/" + tag }));
}
const asset = (f) => ({ name: require("path").basename(f), state: "uploaded", size: fs.statSync(f).size });
if (cmd === "create") {
  if (rel) out(1, "", "already exists\\n");
  if (!a.includes("--verify-tag") || a.includes("--generate-notes")) out(3, "", "bad create flags\\n");
  st.release = { tagName: tag, isDraft: false, isPrerelease: false, body: fs.readFileSync(opt("--notes-file"), "utf8"), assets: [asset(a[3])] };
  out(0);
}
if (cmd === "edit") { rel.body = fs.readFileSync(opt("--notes-file"), "utf8"); out(0); }
if (cmd === "upload") {
  if (st.brokenUpload) out(0);
  rel.assets = rel.assets.filter((x) => x.name !== asset(a[3]).name).concat(asset(a[3]));
  out(0);
}
out(2, "", "unexpected\\n");
`;

let dir, state;
afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }); dir = undefined; });
function setup({ notes = NOTES, release = null, ...extra } = {}) {
  dir = mkdtempSync(path.join(tmpdir(), "fiv-release-"));
  mkdirSync(path.join(dir, "bin"));
  mkdirSync(path.join(dir, "release-notes"));
  writeFileSync(path.join(dir, "bin", "gh"), FAKE_GH);
  chmodSync(path.join(dir, "bin", "gh"), 0o755);
  if (notes !== null) writeFileSync(path.join(dir, "release-notes", `${TAG}.md`), notes);
  writeFileSync(path.join(dir, ZIP), "PK fake zip bytes");
  state = path.join(dir, "state.json");
  writeFileSync(state, JSON.stringify({ calls: [], release, ...extra }));
}
function run(...args) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: dir, encoding: "utf8",
    env: { ...process.env, PATH: `${path.join(dir, "bin")}${path.delimiter}${process.env.PATH}`, FAKE_GH_STATE: state },
  });
  return { code: r.status, out: r.stdout + r.stderr, st: JSON.parse(readFileSync(state, "utf8")) };
}
const published = (body, assets = [{ name: ZIP, state: "uploaded", size: 17 }]) =>
  ({ tagName: TAG, isDraft: false, isPrerelease: false, body, assets });
const writes = (st) => st.calls.filter((c) => !c.startsWith("release view"));

describe("check-notes", () => {
  for (const [name, notes, why] of [
    ["missing", null, /Missing release-notes\/v9\.9\.9\.md/],
    ["empty", "", /is empty/],
    ["whitespace", " \n\n\t\n", /is empty/],
    ["compare link only", COMPARE_ONLY + "\n", /no human-readable description/],
    ["heading and links only", "## What's Changed\n\nhttps://github.com/o/r/pull/1\n[v9.9.9](https://x.invalid)\n" + COMPARE_ONLY, /no human-readable/],
    ["descriptively labeled link only", "[A very descriptive label on a release comparison link](https://example.invalid/compare)", /no human-readable/],
    ["template placeholder", "## What's new\n\n- TODO describe the change for users\n", /TODO/],
  ]) {
    test(`${name}: fails closed`, () => {
      setup({ notes });
      const r = run("check-notes", TAG);
      assert.equal(r.code, 1, r.out);
      assert.match(r.out, /::error::/);
      assert.match(r.out, why);
      assert.deepEqual(r.st.calls, [], "no gh calls");
    });
  }

  test("valid notes pass", () => {
    setup();
    const r = run("check-notes", TAG);
    assert.equal(r.code, 0, r.out);
  });

  test("rejects a tag that is not a version", () => {
    setup();
    assert.equal(run("check-notes", "../../etc/passwd").code, 1);
  });

  test("backfilled v1.2.0 notes in the repo pass", () => {
    const r = spawnSync(process.execPath, [SCRIPT, "check-notes", "v1.2.0"], { cwd: ROOT, encoding: "utf8" });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const md = readFileSync(path.join(ROOT, "release-notes", "v1.2.0.md"), "utf8");
    for (const s of ["alt text", "Korean", "two panels", "No new permissions", "compare/v1.1.1...v1.2.0"]) assert.ok(md.includes(s), s);
  });
});

describe("publish", () => {
  test("new release: created from the notes file (never --generate-notes) and verified", () => {
    setup();
    const r = run("publish", TAG, ZIP);
    assert.equal(r.code, 0, r.out);
    assert.deepEqual(writes(r.st), [`release create ${TAG} ${ZIP} --title ${TAG} --notes-file release-notes/${TAG}.md --verify-tag`]);
    assert.equal(r.st.release.body, NOTES);
    assert.match(r.out, /Verified .* published, \d+ chars of notes, .*\.zip \(17 bytes\)/);
  });

  test("missing notes: nothing is created", () => {
    setup({ notes: null });
    const r = run("publish", TAG, ZIP);
    assert.equal(r.code, 1);
    assert.deepEqual(r.st.calls, []);
  });

  test("link-only notes: nothing is created", () => {
    setup({ notes: COMPARE_ONLY });
    const r = run("publish", TAG, ZIP);
    assert.equal(r.code, 1);
    assert.equal(r.st.release, null);
  });

  test("rerun with identical body: only re-uploads the zip", () => {
    setup({ release: published(NOTES.replace(/\n/g, "\r\n").trimEnd()) });
    const r = run("publish", TAG, ZIP);
    assert.equal(r.code, 0, r.out);
    assert.deepEqual(writes(r.st), [`release upload ${TAG} ${ZIP} --clobber`]);
  });

  for (const [name, body] of [["stale compare-only", COMPARE_ONLY], ["empty", ""]]) {
    test(`existing ${name} body: replaced with the notes file`, () => {
      setup({ release: published(body, []) });
      const r = run("publish", TAG, ZIP);
      assert.equal(r.code, 0, r.out);
      assert.deepEqual(writes(r.st), [`release edit ${TAG} --notes-file release-notes/${TAG}.md`, `release upload ${TAG} ${ZIP} --clobber`]);
      assert.equal(r.st.release.body, NOTES);
    });
  }

  test("hand-edited body that differs: fails loudly and changes nothing", () => {
    const edited = "## What's new\n\nA different, hand-written description of this release.\n";
    setup({ release: published(edited) });
    const r = run("publish", TAG, ZIP);
    assert.equal(r.code, 1);
    assert.match(r.out, /hand-written body that differs .* Not overwriting/);
    assert.deepEqual(writes(r.st), []);
    assert.equal(r.st.release.body, edited);
  });

  test("brief hand-written notes are preserved, not treated as a placeholder", () => {
    setup({ release: published("Fixed layout.") });
    const r = run("publish", TAG, ZIP);
    assert.equal(r.code, 1, r.out);
    assert.deepEqual(writes(r.st), []);
    assert.equal(r.st.release.body, "Fixed layout.");
  });

  test("draft release: fails without publishing it", () => {
    setup({ release: { ...published(NOTES), isDraft: true } });
    const r = run("publish", TAG, ZIP);
    assert.equal(r.code, 1);
    assert.match(r.out, /draft/);
    assert.deepEqual(writes(r.st), []);
  });

  test("gh error other than not-found is fatal, not treated as a new release", () => {
    setup({ failView: true });
    const r = run("publish", TAG, ZIP);
    assert.equal(r.code, 1);
    assert.match(r.out, /Bad credentials/);
    assert.deepEqual(writes(r.st), []);
  });

  test("upload that does not land is caught by the read-back", () => {
    setup({ release: published(NOTES, []), brokenUpload: true });
    const r = run("publish", TAG, ZIP);
    assert.equal(r.code, 1);
    assert.match(r.out, /has no .*\.zip asset/);
  });
});

describe("verify (gate before the Store step, also for skip_github_release retries)", () => {
  test("published release with notes and zip passes", () => {
    setup({ release: published(NOTES) });
    const r = run("verify", TAG, ZIP);
    assert.equal(r.code, 0, r.out);
    assert.deepEqual(writes(r.st), [], "read-only");
  });
  for (const [name, release, why] of [
    ["no release", null, /does not exist/],
    ["stale compare-only body", published(COMPARE_ONLY), /no human-readable description/],
    ["empty body", published(""), /is empty/],
    ["missing asset", published(NOTES, [{ name: "other.zip", state: "uploaded", size: 5 }]), /has no .*\.zip asset/],
    ["asset not uploaded", published(NOTES, [{ name: ZIP, state: "starter", size: 0 }]), /state "starter"/],
    ["draft", { ...published(NOTES), isDraft: true }, /draft/],
    ["pre-release", { ...published(NOTES), isPrerelease: true }, /pre-release/],
  ]) {
    test(`${name}: fails`, () => {
      setup({ release });
      const r = run("verify", TAG, ZIP);
      assert.equal(r.code, 1, r.out);
      assert.match(r.out, why);
    });
  }
});

describe("release workflow wiring", () => {
  const wf = readFileSync(path.join(ROOT, ".github", "workflows", "release.yml"), "utf8");
  test("uses the gate in order before the Store step, never --generate-notes", () => {
    assert.ok(!wf.includes("--generate-notes"));
    const at = (s) => { const i = wf.indexOf(s); assert.ok(i >= 0, `missing: ${s}`); return i; };
    const order = [
      at('node scripts/release.mjs check-notes "$TAG"'),
      at("zip -r"),
      at('node scripts/release.mjs publish "$TAG" "$ZIP"'),
      at('node scripts/release.mjs verify "$TAG" "$ZIP"'),
      at("Upload and publish to Chrome Web Store"),
    ];
    assert.deepEqual([...order].sort((a, b) => a - b), order);
    // Only the GitHub write step is skippable; the verify gate always runs.
    const verifyStep = wf.slice(wf.indexOf("- name: Verify GitHub Release"), order[3]);
    assert.ok(!/\bif:/.test(verifyStep), "verify step must not be conditional");
  });
});
