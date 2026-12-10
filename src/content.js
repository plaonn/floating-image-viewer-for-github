(() => {
  if (window.__fivLoaded) return;
  window.__fivLoaded = true;

  // Tell the background this tab is active so it can color the toolbar icon.
  const ping = () => chrome.runtime.sendMessage({ type: "active" }).catch(() => {});
  ping();
  window.addEventListener("pageshow", (e) => e.persisted && ping());

  const BODY_SEL = ".markdown-body, .comment-body";
  let overlay, imgEl, counter, list = [], index = 0, scale = 1, tx = 0, ty = 0;

  const isViewable = (img) =>
    img.closest(BODY_SEL) &&
    !img.matches(".emoji, .avatar, [data-hovercard-type]") &&
    !img.closest("g-emoji");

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
    imgEl.src = srcOf(list[index]);
    counter.textContent = `${index + 1} / ${list.length}`;
    counter.hidden = list.length < 2;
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
    list = collect();
    const i = list.indexOf(img);
    if (i < 0) return;

    overlay = document.createElement("div");
    overlay.id = "fiv-overlay";
    imgEl = document.createElement("img");
    counter = document.createElement("div");
    counter.className = "fiv-counter";
    const x = document.createElement("button");
    x.className = "fiv-close";
    x.textContent = "×";
    x.setAttribute("aria-label", "Close");
    overlay.append(imgEl, counter, x);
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
})();
