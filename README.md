# Floating Image Viewer for GitHub

Unofficial Chrome (MV3) extension: click an image in a PR/issue/comment to view it in a
zoomable floating viewer. Unlike similar extensions, you can register **self-hosted GitHub
(Enterprise)** addresses.

- Click image → viewer. `←`/`→` navigate, `Esc` close, wheel or `+`/`-` zoom, drag to pan,
  double-click toggles 2×, `0` resets. Modifier-clicks keep default behavior.
- Click the toolbar icon on your GitHub page → "Enable on this domain" (or right-click the icon for the same menu). The popup also lists and removes enabled hosts.
- Images are shown via `<img>`, so a separate image domain needs no extra permission.

## Develop
No build step. `chrome://extensions` → Developer mode → Load unpacked → this folder.

## Publish
Zip the contents (`manifest.json`, `src/`, `icons/`) and upload to the Chrome Web Store.
Use [PRIVACY.md](PRIVACY.md) as the privacy policy. Mention "unofficial, not affiliated with GitHub".
