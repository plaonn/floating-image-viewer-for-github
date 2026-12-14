// chrome.i18n picks the messages for Chrome's UI language (Korean → _locales/ko) and falls
// back to the manifest's default_locale (en) for every other language.
export function t(key, fallback = "", substitutions) {
  try {
    return chrome.i18n.getMessage(key, substitutions) || fallback;
  } catch {
    return fallback;
  }
}

// Replaces el's content with a localized message whose $1, $2… placeholders are filled with
// the given nodes or strings. Everything is inserted as DOM text/nodes; the message is never
// parsed as HTML. Keeps the existing content if the message is missing.
export function fillText(el, key, parts) {
  const marks = parts.map((_, i) => `⁣${i}⁣`);
  const msg = t(key, "", marks);
  if (!msg) return;
  const out = [];
  for (const piece of msg.split(/(⁣\d+⁣)/)) {
    const m = /^⁣(\d+)⁣$/.exec(piece);
    if (!m) { if (piece) out.push(piece); continue; }
    const part = parts[Number(m[1])];
    out.push(typeof part === "string" ? part : part);
  }
  el.replaceChildren(...out);
}
