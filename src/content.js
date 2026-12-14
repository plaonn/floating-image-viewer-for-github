(() => {
  if (window.__fivLoaded) return;
  window.__fivLoaded = true;

  // Tell the background this tab is active so it can color the toolbar icon.
  const ping = () => chrome.runtime.sendMessage({ type: "active" }).catch(() => {});
  ping();
  window.addEventListener("pageshow", (e) => e.persisted && ping());

  const BODY_SEL = ".markdown-body, .comment-body";
  const LINK_SVG =
    '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M6 3h7v7"/><path d="M13 3L5 11"/></svg>';
  const CLOSE_SVG =
    '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M4 4l8 8"/><path d="M12 4l-8 8"/></svg>';
  let overlay, stage, imgEl, footer, caption, captionText, captionToggle, counter, linkBtn,
    list = [], index = 0, scale = 1, tx = 0, ty = 0, captionExpanded = false;

  const msg = (key, fallback) => {
    try { return chrome.i18n.getMessage(key) || fallback; } catch { return fallback; }
  };

  const isViewable = (img) =>
    img.closest(BODY_SEL) &&
    !img.matches(".emoji, .avatar, [data-hovercard-type]") &&
    !img.closest("g-emoji");

  const linkOf = (img) => {
    const a = img?.closest("a[href]");
    return a && /^https?:/i.test(a.href) ? a : null;
  };

  function applyLink(el, srcLink) {
    el.href = srcLink.href;
    const target = srcLink.getAttribute("target");
    if (target) {
      el.target = target;
      el.rel = srcLink.getAttribute("rel") || (target === "_blank" ? "noopener noreferrer" : "");
    } else {
      el.removeAttribute("target");
      el.removeAttribute("rel");
    }
    el.title = srcLink.href;
  }

  let hoverBtn, hoverImg = null, hideTimer = 0;

  function ensureHoverBtn() {
    if (hoverBtn && hoverBtn.isConnected) return hoverBtn;
    hoverBtn = document.createElement("a");
    hoverBtn.id = "fiv-hover-link";
    hoverBtn.setAttribute("aria-label", "Open link");
    hoverBtn.innerHTML = LINK_SVG;
    hoverBtn.hidden = true;
    hoverBtn.addEventListener("mouseenter", () => clearTimeout(hideTimer));
    hoverBtn.addEventListener("mouseleave", (e) => {
      if (e.relatedTarget !== hoverImg) scheduleHide();
    });
    hoverBtn.addEventListener("click", () => hideHoverBtn());
    document.body.append(hoverBtn);
    return hoverBtn;
  }

  function hideHoverBtn() {
    clearTimeout(hideTimer);
    hoverImg = null;
    if (hoverBtn) hoverBtn.hidden = true;
  }

  function scheduleHide() {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(hideHoverBtn, 120);
  }

  function showHoverBtn(img, srcLink) {
    const rect = img.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return;
    const btn = ensureHoverBtn();
    clearTimeout(hideTimer);
    hoverImg = img;
    applyLink(btn, srcLink);

    const compact = rect.height < 48 || rect.width < 48;
    const size = compact ? 22 : 26;
    btn.classList.toggle("fiv-compact", compact);
    const rawLeft = compact ? rect.right - 10 : rect.right - size - 6;
    const rawTop = compact ? rect.top - 8 : rect.top + 6;
    const left = Math.min(Math.max(4, rawLeft), window.innerWidth - size - 4);
    const top = Math.min(Math.max(4, rawTop), window.innerHeight - size - 4);
    btn.style.left = `${left}px`;
    btn.style.top = `${top}px`;
    btn.hidden = false;
  }

  function collect() {
    return [...document.querySelectorAll(BODY_SEL)]
      .flatMap((b) => [...b.querySelectorAll("img")])
      .filter(isViewable);
  }

  const srcOf = (img) => img.currentSrc || img.src;

  function apply() {
    imgEl.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`;
  }

  // The caption only shows the source image's own alt text, as plain text. The stage
  // above it shrinks to make room, so the description never covers the image.
  function setCaptionExpanded(expanded) {
    if (expanded && !captionExpanded) footer.style.setProperty("--fiv-footer-rest", `${footer.offsetHeight}px`);
    captionExpanded = expanded;
    caption.classList.toggle("fiv-expanded", expanded);
    overlay.classList.toggle("fiv-caption-expanded", expanded);
    captionToggle.setAttribute("aria-expanded", String(expanded));
    captionToggle.textContent = expanded ? msg("captionLess", "Less") : msg("captionMore", "More");
    if (!expanded) captionText.scrollTop = 0;
  }

  // Offer More/Less only when the text really needs more than two lines at the
  // current width. scrollHeight is the full text height whether clamped or not.
  function measureCaption() {
    if (!overlay || caption.hidden) return;
    const lineHeight = parseFloat(getComputedStyle(captionText).lineHeight) || 19;
    const overflows = captionText.scrollHeight > lineHeight * 2 + 1;
    captionToggle.hidden = !overflows;
    if (!overflows && captionExpanded) setCaptionExpanded(false);
  }

  function updateCaption(img) {
    const alt = img.getAttribute("alt");
    // Keep the source alt on the enlarged image for assistive technology.
    if (alt === null) imgEl.removeAttribute("alt");
    else imgEl.setAttribute("alt", alt);
    const text = (alt || "").trim();
    captionText.textContent = text;
    caption.hidden = !text;
    overlay.classList.toggle("fiv-has-caption", !!text);
    setCaptionExpanded(false);
    captionToggle.hidden = true;
    measureCaption();
  }

  const captionScrollable = () =>
    captionExpanded && !caption.hidden && captionText.scrollHeight > captionText.clientHeight;

  function show(i) {
    index = (i + list.length) % list.length;
    scale = 1; tx = 0; ty = 0;
    const current = list[index];
    imgEl.src = srcOf(current);
    updateCaption(current);
    counter.textContent = `${index + 1} / ${list.length}`;
    counter.hidden = list.length < 2;
    const srcLink = linkOf(current);
    if (srcLink) {
      applyLink(linkBtn, srcLink);
      linkBtn.hidden = false;
    } else {
      linkBtn.hidden = true;
    }
    apply();
  }

  function close() {
    overlay?.remove();
    overlay = null;
    captionExpanded = false;
    document.removeEventListener("keydown", onKey, true);
    window.removeEventListener("resize", measureCaption);
  }

  function onKey(e) {
    if (e.key === "Escape") close();
    else if (e.key === "ArrowRight") show(index + 1);
    else if (e.key === "ArrowLeft") show(index - 1);
    else if (e.key === "+" || e.key === "=") { scale *= 1.2; apply(); }
    else if (e.key === "-") { scale /= 1.2; apply(); }
    else if (e.key === "0") { scale = 1; tx = ty = 0; apply(); }
    else if (captionScrollable() && ["ArrowUp", "ArrowDown", "PageUp", "PageDown"].includes(e.key)) {
      const step = e.key.startsWith("Page") ? captionText.clientHeight * 0.9 : 40;
      captionText.scrollBy({ top: e.key.endsWith("Up") ? -step : step });
    }
    else return;
    e.preventDefault();
    e.stopPropagation();
  }

  function open(img) {
    hideHoverBtn();
    list = collect();
    const i = list.indexOf(img);
    if (i < 0) return;

    overlay = document.createElement("div");
    overlay.id = "fiv-overlay";
    stage = document.createElement("div");
    stage.className = "fiv-stage";
    imgEl = document.createElement("img");
    stage.append(imgEl);
    footer = document.createElement("div");
    footer.className = "fiv-footer";
    caption = document.createElement("div");
    caption.className = "fiv-caption";
    caption.hidden = true;
    captionText = document.createElement("div");
    captionText.className = "fiv-caption-text";
    captionText.id = "fiv-caption-text";
    // The enlarged image already exposes the same alt text; don't announce it twice.
    captionText.setAttribute("aria-hidden", "true");
    captionText.tabIndex = -1;
    captionToggle = document.createElement("button");
    captionToggle.type = "button";
    captionToggle.className = "fiv-caption-toggle";
    captionToggle.setAttribute("aria-controls", captionText.id);
    captionToggle.hidden = true;
    captionToggle.addEventListener("click", () => setCaptionExpanded(!captionExpanded));
    caption.append(captionText, captionToggle);
    counter = document.createElement("div");
    counter.className = "fiv-counter";
    footer.append(caption, counter);
    const actions = document.createElement("div");
    actions.className = "fiv-actions";
    linkBtn = document.createElement("a");
    linkBtn.className = "fiv-btn fiv-link";
    linkBtn.setAttribute("aria-label", "Open link");
    linkBtn.innerHTML = LINK_SVG;
    linkBtn.addEventListener("click", () => {
      if (!linkBtn.target || linkBtn.target === "_self") close();
    });
    const x = document.createElement("button");
    x.type = "button";
    x.className = "fiv-btn fiv-close";
    x.innerHTML = CLOSE_SVG;
    x.setAttribute("aria-label", "Close");
    actions.append(linkBtn, x);
    overlay.append(stage, footer, actions);
    document.body.append(overlay);

    x.onclick = close;
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay || e.target === stage || e.target === footer) close();
    });
    overlay.addEventListener("wheel", (e) => {
      if (caption.contains(e.target)) {
        // Wheel over the description scrolls the text (when it can), never zooms.
        if (e.ctrlKey || !captionText.contains(e.target) || !captionScrollable()) e.preventDefault();
        return;
      }
      e.preventDefault();
      scale = Math.min(20, Math.max(0.1, scale * (e.deltaY < 0 ? 1.1 : 1 / 1.1)));
      apply();
    }, { passive: false });

    let drag = null;
    imgEl.addEventListener("pointerdown", (e) => {
      drag = { x: e.clientX - tx, y: e.clientY - ty };
      imgEl.setPointerCapture(e.pointerId);
    });
    imgEl.addEventListener("pointermove", (e) => {
      if (!drag) return;
      tx = e.clientX - drag.x; ty = e.clientY - drag.y; apply();
    });
    imgEl.addEventListener("pointerup", () => { drag = null; });
    imgEl.addEventListener("dblclick", () => { scale = scale === 1 ? 2 : 1; tx = ty = 0; apply(); });

    document.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", measureCaption, { passive: true });
    show(i);
  }

  // Delegated, so it survives Turbo page navigation and dynamically loaded comments.
  document.addEventListener("click", (e) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const img = e.target instanceof Element && e.target.closest("img");
    if (!img || !isViewable(img) || overlay) return;
    e.preventDefault();
    e.stopPropagation();
    open(img);
  }, true);

  document.addEventListener("mouseover", (e) => {
    if (overlay || !(e.target instanceof Element)) return;
    if (hoverBtn && (e.target === hoverBtn || hoverBtn.contains(e.target))) {
      clearTimeout(hideTimer);
      return;
    }
    const img = e.target.closest("img");
    if (!img || !isViewable(img)) return;
    const srcLink = linkOf(img);
    if (srcLink) showHoverBtn(img, srcLink);
    else hideHoverBtn();
  }, true);

  document.addEventListener("mouseout", (e) => {
    if (!hoverImg || !(e.target instanceof Element)) return;
    if (e.target !== hoverImg) return;
    const to = e.relatedTarget;
    if (to instanceof Node && hoverBtn && hoverBtn.contains(to)) return;
    scheduleHide();
  }, true);

  window.addEventListener("scroll", hideHoverBtn, { capture: true, passive: true });
  window.addEventListener("resize", hideHoverBtn, { passive: true });
  document.addEventListener("turbo:before-visit", hideHoverBtn);
})();
