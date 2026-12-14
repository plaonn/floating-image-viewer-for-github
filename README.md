<p align="center"><img src="design/icon.svg" width="128" alt="Floating Image Viewer for GitHub icon"></p>

# Floating Image Viewer for GitHub

<p align="center">
  <a href="https://chromewebstore.google.com/detail/moigncbnjljcfokcngkjdaldfcopckio">
    <img src="https://img.shields.io/badge/Chrome%20Web%20Store-Install-7c4fd6?style=for-the-badge&logo=googlechrome&logoColor=white" alt="Install from Chrome Web Store">
  </a>
</p>

**English** | [한국어](README.ko.md)

Unofficial Chrome (Manifest V3) extension: click an image in a pull request, issue or comment to
view it in a zoomable floating viewer. Unlike similar extensions, it also works on **self-hosted
GitHub (GitHub Enterprise)** domains that you enable yourself. Not affiliated with GitHub, Inc.

## Screenshots

![Floating viewer in action](store/screenshot-1-viewer.png)
![Self-hosted GitHub Enterprise support](store/screenshot-2-enterprise.png)
![Options and privacy](store/screenshot-3-options.png)

## Features
- Click an image → floating viewer. `←`/`→` navigate, `Esc` closes, mouse wheel or `+`/`-` zoom,
  drag to pan, double-click toggles 2×, `0` resets. Modifier-clicks (Cmd/Ctrl/Shift/Alt) keep the
  default behavior.
- An image's own alt text is shown as a caption below it, above the counter. Long text is clamped
  to two lines with a **More**/**Less** toggle (expanded text uses at most about a third of the
  window and scrolls). Images without alt text show no caption.
- Linked images (external links, badges, or GitHub's original image link) show a top-right `↗`
  button on hover and inside the viewer so you can open the original link in one click without
  giving up the floating viewer.
- Works on `github.com` out of the box.
- Enable any other GitHub host on demand: open its page, right-click the toolbar icon →
  **Enable on this domain**. Only that host is granted (`optional_host_permissions`); Chrome's
  permission list is the single source of truth. Use **Disable on this domain** to revoke.
- The toolbar icon is colored where the viewer is active and gray elsewhere.
- The options page and toolbar menu follow Chrome's UI language: Korean for Korean, English otherwise.
- Left-clicking the toolbar icon opens an address you choose in **Options** (default: this
  project's page). `www.example.com` is accepted; only `http(s)` is allowed.
- Images are shown via `<img>`, so a separate image domain needs no extra permission.

## Install / develop
Install from the [Chrome Web Store](https://chromewebstore.google.com/detail/moigncbnjljcfokcngkjdaldfcopckio), or load locally with no build step:
open `chrome://extensions`, enable Developer mode, **Load unpacked**, and select this folder.

Tests (development only, not packaged): `npm install`, `npx playwright install chromium`, then
`npm test`. They load this folder as an unpacked extension into Playwright's Chromium with a
temporary profile and serve a local fixture in place of `github.com`, with no network access.

## Publish
Source art: `design/*.svg` (PNGs in `icons/`), store assets in `store/`. Zip `manifest.json`,
`_locales/`, `src/`, `icons/` and upload to the Chrome Web Store. Use [PRIVACY.md](PRIVACY.md) as
the privacy policy.

### Release checklist
The `Release & Publish to Chrome Web Store` workflow runs on a `v*` tag push.
1. Bump `version` in `manifest.json`.
2. Write `release-notes/vX.Y.Z.md` for users: what changed, whether new permissions are needed,
   and the compare link (`https://github.com/plaonn/floating-image-viewer-for-github/compare/vPREV...vX.Y.Z`).
   This file becomes the GitHub release body. A missing, empty, `TODO`, or link-only file fails
   the workflow before anything is published.
3. Commit both, push, then tag `vX.Y.Z` and push the tag.
4. On a rerun, a release body that matches the file, or is empty or only a compare link, is
   updated safely. If someone edited the body on GitHub, the run stops instead of overwriting
   it: copy the live body into the notes file and rerun.
5. The Store step runs only after the live release is published with readable notes and the zip.
   `skip_github_release` (manual run) is a Store-only retry: it changes nothing on GitHub and
   still requires that published release.

## License
[MIT](LICENSE)
