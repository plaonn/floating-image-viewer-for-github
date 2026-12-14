#!/usr/bin/env node
// Release gate used by .github/workflows/release.yml. No dependencies; talks to GitHub only
// through the `gh` CLI (GH_TOKEN from the workflow).
//
//   node scripts/release.mjs check-notes <tag>        tracked notes exist and are meaningful
//   node scripts/release.mjs publish <tag> <zip>      create/reconcile the GitHub release, upload zip
//   node scripts/release.mjs verify <tag> <zip>       read back: published, meaningful body, zip asset
//
// Every failure exits non-zero, so the Chrome Web Store step never runs after one.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const NOTES_DIR = "release-notes";
const MIN_LETTERS = 20;

export class ReleaseError extends Error {}
const fail = (msg) => { throw new ReleaseError(msg); };

// Prose left after dropping headings, comments, URLs and the auto-generated
// "Full Changelog" compare line. A link-only or heading-only body has none.
export function proseOf(md) {
  return md
    .replace(/<!--[\s\S]*?-->/g, "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !/^#{1,6}\s/.test(l) && !/full changelog/i.test(l))
    .map((l) => l.replace(/!?\[[^\]]*\]\([^)]*\)/g, " ").replace(/<?https?:\/\/\S+>?/g, " "))
    .join(" ");
}

export function notesProblem(md) {
  if (!md.trim()) return "is empty";
  if (/\b(TODO|TBD)\b/.test(md)) return "still contains TODO/TBD";
  if ((proseOf(md).match(/\p{L}/gu) || []).length < MIN_LETTERS) {
    return "has no human-readable description (only headings, links or a compare line)";
  }
  return null;
}

export const normalize = (s) => s.replace(/\r\n?/g, "\n").split("\n").map((l) => l.trimEnd()).join("\n").trim();

export function notesPath(tag, root = ".") {
  if (!/^v\d+(\.\d+){0,3}$/.test(tag)) fail(`Unexpected tag "${tag}".`);
  return path.join(root, NOTES_DIR, `${tag}.md`);
}

export function checkNotes(tag, root = ".") {
  const file = notesPath(tag, root);
  if (!existsSync(file)) fail(`Missing ${file}. Write the release notes for ${tag} and commit them before tagging.`);
  const md = readFileSync(file, "utf8");
  const problem = notesProblem(md);
  if (problem) fail(`${file} ${problem}.`);
  return { file, md };
}

function gh(args) {
  return execFileSync("gh", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

const FIELDS = "tagName,isDraft,isPrerelease,body,url,assets";

// Returns the release, or null only when GitHub says it does not exist. Any other gh error
// (auth, network, rate limit) is fatal rather than being treated as "not found".
export function viewRelease(tag) {
  try {
    return JSON.parse(gh(["release", "view", tag, "--json", FIELDS]));
  } catch (e) {
    if (/release not found/i.test(String(e.stderr))) return null;
    fail(`gh release view ${tag} failed: ${String(e.stderr || e.message).trim()}`);
  }
}

export function publish(tag, zip, root = ".") {
  const { file, md } = checkNotes(tag, root);
  if (!existsSync(zip)) fail(`Missing package ${zip}.`);
  const rel = viewRelease(tag);
  if (!rel) {
    // --verify-tag: never let gh create the tag; it must already exist on GitHub.
    gh(["release", "create", tag, zip, "--title", tag, "--notes-file", file, "--verify-tag"]);
    console.log(`Created release ${tag} from ${file}.`);
  } else {
    if (rel.isDraft) fail(`Release ${tag} is a draft. Publish or delete it on GitHub, then rerun.`);
    if (normalize(rel.body || "") === normalize(md)) {
      console.log(`Release ${tag} body already matches ${file}.`);
    } else if (!normalize(rel.body || "") || /^\*{0,2}Full Changelog\*{0,2}\s*:\s*<?https:\/\/github\.com\/[^\s>]+\/compare\/[^\s>]+>?\s*$/i.test(normalize(rel.body))) {
      // Empty or compare-link-only body (e.g. from --generate-notes): safe to replace.
      gh(["release", "edit", tag, "--notes-file", file]);
      console.log(`Replaced the placeholder body of ${tag} with ${file}.`);
    } else {
      fail(
        `Release ${tag} has a hand-written body that differs from ${file}. Not overwriting it.\n` +
          `Copy the live body into ${file} (or edit the release to match), commit, and rerun.`,
      );
    }
    gh(["release", "upload", tag, zip, "--clobber"]);
    console.log(`Uploaded ${path.basename(zip)} to ${tag}.`);
  }
  return verify(tag, zip);
}

export function verify(tag, zip) {
  const rel = viewRelease(tag);
  if (!rel) fail(`GitHub release ${tag} does not exist.`);
  if (rel.tagName !== tag) fail(`gh returned release ${rel.tagName}, expected ${tag}.`);
  if (rel.isDraft) fail(`Release ${tag} is still a draft.`);
  if (rel.isPrerelease) fail(`Release ${tag} is marked as a pre-release.`);
  const problem = notesProblem(rel.body || "");
  if (problem) fail(`Live body of release ${tag} ${problem}.`);
  const name = path.basename(zip);
  const asset = (rel.assets || []).find((a) => a.name === name);
  if (!asset) fail(`Release ${tag} has no ${name} asset.`);
  if (asset.state && asset.state !== "uploaded") fail(`Asset ${name} is in state "${asset.state}".`);
  if (!(asset.size > 0)) fail(`Asset ${name} is empty.`);
  console.log(`Verified ${rel.url || tag}: published, ${normalize(rel.body).length} chars of notes, ${name} (${asset.size} bytes).`);
  return rel;
}

const [cmd, tag, zip] = process.argv.slice(2);
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    if (cmd === "check-notes" && tag) console.log(`Release notes OK: ${checkNotes(tag).file}`);
    else if (cmd === "publish" && tag && zip) publish(tag, zip);
    else if (cmd === "verify" && tag && zip) verify(tag, zip);
    else fail("Usage: release.mjs check-notes <tag> | publish <tag> <zip> | verify <tag> <zip>");
  } catch (e) {
    if (!(e instanceof ReleaseError)) throw e;
    console.log(`::error::${e.message.replace(/\n/g, "%0A")}`);
    process.exit(1);
  }
}
