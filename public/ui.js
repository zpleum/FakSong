(() => {
  const icon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  const motionMs = 170;
  const headingPaths = {
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/>',
    warning: '<path d="M12 3 2.5 20h19zM12 9v4m0 3h.01"/>',
    settings: '<path d="M4 7h16M4 12h16M4 17h16"/><circle cx="9" cy="7" r="2"/><circle cx="15" cy="12" r="2"/><circle cx="8" cy="17" r="2"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
    music: '<path d="M9 17V6l11-2v11M9 9l11-2"/><ellipse cx="6" cy="18" rx="3" ry="2"/><ellipse cx="17" cy="16" rx="3" ry="2"/>',
    list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
    message: '<path d="M4 5h16v12H9l-5 4z"/>',
    award: '<path d="M8 3h8v6a4 4 0 0 1-8 0zM8 5H4v3a4 4 0 0 0 4 4m8-7h4v3a4 4 0 0 1-4 4M12 13v5m-5 3h10m-8-3h6"/>'
  };
  headingPaths.user = '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>';
  headingPaths.door = '<path d="M4 21h16M7 21V4l10-2v19M13 12h.01"/>';
  const popupHeadings = ".ui-dialog h2, .fak-summary-head h2, .fak-sheet .fak-queue-heading > h3, .popup-mini-head h3";
  const brandedPage = () => document.body?.matches(".host-page, .guest-page");
  function decorateHeading(heading, danger = false) {
    if (brandedPage()) return;
    if (!heading || heading.dataset.popupIcon) return;
    const title = heading.textContent;
    const type = danger ? "warning"
      : /ซิงก์|sync/i.test(title) ? "clock"
      : /ตั้งค่า|settings/i.test(title) ? "settings"
      : /สรุป|อันดับ|summary|ranking/i.test(title) ? "award"
      : /ผู้ดูแล|admin/i.test(title) ? "user"
      : /สร้างห้อง|create room/i.test(title) ? "door"
      : /ข้อความ|message/i.test(title) ? "message"
      : /คิว|queue/i.test(title) ? "list"
      : /เพลง|song|music/i.test(title) ? "music" : "info";
    heading.dataset.popupIcon = type;
    const badge = document.createElement("span");
    badge.className = "popup-heading-icon" + (type === "warning" ? " is-danger" : "");
    badge.setAttribute("aria-hidden", "true");
    badge.innerHTML = '<svg viewBox="0 0 24 24">' + headingPaths[type] + '</svg>';
    heading.prepend(badge);
  }
  function brandPopupHeader(header) {
    if (!brandedPage() || header.classList.contains("popup-branded-head")) return;
    const heading = header.querySelector("h2, h3");
    if (!heading) return;
    let copy = heading;
    while (copy.parentElement !== header) copy = copy.parentElement;
    if (copy === heading) {
      copy = document.createElement("div");
      header.insertBefore(copy, heading);
      copy.append(heading);
      const description = copy.nextElementSibling;
      if (description?.tagName === "P") copy.append(description);
    }
    copy.classList.add("popup-brand-copy");
    heading.querySelectorAll(".popup-heading-icon").forEach((icon) => icon.remove());
    const brand = document.createElement("div");
    brand.className = "popup-brand-lockup";
    brand.setAttribute("role", "img");
    brand.setAttribute("aria-label", "FakSong");
    brand.innerHTML = '<img src="/favicon.svg" alt="" width="48" height="48"><span aria-hidden="true">Fak<b>Song</b></span>';
    header.insertBefore(brand, copy);
    header.classList.add("popup-branded-head");
  }
  function scanPopupHeadings(root) {
    if (!(root instanceof Element)) return;
    if (root.matches(popupHeadings)) decorateHeading(root);
    root.querySelectorAll(popupHeadings).forEach((heading) => decorateHeading(heading));
    const standardize = (box) => {
      const heading = box.querySelector(":scope > h2");
      if (!heading) return;
      const close = box.querySelector(":scope > .ui-dialog-close");
      const description = box.matches(".lyrics-sync-controls")
        ? box.querySelector(":scope > p") : null;
      const header = document.createElement("header");
      header.className = "popup-standard-head";
      const copy = document.createElement("div");
      copy.className = "popup-standard-copy";
      box.prepend(header);
      header.append(copy);
      copy.append(heading);
      if (description) copy.append(description);
      if (close) header.append(close);
    };
    if (root.matches(".ui-dialog")) standardize(root);
    root.querySelectorAll(".ui-dialog").forEach(standardize);
    if (brandedPage()) {
      const heads = ".popup-standard-head, .ui-dialog-head, .fak-summary-head, .popup-mini-head, .fak-queue-header";
      if (root.matches(heads)) brandPopupHeader(root);
      root.querySelectorAll(heads).forEach(brandPopupHeader);
    }
  }
  const headingObserver = new MutationObserver((records) => {
    records.forEach((record) => record.addedNodes.forEach(scanPopupHeadings));
  });
  headingObserver.observe(document.documentElement, { childList: true, subtree: true });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => scanPopupHeadings(document.documentElement), { once: true });
  else scanPopupHeadings(document.documentElement);
  function setOpen(element, open) {
    if (!element) return;
    clearTimeout(element._uiMotionTimer);
    if (open) {
      element.classList.remove("ui-closing");
      element.classList.remove("hidden");
      element._uiMotionTimer = setTimeout(() => element.classList.remove("ui-opening"), motionMs);
      element.classList.add("ui-opening");
      return;
    }
    if (element.classList.contains("hidden")) return;
    element.classList.remove("ui-opening");
    element.classList.add("ui-closing");
    element._uiMotionTimer = setTimeout(() => {
      element.classList.add("hidden");
      element.classList.remove("ui-closing");
    }, motionMs);
  }
  function closeDialog(layer) {
    if (!layer?.open || layer.classList.contains("ui-closing")) return;
    layer.classList.add("ui-closing");
    layer._uiMotionTimer = setTimeout(() => {
      if (layer.open) layer.close();
      layer.classList.remove("ui-closing");
    }, motionMs);
  }
  function animateDisclosure(details) {
    const content = details.querySelector(":scope > .played-history-content");
    const summary = details.querySelector(":scope > summary");
    if (!content || !summary) return;
    clearTimeout(details._historyTimer);
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const reset = () => {
      content.style.removeProperty("height");
      content.style.removeProperty("opacity");
      content.style.removeProperty("transform");
      content.style.removeProperty("overflow");
    };
    const animateOpen = () => {
      const reversing = details._historyClosing;
      const startHeight = reversing ? content.getBoundingClientRect().height : 0;
      if (!reversing) content.style.height = "0px";
      details._historyClosing = false;
      details.classList.remove("history-closing");
      details.open = true;
      summary.setAttribute("aria-expanded", "true");
      if (reduced) return reset();
      const targetHeight = content.scrollHeight;
      content.style.height = startHeight + "px";
      content.style.overflow = "hidden";
      content.style.opacity = "0";
      content.style.transform = "translateY(-5px)";
      void content.offsetHeight;
      requestAnimationFrame(() => {
        content.style.height = targetHeight + "px";
        content.style.opacity = "1";
        content.style.transform = "translateY(0)";
      });
      details._historyTimer = setTimeout(reset, 280);
    };
    if (!details.open || details._historyClosing) return animateOpen();
    summary.setAttribute("aria-expanded", "false");
    if (reduced) { details.open = false; return reset(); }
    details._historyClosing = true;
    details.classList.add("history-closing");
    content.style.height = content.getBoundingClientRect().height + "px";
    content.style.overflow = "hidden";
    content.style.opacity = "1";
    content.style.transform = "translateY(0)";
    void content.offsetHeight;
    requestAnimationFrame(() => {
      content.style.height = "0px";
      content.style.opacity = "0";
      content.style.transform = "translateY(-5px)";
    });
    details._historyTimer = setTimeout(() => {
      details.open = false;
      details._historyClosing = false;
      details.classList.remove("history-closing");
      reset();
    }, 280);
  }
  document.addEventListener("click", (event) => {
    const summary = event.target.closest?.("details.played-history > summary, details.guide > summary");
    if (!summary) return;
    event.preventDefault();
    animateDisclosure(summary.parentElement);
  }, true);
  function animatePanelSwap(stage, current, next) {
    return new Promise((resolve) => {
      if (!stage || !current || !next || current === next) return resolve();
      const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (reduced) {
        current.hidden = true;
        next.hidden = false;
        return resolve();
      }

      const startHeight = stage.getBoundingClientRect().height;
      const savedStyle = {
        position: next.style.position,
        inset: next.style.inset,
        width: next.style.width,
        visibility: next.style.visibility,
      };
      next.hidden = false;
      next.style.position = "absolute";
      next.style.inset = "0 auto auto 0";
      next.style.width = "100%";
      next.style.visibility = "hidden";
      const targetHeight = next.getBoundingClientRect().height;
      next.hidden = true;
      Object.assign(next.style, savedStyle);

      stage.style.height = `${startHeight}px`;
      stage.style.overflow = "hidden";
      stage.style.transition = `height ${motionMs + 90}ms cubic-bezier(.22,1,.36,1)`;
      void stage.offsetHeight;
      requestAnimationFrame(() => { stage.style.height = `${targetHeight}px`; });

      const outgoingAnimation = current.animate(
        [{ opacity: 1, transform: "translateY(0)" }, { opacity: 0, transform: "translateY(-5px)" }],
        { duration: 120, easing: "ease", fill: "forwards" },
      );
      outgoingAnimation.finished.catch(() => {}).then(() => {
        current.hidden = true;
        outgoingAnimation.cancel();
        next.hidden = false;
        next.animate(
          [{ opacity: 0, transform: "translateY(5px)" }, { opacity: 1, transform: "translateY(0)" }],
          { duration: motionMs, easing: "cubic-bezier(.22,1,.36,1)" },
        ).finished.catch(() => {}).then(() => {
          stage.style.removeProperty("height");
          stage.style.removeProperty("overflow");
          stage.style.removeProperty("transition");
          resolve();
        });
      });
    });
  }
  function dialog(message, options = {}) {
    return new Promise((resolve) => {
      const layer = document.createElement("dialog"); layer.className = "ui-dialog-backdrop";
      const box = document.createElement("section"); box.className = "ui-dialog"; box.setAttribute("role", "alertdialog"); box.setAttribute("aria-modal", "true");
      const heading = document.createElement("h2"); heading.textContent = options.title || (options.confirm ? "ยืนยันรายการ" : "แจ้งเตือน"); heading.id = "uiDialogTitle"; box.setAttribute("aria-labelledby", heading.id);
      box.classList.add("ui-dialog-message");
      decorateHeading(heading, options.danger);
      const close = document.createElement("button"); close.type = "button"; close.className = "ui-dialog-close"; close.innerHTML = icon; close.setAttribute("aria-label", "ปิดหน้าต่าง");
      const text = document.createElement("p"); text.textContent = String(message ?? "");
      const actions = document.createElement("div"); actions.className = "ui-dialog-actions";
      let done = false;
      const finish = (value) => {
        if (done) return;
        done = true;
        closeDialog(layer);
        setTimeout(() => layer.remove(), motionMs + 20);
        resolve(value);
      };
      close.onclick = () => finish(false);
      let cancel = null;
      if (options.confirm) {
        cancel = document.createElement("button"); cancel.type = "button"; cancel.className = "ui-dialog-secondary"; cancel.textContent = options.cancelText || "ยกเลิก"; cancel.onclick = () => finish(false); actions.append(cancel);
      }
      const ok = document.createElement("button"); ok.type = "button"; ok.className = "ui-dialog-primary" + (options.danger ? " danger" : ""); ok.textContent = options.okText || "ตกลง"; ok.onclick = () => finish(options.confirm ? true : undefined); actions.append(ok);
      box.append(close, heading, text);
      if (options.song?.title) {
        const song = document.createElement("div"); song.className = "ui-dialog-song";
        const image = document.createElement("img");
        let id = String(options.song.videoId || "");
        if (!/^[\w-]{11}$/.test(id) && options.song.url) {
          try {
            const url = new URL(options.song.url);
            id = url.searchParams.get("v") || url.pathname.split("/").filter(Boolean).pop() || "";
          } catch (_) {}
        }
        const thumb = /^[\w-]{11}$/.test(id) ? "https://i.ytimg.com/vi/" + id + "/hqdefault.jpg" : options.song.thumb;
        if (thumb && /^https:\/\/i\.ytimg\.com\//.test(thumb)) {
          image.src = thumb; image.alt = ""; image.loading = "lazy";
          image.addEventListener("error", () => image.remove(), { once: true });
          song.append(image);
        }
        const copy = document.createElement("div");
        const title = document.createElement("strong"); title.textContent = options.song.title;
        copy.append(title);
        if (options.song.author) {
          const author = document.createElement("span"); author.textContent = options.song.author; copy.append(author);
        }
        song.append(copy); box.append(song);
      }
      box.append(actions);
      layer.append(box);
      document.body.append(layer);
      layer.addEventListener("click", (e) => { if (e.target === layer) finish(false); });
      layer.addEventListener("cancel", (e) => { e.preventDefault(); finish(false); });
      layer.showModal();
      (options.danger && cancel ? cancel : ok).focus();
    });
  }
  function addPasswordToggles() {
    document.querySelectorAll('input[type="password"]').forEach((input) => {
      if (input.dataset.visibilityControl) return;
      input.dataset.visibilityControl = "true";
      const wrap = document.createElement("span"); wrap.className = "password-field";
      input.parentNode.insertBefore(wrap, input); wrap.append(input);
      const button = document.createElement("button"); button.type = "button"; button.className = "password-toggle";
      button.setAttribute("aria-pressed", "false");
      const draw = (visible) => {
        button.innerHTML = visible
          ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><path d="M4 4l16 16"/></svg>'
          : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
        const en = window.FSLang === "en";
        button.setAttribute("aria-label", visible ? (en ? "Hide password" : "ซ่อนรหัสผ่าน") : (en ? "Show password" : "แสดงรหัสผ่าน"));
        button.setAttribute("title", visible ? (en ? "Hide password" : "ซ่อนรหัสผ่าน") : (en ? "Show password" : "แสดงรหัสผ่าน"));
      };
      button.onclick = () => {
        const visible = input.type === "password";
        input.type = visible ? "text" : "password";
        button.setAttribute("aria-pressed", String(visible)); draw(visible); input.focus();
      };
      draw(false); wrap.append(button);
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", addPasswordToggles, { once:true });
  else addPasswordToggles();
  window.FakUI = {
    confirm: (message, options = {}) => dialog(message, { ...options, confirm: true }),
    alert: (message, options = {}) => dialog(message, options),
    setOpen,
    closeDialog,
    animatePanelSwap,
  };
})();
