(() => {
  const host = location.pathname.includes("/host/");
  const room = decodeURIComponent(location.pathname.split("/").filter(Boolean).pop() || "");
  if (!room || room === "host") return;
  let summaryOpen = false;
  const cid = () => localStorage.getItem("fs.clientId") || "";
  const el = (tag, cls, text, parent) => {
    const e = document.createElement(tag); e.className = cls || ""; e.textContent = text || "";
    if (parent) parent.append(e); return e;
  };
  const post = async (url, body) => {
    const r = await fetch(url, body && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json(); if (!r.ok) throw new Error(j.error); return j;
  };
  const args = (extra) => ({ room, clientId: cid(), name: localStorage.getItem("fak.name") || "", ...extra });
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
    dice: "M4 4h16v16H4zM8.500 8.500h.01M15.500 8.500h.01M12 12h.01M8.500 15.500h.01M15.500 15.500h.01",
    up: "M12 19V5M6 11l6-6 6 6",
    list: "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01",
    check: "M5 13l4.5 4.5L19 7.5",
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
    b.onclick = () => Promise.resolve(fn()).catch((e) => toast(e.message, "err")); return b;
  };
  const summary = async () => {
    if (summaryOpen || document.querySelector(".fak-summary-backdrop")) return;
    summaryOpen = true;
    let backdrop = null;
    try {
      const d = await post("/fs/fak/summary", args());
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
      let onKey;
      const closeSummary = () => {
        if (!backdrop || backdrop.classList.contains("ui-closing")) return;
        backdrop.classList.add("ui-closing");
        document.removeEventListener("keydown", onKey);
        setTimeout(() => {
          backdrop?.remove();
          summaryOpen = false;
        }, 170);
      };
      const close = btn("", closeSummary, head, "fak-summary-close");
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
      const previous = btn("ก่อนหน้า", () => setPage(0), pagination, "fak-summary-page-button");
      const pageLabel = el("span", "fak-summary-page-label", "", pagination);
      const next = btn("ถัดไป", () => setPage(1), pagination, "fak-summary-page-button");
      const setPage = (index) => {
        pageOverview.hidden = index !== 0;
        pageRankings.hidden = index !== 1;
        previous.disabled = index === 0;
        next.disabled = index === 1;
        pageLabel.textContent = `${index + 1} / 2`;
        box.scrollTop = 0;
      };
      setPage(0);
      onKey = (e) => { if (e.key === "Escape") closeSummary(); };
      backdrop.addEventListener("click", (e) => { if (e.target === backdrop) closeSummary(); });
      document.addEventListener("keydown", onKey);
      close.focus();
    } catch (error) {
      backdrop?.remove();
      summaryOpen = false;
      throw error;
    }
  };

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
      setValue(next) { if (opts.some((o) => o[0] === String(next))) { value = String(next); draw(); } },
    };
  }

  window.FakDropdown = { create: dropdown };

  let since = -1, sig = "", state = {}, list, target, skip, chip;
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
    el("h3", "", "ฝากข้อความขึ้นจอ", msgSheet);
    const name = el("input", "", "", msgSheet); name.placeholder = "ชื่อเล่น"; name.maxLength = 24;
    name.value = localStorage.getItem("fak.name") || "";
    name.oninput = () => localStorage.setItem("fak.name", name.value.trim());
    const msg = el("input", "", "", msgSheet); msg.placeholder = "เช่น เพลงนี้ให้คนชื่อ"; msg.maxLength = 120;
    el("h3", "fak-sub", "เพลงที่ต้องการ (ไม่ใส่ก็ได้)", msgSheet);
    const srow = el("div", "fak-srow", "", msgSheet);
    const songIn = el("input", "", "", srow); songIn.placeholder = "ลิงก์ YouTube หรือชื่อเพลง"; songIn.enterKeyHint = "search";
    const results = el("div", "fak-list", "", msgSheet);
    const chosen = el("div", "fak-chosen", "", msgSheet); chosen.hidden = true;
    let pick = null;
    const setPick = (p, text) => {
      if (p && state.accepting === false) { toast("ห้องปิดรับเพลงชั่วคราว", "err"); return; }
      pick = p; chosen.hidden = !p; chosen.textContent = "";
      if (p) { el("span", "", text, chosen); btn("✕", () => setPick(null), chosen, "fak-remove-song").setAttribute("aria-label", "เอาออก"); }
      target.root.hidden = !!p;
    };
    const isLink = (v) => /youtu\.?be|youtube\.com|^[\w-]{11}$/.test(v);
    const find = async () => {
      if (state.accepting === false) throw new Error("ห้องปิดรับเพลงชั่วคราว");
      const v = songIn.value.trim(); if (!v) return;
      if (isLink(v)) { setPick({ url: v }, v); results.textContent = ""; songIn.value = ""; return; }
      results.textContent = ""; el("p", "", "กำลังค้นใน YouTube…", results);
      const r = await fetch("/fs/search?q=" + encodeURIComponent(v)).then((x) => x.json()).catch(() => ({}));
      results.textContent = "";
      if (state.accepting === false) throw new Error("ห้องปิดรับเพลงชั่วคราว");
      const list2 = (r.results || []).slice(0, 5);
      if (!list2.length) return void el("p", "", "ไม่เจอเพลง ลองชื่ออื่นดูนะ", results);
      list2.forEach((x) => btn(`${x.title} (${x.author || ""})`, () => {
        setPick({ videoId: x.videoId, title: x.title, author: x.author, duration: x.duration || "", thumb: x.thumb || "" }, x.title);
        results.textContent = ""; songIn.value = "";
      }, results));
    };
    songIn.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); Promise.resolve(find()).catch((x) => toast(x.message, "err")); } };
    const songSearch = btn("ค้นหา", find, srow);
    target = dropdown(msgSheet, "ส่งข้อความตอนไหน"); target.root = target.el;
    const songLockNote = el("p", "fak-song-lock-note", "ห้องปิดรับเพลงชั่วคราว", msgSheet);
    songLockNote.hidden = true;
    const fresh = () => post("/fs/fak/fx?" + new URLSearchParams(args({ since: -1 })));
    const sendBtn = btn("ส่งข้อความ", async () => {
      if (!msg.value.trim()) throw new Error("พิมพ์ข้อความก่อนนะ");
      if (state.accepting === false && (pick || songIn.value.trim())) throw new Error("ห้องปิดรับเพลงชั่วคราว");
      if (!pick && songIn.value.trim()) await find();
      if (!pick && songIn.value.trim()) throw new Error("เลือกเพลงจากผลค้นหาก่อนนะ");
      sendBtn.disabled = true;
      try {
        let id = target.value;
        if (pick) {
          const before = new Set((await fresh()).queue.map((i) => i.id));
          await post("/fs/add", args(pick));
          const after = await fresh();
          const it = after.queue.find((i) => i.mine && !before.has(i.id));
          id = it ? it.id : "";
        }
        await call("msg", { text: msg.value, id });
        toast(id ? "ข้อความจะขึ้นตอนเพลงนั้นเล่น" : "ข้อความขึ้นจอแล้ว", "ok"); msg.value = ""; setPick(null);
        if (!host) setOpen("");
      } finally { sendBtn.disabled = false; }
    }, msgSheet, "main fak-send-message");
    msgSheet._syncSongAccepting = (accepting) => {
      const paused = accepting === false;
      songIn.disabled = paused;
      songSearch.disabled = paused;
      songLockNote.hidden = !paused;
      if (paused) results.textContent = "";
      if (paused && pick) setPick(null);
    };

    // ---------- Queue promotion ----------
    el("h3", "", "ดันคิว (แตะเพลงที่อยากฟังก่อน)", qSheet);
    list = el("div", "fak-list", "", qSheet);
    const dice = btn("", async () => {
      dice.disabled = true;
      try {
        const s = await post("/fs/fak/random", args());
        await post("/fs/add", args({ url: "https://youtu.be/" + s.videoId }));
        toast("ดวงคุณได้ " + s.name, "ok");
      } finally { dice.disabled = false; }
    }, qSheet);
    label(dice, "dice", "สุ่มดวงเพลง");
    qSheet._syncSongAccepting = (accepting) => { dice.disabled = accepting === false; };
    btn("ดูสรุปอันดับ", summary, qSheet);
    const tools = el("div", "fak-tools", "", qSheet);
    ["adminBtn", "hostBtn"].forEach((id) => { const b = document.getElementById(id); if (b) tools.append(b); });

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
    target.set([["", "ส่งขึ้นจอตอนนี้เลย"]]);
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
    const next = JSON.stringify(d.queue);
    if (next === sig) return;
    sig = next;
    list.textContent = "";
    target.set([["", "ส่งขึ้นจอตอนนี้เลย"], ...d.queue.filter((s) => s.mine).map((s) => [s.id, "ตอนเพลง " + s.title])]);
    d.queue.forEach((s) => label(btn("", () => call("vote", { id: s.id }), list, [s.voted ? "on" : "", s.promoted ? "promoted" : ""].filter(Boolean).join(" ")), "up", `${s.promoted ? "▲ " : ""}${s.votes}/${s.need} โหวต · ${s.title} (${s.by})`));
    if (!d.queue.length) el("p", "", "ยังไม่มีเพลงในคิว เพิ่มเพลงแรกได้เลย", list);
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
