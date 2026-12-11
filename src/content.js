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
  let overlay, imgEl, counter, linkBtn, list = [], index = 0, scale = 1, tx = 0, ty = 0;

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

  function show(i) {
    index = (i + list.length) % list.length;
    scale = 1; tx = 0; ty = 0;
    const current = list[index];
    imgEl.src = srcOf(current);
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
    document.removeEventListener("keydown", onKey, true);
  }

  function onKey(e) {
    if (e.key === "Escape") close();
    else if (e.key === "ArrowRight") show(index + 1);
    else if (e.key === "ArrowLeft") show(index - 1);
    else if (e.key === "+" || e.key === "=") { scale *= 1.2; apply(); }
    else if (e.key === "-") { scale /= 1.2; apply(); }
    else if (e.key === "0") { scale = 1; tx = ty = 0; apply(); }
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
    imgEl = document.createElement("img");
    counter = document.createElement("div");
    counter.className = "fiv-counter";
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
    overlay.append(imgEl, counter, actions);
    document.body.append(overlay);

    x.onclick = close;
    overlay.addEventListener("click", (e) => { if (e.target === overlay) close(); });
    overlay.addEventListener("wheel", (e) => {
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
