"""HTTP routes and response handling for FakSong."""

from http.server import BaseHTTPRequestHandler

_RUNTIME = None

def configure(runtime):
    """Bind request handlers to the active server module."""
    global _RUNTIME
    _RUNTIME = runtime
    _sync_runtime_globals()

def _sync_runtime_globals():
    if _RUNTIME is None:
        raise RuntimeError("HTTP handler has not been configured by server.py")
    for name, value in vars(_RUNTIME).items():
        if not name.startswith("__"):
            globals()[name] = value

STATIC = {
    "/": "index.html",
    "/index.html": "index.html",
    "/how-to": "how-to.html",
    "/style.css": "style.css",
    "/landing.js": "landing.js",
    "/i18n.js": "i18n.js",
    "/ui.js": "ui.js",
    "/guest.js": "guest.js",
    "/fak.js": "fak.js",
    "/host.js": "host.js",
    "/favicon.svg": "favicon.svg",
    "/robots.txt": "robots.txt",
    "/sitemap.xml": "sitemap.xml",
}

CONTENT_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".svg": "image/svg+xml",
    ".xml": "application/xml; charset=utf-8",
    ".txt": "text/plain; charset=utf-8",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
}


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "FakSong"

    def log_message(self, fmt, *args):
        pass

    def _public_origin(self):
        if PUBLIC_URL:
            return PUBLIC_URL
        host = self.headers.get("Host", "")
        if not re.fullmatch(r"[A-Za-z0-9.-]+(?::[0-9]{1,5})?", host):
            return ""
        forwarded = self.headers.get("X-Forwarded-Proto", "").split(",", 1)[0].strip().lower()
        if forwarded not in ("http", "https"):
            forwarded = "http" if host.startswith(("localhost", "127.")) else "https"
        return f"{forwarded}://{host}"

    # ---- plumbing -------------------------------------------------------- #

    def _send(self, status: int, body: bytes, ctype: str) -> None:
        try:
            self.send_response(status)
            self._security_headers()
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)
        except ConnectionError:
            # Browsers commonly cancel in-flight searches when the user leaves or retries.
            self.close_connection = True

    def _json(self, status: int, obj, cookies=()) -> None:
        body = json.dumps(obj).encode("utf-8")
        try:
            self.send_response(status)
            self._security_headers()
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            for c in cookies or ():
                self.send_header("Set-Cookie", c)
            self.end_headers()
            self.wfile.write(body)
        except ConnectionError:
            # The response is no longer deliverable; don't try to send a second error response.
            self.close_connection = True

    def _read_json(self):
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0:
            return {}
        return json.loads(self.rfile.read(length).decode("utf-8", "replace") or "{}")

    def _cookie_token(self, room: dict, role: str) -> str:
        room_hash = hashlib.sha256(room["key"].encode("utf-8")).hexdigest()[:12]
        names = (f"fs_{room_hash}_{role}", f"fs_{room_hash}")
        cookies = {}
        for part in (self.headers.get("Cookie") or "").split(";"):
            k, _, v = part.strip().partition("=")
            if k in names and v:
                cookies[k] = urllib.parse.unquote(v)
        for name in names:
            if cookies.get(name):
                return cookies[name]
        return ""

    def _token(self, room: dict, explicit: str = "", role: str = "") -> str:
        return explicit or self._cookie_token(room, role)

    def _is_host(self, room: dict, token: str = "") -> bool:
        token = self._token(room, token, "host")
        return bool(token) and secrets.compare_digest(
            _hash_token(token), room.get("host_token_hash") or ""
        )

    def _is_admin(self, room: dict, token: str = "") -> bool:
        token = self._token(room, token, "admin")
        return bool(token) and _hash_token(token) in (room.get("admins") or {})

    def _is_staff(self, room: dict, token: str = "") -> bool:
        return self._is_host(room, token) or self._is_admin(room, token)

    def _has_guest_invite(self, room: dict) -> bool:
        token = self._cookie_token(room, "guest")
        current = room.get("join_token") or ""
        if token and current and secrets.compare_digest(token, current):
            return True
        return self._member_record(room) is not None

    def _member_record(self, room: dict):
        raw = self._cookie_token(room, "member")
        if not raw:
            return None
        record = room.get("member_sessions", {}).get(_hash_token(raw))
        if not isinstance(record, dict) or not record.get("voter_id"):
            return None
        now = time.time()
        for session_id in record.get("sessions", {}):
            last_seen = room.get("seen", {}).get(session_id)
            if last_seen is not None and now - last_seen < GUEST_STALE:
                return record
        return None

    def _register_member_session(self, room: dict, session_id: str):
        if not session_id:
            return ""
        raw = self._cookie_token(room, "member")
        cookie = ""
        with room["cond"]:
            members = room.setdefault("member_sessions", {})
            record = members.get(_hash_token(raw)) if raw else None
            now = time.time()
            if not isinstance(record, dict) or not record.get("voter_id"):
                raw = secrets.token_urlsafe(32)
                record = {"voter_id": secrets.token_urlsafe(24), "sessions": {}}
                members[_hash_token(raw)] = record
                cookie = self._set_auth_cookie(room["key"], raw, "member")
            record.setdefault("sessions", {})[session_id] = now
        return cookie

    def _voter_id(self, room: dict, token: str = "") -> str:
        record = self._member_record(room)
        if record:
            return record["voter_id"]
        if self._is_staff(room, token):
            staff_token = self._token(room, token, "host")
            if not staff_token:
                staff_token = self._token(room, token, "admin")
            if staff_token:
                return "staff:" + _hash_token(staff_token)
        return ""

    def _security_headers(self) -> None:
        self.send_header("Content-Security-Policy", "frame-ancestors 'none'")
        self.send_header("X-Frame-Options", "DENY")

    def _can_access_room(self, room: dict, token: str = "") -> bool:
        return self._is_staff(room, token) or self._has_guest_invite(room)

    def _join_invite_url(self, room: dict) -> str:
        key = urllib.parse.quote(room["key"], safe="")
        invite = urllib.parse.quote(room["join_token"], safe="")
        return f"{self._public_origin()}{BASE_PATH}/r/{key}?invite={invite}"

    def _guest_invite_cookie(self, room: dict, token: str) -> str:
        name = self._auth_cookie_name(room["key"], "guest")
        secure = "; Secure" if self._public_origin().lower().startswith("https://") else ""
        return f"{name}={urllib.parse.quote(token)}; Path=/; Max-Age=2592000; HttpOnly{secure}; SameSite=Lax"

    def _guest_rejoin_cookie(self, room: dict, nonce: str) -> str:
        name = self._auth_cookie_name(room["key"], "rejoin")
        secure = "; Secure" if self._public_origin().lower().startswith("https://") else ""
        return f"{name}={urllib.parse.quote(nonce)}; Path=/; Max-Age=180; HttpOnly{secure}; SameSite=Lax"

    def _clear_guest_rejoin_cookie(self, room: dict) -> str:
        name = self._auth_cookie_name(room["key"], "rejoin")
        secure = "; Secure" if self._public_origin().lower().startswith("https://") else ""
        return f"{name}=; Path=/; Max-Age=0; HttpOnly{secure}; SameSite=Lax"

    def _consume_guest_rejoin(self, room: dict) -> bool:
        nonce = self._cookie_token(room, "rejoin")
        if not nonce:
            return False
        with room["cond"]:
            proofs = room.setdefault("guest_rejoin_nonces", {})
            now = time.time()
            for old_nonce, expires in list(proofs.items()):
                if expires < now:
                    proofs.pop(old_nonce, None)
            expires = proofs.pop(nonce, None)
            return bool(expires and expires >= now)

    @staticmethod
    def _guest_kicked(room: dict, device_id: str, is_staff: bool = False) -> bool:
        return not is_staff and guest_is_kicked(room, device_id)

    def _redirect(self, location: str, cookies=()) -> None:
        try:
            self.send_response(303)
            self._security_headers()
            self.send_header("Location", location)
            self.send_header("Content-Length", "0")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Referrer-Policy", "no-referrer")
            for cookie in cookies or ():
                self.send_header("Set-Cookie", cookie)
            self.end_headers()
        except ConnectionError:
            self.close_connection = True

    def _error_page(self, status: int, code: str, title: str, message: str):
        page = (
            "<!doctype html><html lang=th><head><meta charset=utf-8>"
            "<meta name=viewport content='width=device-width,initial-scale=1'>"
            "<meta name=theme-color content='#0a0a0a'>"
            f"<title>{title} — FakSong</title>"
            "<link rel=icon type=image/svg+xml href='/favicon.svg'>"
            "<link rel=stylesheet href='/style.css'></head>"
            "<body class=invite-denied-page><main class='invite-denied-card error-page-card'>"
            f"<div class=invite-denied-icon aria-hidden=true><span class=error-page-code>{code}</span></div>"
            f"<h1>{title}</h1><p>{message}</p>"
            f"<a class='btn' href='{BASE_PATH}/'>กลับหน้าแรก</a>"
            "</main></body></html>"
        ).encode("utf-8")
        self.send_response(status)
        self._security_headers()
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(page)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Referrer-Policy", "no-referrer")
        self.end_headers()
        self.wfile.write(page)
        return

    @staticmethod
    def _auth_cookie_name(room_key_name: str, role: str) -> str:
        room_hash = hashlib.sha256(room_key_name.encode("utf-8")).hexdigest()[:12]
        return f"fs_{room_hash}_{role}"

    @classmethod
    def _set_auth_cookie(cls, room_key_name: str, raw: str, role: str) -> str:
        name = cls._auth_cookie_name(room_key_name, role)
        return (
            f"{name}={urllib.parse.quote(raw)}; Path=/; Max-Age=1209600; "
            "HttpOnly; Secure; SameSite=Strict"
        )

    @classmethod
    def _clear_auth_cookie(cls, room_key_name: str, role: str) -> str:
        name = cls._auth_cookie_name(room_key_name, role)
        return f"{name}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict"

    # ---- GET ------------------------------------------------------------- #

    def do_GET(self):
        _sync_runtime_globals()
        try:
            parsed = urllib.parse.urlparse(self.path)
            path = parsed.path
            query = dict(urllib.parse.parse_qsl(parsed.query))

            if path == "/fs/health":
                return self._json(200, {"ok": True, "rooms": len(ROOMS)})
            if path == "/fs/qr.svg":
                return self._qr(query.get("data", ""))
            if path == "/fs/search":
                return self._json(200, {"results": yt_search(query.get("q", ""))})
            if path == "/fs/recommendations":
                room = get_room(query.get("room", ""))
                if not room or room["closed"]:
                    return self._json(404, {"error": "ไม่พบห้อง"})
                if not self._is_staff(room, query.get("token", "")):
                    return self._json(401, {"error": "เฉพาะจอใหญ่หรือผู้ดูแลเท่านั้น"})
                with room["cond"]:
                    history = room.get("history") or []
                    seed = dict(room["now"] or (history[-1] if history else {}))
                    items = list(room.get("queue") or []) + list(room.get("played") or []) + [seed]
                    excluded = {item.get("videoId") for item in items}
                return self._json(200, {"results": recommendation_choices(seed, excluded)})
            if path == "/fs/lyrics":
                room = get_room(query.get("room", ""))
                if not room:
                    return self._json(404, {"error": "ไม่พบห้องชื่อนี้"})
                if room["closed"]:
                    return self._room_closed(room["closed"])
                if not self._is_host(room, query.get("token", "")):
                    return self._json(401, {"error": "ไม่ใช่จอใหญ่ของห้องนี้"})
                with room["cond"]:
                    current = dict(room["now"] or {})
                if not current.get("videoId"):
                    return self._json(200, {
                        "lines": [], "source": "", "synced": False,
                        "lookup": {"reason": "missing_video", "queries": []},
                    })
                if query.get("sources") == "1":
                    candidates = find_lyrics_candidates(current, full=True)
                    sources_cache_key = _lyrics_candidates_cache_key(current, full=True)
                    with LYRICS_CACHE_LOCK:
                        sources_state = LYRICS_CANDIDATES_CACHE.get(sources_cache_key)
                    complete = bool(sources_state and len(sources_state) > 2 and sources_state[2])
                    pending = sources_state[5] if sources_state and len(sources_state) > 5 else 0
                    return self._json(200, {
                        "candidates": candidates,
                        "lookup": {"complete": complete, "pending": pending},
                    })
                result = find_lyrics(current)
                if result:
                    return self._json(200, result)
                cache_key = _lyrics_cache_key(current)
                with LYRICS_CACHE_LOCK:
                    lookup_cache = LYRICS_CANDIDATES_CACHE.get(cache_key)
                has_lookup_cache = lookup_cache is not None
                completed = bool(lookup_cache and len(lookup_cache) > 2 and lookup_cache[2])
                failed_sources = lookup_cache[3] if lookup_cache and len(lookup_cache) > 3 else 0
                total_sources = lookup_cache[4] if lookup_cache and len(lookup_cache) > 4 else len(LYRICS_PROVIDERS)
                if failed_sources >= total_sources and total_sources:
                    reason = "all_sources_failed"
                elif has_lookup_cache and not completed:
                    reason = "sources_timed_out"
                elif failed_sources:
                    reason = "some_sources_failed"
                else:
                    reason = "no_synced_match"
                title, artist = _lyrics_metadata(current)
                return self._json(200, {
                    "lines": [], "source": "", "synced": False,
                    "lookup": {
                        "reason": reason,
                        "title": title,
                        "artist": artist,
                        "queries": _lyrics_query_variants(current)[:3],
                        "pending": lookup_cache[5] if lookup_cache and len(lookup_cache) > 5 else 0,
                    },
                })

            if path == "/fs/fak/fx":
                room = get_room(query.get("room", ""))
                if not room:
                    return self._json(404, {"error": "ไม่พบห้อง"})
                if not self._can_access_room(room, query.get("token", "")):
                    return self._json(403, {"error": "กรุณาสแกน QR ของห้องก่อน"})
                if self._guest_kicked(room, query.get("clientId", ""), self._is_staff(room, query.get("token", ""))):
                    return self._json(403, {"code": "kicked", "error": "ถูกเตะออกจากห้องแล้ว กรุณาสแกน QR ใหม่"})
                voter_id = self._voter_id(room, query.get("token", ""))
                if path.rsplit("/", 1)[-1] in {"vote", "skip"} and not voter_id:
                    return self._json(401, {"error": "กรุณาเข้าห้องใหม่เพื่อยืนยันสิทธิ์โหวต"})
                return fak.handle(self, path, query, get_room, bump, advance, guests_online, voter_id)
            if path == "/fs/room":
                room = get_room(query.get("room", ""))
                if not room:
                    return self._json(404, {"error": "ไม่พบห้องชื่อนี้"})
                if not self._can_access_room(room, query.get("token", "")):
                    return self._json(403, {"error": "กรุณาสแกน QR ของห้องก่อน"})
                if room["closed"]:
                    return self._room_closed(room["closed"])
                viewer = query.get("clientId", "")
                session_id = query.get("sessionId") or viewer
                page_id = query.get("pageId", "")
                joining = query.get("join") == "1"
                is_staff = self._is_staff(room, query.get("token", ""))
                rejoin_consumed = self._consume_guest_rejoin(room) if joining and not is_staff else False
                if self._guest_kicked(room, viewer, is_staff) and not rejoin_consumed:
                    return self._json(403, {"code": "kicked", "error": "ถูกเตะออกจากห้องแล้ว กรุณาสแกน QR ใหม่"},
                                      [self._clear_guest_rejoin_cookie(room)])
                if rejoin_consumed:
                    clear_guest_kick(room, viewer)
                if session_id and not touch_guest(room, session_id, page_id, bool(page_id and not joining)):
                    if page_id and not joining:
                        with room["cond"]:
                            owner = room.get("guest_pages", {}).get(session_id)
                        code = "session_replaced" if owner else "session_expired"
                        return self._json(409, {"code": code})
                    return self._json(409, {"code": "room_full", "error": "ห้องเต็มแล้ว กรุณาลองใหม่ภายหลัง"})
                if session_id:
                    track_guest_device(room, session_id, viewer, query.get("name", ""))
                member_cookie = self._register_member_session(room, session_id) if session_id else ""
                state = public_state(room, viewer, is_staff)
                state["admin"] = self._is_admin(room, query.get("token", ""))
                cookies = [self._clear_guest_rejoin_cookie(room)] if rejoin_consumed else []
                if member_cookie:
                    cookies.append(member_cookie)
                return self._json(200, state,
                                  cookies)

            if path == "/fs/admin/check":
                room = get_room(query.get("room", ""))
                token = query.get("token", "")
                if room and room["closed"]:
                    return self._room_closed(room["closed"])
                if not room or not self._is_admin(room, token):
                    return self._json(401, {"error": "โทเคนผู้ดูแลไม่ถูกต้อง"})
                return self._json(200, {"ok": True})

            if path == "/fs/host/check":
                room = get_room(query.get("room", ""))
                if not room:
                    return self._json(404, {"error": "ไม่พบห้องชื่อนี้"})
                if room["closed"]:
                    return self._room_closed(room["closed"])
                if not self._is_host(room, query.get("token", "")):
                    return self._json(401, {"error": "ไม่ใช่จอใหญ่ของห้องนี้"})
                room["host_seen"] = time.time()
                return self._json(200, {
                    "ok": True,
                    "cmdSeq": room["cmd_seq"],
                    "joinUrl": self._join_invite_url(room),
                })


            m = re.match(r"^/fs/events$", path)
            if m:
                room = get_room(query.get("room", ""))
                if not room:
                    return self._json(404, {"error": "ไม่พบห้องชื่อนี้"})
                token = query.get("token", "")
                role = query.get("role", "guest")
                if role not in ("guest", "host", "admin"):
                    return self._json(400, {"error": "บทบาทไม่ถูกต้อง"})
                if role == "host" and not self._is_host(room, token):
                    return self._json(401, {"error": "ไม่ใช่จอใหญ่ของห้องนี้"})
                if role == "admin" and not self._is_admin(room, token):
                    return self._json(401, {"error": "โทเคนผู้ดูแลไม่ถูกต้อง"})
                viewer = query.get("clientId", "")
                session_id = query.get("sessionId") or viewer
                page_id = query.get("pageId", "")
                admin_name = clean_presence_label(query.get("name"), "ผู้ดูแล", 32)
                admin_device = clean_presence_label(query.get("device"), "อุปกรณ์", 48)
                if role == "admin" and (not page_id or len(page_id) > 64):
                    return self._json(400, {"error": "ไม่พบรหัสหน้าแอดมิน"})
                if role == "guest":
                    if not self._has_guest_invite(room):
                        return self._json(403, {"error": "กรุณาสแกน QR ของห้องก่อน"})
                    if not viewer or len(viewer) > 64 or not session_id or len(session_id) > 64:
                        return self._json(400, {"error": "ไม่พบรหัสอุปกรณ์"})
                    is_guest_staff = self._is_staff(room)
                    if guest_is_kicked(room, viewer) and not is_guest_staff:
                        return self._json(403, {"code": "kicked", "error": "ถูกเตะออกจากห้องแล้ว กรุณาสแกน QR ใหม่"})
                    if not touch_guest(room, session_id, page_id, bool(page_id)):
                        return self._json(409, {"code": "room_full", "error": "ห้องเต็มแล้ว กรุณาลองใหม่ภายหลัง"})
                    track_guest_device(room, session_id, viewer, query.get("name", ""))
                    bump(room)
                elif role == "host":
                    room["host_seen"] = time.time()
                return self._sse(
                    room, viewer, role == "host", role == "guest", session_id, page_id,
                    is_admin=role == "admin", admin_token=token,
                    admin_name=admin_name, admin_device=admin_device,
                )

            if path.startswith("/r/"):
                key = urllib.parse.unquote(path[len("/r/"):])
                room = get_room(key)
                invite = query.get("invite", "")
                expected = room.get("join_token", "") if room else ""
                if room and invite and expected and secrets.compare_digest(invite, expected):
                    nonce = secrets.token_urlsafe(24)
                    with room["cond"]:
                        proofs = room.setdefault("guest_rejoin_nonces", {})
                        now = time.time()
                        room["guest_rejoin_nonces"] = {
                            old_nonce: expires for old_nonce, expires in proofs.items() if expires >= now
                        }
                        room["guest_rejoin_nonces"][nonce] = now + 180
                    guest_path = f"{BASE_PATH}/r/{urllib.parse.quote(room['key'], safe='')}"
                    return self._redirect(guest_path, [self._guest_invite_cookie(room, invite),
                                                       self._guest_rejoin_cookie(room, nonce)])
                if not room:
                    return self._error_page(404, "404", "ไม่พบห้องนี้", "ลิงก์ห้องนี้อาจไม่ถูกต้อง หรือห้องถูกปิดไปแล้ว")
                if room and self._has_guest_invite(room):
                    return self._static("guest.html")
                return self._error_page(403, "403", "สแกน QR เพื่อเข้าห้อง", "ลิงก์นี้ยังไม่มีคำเชิญจากห้องเพลง ขอให้เจ้าของห้องเปิด QR บนจอใหญ่ แล้วสแกนด้วยมือถือเพื่อเข้าร่วม")
            if path.startswith("/host/"):
                return self._static("host.html")
            if path.startswith("/guide/"):
                name = path[len("/guide/") :]
                if re.fullmatch(r"[A-Za-z0-9._-]+", name or ""):
                    return self._static("guide/" + name)
                return self._error_page(404, "404", "ไม่พบหน้านี้", "ลิงก์นี้อาจไม่ถูกต้อง หรือหน้านี้ถูกย้ายไปแล้ว")
            if path in STATIC:
                return self._static(STATIC[path])

            if path.startswith("/fs/"):
                return self._json(404, {"error": "not found"})
            return self._error_page(404, "404", "ไม่พบหน้านี้", "ลิงก์นี้อาจไม่ถูกต้อง หรือหน้านี้ถูกย้ายไปแล้ว")
        except RoomClosed as exc:
            return self._room_closed(str(exc))
        except ConnectionError:
            self.close_connection = True
            return
        except Exception as exc:  # noqa: BLE001
            traceback.print_exc()
            return self._json(500, {"error": str(exc)})

    def do_POST(self):
        _sync_runtime_globals()
        try:
            parsed = urllib.parse.urlparse(self.path)
            path = parsed.path
            body = self._read_json()
            room = None


            if path.startswith("/fs/fak/"):
                room = get_room(body.get("room", ""))
                if not room:
                    return self._json(404, {"error": "ไม่พบห้อง"})
                if not self._can_access_room(room, body.get("token", "")):
                    return self._json(403, {"error": "กรุณาสแกน QR ของห้องก่อน"})
                if self._guest_kicked(room, body.get("clientId", ""), self._is_staff(room, body.get("token", ""))):
                    return self._json(403, {"code": "kicked", "error": "ถูกเตะออกจากห้องแล้ว กรุณาสแกน QR ใหม่"})
                voter_id = self._voter_id(room, body.get("token", ""))
                if path.rsplit("/", 1)[-1] in {"vote", "skip"} and not voter_id:
                    return self._json(401, {"error": "กรุณาเข้าห้องใหม่เพื่อยืนยันสิทธิ์โหวต"})
                return fak.handle(self, path, body, get_room, bump, advance, guests_online, voter_id)
            if path == "/fs/host/kick-guest":
                room = get_or_die(body.get("room", ""))
                if not self._is_staff(room, body.get("token", "")):
                    return self._json(403, {"error": "เฉพาะจอใหญ่หรือผู้ดูแลเท่านั้น"})
                device_id = body.get("clientId", "")
                kicked_sessions = kick_guest(room, device_id) if isinstance(device_id, str) else 0
                if not kicked_sessions:
                    return self._json(404, {"error": "ไม่พบผู้ฟังออนไลน์คนนี้"})
                return self._json(200, {"ok": True, "sessions": kicked_sessions})
            if path == "/fs/host/play-recommendation":
                room = get_or_die(body.get("room", ""))
                if not self._is_staff(room, body.get("token", "")):
                    return self._json(403, {"error": "เฉพาะจอใหญ่หรือผู้ดูแลเท่านั้น"})
                vid = body.get("videoId", "")
                if not isinstance(vid, str) or not VIDEO_ID_RE.fullmatch(vid):
                    return self._json(400, {"error": "ไม่พบเพลงที่เลือก"})
                age_status = _video_age_status(vid, timeout=5.0)
                if age_status is True:
                    return self._json(403, {"code": "age_restricted", "error": "วิดีโอนี้ถูกจำกัดอายุและเพิ่มเข้าห้องไม่ได้"})
                if age_status is None and not _was_recent_discovered_result(vid):
                    return self._json(503, {"code": "age_check_unavailable", "error": "ตรวจสอบข้อจำกัดอายุของวิดีโอไม่ได้ ลองใหม่อีกครั้ง"})
                info = {
                    "videoId": vid,
                    "title": _clean_str(body.get("title"), 200) or "YouTube video " + vid,
                    "author": _clean_str(body.get("author"), 100),
                    "duration": _num_dur(body.get("duration")),
                    "thumb": f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg",
                }
                with room["cond"]:
                    if (room.get("now") or {}).get("videoId") == vid:
                        return self._json(409, {"error": "เพลงนี้กำลังเล่นอยู่"})
                    queued = next((it for it in room["queue"] if it["videoId"] == vid), None)
                    if queued:
                        room["queue"].remove(queued)
                    item = queued or make_item(info, "")
                    room["queue"].insert(0, item)
                    advance(room)
                    room["auto_next"] = None
                    room["auto_status"] = "idle"
                    bump(room)
                return self._json(200, {"ok": True})
            if path == "/fs/guest/leave":
                room = get_room(body.get("room", ""))
                if not room or not self._has_guest_invite(room):
                    return self._json(403, {"error": "กรุณาสแกน QR ของห้องก่อน"})
                session_id, page_id = body.get("sessionId"), body.get("pageId")
                if room and isinstance(session_id, str) and isinstance(page_id, str):
                    leave_guest(room, session_id, page_id)
                return self._json(200, {"ok": True})
            if path == "/fs/add":
                room = get_or_die(body.get("room", ""))
                client_id = str(body.get("clientId") or "")[:64]
                session_id = body.get("sessionId") or client_id
                is_staff = self._is_staff(room, body.get("token", ""))
                if not is_staff and not self._has_guest_invite(room):
                    return self._json(403, {"error": "กรุณาสแกน QR ของห้องก่อน"})
                if not client_id and not is_staff:
                    return self._json(400, {"error": "ไม่พบรหัสอุปกรณ์ กรุณาโหลดหน้าใหม่แล้วลองอีกครั้ง"})
                if self._guest_kicked(room, client_id, is_staff):
                    return self._json(403, {"code": "kicked", "error": "ถูกเตะออกจากห้องแล้ว กรุณาสแกน QR ใหม่"})
                if not isinstance(session_id, str) or len(session_id) > 64:
                    return self._json(400, {"error": "ไม่พบรหัสอุปกรณ์"})
                page_id = body.get("pageId") or ""
                if not isinstance(page_id, str):
                    return self._json(400, {"error": "ไม่พบรหัสอุปกรณ์"})
                if client_id and not touch_guest(room, session_id, page_id, bool(page_id)) and not is_staff:
                    return self._json(409, {"code": "room_full", "error": "ห้องเต็มแล้ว กรุณาลองใหม่ภายหลัง"})
                if client_id and not is_staff:
                    track_guest_device(room, session_id, client_id, body.get("name", ""))
                if not room.get("accepting", True):
                    return self._json(403, {"error": "ห้องปิดรับเพลงชั่วคราว"})
                requester_name = "".join(
                    ch for ch in str(body.get("name") or "")
                    if ch >= " " and ch not in "<>\x7f"
                ).strip()[:24]
                if body.get("anonymous") is True and not is_staff:
                    requester_name = "ไม่ระบุตัวตน"
                if not is_staff and not requester_name:
                    return self._json(400, {"error": "ตั้งชื่อผู้ฟังก่อนเพิ่มเพลง"})
                info = None
                vid = None
                if body.get("url"):
                    vid = extract_video_id(body["url"])
                    if not vid:
                        return self._json(400, {"error": "ไม่รู้จักลิงก์ YouTube นี้"})
                elif body.get("videoId") and VIDEO_ID_RE.match(body["videoId"]):
                    vid = body["videoId"]
                else:
                    return self._json(400, {"error": "ไม่มีเพลงให้เพิ่ม"})
                age_status = _video_age_status(vid, timeout=5.0)
                if age_status is True:
                    return self._json(403, {"code": "age_restricted", "error": "วิดีโอนี้ถูกจำกัดอายุและเพิ่มเข้าห้องไม่ได้"})
                if age_status is None and not _was_recent_discovered_result(vid):
                    return self._json(503, {"code": "age_check_unavailable", "error": "ตรวจสอบข้อจำกัดอายุของวิดีโอไม่ได้ ลองใหม่อีกครั้ง"})
                # Use search-result or previously queued metadata immediately without a network lookup.
                cached = meta_cached(vid)
                if not cached and body.get("title"):
                    cached = {
                        "videoId": vid,
                        "title": _clean_str(body.get("title"), 200),
                        "author": _clean_str(body.get("author"), 100),
                        "duration": _num_dur(body.get("duration")),
                        "thumb": _clean_str(body.get("thumb"), 300),
                    }
                if cached:
                    info = dict(cached)
                    if info.get("title"):
                        meta_store(vid, info)
                else:
                    # Respond immediately with basic metadata, then fetch the canonical title in the background.
                    info = {
                        "videoId": vid,
                        "title": "YouTube video " + vid,
                        "author": "",
                        "duration": _num_dur(body.get("duration")),
                        "thumb": f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg",
                    }
                if len(room["queue"]) >= MAX_QUEUE:
                    return self._json(413, {"error": "คิวเต็มแล้ว"})
                item = make_item(info, client_id, requester_name)
                with room["cond"]:
                    if not room.get("accepting", True):
                        return self._json(403, {"error": "ห้องปิดรับเพลงชั่วคราว"})
                    if not body.get("allowDuplicate"):
                        candidates = []
                        if room.get("now"):
                            candidates.append((room["now"], "กำลังเล่น"))
                        candidates.extend((queued, "อยู่ในคิว") for queued in room["queue"])
                        from_history = body.get("fromHistory") is True
                        candidates.extend(
                            (played, "เพิ่งเล่นไป")
                            for played in reversed(room.get("played", [])[-30:])
                            if not (from_history and played.get("videoId") == vid)
                        )
                        incoming_title = _title_key(info.get("title", ""))
                        duplicate = next((
                            (existing, where) for existing, where in candidates
                            if existing.get("videoId") == vid
                            or (len(incoming_title) >= 5
                                and _title_key(existing.get("title", "")) == incoming_title)
                        ), None)
                        if duplicate:
                            existing, where = duplicate
                            return self._json(409, {
                                "error": f"เพลงนี้{where}แล้ว",
                                "duplicate": True,
                                "match": {key: existing.get(key, "") for key in ("title", "author", "videoId", "thumb")} | {"where": where},
                            })
                    limit = max(1, min(10, int(room.get("song_limit", 3))))
                    mine_count = sum(1 for queued in room["queue"] if client_id and queued.get("by") == client_id)
                    if client_id and not is_staff and mine_count >= limit:
                        return self._json(429, {"error": "คิวของคุณเต็มแล้ว ลบเพลงที่รอก่อนเพิ่มใหม่"})
                    fak.added(room, item)
                    pos = 0
                    if room["now"] is None and host_active(room) and not room["queue"]:
                        room["now"] = item
                        room["playing"] = True
                        room["pos"] = 0.0
                        room["at"] = time.time()
                        room["dur"] = item.get("duration") or 0
                    else:
                        room["queue"].append(item)
                        pos = len(room["queue"])
                    bump(room)
                if not cached:
                    enrich_item(room, item)   # Fetch the canonical title and artwork only after it is accepted.
                return self._json(200, {"item": decorated(item, client_id), "pos": pos})

            if path == "/fs/remove":
                room = get_or_die(body.get("room", ""))
                is_staff = self._is_staff(room, body.get("token", ""))
                if not is_staff and not self._has_guest_invite(room):
                    return self._json(403, {"error": "กรุณาสแกน QR ของห้องก่อน"})
                if self._guest_kicked(room, body.get("clientId", ""), is_staff):
                    return self._json(403, {"code": "kicked", "error": "ถูกเตะออกจากห้องแล้ว กรุณาสแกน QR ใหม่"})
                item_id = body.get("id", "")
                idx = next((i for i, it in enumerate(room["queue"]) if it["id"] == item_id), None)
                if idx is None:
                    return self._json(404, {"error": "ไม่พบเพลงนี้ในคิว"})
                item = room["queue"][idx]
                allowed = bool(body.get("clientId")) and item.get("by") == body.get("clientId")
                allowed = allowed or is_staff
                if not allowed:
                    return self._json(403, {"error": "ลบได้เฉพาะเพลงของตัวเองเท่านั้น"})
                room["queue"].pop(idx)
                bump(room)
                return self._json(200, public_state(room, body.get("clientId", "")))

            if path == "/fs/skip":
                room = get_or_die(body.get("room", ""))
                is_staff = self._is_staff(room, body.get("token", ""))
                if not is_staff and not self._has_guest_invite(room):
                    return self._json(403, {"error": "กรุณาสแกน QR ของห้องก่อน"})
                if self._guest_kicked(room, body.get("clientId", ""), is_staff):
                    return self._json(403, {"code": "kicked", "error": "ถูกเตะออกจากห้องแล้ว กรุณาสแกน QR ใหม่"})
                with room["cond"]:
                    now = room["now"]
                    if not now:
                        return self._json(400, {"error": "ยังไม่มีเพลงกำลังเล่นอยู่"})
                    if body.get("id") and body.get("id") != now["id"]:
                        return self._json(409, {"error": "เพลงนั้นไม่ได้กำลังเล่น"})
                    allowed = bool(body.get("clientId")) and now.get("by") == body.get("clientId")
                    allowed = allowed or is_staff
                    if not allowed:
                        return self._json(
                            403, {"error": "ข้ามได้เฉพาะเจ้าของเพลง จอใหญ่ หรือผู้ดูแลเท่านั้น"}
                        )
                    advance(room)
                    bump(room)
                    state = public_state(room, body.get("clientId", ""))
                return self._json(200, state)

            if path == "/fs/previous":
                room = get_or_die(body.get("room", ""))
                with room["cond"]:
                    if not self._is_staff(room, body.get("token", "")):
                        return self._json(403, {"error": "ย้อนเพลงได้เฉพาะจอใหญ่หรือผู้ดูแล"})
                    current = room.get("now")
                    if body.get("id") and (not current or body["id"] != current["id"]):
                        return self._json(409, {"error": "เพลงปัจจุบันเปลี่ยนแล้ว กรุณาลองอีกครั้ง"})
                    played = room.setdefault("played", [])
                    if not played:
                        return self._json(409, {"error": "ยังไม่มีเพลงก่อนหน้าให้ย้อน"})
                    previous = dict(played.pop())
                    previous.pop("playedAt", None)
                    if current:
                        room["queue"].insert(0, dict(current))
                    room["now"] = previous
                    room["playing"] = True
                    room["pos"] = 0.0
                    room["at"] = time.time()
                    room["dur"] = previous.get("duration") or 0
                    room["play_guard_until"] = time.time() + 8
                    room["auto_next"] = None
                    room["auto_status"] = "idle"
                    bump(room)
                    state = public_state(room, "")
                return self._json(200, state)

            if path == "/fs/host/claim":
                key = room_key(body.get("room", ""))
                password = body.get("password", "")
                if not valid_name(key):
                    return self._json(
                        400,
                        {
                            "error": "ชื่อห้องใช้ได้ 1-40 ตัวอักษร ห้ามมีอักขระพัง URL เช่น / ? # % & = + : ; \" < > | และห้ามเป็นจุดล้วน"
                        },
                    )
                if not isinstance(password, str) or not password:
                    return self._json(400, {"error": "ต้องตั้งรหัสผ่าน"})
                rl_tag = f"pw|{key}"   # Apply the limit across the service, not per IP (shared networks may share an IP).
                if rate_limited(rl_tag):
                    return self._json(429, {"error": "ลองอีกครั้งในอีกสักครู่"})
                room = get_room(key)
                if (room is None or room["closed"]) and not 6 <= len(password) <= 128:
                    return self._json(400, {"error": "รหัสผ่านห้องใหม่ต้องมี 6-128 ตัวอักษร"})
                guest_limit = body.get("guestLimit", (room or {}).get("guest_limit", 0) if room and not room["closed"] else 0)
                if not valid_guest_limit(guest_limit):
                    return self._json(400, {"error": "จำนวนผู้เข้าร่วมต้องเป็นจำนวนเต็ม 0-1000"})
                created = False
                if room is not None and room["closed"]:
                    # a closed (collapsed) room must never block its key —
                    # drop it so a brand-new room can use the same name
                    with LOCK:
                        ROOMS.pop(key, None)
                    save_rooms()
                    room = None
                if not room:
                    room = new_room(key, _hash_password(password))
                    with LOCK:
                        ROOMS[key] = room
                    created = True
                elif not _verify_password(password, room["password"]):
                    rate_fail(rl_tag)
                    return self._json(403, {"error": "รหัสห้องไม่ถูกต้อง"})
                elif host_active(room) and not body.get("force"):
                    return self._json(409, {"error": "ห้องนี้มีจอใหญ่อยู่แล้ว"})
                try:
                    vote_percent = int(body.get("votePercent", room.get("vote_percent", 50)))
                except (TypeError, ValueError):
                    return self._json(400, {"error": "เปอร์เซ็นต์โหวตต้องเป็นตัวเลข 1-100"})
                if not 1 <= vote_percent <= 100:
                    return self._json(400, {"error": "เปอร์เซ็นต์โหวตต้องอยู่ระหว่าง 1-100"})
                try:
                    song_limit = int(body.get("songLimit", room.get("song_limit", 3)))
                except (TypeError, ValueError):
                    return self._json(400, {"error": "จำกัดเพลงต่อคนได้ตั้งแต่ 1-10 เพลง"})
                if not 1 <= song_limit <= 10:
                    return self._json(400, {"error": "จำกัดเพลงต่อคนได้ตั้งแต่ 1-10 เพลง"})
                room["vote_percent"] = vote_percent
                room["autoplay_enabled"] = bool(body.get("autoplay", room.get("autoplay_enabled", True)))
                room["song_limit"] = song_limit
                with room["cond"]:
                    room["guest_limit"] = guest_limit
                if not room["autoplay_enabled"]:
                    room["auto_next"] = None
                    room["auto_status"] = "off"
                elif room.get("auto_status") == "off":
                    room["auto_status"] = "idle"
                # Reclaiming the screen with the same room password keeps existing
                # room admins signed in. A recreated room starts with no admins.
                room["summary_display"] = False
                room["summary_page"] = 0
                host_raw = secrets.token_urlsafe(16)
                room["host_token_hash"] = _hash_token(host_raw)
                room["host_seen"] = time.time()
                bump(room)
                return self._json(
                    200,
                    {
                        "room": room["key"],
                        "token": host_raw,
                        "created": created,
                        "votePercent": room["vote_percent"],
                        "autoplay": room["autoplay_enabled"],
                        "songLimit": room["song_limit"],
                        "guestLimit": room["guest_limit"],
                        "cmdSeq": room["cmd_seq"],
                        "joinUrl": self._join_invite_url(room),
                    },
                    cookies=[self._set_auth_cookie(room["key"], host_raw, "host")],
                )

            if path == "/fs/host/rotate-invite":
                room = get_or_die(body.get("room", ""))
                if not self._is_staff(room, body.get("token", "")):
                    return self._json(403, {"error": "เฉพาะจอใหญ่หรือผู้ดูแลเท่านั้นที่เปลี่ยนรหัสเชิญได้"})
                room["join_token"] = secrets.token_urlsafe(24)
                room.pop("join_token_previous", None)
                bump(room)
                return self._json(200, {"ok": True, "joinUrl": self._join_invite_url(room)})

            if path == "/fs/host/move":
                room = get_or_die(body.get("room", ""))
                if not self._is_staff(room, body.get("token", "")):
                    return self._json(403, {"error": "เฉพาะจอใหญ่หรือผู้ดูแลเท่านั้น"})
                idx = next(
                    (i for i, it in enumerate(room["queue"]) if it["id"] == body.get("id")), None
                )
                if idx is None:
                    return self._json(404, {"error": "ไม่พบเพลงนี้ในคิว"})
                to = idx - 1 if body.get("to") == "up" else idx + 1
                to = max(0, min(len(room["queue"]) - 1, to))
                item = room["queue"].pop(idx)
                room["queue"].insert(to, item)
                bump(room)
                return self._json(200, "ok")

            if path == "/fs/host/clear":
                room = get_or_die(body.get("room", ""))
                if not self._is_staff(room, body.get("token", "")):
                    return self._json(403, {"error": "เฉพาะจอใหญ่หรือผู้ดูแลเท่านั้น"})
                with room["cond"]:
                    cleared = copy.deepcopy(room["queue"])
                    if not cleared:
                        return self._json(409, {"error": "คิวว่าง ไม่มีเพลงให้ล้าง"})
                    expires_at = time.time() + QUEUE_CLEAR_UNDO_SECONDS
                    room["clear_undo"] = {"queue": cleared, "expiresAt": expires_at}
                    room["queue"] = []
                    bump(room)
                return self._json(200, {"count": len(cleared), "expiresAt": expires_at})

            if path == "/fs/host/undo-clear":
                room = get_or_die(body.get("room", ""))
                if not self._is_staff(room, body.get("token", "")):
                    return self._json(403, {"error": "เฉพาะจอใหญ่หรือผู้ดูแลเท่านั้น"})
                with room["cond"]:
                    snapshot = room.get("clear_undo")
                    if not snapshot or float(snapshot.get("expiresAt", 0)) < time.time():
                        room["clear_undo"] = None
                        return self._json(409, {"error": "หมดเวลายกเลิกการล้างคิวแล้ว"})
                    restored = snapshot.get("queue", [])
                    if len(restored) + len(room["queue"]) > MAX_QUEUE:
                        return self._json(413, {"error": "คิวปัจจุบันเต็มเกินกว่าจะกู้คืนได้"})
                    room["queue"] = restored + room["queue"]
                    room["clear_undo"] = None
                    bump(room)
                return self._json(200, {"count": len(restored)})

            if path == "/fs/host/lyrics-options":
                room = get_or_die(body.get("room", ""))
                if not self._is_host(room, body.get("token", "")):
                    return self._json(403, {"error": "เฉพาะจอใหญ่เท่านั้น"})
                if body.get("trackId") != (room.get("now") or {}).get("id"):
                    return self._json(400, {"error": "เพลงเปลี่ยนแล้ว"})
                items = body.get("items", [])
                if not isinstance(items, list) or len(items) > 30 or any(
                    not isinstance(item, dict) or not isinstance(item.get("key"), str)
                    or not isinstance(item.get("label"), str) or len(item["key"]) > 500
                    or len(item["label"]) > 100 for item in items
                ):
                    return self._json(400, {"error": "รายการแหล่งเนื้อเพลงไม่ถูกต้อง"})
                offset = body.get("offset", 0)
                if type(offset) not in (int, float) or not -120 <= offset <= 120:
                    return self._json(400, {"error": "ค่าซิงก์ไม่ถูกต้อง"})
                options = {"trackId": body.get("trackId"), "items": [{"key": i["key"], "label": i["label"]} for i in items],
                           "selected": body.get("selected"), "offset": offset}
                if options != room.get("lyrics_options"):
                    room["lyrics_options"] = options
                    bump(room)
                return self._json(200, "ok")

            if path == "/fs/host/pos":
                room = get_room(body.get("room", ""))
                if not room:
                    return self._json(401, {"error": "ไม่ใช่จอใหญ่ของห้องนี้"})
                with room["cond"]:
                    if not self._is_host(room, body.get("token", "")):
                        return self._json(401, {"error": "ไม่ใช่จอใหญ่ของห้องนี้"})
                    if room["closed"]:
                        raise RoomClosed(room["closed"])
                    room["host_seen"] = time.time()
                    self._update_playback(room, body)
                return self._json(200, "ok")

            if path == "/fs/host/summary-display":
                room = get_or_die(body.get("room", ""))
                if not self._is_staff(room, body.get("token", "")):
                    return self._json(403, {"error": "เฉพาะจอใหญ่หรือผู้ดูแลเท่านั้น"})
                if not isinstance(body.get("on"), bool):
                    return self._json(400, {"error": "ค่าการแสดงสรุปไม่ถูกต้อง"})
                if "page" in body and (type(body["page"]) is not int or body["page"] not in (0, 1)):
                    return self._json(400, {"error": "หน้าสรุปไม่ถูกต้อง"})
                with room["cond"]:
                    if not body["on"] or not room.get("summary_display"):
                        room["summary_page"] = 0
                    if body["on"] and "page" in body:
                        room["summary_page"] = body["page"]
                    room["summary_display"] = body["on"]
                    bump(room)
                return self._json(200, {"on": body["on"], "page": room["summary_page"]})

            if path == "/fs/host/accepting":
                room = get_or_die(body.get("room", ""))
                if not self._is_staff(room, body.get("token", "")):
                    return self._json(403, {"error": "เฉพาะจอใหญ่หรือผู้ดูแลเท่านั้น"})
                with room["cond"]:
                    room["accepting"] = bool(body.get("on", True))
                bump(room)
                return self._json(200, "ok")

            if path == "/fs/host/settings":
                room = get_or_die(body.get("room", ""))
                if not self._is_staff(room, body.get("token", "")):
                    return self._json(403, {"error": "เฉพาะจอใหญ่หรือผู้ดูแลเท่านั้น"})
                vote_percent = room.get("vote_percent", 50)
                song_limit = room.get("song_limit", 3)
                guest_limit = body.get("guestLimit", room.get("guest_limit", 0))
                if not valid_guest_limit(guest_limit):
                    return self._json(400, {"error": "จำนวนผู้เข้าร่วมต้องเป็นจำนวนเต็ม 0-1000"})
                if "votePercent" in body:
                    try:
                        vote_percent = int(body["votePercent"])
                    except (TypeError, ValueError):
                        return self._json(400, {"error": "เปอร์เซ็นต์โหวตต้องเป็นตัวเลข 1-100"})
                    if not 1 <= vote_percent <= 100:
                        return self._json(400, {"error": "เปอร์เซ็นต์โหวตต้องอยู่ระหว่าง 1-100"})
                if "songLimit" in body:
                    try:
                        song_limit = int(body["songLimit"])
                    except (TypeError, ValueError):
                        return self._json(400, {"error": "จำกัดเพลงต่อคนได้ตั้งแต่ 1-10 เพลง"})
                    if not 1 <= song_limit <= 10:
                        return self._json(400, {"error": "จำกัดเพลงต่อคนได้ตั้งแต่ 1-10 เพลง"})
                if "autoplay" in body and not isinstance(body["autoplay"], bool):
                    return self._json(400, {"error": "ค่าการเล่นเพลงแนะนำไม่ถูกต้อง"})
                display = None
                if "displaySettings" in body:
                    incoming = body["displaySettings"]
                    if not isinstance(incoming, dict):
                        return self._json(400, {"error": "การตั้งค่าการแสดงผลไม่ถูกต้อง"})
                    display = dict(room.get("display_settings") or {})
                    for name in ("normalScale", "fullscreenScale"):
                        if name in incoming:
                            value = incoming[name]
                            if type(value) not in (int, float) or not 70 <= value <= 200:
                                return self._json(400, {"error": "ขนาดเนื้อเพลงต้องอยู่ระหว่าง 70-200%"})
                            display[name] = value
                    if "lyricsEnabled" in incoming:
                        if not isinstance(incoming["lyricsEnabled"], bool):
                            return self._json(400, {"error": "ค่าเนื้อเพลงไม่ถูกต้อง"})
                        display["lyricsEnabled"] = incoming["lyricsEnabled"]
                    if "speed" in incoming:
                        if incoming["speed"] not in (0.5, 0.75, 1, 1.25, 1.5, 2):
                            return self._json(400, {"error": "ความเร็วคลิปไม่ถูกต้อง"})
                        display["speed"] = incoming["speed"]
                    if "volume" in incoming:
                        value = incoming["volume"]
                        if type(value) not in (int, float) or not 0 <= value <= 100:
                            return self._json(400, {"error": "ระดับเสียงไม่ถูกต้อง"})
                        display["volume"] = value
                    if "muted" in incoming:
                        if not isinstance(incoming["muted"], bool):
                            return self._json(400, {"error": "ค่าเสียงไม่ถูกต้อง"})
                        display["muted"] = incoming["muted"]
                    if "qrHidden" in incoming:
                        if not isinstance(incoming["qrHidden"], bool):
                            return self._json(400, {"error": "ค่าการแสดง QR ไม่ถูกต้อง"})
                        display["qrHidden"] = incoming["qrHidden"]
                room["vote_percent"] = vote_percent
                room["song_limit"] = song_limit
                with room["cond"]:
                    room["guest_limit"] = guest_limit
                if display is not None and display != room.get("display_settings"):
                    room["display_settings"] = display
                    room["display_revision"] = room.get("display_revision", 0) + 1
                if "autoplay" in body:
                    room["autoplay_enabled"] = bool(body["autoplay"])
                    if not room["autoplay_enabled"]:
                        room["auto_next"] = None
                        room["auto_status"] = "off"
                    elif room.get("auto_status") == "off":
                        room["auto_status"] = "idle"
                bump(room)
                return self._json(200, public_state(room, ""))

            if path == "/fs/host/password":
                room = get_or_die(body.get("room", ""))
                current_password = body.get("currentPassword")
                new_password = body.get("newPassword")
                if not isinstance(current_password, str) or not current_password or len(current_password) > 1024:
                    return self._json(400, {"error": "กรอกรหัสผ่านปัจจุบันก่อน"})
                if not isinstance(new_password, str) or not new_password or len(new_password) > 128:
                    return self._json(400, {"error": "กรอกรหัสผ่านใหม่ไม่เกิน 128 ตัวอักษร"})
                if len(new_password) < 6:
                    return self._json(400, {"error": "รหัสผ่านใหม่ต้องมี 6-128 ตัวอักษร"})
                rate_tag = f"pw-change|{room['key']}"
                with room["cond"]:
                    if room["closed"]:
                        raise RoomClosed(room["closed"])
                    if not self._is_staff(room, body.get("token", "")):
                        return self._json(403, {"error": "เฉพาะจอใหญ่หรือผู้ดูแลเท่านั้น"})
                    if rate_limited(rate_tag):
                        return self._json(429, {"error": "ลองเปลี่ยนรหัสอีกครั้งในอีกสักครู่"})
                    if not _verify_password(current_password, room["password"]):
                        rate_fail(rate_tag)
                        return self._json(403, {"error": "รหัสผ่านปัจจุบันไม่ถูกต้อง"})
                    room["password"] = _hash_password(new_password)
                    admin_sessions = room.setdefault("admin_sessions", {})
                    for session in admin_sessions.values():
                        record_admin_departure(room, session)
                    revoked_admins = len(room.get("admins", {}))
                    room["admins"].clear()
                    admin_sessions.clear()
                    room.setdefault("admin_departing", {}).clear()
                    bump(room)
                save_rooms()
                return self._json(200, {"ok": True, "revokedAdmins": revoked_admins})

            if path == "/fs/host/cmd":
                room = get_or_die(body.get("room", ""))
                if not self._is_staff(room, body.get("token", "")):
                    return self._json(403, {"error": "เฉพาะจอใหญ่หรือผู้ดูแลเท่านั้น"})
                action = body.get("action", "")
                if action not in ("toggle", "restart", "volup", "voldown", "fullscreen", "video_fullscreen", "set_volume", "seek", "lyrics_offset", "lyrics_source"):
                    return self._json(400, {"error": "ไม่รู้จักคำสั่งนี้"})
                value = None
                if action in ("set_volume", "seek"):
                    try:
                        value = max(0, min(100 if action == "set_volume" else 86400, float(body.get("value", 0))))
                    except (TypeError, ValueError):
                        return self._json(400, {"error": "ค่าไม่ถูกต้อง"})
                if action == "lyrics_offset":
                    incoming = body.get("value")
                    if not isinstance(incoming, dict) or not room.get("now") or incoming.get("videoId") != room["now"].get("videoId"):
                        return self._json(400, {"error": "เพลงที่กำลังเล่นเปลี่ยนแล้ว"})
                    try:
                        offset = max(-120, min(120, float(incoming.get("offset", 0))))
                    except (TypeError, ValueError):
                        return self._json(400, {"error": "ค่าซิงก์ไม่ถูกต้อง"})
                    value = {"videoId": incoming["videoId"], "offset": round(offset, 1)}
                if action == "lyrics_source":
                    incoming = body.get("value")
                    options = room.get("lyrics_options") or {}
                    if not isinstance(incoming, dict) or incoming.get("trackId") != (room.get("now") or {}).get("id") or not any(
                        item.get("key") == incoming.get("key") for item in options.get("items", [])
                    ):
                        return self._json(400, {"error": "แหล่งเนื้อเพลงเปลี่ยนแล้ว"})
                    value = {"trackId": incoming["trackId"], "key": incoming["key"]}
                with room["cond"]:
                    room["cmd"] = action
                    room["cmd_value"] = value
                    room["cmd_seq"] += 1
                    history = room.setdefault("cmd_history", [])
                    history.append({"action": action, "value": value, "seq": room["cmd_seq"]})
                    del history[:-64]
                    bump(room)
                return self._json(200, "ok")

            if path == "/fs/admin/leave":
                room = get_room(body.get("room", ""))
                token = body.get("token", "")
                page_id = body.get("pageId", "")
                if not room or not self._is_admin(room, token):
                    return self._json(401, {"error": "โทเคนผู้ดูแลไม่ถูกต้อง"})
                if not isinstance(page_id, str) or not page_id or len(page_id) > 64:
                    return self._json(400, {"error": "ไม่พบรหัสหน้าแอดมิน"})
                leave_admin(room, token, page_id)
                return self._json(200, "ok")

            if path == "/fs/admin/logout":
                room = get_room(body.get("room", ""))
                token = body.get("token", "")
                if not room or not self._is_admin(room, token):
                    return self._json(401, {"error": "สิทธิ์ผู้ดูแลหมดอายุแล้ว"})
                revoke_admin(room, token)
                return self._json(200, {"ok": True}, cookies=[self._clear_auth_cookie(room["key"], "admin")])

            if path == "/fs/admin/login":
                room = get_or_die(body.get("room", ""))
                rl_tag = f"pw|{room['key']}"   # Share the same rate-limit bucket as room creation.
                if rate_limited(rl_tag):
                    return self._json(429, {"error": "ลองอีกครั้งในอีกสักครู่"})
                if not _verify_password(body.get("password", ""), room["password"]):
                    rate_fail(rl_tag)
                    return self._json(403, {"error": "รหัสห้องไม่ถูกต้อง"})
                token = secrets.token_urlsafe(16)
                with room["cond"]:
                    room["admins"][_hash_token(token)] = time.time()
                schedule_save()
                return self._json(
                    200,
                    {"token": token},
                    cookies=[self._set_auth_cookie(room["key"], token, "admin")],
                )

            if path == "/fs/admin/close":
                room = get_room(body.get("room", ""))
                if not room:
                    return self._json(404, {"error": "ไม่พบห้องชื่อนี้"})
                if not self._is_staff(room, body.get("token", "")):
                    return self._json(403, {"error": "เฉพาะจอใหญ่หรือผู้ดูแลเท่านั้น"})
                reason = close_room(room, "admin")
                if reason != "admin":
                    return self._room_closed(reason)
                return self._json(200, "ok")

            return self._json(404, {"error": "not found"})
        except RoomClosed as exc:
            return self._room_closed(str(exc))
        except LookupError as exc:
            return self._json(404, {"error": str(exc)})
        except ValueError as exc:
            return self._json(400, {"error": str(exc)})
        except ConnectionError:
            self.close_connection = True
            return
        except Exception as exc:  # noqa: BLE001
            traceback.print_exc()
            return self._json(500, {"error": str(exc)})

    # ---- helpers --------------------------------------------------------- #

    def _room_closed(self, reason: str):
        return self._json(410, {"error": "ห้องนี้ถูกปิดแล้ว", "reason": reason})

    def _update_playback(self, room: dict, body: dict):
        now_id = (room["now"] or {}).get("id")
        sequenced = "revision" in body
        control = sequenced and "playing" in body
        revision = body.get("revision")
        if sequenced:
            if type(revision) is not int or revision < 0 or not body.get("id"):
                raise ValueError("ข้อมูลการเล่นไม่ถูกต้อง")
            if body["id"] != now_id:
                return  # A seek, pause, or end report arrived after the room moved on.
            current_revision = room["playback_revision"]
            if control and revision <= current_revision:
                return  # Late or repeated command.
            if not control and revision != current_revision:
                return  # Position sample from before a command, or before it arrived.

        snapshot = (room["playing"], room["fullscreen"], room.get("fullscreen_mode", ""), room.get("dur"), room.get("last_skip"), now_id)
        seek_jump = False
        if "pos" in body:
            incoming = max(0.0, float(body.get("pos") or 0))
            expected = float(room.get("pos") or 0) + (
                (time.time() - float(room.get("at") or 0)) if room.get("playing") else 0.0
            )
            seek_jump = abs(incoming - expected) > 2.5
            room["pos"] = incoming
            room["at"] = time.time()
        if body.get("dur"):
            room["dur"] = float(body["dur"])
        if "fullscreen" in body:
            room["fullscreen"] = bool(body["fullscreen"])
            if body.get("fullscreenMode") in ("", "page", "video"):
                room["fullscreen_mode"] = body["fullscreenMode"]
        if "playing" in body:
            playing = bool(body["playing"])
            # Older Host clients report transient pauses while the next video loads.
            guard = (
                not control
                and not playing
                and time.time() < float(room.get("play_guard_until") or 0)
                and float(body.get("pos") or 0) < 3
            )
            if not guard:
                room["playing"] = playing
            if control:
                room["playback_revision"] = revision
        if body.get("error") and room["now"]:
            room["last_skip"] = {"at": time.time()}
        if body.get("ended") and room["now"]:
            advance(room)
        current = (
            room["playing"],
            room["fullscreen"],
            room.get("fullscreen_mode", ""),
            room.get("dur"),
            room.get("last_skip"),
            (room["now"] or {}).get("id"),
        )
        if control or seek_jump or current != snapshot:
            bump(room)
        else:
            schedule_save()

    def _static(self, filename: str):
        file_path = PUBLIC_DIR / filename
        if not file_path.is_file():
            return self._error_page(404, "404", "ไม่พบหน้านี้", "ลิงก์นี้อาจไม่ถูกต้อง หรือหน้านี้ถูกย้ายไปแล้ว")
        body = file_path.read_bytes()
        if filename in ("index.html", "how-to.html", "sitemap.xml", "robots.txt"):
            origin = self._public_origin().encode("utf-8")
            body = body.replace(b"__FAKSONG_PUBLIC_URL__", origin)
        return self._send(200, body, CONTENT_TYPES.get(file_path.suffix, "application/octet-stream"))

    def _qr(self, data: str):
        data = (data or "").strip()[:600] or self._public_origin()
        qr = qrcode.QRCode(error_correction=qrcode.constants.ERROR_CORRECT_M, box_size=10, border=1)
        qr.add_data(data)
        qr.make(fit=True)
        img = qr.make_image(image_factory=qrcode.image.svg.SvgPathImage)
        return self._send(200, img.to_string(), "image/svg+xml")

    def _sse(self, room: dict, viewer: str, is_host: bool = False, is_guest: bool = False,
             session_id: str = "", page_id: str = "", is_admin: bool = False,
             admin_token: str = "", admin_name: str = "", admin_device: str = ""):
        self.send_response(200)
        self._security_headers()
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Connection", "keep-alive")
        self.send_header("X-Accel-Buffering", "no")
        self.end_headers()
        self.wfile.write(b"retry: 2000\n\n")
        self.wfile.flush()

        cond = room["cond"]
        last_seq = -1
        try:
            while True:
                # An open server-to-client stream does not prove the browser is
                # still present. Browser polls renew the lease for modern clients.
                if is_guest and guest_is_kicked(room, viewer):
                    self.wfile.write(b'event: closed\ndata: {"reason":"kicked"}\n\n')
                    self.wfile.flush()
                    return
                if is_guest and not touch_guest(room, session_id, page_id, bool(page_id),
                                                update_seen=not bool(page_id)):
                    if page_id:
                        return  # The page left or was replaced by a reload.
                    self.wfile.write(b'event: closed\ndata: {"reason":"room_full"}\n\n')
                    self.wfile.flush()
                    return
                if is_host:
                    room["host_seen"] = time.time()
                if is_admin:
                    if not touch_admin(room, admin_token, page_id, admin_name, admin_device):
                        return
                expire_admin_sessions(room)
                payload = None
                with cond:
                    if not room["closed"] and room["seq"] == last_seq:
                        cond.wait(timeout=5)
                    closed = room["closed"]
                    if not closed and room["seq"] != last_seq:
                        last_seq = room["seq"]
                        state = public_state(
                            room, viewer, include_admins=is_host or is_admin or self._is_staff(room)
                        )
                        if is_guest:
                            state["admin"] = self._is_admin(room)
                        payload = json.dumps(state)
                if closed:
                    self.wfile.write(
                        b"event: closed\ndata: "
                        + json.dumps({"reason": closed}).encode()
                        + b"\n\n"
                    )
                    self.wfile.flush()
                    return
                if payload:
                    self.wfile.write(b"event: state\ndata: " + payload.encode("utf-8") + b"\n\n")
                else:
                    self.wfile.write(b": ping\n\n")
                self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, OSError):
            pass
        finally:
            if is_guest and session_id and page_id:
                leave_guest(room, session_id, page_id)
            if is_admin and admin_token and page_id:
                leave_admin(room, admin_token, page_id)
            self.close_connection = True
