# Floating Image Viewer for GitHub

Unofficial Chrome (MV3) extension: click an image in a PR/issue/comment to view it in a
zoomable floating viewer. Unlike similar extensions, you can register **self-hosted GitHub
(Enterprise)** addresses.

- Click image → viewer. `←`/`→` navigate, `Esc` close, wheel or `+`/`-` zoom, drag to pan,
  double-click toggles 2×, `0` resets. Modifier-clicks keep default behavior.
- Right-click the toolbar icon on your GitHub page → "Enable on this domain" (or "Disable"). Enabled hosts are managed via Chrome permissions; list/remove them on the Options page.
- Left-clicking the toolbar icon opens an address you choose in Options (default: this project page).
- Images are shown via `<img>`, so a separate image domain needs no extra permission.

## Develop
No build step. `chrome://extensions` → Developer mode → Load unpacked → this folder.

## Publish
Source art: `design/*.svg` (PNGs in `icons/`). Zip the contents (`manifest.json`, `src/`, `icons/`) and upload to the Chrome Web Store.
Use [PRIVACY.md](PRIVACY.md) as the privacy policy. Mention "unofficial, not affiliated with GitHub".
