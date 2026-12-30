
/* FakSong — host screen: YouTube player on the left and live queue on the right. */
(function () {
  const $ = (s) => document.querySelector(s);
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (_) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (_) {} },
    del(k) { try { localStorage.removeItem(k); } catch (_) {} },
  };

  const segs = location.pathname.split("/").filter(Boolean);
  const hostIdx = segs.indexOf("host");
  const pathKey = decodeURIComponent(hostIdx >= 0 && segs[hostIdx + 1] ? segs[hostIdx + 1] : "");
  let ROOM = pathKey;
  let token = store.get("fs.hostToken." + ROOM) || "";
  let joinInviteUrl = "";
  let S = null, es = null, closed = false, started = false;
  let guestKickPage = 0;
  const hostDirtyRuleFields = new Set();
  let playedHistorySignature = null;
  let hostSessionEstablished = false;
  let volume = parseInt(store.get("fs.vol") || "100", 10);
  if (!Number.isFinite(volume)) volume = 100;
  volume = Math.max(0, Math.min(100, volume));
  let muted = store.get("fs.muted") === "1";
  // Start with lyrics on for new rooms/devices; keep a visitor's explicit choice.
  let lyricsEnabled = store.get("fs.lyrics." + ROOM) !== "0";
  let fullscreenLyricsScale = Math.max(70, Math.min(200, Number(store.get("fs.lyricsScale")) || 100));
  let normalLyricsScale = Math.max(70, Math.min(200, Number(store.get("fs.lyricsNormalScale")) || 100));
  let lyricsTrackId = null, lyricsRequestForId = null, lyricsData = null, lyricsCreditFor = null;
  let lyricsRetryTimer = null, lyricsRetryCount = 0;
  let lyricsAlternatives = null, lyricsAlternativesTrackId = null, lyricsSourcesRequestForId = null;
  let lyricsSourcesPending = 0;
  let lyricsUpgradeTimer = null, lyricsUpgradeAttempts = 0, lyricsSourceChosenManually = false;
  let lyricsRenderedLineKey = null;
  let lyricsMarquees = [], lyricsMarqueeObserver = null, lyricsMarqueeFrame = 0, lyricsMarqueeTiming = null;
  let lyricsSyncToastTimer = null;
  let fullscreenAutoLyrics = false;
  let playbackSpeed = Number(store.get("fs.speed") || "1");
  if (![0.5, 0.75, 1, 1.25, 1.5, 2].includes(playbackSpeed)) playbackSpeed = 1;
  let speedDropdown = null;
  let qrHidden = false;
  let displayRevision = null, applyingDisplay = false, displaySaveTimer = null, pendingDisplay = {};
  function publishDisplay(changes) {
    if (!started || applyingDisplay) return;
    Object.assign(pendingDisplay, changes);
    clearTimeout(displaySaveTimer);
    displaySaveTimer = setTimeout(() => {
      const displaySettings = pendingDisplay;
      pendingDisplay = {};
      post("/fs/host/settings", { displaySettings }, true).catch(() => {});
    }, 250);
  }
  function syncDisplay() {
    if (!started || !S) return;
    if (!S.displaySettings) return;
    if (displayRevision === S.displayRevision) return;
    displayRevision = S.displayRevision;
    const d = S.displaySettings;
    applyingDisplay = true;
    try {
      if (d.normalScale != null) applyNormalLyricsScale(d.normalScale);
      if (d.fullscreenScale != null) applyFullscreenLyricsScale(d.fullscreenScale);
      if (d.lyricsEnabled != null && d.lyricsEnabled !== lyricsEnabled) {
        fullscreenAutoLyrics = false;
        setLyricsEnabled(d.lyricsEnabled);
      }
      if (d.speed != null) setPlaybackSpeed(d.speed);
      if (d.volume != null) setVolume(d.volume, true);
      if (d.muted != null && d.muted !== muted) toggleMute();
      if (d.qrHidden != null && d.qrHidden !== qrHidden) {
        document.querySelectorAll("#idle, .join-card").forEach((surface) => setQrVisibility(surface, d.qrHidden));
      }
    } finally { applyingDisplay = false; }
  }
  $("#volumeRange").value = String(volume);
  $("#volumeRange").style.setProperty("--volume-level", volume + "%");
  $("#volumeLabel").textContent = volume + "%";
  let lastNowId = null, lastCmdSeq = null;

  const joinUrl = () => joinInviteUrl;
  const cleanName = (v) => (v || "").trim().slice(0, 40);

  function esc(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function fmt(sec) {
    if (sec == null) return "สด";
    sec = Math.max(0, Math.round(sec || 0));
    return Math.floor(sec / 60) + ":" + String(sec % 60).padStart(2, "0");
  }

  const playerClock = $("#playerClock");
  const clockFormatter = new Intl.DateTimeFormat(undefined, {
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  });
  function updatePlayerClock() {
    if (!playerClock) return;
    const now = new Date();
    playerClock.textContent = clockFormatter.format(now);
    playerClock.dateTime = now.toISOString();
    setTimeout(updatePlayerClock, 1000 - now.getMilliseconds());
  }
  updatePlayerClock();

  const playerLocation = $("#playerLocation");
  const playerLocationRow = $("#playerLocationRow");
  const locationCacheKey = "fs.hostLocation.v1";
  let currentLocationCellKey = null;
  let activeLocationLookup = null;
  let lastLocationUpdateAt = 0;
  let hasResolvedLocation = false;
  function showPlayerLocation(label) {
    if (!playerLocation || !label) return;
    playerLocation.textContent = label;
    playerLocation.hidden = false;
    if (playerLocationRow) playerLocationRow.hidden = false;
  }
  function locationLabel(result) {
    const city = result.city || result.locality;
    return [...new Set([city, result.principalSubdivision, result.countryName].filter(Boolean))]
      .join(", ").slice(0, 72);
  }
  async function resolvePlayerLocation(latitude, longitude, cellKey) {
    if (activeLocationLookup?.key === cellKey) return;
    if (activeLocationLookup) activeLocationLookup.controller.abort();

    const cached = store.get(locationCacheKey);
    if (cached) {
      try {
        const entry = JSON.parse(cached);
        if (entry.key === cellKey && Date.now() - entry.savedAt < 6 * 60 * 60 * 1000 && entry.label) {
          showPlayerLocation(entry.label);
          hasResolvedLocation = true;
          return;
        }
      } catch (_) {}
    }

    const params = new URLSearchParams({
      latitude: latitude.toFixed(2),
      longitude: longitude.toFixed(2),
      localityLanguage: "th",
    });
    const controller = new AbortController();
    activeLocationLookup = { key: cellKey, controller };
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch("https://api.bigdatacloud.net/data/reverse-geocode-client?" + params, {
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });
      if (!response.ok) throw new Error("Location lookup failed");
      const result = await response.json();
      const label = locationLabel(result.address || result);
      if (!label) throw new Error("No readable location returned");
      if (currentLocationCellKey !== cellKey) return;
      showPlayerLocation(label);
      hasResolvedLocation = true;
      store.set(locationCacheKey, JSON.stringify({ key: cellKey, label, savedAt: Date.now() }));
    } catch (_) {
      if (currentLocationCellKey === cellKey && !hasResolvedLocation) showPlayerLocation("ไม่พบชื่อพื้นที่");
    } finally {
      clearTimeout(timeout);
      if (activeLocationLookup?.controller === controller) activeLocationLookup = null;
    }
  }
  function loadPlayerLocation() {
    if (!playerLocation) return;
    if (!navigator.geolocation) {
      showPlayerLocation("ตำแหน่งไม่พร้อมใช้งาน");
      return;
    }
    showPlayerLocation("กำลังค้นหาตำแหน่ง…");
    const watchId = navigator.geolocation.watchPosition(({ coords }) => {
      const latitude = Math.round(coords.latitude * 100) / 100;
      const longitude = Math.round(coords.longitude * 100) / 100;
      const cellKey = latitude.toFixed(2) + "," + longitude.toFixed(2);
      if (cellKey === currentLocationCellKey && Date.now() - lastLocationUpdateAt < 60_000) return;
      currentLocationCellKey = cellKey;
      lastLocationUpdateAt = Date.now();
      resolvePlayerLocation(latitude, longitude, cellKey);
    }, (error) => {
      if (error.code === 1) showPlayerLocation("อนุญาตตำแหน่งเพื่อแสดงพื้นที่");
      else if (!hasResolvedLocation) showPlayerLocation("กำลังรอตำแหน่งจากอุปกรณ์…");
    }, { enableHighAccuracy: false, maximumAge: 30_000, timeout: 20_000 });
    window.addEventListener("pagehide", () => navigator.geolocation.clearWatch(watchId), { once: true });
  }
  loadPlayerLocation();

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
    t.classList.add("dismiss");
    t.addEventListener("transitionend", (e) => {
      if (e.propertyName === "opacity") t.remove();
    }, { once: true });
    setTimeout(() => t.remove(), 700);
  }

  async function copyText(value) {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
        return true;
      }
    } catch (_) {}
    const field = document.createElement("textarea");
    field.value = value;
    field.setAttribute("readonly", "");
    field.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0";
    document.body.appendChild(field);
    field.select();
    let copied = false;
    try { copied = document.execCommand("copy"); } catch (_) {}
    field.remove();
    return copied;
  }

  $("#copyJoinLink").title = window.t("คัดลอกลิงก์เชิญ");
  $("#copyJoinLink").addEventListener("click", async () => {
    const url = joinInviteUrl;
    if (!url || qrHidden) return;
    const copied = await copyText(url);
    toast(window.t(copied ? "คัดลอกลิงก์แล้ว" : "คัดลอกลิงก์ไม่สำเร็จ"), copied ? "ok" : "err");
  });

  function compactJoinUrl(value) {
    try {
      const invite = new URL(value);
      return `${invite.host}${invite.pathname} · ${window.t("รหัสเชิญซ่อนอยู่")}`;
    } catch (_) {
      return window.t("ลิงก์เชิญสำหรับสแกน QR");
    }
  }

  function updateJoinInvite(value) {
    if (!value) return;
    joinInviteUrl = value;
    const qr = "/fs/qr.svg?data=" + encodeURIComponent(value);
    $("#qrBig").src = qr;
    $("#qrSmall").src = qr;
    const urlBig = $("#urlBig");
    if (urlBig) urlBig.textContent = compactJoinUrl(value);
    const urlSmall = $("#urlSmall");
    if (urlSmall) urlSmall.textContent = compactJoinUrl(value);
    $("#copyJoinLink").setAttribute("aria-label", window.t("คัดลอกลิงก์เชิญ"));
  }

  $("#rotateInviteBtn").addEventListener("click", async () => {
    const confirmed = await window.FakUI.confirm(
      window.t("ลิงก์เชิญเก่าจะใช้เข้าห้องไม่ได้ ผู้ฟังที่อยู่ในห้องแล้วจะยังใช้งานต่อได้"),
      {
        title: window.t("รีรหัสเชิญ?"),
        okText: window.t("รีรหัสเชิญ"),
        cancelText: window.t("ยกเลิก"),
        danger: true,
      },
    );
    if (!confirmed) return;

    const button = $("#rotateInviteBtn");
    button.disabled = true;
    try {
      const result = await post("/fs/host/rotate-invite", null, true);
      if (!result.joinUrl) throw new Error("สร้างลิงก์เชิญใหม่ไม่สำเร็จ");
      updateJoinInvite(result.joinUrl);
      toast("รหัสเชิญเปลี่ยนแล้ว QR ใหม่จะแสดงบนจอ", "ok");
    } catch (error) {
      toast(error.message, "err");
    } finally {
      button.disabled = false;
    }
  });

  function toast(msg, kind, duration = 2800, action = null) {
    for (const old of activeToasts) dismissToast(old);
    const k = kind === "ok" ? "ok" : kind === "err" ? "err" : "info";
    const t = document.createElement("div");
    t.className = "toast " + k;
    t.innerHTML = TIC[k] + "<span></span>";
    t.lastChild.textContent = window.t(msg);
    if (k === "err") {
      const copyButton = document.createElement("button");
      copyButton.className = "toast-copy";
      copyButton.type = "button";
      copyButton.title = window.t("คัดลอก error");
      copyButton.setAttribute("aria-label", window.t("คัดลอก error"));
      copyButton.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/></svg>';
      copyButton.addEventListener("click", async (event) => {
        event.stopPropagation();
        const copied = await copyText(t.querySelector("span")?.textContent || "");
        toast(copied ? "คัดลอก error แล้ว" : "คัดลอกไม่สำเร็จ", copied ? "ok" : "info");
      });
      t.appendChild(copyButton);
    }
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
    t._kill = setTimeout(() => dismissToast(t), duration);
  }

  function gateError(msg) { $("#gateErr").textContent = window.t(msg || ""); }

  async function post(path, body, quiet) {
    const sessionToken = token;
    const r = await fetch(path, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(Object.assign({ room: ROOM, token: sessionToken }, body || {})),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      // A 404 can mean this API endpoint is missing on an older deployment;
      // only the session check/SSE can confirm that the room itself is gone.
      const sessionGone = started && [401, 410].includes(r.status);
      if (sessionGone) handleHostSessionStatus(r.status, j.reason, sessionToken).catch(() => {});
      if (!quiet && !sessionGone && sessionToken === token) toast(j.error || "เกิดข้อผิดพลาด", "err");
      const error = new Error(j.error || "เกิดข้อผิดพลาด");
      error.data = j;
      throw error;
    }
    return j;
  }
  const report = (body) => post("/fs/host/pos", body, true).catch(() => {});

  $("#pwKey").value = ROOM;
  function updateGateLink() {
    const key = cleanName($("#pwKey").value);
    $("#gateLinkPreview").classList.toggle("hidden", !key);
    $("#gateUrl").textContent = key ? location.origin + "/r/" + encodeURIComponent(key) : "";
  }
  $("#pwKey").addEventListener("input", updateGateLink);
  updateGateLink();
  function paintQrToggle(button, hidden) {
    button.setAttribute("aria-label", hidden ? "แสดง QR และลิงก์ (Shift+H)" : "ซ่อน QR และลิงก์ (Shift+H)");
    button.title = hidden ? "แสดง QR และลิงก์ (Shift+H)" : "ซ่อน QR และลิงก์ (Shift+H)";
    button.innerHTML = hidden
      ? '<svg viewBox="0 0 24 24"><path d="M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8"/><path d="M9.9 5.2A10.7 10.7 0 0 1 12 5c6.5 0 10 7 10 7a16 16 0 0 1-3.1 3.8M6.2 6.2C3.5 8 2 12 2 12s3.5 7 10 7c1 0 2-.2 2.8-.5"/></svg>'
      : '<svg viewBox="0 0 24 24"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  }
  function setQrVisibility(surface, hidden) {
    qrHidden = hidden;
    publishDisplay({ qrHidden });
    surface.classList.toggle("qr-hidden", hidden);
    surface.querySelectorAll(".qr-link").forEach((item) => {
      if (hidden) item.setAttribute("aria-hidden", "true");
      else item.removeAttribute("aria-hidden");
      if (item instanceof HTMLButtonElement) item.disabled = hidden;
    });
    const button = surface.querySelector(".qr-toggle");
    if (button) paintQrToggle(button, hidden);
  }
  document.querySelectorAll(".qr-toggle").forEach((button) => {
    button.addEventListener("click", () => {
      const surface = button.closest("#idle, .join-card");
      const hidden = !surface.classList.contains("qr-hidden");
      document.querySelectorAll("#idle, .join-card").forEach((item) => setQrVisibility(item, hidden));
    });
  });

  const roomSettingInputs = [$("#votePercent"), $("#songLimit"), $("#guestLimit"), $("#autoplayEnabled")];
  async function loadRoomSettings(key) {
    if (!key) return;
    try {
      const params = new URLSearchParams({ room: key });
      if (key === ROOM && token) params.set("token", token);
      const r = await fetch("/fs/room?" + params);
      if (!r.ok) return;
      const roomState = await r.json();
      if ($("#pwKey").value.trim() !== key) return;
      if ($("#votePercent").dataset.edited !== "true") {
        $("#votePercent").value = String(roomState.votePercent || 50);
      }
      if ($("#songLimit").dataset.edited !== "true") {
        $("#songLimit").value = String(roomState.songLimit || 3);
      }
      if ($("#guestLimit").dataset.edited !== "true") {
        $("#guestLimit").value = String(roomState.guestLimit ?? 0);
      }
      if ($("#autoplayEnabled").dataset.edited !== "true") {
        $("#autoplayEnabled").checked = roomState.autoplayEnabled !== false;
      }
    } catch (_) {}
  }
  $("#pwKey").addEventListener("change", () => {
    roomSettingInputs.forEach((input) => { input.dataset.edited = "false"; });
    $("#votePercent").value = "50";
    $("#songLimit").value = "3";
    $("#guestLimit").value = "0";
    $("#autoplayEnabled").checked = true;
    loadRoomSettings(cleanName($("#pwKey").value));
  });
  $("#votePercent").addEventListener("input", (e) => { e.currentTarget.dataset.edited = "true"; });
  $("#songLimit").addEventListener("input", (e) => { e.currentTarget.dataset.edited = "true"; });
  $("#guestLimit").addEventListener("input", (e) => { e.currentTarget.dataset.edited = "true"; });
  $("#autoplayEnabled").addEventListener("change", (e) => { e.currentTarget.dataset.edited = "true"; });
  document.querySelectorAll(".gate-step").forEach((button) => {
    button.addEventListener("click", () => {
      const input = $("#" + button.dataset.stepId);
      if (!input) return;
      const min = Number(input.min), max = Number(input.max), delta = Number(button.dataset.delta);
      const value = Number(input.value || min);
      input.value = String(Math.max(min, Math.min(max, value + delta)));
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  });
  loadRoomSettings(ROOM);

  function openGate(msg) {
    window.FakUI.setOpen($("#startOv"), true);
    if (msg) gateError(msg);
  }

  async function claim(force) {
    gateError("");
    $("#gateTakeover").classList.add("hidden");
    const key = cleanName($("#pwKey").value);
    await loadRoomSettings(key);
    const password = $("#pw").value;
    const votePercent = Number($("#votePercent").value);
    const songLimit = Number($("#songLimit").value);
    const guestLimit = Number($("#guestLimit").value);
    const autoplay = $("#autoplayEnabled").checked;
    if (!key) return gateError("ใส่ชื่อห้องก่อน");
    if (!password) return gateError("ใส่รหัสห้องก่อน (ถ้าเป็นห้องใหม่ ตั้งเองได้เลย)");
    if (!Number.isInteger(votePercent) || votePercent < 1 || votePercent > 100) {
      $("#votePercent").focus();
      return gateError("ตั้งเปอร์เซ็นต์โหวตเป็นจำนวนเต็ม 1-100");
    }
    if (!Number.isInteger(songLimit) || songLimit < 1 || songLimit > 10) {
      $("#songLimit").focus();
      return gateError("จำกัดเพลงต่อคนได้ตั้งแต่ 1-10 เพลง");
    }
    if (!$("#guestLimit").value || !Number.isInteger(guestLimit) || guestLimit < 0 || guestLimit > 1000) {
      $("#guestLimit").focus();
      return gateError("จำนวนผู้เข้าร่วมต้องเป็นจำนวนเต็ม 0-1000");
    }
    try {
      const r = await fetch("/fs/host/claim", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ room: key, password, force, votePercent, songLimit, guestLimit, autoplay }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) {
        if (r.status === 409) {
          $("#gateTakeover").classList.remove("hidden");
          $("#gateTakeover").scrollIntoView({ block:"nearest", behavior:matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
          return;
        }
        return gateError(j.error || "ยึดห้องไม่สำเร็จ");
      }
      token = j.token;
      joinInviteUrl = j.joinUrl || "";
      if (j.votePercent) $("#votePercent").value = String(j.votePercent);
      if (j.songLimit) $("#songLimit").value = String(j.songLimit);
      $("#guestLimit").value = String(j.guestLimit ?? 0);
      $("#autoplayEnabled").checked = j.autoplay !== false;
      roomSettingInputs.forEach((input) => { input.dataset.edited = "false"; });
      store.set("fs.hostToken." + j.room, token);
      if (j.room !== ROOM) return (location.href = "/host/" + encodeURIComponent(j.room));
      lastCmdSeq = j.cmdSeq ?? null;
      closed = false;
      hostSessionEstablished = true;
      $("#startLabel").textContent = window.t("เปิดห้อง");
      $("#gateTakeover").classList.add("hidden");
      $("#gateErr").textContent = "";
      if (j.created) toast("เปิดห้องแล้ว อย่าลืมรหัสห้องที่ตั้งไว้นะ", "ok");
      window.FakUI.setOpen($("#startOv"), false);
      start();
    } catch (e) {
      gateError(e.message);
    }
  }

  $("#gateForm").onsubmit = (e) => { e.preventDefault(); claim(false); };
  $("#takeBtn").onclick = (e) => { e.preventDefault(); claim(true); };

  async function verifySession() {
    const sessionToken = token;
    try {
      const r = await fetch("/fs/host/check?room=" + encodeURIComponent(ROOM) + "&token=" + encodeURIComponent(sessionToken));
      const j = await r.json().catch(() => ({}));
      if (token !== sessionToken) return;
      if (r.ok) {
        lastCmdSeq = j.cmdSeq ?? null;
        joinInviteUrl = j.joinUrl || "";
        hostSessionEstablished = true;
        window.FakUI.setOpen($("#startOv"), false);
        return start();
      }
      if ([401, 404, 410].includes(r.status)) {
        return handleHostSessionStatus(r.status, j.reason, sessionToken);
      }
    } catch (_) {}
    if (token !== sessionToken) return;
    token = "";
    store.del("fs.hostToken." + ROOM);
    openGate("เซสชันหมดอายุ  ใส่รหัสห้องอีกครั้ง");
  }

  let esFallback = false;
  let reconnectTimer = null;
  let sessionCheckRunning = false;

  function scheduleReconnect(delay) {
    clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(connect, delay);
  }

  async function checkHostSession() {
    if (sessionCheckRunning || closed || !started) return;
    sessionCheckRunning = true;
    const sessionToken = token;
    try {
      const r = await fetch(
        "/fs/host/check?room=" + encodeURIComponent(ROOM) + "&token=" + encodeURIComponent(sessionToken)
      );
      if ([401, 404, 410].includes(r.status)) {
        const j = await r.json().catch(() => ({}));
        await handleHostSessionStatus(r.status, j.reason, sessionToken);
      }
    } catch (_) {
    } finally {
      sessionCheckRunning = false;
    }
  }

  async function handleHostSessionStatus(status, reason, sessionToken) {
    if (closed || token !== sessionToken) return;
    if (status === 401 && hostSessionEstablished) {
      try {
        const r = await fetch("/fs/room?" + new URLSearchParams({ room: ROOM, token: sessionToken }));
        if (r.status === 404 || r.status === 410) {
          const j = await r.json().catch(() => ({}));
          status = r.status;
          reason = j.reason;
        }
      } catch (_) {}
    }
    if (closed || token !== sessionToken) return;
    if (status === 404 || status === 410) {
      showClosed(status === 404 ? "missing" : reason);
    } else if (status === 401) {
      if (hostSessionEstablished) showTakeover();
      else showSessionExpired();
    }
  }

  let lastAppliedSeq = -1, hostPollBusy = false;
  let knownAdminSessionIds = null, initialAdminCount = null, knownAdminDepartureIds = null;
  function announceAdminChanges(state) {
    const count = Math.max(0, Number(state.adminsOnline) || 0);
    const notices = [];
    if (!Array.isArray(state.adminSessions)) {
      if (initialAdminCount === null) initialAdminCount = count;
    } else {
      const sessions = new Map(state.adminSessions.filter((item) => item?.id).map((item) => [item.id, item]));
      let joined = [];
      if (knownAdminSessionIds === null) {
        if (initialAdminCount !== null && sessions.size > initialAdminCount) {
          joined = [...sessions.values()]
            .sort((a, b) => Number(b.joinedAt || 0) - Number(a.joinedAt || 0))
            .slice(0, sessions.size - initialAdminCount);
        }
      } else {
        joined = [...sessions.values()].filter((item) => !knownAdminSessionIds.has(item.id));
      }
      knownAdminSessionIds = new Set(sessions.keys());
      initialAdminCount = sessions.size;
      notices.push(...joined.map((item) => ({
        at: Number(item.joinedAt || 0),
        text: `${item.name || window.t("ผู้ดูแล")} · ${item.device || "อุปกรณ์"} ${window.t("เข้าร่วมเป็นผู้ดูแล")}`,
      })));
    }
    if (Array.isArray(state.adminEvents)) {
      const departures = state.adminEvents.filter((item) => item?.id && item.type === "leave");
      if (knownAdminDepartureIds === null) {
        knownAdminDepartureIds = new Set(departures.map((item) => item.id));
      } else {
        const newDepartures = departures.filter((item) => !knownAdminDepartureIds.has(item.id));
        knownAdminDepartureIds = new Set(departures.map((item) => item.id));
        notices.push(...newDepartures.map((item) => ({
          at: Number(item.at || 0),
          text: `${item.name || window.t("ผู้ดูแล")} · ${item.device || "อุปกรณ์"} ${window.t("ออกจากโหมดผู้ดูแล")}`,
        })));
      }
    }
    if (notices.length) {
      notices.sort((a, b) => a.at - b.at);
      toast(notices.map((item) => item.text).join(" · "), "info", 6500);
    }
  }
  function applyHostState(state) {
    if (closed || !started || !state) return;
    if (state.closed) return showClosed(state.closed);
    if (state.seq < lastAppliedSeq) return;
    if (state.seq === lastAppliedSeq) return;
    announceAdminChanges(state);
    lastAppliedSeq = state.seq;
    S = state;
    if (playbackIntent && (playbackIntent.id !== S.now?.id ||
        playbackIntent.revision <= S.playback.revision)) {
      playbackIntent = null;
    }
    syncDisplay();
    window.FakSetSummaryDisplay?.(S.summaryDisplay === true, S.summaryPage);
    handleCmd();
    render();
    syncPlayer();
  }
  async function pollHostState() {
    if (!started || closed || !token || hostPollBusy) return;
    hostPollBusy = true;
    const sessionToken = token;
    try {
      const params = new URLSearchParams({ room: ROOM, token: sessionToken });
      // Use the existing endpoints so a newer page also works with older servers.
      const check = await fetch("/fs/host/check?" + params, { cache: "no-store" });
      if (closed || token !== sessionToken) return;
      if (!check.ok) {
        const detail = await check.json().catch(() => null);
        if ([401, 404, 410].includes(check.status)) {
          handleHostSessionStatus(check.status, detail?.reason, sessionToken);
        }
        return;
      }
      const checked = await check.json().catch(() => null);
      if (checked?.joinUrl && checked.joinUrl !== joinInviteUrl) updateJoinInvite(checked.joinUrl);
      const response = await fetch("/fs/room?" + new URLSearchParams({ room: ROOM, token: sessionToken }), { cache: "no-store" });
      const state = await response.json().catch(() => null);
      if (closed || token !== sessionToken) return;
      if (response.ok) applyHostState(state);
      else if ([404, 410].includes(response.status)) {
        handleHostSessionStatus(response.status, state?.reason, sessionToken);
      }
    } catch (_) {
      // EventSource can still deliver updates while polling is unavailable.
    } finally { hostPollBusy = false; }
  }
  setInterval(pollHostState, 4000);

  function connect() {
    const url = "/fs/events?role=host&room=" + encodeURIComponent(ROOM) +
      (esFallback && token ? "&token=" + encodeURIComponent(token) : "");
    const source = new EventSource(url);
    es = source;
    source.addEventListener("state", (e) => {
      if (closed || es !== source) return;
      applyHostState(JSON.parse(e.data));
    });
    source.addEventListener("closed", (e) => {
      if (closed || es !== source) return;
      showClosed(JSON.parse(e.data).reason);
    });
    source.onerror = () => {
      if (es !== source) return;
      source.close();
      es = null;
      if (closed) return;
      if (!esFallback && token) {
        esFallback = true;
        scheduleReconnect(300);
      } else {
        scheduleReconnect(2500);
      }
      checkHostSession();
    };
    fetch("/fs/room?" + new URLSearchParams({ room: ROOM, token }))
      .then(async (r) => {
        const s = await r.json().catch(() => null);
        if (closed || es !== source) return;
        if (r.status === 404 || r.status === 410) {
          return showClosed(r.status === 404 ? "missing" : s?.reason);
        }
        if (r.ok && s && !S) {
          if (s.closed) return showClosed(s.closed);
          S = s;
          render();
          syncPlayer();
        }
      })
      .catch(() => {});
  }

  function returnToGate(msg, roomClosed) {
    closed = true;
    started = false;
    clearTimeout(reconnectTimer);
    if (es) { try { es.close(); } catch (_) {} }
    es = null;
    token = "";
    store.del("fs.hostToken." + ROOM);
    try { if (playerReady && player && player.stopVideo) player.stopVideo(); } catch (_) {}
    restorePauseSound();
    try { if (player && player.destroy) player.destroy(); } catch (_) {}
    const plainFrame = document.querySelector("#stage iframe.plain");
    if (plainFrame) plainFrame.remove();
    const tapBtn = document.querySelector("#stage .tapplay");
    if (tapBtn) tapBtn.remove();
    player = null; playerReady = false; currentItemId = null;
    playbackIntent = null;
    resetPlaybackTracking();
    S = null;
    $("#queue").innerHTML = "";
    $("#qcount").textContent = "";
    $("#nowTitle").textContent = window.t("ยังไม่มีเพลง");
    $("#prog").style.width = "0";
    $("#pos").textContent = "0:00";
    $("#dur").textContent = "0:00";
    $("#banner").classList.add("hidden");
    ["#qrBig", "#qrSmall"].forEach((sel) => {
      const el = $(sel);
      if (el) { el.removeAttribute("src"); el.hidden = true; }
    });
    ["#urlBig", "#urlSmall", "#keyBig", "#keySmall", "#guestCount"].forEach((sel) => {
      const el = $(sel);
      if (el) el.textContent = "";
    });
    window.FakUI.setOpen($("#startOv"), true);
    $("#pwKey").value = ROOM || cleanName($("#pwKey").value);
    updateGateLink();
    $("#pw").value = "";
    gateError(msg);
    $("#startLabel").textContent = window.t(roomClosed ? "เปิดห้องใหม่" : "เปิดห้อง");
    $("#gateTakeover").classList.add("hidden");
    document.title = "FakSong";
    $("#pw").focus();
  }

  function showClosed(reason) {
    if (closed) return;
    let msg = "ห้องนี้ถูกปิดแล้ว";
    if (reason === "timeout") msg = "ห้องนี้หมดอายุแล้ว เปิดห้องใหม่ด้วยชื่อเดิมได้เลย";
    else if (reason === "missing") msg = "";
    returnToGate(msg, true);
  }
  function showSessionExpired() {
    returnToGate("เซสชันหมดอายุ  ใส่รหัสห้องอีกครั้ง", false);
  }
  function showTakeover() {
    returnToGate("", false);
    const dialog = $("#takeoverOv");
    if (!dialog.open) dialog.showModal();
    $("#takeoverOk").focus();
  }
  const takeoverDialog = $("#takeoverOv");
  const closeTakeover = () => window.FakUI.closeDialog(takeoverDialog);
  $("#takeoverOk").addEventListener("click", closeTakeover);
  takeoverDialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    closeTakeover();
  });
  takeoverDialog.addEventListener("click", (event) => { if (event.target === takeoverDialog) closeTakeover(); });

  function songRow(it, extra, num) {
    return `<div class="song queue-song-layout">
      ${num !== undefined && num !== "" ? `<div class="num">${num}</div>` : ""}
      <img src="${esc(it.thumb)}" alt="" loading="lazy">
      <div class="meta"><div class="title">${esc(it.title)}</div>
        <div class="queue-song-details"><div class="sub">${esc(it.author)}${it.duration != null ? '<span class="sep"></span>' + fmt(it.duration) : ""}${it.byName ? '<span class="sep"></span>' + window.t("ขอโดย") + " " + esc(it.byName) : ""}</div>${extra || ""}</div></div>
    </div>`;
  }

  function renderAutoplayNote() {
    const note = $("#autoplayNote");
    if (!note) return;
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

  let recommendationSeed = null, recommendationRequest = 0;
  let recommendationItems = [];
  function drawRecommendations() {
    const track = $("#recommendationsTrack");
    track.innerHTML = recommendationItems.map((it, i) => `
      <article class="recommend-card">
        <div class="recommend-art"><img src="${esc(it.thumb || "")}" alt="" loading="lazy">
          <div class="recommend-actions">
            <button type="button" data-recommend="${i}" data-action="play" aria-label="${esc(window.t("เล่นทันที"))}" title="${esc(window.t("เล่นทันที"))}"><svg class="ic" aria-hidden="true"><use href="#i-play"></use></svg></button>
            <button type="button" data-recommend="${i}" data-action="queue" aria-label="${esc(window.t("เพิ่มเข้าคิว"))}" title="${esc(window.t("เพิ่มเข้าคิว"))}" ${S?.accepting === false ? "disabled" : ""}><svg class="ic" aria-hidden="true"><use href="#i-plus"></use></svg></button>
          </div>
        </div>
        <div class="recommend-title" title="${esc(it.title)}">${esc(it.title)}</div>
        <div class="recommend-author">${esc(it.author || "")}${it.duration ? " · " + fmt(it.duration) : ""}</div>
      </article>`).join("");
  }

  async function loadRecommendations() {
    const request = ++recommendationRequest;
    const status = $("#recommendationsStatus");
    const refresh = $("#refreshRecommendations");
    status.textContent = window.t("กำลังหาเพลงแนะนำ…");
    refresh.disabled = true;
    try {
      const params = new URLSearchParams({ room: ROOM, token });
      const response = await fetch("/fs/recommendations?" + params);
      if (!response.ok) throw new Error("recommendations");
      const data = await response.json();
      if (request !== recommendationRequest || closed) return;
      recommendationItems = Array.isArray(data.results) ? data.results : [];
      drawRecommendations();
      $("#recommendationsTrack").scrollLeft = 0;
      status.textContent = recommendationItems.length ? "" : window.t("ยังไม่พบเพลงแนะนำ ลองเปลี่ยนชุดอีกครั้ง");
    } catch (_) {
      if (request === recommendationRequest) status.textContent = window.t("โหลดเพลงแนะนำไม่สำเร็จ ลองเปลี่ยนชุดอีกครั้ง");
    } finally {
      if (request === recommendationRequest) refresh.disabled = false;
    }
  }
  $("#refreshRecommendations").onclick = loadRecommendations;
  $("#recommendationsTrack").addEventListener("click", async (event) => {
    const button = event.target.closest("[data-recommend]");
    if (!button) return;
    const item = recommendationItems[Number(button.dataset.recommend)];
    if (!item) return;
    const play = button.dataset.action === "play";
    const buttons = button.closest(".recommend-actions").querySelectorAll("button");
    buttons.forEach((b) => b.disabled = true);
    try {
      await post(play ? "/fs/host/play-recommendation" : "/fs/add", item, true);
      recommendationItems = recommendationItems.filter((entry) => entry.videoId !== item.videoId);
      drawRecommendations();
      toast(play ? "เริ่มเล่นเพลงแล้ว" : "เพิ่มเพลงเข้าคิวแล้ว", "ok");
    } catch (err) {
      buttons.forEach((b) => b.disabled = false);
      toast(err.message, "err");
    }
  });

  function renderPlayedHistory() {
    const list = $("#playedHistory");
    if (!list) return;
    const history = Array.isArray(S.played) ? S.played : [];
    const signature = JSON.stringify([
      document.documentElement.lang,
      S.accepting !== false,
      history.map((it) => [it.videoId, it.title, it.author, it.byName, it.playedAt, it.thumb, it.duration]),
    ]);
    if (signature === playedHistorySignature) return;
    const scrollTop = list.scrollTop;
    list.innerHTML = history.length
      ? history.map((it) => {
          const playedAt = it.playedAt ? new Date(it.playedAt * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
          return `<article class="played-item"><img class="played-cover" src="${esc(it.thumb || "")}" alt="" loading="lazy"><div class="played-meta"><span class="played-title">${esc(it.title)}</span><span class="played-sub">${esc(it.author || "")}${it.byName ? '<span class="sep"></span>' + window.t("ขอโดย") + " " + esc(it.byName) : ""}${playedAt ? `<span class="sep"></span>${esc(playedAt)}` : ""}</span></div><button class="history-requeue" data-requeue="${esc(it.videoId)}" data-title="${esc(it.title)}" data-author="${esc(it.author)}" data-duration="${esc(it.duration ?? "")}" data-thumb="${esc(it.thumb)}" ${S.accepting === false ? "disabled" : ""}>${window.t("เพิ่มไปยังคิว")}</button></article>`;
        }).join("")
      : `<p class="played-empty">${window.t("ยังไม่มีประวัติเพลง")}</p>`;
    list.scrollTop = Math.min(scrollTop, Math.max(0, list.scrollHeight - list.clientHeight));
    playedHistorySignature = signature;
  }

  function render() {
    if (!S) return;
    syncHostRuleInputs();
    if (S.lastSkip && S.lastSkip.at > lastSkipSeen) {
      lastSkipSeen = S.lastSkip.at;
      if (Date.now() - skipToastAt > 3000) toast("ไม่สามารถเล่นวีดีโอได้", "err");
    }

    const now = S.now;
    $("#idle").classList.toggle("hidden", !!now);
    $("#nowTitle").innerHTML = now ? esc(now.title) : window.t("ยังไม่มีเพลง");
    document.title = "FakSong";
    updateLyricsTrack(now);

    renderPlayButton();
    $("#cPlay").disabled = !now;
    $("#cPrevious").disabled = !S.played?.length;
    $("#cPrevious").title = window.t("เพลงก่อนหน้า") + " (P)";
    $("#cSkip").disabled = !now;
    $("#cRestart").disabled = !now;
    const accL = $("#cAcceptLabel");
    const acceptingPaused = S.accepting === false;
    if (accL) accL.textContent = window.t(acceptingPaused ? "เปิดรับเพลง" : "หยุดรับเพลง");
    $("#cAccept").setAttribute("aria-pressed", String(acceptingPaused));
    $("#cAccept").title = window.t(acceptingPaused ? "เปิดรับเพลง" : "หยุดรับเพลง");

    $("#guestCount").textContent = String(S.guests || 0);
    renderGuestKickList();
    $("#adminCount").textContent = String(S.adminsOnline || 0);
    $("#onlineCount").setAttribute("aria-label", (S.guests || 0) + " " + window.t("ออนไลน์") + " · " + window.t("ผู้ดูแลออนไลน์") + " " + (S.adminsOnline || 0));
    $(".online-admin-count").title = window.t("ผู้ดูแลออนไลน์");
    $("#qcount").textContent = S.queue.length ? S.queue.length + " " + window.t("เพลง") : "";
    $("#queue").innerHTML = S.queue.length
      ? S.queue.map((it, i) =>
          songRow(
            it,
            `<div class="tools">
              <button data-move="up" data-id="${esc(it.id)}" ${i === 0 ? "disabled" : ""} aria-label="${window.t("ขึ้น")}" title="${window.t("ขึ้น")}"><svg class="ic"><use href="#i-up"></use></svg><span>${window.t("ขึ้น")}</span></button>
              <button data-move="down" data-id="${esc(it.id)}" ${i === S.queue.length - 1 ? "disabled" : ""} aria-label="${window.t("ลง")}" title="${window.t("ลง")}"><svg class="ic"><use href="#i-down"></use></svg><span>${window.t("ลง")}</span></button>
              <button class="rm" data-remove="${esc(it.id)}" aria-label="${window.t("ลบ")}" title="${window.t("ลบ")}"><svg class="ic"><use href="#i-trash"></use></svg><span>${window.t("ลบ")}</span></button>
            </div>`,
            i + 1
          )).join("")
      : '<div class="empty muted">คิวว่าง</div>';
    renderAutoplayNote();
    const seed = S.now?.videoId || S.played?.[0]?.videoId || "";
    if (recommendationSeed !== seed) {
      recommendationSeed = seed;
      recommendationItems = [];
      drawRecommendations();
      loadRecommendations();
    }
    renderPlayedHistory();

    if (now && now.id !== lastNowId) {
      lastNowId = now.id;
      banner("กำลังเล่น", now.title || "");
    }

    if (window.translatePage) window.translatePage();
    syncStageToQrFrame();
    tick();
  }

  function renderGuestKickList() {
    const list = $("#hostGuestKickList");
    if (!list) return;
    const guests = Array.isArray(S?.guestList) ? S.guestList : [];
    const pageSize = 8;
    const pageCount = Math.max(1, Math.ceil(guests.length / pageSize));
    guestKickPage = Math.min(guestKickPage, pageCount - 1);
    const total = $("#hostGuestKickCount");
    if (total) total.textContent = `${window.t("ผู้ฟังทั้งหมด")}: ${guests.length} ${window.t("คน")}`;
    const pageGuests = guests.slice(guestKickPage * pageSize, (guestKickPage + 1) * pageSize);
    list.innerHTML = pageGuests.length ? pageGuests.map((guest, index) => `
      <div class="guest-kick-row" role="listitem">
        <span class="guest-kick-order">${guestKickPage * pageSize + index + 1}.</span>
        <span class="guest-kick-name"><span class="guest-kick-name-text">${esc(guest.name || "ผู้ฟัง")}</span>${guest.isAdmin ? `<span class="guest-kick-admin" title="${window.t("ผู้ดูแล")}" aria-label="${window.t("ผู้ดูแล")}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 8 4.5 4L12 5l4.5 7L21 8l-2 10H5L3 8Z"/><path d="M5 21h14"/></svg></span>` : ""}</span>
        <button class="guest-kick-button" type="button" data-kick-guest="${esc(guest.clientId)}" aria-label="${window.t("เตะออก")} ${esc(guest.name || "ผู้ฟัง")}">${window.t("เตะออก")}</button>
      </div>`).join("") : `<p class="guest-kick-empty">${window.t("ยังไม่มีผู้ฟังออนไลน์")}</p>`;
    const pagination = $("#hostGuestKickPagination");
    if (pagination) {
      pagination.hidden = pageCount <= 1;
      pagination.querySelector("[data-kick-page='-1']").disabled = guestKickPage <= 0;
      pagination.querySelector("[data-kick-page='1']").disabled = guestKickPage >= pageCount - 1;
      $("#hostGuestKickPageLabel").textContent = `${window.t("หน้า")} ${guestKickPage + 1} / ${pageCount}`;
    }
  }

  $("#hostGuestKickPagination").addEventListener("click", (event) => {
    const button = event.target.closest("[data-kick-page]");
    if (!button) return;
    guestKickPage = Math.max(0, guestKickPage + Number(button.dataset.kickPage || 0));
    renderGuestKickList();
  });

  $("#hostGuestKickList").addEventListener("click", async (event) => {
    const button = event.target.closest("[data-kick-guest]");
    if (!button) return;
    const clientId = button.dataset.kickGuest;
    const guest = (S?.guestList || []).find((item) => item.clientId === clientId);
    if (!guest) return;
    const confirmed = await window.FakUI.confirm(
      `${window.t("เตะ")} ${guest.name || window.t("ผู้ฟัง")} ${window.t("ออกจากห้อง? ต้องสแกน QR ใหม่เพื่อเข้าร่วมอีกครั้ง")}`,
      { title: window.t("เตะผู้ฟังออก?"), okText: window.t("เตะออก"), cancelText: window.t("ยกเลิก"), danger: true },
    );
    if (!confirmed) return;
    button.disabled = true;
    try {
      await post("/fs/host/kick-guest", { clientId });
      toast("เตะผู้ฟังออกแล้ว", "ok");
    } catch (error) {
      toast(error.message, "err");
    } finally {
      button.disabled = false;
    }
  });

  function banner(t, b) {
    $("#banner").classList.remove("hidden");
    $("#bT").textContent = window.t(t);
    $("#bB").textContent = b;
    clearTimeout(banner._t);
    banner._t = setTimeout(() => $("#banner").classList.add("hidden"), 5200);
  }

  function updateLyricsButton() {
    updateLyricsSyncControls();
    const syncHint = lyricsEnabled ? " · " + window.t("ปรับซิงก์เนื้อเพลงด้วย") + " Shift+←/→ (1s)" : "";
    const button = $("#lyricsToggle");
    if (button) {
      button.setAttribute("aria-pressed", String(lyricsEnabled));
      button.classList.toggle("is-on", lyricsEnabled);
      button.title = window.t(lyricsEnabled ? "ปิดเนื้อเพลง" : "เปิดเนื้อเพลง") + " (Shift+L)" + syncHint;
    }
    const fullscreenButton = $("#fullscreenLyricsToggle");
    if (fullscreenButton) {
      fullscreenButton.setAttribute("aria-pressed", String(lyricsEnabled));
      fullscreenButton.setAttribute("aria-label", window.t(lyricsEnabled ? "ปิดเนื้อเพลง" : "เปิดเนื้อเพลง"));
      fullscreenButton.title = window.t(lyricsEnabled ? "ปิดเนื้อเพลง" : "เปิดเนื้อเพลง") + " (Shift+L)" + syncHint;
    }
  }

  function lyricsOffset() {
    const videoId = S?.now?.videoId;
    if (!videoId) return 0;
    const value = Number(store.get("fs.lyricsOffset." + videoId));
    return Number.isFinite(value) ? Math.max(-120, Math.min(120, value)) : 0;
  }

  function updateLyricsSyncControls() {
    const offset = lyricsOffset();
    document.querySelectorAll("[data-open-lyrics-sync]").forEach((button) => {
      button.hidden = false;
      button.disabled = !S?.now;
    });
    document.querySelectorAll(".lyrics-sync-controls").forEach((controls) => {
      controls.querySelector("[data-enable-lyrics-sync]").hidden = lyricsEnabled || !S?.now;
      controls.querySelector("output").textContent = (offset > 0 ? "+" : "") + offset.toFixed(1) + "s";
      controls.querySelectorAll("[data-lyrics-sync], [data-lyrics-reset]").forEach((button) => {
        button.disabled = !lyricsEnabled || !lyricsData || (button.hasAttribute("data-lyrics-reset") && offset === 0);
      });
    });
  }
  const lyricsSyncDialog = $(".lyrics-sync-dialog");
  lyricsSyncDialog.querySelector("[data-enable-lyrics-sync]").onclick = () => {
    fullscreenAutoLyrics = false;
    setLyricsEnabled(true);
  };
  document.querySelectorAll("[data-open-lyrics-sync]").forEach((button) => {
    button.addEventListener("click", () => {
      updateLyricsSyncControls();
      const song = $(".lyrics-sync-song");
      song.hidden = !S?.now;
      if (S?.now) {
        song.querySelector("img").src = S.now.thumb || "";
        song.querySelector("strong").textContent = S.now.title || "";
        song.querySelector("span").textContent = S.now.author || "";
      }
      if (!lyricsSyncDialog.open) lyricsSyncDialog.showModal();
    });
  });
  const closeLyricsSync = () => window.FakUI.closeDialog(lyricsSyncDialog);
  document.querySelectorAll("[data-close-lyrics-sync]").forEach((button) => button.addEventListener("click", closeLyricsSync));
  lyricsSyncDialog.addEventListener("cancel", (event) => { event.preventDefault(); closeLyricsSync(); });
  lyricsSyncDialog.addEventListener("click", (event) => {
    if (event.target === lyricsSyncDialog) closeLyricsSync();
  });
  document.querySelectorAll(".lyrics-sync-controls").forEach((controls) => controls.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    if (button.hasAttribute("data-lyrics-reset")) adjustLyricsOffset(-lyricsOffset());
    else if (button.dataset.lyricsSync) adjustLyricsOffset(Number(button.dataset.lyricsSync));
  }));

  function adjustLyricsOffset(delta) {
    const videoId = S?.now?.videoId;
    if (!videoId || !lyricsEnabled || !lyricsData) return;
    const next = Math.round(Math.max(-120, Math.min(120, lyricsOffset() + delta)) * 10) / 10;
    store.set("fs.lyricsOffset." + videoId, String(next));
    publishLyricsOptions();
    updateLyricsSyncControls();
    renderLyricsAt(currentPosition());
    clearTimeout(lyricsSyncToastTimer);
    lyricsSyncToastTimer = setTimeout(() => {
      const sign = next > 0 ? "+" : "";
      toast(window.t("ปรับซิงก์เนื้อเพลงแล้ว") + " " + sign + next.toFixed(1) + "s", "info");
    }, 350);
  }

  function selectLyricsSource(key) {
    if (lyricsTrackId !== lyricsAlternativesTrackId) return;
    const candidate = lyricsAlternatives?.find((item) => lyricsSourceKey(item) === key);
    if (!candidate) return;
    lyricsSourceChosenManually = true;
    clearTimeout(lyricsUpgradeTimer);
    lyricsUpgradeTimer = null;
    lyricsData = candidate;
    lyricsCreditFor = null;
    resetLyricsPresentation();
    closeLyricsSourceMenu();
    renderLyricsAt(currentPosition());
    publishLyricsOptions();
    toast(window.t("เปลี่ยนแหล่งเนื้อเพลงแล้ว"));
  }
  function publishLyricsOptions() {
    if (!started || !S?.now || lyricsAlternativesTrackId !== S.now.id || !lyricsAlternatives) return;
    post("/fs/host/lyrics-options", {
      trackId: S.now.id,
      items: lyricsAlternatives.map((item) => ({ key: lyricsSourceKey(item), label: item.source || "Lyrics" })),
      selected: lyricsSourceKey(lyricsData), offset: lyricsOffset()
    }, true).catch(() => {});
  }

  function clearLyricsRetry() {
    clearTimeout(lyricsRetryTimer);
    lyricsRetryTimer = null;
    lyricsRetryCount = 0;
    if (!lyricsData && lyricsRequestForId === lyricsTrackId) {
      lyricsRequestForId = null;
      renderLyricsAt(currentPosition());
    }
  }

  function scheduleLyricsRetry(track) {
    if (!lyricsEnabled || lyricsTrackId !== track.id || lyricsRetryTimer || lyricsRetryCount >= 8) return false;
    lyricsRetryCount += 1;
    lyricsRequestForId = track.id;
    renderLyricsAt(currentPosition());
    lyricsRetryTimer = setTimeout(() => {
      lyricsRetryTimer = null;
      if (lyricsRequestForId === track.id) lyricsRequestForId = null;
      if (lyricsEnabled && lyricsTrackId === track.id && !lyricsData) requestLyrics(track, true);
    }, 4000);
    return true;
  }

  function updateLyricsTrack(now) {
    updateLyricsSyncControls();
    const id = now?.id || null;
    if (id === lyricsTrackId) return;
    clearLyricsRetry();
    lyricsTrackId = id;
    lyricsData = null;
    updateLyricsSyncControls();
    lyricsCreditFor = null;
    lyricsRequestForId = null;
    lyricsAlternatives = null;
    lyricsAlternativesTrackId = null;
    lyricsSourcesRequestForId = null;
    lyricsSourcesPending = 0;
    clearTimeout(lyricsUpgradeTimer);
    lyricsUpgradeTimer = null;
    lyricsUpgradeAttempts = 0;
    lyricsSourceChosenManually = false;
    closeLyricsSourceMenu();
    resetLyricsPresentation();
    renderLyricsAt(0);
    if (id && lyricsEnabled) requestLyrics(now);
  }

  function resetLyricsPresentation() {
    lyricsRenderedLineKey = null;
    const current = $("#lyricsCurrent");
    if (current) current.textContent = "";
  }

  function lyricsCandidateIsBetter(candidate, current, track) {
    if (!candidate?.lines?.length) return false;
    if (!current?.lines?.length) return true;
    const lineDifference = candidate.lines.length - current.lines.length;
    if (lineDifference) return lineDifference > 0;
    const coverage = (data) => {
      const duration = Number(track?.duration || 0);
      const lastTime = Math.max(0, ...data.lines.map((line) => Number(line.time)).filter(Number.isFinite));
      return duration > 0 ? Math.min(lastTime / duration, 1) : 0;
    };
    if (Math.abs(coverage(candidate) - coverage(current)) >= 0.05) return coverage(candidate) > coverage(current);
    return Number(candidate.quality || 0) > Number(current.quality || 0);
  }

  function scheduleLyricsUpgrade(track) {
    if (!lyricsEnabled || lyricsSourceChosenManually || !lyricsData?.lines?.length ||
        lyricsData.lines.length > 2 || lyricsUpgradeTimer || lyricsUpgradeAttempts >= 6 || lyricsTrackId !== track?.id) return;
    lyricsUpgradeTimer = setTimeout(() => {
      lyricsUpgradeTimer = null;
      if (lyricsTrackId !== track.id || !lyricsEnabled || lyricsSourceChosenManually) return;
      lyricsUpgradeAttempts += 1;
      requestLyrics(track, false, true);
    }, 1800);
  }

  async function requestLyrics(track, silentRetry = false, upgradeOnly = false) {
    if (!track?.id || !lyricsEnabled || lyricsRequestForId === track.id) return;
    lyricsRequestForId = track.id;
    renderLyricsAt(0);
    try {
      const response = await fetch("/fs/lyrics?" + new URLSearchParams({ room: ROOM, token }));
      if (!response.ok) throw new Error("lyrics lookup failed");
      const data = await response.json();
      if (lyricsTrackId !== track.id) return;
      const candidate = Array.isArray(data.lines) && data.lines.length ? data : null;
      if (!upgradeOnly || lyricsCandidateIsBetter(candidate, lyricsData, track)) lyricsData = candidate;
      updateLyricsSyncControls();
      lyricsRequestForId = null;
      if (!lyricsData) resetLyricsPresentation();
      renderLyricsAt(currentPosition());
      if (lyricsData) {
        clearLyricsRetry();
        loadLyricsAlternatives(track.id);
        if (silentRetry && lyricsEnabled) toast("พบเนื้อเพลงแล้ว", "ok");
      } else if (lyricsEnabled) {
        const lookup = data.lookup || {};
        const hasLookupDiagnostics = Boolean(data.lookup && typeof data.lookup === "object");
        const reasonKeys = {
          missing_video: "ไม่มีรหัสวิดีโอให้ค้นหา",
          all_sources_failed: "แหล่งค้นหาไม่ตอบกลับ",
          sources_timed_out: "บางแหล่งไม่ตอบกลับทันเวลา",
          some_sources_failed: "บางแหล่งค้นหาไม่สำเร็จ",
          no_synced_match: "ไม่พบเนื้อเพลงที่ซิงก์กับคลิปนี้",
        };
        const hasPendingProviders = lookup.reason === "sources_timed_out" && Number(lookup.pending) > 0;
        const queries = Array.isArray(lookup.queries) ? lookup.queries.filter(Boolean).slice(0, 3) : [];
        const reasonKey = reasonKeys[lookup.reason] || (hasLookupDiagnostics
          ? "ไม่พบเนื้อเพลงที่ซิงก์กับคลิปนี้"
          : "เซิร์ฟเวอร์ไม่ได้ส่งข้อมูลวินิจฉัยกลับมา");
        const queryKey = lookup.reason === "missing_video"
          ? "ไม่มีคำค้น"
          : hasLookupDiagnostics ? "ไม่มีคำค้น" : "เซิร์ฟเวอร์ไม่ได้ส่งคำค้นกลับมา";
        const queryText = queries.length ? queries.join(" · ") : window.t(queryKey);
        const heading = window.t(hasPendingProviders ? "กำลังรอผลจากแหล่งที่เหลือ" : "ไม่พบเนื้อเพลง");
        const message = `${heading}\n${window.t("เหตุผล")}: ${window.t(reasonKey)}\n${window.t("คำค้น")}: ${queryText}`;
        const retrying = hasPendingProviders && scheduleLyricsRetry(track);
        if (!retrying) clearLyricsRetry();
        if (!silentRetry || !retrying) toast(message, "err", 6500);
      }
    } catch (error) {
      if (error.name !== "AbortError" && lyricsTrackId === track.id && lyricsEnabled && !upgradeOnly) {
        lyricsData = null;
        lyricsRequestForId = null;
        renderLyricsAt(0);
        clearLyricsRetry();
        toast(window.t("หาเนื้อเพลงไม่สำเร็จ"), "err");
      }
    } finally {
      if (lyricsRequestForId === track.id && !lyricsRetryTimer) lyricsRequestForId = null;
      if (lyricsTrackId === track.id && lyricsData?.lines?.length <= 2) scheduleLyricsUpgrade(track);
    }
  }

  function lyricsSourceKey(data) {
    return data?.sourceKey || data?.sourceUrl || data?.source || "lyrics";
  }

  function closeLyricsSourceMenu(restoreFocus = false) {
    const menu = $("#lyricsSourceMenu");
    const toggle = $("#lyricsSourceToggle");
    if (!menu || !toggle) return;
    window.FakUI.setOpen(menu, false);
    toggle.setAttribute("aria-expanded", "false");
    if (restoreFocus) toggle.focus();
  }

  function renderLyricsSourceOptions() {
    const menu = $("#lyricsSourceMenu");
    if (!menu || !lyricsAlternatives) return;
    menu.replaceChildren();
    if (!lyricsAlternatives.length && !lyricsSourcesPending) {
      const empty = document.createElement("div");
      empty.className = "lyrics-source-empty";
      empty.textContent = window.t("ไม่พบแหล่งอื่น");
      menu.append(empty);
    }
    const activeKey = lyricsSourceKey(lyricsData);
    (lyricsAlternatives || []).forEach((candidate) => {
      const option = document.createElement("button");
      option.type = "button";
      option.className = "lyrics-source-option";
      option.setAttribute("role", "option");
      option.setAttribute("aria-selected", String(lyricsSourceKey(candidate) === activeKey));
      option.textContent = candidate.source || "Lyrics";
      option.addEventListener("click", () => selectLyricsSource(lyricsSourceKey(candidate)));
      menu.append(option);
    });
    if (lyricsAlternatives.length === 1 && !lyricsSourcesPending) {
      const empty = document.createElement("div");
      empty.className = "lyrics-source-empty";
      empty.textContent = window.t("ไม่พบแหล่งอื่น");
      menu.append(empty);
    }
    if (lyricsSourcesPending) {
      const loading = document.createElement("div");
      loading.className = "lyrics-source-loading";
      loading.textContent = window.t("กำลังหาแหล่งอื่น…");
      menu.append(loading);
    }
  }

  async function loadLyricsAlternatives(trackId) {
    if (!trackId || (lyricsAlternativesTrackId === trackId && !lyricsSourcesPending) || lyricsSourcesRequestForId === trackId) return;
    lyricsSourcesRequestForId = trackId;
    const menu = $("#lyricsSourceMenu");
    const startedAt = Date.now();
    menu.replaceChildren();
    const loading = document.createElement("div");
    loading.className = "lyrics-source-loading";
    loading.textContent = window.t("กำลังหาแหล่งอื่น…");
    menu.append(loading);
    try {
      while (lyricsTrackId === trackId) {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 9000);
        let data;
        try {
          const response = await fetch("/fs/lyrics?" + new URLSearchParams({ room: ROOM, token, sources: "1" }), { signal: controller.signal });
          if (!response.ok) throw new Error("lyrics sources lookup failed");
          data = await response.json();
        } finally {
          clearTimeout(timeout);
        }
        if (lyricsTrackId !== trackId) return;
        const candidates = Array.isArray(data.candidates) ? data.candidates : [];
        const merged = [];
        const seen = new Set();
        const add = (candidate) => {
          if (!candidate?.lines?.length) return;
          const key = lyricsSourceKey(candidate);
          if (seen.has(key)) return;
          seen.add(key);
          merged.push(candidate);
        };
        // Keep the automatic choice available while slower providers finish.
        add(lyricsData);
        candidates.forEach(add);
        lyricsAlternatives = merged;
        lyricsAlternativesTrackId = trackId;
        lyricsSourcesPending = Math.max(0, Number(data.lookup?.pending) || 0);
        renderLyricsSourceOptions();
        publishLyricsOptions();
        if (!lyricsSourcesPending || Date.now() - startedAt >= 20000) break;
        await new Promise((resolve) => setTimeout(resolve, 900));
      }
    } catch (_) {
      if (lyricsTrackId !== trackId) return;
      lyricsSourcesPending = 0;
      menu.replaceChildren();
      const error = document.createElement("div");
      error.className = "lyrics-source-empty";
      error.textContent = window.t("หาแหล่งอื่นไม่สำเร็จ");
      const retry = document.createElement("button");
      retry.type = "button";
      retry.className = "lyrics-source-option lyrics-source-retry";
      retry.textContent = window.t("ลองอีกครั้ง");
      retry.addEventListener("click", () => loadLyricsAlternatives(trackId));
      menu.append(error, retry);
    } finally {
      if (lyricsSourcesRequestForId === trackId) lyricsSourcesRequestForId = null;
    }
  }

  async function toggleLyricsSourceMenu() {
    const menu = $("#lyricsSourceMenu");
    const toggle = $("#lyricsSourceToggle");
    if (!menu || !toggle || !lyricsData || !S?.now) return;
    const opening = menu.classList.contains("hidden") || menu.classList.contains("ui-closing");
    if (!opening) {
      closeLyricsSourceMenu();
      return;
    }
    window.FakUI.setOpen(menu, true);
    toggle.setAttribute("aria-expanded", "true");
    if (lyricsAlternativesTrackId === lyricsTrackId && !lyricsSourcesPending) renderLyricsSourceOptions();
    else await loadLyricsAlternatives(lyricsTrackId);
  }

  $("#lyricsSourceToggle").addEventListener("click", toggleLyricsSourceMenu);
  $("#lyricsSourceToggle").setAttribute("aria-label", window.t("เปลี่ยนแหล่งเนื้อเพลง"));
  $("#lyricsSourceToggle").title = window.t("เปลี่ยนแหล่งเนื้อเพลง");
  $("#lyricsSourceMenu").setAttribute("aria-label", window.t("เลือกแหล่งเนื้อเพลง"));
  document.addEventListener("pointerdown", (event) => {
    if (!event.target.closest?.("#lyricsSourceControl")) closeLyricsSourceMenu();
  });

  function splitLyricParts(text) {
    const secondary = [];
    const main = String(text || "").replace(/\(([^()]*)\)|（([^（）]*)）/g, (_, latin, fullwidth) => {
      const part = (latin ?? fullwidth).trim();
      if (part) secondary.push(part);
      return " ";
    }).replace(/\s+/g, " ").trim();
    return { main, secondary: secondary.join(" ") };
  }

  function clearLyricsMarquees() {
    lyricsMarqueeObserver?.disconnect();
    if (lyricsMarqueeFrame) cancelAnimationFrame(lyricsMarqueeFrame);
    lyricsMarqueeFrame = 0;
    lyricsMarquees.forEach(({ animation }) => animation?.cancel());
    lyricsMarquees = [];
    lyricsMarqueeTiming = null;
  }

  function syncLyricsMarquees() {
    const playing = S?.playback?.playing !== false;
    for (const item of lyricsMarquees) {
      const animation = item.animation;
      if (!animation) continue;
      if (lyricsMarqueeTiming?.timed) {
        if (animation.playbackRate !== playbackSpeed) animation.playbackRate = playbackSpeed;
        const elapsed = Math.max(0, (lyricsMarqueeTiming.position - lyricsMarqueeTiming.start) * 1000);
        const time = Math.min(item.duration, elapsed);
        if (Math.abs(Number(animation.currentTime || 0) - time) > 250) animation.currentTime = time;
      }
      if (!playing && animation.playState !== "paused") animation.pause();
      else if (playing && animation.playState === "paused") animation.play();
    }
  }

  function measureLyricsMarquees() {
    lyricsMarqueeFrame = 0;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    for (const item of lyricsMarquees) {
      const distance = Math.max(0, item.text.scrollWidth - item.viewport.clientWidth);
      if (distance === item.distance && item.reduced === reduced) continue;
      item.animation?.cancel();
      item.animation = null; item.distance = distance; item.reduced = reduced;
      item.viewport.classList.toggle("lyrics-overflow", distance > 1);
      if (distance <= 1 || reduced || !item.text.animate) continue;
      const timing = lyricsMarqueeTiming;
      const duration = timing?.duration || Math.max(4000, distance / 42 * 1000 + 1400);
      const hold = Math.min(.2, 700 / duration);
      item.duration = duration;
      item.animation = item.text.animate([
        { transform:"translateX(0)", offset:0 },
        { transform:"translateX(0)", offset:hold },
        { transform:`translateX(-${distance}px)`, offset:1 - hold },
        { transform:`translateX(-${distance}px)`, offset:1 }
      ], { duration, easing:"linear", fill:"both" });
    }
    syncLyricsMarquees();
  }

  function scheduleLyricsMarquees() {
    if (!lyricsMarqueeFrame) lyricsMarqueeFrame = requestAnimationFrame(measureLyricsMarquees);
  }

  function setupLyricsMarquees(current) {
    lyricsMarquees = Array.from(current.children, (viewport) => ({
      viewport, text:viewport.firstElementChild, animation:null, distance:-1, duration:0
    })).filter((item) => item.text);
    if (typeof ResizeObserver !== "undefined") {
      lyricsMarqueeObserver ||= new ResizeObserver(scheduleLyricsMarquees);
      lyricsMarqueeObserver.observe(current);
      lyricsMarquees.forEach((item) => lyricsMarqueeObserver.observe(item.text));
    }
    scheduleLyricsMarquees();
  }

  function renderLyricsAt(position) {
    const overlay = $("#lyricsOverlay");
    if (!overlay) return;
    const sourceControl = $("#lyricsSourceControl");
    const active = lyricsEnabled && !!S?.now && (!!lyricsData || lyricsRequestForId === S.now.id);
    overlay.classList.toggle("hidden", !active);
    overlay.setAttribute("aria-hidden", String(!active));
    if (!active) {
      clearLyricsMarquees();
      lyricsRenderedLineKey = null;
      sourceControl.classList.add("hidden");
      closeLyricsSourceMenu();
      return;
    }

    const credit = $("#lyricsCredit");
    const submitterCredit = $("#lyricsSubmitterCredit");
    if (!lyricsData) {
      clearLyricsMarquees();
      lyricsRenderedLineKey = null;
      $("#lyricsCurrent").textContent = lyricsRequestForId ? window.t("กำลังหาเนื้อเพลง…") : "";
      if (lyricsCreditFor) {
        credit.replaceChildren();
        submitterCredit.replaceChildren();
        submitterCredit.hidden = true;
      }
      lyricsCreditFor = null;
      sourceControl.classList.add("hidden");
      return;
    }

    const lines = lyricsData.lines;
    const timed = lines.some((line) => line.time !== null && line.time !== undefined && Number.isFinite(Number(line.time)));
    const lyricPosition = position - lyricsOffset();
    let index = timed ? -1 : 0;
    if (timed) {
      for (let i = 0; i < lines.length; i++) {
        if (Number(lines[i].time) <= lyricPosition) index = i;
        else break;
      }
    }
    const line = index >= 0 ? lines[index] : null;
    const current = $("#lyricsCurrent");
    const lineKey = line ? `${lyricsTrackId}:${index}:${line.text}` : `${lyricsTrackId}:waiting`;
    const start = Number(line?.time);
    const next = Number(lines[index + 1]?.time);
    const hasTiming = timed && line?.time != null && Number.isFinite(start);
    const timing = {
      timed:hasTiming, position:lyricPosition, start,
      duration:hasTiming && lines[index + 1]?.time != null && Number.isFinite(next) && next > start
        ? Math.max(750, (next - start) * 1000) : 0
    };
    if (lineKey !== lyricsRenderedLineKey) {
      clearLyricsMarquees();
      lyricsMarqueeTiming = timing;
      const parts = splitLyricParts(line?.text);
      // Some sources time a parenthetical response as its own line.
      // Keep the preceding main lyric visible while that response is active.
      if (!parts.main && parts.secondary) {
        for (let previous = index - 1; previous >= 0; previous--) {
          const prior = splitLyricParts(lines[previous].text);
          if (prior.main) { parts.main = prior.main; break; }
        }
      }
      current.replaceChildren();
      for (const [className, text] of [["lyrics-main", parts.main], ["lyrics-secondary", parts.secondary]]) {
        if (!text) continue;
        const span = document.createElement("span");
        span.className = className;
        const content = document.createElement("span");
        content.className = "lyrics-marquee-text";
        content.textContent = text;
        span.append(content);
        current.append(span);
      }
      setupLyricsMarquees(current);
      lyricsRenderedLineKey = lineKey;
      if (line?.text && typeof current.animate === "function") {
        current.animate([{ opacity: 0.55 }, { opacity: 1 }], { duration: 150, easing: "ease-out" });
      }
    }
    lyricsMarqueeTiming = timing;
    syncLyricsMarquees();

    if (lyricsCreditFor !== lyricsData) {
      const source = lyricsData.source || "Lyrics";
      const sourceUrl = /^https:\/\//i.test(lyricsData.sourceUrl || "") ? lyricsData.sourceUrl : "https://lrclib.net/";
      credit.href = sourceUrl;
      credit.textContent = source === "Unison" ? "Lyrics from Unison" : window.t("เนื้อเพลงจาก") + " " + source;
      submitterCredit.replaceChildren();
      submitterCredit.hidden = !lyricsData.submitter;
      if (lyricsData.submitter) {
        submitterCredit.append(document.createTextNode(" · "));
        const submitterUrl = /^https:\/\//i.test(lyricsData.submitterUrl || "") ? lyricsData.submitterUrl : "";
        if (submitterUrl) {
          const link = document.createElement("a");
          link.href = submitterUrl;
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          link.textContent = lyricsData.submitter;
          submitterCredit.append(link);
        } else {
          submitterCredit.append(document.createTextNode(lyricsData.submitter));
        }
      }
      lyricsCreditFor = lyricsData;
    }
    sourceControl.classList.remove("hidden");
  }

  function setLyricsEnabled(enabled, announce = false) {
    lyricsEnabled = !!enabled;
    publishDisplay({ lyricsEnabled });
    if (!lyricsEnabled) clearLyricsRetry();
    store.set("fs.lyrics." + ROOM, lyricsEnabled ? "1" : "0");
    updateLyricsButton();
    if (!lyricsEnabled) resetLyricsPresentation();
    if (lyricsEnabled && S?.now && lyricsData && lyricsTrackId === S.now.id) renderLyricsAt(currentPosition());
    else if (lyricsEnabled && S?.now) requestLyrics(S.now);
    else renderLyricsAt(0);
    if (announce) toast(window.t(lyricsEnabled ? "เปิดเนื้อเพลงแล้ว" : "ปิดเนื้อเพลงแล้ว"));
  }
  function toggleLyrics() {
    fullscreenAutoLyrics = false;
    setLyricsEnabled(!lyricsEnabled, true);
  }
  $("#lyricsToggle").addEventListener("click", toggleLyrics);
  $("#fullscreenLyricsToggle").addEventListener("click", toggleLyrics);
  $("#exitFullscreen").addEventListener("click", () => setVideoFullscreen(false));
  updateLyricsButton();

  function tick() {
    if (!S || !S.now) {
      $("#prog").style.width = "0";
      $("#seekRange").value = "0";
      $("#seekRange").disabled = true;
      $("#pos").textContent = "0:00";
      $("#dur").textContent = "0:00";
      $("#seekRange").setAttribute("aria-valuetext", "0:00 / 0:00");
      renderLyricsAt(0);
      return;
    }
    const pb = S.playback;
    const playing = wantsPlayback();
    const running = pb.playing && S.hostActive !== false;
    let pos = 0;
    if (!playing) {
      pos = playbackIntent?.pos ?? pb.pos;
    } else if (currentPlayerReady()) {
      try { pos = player.getCurrentTime() || 0; } catch (_) { pos = 0; }
    } else {
      pos = pb.pos + (running ? Math.max(0, Date.now() / 1000 - pb.at) : 0);
    }
    let dur = 0;
    if (playerReady && player.getDuration) {
      try { dur = player.getDuration() || 0; } catch (_) {}
    }
    dur = dur || pb.dur || S.now.duration || 0;
    if (dur) pos = Math.min(pos, dur);
    $("#prog").style.width = dur ? Math.min(100, (pos / dur) * 100) + "%" : "0";
    const seek = $("#seekRange");
    seek.disabled = !dur || !currentPlayerReady();
    if (!seeking) seek.value = dur ? String(Math.round(Math.min(1, pos / dur) * 1000)) : "0";
    $("#pos").textContent = fmt(pos);
    $("#dur").textContent = fmt(dur);
    seek.setAttribute("aria-valuetext", fmt(pos) + " / " + fmt(dur));
    renderLyricsAt(pos);
  }
  setInterval(tick, 1000);
  setInterval(() => {
    if (lyricsEnabled && lyricsData && S?.now && lyricsTrackId === S.now.id) {
      renderLyricsAt(currentPosition());
    }
  }, 250);

  let player = null, playerReady = false, ytReady = false, currentItemId = null, seeking = false;
  let lastPlayerSize = "";
  let apiRequested = false, apiRequestedAt = 0, fbTimer = null, plainStart = 0;
  let skipToastAt = 0, lastSkipSeen = 0, stuckSince = 0, errRetries = 0, endedNudgeAt = 0;
  let endedReportedFor = null;
  let playbackIntent = null, hasPlayed = false, awaitingPause = false;
  let mutedForPause = false, plainOffset = 0;
  let lastPosSent = 0, lastPosSentAt = 0;
  const appleDevice = /\b(?:iPhone|iPad|iPod|Macintosh)\b/.test(navigator.userAgent);

  function wantsPlayback() {
    return !!S?.now && (playbackIntent?.playing ?? S.playback.requestedPlaying ?? S.playback.playing);
  }

  function playbackRevision() {
    return playbackIntent?.revision ?? S?.playback.revision ?? 0;
  }

  function renderPlayButton() {
    const playing = wantsPlayback();
    const label = $("#cPlayLabel");
    if (label) label.textContent = window.t(playing ? "หยุด" : "เล่น");
    $("#cPlay").setAttribute("aria-pressed", String(playing));
    $("#cPlay").title = window.t(playing ? "หยุด" : "เล่น") + " (Space)";
    const icon = $("#cPlay use");
    if (icon) icon.setAttribute("href", playing ? "#i-pause" : "#i-play");
  }

  function reportPlayback(body) {
    return report({ ...body, id: S.now.id, revision: playbackRevision() });
  }

  function sendPlaybackIntent() {
    const intent = playbackIntent;
    if (!intent || intent.sending) return;
    const { id, revision, playing, pos } = intent;
    intent.sending = true;
    report({ id, revision, playing, pos }).finally(() => { intent.sending = false; });
  }

  function requestPlayback(playing, pos) {
    playbackIntent = { id: S.now.id, revision: playbackRevision() + 1, playing, pos };
    lastPosSent = pos;
    lastPosSentAt = Date.now();
    stuckSince = 0;
    renderPlayButton();
    sendPlaybackIntent();
  }

  function currentPlayerReady() {
    return playerReady && player && currentItemId === S?.now?.id;
  }

  $("#seekRange").addEventListener("pointerdown", () => { seeking = true; });
  $("#seekRange").addEventListener("input", (e) => {
    let dur = 0;
    try { dur = Number(player?.getDuration?.() || 0); } catch (_) {}
    dur = dur || Number(S?.playback?.dur || S?.now?.duration || 0);
    if (!dur) return;
    const pos = dur * Number(e.currentTarget.value) / 1000;
    $("#prog").style.width = (pos / dur * 100) + "%";
    $("#pos").textContent = fmt(pos);
  });
  $("#seekRange").addEventListener("change", (e) => {
    seeking = false;
    if (!currentPlayerReady()) return;
    const dur = Number(player.getDuration() || S?.playback?.dur || S?.now?.duration || 0);
    if (!dur) return;
    const pos = Math.max(0, Math.min(dur, dur * Number(e.currentTarget.value) / 1000));
    try {
      player.seekTo(pos, true);
      requestPlayback(wantsPlayback(), pos);
      lastPosSent = pos;
      lastPosSentAt = Date.now();
    } catch (_) {}
  });
  $("#seekRange").addEventListener("pointerup", () => { seeking = false; });

  function resetPlaybackTracking() {
    hasPlayed = false;
    awaitingPause = false;
    lastPosSentAt = 0;
    stuckSince = 0;
    errRetries = 0;
    endedNudgeAt = 0;
    endedReportedFor = null;
  }

  // Report each track ending only once.
  function reportEndedOnce() {
    const itemId = S?.now?.id;
    if (!itemId || endedReportedFor === itemId) return;

    endedReportedFor = itemId;
    hasPlayed = false;
    endedNudgeAt = Date.now();
    reportPlayback({ ended: true });
  }

  function waitingToPlay() {
    const st = player.getPlayerState();
    return st === YT.PlayerState.UNSTARTED || st === YT.PlayerState.CUED ||
      (st === YT.PlayerState.PAUSED && !hasPlayed);
  }

  function retryWhilePlaying(fn, delay) {
    const activePlayer = player;
    const itemId = currentItemId;
    const revision = playbackRevision();
    setTimeout(() => {
      if (player === activePlayer && currentItemId === itemId && S?.now?.id === itemId &&
          playbackRevision() === revision && wantsPlayback()) fn();
    }, delay);
  }

  function currentPosition() {
    if (currentPlayerReady()) {
      try { return player.getCurrentTime() || 0; } catch (_) {}
    }
    if (player?.plain && currentItemId === S?.now?.id) {
      return plainOffset + (Date.now() - plainStart) / 1000;
    }
    return playbackIntent?.pos ?? S?.playback.pos ?? 0;
  }

  function startPosition() {
    const pb = S.playback;
    const elapsed = !playbackIntent && pb.playing && pb.at ? Math.max(0, Date.now() / 1000 - pb.at) : 0;
    return Math.max(0, Math.floor((playbackIntent?.pos ?? pb.pos ?? 0) + elapsed));
  }

  function muteForPause() {
    if (!appleDevice || mutedForPause) return;
    try {
      if (!player.isMuted()) {
        player.mute();
        mutedForPause = true;
      }
    } catch (_) {}
  }

  function restorePauseSound() {
    if (!mutedForPause) return;
    try {
      player.unMute();
      if (muted) player.mute();
    } catch (_) {}
    mutedForPause = false;
  }

  function pausePlayer() {
    muteForPause();
    try { player.pauseVideo(); } catch (_) { awaitingPause = false; }
  }

  function removeTapToPlay() {
    $("#stage .tapplay")?.remove();
  }

  function unlockPlaybackOnce(e) {
    if (!wantsPlayback() || !currentPlayerReady() || e.target?.closest?.("#cPlay, .tapplay")) return;
    try {
      if (waitingToPlay()) player.playVideo();
    } catch (_) {}
  }
  ["pointerdown", "keydown", "touchstart"].forEach((evt) =>
    document.addEventListener(evt, unlockPlaybackOnce, { passive: true })
  );

  function tryUpgradeFullscreenFromGesture() {
    if (!S || !S.fullscreen || fsElement()) return;
    const el = document.documentElement;
    const req = el.requestFullscreen || el.webkitRequestFullscreen;
    if (!req) return;
    try {
      const p = req.call(el);
      if (p && p.then) {
        p.then(() => { document.body.classList.remove("immersive", "page-fullscreen"); }).catch(() => {});
      } else {
        document.body.classList.remove("immersive", "page-fullscreen");
      }
    } catch (_) {}
  }
  ["pointerdown", "keydown", "touchstart"].forEach((evt) =>
    document.addEventListener(evt, tryUpgradeFullscreenFromGesture, { passive: true })
  );

  function killCaptions() {
    try {
      if (playerReady && player && player.unloadModule) player.unloadModule("captions");
    } catch (_) {}
  }

  window.onYouTubeIframeAPIReady = function () {
    ytReady = true;
    ensurePlayer();
  };

  function loadYTApi() {
    if (apiRequested) return;
    apiRequested = true;
    apiRequestedAt = Date.now();
    const tag = document.createElement("script");
    tag.src = "https://www.youtube.com/iframe_api";
    tag.onerror = () => toast("โหลดตัวเล่น YouTube ไม่สำเร็จ", "err");
    document.head.appendChild(tag);
    clearTimeout(fbTimer);
    fbTimer = setTimeout(() => {
      if (!playerReady && !player && wantsPlayback()) {
        mountPlainEmbed();
        toast("ใช้ตัวเล่นแบบง่าย ควบคุมด้วยปุ่มของ YouTube เอง", "");
      }
    }, 5000);
  }

  function mountPlainEmbed() {
    const stage = $("#stage");
    if (!stage || !wantsPlayback() || stage.querySelector("iframe.plain")) return;
    const frame = document.createElement("iframe");
    frame.className = "plain";
    plainOffset = startPosition();
    frame.src = "https://www.youtube.com/embed/" + encodeURIComponent(S.now.videoId) +
      "?rel=0&playsinline=1&autoplay=1&cc_load_policy=0&start=" + plainOffset;
    frame.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
    frame.allowFullscreen = true;
    stage.insertBefore(frame, $("#idle"));
    player = { plain: true };
    currentItemId = S.now.id;
    plainStart = Date.now();
    $("#idle").classList.add("hidden");
  }

  function tapToPlay() {
    const stage = $("#stage");
    if (!stage || stage.querySelector(".tapplay")) return;
    const btn = document.createElement("button");
    btn.className = "btn tapplay";
    btn.innerHTML = '<svg class="ic solid"><use href="#i-play"></use></svg> ' + window.t("แตะเพื่อเล่น");
    btn.onclick = () => {
      if (wantsPlayback() && currentPlayerReady()) resumePlayback();
      btn.remove();
    };
    stage.appendChild(btn);
  }

  function stagePlayerSize() {
    const stage = $("#stage");
    if (!stage) return { width: 0, height: 0 };
    return {
      width: Math.round(stage.clientWidth || stage.getBoundingClientRect().width),
      height: Math.round(stage.clientHeight || stage.getBoundingClientRect().height),
    };
  }

  function resizePlayerToStage() {
    if (!playerReady || !player || player.plain || typeof player.setSize !== "function") return;
    const { width, height } = stagePlayerSize();
    if (width < 1 || height < 1) return;
    const size = `${width}x${height}`;
    if (size === lastPlayerSize) return;
    try {
      player.setSize(width, height);
      lastPlayerSize = size;
    } catch (_) {}
  }

  function ensurePlayer() {
    if (player || !S || !S.now) return;
    if (!ytReady) {
      loadYTApi();
      if (apiRequestedAt && Date.now() - apiRequestedAt > 5000) {
        mountPlainEmbed();
      }
      return;
    }
    const startSec = startPosition();
    const autoplay = wantsPlayback();
    const { width, height } = stagePlayerSize();
    currentItemId = S.now.id;
    player = new YT.Player("player", {
      width: Math.max(1, width),
      height: Math.max(1, height),
      videoId: S.now.videoId,
      playerVars: {
        rel: 0, playsinline: 1, modestbranding: 1, cc_load_policy: 0, origin: location.origin,
        autoplay: autoplay ? 1 : 0,
        ...(startSec > 0 ? { start: startSec } : {}),
      },
      attributes: { allow: "autoplay" },
      events: {
        onReady: (e) => {
          if (e.target !== player) return;
          try {
            playerReady = true;
            resizePlayerToStage();
            killCaptions();
            player.setVolume(volume);
            if (muted) player.mute();
            applyPlaybackSpeed();
            try {
              const frame = $("#stage iframe.plain") || $("#stage") && $("#stage").querySelector("iframe");
              if (frame) frame.setAttribute("allow", "autoplay");
            } catch (_) {}
            if (!currentPlayerReady()) return syncPlayer();
            if (!wantsPlayback()) {
              if (autoplay) {
                awaitingPause = player.getPlayerState() !== YT.PlayerState.PAUSED;
                pausePlayer();
              }
              return;
            }
            player.playVideo();
            retryWhilePlaying(() => {
              try {
                if (waitingToPlay()) tapToPlay();
              } catch (_) {}
            }, 1800);
          } catch (_) {}
        },
        onStateChange: (e) => {
          if (e.target !== player || !currentPlayerReady()) return;
          if (e.data === YT.PlayerState.ENDED) {
            // YouTube's ENDED event is authoritative. Don't drop it if the room's
            // requested-playing flag briefly lags behind the player state.
            if (hasPlayed) reportEndedOnce();
          } else if (e.data === YT.PlayerState.PLAYING) {
            if (!wantsPlayback()) {
              if (awaitingPause) {
                pausePlayer();
                return;
              }
              requestPlayback(true, currentPosition());
            }
            restorePauseSound();
            applyPlaybackSpeed();
            hasPlayed = true;
            errRetries = 0;
            killCaptions();
            reportPlayback({ pos: currentPosition() });
            removeTapToPlay();
          } else if (e.data === YT.PlayerState.PAUSED) {
            awaitingPause = false;
            if (wantsPlayback() && hasPlayed) {
              muteForPause();
              requestPlayback(false, currentPosition());
              removeTapToPlay();
            }
          }
        },
        onError: (e) => {
          if (e.target !== player || currentItemId !== S?.now?.id || !wantsPlayback()) return;
          errRetries += 1;
          if (errRetries <= 3) {
            retryWhilePlaying(() => {
              try {
                hasPlayed = false;
                killCaptions();
                player.loadVideoById(S.now.videoId);
              } catch (_) {}
            }, 1000);
            return;
          }
          errRetries = 0;
          skipToastAt = Date.now();
          toast("ไม่สามารถเล่นวีดีโอได้", "err");
          reportPlayback({ ended: true, error: true });
        },
      },
    });
  }

  function syncPlayer() {
    const now = S?.now;
    const nowId = now?.id ?? null;
    if (player?.plain && (currentItemId !== nowId || !wantsPlayback())) {
      $("#stage iframe.plain")?.remove();
      player = null;
      currentItemId = null;
    }
    ensurePlayer();
    if (!playerReady || !player || !S) return;
    try {
      if (nowId !== currentItemId) {
        currentItemId = nowId;
        resetPlaybackTracking();
        removeTapToPlay();
        if (!nowId) {
          player.stopVideo();
          restorePauseSound();
          return;
        }
        if (wantsPlayback()) {
          restorePauseSound();
          player.loadVideoById(now.videoId);
          setTimeout(killCaptions, 500);
          retryWhilePlaying(() => {
            try { if (waitingToPlay()) player.playVideo(); } catch (_) {}
          }, 700);
        } else {
          pausePlayer();
          player.cueVideoById(now.videoId, startPosition());
          setTimeout(killCaptions, 500);
        }
        return;
      }
      if (!nowId) return;
      if (wantsPlayback()) {
        if (waitingToPlay()) player.playVideo();
      } else if (!awaitingPause) {
        const st = player.getPlayerState();
        if (st === YT.PlayerState.PLAYING || st === YT.PlayerState.BUFFERING) {
          awaitingPause = true;
          pausePlayer();
        }
      }
    } catch (_) {}
  }

  setInterval(() => {
    if (!S || !S.now) return;
    sendPlaybackIntent();
    if (player?.plain && currentItemId === S.now.id) {
      if (wantsPlayback()) reportPlayback({ pos: currentPosition() });
      return;
    }
    if (!currentPlayerReady()) return;
    try {
      const st = player.getPlayerState();
      const playing = st === YT.PlayerState.PLAYING || (hasPlayed && st === YT.PlayerState.BUFFERING);
      const paused = st === YT.PlayerState.PAUSED;
      if (wantsPlayback() ? !playing : !paused) return;
      if (paused) awaitingPause = false;
      const t = player.getCurrentTime() || 0;
      reportPlayback({
        pos: t,
        dur: player.getDuration() || 0,
      });
      lastPosSent = t;
      lastPosSentAt = Date.now();
    } catch (_) {}
  }, 3000);

  setInterval(() => {
    if (!currentPlayerReady() || !lastPosSentAt || awaitingPause) return;
    try {
      const t = player.getCurrentTime() || 0;
      const expected = lastPosSent + (wantsPlayback() ? (Date.now() - lastPosSentAt) / 1000 : 0);
      if (Math.abs(t - expected) > 2.2) {
        reportPlayback({ pos: t, dur: player.getDuration() || 0 });
        lastPosSent = t;
        lastPosSentAt = Date.now();
      }
    } catch (_) {}
  }, 1000);

  setInterval(() => {
    if (!wantsPlayback() || !currentPlayerReady()) { stuckSince = 0; return; }
    try {
      if (!waitingToPlay()) { stuckSince = 0; return; }
      player.playVideo();
      if (!stuckSince) stuckSince = Date.now();
      else if (Date.now() - stuckSince > 5000) {
        stuckSince = 0;
        hasPlayed = false;
        killCaptions();
        try { player.loadVideoById(S.now.videoId); } catch (_) {}
        banner("กำลังลองเล่นอีกครั้ง", S.now.title || "");
        return;
      }
      retryWhilePlaying(() => {
        try {
          if (waitingToPlay()) tapToPlay();
        } catch (_) {}
      }, 1400);
    } catch (_) {}
  }, 2500);

  // Fallback: detect track completion if YouTube does not emit an ENDED event.
  // Send the completion command only once per track.
  setInterval(() => {
    if (!currentPlayerReady() || !hasPlayed) return;
    try {
      if (player.getPlayerState() === YT.PlayerState.ENDED) reportEndedOnce();
    } catch (_) {}
  }, 1000);

  function setVolume(v, quiet = false) {
    volume = Math.max(0, Math.min(100, v));
    publishDisplay({ volume });
    store.set("fs.vol", String(volume));
    try { if (playerReady) player.setVolume(volume); } catch (_) {}
    $("#volumeRange").value = String(volume);
    $("#volumeRange").style.setProperty("--volume-level", volume + "%");
    $("#volumeRange").setAttribute("aria-valuetext", volume + "%");
    $("#volumeLabel").textContent = volume + "%";
    if (!quiet) toast(window.t("ระดับเสียง") + " " + volume + "%");
  }

  function renderMuteButton() {
    const button = $("#muteToggle");
    const use = $("#muteToggle use");
    if (!button || !use) return;
    use.setAttribute("href", muted ? "#i-mute" : "#i-vol");
    button.setAttribute("aria-pressed", String(muted));
    button.setAttribute("aria-label", muted ? "เปิดเสียง" : "ปิดเสียง");
    button.setAttribute("aria-keyshortcuts", "M");
    button.title = (muted ? "เปิดเสียง" : "ปิดเสียง") + " (M)";
  }

  function toggleMute() {
    muted = !muted;
    publishDisplay({ muted });
    store.set("fs.muted", muted ? "1" : "0");
    try {
      if (playerReady && !player?.plain) {
        if (muted) player.mute();
        else { player.unMute(); player.setVolume(volume); }
      }
    } catch (_) {}
    renderMuteButton();
    toast(muted ? "ปิดเสียงแล้ว" : "เปิดเสียงแล้ว", "ok");
  }

  function applyPlaybackSpeed() {
    if (!playerReady || !player || player.plain) return false;
    try {
      const available = player.getAvailablePlaybackRates?.() || [];
      if (available.length && !available.some((rate) => Math.abs(rate - playbackSpeed) < 0.001)) return false;
      player.setPlaybackRate(playbackSpeed);
      return true;
    } catch (_) { return false; }
  }

  function setPlaybackSpeed(value, announce = false) {
    const speed = Number(value);
    if (![0.5, 0.75, 1, 1.25, 1.5, 2].includes(speed)) return;
    playbackSpeed = speed;
    publishDisplay({ speed: playbackSpeed });
    store.set("fs.speed", String(speed));
    speedDropdown?.setValue(String(speed));
    applyPlaybackSpeed();
    if (announce) toast("ตั้งความเร็ว " + speed + "×", "ok");
  }

  function togglePlay() {
    if (!S?.now) return;
    if (!wantsPlayback()) return resumePlayback();
    const pos = currentPosition();
    if (currentPlayerReady()) {
      try {
        awaitingPause = player.getPlayerState() !== YT.PlayerState.PAUSED || !hasPlayed;
        pausePlayer();
      } catch (_) {}
    }
    requestPlayback(false, pos);
    removeTapToPlay();
    if (player?.plain) syncPlayer();
  }

  function resumePlayback(fromStart = false) {
    requestPlayback(true, fromStart ? 0 : currentPosition());
    if (!currentPlayerReady()) return syncPlayer();
    hasPlayed = false;
    awaitingPause = false;
    try {
      if (fromStart) player.seekTo(0, true);
      restorePauseSound();
      player.playVideo();
    } catch (_) {}
  }

  function restart() {
    if (!currentPlayerReady()) return;
    resumePlayback(true);
    toast("เริ่มใหม่ตั้งแต่ต้น", "ok");
  }

  function handleCmd() {
    if (!S || !S.cmd || started !== true) return;
    if (lastCmdSeq === null) {
      lastCmdSeq = S.cmd.seq;
      return;
    }
    if (S.cmd.seq <= lastCmdSeq) return;
    const commands = (S.cmdHistory || []).filter((item) => item.seq > lastCmdSeq);
    if (!commands.length) commands.push(S.cmd);
    for (const command of commands) {
      lastCmdSeq = command.seq;
      applyCommand(command);
    }
  }
  function applyCommand(command) {
    const a = command.action;
    if (a === "toggle") togglePlay();
    else if (a === "restart") restart();
    else if (a === "volup") setVolume(volume + 10);
    else if (a === "voldown") setVolume(volume - 10);
    else if (a === "set_volume") setVolume(Number(command.value), true);
    else if (a === "seek" && currentPlayerReady()) { try { player.seekTo(Number(command.value), true); } catch (_) {} }
    else if (a === "fullscreen") setFullscreen(fullscreenMode() !== "page", true);
    else if (a === "video_fullscreen") setVideoFullscreen(fullscreenMode() !== "video", true);
    else if (a === "lyrics_offset" && command.value?.videoId === S.now?.videoId) {
      const videoId = S.now.videoId;
      store.set("fs.lyricsOffset." + videoId, String(command.value.offset));
      publishLyricsOptions();
      updateLyricsSyncControls();
      renderLyricsAt(currentPosition());
    }
    else if (a === "lyrics_source" && command.value?.trackId === S.now?.id) selectLyricsSource(command.value.key);
  }

  $("#cPlay").onclick = togglePlay;
  $("#cPrevious").onclick = async () => {
    if (!S?.played?.length) return;
    try {
      await post("/fs/previous", { id: S.now?.id || "" });
      toast("ย้อนเพลงแล้ว", "ok");
    } catch (_) {}
  };
  $("#cSkip").onclick = async () => {
    if (!S || !S.now) return;
    try {
      await post("/fs/skip", { id: S.now.id });
      toast("ข้ามแล้ว", "ok");
    } catch (_) {}
  };
  $("#cRestart").onclick = restart;
  $("#muteToggle").addEventListener("click", toggleMute);
  renderMuteButton();
  document.addEventListener("DOMContentLoaded", () => {
    if (!window.FakDropdown || !$("#speedDropdownMount")) return;
    speedDropdown = window.FakDropdown.create($("#speedDropdownMount"), "ความเร็วคลิป", (value) => setPlaybackSpeed(value, true), { portal:true, menuClass:"host-speed-menu" });
    speedDropdown.set([["0.5", "0.5×"], ["0.75", "0.75×"], ["1", "1×"], ["1.25", "1.25×"], ["1.5", "1.5×"], ["2", "2×"]]);
    speedDropdown.setValue(String(playbackSpeed));
  }, { once: true });
  $("#volumeRange").addEventListener("input", (e) => setVolume(Number(e.currentTarget.value), true));
  $("#volumeRange").addEventListener("change", () => toast(window.t("ระดับเสียง") + " " + volume + "%"));

  let lastFsState = null, lastFsMode = null;
  function fsElement() {
    return document.fullscreenElement || document.webkitFullscreenElement || null;
  }
  function fullscreenMode() {
    const element = fsElement();
    if (element === $("#stage") || document.body.classList.contains("video-fullscreen")) return "video";
    if (element || document.body.classList.contains("immersive") ||
        document.body.classList.contains("page-fullscreen")) return "page";
    return "";
  }
  function fsActive() {
    return !!fullscreenMode();
  }
  function syncStageToQrFrame() {
    const stage = $("#stage");
    const card = $(".join-card");
    if (!stage || !card) return;
    const stageFullscreen = fsElement() === stage || document.body.classList.contains("video-fullscreen");
    const sideBySide =
      window.matchMedia("(orientation: landscape) and (min-width: 761px)").matches &&
      !document.body.classList.contains("immersive") && !stageFullscreen;
    if (!sideBySide) {
      stage.style.height = "";
      return;
    }
    const h = card.getBoundingClientRect().height;
    if (h > 0) stage.style.height = Math.round(h) + "px";
  }
  if (window.ResizeObserver) {
    const cardObserver = new ResizeObserver(() => syncStageToQrFrame());
    const joinCard = $(".join-card");
    if (joinCard) cardObserver.observe(joinCard);
    const stage = $("#stage");
    if (stage) {
      const stageObserver = new ResizeObserver(() => resizePlayerToStage());
      stageObserver.observe(stage);
    }
  }
  setInterval(() => {
    const stage = $("#stage"), card = $(".join-card");
    if (!stage || !card || !document.body.contains(stage) || !document.body.contains(card)) return;
    const expected = Math.round(card.getBoundingClientRect().height);
    if (expected > 0 && Math.abs(parseFloat(stage.style.height) - expected) > 1) {
      syncStageToQrFrame();
    }
  }, 300);
  function syncFsUI() {
    const mode = fullscreenMode();
    const pageOn = mode === "page";
    const videoOn = mode === "video";
    const pageLabel = $("#cFullLabel");
    const videoLabel = $("#cVideoFullLabel");
    if (pageLabel) pageLabel.textContent = window.t(pageOn ? "ออกจากเต็มจอ" : "เต็มจอ");
    if (videoLabel) videoLabel.textContent = window.t(videoOn ? "ออกจากเต็มคลิป" : "เต็มคลิป");
    $("#cFull").setAttribute("aria-pressed", String(pageOn));
    $("#cFull").title = window.t(pageOn ? "ออกจากเต็มจอ" : "เต็มจอ") + " (F)";
    $("#cVideoFull").setAttribute("aria-pressed", String(videoOn));
    $("#cVideoFull").title = window.t(videoOn ? "ออกจากเต็มคลิป" : "เต็มคลิป") + " (Shift+F)";
    const exitVideo = $("#exitFullscreen");
    if (exitVideo) {
      exitVideo.setAttribute("aria-label", window.t("ออกจากเต็มคลิป"));
      exitVideo.title = window.t("ออกจากเต็มคลิป");
    }
    const on = !!mode;
    if (on !== lastFsState || mode !== lastFsMode) {
      lastFsState = on;
      lastFsMode = mode;
      report({ fullscreen: on, fullscreenMode: mode || "" });
    }
    syncStageToQrFrame();
  }
  // Set localized button tooltips on first load, before the first resize or
  // fullscreen change event can trigger a UI sync.
  lastFsState = fsActive();
  syncFsUI();

  async function setFullscreen(on, remote = false) {
    try {
      if (on) {
        if (fullscreenMode() === "page") return;
        if (fullscreenMode() === "video") {
          document.body.classList.remove("video-fullscreen");
          const current = fsElement();
          const exit = document.exitFullscreen || document.webkitExitFullscreen;
          if (current && exit) {
            try { await exit.call(document); } catch (_) {}
          }
          restoreFullscreenLyrics();
        }
        // A command from another device has no browser user activation.
        // Use the same page layout in the available viewport.
        if (remote) {
          document.body.classList.add("page-fullscreen");
          syncFsUI();
          return;
        }
        const el = document.documentElement;
        const req = el.requestFullscreen || el.webkitRequestFullscreen;
        if (!fsElement() && req) {
          try {
            const p = req.call(el);
            if (p && p.then) await p;
            document.body.classList.remove("immersive");
          } catch (_) {
            document.body.classList.add("page-fullscreen");
          }
        } else if (!req) {
          document.body.classList.add("page-fullscreen");
        }
      } else {
        if (fullscreenMode() !== "page") return;
        document.body.classList.remove("immersive", "page-fullscreen");
        const current = fsElement();
        if (current) {
          const exit = document.exitFullscreen || document.webkitExitFullscreen;
          if (exit) {
            try {
              const p = exit.call(document);
              if (p && p.then) await p;
            } catch (_) {}
          }
        }
      }
    } catch (_) {}
    syncFsUI();
  }
  async function setVideoFullscreen(on, remote = false) {
    try {
      if (on) {
        if (fullscreenMode() === "video") return;
        if (fullscreenMode() === "page") {
          document.body.classList.remove("immersive", "page-fullscreen");
          const current = fsElement();
          const exit = document.exitFullscreen || document.webkitExitFullscreen;
          if (current && exit) {
            try { await exit.call(document); } catch (_) {}
          }
        }
        if (S?.now && !lyricsEnabled) {
          fullscreenAutoLyrics = true;
          setLyricsEnabled(true, false);
        }
        const el = $("#stage");
        const req = el.requestFullscreen || el.webkitRequestFullscreen;
        if (remote && !fsElement()) {
          document.body.classList.add("video-fullscreen");
        } else if (!fsElement() && req) {
          try {
            const p = req.call(el);
            if (p && p.then) await p;
            document.body.classList.remove("immersive", "video-fullscreen");
          } catch (_) {
            document.body.classList.add("video-fullscreen");
          }
        } else if (!req) {
          document.body.classList.add("video-fullscreen");
        }
      } else {
        if (fullscreenMode() !== "video") return;
        document.body.classList.remove("video-fullscreen");
        const current = fsElement();
        if (current) {
          const exit = document.exitFullscreen || document.webkitExitFullscreen;
          if (exit) {
            try {
              const p = exit.call(document);
              if (p && p.then) await p;
            } catch (_) {}
          }
        }
        restoreFullscreenLyrics();
      }
    } catch (_) {}
    syncFsUI();
  }
  function restoreFullscreenLyrics() {
    if (!fullscreenAutoLyrics) return;
    fullscreenAutoLyrics = false;
    setLyricsEnabled(false, false);
  }
  function toggleFullscreen() { setFullscreen(fullscreenMode() !== "page"); }
  function handleFsChange() {
    if (!fsElement()) {
      const wasVideo = document.body.classList.contains("video-fullscreen") || fullscreenAutoLyrics;
      document.body.classList.remove("immersive", "page-fullscreen", "video-fullscreen");
      if (wasVideo) restoreFullscreenLyrics();
    }
    syncFsUI();
  }
  document.addEventListener("fullscreenchange", handleFsChange);
  document.addEventListener("webkitfullscreenchange", handleFsChange);
  window.addEventListener("resize", () => {
    syncFsUI();
    syncStageToQrFrame();
    resizePlayerToStage();
  });
  document.addEventListener("keydown", (e) => {
    if ($(".fak-summary-backdrop")) return;
    if (e.key === "Escape" && !$("#lyricsSourceMenu").classList.contains("hidden")) {
      closeLyricsSourceMenu(true);
      return;
    }
    if (e.key === "F11") {
      e.preventDefault();
      toggleFullscreen();
      return;
    }
    if (!started || closed || hostSettingsDialog.open || lyricsSyncDialog.open || e.ctrlKey || e.altKey || e.metaKey) return;
    const seekFocused = e.target.id === "seekRange";
    if (e.target.closest?.("input, textarea, select, [contenteditable='true']") && !seekFocused) return;
    if (e.code === "Space" && e.target.closest?.("button")) return;
    if (seekFocused && e.key !== "ArrowLeft" && e.key !== "ArrowRight" && e.code !== "KeyF" && !(e.shiftKey && e.code === "KeyL")) return;
    // Use physical letter keys so shortcuts keep working with Thai input layout.
    const key = e.code.startsWith("Key") ? e.code.slice(3).toLowerCase() : e.key.toLowerCase();
    if (key === "h" && e.shiftKey && !e.repeat) {
      e.preventDefault();
      const surfaces = [...document.querySelectorAll("#idle, .join-card")];
      const hide = surfaces.some((surface) => !surface.classList.contains("qr-hidden"));
      surfaces.forEach((surface) => setQrVisibility(surface, hide));
    } else if (key === "l" && e.shiftKey && !e.repeat) {
      e.preventDefault();
      toggleLyrics();
    } else if (e.code === "Space") {
      e.preventDefault();
      togglePlay();
    } else if (key === "p" && !e.repeat) {
      e.preventDefault();
      $("#cPrevious").click();
    } else if (key === "n" && !e.repeat) {
      e.preventDefault();
      $("#cSkip").click();
    } else if (key === "r" && !e.repeat) {
      e.preventDefault();
      restart();
    } else if (key === "f" && e.shiftKey && !e.repeat) {
      e.preventDefault();
      setVideoFullscreen(fullscreenMode() !== "video");
    } else if (key === "f" && !e.shiftKey && !e.repeat) {
      e.preventDefault();
      toggleFullscreen();
    } else if (key === "m" && !e.repeat) {
      e.preventDefault();
      toggleMute();
    } else if (key === "i" && !e.repeat) {
      e.preventDefault();
      $("#openHostSettings").click();
    } else if (key === "k" && !e.repeat) {
      e.preventDefault();
      document.querySelector(".control-meta .summary-btn")?.click();
    } else if (!seekFocused && e.shiftKey && (e.key === "ArrowLeft" || e.key === "ArrowRight") && lyricsEnabled && lyricsData) {
      e.preventDefault();
      adjustLyricsOffset(e.key === "ArrowRight" ? 1 : -1);
    } else if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && currentPlayerReady()) {
      e.preventDefault();
      const duration = Number(player.getDuration() || S?.playback?.dur || S?.now?.duration || 0);
      const next = Math.max(0, Math.min(duration, currentPosition() + (e.key === "ArrowRight" ? 5 : -5)));
      try {
        player.seekTo(next, true);
        requestPlayback(wantsPlayback(), next);
      } catch (_) {}
    } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      setVolume(volume + (e.key === "ArrowUp" ? 5 : -5), true);
    }
  });
  $("#cFull").onclick = () => setFullscreen(fullscreenMode() !== "page");
  $("#cVideoFull").onclick = () => setVideoFullscreen(fullscreenMode() !== "video");
  const hostSettingsDialog = $("#hostSettingsDialog");
  function syncHostRuleInputs() {
    if (!S) return;
    if (!hostDirtyRuleFields.has("votePercent")) $("#hostVotePercent").value = String(S.votePercent || 50);
    if (!hostDirtyRuleFields.has("songLimit")) $("#hostSongLimit").value = String(S.songLimit || 3);
    if (!hostDirtyRuleFields.has("guestLimit")) $("#hostGuestLimit").value = String(S.guestLimit ?? 0);
    if (!hostDirtyRuleFields.has("autoplay")) $("#hostAutoplayEnabled").checked = S.autoplayEnabled !== false;
  }
  for (const [id, field] of [["hostVotePercent", "votePercent"], ["hostSongLimit", "songLimit"], ["hostGuestLimit", "guestLimit"]]) {
    $("#" + id).addEventListener("input", () => hostDirtyRuleFields.add(field));
  }
  $("#hostAutoplayEnabled").addEventListener("change", () => hostDirtyRuleFields.add("autoplay"));
  hostSettingsDialog.addEventListener("close", () => {
    hostDirtyRuleFields.clear();
    syncHostRuleInputs();
  });
  const lyricsSizeRange = $("#lyricsSizeRange");
  const lyricsSizeValue = $("#lyricsSizeValue");
  const lyricsNormalSizeRange = $("#lyricsNormalSizeRange");
  const lyricsNormalSizeValue = $("#lyricsNormalSizeValue");
  function applyFullscreenLyricsScale(value) {
    fullscreenLyricsScale = Math.max(70, Math.min(200, Number(value) || 100));
    publishDisplay({ fullscreenScale: fullscreenLyricsScale });
    document.documentElement.style.setProperty("--fullscreen-lyrics-scale", String(fullscreenLyricsScale / 100));
    store.set("fs.lyricsScale", String(fullscreenLyricsScale));
    if (lyricsSizeRange) lyricsSizeRange.value = String(fullscreenLyricsScale);
    if (lyricsSizeValue) lyricsSizeValue.value = fullscreenLyricsScale + "%";
    if (lyricsSizeValue) lyricsSizeValue.textContent = fullscreenLyricsScale + "%";
  }
  applyFullscreenLyricsScale(fullscreenLyricsScale);
  function applyNormalLyricsScale(value) {
    normalLyricsScale = Math.max(70, Math.min(200, Number(value) || 100));
    publishDisplay({ normalScale: normalLyricsScale });
    document.documentElement.style.setProperty("--normal-lyrics-scale", String(normalLyricsScale / 100));
    store.set("fs.lyricsNormalScale", String(normalLyricsScale));
    if (lyricsNormalSizeRange) lyricsNormalSizeRange.value = String(normalLyricsScale);
    if (lyricsNormalSizeValue) lyricsNormalSizeValue.textContent = normalLyricsScale + "%";
  }
  applyNormalLyricsScale(normalLyricsScale);
  lyricsSizeRange?.addEventListener("input", () => applyFullscreenLyricsScale(lyricsSizeRange.value));
  lyricsNormalSizeRange?.addEventListener("input", () => applyNormalLyricsScale(lyricsNormalSizeRange.value));
  document.querySelectorAll("[data-setting-step]").forEach((button) => button.addEventListener("click", () => {
    const input = $("#" + button.dataset.settingStep);
    if (!input) return;
    const minimum = Number(input.min) || 1;
    const maximum = Number(input.max) || 100;
    const current = Number(input.value) || minimum;
    input.value = String(Math.max(minimum, Math.min(maximum, current + Number(button.dataset.step || 0))));
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }));
  document.querySelectorAll("[data-lyrics-scale]").forEach((button) => button.addEventListener("click", () => {
    const step = Number(button.dataset.step) || 0;
    if (button.dataset.lyricsScale === "normal") applyNormalLyricsScale(normalLyricsScale + step);
    else applyFullscreenLyricsScale(fullscreenLyricsScale + step);
  }));
  document.querySelectorAll("[data-lyrics-scale-reset]").forEach((button) => button.addEventListener("click", () => {
    if (button.dataset.lyricsScaleReset === "normal") applyNormalLyricsScale(100);
    else applyFullscreenLyricsScale(100);
  }));
  $("#openHostSettings").addEventListener("click", () => {
    if (!S) return;
    hostDirtyRuleFields.clear();
    syncHostRuleInputs();
    hostSettingsDialog.showModal();
    $("#closeHostSettings").focus();
  });
  const closeHostSettings = () => window.FakUI.closeDialog(hostSettingsDialog);
  hostSettingsDialog.addEventListener("cancel", (e) => { e.preventDefault(); closeHostSettings(); });
  $("#closeHostSettings").addEventListener("click", closeHostSettings);
  $("#cancelHostSettings").addEventListener("click", closeHostSettings);
  hostSettingsDialog.addEventListener("click", (e) => {
    if (e.target === hostSettingsDialog) closeHostSettings();
  });
  $("#changeHostPassword").addEventListener("click", async () => {
    const currentPassword = $("#hostCurrentPassword").value;
    const password = $("#hostNewPassword").value;
    const status = $("#hostPasswordStatus");
    if (!currentPassword) {
      status.textContent = window.t("กรอกรหัสผ่านปัจจุบันก่อน");
      $("#hostCurrentPassword").focus();
      return;
    }
    if (password.length < 8 || password.length > 128) {
      status.textContent = window.t("รหัสห้องใหม่ต้องยาว 8-128 ตัวอักษร");
      $("#hostNewPassword").focus();
      return;
    }
    const button = $("#changeHostPassword");
    button.disabled = true;
    status.textContent = window.t("กำลังเปลี่ยนรหัส…");
    try {
      await post("/fs/host/password", { currentPassword, newPassword: password });
      $("#hostCurrentPassword").value = "";
      $("#hostNewPassword").value = "";
      status.textContent = window.t("เปลี่ยนรหัสแล้ว ผู้ดูแลที่เข้าระบบอยู่ถูกออกแล้ว");
      toast("เปลี่ยนรหัสห้องแล้ว", "ok");
    } catch (error) {
      status.textContent = window.t(error.message);
    } finally {
      button.disabled = false;
    }
  });
  $("#hostSettingsForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const changes = {};
    if (hostDirtyRuleFields.has("votePercent")) changes.votePercent = Number($("#hostVotePercent").value);
    if (hostDirtyRuleFields.has("songLimit")) changes.songLimit = Number($("#hostSongLimit").value);
    if (hostDirtyRuleFields.has("guestLimit")) changes.guestLimit = Number($("#hostGuestLimit").value);
    if (hostDirtyRuleFields.has("autoplay")) changes.autoplay = $("#hostAutoplayEnabled").checked;
    if ("votePercent" in changes && (!Number.isInteger(changes.votePercent) || changes.votePercent < 1 || changes.votePercent > 100)) {
      $("#hostVotePercent").focus();
      return toast("ตั้งเปอร์เซ็นต์โหวตเป็นจำนวนเต็ม 1-100", "err");
    }
    if ("songLimit" in changes && (!Number.isInteger(changes.songLimit) || changes.songLimit < 1 || changes.songLimit > 10)) {
      $("#hostSongLimit").focus();
      return toast("จำกัดเพลงต่อคนได้ตั้งแต่ 1-10 เพลง", "err");
    }
    if ("guestLimit" in changes && (!$("#hostGuestLimit").value || !Number.isInteger(changes.guestLimit) || changes.guestLimit < 0 || changes.guestLimit > 1000)) {
      $("#hostGuestLimit").focus();
      return toast("จำนวนผู้เข้าร่วมต้องเป็นจำนวนเต็ม 0-1000", "err");
    }
    if (!Object.keys(changes).length) return closeHostSettings();
    const button = $("#saveHostSettings");
    button.disabled = true;
    try {
      await post("/fs/host/settings", changes);
      hostDirtyRuleFields.clear();
      closeHostSettings();
      toast("บันทึกการตั้งค่าห้องแล้ว", "ok");
    } catch (_) {
    } finally {
      button.disabled = false;
    }
  });
  $("#cAccept").onclick = async () => {
    if (!S) return;
    const on = S.accepting === false;
    if (!on && !await window.FakUI.confirm(window.t("หยุดรับเพลงชั่วคราว? (คิวเดิมยังอยู่)"))) return;
    try {
      await post("/fs/host/accepting", { on });
      toast(on ? "เปิดรับเพลงแล้ว" : "หยุดรับเพลงแล้ว", "ok");
    } catch (_) {}
  };
  const undoClearedQueue = async () => {
    const result = await post("/fs/host/undo-clear", null, true);
    toast(`${window.t("กู้คืนเพลง")} ${result.count} ${window.t("เพลงเข้าคิวแล้ว")}`, "ok");
  };
  $("#cClear").onclick = async () => {
    if (!S || !await window.FakUI.confirm(window.t("ล้างคิวทั้งหมดใช่ไหม?"), { title: window.t("ยืนยันการล้างคิว"), okText: window.t("ล้างคิว"), cancelText: window.t("ยกเลิก"), danger: true })) return;
    if (!S.queue.length) { toast("คิวว่าง ไม่มีเพลงให้ล้าง", "info"); return; }
    try {
      const result = await post("/fs/host/clear");
      toast(`${window.t("ล้างคิวแล้ว")} · ${window.t("ยกเลิกได้อีก")} ${Math.max(1, Math.ceil((result.expiresAt * 1000 - Date.now()) / 1000))} ${window.t("วินาที")}`, "ok", 14000,
        { label: "กู้คืนคิว", onClick: undoClearedQueue });
    } catch (_) {}
  };
  $("#cClose").onclick = async () => {
    if (!await window.FakUI.confirm(window.t("ปิดห้อง") + " " + ROOM + "?", { title: window.t("ยืนยันการปิดห้อง"), okText: window.t("ปิดห้อง"), cancelText: window.t("ยกเลิก"), danger: true })) return;
    const sessionToken = token;
    try {
      await post("/fs/admin/close");
      if (token === sessionToken) showClosed("admin");
      if (closed) toast("ปิดห้องแล้ว", "ok");
    } catch (_) {}
  };

  $("#queue").addEventListener("click", async (e) => {
    const mv = e.target.closest("[data-move]");
    const rm = e.target.closest("[data-remove]");
    try {
      if (mv) await post("/fs/host/move", { id: mv.dataset.id, to: mv.dataset.move });
      if (rm) await post("/fs/remove", { id: rm.dataset.remove });
    } catch (_) {}
  });

  $("#playedHistory").addEventListener("click", async (e) => {
    const button = e.target.closest("[data-requeue]");
    if (!button) return;
    button.disabled = true;
    try {
      const song = { clientId: "", videoId: button.dataset.requeue, title: button.dataset.title,
        author: button.dataset.author, duration: button.dataset.duration, thumb: button.dataset.thumb, fromHistory: true };
      try {
        await post("/fs/add", song, true);
      } catch (error) {
        if (!error.data?.duplicate) throw error;
        const confirmed = await window.FakUI.confirm(
          window.t(error.data.match?.where || "อยู่ในคิว") + " · " + window.t("ต้องการเพิ่มซ้ำหรือไม่?"),
          { title: window.t("พบเพลงซ้ำ"), okText: window.t("เพิ่มซ้ำ"), cancelText: window.t("ยกเลิก"), song },
        );
        if (!confirmed) { button.disabled = false; return; }
        await post("/fs/add", { ...song, allowDuplicate: true }, true);
      }
      toast("เพิ่มเพลงกลับเข้าคิวแล้ว", "ok");
    } catch (err) { button.disabled = false; toast(err.message, "err"); }
  });

  function start() {
    started = true;
    lastAppliedSeq = -1;
    closed = false;
    loadYTApi();
    const url = joinUrl();
    updateJoinInvite(url);
    const kb = $("#keyBig");
    if (kb) kb.textContent = ROOM;
    const ks = $("#keySmall");
    if (ks) ks.textContent = ROOM;
    document.title = "FakSong";
    connect();
    ensurePlayer();
    syncStageToQrFrame();
    if (!isSecureContext && location.protocol !== "http:") {
      toast("เคล็ดลับ: ใช้ HTTPS เพื่อให้เล่นอัตโนมัติลื่น ๆ", "");
    }
  }

  if (pathKey === "") {
    openGate("");
  } else if (token) {
    verifySession();
  } else {
    openGate("");
    $("#pw").focus();
  }
})();
