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

  const segs = location.pathname.split("/").filter(Boolean);
  const roomIdx = segs.indexOf("r");
  const ROOM = decodeURIComponent(roomIdx >= 0 && segs[roomIdx + 1] ? segs[roomIdx + 1] : "");
  let S = null;
  let adminToken = store.get("fs.admin." + ROOM) || "";
  let closed = false;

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

  async function api(path, body) {
    const opts = body
      ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
      : {};
    const r = await fetch(path, opts);
    const j = await r.json().catch(() => ({}));
    if (r.status === 410) {
      showClosed(j.reason);
      throw new Error(j.error || "ห้องถูกปิดแล้ว");
    }
    if (!r.ok) {
      const msg = j.error || "เกิดข้อผิดพลาด";
      if ((r.status === 401 || (r.status === 403 && msg.includes("เฉพาะ"))) && adminToken) {
        // This device previously had admin access; report when the host changes the password or reopens the room.
        setAdmin("");
        toast("สิทธิ์ผู้ดูแลหมดอายุ", "err");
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
      return await api("/fs/add", { room: ROOM, clientId, token: adminToken, ...payload, allowDuplicate });
    } catch (error) {
      if (!error.data?.duplicate || allowDuplicate) throw error;
      const match = error.data.match || {};
      const confirmed = await window.FakUI.confirm(
        `${window.t("พบเพลงซ้ำ")}: ${match.title || window.t("เพลงนี้")} · ${window.t(match.where || "อยู่ในคิว")} · ${window.t("ต้องการเพิ่มซ้ำหรือไม่?")}`,
        { title: window.t("พบเพลงซ้ำ"), okText: window.t("เพิ่มซ้ำ"), cancelText: window.t("ยกเลิก") },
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
        <div class="sub">${it.mine ? '<span class="by">ของคุณ</span><span class="sep"></span>' : ""}${esc(it.author)}${it.duration != null ? '<span class="sep"></span>' + fmt(it.duration) : ""}</div></div>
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
    if (remoteVolume) remoteVolume.disabled = !S.now;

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
    }
    if (seekLabel) seekLabel.textContent = dur ? `${fmt(capped)} / ${fmt(dur)}` : fmt(capped);
  }
  setInterval(tick, 1000);
  $("#adminVolume")?.addEventListener("input", (e) => {
    const value = Number(e.currentTarget.value);
    $("#adminVolumeLabel").textContent = value + "%";
    e.currentTarget.style.setProperty("--remote-level", value + "%");
  });
  $("#adminVolume")?.addEventListener("change", (e) => cmd({ action: "set_volume", value: Number(e.currentTarget.value) }).catch((err) => toast(err.message, "err")));
  $("#adminSeek")?.addEventListener("input", (e) => {
    const dur = Number(S?.playback?.dur || S?.now?.duration || 0), value = Number(e.currentTarget.value) / 10;
    e.currentTarget.style.setProperty("--remote-level", (Number(e.currentTarget.value) / Number(e.currentTarget.max) * 100) + "%");
    $("#adminSeekLabel").textContent = `${fmt(value)} / ${fmt(dur)}`;
  });
  $("#adminSeek")?.addEventListener("change", (e) => cmd({ action: "seek", value: Number(e.currentTarget.value) / 10 }).catch((err) => toast(err.message, "err")));

  document.body.addEventListener("click", async (e) => {
    const rm = e.target.closest("[data-remove]"), sk = e.target.closest("[data-skip]");
    const mv = e.target.closest("[data-move]"), c = e.target.closest("[data-cmd]"), ad = e.target.closest("[data-admin]");
    const requeue = e.target.closest("[data-requeue]");
    try {
      if (requeue) {
        requeue.disabled = true;
        await addSong({ videoId: requeue.dataset.requeue, title: requeue.dataset.title, author: requeue.dataset.author,
          duration: requeue.dataset.duration, thumb: requeue.dataset.thumb });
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
    if (roomSw && !roomSw.contains(e.target)) {
      window.FakUI.setOpen($("#roomMenu"), false);
      roomSw.classList.remove("open");
    }
  });

  $("#hostBtn").onclick = () => window.open("/host/" + encodeURIComponent(ROOM), "_blank");
  $("#btnLeaveRoom").onclick = () => { location.href = "/"; };

  function setAdmin(token) {
    const wasAdmin = !!adminToken;
    adminToken = token || "";
    store.set("fs.admin." + ROOM, adminToken);
    if (wasAdmin && !adminToken) {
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
  $("#adminBtn").onclick = () => {
    if (adminToken) return $("#adminBar").scrollIntoView({ behavior: "smooth" });
    const form = $("#adminForm");
    const open = form.classList.contains("hidden");
    window.FakUI.setOpen(form, open);
    if (open) $("#adminPw").focus();
  };
  $("#adminForm").onsubmit = async (e) => {
    e.preventDefault();
    const pw = $("#adminPw").value;
    if (!pw) return;
    try {
      const { token } = await api("/fs/admin/login", { room: ROOM, password: pw });
      setAdmin(token);
      window.FakUI.setOpen($("#adminForm"), false);
      $("#adminPw").value = "";
      toast("เป็นผู้ดูแลห้องนี้แล้ว", "ok");
    } catch (err) {
      toast(err.message, "err");
      $("#adminPw").select();
    }
  };
  $("#adminOut").onclick = () => {
    setAdmin("");
    toast("ออกจากโหมดผู้ดูแลแล้ว", "ok");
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

  // Fallback page for an invalid room name or a closed room.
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
    setAdmin("");
    $("#guest").classList.add("hidden");
    $("#adminBtn").classList.add("hidden");
    window.FakUI.setOpen($("#adminForm"), false);
    $("#hostBtn").classList.add("hidden");
    $("#landing").classList.remove("hidden");
    const roomName = entering ? `"${ROOM}"` : ROOM;
    let msg = entering ? "ถูกปิดแล้ว สร้างห้องใหม่ด้วยชื่อห้องเดิมได้เลย" : "ถูกปิดแล้ว";
    if (reason === "admin") msg = "ถูกผู้ดูแลปิดแล้ว";
    else if (reason === "timeout") msg = "ปิดแล้ว (จอใหญ่ไม่อยู่นานเกิน 5 นาที)";
    $("#landingMsg").textContent = reason === "missing"
      ? `${window.t("ไม่มีห้อง")} "${ROOM}" ${window.t("ลองเช็กชื่อห้องอีกที")}`
      : `${window.t("ห้อง")} ${roomName} ${window.t(msg)}`;
    $("#joinKey").value = entering ? ROOM : "";
    document.title = "FakSong";
  }

  $("#joinForm").onsubmit = (e) => {
    e.preventDefault();
    const k = ($("#joinKey").value || "").trim().slice(0, 40);
    if (k) location.href = "/r/" + encodeURIComponent(k);
  };

  // ---------------------------------------------------------------- //
  // Live updates (SSE).
  // ---------------------------------------------------------------- //
  let es = null;
  let reconnectTimer = null;

  async function showRoomEnd(r, entering = false) {
    if (r.status !== 404 && r.status !== 410) return false;
    const reason = r.status === 404 ? "missing" : (await r.json().catch(() => ({}))).reason;
    showClosed(reason, entering);
    return true;
  }

  function connect() {
    const source = new EventSource(
      "/fs/events?role=guest&room=" + encodeURIComponent(ROOM) + "&clientId=" + encodeURIComponent(clientId)
    );
    es = source;
    source.addEventListener("state", (e) => {
      if (closed || es !== source) return;
      S = JSON.parse(e.data);
      if (S.closed) return showClosed(S.closed);
      render();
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
        const r = await fetch("/fs/room?room=" + encodeURIComponent(ROOM));
        if (await showRoomEnd(r)) return;
      } catch (_) {}
      if (closed) return;
      clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(connect, 2500);
    };
  }

  async function enterRoom() {
    if (!ROOM) return location.replace("/");
    $("#roomNameLbl").textContent = ROOM;
    $("#roomFullName").textContent = ROOM;
    try {
      const r = await fetch("/fs/room?room=" + encodeURIComponent(ROOM));
      if (await showRoomEnd(r, true)) return;
    } catch (_) {}
    store.set("fs.lastRoom", ROOM);
    document.title = "FakSong";
    $("#guest").classList.remove("hidden");
    $("#hostBtn").classList.remove("hidden");
    $("#adminBtn").classList.remove("hidden");
    setAdmin(adminToken);
    if (adminToken) {
      try {
        const chk = await fetch(
          "/fs/admin/check?room=" + encodeURIComponent(ROOM) + "&token=" + encodeURIComponent(adminToken)
        );
        if (await showRoomEnd(chk, true)) return;
        if (!chk.ok) {
          setAdmin("");
          toast("สิทธิ์ผู้ดูแลหมดอายุ", "err");
        }
      } catch (_) {}
    }
    if (!closed) connect();
  }

  enterRoom();
})();
