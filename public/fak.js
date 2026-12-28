(() => {
  const host = location.pathname.includes("/host/");
  const room = decodeURIComponent(location.pathname.split("/").filter(Boolean).pop() || "");
  if (!room || room === "host") return;
  let summaryOpen = false, summaryWanted = false, summaryWantedPage = 0;
  let summaryCloseHandler = null, summaryPageHandler = null;
  const nameKey = "fak.name." + room;
  const anonymousKey = "fak.anonymous." + room;
  const isAnonymous = () => localStorage.getItem(anonymousKey) === "1";
  const guestName = () => localStorage.getItem(nameKey) || localStorage.getItem("fak.name") || "";
  const cid = () => localStorage.getItem("fs.clientId") || "";
  const el = (tag, cls, text, parent) => {
    const e = document.createElement(tag); e.className = cls || ""; e.textContent = text || "";
    if (parent) parent.append(e); return e;
  };
  const post = async (url, body) => {
    const r = await fetch(url, body && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json();
    if (r.status === 409 && url === "/fs/add" && j.duplicate && !body?.allowDuplicate) {
      const match = j.match || {};
      const confirmed = await window.FakUI.confirm(window.t(match.where || "อยู่ในคิว") + " · " + window.t("ต้องการเพิ่มซ้ำหรือไม่?"),
        { title: window.t("พบเพลงซ้ำ"), okText: window.t("เพิ่มซ้ำ"), cancelText: window.t("ยกเลิก"), song: { ...body, ...match } });
      if (!confirmed) { const cancelled = new Error("ยกเลิกการเพิ่มเพลงซ้ำ"); cancelled.name = "AbortError"; throw cancelled; }
      return post(url, { ...body, allowDuplicate: true });
    }
    if (!r.ok) { const error = new Error(j.error); error.data = j; throw error; }
    return j;
  };
  const args = (extra) => ({ room, clientId: cid(), name: isAnonymous() ? window.t("ไม่ระบุตัวตน") : guestName(), anonymous: isAnonymous(), ...extra });
  const requestSummaryDisplay = async (on, page) => {
    const token = localStorage.getItem((host ? "fs.hostToken." : "fs.admin.") + room) || "";
    const result = await post("/fs/host/summary-display", { room, token, on, ...(page == null ? {} : { page }) });
    if (host) setSummaryDisplay(on, result.page);
    else if (page == null) toast(on ? "เปิดสรุปบนจอใหญ่แล้ว" : "ปิดสรุปบนจอใหญ่แล้ว", "ok");
  };
  function setSummaryDisplay(on, page = 0) {
    if (!host) return;
    const wasWanted = summaryWanted;
    summaryWanted = !!on;
    summaryWantedPage = page === 1 ? 1 : 0;
    if (summaryWanted) {
      document.querySelectorAll("dialog[open]").forEach((dialog) => window.FakUI?.closeDialog(dialog));
      if (!summaryOpen) summary(true).catch((error) => toast(error.message, "err"));
      else summaryPageHandler?.(summaryWantedPage);
    } else if (wasWanted) {
      summaryCloseHandler?.();
    }
  }
  const call = async (act, extra) => {
    const d = await post("/fs/fak/" + act, args(extra));
    if (d.queue) render(d);
    return d;
  };
  // Line icons are static markup, so they can be assigned with innerHTML.
  const ICONS = {
    heart: "M12 20s-8-4.7-8-10.5A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 8 2.5C20 15.300 12 20 12 20z",
    flame: "M12 3c1 4 6 5.500 6 11a6 6 0 0 1-12 0c0-2.500 1.500-4 2.500-5 .3 2 1.200 2.800 2 3C10 9 10.500 6 12 3z",
    laugh: "M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0M7.500 13h9a4.500 4.500 0 0 1-9 0zM8 9h2M14 9h2",
    thumb: "M7 11v9H4v-9zM7 11l4-8a2 2 0 0 1 2 2v4h5a2 2 0 0 1 2 2.300l-1.200 7A2 2 0 0 1 16.800 20H7",
    star: "M12 3l2.700 5.600 6.100.9-4.400 4.300 1 6.100L12 17l-5.400 2.900 1-6.100-4.400-4.300 6.100-.9z",
    spark: "M10 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2zM18 15v6M15 18h6",
    mail: "M3 6h18v12H3zM3 7l9 7 9-7",
    skip: "M5 5l10 7-10 7zM19 5v14",
    close: "M6 6l12 12M18 6L6 18",
    up: "M12 19V5M6 11l6-6 6 6",
    list: "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01",
    monitor: "M3 4h18v13H3zM8 21h8M12 17v4",
    check: "M5 13l4.5 4.5L19 7.5",
    share: "M12 16V4M7 9l5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6",
    info: "M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18M12 11v5M12 7.5v.7",
  };
  const REACT = { "\u2764\uFE0F": ["heart", "หัวใจ"], "\u{1F525}": ["flame", "ไฟ"], "\u{1F602}": ["laugh", "ขำ"], "\u{1F44F}": ["thumb", "ถูกใจ"], "\u{1F979}": ["star", "ประทับใจ"], "\u{1F389}": ["spark", "ฉลอง"] };
  // Keep sending emoji codes to the server while displaying their icon versions.
  const icon = (name) => `<svg class="fak-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;
  const label = (node, name, text) => {
    node.innerHTML = icon(name);
    if (text) el("span", "", text, node);
    return node;
  };
  const toast = (t, kind = "info") => {
    const k = kind === "ok" ? "ok" : kind === "err" ? "err" : "info";
    const e = el("div", `fak-toast ${k}`, "", document.body);
    const status = el("span", "fak-toast-status", "", e);
    label(status, k === "ok" ? "check" : k === "err" ? "close" : "info");
    el("span", "fak-toast-text", t, e);
    requestAnimationFrame(() => e.classList.add("show"));
    setTimeout(() => {
      e.classList.remove("show");
      e.classList.add("dismiss");
      setTimeout(() => e.remove(), 220);
    }, 2500);
  };
  const btn = (text, fn, parent, cls) => {
    const b = el("button", cls, text, parent); b.type = "button";
    b.onclick = () => Promise.resolve(fn()).catch((e) => { if (e.name !== "AbortError") toast(e.message, "err"); }); return b;
  };
  const summaryImage = async (data) => {
    const canvas = document.createElement("canvas");
    canvas.width = 1200; canvas.height = 1480;
    const ctx = canvas.getContext("2d");
    const pad = 64;
    const rounded = (x, y, w, h, r, fill, stroke = "") => {
      ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fillStyle = fill; ctx.fill();
      if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.stroke(); }
    };
    const write = (text, x, y, size, color = "#f5f6f8", weight = 500) => {
      ctx.font = `${weight} ${size}px system-ui, 'Noto Sans Thai', sans-serif`;
      ctx.fillStyle = color; ctx.fillText(String(text ?? ""), x, y);
    };
    const shorten = (text, max, size, weight = 500) => {
      let value = String(text ?? "");
      ctx.font = `${weight} ${size}px system-ui, 'Noto Sans Thai', sans-serif`;
      while (value.length > 2 && ctx.measureText(value).width > max) value = value.slice(0, -2) + "…";
      return value;
    };
    const bg = ctx.createLinearGradient(0, 0, 1200, 1480);
    bg.addColorStop(0, "#25272d"); bg.addColorStop(.52, "#151619"); bg.addColorStop(1, "#0d0e10");
    ctx.fillStyle = bg; ctx.fillRect(0, 0, canvas.width, canvas.height);
    const glow = ctx.createRadialGradient(1040, 20, 10, 1040, 20, 450);
    glow.addColorStop(0, "rgba(87,166,255,.18)"); glow.addColorStop(1, "rgba(87,166,255,0)");
    ctx.fillStyle = glow; ctx.fillRect(600, 0, 600, 520);

    write("FakSong", pad, 78, 28, "#ffffff", 750);
    write(shorten(`${window.t("ห้อง")} ${room}`, 550, 17), pad, 112, 17, "#c7cbd2", 500);
    ctx.textAlign = "right";
    write(new Intl.DateTimeFormat(window.FSLang === "en" ? "en" : "th-TH", { dateStyle: "medium" }).format(new Date()), 1200 - pad, 78, 16, "#a5a9b1", 500);
    write(window.t("สรุปอันดับ"), 1200 - pad, 145, 43, "#ffffff", 750);
    ctx.textAlign = "left";
    write(window.t("เรื่องราวและสถิติของห้องนี้"), pad, 150, 17, "#aeb2ba", 450);

    const heading = (text, y) => write(text, pad, y, 22, "#eef0f4", 700);
    heading(window.t("สถิติในห้อง"), 220);
    const metrics = data.metrics || [];
    const metricW = (1200 - pad * 2 - 28) / 3;
    metrics.slice(0, 6).forEach((item, i) => {
      const x = pad + (i % 3) * (metricW + 14), y = 244 + Math.floor(i / 3) * 112;
      rounded(x, y, metricW, 98, 17, "rgba(255,255,255,.055)", "rgba(255,255,255,.12)");
      write(shorten(window.t(item.label), metricW - 28, 14), x + 16, y + 28, 14, "#c6cad1", 500);
      write(shorten(item.value, metricW - 28, 31, 700), x + 16, y + 67, 31, "#ffffff", 700);
      write(shorten(window.t(item.note), metricW - 28, 12), x + 16, y + 87, 12, "#898e98", 450);
    });

    heading(window.t("รางวัลประจำงาน"), 500);
    const awards = data.awards || [];
    const awardW = (1200 - pad * 2 - 28) / 3;
    awards.slice(0, 3).forEach((item, i) => {
      const x = pad + i * (awardW + 14), y = 524;
      rounded(x, y, awardW, 148, 17, "rgba(255,255,255,.045)", "rgba(255,255,255,.11)");
      write(shorten(window.t(item.title), awardW - 28, 14), x + 16, y + 30, 14, "#aeb2ba", 500);
      write(shorten(item.name, awardW - 28, 18, 700), x + 16, y + 68, 18, "#ffffff", 700);
      write(shorten(item.detail, awardW - 28, 12), x + 16, y + 101, 12, "#a0a4ad", 450);
    });

    heading(window.t("อันดับของห้อง"), 730);
    const ranks = data.rankings || [];
    const rankW = (1200 - pad * 2 - 16) / 2;
    ranks.slice(0, 4).forEach((item, i) => {
      const x = pad + (i % 2) * (rankW + 16), y = 754 + Math.floor(i / 2) * 294;
      rounded(x, y, rankW, 278, 18, "rgba(255,255,255,.045)", "rgba(255,255,255,.11)");
      write(shorten(window.t(item.title), rankW - 32, 18, 700), x + 18, y + 34, 18, "#ffffff", 700);
      write(shorten(window.t(item.caption), rankW - 32, 13), x + 18, y + 59, 13, "#9297a1", 450);
      (item.rows || []).slice(0, 4).forEach(([name, count], rowIndex) => {
        const ry = y + 94 + rowIndex * 42;
        ctx.strokeStyle = "rgba(255,255,255,.08)"; ctx.beginPath(); ctx.moveTo(x + 18, ry - 17); ctx.lineTo(x + rankW - 18, ry - 17); ctx.stroke();
        write(String(rowIndex + 1).padStart(2, "0"), x + 18, ry + 5, 12, "#858b95", 600);
        write(shorten(name, rankW - 120, 15), x + 58, ry + 5, 15, "#e9ebef", 500);
        ctx.textAlign = "right"; write(count, x + rankW - 18, ry + 5, 14, "#ffffff", 650); ctx.textAlign = "left";
      });
      if (!(item.rows || []).length) write(window.t("ยังไม่มีข้อมูลในหมวดนี้"), x + 18, y + 104, 14, "#8e939d", 450);
    });
    ctx.strokeStyle = "rgba(255,255,255,.10)"; ctx.beginPath(); ctx.moveTo(pad, 1380); ctx.lineTo(1200 - pad, 1380); ctx.stroke();
    write("FakSong", pad, 1420, 14, "#c1c5cc", 650);
    write(window.t("สรุปอันดับจากห้องเพลงนี้"), pad + 78, 1420, 13, "#7f848e", 450);

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw new Error(window.t("สร้างรูปสรุปไม่สำเร็จ"));
    const safeRoom = room.replace(/[^\p{L}\p{N}-]+/gu, "-").replace(/^-|-$/g, "") || "room";
    const filename = `faksong-${safeRoom}-summary.png`;
    const file = new File([blob], filename, { type: "image/png" });
    if (navigator.share && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: `FakSong · ${window.t("สรุปอันดับ")}`, text: `${window.t("ห้อง")} ${room}` });
        return "shared";
      } catch (error) { if (error.name === "AbortError") return "cancelled"; }
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a"); link.href = url; link.download = filename;
    document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return "saved";
  };
  const summary = async (remote = false) => {
    if (summaryOpen || document.querySelector(".fak-summary-backdrop")) return;
    summaryOpen = true;
    let backdrop = null;
    try {
      const d = await post("/fs/fak/summary", args());
      if (remote && !summaryWanted) { summaryOpen = false; return; }
      const layer = document.fullscreenElement || document.body;
      backdrop = el("div", "fak-summary-backdrop", "", layer);
      const box = el("section", "fak-panel fak-summary", "", backdrop);
      box.setAttribute("role", "dialog");
      box.setAttribute("aria-modal", "true");
      box.setAttribute("aria-labelledby", "fakSummaryTitle");
      const head = el("header", "fak-summary-head", "", box);
      const titles = el("div", "", "", head);
      el("h2", "", "สรุปอันดับ", titles).id = "fakSummaryTitle";
      el("p", "fak-summary-subtitle", "เรื่องราวและสถิติของห้องนี้", titles);
      const actions = el("div", "fak-summary-actions", "", head);
      let onKey;
      const closeSummary = (notify = true) => {
        if (!backdrop || backdrop.classList.contains("ui-closing")) return;
        if (summaryWanted && notify && host) {
          requestSummaryDisplay(false).catch((error) => toast(error.message, "err"));
          return;
        }
        backdrop.classList.add("ui-closing");
        document.removeEventListener("keydown", onKey);
        setTimeout(() => {
          backdrop?.remove();
          summaryOpen = false;
          summaryCloseHandler = null;
          summaryPageHandler = null;
          if (host && summaryWanted) setSummaryDisplay(true, summaryWantedPage);
        }, 170);
      };
      if (!host && localStorage.getItem("fs.admin." + room)) {
        const presentButton = btn("", async () => {
          await requestSummaryDisplay(true);
          closeSummary(false);
        }, actions, "fak-summary-export fak-summary-present");
        label(presentButton, "monitor", window.t("ขึ้นจอใหญ่"));
      }
      const exportButton = btn("", async () => {
        exportButton.disabled = true;
        try {
          const result = await summaryImage(d);
          if (result === "shared") toast("แชร์สรุปแล้ว", "ok");
          else if (result === "saved") toast("บันทึกรูปสรุปแล้ว", "ok");
        } finally { exportButton.disabled = false; }
      }, actions, "fak-summary-export");
      label(exportButton, "share", window.t("บันทึกรูปสรุป"));
      const close = btn("", () => closeSummary(), actions, "fak-summary-close");
      label(close, "close", "");
      close.setAttribute("aria-label", "ปิดสรุปอันดับ");
      const pageOverview = el("div", "fak-summary-page", "", box);
      const metrics = el("section", "fak-summary-metrics", "", pageOverview);
      for (const item of d.metrics || []) {
        const card = el("article", "fak-summary-metric", "", metrics);
        el("span", "fak-summary-metric-label", item.label, card);
        el("strong", "fak-summary-metric-value", String(item.value), card);
        el("span", "fak-summary-metric-note", item.note, card);
      }
      {
        const section = el("section", "fak-summary-section", "", pageOverview);
        el("h3", "fak-summary-section-title", "รางวัลประจำงาน", section);
        const awards = el("div", "fak-summary-awards", "", section);
        const awardDefaults = [
          { icon: "star", title: "มือปั่นคิวแห่งงาน", name: "ยังไม่มีผู้ได้รับ", detail: "รอให้ผู้ร่วมงานขอเพลง" },
          { icon: "heart", title: "เพลงประจำใจ", name: "ยังไม่มีผู้ได้รับ", detail: "รอหัวใจแรกจากผู้ฟัง" },
          { icon: "mail", title: "ข้อความถึงใจ", name: "บรรยากาศในห้อง", detail: "รอข้อความแรกจากผู้ร่วมงาน" },
        ];
        const awardData = new Map((d.awards || []).map((award) => [award.title, award]));
        for (const award of awardDefaults.map((item) => ({ ...item, ...awardData.get(item.title) }))) {
          const card = el("article", "fak-summary-award", "", awards);
          const badge = el("span", "fak-summary-award-icon", "", card); label(badge, award.icon, "");
          const copy = el("div", "fak-summary-award-copy", "", card);
          el("span", "fak-summary-award-title", award.title, copy);
          el("strong", "fak-summary-award-name", award.name, copy);
          el("span", "fak-summary-award-detail", award.detail, copy);
        }
      }
      const pageRankings = el("div", "fak-summary-page", "", box);
      pageRankings.hidden = true;
      const section = el("section", "fak-summary-section", "", pageRankings);
      el("h3", "fak-summary-section-title", "อันดับของห้อง", section);
      const grid = el("div", "fak-summary-grid", "", section);
      for (const item of d.rankings || []) {
        const card = el("article", "fak-summary-card", "", grid);
        el("h4", "", item.title, card);
        el("p", "fak-summary-card-caption", item.caption, card);
        const rows = item.rows || [];
        if (rows.length) {
          const list = el("ol", "fak-summary-list", "", card);
          rows.forEach(([name, count], i) => {
            const row = el("li", "", "", list);
            el("span", "fak-summary-rank", String(i + 1).padStart(2, "0"), row);
            el("span", "fak-summary-name", name, row);
            el("span", "fak-summary-count", String(count), row);
          });
        } else el("p", "fak-summary-empty", "ยังไม่มีข้อมูลในหมวดนี้", card);
      }
      const pagination = el("nav", "fak-summary-pagination", "", box);
      pagination.setAttribute("aria-label", "เปลี่ยนหน้าสรุปอันดับ");
      const navigate = (index) => {
        setPage(index);
        if (host && summaryWanted) requestSummaryDisplay(true, index).catch((error) => toast(error.message, "err"));
      };
      const previous = btn("ก่อนหน้า", () => navigate(0), pagination, "fak-summary-page-button");
      const pageLabel = el("span", "fak-summary-page-label", "", pagination);
      const next = btn("ถัดไป", () => navigate(1), pagination, "fak-summary-page-button");
      let pageIndex = 0;
      const setPage = (index) => {
        pageIndex = index;
        pageOverview.hidden = index !== 0;
        pageRankings.hidden = index !== 1;
        previous.disabled = index === 0;
        next.disabled = index === 1;
        pageLabel.textContent = `${index + 1} / 2`;
        box.scrollTop = 0;
      };
      setPage(0);
      if (host) {
        summaryCloseHandler = () => closeSummary(false);
        summaryPageHandler = (index) => { if (pageIndex !== index) setPage(index); };
        if (summaryWanted) summaryPageHandler(summaryWantedPage);
      }
      onKey = (e) => {
        if (e.key === "Escape") { e.preventDefault(); closeSummary(); }
      };
      backdrop.addEventListener("click", (e) => { if (e.target === backdrop) closeSummary(); });
      document.addEventListener("keydown", onKey);
      if (window.translatePage) window.translatePage();
      close.focus();
    } catch (error) {
      backdrop?.remove();
      summaryOpen = false;
      throw error;
    }
  };

  window.FakRoomSummary = () => summary().catch((error) => toast(error.message, "err"));
  window.FakSetSummaryDisplay = setSummaryDisplay;

  // Custom dropdown API with .value and .set(options).
  function dropdown(parent, label, onChange, options = {}) {
    const box = el("div", "fak-dd", "", parent);
    const head = btn("", () => toggle(menu.hidden), box, "fak-dd-head");
    const menu = el("div", "fak-dd-menu", "", options.portal ? document.body : box);
    menu.hidden = true;
    menu.classList.add("ui-popup-surface");
    if (options.portal) menu.classList.add("fak-dd-portal");
    if (options.menuClass) menu.classList.add(options.menuClass);
    head.setAttribute("aria-haspopup", "listbox"); menu.setAttribute("role", "listbox");
    let opts = [], value = "";
    let closeTimer;
    const toggle = (open) => {
      clearTimeout(closeTimer);
      head.setAttribute("aria-expanded", open);
      if (open) {
        menu.hidden = false; menu.classList.remove("menu-closing");
        if (options.portal) {
          const rect = head.getBoundingClientRect();
          menu.style.position = "fixed";
          menu.style.left = "0px";
          menu.style.top = "0px";
          menu.style.minWidth = rect.width + "px";
          const menuWidth = menu.getBoundingClientRect().width;
          const left = Math.max(8, Math.min(rect.left, window.innerWidth - menuWidth - 8));
          const top = rect.top - menu.offsetHeight - 7 >= 8 ? rect.top - menu.offsetHeight - 7 : rect.bottom + 7;
          menu.style.left = left + "px";
          menu.style.top = Math.max(8, Math.min(top, window.innerHeight - menu.offsetHeight - 8)) + "px";
        }
        if (!matchMedia("(prefers-reduced-motion: reduce)").matches) { menu.style.opacity = "0"; menu.style.transform = "translateY(-5px) scale(.98)"; requestAnimationFrame(() => { menu.style.opacity = ""; menu.style.transform = ""; }); }
        (menu.querySelector("[aria-selected=true]") || menu.firstChild)?.focus();
      } else if (!menu.hidden) {
        menu.classList.add("menu-closing");
        closeTimer = setTimeout(() => { menu.hidden = true; menu.classList.remove("menu-closing"); }, 150);
      }
    };
    const draw = () => {
      head.setAttribute("aria-label", label);
      head.textContent = (opts.find((o) => o[0] === value) || opts[0] || ["", ""])[1];
      menu.textContent = "";
      opts.forEach(([v, text]) => {
        const o = btn(text, () => { value = v; draw(); toggle(false); head.focus(); if (onChange) onChange(value); }, menu);
        o.setAttribute("role", "option"); o.setAttribute("aria-selected", v === value);
      });
    };
    const onKeydown = (e) => {
      if (e.key === "Escape") { toggle(false); head.focus(); return; }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      e.preventDefault();
      if (menu.hidden) return toggle(true);
      const items = [...menu.children], i = items.indexOf(document.activeElement);
      items[(i + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length].focus();
    };
    box.addEventListener("keydown", onKeydown);
    menu.addEventListener("keydown", onKeydown);
    document.addEventListener("click", (e) => { if (!e.composedPath().includes(box)) toggle(false); });
    toggle(false);
    return {
      el: box,
      get value() { return value; },
      set(next) { opts = next; if (!opts.some((o) => o[0] === value)) value = ""; draw(); },
      setValue(next) { if (value !== String(next) && opts.some((o) => o[0] === String(next))) { value = String(next); draw(); } },
    };
  }

  window.FakDropdown = { create: dropdown };

  let since = -1, sig = "", state = {}, list, skip, chip, queueCount;
  if (host) {
    const controls = document.querySelector(".controls");
    const sum = label(btn("", summary, controls, "btn small ghost"), "list", "สรุปอันดับ");
    sum.title = "สรุปอันดับ (K)";
    el("kbd", "", "K", sum);
    chip = el("span", "fak-chip", "", controls);
    sum.classList.add("summary-btn");
    const metaRow = controls.querySelector(".control-meta");
    if (metaRow) {
      metaRow.prepend(chip);
      metaRow.append(sum);
    }
  } else {
    document.body.classList.add("fak-guest");
    const mkSheet = () => { const x = el("div", "fak-panel fak-sheet ui-popup-surface", "", document.body); x.hidden = true; return x; };
    const msgSheet = mkSheet(), qSheet = mkSheet();
    const sheet = msgSheet;

    // ---------- Song dedication (with an optional requested track) ----------
    msgSheet.classList.add("fak-message-sheet");
    const messageHeader = el("div", "fak-queue-header", "", msgSheet);
    const messageHeading = el("div", "fak-queue-heading", "", messageHeader);
    el("h3", "", "ฝากข้อความขึ้นจอ", messageHeading);
    el("p", "fak-queue-subtitle", "เขียนข้อความสั้น ๆ แล้วเลือกได้ว่าจะให้ขึ้นตอนไหน", messageHeading);
    const messageCount = el("span", "fak-queue-count", "0 / 120", messageHeader);
    messageCount.setAttribute("aria-label", window.t("จำนวนอักขระในข้อความ"));
    messageCount.setAttribute("aria-live", "polite");
    const messageFields = el("div", "fak-message-fields", "", msgSheet);
    const nameField = el("label", "fak-message-field", "", messageFields);
    el("span", "fak-message-label", "ชื่อเล่น", nameField);
    const name = el("input", "", "", nameField); name.placeholder = "ใส่ชื่อที่อยากให้แสดง"; name.maxLength = 24;
    name.value = isAnonymous() ? window.t("ไม่ระบุตัวตน") : guestName();
    name.disabled = isAnonymous();
    name.oninput = () => {
      const value = name.value.trim().slice(0, 24);
      localStorage.setItem(nameKey, value);
      localStorage.setItem("fak.name", value);
      localStorage.setItem(anonymousKey, "0");
      window.dispatchEvent(new CustomEvent("faksong:guest-name", { detail: { name: value, anonymous: false, room } }));
    };
    window.addEventListener("faksong:guest-name", (event) => {
      if (event.detail?.room === room && document.activeElement !== name) {
        name.value = event.detail.anonymous ? window.t("ไม่ระบุตัวตน") : event.detail.name || "";
        name.disabled = !!event.detail.anonymous;
      }
    });
    const messageField = el("label", "fak-message-field", "", messageFields);
    el("span", "fak-message-label", "ข้อความ", messageField);
    const msg = el("textarea", "", "", messageField); msg.placeholder = "เช่น เพลงนี้ให้คนชื่อ..."; msg.maxLength = 120; msg.rows = 3;
    const updateMessageCount = () => { messageCount.textContent = `${msg.value.length} / 120`; };
    msg.addEventListener("input", updateMessageCount);
    const songSection = el("section", "fak-message-song-section", "", msgSheet);
    const songHeading = el("div", "fak-message-section-head", "", songSection);
    el("h3", "fak-message-section-title", "ผูกข้อความกับเพลง", songHeading);
    el("p", "fak-message-section-note", "ไม่เลือกเพลงก็ส่งข้อความขึ้นจอได้", songHeading);
    const srow = el("div", "fak-srow", "", msgSheet);
    const songIn = el("input", "", "", srow); songIn.placeholder = "ลิงก์ YouTube หรือชื่อเพลง"; songIn.enterKeyHint = "search";
    songSection.append(srow);
    const results = el("div", "fak-list fak-song-results", "", songSection);
    const chosen = el("div", "fak-chosen fak-song-chosen", "", songSection); chosen.hidden = true;
    let pick = null;
    const setPick = (p, text) => {
      if (p && state.accepting === false) { toast("ห้องปิดรับเพลงชั่วคราว", "err"); return; }
      pick = p; chosen.hidden = !p; chosen.textContent = "";
      if (p) {
        const art = el("span", "fak-song-result-art", "", chosen);
        const videoId = p.videoId || p.url?.match(/(?:youtu\.be\/|v=|embed\/|shorts\/)([\w-]{11})/)?.[1] || (/^[\w-]{11}$/.test(p.url || "") ? p.url : "");
        const cover = el("img", "", "", art);
        const coverSrc = p.thumb || (videoId ? `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg` : "");
        if (coverSrc) cover.src = coverSrc;
        cover.alt = ""; cover.hidden = !coverSrc; cover.loading = "lazy";
        const fallback = el("span", "fak-song-result-fallback", "", art); label(fallback, "info", ""); fallback.hidden = !!coverSrc;
        cover.onerror = () => { cover.hidden = true; fallback.hidden = false; };
        const copy = el("span", "fak-song-result-copy", "", chosen);
        el("strong", "fak-song-result-title", text || window.t("เพลงจากลิงก์ YouTube"), copy);
        if (p.author) el("span", "fak-song-result-author", p.author, copy);
        btn("✕", () => setPick(null), chosen, "fak-remove-song").setAttribute("aria-label", window.t("เอาเพลงออก"));
      }
    };
    const isLink = (v) => /youtu\.?be|youtube\.com|^[\w-]{11}$/.test(v);
    const find = async () => {
      if (state.accepting === false) throw new Error("ห้องปิดรับเพลงชั่วคราว");
      const v = songIn.value.trim(); if (!v) return;
      if (isLink(v)) { setPick({ url: v }, "เพลงจากลิงก์ YouTube"); results.textContent = ""; songIn.value = ""; return; }
      results.textContent = ""; el("p", "", "กำลังค้นใน YouTube…", results);
      const r = await fetch("/fs/search?q=" + encodeURIComponent(v)).then((x) => x.json()).catch(() => ({}));
      results.textContent = "";
      if (state.accepting === false) throw new Error("ห้องปิดรับเพลงชั่วคราว");
      const list2 = (r.results || []).slice(0, 5);
      if (!list2.length) return void el("p", "", "ไม่เจอเพลง ลองชื่ออื่นดูนะ", results);
      list2.forEach((x) => {
        const result = btn("", () => {
          setPick({ videoId: x.videoId, title: x.title, author: x.author, duration: x.duration || "", thumb: x.thumb || "" }, x.title);
          results.textContent = ""; songIn.value = "";
        }, results, "fak-song-result");
        const art = el("span", "fak-song-result-art", "", result);
        const cover = el("img", "", "", art);
        cover.src = x.thumb || `https://i.ytimg.com/vi/${encodeURIComponent(x.videoId)}/mqdefault.jpg`;
        cover.alt = ""; cover.loading = "lazy";
        const fallback = el("span", "fak-song-result-fallback", "", art); label(fallback, "info", ""); fallback.hidden = true;
        cover.onerror = () => { cover.hidden = true; fallback.hidden = false; };
        const copy = el("span", "fak-song-result-copy", "", result);
        el("strong", "fak-song-result-title", x.title, copy);
        if (x.author) el("span", "fak-song-result-author", x.author, copy);
        const action = el("span", "fak-song-result-action", "", result); label(action, "check", "เลือก");
      });
      if (window.translatePage) window.translatePage();
    };
    songIn.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); Promise.resolve(find()).catch((x) => toast(x.message, "err")); } };
    const songSearch = btn("ค้นหา", find, srow);
    const songLockNote = el("p", "fak-song-lock-note", "ห้องปิดรับเพลงชั่วคราว", msgSheet);
    songLockNote.hidden = true;
    const messageActions = el("div", "fak-message-actions", "", msgSheet);
    const fresh = () => post("/fs/fak/fx?" + new URLSearchParams(args({ since: -1 })));
    const sendBtn = btn("ส่งข้อความ", async () => {
      if (!msg.value.trim()) throw new Error("พิมพ์ข้อความก่อนนะ");
      if (state.accepting === false && (pick || songIn.value.trim())) throw new Error("ห้องปิดรับเพลงชั่วคราว");
      if (!pick && songIn.value.trim()) await find();
      if (!pick && songIn.value.trim()) throw new Error("เลือกเพลงจากผลค้นหาก่อนนะ");
      sendBtn.disabled = true;
      try {
        let id = "";
        if (pick) {
          const before = new Set((await fresh()).queue.map((i) => i.id));
          await post("/fs/add", args(pick));
          const after = await fresh();
          const it = after.queue.find((i) => i.mine && !before.has(i.id));
          id = it ? it.id : "";
        }
        await call("msg", { text: msg.value, id });
        toast(id ? "ข้อความจะขึ้นตอนเพลงนั้นเล่น" : "ข้อความขึ้นจอแล้ว", "ok"); msg.value = ""; updateMessageCount(); setPick(null);
        if (!host) setOpen("");
      } finally { sendBtn.disabled = false; }
    }, messageActions, "main fak-send-message");
    msgSheet._syncSongAccepting = (accepting) => {
      const paused = accepting === false;
      songIn.disabled = paused;
      songSearch.disabled = paused;
      songLockNote.hidden = !paused;
      if (paused) results.textContent = "";
      if (paused && pick) setPick(null);
    };

    // ---------- Queue promotion ----------
    qSheet.classList.add("fak-queue-sheet");
    const queueHeader = el("div", "fak-queue-header", "", qSheet);
    const queueHeading = el("div", "fak-queue-heading", "", queueHeader);
    el("h3", "", "ดันคิว", queueHeading);
    el("p", "fak-queue-subtitle", "แตะเพลงที่อยากฟังเพื่อโหวต", queueHeading);
    queueCount = el("span", "fak-queue-count", "", queueHeader);
    list = el("div", "fak-list fak-vote-list", "", qSheet);
    let tools;
    if (host) {
      const queueActions = el("div", "fak-queue-actions", "", qSheet);
      btn("ดูสรุปอันดับ", summary, queueActions, "fak-queue-summary");
      tools = el("div", "fak-tools", "", queueActions);
    } else {
      const adminDetails = el("details", "played-history fak-admin-details", "", document.querySelector("#guest .wrap"));
      const adminSummary = el("summary", "", "", adminDetails);
      adminSummary.setAttribute("aria-expanded", "false");
      el("span", "", "ผู้ดูแล", adminSummary);
      const content = el("div", "played-history-content", "", adminDetails);
      tools = el("div", "fak-tools", "", content);
    }
    ["adminBtn", "hostBtn"].forEach((id) => { const b = document.getElementById(id); if (b) tools.append(b); });
    if (!host) {
      const form = document.getElementById("adminForm");
      if (form) tools.parentElement.append(form);
      const adminBar = document.getElementById("adminBar");
      if (adminBar) tools.parentElement.append(adminBar);
    }

    const dock = el("nav", "fak-dock", "", document.body);
    const row = el("div", "fak-reacts", "", dock);
    Object.entries(REACT).forEach(([emoji, [name, text]]) =>
      label(btn("", () => call("react", { emoji }), row), name).setAttribute("aria-label", "ส่ง" + text));
    const acts = el("div", "fak-acts", "", dock);
    let openNow = "";
    const displaySheet = (panel, visible) => {
      clearTimeout(panel._uiSheetTimer);
      if (visible) {
        panel.hidden = false;
        panel.classList.remove("ui-closing");
      } else if (!panel.hidden) {
        panel.classList.add("ui-closing");
        panel._uiSheetTimer = setTimeout(() => {
          panel.hidden = true;
          panel.classList.remove("ui-closing");
        }, 150);
      }
    };
    const setOpen = (w) => {
      openNow = w || "";
      displaySheet(msgSheet, openNow === "msg"); displaySheet(qSheet, openNow === "q");
      label(openMsg, openNow === "msg" ? "close" : "mail", openNow === "msg" ? "" : "ฝากข้อความ");
      label(openQ, openNow === "q" ? "close" : "up", openNow === "q" ? "" : "ดันคิว");
      openMsg.setAttribute("aria-label", openNow === "msg" ? "ปิดหน้าต่างฝากข้อความ" : "ฝากข้อความ");
      openQ.setAttribute("aria-label", openNow === "q" ? "ปิดหน้าต่างดันคิว" : "ดันคิว");
      openMsg.setAttribute("aria-expanded", openNow === "msg"); openQ.setAttribute("aria-expanded", openNow === "q");
    };
    const openMsg = btn("", () => setOpen(openNow === "msg" ? "" : "msg"), acts, "main fak-sheet-toggle");
    const openQ = btn("", () => setOpen(openNow === "q" ? "" : "q"), acts);
    skip = btn("", () => state.now && call("skip", { id: state.now.id }), acts, "fak-skip");
    setOpen("");
    label(skip, "skip", "โหวตข้าม");
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !e.defaultPrevented && !e.target.closest(".fak-dd")) setOpen(""); });
    // Dropdown buttons are recreated on click, so use composedPath instead of contains.
    document.addEventListener("click", (e) => {
      const path = e.composedPath();
      if (openNow && !path.includes(msgSheet) && !path.includes(qSheet) && !path.includes(dock)) setOpen("");
    });
  }

  function render(d) {
    state = d;
    document.querySelectorAll(".fak-sheet").forEach((panel) => panel._syncSongAccepting?.(d.accepting));
    const k = d.skip;
    if (chip) chip.textContent = d.now && k.count ? `โหวตข้าม ${k.count}/${k.need}` : "";
    if (!list) return;
    skip.disabled = !d.now;
    label(skip, "skip", d.now ? `ข้าม ${k.count}/${k.need}` : "โหวตข้าม");
    skip.classList.toggle("on", k.mine);
    skip.setAttribute("aria-pressed", k.mine);
    skip.style.setProperty("--p", d.now ? Math.min(100, (k.count / k.need) * 100) + "%" : "0%");
    queueCount.textContent = `${d.queue.length} ${window.t("เพลง")}`;
    const next = JSON.stringify(d.queue);
    if (next === sig) return;
    sig = next;
    list.textContent = "";
    d.queue.forEach((s) => {
      const votes = Number(s.votes) || 0, need = Math.max(1, Number(s.need) || 1);
      const percent = Math.min(100, Math.round(votes / need * 100));
      const card = btn("", () => call("vote", { id: s.id }), list,
        `fak-vote-card${s.voted ? " on" : ""}${s.promoted ? " promoted" : ""}`);
      card.setAttribute("aria-pressed", String(!!s.voted));
      card.setAttribute("aria-label", `${window.t(s.voted ? "ยกเลิกโหวตเพลง" : "โหวตเพลง")} ${s.title} · ${votes}/${need} ${window.t("เสียง")}`);
      const art = el("span", "fak-vote-art", "", card);
      const cover = el("img", "", "", art);
      cover.src = s.thumb || `https://i.ytimg.com/vi/${encodeURIComponent(s.videoId || "")}/mqdefault.jpg`;
      cover.alt = ""; cover.loading = "lazy";
      cover.onerror = () => { cover.hidden = true; };

      const copy = el("span", "fak-vote-copy", "", card);
      el("strong", "fak-vote-title", s.title, copy);
      const details = el("span", "fak-vote-details", "", copy);
      if (s.author) el("span", "fak-vote-artist", s.author, details);
      if (s.by) el("span", "fak-vote-by", `${window.t("เพิ่มโดย")} ${s.by}`, details);
      const meter = el("span", "fak-vote-meter", "", copy);
      meter.setAttribute("role", "progressbar");
      meter.setAttribute("aria-valuemin", "0"); meter.setAttribute("aria-valuemax", String(need)); meter.setAttribute("aria-valuenow", String(Math.min(votes, need)));
      const fill = el("span", "", "", meter); fill.style.width = `${percent}%`;

      const side = el("span", "fak-vote-side", "", card);
      const count = el("span", "fak-vote-count", "", side);
      el("strong", "", String(votes), count);
      el("span", "", `/ ${need}`, count);
      el("small", "fak-vote-unit", "เสียง", side);
      const status = el("span", "fak-vote-action", "", side);
      label(status, s.voted ? "check" : "up", s.promoted ? "ถึงเกณฑ์" : s.voted ? "โหวตแล้ว" : "โหวต");
    });
    if (!d.queue.length) {
      const empty = el("div", "fak-vote-empty", "", list);
      el("strong", "", "ยังไม่มีเพลงในคิว", empty);
      el("span", "", "เพิ่มเพลงเข้ามา แล้วกลับมาโหวตดันคิวได้เลย", empty);
    }
    if (window.translatePage) window.translatePage();
  }

  const show = (e) => {
    const stage = document.fullscreenElement || document.webkitFullscreenElement || document.body;
    if (e.type === "msg") {
      const display = host ? stage : null;
      let dim = host && display ? display.querySelector(".fak-host-msg-dim") : null;
      if (host && display && !dim) {
        dim = el("div", "fak-host-msg-dim", "", display);
        dim.setAttribute("aria-hidden", "true");
        dim.addEventListener("click", () => {
          if (dim.classList.contains("is-closing")) return;
          const stack = display.querySelector(".fak-host-msg-stack");
          dim.classList.add("is-closing");
          stack?.classList.add("is-closing");
          setTimeout(() => {
            stack?.remove();
            dim.remove();
          }, 180);
        });
      }
      let stack = host && display
        ? display.querySelector(".fak-host-msg-stack")
        : stage.querySelector(".fak-msg-stack");
      if (!stack) stack = el("div", host && display ? "fak-msg-stack fak-host-msg-stack" : "fak-msg-stack", "", display || stage);
      const n = el("div", "fak-fx fak-msg", "", stack);
      el("b", "fak-msg-name", (window.FSLang === "en" ? "From " : "จาก ") + e.name, n);
      el("span", "fak-msg-text", e.text, n);
      el("i", "fak-msg-time", "", n);
      if (!host) {
        const close = btn("", () => {
          n.remove();
          if (!stack.querySelector(".fak-msg")) {
            stack.remove();
            display?.querySelector(".fak-host-msg-dim")?.remove();
          }
        }, n, "fak-msg-close");
        label(close, "close", "");
        close.setAttribute("aria-label", window.t("ปิดข้อความ"));
      }
      const messages = stack.querySelectorAll(".fak-msg");
      if (messages.length > 3) messages[0].remove();
      n.onanimationend = () => {
        n.remove();
        if (!stack.querySelector(".fak-msg")) {
          stack.remove();
          display?.querySelector(".fak-host-msg-dim")?.remove();
        }
      };
      return;
    }
    if (stage.querySelectorAll(".fak-float").length > 40) return;
    const n = el("div", "fak-fx fak-float", "", stage);
    label(n, (REACT[e.emoji] || REACT["\u2764\uFE0F"])[0]);
    n.style.left = 5 + Math.random() * 85 + "vw";
    n.onanimationend = () => n.remove();
  };
  const tick = async () => {
    if (host || !document.hidden) try {
      const d = await post("/fs/fak/fx?" + new URLSearchParams(args({ since })));
      if (host) d.fx.forEach(show);
      since = d.n; render(d);
    } catch {}
    setTimeout(tick, host ? 900 : 2500);
  };
  tick();
})();
