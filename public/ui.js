(() => {
  const icon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  function dialog(message, options = {}) {
    return new Promise((resolve) => {
      const layer = document.createElement("div"); layer.className = "ui-dialog-backdrop";
      const box = document.createElement("section"); box.className = "ui-dialog"; box.setAttribute("role", "alertdialog"); box.setAttribute("aria-modal", "true");
      const heading = document.createElement("h2"); heading.textContent = options.title || (options.confirm ? "ยืนยันรายการ" : "แจ้งเตือน"); heading.id = "uiDialogTitle"; box.setAttribute("aria-labelledby", heading.id);
      const close = document.createElement("button"); close.type = "button"; close.className = "ui-dialog-close"; close.innerHTML = icon; close.setAttribute("aria-label", "ปิดหน้าต่าง");
      const text = document.createElement("p"); text.textContent = String(message ?? "");
      const actions = document.createElement("div"); actions.className = "ui-dialog-actions";
      let done = false;
      const finish = (value) => { if (done) return; done = true; document.removeEventListener("keydown", onKey); layer.remove(); resolve(value); };
      const onKey = (e) => { if (e.key === "Escape") finish(false); };
      close.onclick = () => finish(false);
      if (options.confirm) {
        const cancel = document.createElement("button"); cancel.type = "button"; cancel.className = "ui-dialog-secondary"; cancel.textContent = options.cancelText || "ยกเลิก"; cancel.onclick = () => finish(false); actions.append(cancel);
      }
      const ok = document.createElement("button"); ok.type = "button"; ok.className = "ui-dialog-primary"; ok.textContent = options.okText || "ตกลง"; ok.onclick = () => finish(options.confirm ? true : undefined); actions.append(ok);
      box.append(close, heading, text, actions);
      const fullscreenLayer = document.fullscreenElement || document.webkitFullscreenElement || document.body;
      fullscreenLayer.append(layer);
      layer.addEventListener("click", (e) => { if (e.target === layer) finish(false); });
      document.addEventListener("keydown", onKey); ok.focus();
    });
  }
  window.FakUI = { confirm: (message, options = {}) => dialog(message, { ...options, confirm: true }), alert: (message, options = {}) => dialog(message, options) };
})();
