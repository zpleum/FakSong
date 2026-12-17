(() => {
  const icon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  const motionMs = 170;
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
  function animatePlayedHistory(details) {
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
    const summary = event.target.closest?.("details.played-history > summary");
    if (!summary) return;
    event.preventDefault();
    animatePlayedHistory(summary.parentElement);
  }, true);
  function dialog(message, options = {}) {
    return new Promise((resolve) => {
      const layer = document.createElement("dialog"); layer.className = "ui-dialog-backdrop";
      const box = document.createElement("section"); box.className = "ui-dialog"; box.setAttribute("role", "alertdialog"); box.setAttribute("aria-modal", "true");
      const heading = document.createElement("h2"); heading.textContent = options.title || (options.confirm ? "ยืนยันรายการ" : "แจ้งเตือน"); heading.id = "uiDialogTitle"; box.setAttribute("aria-labelledby", heading.id);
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
      box.append(close, heading, text, actions);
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
  };
})();
