/* FakSong — guest page: add songs to the queue. */
(function () {
  const $ = (s) => document.querySelector(s);
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (_) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (_) {} },
  };

  const clientId = store.get("fs.clientId") ||
    (() => {
      const id = (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now());
      store.set("fs.clientId", id);
      return id;
    })();

  // Song ownership stays tied to the device. Room capacity is per open tab,
  // with the same tab retaining its place across a reload.
  function newRoomSessionId() {
    return globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2);
  }
  let roomSessionId;
  try { roomSessionId = sessionStorage.getItem("fs.roomSessionId"); } catch (_) {}
  roomSessionId ||= newRoomSessionId();
  let roomSessionChannel;
  async function prepareRoomSession() {
    // Browsers can copy sessionStorage into a newly opened or duplicated tab.
    // Ask other live tabs whether this session ID is already in use.
    if ("BroadcastChannel" in window) {
      try {
        roomSessionChannel = new BroadcastChannel("faksong.room-sessions");
        const probe = newRoomSessionId();
        let occupied = false;
        roomSessionChannel.onmessage = ({ data }) => {
          if (!data || data.sessionId !== roomSessionId) return;
          if (data.type === "probe") {
            roomSessionChannel.postMessage({ type: "occupied", sessionId: roomSessionId, target: data.target });
          } else if (data.type === "occupied" && data.target === probe) {
            occupied = true;
          }
        };
        roomSessionChannel.postMessage({ type: "probe", sessionId: roomSessionId, target: probe });
        await new Promise((resolve) => setTimeout(resolve, 150));
        if (occupied) roomSessionId = newRoomSessionId();
      } catch (_) {}
    }
    try { sessionStorage.setItem("fs.roomSessionId", roomSessionId); } catch (_) {}
  }
  const roomPageId = newRoomSessionId();
  const roomIdentity = () => ({
    room: ROOM, clientId, sessionId: roomSessionId, pageId: roomPageId,
    name: guestAnonymous ? window.t("ไม่ระบุตัวตน") : guestName || "",
  });

  window.addEventListener("pagehide", () => {
    if (!ROOM) return;
    closed = true;
    stopAdminPresence();
    clearTimeout(reconnectTimer);
    if (es) { es.close(); es = null; }
    const body = JSON.stringify({ room: ROOM, sessionId: roomSessionId, pageId: roomPageId });
    const blob = new Blob([body], { type: "application/json" });
    let sent = false;
    try { sent = navigator.sendBeacon?.("/fs/guest/leave", blob); } catch (_) {}
    if (!sent) {
      fetch("/fs/guest/leave", {
        method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true
      }).catch(() => {});
    }
  });
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) location.reload();
  });

  const segs = location.pathname.split("/").filter(Boolean);
  const roomIdx = segs.indexOf("r");
  const ROOM = decodeURIComponent(roomIdx >= 0 && segs[roomIdx + 1] ? segs[roomIdx + 1] : "");
  const guestNameKey = "fak.name." + ROOM;
  const guestAnonymousKey = "fak.anonymous." + ROOM;
  let guestName = store.get(guestNameKey) || store.get("fak.name") || "";
  let guestAnonymous = store.get(guestAnonymousKey) === "1";
  const cleanGuestName = (value) => String(value || "").replace(/[\x00-\x1f\x7f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 24);
  function syncGuestName() {
    const label = $("#guestNameLabel");
    if (label) label.textContent = guestAnonymous ? window.t("ไม่ระบุตัวตน") : guestName || window.t("ตั้งชื่อ");
    const button = $("#guestNameBtn");
    if (button) {
      button.title = guestName || guestAnonymous ? window.t("เปลี่ยนชื่อผู้ฟัง") : window.t("ตั้งชื่อผู้ฟัง");
      button.setAttribute("aria-label", button.title);
    }
    const input = $("#guestNameInput");
    if (input) {
      if (document.activeElement !== input) input.value = guestAnonymous ? "" : guestName;
      input.disabled = guestAnonymous;
      input.required = !guestAnonymous;
    }
    const anonymousInput = $("#guestNameAnonymous");
    if (anonymousInput) anonymousInput.checked = guestAnonymous;
  }
  function saveGuestName(value, anonymous = false) {
    guestAnonymous = !!anonymous;
    if (!guestAnonymous) guestName = cleanGuestName(value);
    store.set(guestNameKey, guestName);
    store.set("fak.name", guestName);
    store.set(guestAnonymousKey, guestAnonymous ? "1" : "0");
    syncGuestName();
    window.dispatchEvent(new CustomEvent("faksong:guest-name", { detail: { name: guestName, anonymous: guestAnonymous, room: ROOM } }));
  }
  const guestNameDialog = $("#guestNameDialog");
  function openGuestNameDialog() {
    if (!guestNameDialog || guestNameDialog.open) return;
    syncGuestName();
    $("#guestNameClose").hidden = !guestName && !guestAnonymous;
    $("#guestNameCancel").hidden = !guestName && !guestAnonymous;
    guestNameDialog.showModal();
    requestAnimationFrame(() => (guestAnonymous ? $("#guestNameAnonymous") : $("#guestNameInput")).focus());
  }
  $("#guestNameBtn").onclick = openGuestNameDialog;
  $("#guestNameClose").onclick = () => window.FakUI.closeDialog(guestNameDialog);
  $("#guestNameCancel").onclick = () => window.FakUI.closeDialog(guestNameDialog);
  guestNameDialog.addEventListener("cancel", (event) => {
    if (!guestName && !guestAnonymous) event.preventDefault();
  });
  guestNameDialog.addEventListener("click", (event) => {
    if (event.target === guestNameDialog && (guestName || guestAnonymous)) window.FakUI.closeDialog(guestNameDialog);
  });
  $("#guestNameAnonymous").onchange = () => {
    const input = $("#guestNameInput");
    const anonymous = $("#guestNameAnonymous").checked;
    input.disabled = anonymous;
    input.value = anonymous ? "" : guestName;
    input.required = !input.disabled;
    if (!input.disabled) input.focus();
  };
  $("#guestNameForm").onsubmit = (event) => {
    event.preventDefault();
    const value = cleanGuestName($("#guestNameInput").value);
    const anonymous = $("#guestNameAnonymous").checked;
    if (!anonymous && !value) return $("#guestNameInput").focus();
    saveGuestName(value, anonymous);
    window.FakUI.closeDialog(guestNameDialog);
  };
  window.addEventListener("faksong:guest-name", (event) => {
    if (event.detail?.room === ROOM) {
      guestName = cleanGuestName(event.detail.name);
      guestAnonymous = !!event.detail.anonymous;
      store.set(guestNameKey, guestName);
      store.set(guestAnonymousKey, guestAnonymous ? "1" : "0");
      syncGuestName();
    }
  });
  syncGuestName();
  let S = null;
  let guestKickPage = 0;
  let adminToken = store.get("fs.admin." + ROOM) || "";
  let adminPresenceSource = null;
  let adminPresenceToken = "";
  const adminNameKey = "fs.adminName." + ROOM;
  const adminNameInput = $("#adminDisplayName");
  if (adminNameInput) adminNameInput.value = store.get(adminNameKey) || "";
  let closed = false;
  let adminRulesDirty = false, adminLastVolume = 100;
  const adminDirtyRuleFields = new Set();
  let adminQueueSignature = "";
  let adminRecommendations = [], adminRecommendationSeed = null, adminRecommendationRequest = 0;
  let adminRecommendationAccepting = null;
  let adminSpeedDropdown = null, adminSourceDropdown = null, adminSourceSignature = "";
  const saveDisplay = (displaySettings) => api("/fs/host/settings", { room: ROOM, token: adminToken, displaySettings });
  function buttonLabel(button, label) {
    if (!button) return;
    let span = button.querySelector("[data-control-label]");
    if (!span) {
      [...button.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE).forEach((node) => node.remove());
      span = document.createElement("span");
      span.dataset.controlLabel = "";
      button.append(span);
    }
    if (span.textContent !== label) span.textContent = label;
  }
  function renderAdminMute(value) {
    const button = $("#adminMute");
    const label = window.t(value ? "ปิดเสียง" : "เปิดเสียง");
    button.querySelector("use").setAttribute("href", value ? "#i-vol" : "#i-mute");
    button.setAttribute("aria-label", label);
    button.title = label;
    $("#adminVolume").style.setProperty("--volume-level", value + "%");
  }
  function renderAdminDisplay() {
    if (!adminToken || !S) return;
    const d = S.displaySettings || {};
    const lyricsOn = d.lyricsEnabled !== false;
    $("#adminLyricsToggle").setAttribute("aria-pressed", String(lyricsOn));
    const qrToggle = $("#adminQrToggle");
    const qrLabel = window.t(d.qrHidden ? "แสดง QR และลิงก์" : "ซ่อน QR และลิงก์");
    qrToggle.querySelector("use").setAttribute("href", d.qrHidden ? "#i-eye" : "#i-eye-off");
    qrToggle.setAttribute("aria-label", qrLabel);
    qrToggle.title = qrLabel;
    qrToggle.setAttribute("aria-pressed", String(!!d.qrHidden));
    buttonLabel($("#adminPageFull"), window.t(S.fullscreenMode === "page" ? "ออกจากเต็มจอ" : "เต็มจอ"));
    buttonLabel($("#adminVideoFull"), window.t(S.fullscreenMode === "video" ? "ออกจากเต็มคลิป" : "เต็มคลิป"));
    $("#adminPageFull").setAttribute("aria-pressed", String(S.fullscreenMode === "page"));
    $("#adminVideoFull").setAttribute("aria-pressed", String(S.fullscreenMode === "video"));
    $("#adminSyncOpen").disabled = !S.now;
    $("#adminSyncEnable").hidden = lyricsOn || !S.now;
    adminSyncDialog.querySelectorAll("[data-admin-offset]").forEach((button) => {
      button.disabled = !lyricsOn || !S.now;
    });
    const present = $("#adminPresentSummary");
    present.setAttribute("aria-pressed", String(!!S.summaryDisplay));
    present.querySelector("span").textContent = window.t(S.summaryDisplay ? "ปิดสรุปบนจอใหญ่" : "เปิดสรุปบนจอใหญ่");
    $("#adminSummaryNav").hidden = !S.summaryDisplay;
    $("#adminSummaryPage").textContent = (S.summaryPage === 1 ? "2" : "1") + " / 2";
    $("#adminSummaryPrev").disabled = S.summaryPage !== 1;
    $("#adminSummaryNext").disabled = S.summaryPage === 1;
    for (const [id, value] of [["Normal", d.normalScale ?? 100], ["Full", d.fullscreenScale ?? 100]]) {
      const slider = $("#admin" + id + "Scale");
      if (document.activeElement !== slider) {
        slider.value = String(value);
        $("#admin" + id + "ScaleLabel").textContent = value + "%";
      }
    }
    adminSpeedDropdown?.setValue(String(d.speed ?? 1));
    const options = S.lyricsOptions?.trackId === S.now?.id ? S.lyricsOptions : null;
    $("#adminSourceRow").hidden = !lyricsOn || !options?.items?.length;
    const signature = JSON.stringify(options?.items || []);
    if (adminSourceDropdown && signature !== adminSourceSignature) {
      adminSourceSignature = signature;
      adminSourceDropdown.set((options?.items || []).map((item) => [item.key, item.label]));
      const head = adminSourceDropdown.el.querySelector(".fak-dd-head");
      head.disabled = !options?.items?.length;
      if (head.disabled) head.textContent = window.t("ยังไม่มีแหล่ง");
    }
    if (options?.selected) adminSourceDropdown?.setValue(options.selected);
    const offset = Number(options?.offset || 0);
    $("#adminOffset").textContent = options ? (offset > 0 ? "+" : "") + offset.toFixed(1) + "s" : "—";
    document.querySelectorAll("[data-admin-offset]").forEach((button) => {
      button.disabled = !options || (button.dataset.adminOffset === "reset" && offset === 0);
    });
    if (d.volume != null && document.activeElement !== $("#adminVolume")) {
      if (Number(d.volume) > 0) adminLastVolume = Number(d.volume);
      $("#adminVolume").value = String(d.muted ? 0 : d.volume);
      $("#adminVolume").dispatchEvent(new Event("input"));
    }
  }
  document.addEventListener("DOMContentLoaded", () => {
    if (!window.FakDropdown) return;
    adminSpeedDropdown = window.FakDropdown.create($("#adminSpeedMount"), "ความเร็วคลิป", (value) => {
      saveDisplay({ speed: Number(value) }).catch((err) => toast(err.message, "err"));
    }, { portal: true, menuClass: "host-speed-menu" });
    adminSpeedDropdown.set([["0.5", "0.5×"], ["0.75", "0.75×"], ["1", "1×"], ["1.25", "1.25×"], ["1.5", "1.5×"], ["2", "2×"]]);
    adminSourceDropdown = window.FakDropdown.create($("#adminSourceMount"), "แหล่งเนื้อเพลง", (key) => {
      if (S?.now) cmd({ action: "lyrics_source", value: { trackId: S.now.id, key } }).catch((err) => toast(err.message, "err"));
    }, { portal: true, menuClass: "lyrics-source-dropdown" });
    renderAdminDisplay();
  });

  function esc(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function fmt(sec) {
    if (sec == null) return "สด";
    sec = Math.max(0, Math.round(sec || 0));
    return Math.floor(sec / 60) + ":" + String(sec % 60).padStart(2, "0");
  }

  const TIC = {
    ok: '<svg class="tic" viewBox="0 0 24 24"><path d="M5 13l4.5 4.5L19 7.5"/></svg>',
    err: '<svg class="tic" viewBox="0 0 24 24"><path d="M6 6l12 12"/><path d="M18 6L6 18"/></svg>',
    info: '<svg class="tic" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 7.5v.7"/></svg>',
  };
  const activeToasts = new Set();

  function dismissToast(t) {
    if (!t || t.classList.contains("dismiss")) return;
    clearTimeout(t._kill);
    activeToasts.delete(t);
    t.classList.remove("show");
    t.classList.add("dismiss"); /* Cross-fade the new toast in place instead of stacking them. */
    t.addEventListener("transitionend", (e) => {
      if (e.propertyName === "opacity") t.remove();
    }, { once: true });
    setTimeout(() => t.remove(), 700);
  }

  function toast(msg, kind, action = null) {
    if (closed) return;
    for (const old of activeToasts) dismissToast(old);
    const k = kind === "ok" ? "ok" : kind === "err" ? "err" : "info";
    const t = document.createElement("div");
    t.className = "toast " + k;
    t.innerHTML = TIC[k] + "<span></span>";
    t.lastChild.textContent = window.t(msg);
    if (action) {
      const actionButton = document.createElement("button");
      actionButton.className = "toast-action";
      actionButton.type = "button";
      actionButton.textContent = window.t(action.label || "ยกเลิก");
      actionButton.addEventListener("click", async (event) => {
        event.stopPropagation();
        dismissToast(t);
        try { await action.onClick(); } catch (error) { toast(error.message, "err"); }
      });
      t.appendChild(actionButton);
    }
    document.body.appendChild(t);
    activeToasts.add(t);
    requestAnimationFrame(() => requestAnimationFrame(() => t.classList.add("show")));
    t._kill = setTimeout(() => dismissToast(t), action ? 14000 : 2800);
  }

  let adminVerification = null;
  async function verifyAdminSession(token) {
    if (adminVerification?.token === token) return adminVerification.promise;
    const promise = (async () => {
      try {
        const params = new URLSearchParams({ room: ROOM, token });
        const response = await fetch("/fs/admin/check?" + params);
        // Only the admin check can establish that this token is invalid.
        if (response.status === 401 && adminToken === token) {
          setAdmin("");
          toast("สิทธิ์ผู้ดูแลหมดอายุ กรุณาเข้าสู่ระบบอีกครั้ง", "err");
        }
      } catch (_) {
        // A network failure does not invalidate the session.
      }
    })();
    adminVerification = { token, promise };
    try { await promise; }
    finally { if (adminVerification?.promise === promise) adminVerification = null; }
  }

  async function api(path, body) {
    const opts = body
      ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
      : {};
    const r = await fetch(path, opts);
    const j = await r.json().catch(() => ({}));
    if (r.status === 403 && j.code === "kicked") {
      showClosed("kicked");
      throw new Error(j.error);
    }
    if (r.status === 409 && j.code === "room_full") {
      showClosed("room_full");
      throw new Error(j.error);
    }
    if (r.status === 410) {
      showClosed(j.reason);
      throw new Error(j.error || "ห้องถูกปิดแล้ว");
    }
    if (!r.ok) {
      const msg = j.error || "เกิดข้อผิดพลาด";
      if ((r.status === 401 || r.status === 403) && adminToken && !path.startsWith("/fs/admin/login")) {
        await verifyAdminSession(adminToken);
      }
      const error = new Error(msg);
      error.status = r.status;
      error.data = j;
      throw error;
    }
    return j;
  }
  const cmd = (body) => api("/fs/host/cmd", Object.assign({ room: ROOM, token: adminToken }, body));

  async function addSong(payload, allowDuplicate = false) {
    try {
      if (!guestName && !guestAnonymous) {
        openGuestNameDialog();
        throw new Error("ตั้งชื่อผู้ฟังก่อนเพิ่มเพลง");
      }
      return await api("/fs/add", { ...roomIdentity(), token: adminToken,
        name: guestAnonymous ? window.t("ไม่ระบุตัวตน") : guestName, anonymous: guestAnonymous, ...payload, allowDuplicate });
    } catch (error) {
      if (!error.data?.duplicate || allowDuplicate) throw error;
      const match = error.data.match || {};
      const confirmed = await window.FakUI.confirm(
        `${window.t(match.where || "อยู่ในคิว")} · ${window.t("ต้องการเพิ่มซ้ำหรือไม่?")}`,
        { title: window.t("พบเพลงซ้ำ"), okText: window.t("เพิ่มซ้ำ"), cancelText: window.t("ยกเลิก"), song: { ...payload, ...match } },
      );
      if (!confirmed) { const cancelled = new Error("ยกเลิกการเพิ่มเพลงซ้ำ"); cancelled.name = "AbortError"; throw cancelled; }
      return addSong(payload, true);
    }
  }

  // ---------------------------------------------------------------- //
  // Add songs.
  // ---------------------------------------------------------------- //
  const looksLikeLink = (s) => /youtu\.?be|youtube\.com|^[\w-]{11}$/.test(s);

  async function add(payload) {
    try {
      if (S && S.accepting === false) {
        toast("ห้องปิดรับเพลงชั่วคราว", "err");
        return;
      }
      await addSong(payload);
      toast("เพิ่มเพลงแล้ว", "ok");
      $("#q").value = "";
      $("#results").innerHTML = "";
    } catch (e) {
      if (e.name === "AbortError") return;
      toast(e.message, "err");
    }
  }

  $("#shootForm").onsubmit = async (e) => {
    e.preventDefault();
    const q = $("#q").value.trim();
    if (!q) return;
    if (looksLikeLink(q)) return add({ url: q });
    $("#shootBtn").disabled = true;
    $("#results").innerHTML = `<div class="muted" style="padding:14px 4px">${window.t("กำลังค้นใน YouTube…")}</div>`;
    if (window.translatePage) window.translatePage();
    try {
      const { results } = await api("/fs/search?q=" + encodeURIComponent(q));
      $("#results").innerHTML = results.length
        ? results.map((r) => `
          <div class="song" data-id="${esc(r.videoId)}" data-title="${esc(r.title)}" data-author="${esc(r.author)}" data-dur="${r.duration || ""}" data-thumb="${esc(r.thumb || "")}">
            <img class="${r.art ? "art" : ""}" src="${esc(r.art || r.thumb)}" alt="" loading="lazy">
            <div class="meta"><div class="title">${esc(r.title)}</div>
              <div class="sub">${[r.author, r.duration ? fmt(r.duration) : ""].filter(Boolean).map(esc).join('<span class="sep"></span>')}</div></div>
            <div class="add"><svg class="ic"><use href="#i-plus"></use></svg>เพิ่ม</div>
          </div>`).join("")
        : '<div class="muted" style="padding:14px 4px">ไม่เจอเพลง ลองชื่ออื่นดูนะ</div>';
      if (window.translatePage) window.translatePage();
    } catch (err) {
      $("#results").innerHTML = "";
      toast(err.message, "err");
    }
    $("#shootBtn").disabled = false;
  };

  $("#results").onclick = (e) => {
    const addBtn = e.target.closest(".add");
    if (!addBtn) return;
    const row = e.target.closest(".song");
    if (row) {
      add({
        videoId: row.dataset.id,
        title: row.dataset.title,
        author: row.dataset.author,
        duration: row.dataset.dur,
        thumb: row.dataset.thumb,
      });
    }
  };

  // ---------------------------------------------------------------- //
  // Rendering.
  // ---------------------------------------------------------------- //
  function songRow(it, extra, num, queueRow = false) {
    return `<div class="song ${it.mine ? "mine" : ""}${queueRow ? " queue-song-layout" : ""}">
      ${num !== undefined && num !== "" ? `<div class="num">${num}</div>` : ""}
      <img src="${esc(it.thumb)}" alt="" loading="lazy">
      <div class="meta"><div class="title">${esc(it.title)}</div>
        <div class="sub">${it.mine ? '<span class="by">ของคุณ</span><span class="sep"></span>' : ""}${esc(it.author)}${it.duration != null ? '<span class="sep"></span>' + fmt(it.duration) : ""}${it.byName ? '<span class="sep"></span>' + window.t("ขอโดย") + " " + esc(it.byName) : ""}</div></div>
      ${extra ? (queueRow ? `<div class="song-footer">${extra}</div>` : extra) : ""}</div>`;
  }

  function renderAutoplayNote() {
    const note = $("#autoplayNote");
    if (!note || !S) return;
    let label = "", detail = "";
    let status = "";
    if (S.queue.length) { note.hidden = true; note.innerHTML = ""; note.className = "autoplay-note"; return; }
    else if (!S.autoplayEnabled) { label = "เล่นต่ออัตโนมัติปิดอยู่"; status = "off"; }
    else if (S.autoNext) {
      label = "เพลงแนะนำถัดไป";
      status = "ready";
      detail = `<img class="autoplay-cover" src="${esc(S.autoNext.thumb || "")}" alt="" loading="lazy"><span class="autoplay-copy"><span class="autoplay-label">${window.t(label)}</span><span class="autoplay-detail">${esc(S.autoNext.title)}${S.autoNext.author ? " · " + esc(S.autoNext.author) : ""}</span></span>`;
    } else if (S.autoStatus === "searching") { label = "กำลังหาเพลงแนะนำอัตโนมัติ…"; status = "searching"; }
    else if (S.autoStatus === "unavailable") { label = "ยังหาเพลงแนะนำไม่เจอ จะลองใหม่อีกครั้ง"; status = "unavailable"; }
    else { note.hidden = true; note.innerHTML = ""; note.className = "autoplay-note"; return; }
    note.className = `autoplay-note autoplay-note--${status}`;
    note.hidden = false;
    note.innerHTML = detail ? detail : `<span class="autoplay-label">${window.t(label)}</span>`;
  }

  function renderPlayedHistory() {
    const list = $("#playedHistory");
    if (!list || !S) return;
    list.innerHTML = S.played?.length
      ? S.played.map((it) => {
          const playedAt = it.playedAt ? new Date(it.playedAt * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
          return `<article class="played-item"><img class="played-cover" src="${esc(it.thumb || "")}" alt="" loading="lazy"><div class="played-meta"><span class="played-title">${esc(it.title)}</span><span class="played-sub">${esc(it.author || "")}${playedAt ? `<span class="sep"></span>${esc(playedAt)}` : ""}</span></div><button class="history-requeue" data-requeue="${esc(it.videoId)}" data-title="${esc(it.title)}" data-author="${esc(it.author)}" data-duration="${esc(it.duration ?? "")}" data-thumb="${esc(it.thumb)}" ${S.accepting === false ? "disabled" : ""}>${window.t("เพิ่มไปยังคิว")}</button></article>`;
        }).join("")
      : `<p class="played-empty">${window.t("ยังไม่มีประวัติเพลง")}</p>`;
  }

  let lastSkipSeen = 0;
  let lastNowKey = null;

  // Update only the playing/paused label; leave the progress bar and surrounding markup intact.
  function updatePlayStateText() {
    const sp = $("#playStateText");
    if (!sp || !S) return;
    sp.innerHTML = `${window.t(S.playback.playing ? "กำลังเล่น" : "หยุดอยู่")}${
      S.hostActive ? "" : '<span class="sep"></span>' + window.t("ยังไม่มีจอใหญ่")
    }`;
  }

  // Rebuild the now-playing block only when needed; otherwise replacing it destroys #prog and resets the progress bar on every state update.
  function renderNowBlock() {
    const el = $("#now");
    if (!el || !S) return;
    const isStaff = !!adminToken;
    const hasSong = !!S.now;
    const key = hasSong
      ? `song|${S.now.id}|${S.now.mine ? 1 : 0}|${isStaff ? 1 : 0}`
      : `empty|${S.hostActive ? 1 : 0}`;
    if (lastNowKey === key && el.firstElementChild) {
      updatePlayStateText();
      return;
    }
    lastNowKey = key;
    if (hasSong) {
      el.innerHTML = `<div class="now">
          ${songRow(S.now, S.now.mine || isStaff
            ? `<div class="tools"><button class="btn small ghost" data-skip="${esc(S.now.id)}"><svg class="ic solid"><use href="#i-skip"></use></svg>ข้าม</button></div>`
            : "")}
          <div class="bar"><i id="prog"></i></div>
          <div class="row muted"><span id="pos"></span><span id="playStateText">${window.t(S.playback.playing ? "กำลังเล่น" : "หยุดอยู่")}${S.hostActive ? "" : '<span class="sep"></span>' + window.t("ยังไม่มีจอใหญ่")}</span></div>
        </div>`;
    } else {
      el.innerHTML = `<div class="empty muted">${window.t(S.hostActive ? "ยังไม่มีเพลงในตอนนี้" : "ยังไม่มีจอใหญ่ เพลงจะรออยู่ในคิว")}</div>`;
    }
  }

  function render() {
    if (!S) return;
    renderGuestKickList();

    // Report an unplayable clip that was skipped immediately without retries.
    if (S.lastSkip && S.lastSkip.at > lastSkipSeen) {
      lastSkipSeen = S.lastSkip.at;
      toast("ไม่สามารถเล่นวีดีโอได้", "err");
    }

    $("#guests").textContent = S.guests ? `${S.guests} ${window.t("ออนไลน์")}` : "";

    const isStaff = !!adminToken;

    // Keep the admin play/pause control in sync with the host control state.
    const ap = $("#adminPlayLabel");
    if (ap) {
      const playing = S.playback.requestedPlaying ?? S.playback.playing;
      ap.textContent = window.t(playing ? "หยุด" : "เล่น");
      const apIcon = $("#adminPlay use");
      if (apIcon) apIcon.setAttribute("href", playing ? "#i-pause" : "#i-play");
      const apBtn = $("#adminPlay");
      if (apBtn) apBtn.disabled = !S.now;
    }
    const previousBtn = $("#adminPrevious");
    if (previousBtn) previousBtn.disabled = !S.played?.length;

    // Reflect whether the room is currently accepting song requests.
    const accL = $("#adminAcceptLabel");
    if (accL) accL.textContent = window.t(S.accepting === false ? "เปิดรับเพลง" : "หยุดรับเพลง");
    const remoteSeek = $("#adminSeek"), remoteVolume = $("#adminVolume");
    if (remoteSeek) remoteSeek.disabled = !S.now || !(S.playback.dur || S.now.duration);
    if (remoteVolume) remoteVolume.disabled = false;
    const nowCard = $("#adminNow");
    if (nowCard) {
      $("#adminIdleTitle").hidden = !!S.now;
      $("#adminNowInfo").hidden = !S.now;
      if (S.now) {
        const art = $("#adminNowArt");
        const src = S.now.thumb || S.now.art || "";
        if (art.dataset.source !== src) {
          art.dataset.source = src;
          art.hidden = !src;
          art.onerror = () => {
            if (S?.now?.art && art.getAttribute("src") !== S.now.art) art.src = S.now.art;
            else art.hidden = true;
          };
          if (src) art.src = src;
          else art.removeAttribute("src");
        }
        $("#adminNowTitle").textContent = S.now.title || "";
        $("#adminNowAuthor").textContent = S.now.author || "";
      } else {
        $("#adminNowArt").hidden = true;
        delete $("#adminNowArt").dataset.source;
      }
    }
    if (!adminDirtyRuleFields.has("votePercent")) $("#adminVotePercent").value = String(S.votePercent || 50);
    if (!adminDirtyRuleFields.has("songLimit")) $("#adminSongLimit").value = String(S.songLimit || 3);
    if (!adminDirtyRuleFields.has("guestLimit")) $("#adminGuestLimit").value = String(S.guestLimit ?? 0);
    if (!adminDirtyRuleFields.has("autoplay")) $("#adminAutoplay").checked = S.autoplayEnabled !== false;
    if (adminToken) { renderAdminQueue(); renderAdminDisplay(); maybeLoadAdminRecommendations(); }

    // Disable guest song-entry fields and explain why while requests are paused.
    const locked = S.accepting === false;
    if (locked) {
      const res = $("#results");
      if (res) res.innerHTML = "";
    }
    const lockNote = $("#lockNote");
    if (lockNote) lockNote.classList.toggle("hidden", !locked);
    const hintEl = $("#hint");
    if (hintEl) hintEl.classList.toggle("hidden", locked);
    const shootBtn = $("#shootBtn");
    if (shootBtn) shootBtn.disabled = locked;
    const linkIn = $("#link-input");
    if (linkIn) linkIn.disabled = locked;
    const searchIn = $("#q");
    if (searchIn) searchIn.disabled = locked;
    renderNowBlock();

    $("#qcount").innerHTML = S.queue.length
      ? `${S.queue.length} ${window.t("เพลง")}<span class="sep"></span>${window.t("ของคุณ")} ${S.mine}/${S.songLimit || 3}`
      : `${window.t("ของคุณ")} ${S.mine}/${S.songLimit || 3}`;
    $("#queue").innerHTML = S.queue.length
      ? S.queue.map((it, i) =>
          songRow(
            it,
            `${it.mine ? `<div class="mine-progress"><span>${window.t("อันดับคิว")} #${i + 1}</span><span>${it.promoted
              ? window.t("ผ่านเกณฑ์ดันคิว")
              : `${window.t("โหวตดันคิว")} ${it.votes || 0}/${it.need || 1}`}</span></div>` : ""}${isStaff
              ? `<div class="tools">
                  <button data-move="up" data-id="${esc(it.id)}" ${i === 0 ? "disabled" : ""}><svg class="ic"><use href="#i-up"></use></svg>ขึ้น</button>
                  <button data-move="down" data-id="${esc(it.id)}" ${i === S.queue.length - 1 ? "disabled" : ""}><svg class="ic"><use href="#i-down"></use></svg>ลง</button>
                  <button class="rm" data-remove="${esc(it.id)}"><svg class="ic"><use href="#i-trash"></use></svg>ลบ</button></div>`
              : it.mine
                ? `<div class="tools"><button class="btn small danger" data-remove="${esc(it.id)}"><svg class="ic"><use href="#i-trash"></use></svg>ลบ</button></div>`
                : ""}`,
            i + 1,
            true
          )).join("")
      : '<div class="empty muted">คิวว่าง</div>';
    renderAutoplayNote();
    renderPlayedHistory();
    if (window.translatePage) window.translatePage();
    updateRoomBtn();
    tick();
  }

  function renderGuestKickList() {
    const list = $("#adminGuestKickList");
    if (!list) return;
    const guests = Array.isArray(S?.guestList) ? S.guestList : [];
    const pageSize = 8;
    const pageCount = Math.max(1, Math.ceil(guests.length / pageSize));
    guestKickPage = Math.min(guestKickPage, pageCount - 1);
    const total = $("#adminGuestKickCount");
    if (total) total.textContent = `${window.t("ผู้ฟังทั้งหมด")}: ${guests.length} ${window.t("คน")}`;
    const pageGuests = guests.slice(guestKickPage * pageSize, (guestKickPage + 1) * pageSize);
    list.innerHTML = pageGuests.length ? pageGuests.map((guest, index) => `
      <div class="guest-kick-row" role="listitem">
        <span class="guest-kick-order">${guestKickPage * pageSize + index + 1}.</span>
        <span class="guest-kick-name"><span class="guest-kick-name-text">${esc(guest.name || "ผู้ฟัง")}</span>${guest.isAdmin ? `<span class="guest-kick-admin" title="${window.t("ผู้ดูแล")}" aria-label="${window.t("ผู้ดูแล")}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 8 4.5 4L12 5l4.5 7L21 8l-2 10H5L3 8Z"/><path d="M5 21h14"/></svg></span>` : ""}</span>
        ${guest.isSelf ? "" : `<button class="guest-kick-button" type="button" data-kick-guest="${esc(guest.clientId)}" aria-label="${window.t("เตะออก")} ${esc(guest.name || "ผู้ฟัง")}">${window.t("เตะออก")}</button>`}
      </div>`).join("") : `<p class="guest-kick-empty">${window.t("ยังไม่มีผู้ฟังออนไลน์")}</p>`;
    const pagination = $("#adminGuestKickPagination");
    if (pagination) {
      pagination.hidden = pageCount <= 1;
      pagination.querySelector("[data-kick-page='-1']").disabled = guestKickPage <= 0;
      pagination.querySelector("[data-kick-page='1']").disabled = guestKickPage >= pageCount - 1;
      $("#adminGuestKickPageLabel").textContent = `${window.t("หน้า")} ${guestKickPage + 1} / ${pageCount}`;
    }
  }

  function renderAdminQueue() {
    const list = $("#adminQueueList");
    if (!list || !S) return;
    $("#adminQueueCount").textContent = S.queue.length + " " + window.t("เพลง");
    const signature = JSON.stringify(S.queue.map((item) => [item.id, item.title, item.author, item.art, item.thumb]));
    if (signature === adminQueueSignature) return;
    adminQueueSignature = signature;
    list.innerHTML = S.queue.length ? S.queue.map((item, i) => `
      <article class="admin-queue-card">
        <span class="admin-queue-number">${i + 1}</span>
        <img src="${esc(item.thumb || item.art || "")}" alt="" loading="lazy">
        <div class="admin-queue-copy"><strong>${esc(item.title)}</strong><span>${esc(item.author || "")}${item.duration ? " · " + fmt(item.duration) : ""}</span></div>
        <div class="admin-queue-buttons">
          <button type="button" data-admin-play="${esc(item.id)}" title="เล่นทันที" aria-label="เล่นทันที"><svg class="ic solid"><use href="#i-play"></use></svg></button>
          <button type="button" data-move="up" data-id="${esc(item.id)}" title="เลื่อนขึ้น" aria-label="เลื่อนขึ้น" ${i === 0 ? "disabled" : ""}><svg class="ic"><use href="#i-up"></use></svg></button>
          <button type="button" data-move="down" data-id="${esc(item.id)}" title="เลื่อนลง" aria-label="เลื่อนลง" ${i === S.queue.length - 1 ? "disabled" : ""}><svg class="ic"><use href="#i-down"></use></svg></button>
          <button type="button" data-remove="${esc(item.id)}" class="admin-remove" title="ลบเพลง" aria-label="ลบเพลง"><svg class="ic"><use href="#i-trash"></use></svg></button>
        </div>
      </article>`).join("") : '<p class="admin-queue-empty">คิวว่าง</p>';
  }

  function drawAdminRecommendations() {
    const track = $("#adminRecommendationsTrack");
    track.innerHTML = adminRecommendations.map((item, index) => `
      <article class="recommend-card">
        <div class="recommend-art">
          <img src="${esc(item.thumb || "")}" alt="" loading="lazy">
          <div class="recommend-actions">
            <button type="button" data-admin-recommend="${index}" data-action="play" aria-label="${esc(window.t("เล่นทันที"))}" title="${esc(window.t("เล่นทันที"))}"><svg class="ic solid" aria-hidden="true"><use href="#i-play"></use></svg></button>
            <button type="button" data-admin-recommend="${index}" data-action="queue" aria-label="${esc(window.t("เพิ่มเข้าคิว"))}" title="${esc(window.t("เพิ่มเข้าคิว"))}" ${S?.accepting === false ? "disabled" : ""}><svg class="ic" aria-hidden="true"><use href="#i-plus"></use></svg></button>
          </div>
        </div>
        <div class="recommend-title" title="${esc(item.title)}">${esc(item.title)}</div>
        <div class="recommend-author">${esc(item.author || "")}${item.duration ? " · " + fmt(item.duration) : ""}</div>
      </article>`).join("");
  }

  async function loadAdminRecommendations(seed) {
    const request = ++adminRecommendationRequest;
    adminRecommendationSeed = seed;
    const status = $("#adminRecommendationsStatus");
    const refresh = $("#adminRefreshRecommendations");
    status.textContent = window.t("กำลังหาเพลงแนะนำ…");
    refresh.disabled = true;
    try {
      const params = new URLSearchParams({ room: ROOM, token: adminToken });
      const data = await api("/fs/recommendations?" + params);
      if (request !== adminRecommendationRequest || !adminToken || closed) return;
      adminRecommendations = Array.isArray(data.results) ? data.results : [];
      drawAdminRecommendations();
      $("#adminRecommendationsTrack").scrollLeft = 0;
      status.textContent = adminRecommendations.length ? "" : window.t("ยังไม่พบเพลงแนะนำ ลองเปลี่ยนชุดอีกครั้ง");
    } catch (_) {
      if (request === adminRecommendationRequest) status.textContent = window.t("โหลดเพลงแนะนำไม่สำเร็จ ลองเปลี่ยนชุดอีกครั้ง");
    } finally {
      if (request === adminRecommendationRequest) refresh.disabled = false;
    }
  }

  function adminRecommendationCurrentSeed() {
    return S?.now?.videoId || S?.played?.[0]?.videoId || "";
  }
  function maybeLoadAdminRecommendations() {
    const accepting = S?.accepting !== false;
    if (accepting !== adminRecommendationAccepting) {
      adminRecommendationAccepting = accepting;
      document.querySelectorAll("#adminRecommendationsTrack [data-action='queue']").forEach((button) => {
        button.disabled = !accepting;
      });
    }
    if (!adminToken || !S || !$("#adminBar").closest("details")?.open) return;
    const seed = adminRecommendationCurrentSeed();
    if (seed === adminRecommendationSeed) return;
    adminRecommendations = [];
    drawAdminRecommendations();
    loadAdminRecommendations(seed);
  }
  document.addEventListener("toggle", (event) => {
    if (event.target.matches?.(".fak-admin-details") && event.target.open) maybeLoadAdminRecommendations();
  }, true);
  $("#adminRefreshRecommendations").addEventListener("click", () => loadAdminRecommendations(adminRecommendationCurrentSeed()));
  $("#adminRecommendationsTrack").addEventListener("click", async (event) => {
    const button = event.target.closest("[data-admin-recommend]");
    if (!button || !adminToken) return;
    const item = adminRecommendations[Number(button.dataset.adminRecommend)];
    if (!item) return;
    const play = button.dataset.action === "play";
    const buttons = button.closest(".recommend-actions").querySelectorAll("button");
    buttons.forEach((b) => b.disabled = true);
    try {
      if (play) await api("/fs/host/play-recommendation", { room: ROOM, token: adminToken, ...item });
      else await addSong(item);
      adminRecommendations = adminRecommendations.filter((entry) => entry.videoId !== item.videoId);
      drawAdminRecommendations();
      $("#adminRecommendationsStatus").textContent = adminRecommendations.length ? "" : window.t("ยังไม่พบเพลงแนะนำ ลองเปลี่ยนชุดอีกครั้ง");
      toast(window.t(play ? "เริ่มเล่นเพลงแล้ว" : "เพิ่มเพลงเข้าคิวแล้ว"), "ok");
    } catch (err) {
      buttons.forEach((b) => b.disabled = false);
      if (err.name !== "AbortError") toast(err.message, "err");
    }
  });

  function tick() {
    if (!S || !S.now) return;
    const pb = S.playback;
    // Advance the timer only while the host screen is actually playing.
    const running = pb.playing && S.hostActive !== false;
    const pos = pb.pos + (running ? Math.max(0, Date.now() / 1000 - pb.at) : 0);
    const dur = pb.dur || S.now.duration || 0;
    const capped = dur ? Math.min(pos, dur) : pos;
    const prog = $("#prog"), p = $("#pos");
    if (prog) prog.style.width = dur ? Math.min(100, (capped / dur) * 100) + "%" : "0";
    if (p) p.textContent = dur ? `${fmt(capped)} / ${fmt(dur)}` : fmt(capped);
    const seek = $("#adminSeek"), seekLabel = $("#adminSeekLabel");
    if (seek && document.activeElement !== seek) {
      seek.max = String(Math.max(1, Math.round(dur * 10)));
      seek.value = String(Math.min(Number(seek.max), Math.round(capped * 10)));
      seek.style.setProperty("--remote-level", (Number(seek.value) / Number(seek.max) * 100) + "%");
      $("#adminProgress").style.width = (dur ? Math.min(100, capped / dur * 100) : 0) + "%";
    }
    $("#adminSeekPos").textContent = fmt(capped);
    $("#adminSeekDur").textContent = fmt(dur);
    if (seekLabel) seekLabel.textContent = dur ? `${fmt(capped)} / ${fmt(dur)}` : fmt(capped);
  }
  setInterval(tick, 1000);
  $("#adminVolume")?.addEventListener("input", (e) => {
    const value = Number(e.currentTarget.value);
    $("#adminVolumeLabel").textContent = value + "%";
    renderAdminMute(value);
    e.currentTarget.style.setProperty("--remote-level", value + "%");
  });
  $("#adminVolume")?.addEventListener("change", (e) => {
    const value = Number(e.currentTarget.value);
    if (value > 0) adminLastVolume = value;
    saveDisplay({ volume: value, muted: value === 0 }).catch((err) => toast(err.message, "err"));
  });
  $("#adminSeek")?.addEventListener("input", (e) => {
    const dur = Number(S?.playback?.dur || S?.now?.duration || 0), value = Number(e.currentTarget.value) / 10;
    e.currentTarget.style.setProperty("--remote-level", (Number(e.currentTarget.value) / Number(e.currentTarget.max) * 100) + "%");
    $("#adminSeekLabel").textContent = `${fmt(value)} / ${fmt(dur)}`;
  });
  $("#adminSeek")?.addEventListener("change", (e) => cmd({ action: "seek", value: Number(e.currentTarget.value) / 10 }).catch((err) => toast(err.message, "err")));
  function updateRulesStatus() {
    $("#adminRulesStatus").textContent = window.t(adminRulesDirty ? "มีการเปลี่ยนแปลง" : "ค่าปัจจุบัน");
    $("#adminSaveRules").disabled = false;
    $("#adminResetRules").disabled = !adminRulesDirty;
  }
  for (const [id, field] of [["adminVotePercent", "votePercent"], ["adminSongLimit", "songLimit"], ["adminGuestLimit", "guestLimit"], ["adminAutoplay", "autoplay"]]) {
    $("#" + id).addEventListener("input", () => {
      adminDirtyRuleFields.add(field);
      adminRulesDirty = true;
      updateRulesStatus();
    });
  }
  $("#adminAutoplay").addEventListener("change", () => {
    adminDirtyRuleFields.add("autoplay");
    adminRulesDirty = true;
    updateRulesStatus();
  });
  $("#adminResetRules").onclick = () => {
    adminRulesDirty = false;
    adminDirtyRuleFields.clear();
    if (S) render();
    updateRulesStatus();
  };
  updateRulesStatus();
  $("#adminSaveRules").onclick = async () => {
    const changes = { room: ROOM, token: adminToken };
    if (adminDirtyRuleFields.has("votePercent")) changes.votePercent = Number($("#adminVotePercent").value);
    if (adminDirtyRuleFields.has("songLimit")) changes.songLimit = Number($("#adminSongLimit").value);
    if (adminDirtyRuleFields.has("guestLimit")) changes.guestLimit = Number($("#adminGuestLimit").value);
    if (adminDirtyRuleFields.has("autoplay")) changes.autoplay = $("#adminAutoplay").checked;
    if ("votePercent" in changes && (!Number.isInteger(changes.votePercent) || changes.votePercent < 1 || changes.votePercent > 100)) {
      $("#adminVotePercent").focus();
      return toast("ตั้งเปอร์เซ็นต์โหวตเป็นจำนวนเต็ม 1-100", "err");
    }
    if ("songLimit" in changes && (!Number.isInteger(changes.songLimit) || changes.songLimit < 1 || changes.songLimit > 10)) {
      $("#adminSongLimit").focus();
      return toast("จำกัดเพลงต่อคนได้ตั้งแต่ 1-10 เพลง", "err");
    }
    if ("guestLimit" in changes && (!$("#adminGuestLimit").value || !Number.isInteger(changes.guestLimit) || changes.guestLimit < 0 || changes.guestLimit > 1000)) {
      $("#adminGuestLimit").focus();
      return toast("จำนวนผู้เข้าร่วมต้องเป็นจำนวนเต็ม 0-1000", "err");
    }
    if (Object.keys(changes).length === 2) return closeAdminDialog(adminSettingsDialog);
    const button = $("#adminSaveRules");
    button.disabled = true;
    try {
      await api("/fs/host/settings", changes);
      adminRulesDirty = false;
      adminDirtyRuleFields.clear();
      updateRulesStatus();
      closeAdminDialog(adminSettingsDialog);
      toast("บันทึกกติกาห้องแล้ว", "ok");
    } catch (err) { toast(err.message, "err"); }
    finally { updateRulesStatus(); }
  };
  $("#changeAdminPassword").addEventListener("click", async () => {
    const currentPassword = $("#adminCurrentPassword").value;
    const password = $("#adminNewPassword").value;
    const status = $("#adminPasswordStatus");
    if (!currentPassword) {
      status.textContent = window.t("กรอกรหัสผ่านปัจจุบันก่อน");
      $("#adminCurrentPassword").focus();
      return;
    }
    if (password.length < 6 || password.length > 128) {
      status.textContent = window.t("รหัสผ่านใหม่ต้องมี 6-128 ตัวอักษร");
      $("#adminNewPassword").focus();
      return;
    }
    const button = $("#changeAdminPassword");
    button.disabled = true;
    status.textContent = window.t("กำลังเปลี่ยนรหัส…");
    try {
      await api("/fs/host/password", { room: ROOM, token: adminToken, currentPassword, newPassword: password });
      $("#adminCurrentPassword").value = "";
      $("#adminNewPassword").value = "";
      setAdmin("");
      toast("เปลี่ยนรหัสห้องแล้ว คุณออกจากระบบผู้ดูแลแล้ว", "ok");
    } catch (error) {
      status.textContent = window.t(error.message);
    } finally {
      button.disabled = false;
    }
  });
  async function setAdminVolume(value) {
    const slider = $("#adminVolume");
    value = Math.max(0, Math.min(100, Math.round(value)));
    if (Number(slider.value) > 0) adminLastVolume = Number(slider.value);
    slider.value = String(value);
    slider.dispatchEvent(new Event("input"));
    renderAdminMute(value);
    try { await saveDisplay({ volume: value || adminLastVolume, muted: value === 0 }); }
    catch (err) { toast(err.message, "err"); }
  }
  $("#adminMute").onclick = () => setAdminVolume(Number($("#adminVolume").value) ? 0 : adminLastVolume || 100);
  $("#adminLyricsToggle").onclick = () => {
    saveDisplay({ lyricsEnabled: S?.displaySettings?.lyricsEnabled === false }).catch((err) => toast(err.message, "err"));
  };
  $("#adminQrToggle").onclick = () => {
    saveDisplay({ qrHidden: !S?.displaySettings?.qrHidden }).catch((err) => toast(err.message, "err"));
  };
  $("#adminSummary").onclick = () => window.FakRoomSummary?.();
  $("#adminPresentSummary").onclick = async () => {
    try {
      const on = !S?.summaryDisplay;
      await api("/fs/host/summary-display", { room: ROOM, token: adminToken, on });
      toast(on ? "เปิดสรุปบนจอใหญ่แล้ว" : "ปิดสรุปบนจอใหญ่แล้ว", "ok");
    } catch (err) { toast(err.message, "err"); }
  };
  for (const [id, page] of [["adminSummaryPrev", 0], ["adminSummaryNext", 1]]) {
    $("#" + id).onclick = () => {
      if (!S?.summaryDisplay) return;
      api("/fs/host/summary-display", { room: ROOM, token: adminToken, on: true, page })
        .catch((err) => toast(err.message, "err"));
    };
  }
  const adminSettingsDialog = $("#adminSettingsDialog"), adminSyncDialog = $("#adminSyncDialog");
  function openAdminDialog(dialog) {
    if (adminToken && !dialog.open) dialog.showModal();
  }
  function closeAdminDialog(dialog) {
    window.FakUI.closeDialog(dialog);
  }
  $("#adminSettingsOpen").onclick = () => {
    adminRulesDirty = false;
    adminDirtyRuleFields.clear();
    render();
    updateRulesStatus();
    openAdminDialog(adminSettingsDialog);
  };
  $("#adminRotateInviteBtn").addEventListener("click", async () => {
    if (!adminToken) return;
    const confirmed = await window.FakUI.confirm(
      window.t("ลิงก์เชิญเก่าจะใช้เข้าห้องไม่ได้ ผู้ฟังที่อยู่ในห้องแล้วจะยังใช้งานต่อได้"),
      {
        title: window.t("รีรหัสเชิญ?"),
        okText: window.t("รีรหัสเชิญ"),
        cancelText: window.t("ยกเลิก"),
        danger: true,
      },
    );
    if (!confirmed || !adminToken) return;

    const button = $("#adminRotateInviteBtn");
    button.disabled = true;
    try {
      const result = await api("/fs/host/rotate-invite", { room: ROOM, token: adminToken });
      if (!result.joinUrl) throw new Error("สร้างลิงก์เชิญใหม่ไม่สำเร็จ");
      toast("รหัสเชิญเปลี่ยนแล้ว QR ใหม่จะแสดงบนจอ", "ok");
    } catch (error) {
      toast(error.message, "err");
    } finally {
      button.disabled = false;
    }
  });
  $("#adminGuestKickList").addEventListener("click", async (event) => {
    const button = event.target.closest("[data-kick-guest]");
    if (!button || !adminToken) return;
    const clientId = button.dataset.kickGuest;
    const guest = (S?.guestList || []).find((item) => item.clientId === clientId);
    if (!guest) return;
    const confirmed = await window.FakUI.confirm(
      `${window.t("เตะ")} ${guest.name || window.t("ผู้ฟัง")} ${window.t("ออกจากห้อง? ต้องสแกน QR ใหม่เพื่อเข้าร่วมอีกครั้ง")}`,
      { title: window.t("เตะผู้ฟังออก?"), okText: window.t("เตะออก"), cancelText: window.t("ยกเลิก"), danger: true },
    );
    if (!confirmed || !adminToken) return;
    button.disabled = true;
    try {
      await api("/fs/host/kick-guest", { room: ROOM, token: adminToken, clientId });
      toast("เตะผู้ฟังออกแล้ว", "ok");
    } catch (error) {
      toast(error.message, "err");
    } finally {
      button.disabled = false;
    }
  });
  $("#adminGuestKickPagination").addEventListener("click", (event) => {
    const button = event.target.closest("[data-kick-page]");
    if (!button) return;
    guestKickPage = Math.max(0, guestKickPage + Number(button.dataset.kickPage || 0));
    renderGuestKickList();
  });
  $("#adminSyncOpen").onclick = () => {
    const song = $("#adminSyncSong");
    song.hidden = !S?.now;
    if (S?.now) {
      song.querySelector("img").src = S.now.thumb || "";
      song.querySelector("strong").textContent = S.now.title || "";
      song.querySelector("span").textContent = S.now.author || "";
    }
    openAdminDialog(adminSyncDialog);
  };
  $("#adminSyncEnable").onclick = () => {
    saveDisplay({ lyricsEnabled: true }).catch((err) => toast(err.message, "err"));
  };
  [adminSettingsDialog, adminSyncDialog].forEach((dialog) => {
    dialog.querySelectorAll("[data-close-admin-dialog]").forEach((button) => {
      button.addEventListener("click", () => closeAdminDialog(dialog));
    });
    dialog.addEventListener("cancel", (event) => { event.preventDefault(); closeAdminDialog(dialog); });
    dialog.addEventListener("click", (event) => { if (event.target === dialog) closeAdminDialog(dialog); });
  });
  adminSettingsDialog.addEventListener("close", () => {
    adminRulesDirty = false;
    adminDirtyRuleFields.clear();
    if (S) render();
    updateRulesStatus();
  });
  $("#adminSettingsForm").addEventListener("submit", (event) => {
    event.preventDefault();
    $("#adminSaveRules").click();
  });
  for (const [id, field] of [["Normal", "normalScale"], ["Full", "fullscreenScale"]]) {
    const slider = $("#admin" + id + "Scale");
    slider.addEventListener("input", () => { $("#admin" + id + "ScaleLabel").textContent = slider.value + "%"; });
    slider.addEventListener("change", () => {
      saveDisplay({ [field]: Number(slider.value) }).catch((err) => toast(err.message, "err"));
    });
  }
  document.querySelectorAll("[data-admin-scale]").forEach((button) => button.addEventListener("click", () => {
    const full = button.dataset.adminScale === "Full";
    const field = full ? "fullscreenScale" : "normalScale";
    const current = Number(S?.displaySettings?.[field] ?? 100);
    const value = button.dataset.step === "reset" ? 100 : Math.max(70, Math.min(200, current + Number(button.dataset.step)));
    saveDisplay({ [field]: value }).catch((err) => toast(err.message, "err"));
  }));
  document.querySelectorAll("[data-rule-step]").forEach((button) => button.addEventListener("click", () => {
    const input = $("#" + button.dataset.ruleStep);
    input.value = String(Math.max(Number(input.min), Math.min(Number(input.max), Number(input.value) + Number(button.dataset.step))));
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }));
  document.querySelectorAll("[data-admin-offset]").forEach((button) => button.addEventListener("click", (event) => {
    const options = S?.lyricsOptions;
    if (!S?.now || options?.trackId !== S.now.id) return;
    const step = button.dataset.adminOffset;
    const delta = Number(step) * (event.shiftKey ? 0.1 : 1);
    const offset = step === "reset" ? 0 : Math.max(-120, Math.min(120, Math.round((Number(options.offset || 0) + delta) * 10) / 10));
    cmd({ action: "lyrics_offset", value: { videoId: S.now.videoId, offset } }).catch((err) => toast(err.message, "err"));
  }));

  document.body.addEventListener("click", async (e) => {
    const rm = e.target.closest("[data-remove]"), sk = e.target.closest("[data-skip]");
    const mv = e.target.closest("[data-move]"), c = e.target.closest("[data-cmd]"), ad = e.target.closest("[data-admin]");
    const requeue = e.target.closest("[data-requeue]");
    try {
      const playNow = e.target.closest("[data-admin-play]");
      if (ad && ["page-full", "video-full"].includes(ad.dataset.admin)) {
        await cmd({ action: ad.dataset.admin === "page-full" ? "fullscreen" : "video_fullscreen" });
      }
      if (playNow && adminToken) {
        const item = S?.queue.find((entry) => entry.id === playNow.dataset.adminPlay);
        if (item) {
          await api("/fs/host/play-recommendation", { room: ROOM, token: adminToken, ...item });
          toast("เริ่มเล่นเพลงแล้ว", "ok");
        }
      }
      if (ad && ["seek-back", "seek-forward"].includes(ad.dataset.admin) && S?.now) {
        const dur = Number(S.playback.dur || S.now.duration || 0);
        const value = Math.max(0, Math.min(dur, Number($("#adminSeek").value) / 10 + (ad.dataset.admin === "seek-forward" ? 5 : -5)));
        await cmd({ action: "seek", value });
      }
      if (ad && ["volume-down", "volume-up"].includes(ad.dataset.admin)) {
        await setAdminVolume(Number($("#adminVolume").value) + (ad.dataset.admin === "volume-up" ? 5 : -5));
      }
      if (requeue) {
        requeue.disabled = true;
        await addSong({ videoId: requeue.dataset.requeue, title: requeue.dataset.title, author: requeue.dataset.author,
          duration: requeue.dataset.duration, thumb: requeue.dataset.thumb, fromHistory: true });
        toast("เพิ่มเพลงกลับเข้าคิวแล้ว", "ok");
      }
      if (mv) await api("/fs/host/move", { room: ROOM, token: adminToken, id: mv.dataset.id, to: mv.dataset.move });
      if (c) await cmd({ action: c.dataset.cmd });
      if (ad && ad.dataset.admin === "skip" && S && S.now) {
        await api("/fs/skip", { room: ROOM, token: adminToken, id: S.now.id });
        toast("ข้ามแล้ว", "ok");
      }
      if (ad && ad.dataset.admin === "previous" && S?.played?.length) {
        await api("/fs/previous", { room: ROOM, token: adminToken, id: S.now?.id || "" });
        toast("ย้อนเพลงแล้ว", "ok");
      }
      if (ad && ad.dataset.admin === "clear" && await window.FakUI.confirm(window.t("ล้างคิวทั้งหมดของห้องนี้?"), { title: window.t("ยืนยันการล้างคิว"), okText: window.t("ล้างคิว"), cancelText: window.t("ยกเลิก"), danger: true })) {
        const result = await api("/fs/host/clear", { room: ROOM, token: adminToken });
        toast(`${window.t("ล้างคิวแล้ว")} · ${window.t("ยกเลิกได้อีก")} ${Math.max(1, Math.ceil((result.expiresAt * 1000 - Date.now()) / 1000))} ${window.t("วินาที")}`, "ok", {
          label: "กู้คืนคิว", onClick: async () => {
            const restored = await api("/fs/host/undo-clear", { room: ROOM, token: adminToken });
            toast(`${window.t("กู้คืนเพลง")} ${restored.count} ${window.t("เพลงเข้าคิวแล้ว")}`, "ok");
          },
        });
      }
      if (ad && ad.dataset.admin === "close") {
        if (!await window.FakUI.confirm(`${window.t("ปิดห้อง")} ${ROOM}?`, { title: window.t("ยืนยันการปิดห้อง"), okText: window.t("ปิดห้อง"), cancelText: window.t("ยกเลิก"), danger: true })) return;
        await api("/fs/admin/close", { room: ROOM, token: adminToken });
        showClosed("admin");
      }
      if (rm) {
        const row = rm.closest(".song");
        if (row) row.style.opacity = "0.35";
        toast("ลบออกจากคิวแล้ว", "ok");
        await api("/fs/remove", { room: ROOM, clientId, token: adminToken, id: rm.dataset.remove }).catch(() => {
          if (row) row.style.opacity = "";
        });
      }
      if (sk) {
        await api("/fs/skip", { room: ROOM, clientId, token: adminToken, id: sk.dataset.skip });
        toast("ข้ามแล้ว", "ok");
      }
    } catch (err) {
      if (requeue) requeue.disabled = false;
      if (err.name !== "AbortError") toast(err.message, "err");
    }
  });

  // ---------------------------------------------------------------- //
  // Automatically show the guide whenever the page opens.
  // ---------------------------------------------------------------- //
  const guide = $("#guide");
  guide.open = true;

  // ---------------------------------------------------------------- //
  // Host screen and admin controls.
  // ---------------------------------------------------------------- //
  // Make the room-name control expandable only when the name is truncated.
  const roomSw = $("#roomSw");
  const moreBtn = $("#guestMoreBtn"), moreMenu = $("#guestMoreMenu");
  moreBtn?.addEventListener("click", (event) => {
    event.stopPropagation();
    const open = moreMenu.classList.contains("hidden");
    window.FakUI.setOpen(moreMenu, open);
    moreBtn.setAttribute("aria-expanded", String(open));
  });
  function updateRoomBtn() {
    const lbl = $("#roomNameLbl");
    const btn = $("#roomBtn");
    if (!lbl || !btn) return;
    const truncated = lbl.scrollWidth > lbl.clientWidth + 1;
    btn.classList.toggle("plain", !truncated);
    if (!truncated) {
      window.FakUI.setOpen($("#roomMenu"), false);
      roomSw.classList.remove("open");
    }
  }
  $("#roomBtn").addEventListener("click", (e) => {
    e.stopPropagation();
    const btn = $("#roomBtn");
    if (btn.classList.contains("plain")) return;   // A fully visible name is not interactive.
    const menu = $("#roomMenu");
    const open = menu.classList.contains("hidden");
    window.FakUI.setOpen(menu, open);
    roomSw.classList.toggle("open", open);
  });
  window.addEventListener("resize", updateRoomBtn);
  document.addEventListener("click", (e) => {
    if (moreMenu && !moreMenu.contains(e.target) && e.target !== moreBtn && !moreBtn?.contains(e.target)) {
      window.FakUI.setOpen(moreMenu, false);
      moreBtn?.setAttribute("aria-expanded", "false");
    }
    if (roomSw && !roomSw.contains(e.target)) {
      window.FakUI.setOpen($("#roomMenu"), false);
      roomSw.classList.remove("open");
    }
  });

  const guideTabs = [$("#guideSearchTab"), $("#guideLinkTab")];
  const guidePanels = [$("#guideSearchPanel"), $("#guideLinkPanel")];
  guideTabs.forEach((tab, index) => tab?.addEventListener("click", () => {
    guideTabs.forEach((button, i) => {
      const active = i === index;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-selected", String(active));
      guidePanels[i].hidden = !active;
    });
  }));

  $("#hostBtn").onclick = () => window.open("/host/" + encodeURIComponent(ROOM), "_blank");
  $("#btnLeaveRoom").onclick = () => { location.href = "/"; };

  function setAdmin(token) {
    const wasAdmin = !!adminToken;
    adminToken = token || "";
    if (!adminToken) stopAdminPresence();
    adminRulesDirty = false;
    adminDirtyRuleFields.clear();
    store.set("fs.admin." + ROOM, adminToken);
    if (wasAdmin && !adminToken) {
      if (adminSettingsDialog?.open) closeAdminDialog(adminSettingsDialog);
      ++adminRecommendationRequest;
      adminRecommendationSeed = null;
      adminRecommendationAccepting = null;
      adminRecommendations = [];
      drawAdminRecommendations();
      $("#adminRecommendationsStatus").textContent = "";
      $("#adminRefreshRecommendations").disabled = false;
      // On admin exit, clear search results and input so guest rules, including queue limits, apply normally.
      const res = $("#results");
      if (res) res.innerHTML = "";
      const qEl = $("#q");
      if (qEl) qEl.value = "";
    }
    $("#adminBar").classList.toggle("hidden", !adminToken);
    $("#adminBtn").classList.toggle("on", !!adminToken);
    render();
  }
  function stopAdminPresence(notifyServer = true) {
    const token = adminPresenceToken;
    if (notifyServer && token && ROOM) {
      const body = JSON.stringify({ room: ROOM, token, pageId: roomPageId });
      let sent = false;
      try { sent = navigator.sendBeacon?.("/fs/admin/leave", new Blob([body], { type: "application/json" })); } catch (_) {}
      if (!sent) {
        fetch("/fs/admin/leave", {
          method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true
        }).catch(() => {});
      }
    }
    if (adminPresenceSource) adminPresenceSource.close();
    adminPresenceSource = null;
    adminPresenceToken = "";
  }
  function cleanAdminName(value) {
    return String(value || "").replace(/[\x00-\x1f\x7f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 32) || "ผู้ดูแล";
  }
  async function adminDeviceLabel() {
    const ua = navigator.userAgent || "";
    if (/iPhone|iPod/i.test(ua)) return "iPhone";
    if (/iPad/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) return "iPad";
    if (/Android/i.test(ua)) {
      try {
        const hints = await navigator.userAgentData?.getHighEntropyValues?.(["model"]);
        if (hints?.model) return "Android · " + String(hints.model).slice(0, 32);
      } catch (_) {}
      return /Mobile/i.test(ua) ? "Android มือถือ" : "Android แท็บเล็ต";
    }
    if (/Windows/i.test(ua)) return "Windows PC";
    if (/Macintosh|Mac OS X/i.test(ua)) return "Mac";
    if (/Linux/i.test(ua)) return "Linux PC";
    return "อุปกรณ์อื่น";
  }
  async function startAdminPresence() {
    if (!adminToken || !ROOM || closed) return;
    const sessionToken = adminToken;
    if (adminPresenceSource && adminPresenceToken === sessionToken) return;
    if (adminPresenceSource) stopAdminPresence();
    const name = cleanAdminName(adminNameInput?.value || store.get(adminNameKey));
    store.set(adminNameKey, name);
    const device = await adminDeviceLabel();
    if (closed || adminToken !== sessionToken) return;
    const params = new URLSearchParams({ role: "admin", room: ROOM, token: sessionToken, pageId: roomPageId, name, device });
    const source = new EventSource("/fs/events?" + params);
    adminPresenceSource = source;
    adminPresenceToken = sessionToken;
    source.addEventListener("closed", () => {
      if (adminPresenceSource === source) stopAdminPresence();
    });
    source.onerror = () => {
      if (source.readyState === EventSource.CLOSED && adminPresenceSource === source) stopAdminPresence();
    };
  }
  $("#adminBtn").onclick = () => {
    if (adminToken) {
      const details = $("#adminBar").closest("details");
      if (details && !details.open) details.querySelector("summary").click();
      return $("#adminBar").scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
    const form = $("#adminForm");
    const open = form.classList.contains("hidden");
    window.FakUI.setOpen(form, open);
    if (open) $("#adminPw").focus();
  };
  $("#adminForm").onsubmit = async (e) => {
    e.preventDefault();
    const pw = $("#adminPw").value;
    if (!pw) return;
    const adminName = cleanAdminName(adminNameInput?.value);
    try {
      const { token } = await api("/fs/admin/login", { room: ROOM, password: pw });
      if (adminNameInput) adminNameInput.value = adminName === "ผู้ดูแล" ? "" : adminName;
      store.set(adminNameKey, adminName);
      setAdmin(token);
      startAdminPresence();
      const details = $("#adminBar").closest("details");
      if (details && !details.open) details.querySelector("summary").click();
      window.FakUI.setOpen($("#adminForm"), false);
      $("#adminPw").value = "";
      toast("เป็นผู้ดูแลห้องนี้แล้ว", "ok");
    } catch (err) {
      toast(err.message, "err");
      $("#adminPw").select();
    }
  };
  $("#adminOut").onclick = async () => {
    const token = adminToken;
    try {
      await api("/fs/admin/logout", { room: ROOM, token });
      stopAdminPresence(false);
      setAdmin("");
      toast("ออกจากโหมดผู้ดูแลแล้ว", "ok");
    } catch (error) {
      stopAdminPresence();
      setAdmin("");
      toast(error.message, "err");
    }
  };

  $("#adminAccept").addEventListener("click", async () => {
    if (!S || !adminToken) return;
    const on = S.accepting === false;
    if (!on && !await window.FakUI.confirm(window.t("หยุดรับเพลงชั่วคราว? (คิวเดิมยังอยู่)"))) return;
    try {
      await api("/fs/host/accepting", { room: ROOM, token: adminToken, on });
      toast(on ? "เปิดรับเพลงแล้ว" : "หยุดรับเพลงแล้ว", "ok");
    } catch (err) {
      toast(err.message, "err");
    }
  });

  // Fallback page for an already joined room that has closed.
  // ---------------------------------------------------------------- //
  function showClosed(reason, entering = false) {
    if (closed) return;
    closed = true;
    clearTimeout(reconnectTimer);
    if (es) {
      try { es.close(); } catch (_) {}
      es = null;
    }
    S = null;
    for (const old of activeToasts) dismissToast(old);
    if (reason !== "room_full" && reason !== "connection" && reason !== "kicked") setAdmin("");
    $("#guest").classList.add("hidden");
    $("#adminBtn").classList.add("hidden");
    window.FakUI.setOpen($("#adminForm"), false);
    $("#hostBtn").classList.add("hidden");
    $("#landing").classList.remove("hidden");
    const roomName = entering ? `"${ROOM}"` : ROOM;
    let msg = entering ? "ถูกปิดแล้ว สร้างห้องใหม่ด้วยชื่อห้องเดิมได้เลย" : "ถูกปิดแล้ว";
    if (reason === "admin") msg = "ถูกผู้ดูแลปิดแล้ว";
    else if (reason === "timeout") msg = "ปิดแล้ว (จอใหญ่ไม่อยู่นานเกิน 5 นาที)";
    else if (reason === "kicked") msg = "ถูกเตะออกจากห้องแล้ว กรุณาสแกน QR ใหม่เพื่อเข้าร่วมอีกครั้ง";
    $("#landingMsg").textContent = reason === "room_full"
      ? `${window.t("ห้องเต็มแล้ว กรุณาลองใหม่ภายหลัง")} · ${ROOM}`
      : reason === "connection"
      ? window.t("เชื่อมต่อห้องไม่ได้ กรุณาลองใหม่")
      : reason === "missing"
      ? `${window.t("ไม่มีห้อง")} "${ROOM}" ${window.t("ลองเช็กชื่อห้องอีกที")}`
      : reason === "kicked"
      ? window.t(msg)
      : `${window.t("ห้อง")} ${roomName} ${window.t(msg)}`;
    document.title = "FakSong";
  }

  // ---------------------------------------------------------------- //
  // Live updates (SSE).
  // ---------------------------------------------------------------- //
  let es = null;
  let reconnectTimer = null;
  let guestPollBusy = false;
  let guestNameSyncPending = false;
  async function fetchRoomState(join = false) {
    const params = new URLSearchParams({ ...roomIdentity(), ...(join ? { join: "1" } : {}) });
    const response = await fetch("/fs/room?" + params, { cache: "no-store" });
    if (!join && response.status === 409) {
      const { code } = await response.clone().json().catch(() => ({}));
      if (code === "session_expired" && !closed) return fetchRoomState(true);
      if (code === "session_replaced") {
        showClosed("connection");
      }
    }
    return response;
  }
  function applyGuestState(state) {
    if (closed || !state) return;
    if (state.admin === false && adminToken) setAdmin("");
    if (S && state.seq < S.seq) return;
    if (S && state.seq === S.seq) {
      const guestList = Array.isArray(state.guestList) ? state.guestList : S.guestList;
      const presenceChanged = state.guests !== S.guests || state.adminsOnline !== S.adminsOnline ||
        (guestList && JSON.stringify(guestList) !== JSON.stringify(S.guestList || []));
      if (!presenceChanged) return;
      if (state.guests != null) S.guests = state.guests;
      if (state.adminsOnline != null) S.adminsOnline = state.adminsOnline;
      if (Array.isArray(state.guestList)) S.guestList = state.guestList;
      $("#guests").textContent = S.guests ? `${S.guests} ${window.t("ออนไลน์")}` : "";
      if (Array.isArray(state.guestList)) renderGuestKickList();
      return;
    }
    S = state;
    if (S.closed) return showClosed(S.closed);
    render();
  }
  async function pollGuestState() {
    if (closed || guestPollBusy || !ROOM) return;
    guestPollBusy = true;
    try {
      const response = await fetchRoomState();
      if (closed) return;
      if (await showRoomEnd(response)) return;
      if (response.ok) applyGuestState(await response.json());
    } catch (_) {
      // Keep the live connection when the fallback request fails.
    } finally {
      guestPollBusy = false;
      if (guestNameSyncPending) {
        guestNameSyncPending = false;
        pollGuestState();
      }
    }
  }
  window.addEventListener("faksong:guest-name", () => {
    if (!S || closed) return;
    if (guestPollBusy) guestNameSyncPending = true;
    else pollGuestState();
  });
  setInterval(pollGuestState, 6000);

  async function showRoomEnd(r, entering = false) {
    if (r.status === 403) {
      const data = await r.json().catch(() => ({}));
      if (data.code === "kicked") {
        showClosed("kicked", entering);
        return true;
      }
    }
    if (r.status === 409 && (await r.json().catch(() => ({}))).code === "room_full") {
      showClosed("room_full", entering);
      return true;
    }
    if (r.status !== 404 && r.status !== 410) return false;
    const reason = r.status === 404 ? "missing" : (await r.json().catch(() => ({}))).reason;
    showClosed(reason, entering);
    return true;
  }

  function connect() {
    const source = new EventSource(
      "/fs/events?" + new URLSearchParams({ role: "guest", ...roomIdentity() })
    );
    es = source;
    source.addEventListener("state", (e) => {
      if (closed || es !== source) return;
      applyGuestState(JSON.parse(e.data));
    });
    source.addEventListener("closed", (e) => {
      if (closed || es !== source) return;
      showClosed(JSON.parse(e.data).reason);
    });
    source.onerror = async () => {
      if (es !== source) return;
      source.close();
      es = null;
      if (closed) return;
      try {
        const r = await fetchRoomState();
        if (closed) return;
        if (await showRoomEnd(r)) return;
      } catch (_) {}
      if (closed) return;
      clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(connect, 2500);
    };
  }

  async function enterRoom() {
    if (!ROOM) return location.replace("/");
    await prepareRoomSession();
    $("#roomNameLbl").textContent = ROOM;
    $("#roomFullName").textContent = ROOM;
    let initialState = null;
    try {
      const r = await fetchRoomState(true);
      if (await showRoomEnd(r, true)) return;
      if (!r.ok) return showClosed("connection", true);
      initialState = await r.json();
    } catch (_) { return showClosed("connection", true); }
    store.set("fs.lastRoom", ROOM);
    document.title = "FakSong";
    $("#guest").classList.remove("hidden");
    $("#hostBtn").classList.remove("hidden");
    $("#adminBtn").classList.remove("hidden");
    if (!guestName && !guestAnonymous) setTimeout(openGuestNameDialog, 120);
    setAdmin(adminToken);
    if (adminToken) {
      try {
        const chk = await fetch(
          "/fs/admin/check?room=" + encodeURIComponent(ROOM) + "&token=" + encodeURIComponent(adminToken)
        );
        if (await showRoomEnd(chk, true)) return;
        if (chk.status === 401) {
          setAdmin("");
          toast("สิทธิ์ผู้ดูแลหมดอายุ กรุณาเข้าสู่ระบบอีกครั้ง", "err");
        } else if (chk.ok) startAdminPresence();
      } catch (_) {}
    }
    if (!closed) {
      if (initialState) applyGuestState(initialState);
      connect();
    }
  }

  enterRoom();
})();
