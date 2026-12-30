#!/usr/bin/env python3
"""FakSong — "Music Shooter"-style party jukebox.

Guests join with a room key (or QR) and shoot songs (link = instant queue,
text = YouTube Music search). The big screen (host page) plays the previews
(youtube preview player, left) with the queue always live on the right.
An admin password gives remote control from any device.

Pure Python stdlib + qrcode. Live updates over Server-Sent Events.
"""

import hashlib
import copy
import json
import os
import re
import secrets
import sys
import threading
import time
import traceback
import urllib.parse
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from cryptography.fernet import Fernet, InvalidToken
import qrcode
import qrcode.image.svg

import fak

BASE_DIR = Path(__file__).resolve().parent
PUBLIC_DIR = BASE_DIR / "public"
ROOMS_FILE = Path(os.environ.get("FAKSONG_ROOMS_FILE") or BASE_DIR / "rooms.json")
ROOMS_FORMAT = b"FakSong encrypted rooms v1\n"
YOUTUBE_API_KEY = os.environ.get("FAKSONG_YOUTUBE_API_KEY", "").strip()
ROOMS_ENCRYPTION_KEY = os.environ.get("FAKSONG_ENCRYPTION_KEY", "").strip().encode("ascii")

HOST = os.environ.get("FAKSONG_HOST", "0.0.0.0")
PORT = int(os.environ.get("PORT", os.environ.get("FAKSONG_PORT", "8080")))
PUBLIC_URL = (
    os.environ.get("FAKSONG_PUBLIC_URL")
    or os.environ.get("RENDER_EXTERNAL_URL")
    or ""
).rstrip("/")
BASE_PATH = (os.environ.get("FAKSONG_BASE") or "").rstrip("/")   # Set this when the app is hosted below a path such as /music.

UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/120.0 Safari/537.36"
)

VIDEO_ID_RE = re.compile(r"^[A-Za-z0-9_-]{11}$")
# Characters that would break room URLs or QR codes.
NAME_BAD_RE = re.compile(r'[/\\?#%&=+:;@$^*"<>|{}\[\]`]')
MAX_QUEUE = 300
QUEUE_CLEAR_UNDO_SECONDS = 15
GUEST_STALE = 75          # allow throttled background tabs; fallback if leave is lost
GUEST_LEAVE_GRACE = 3     # allow a reload to reclaim its slot
ADMIN_STALE = 75          # Admin presence is renewed by the authenticated event stream.

LYRICS_CACHE = {}
LYRICS_CANDIDATES_CACHE = {}
LYRICS_CACHE_LOCK = threading.Lock()
LYRICS_CANDIDATES_POOL = ThreadPoolExecutor(max_workers=8, thread_name_prefix="lyrics-options")
LYRICS_CACHE_TTL = 6 * 60 * 60
LYRICS_CANDIDATES_CACHE_TTL = 30 * 60
LYRICS_MISS_CACHE_TTL = 2 * 60
LYRICS_UA = "FakSong/1.0 (https://github.com/zpleum/FakSong)"
AGE_LOCK = threading.Lock()
AGE_CACHE = {}
DISCOVERED_RESULT_CACHE = {}
AGE_CHECK_POOL = ThreadPoolExecutor(max_workers=8, thread_name_prefix="youtube-age")
AGE_CACHE_TTL = 6 * 60 * 60
AGE_UNKNOWN_TTL = 10
DISCOVERED_RESULT_TTL = 15 * 60



import lyrics_service as _lyrics_service
_lyrics_service.configure(sys.modules[__name__])
for _name in dir(_lyrics_service):
    if _name.startswith("_lyrics") or _name in ("find_lyrics", "find_lyrics_candidates", "LYRICS_PROVIDERS"):
        globals()[_name] = getattr(_lyrics_service, _name)
del _name


# ---------------- Security: password hashing and brute-force protection ----------------

def _hash_token(token: str) -> str:
    return hashlib.sha256(("fs.tok." + (token or "")).encode("utf-8")).hexdigest()


def _hash_password(password: str, salt: bytes | None = None) -> dict:
    salt = salt or secrets.token_bytes(16)
    key = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=2 ** 14, r=8, p=1, maxmem=2 ** 25)
    return {"salt": salt.hex(), "hash": key.hex()}


def _verify_password(password: str, saved) -> bool:
    try:
        if isinstance(saved, dict) and saved.get("salt") and saved.get("hash"):
            salt = bytes.fromhex(saved["salt"])
            key = hashlib.scrypt((password or "").encode("utf-8"), salt=salt, n=2 ** 14, r=8, p=1, maxmem=2 ** 25)
            return secrets.compare_digest(key.hex(), saved["hash"])
        if isinstance(saved, str) and saved:
            # Automatically migrate rooms that still use the legacy plain-text password format.
            return secrets.compare_digest(saved, password or "")
    except Exception:  # noqa: BLE001
        return False
    return False


RATE_HITS: dict = {}
RATE_LOCK = threading.Lock()


def rate_limited(tag: str, limit: int = 5, window: float = 40.0) -> bool:
    now = time.time()
    with RATE_LOCK:
        hits = [t for t in RATE_HITS.get(tag, []) if now - t < window]
        RATE_HITS[tag] = hits
        return len(hits) >= limit


def rate_fail(tag: str) -> None:
    with RATE_LOCK:
        RATE_HITS.setdefault(tag, []).append(time.time())
        if len(RATE_HITS) > 4096:
            RATE_HITS.clear()
HOST_TIMEOUT = 300        # close the room if the big screen is gone this long
ROOM_TTL_AFTER_CLOSE = 300


# --------------------------------------------------------------------------- #
# Rooms
# --------------------------------------------------------------------------- #

ROOMS = {}
LOCK = threading.Lock()


def room_key(name: str) -> str:
    # Room names are case-sensitive; preserve spelling and trim surrounding whitespace only.
    return (name or "").strip()[:40]


def valid_name(name: str) -> bool:
    n = (name or "").strip()
    if not 1 <= len(n) <= 40:
        return False
    if NAME_BAD_RE.search(n):
        return False
    if any(ord(c) < 32 or ord(c) == 127 for c in n):
        return False
    if n.strip(".") == "":   # Reject names made only of dots, such as "." or "..".
        return False
    return True


def new_room(key: str, password: str) -> dict:
    return {
        "key": key,
        "password": password,
        # QR invite bearer secret; the room name alone never grants guest access.
        "join_token": secrets.token_urlsafe(24),
        "host_token_hash": "",   # Store only the hash; reveal the raw token only when claimed.
        "host_seen": time.time(),
        "queue": [],
        "now": None,
        "playing": False,
        "pos": 0.0,
        "at": time.time(),
        "dur": 0.0,
        "admins": {},
        "admin_sessions": {},
        "admin_departing": {},
        "admin_events": [],
        "seen": {},          # clientId -> last seen
        "guest_clients": {},  # room session id -> browser device id (in memory)
        "guest_names": {},    # browser device id -> display name (in memory)
        "kicked_guests": {},  # browser device id -> kick timestamp; cleared by scanning the current invite
        "guest_rejoin_nonces": {},  # one-use QR scan proofs (in memory)
        "member_sessions": {},  # server-issued voting identities bound to live room sessions
        "seq": 0,
        "cmd_seq": 0,
        "cmd_history": [],
        "cmd": None,
        "cmd_value": None,
        "play_guard_until": 0.0,
        "playback_revision": 0,
        "last_skip": None,
        "accepting": True,
        "vote_percent": 50,
        "fullscreen": False,
        "summary_display": False,
        "summary_page": 0,
        "cond": threading.Condition(),
        "created_at": time.time(),
        "closed": None,
        "closed_at": None,
        "autoplay_enabled": True,
        "auto_status": "idle",
        "auto_next": None,
        "song_limit": 3,
        "guest_limit": 0,       # Zero means unlimited; the host screen is excluded.
        "played": [],
        "clear_undo": None,
    }


def get_room(key: str):
    with LOCK:
        return ROOMS.get(room_key(key))


def get_or_die(key: str):
    room = get_room(key)
    if not room:
        raise LookupError("ไม่พบห้องชื่อนี้")
    if room["closed"]:
        raise RoomClosed(room["closed"])
    return room


class RoomClosed(Exception):
    pass


SAVE_TIMER = None
SAVE_LK = threading.Lock()


def schedule_save() -> None:
    """Debounce disk writes to roughly once every five seconds while keeping each update safe."""
    global SAVE_TIMER
    with SAVE_LK:
        if SAVE_TIMER is None:
            SAVE_TIMER = threading.Timer(5.0, _flush_save)
            SAVE_TIMER.daemon = True
            SAVE_TIMER.start()


def _flush_save() -> None:
    global SAVE_TIMER
    with SAVE_LK:
        SAVE_TIMER = None
    save_rooms()


def bump(room: dict) -> None:
    with room["cond"]:
        room["seq"] += 1
        room["cond"].notify_all()
    schedule_save()
    maybe_autoplay(room)


def expire_guests(room: dict) -> None:
    with room["cond"]:
        now = time.time()
        expired = [key for key, timestamp in room["seen"].items() if now - timestamp >= GUEST_STALE]
        for key in expired:
            room["seen"].pop(key, None)
            room.get("guest_pages", {}).pop(key, None)
            room.get("guest_departing", {}).pop(key, None)
            room.get("guest_clients", {}).pop(key, None)
            for member_key, member in list(room.get("member_sessions", {}).items()):
                member.get("sessions", {}).pop(key, None)
                if not member.get("sessions"):
                    room["member_sessions"].pop(member_key, None)
        if expired:
            room["seq"] += 1
            room["cond"].notify_all()


def touch_guest(room: dict, client_id: str, page_id: str = "", refresh_only: bool = False,
                update_seen: bool = True) -> bool:
    """Admit or refresh a browser session atomically. Existing guests keep their slots."""
    if not client_id or len(client_id) > 64 or len(page_id) > 64:
        return False
    with room["cond"]:
        now = time.time()
        seen = room["seen"]
        pages = room.setdefault("guest_pages", {})
        departing = room.setdefault("guest_departing", {})
        expire_guests(room)
        if refresh_only and (client_id not in seen or pages.get(client_id, "") != page_id):
            return False
        limit = int(room.get("guest_limit", 0))
        active_count = sum(1 for guest_id in seen if guest_id not in departing)
        if client_id not in seen and limit and active_count >= limit:
            return False
        is_new = client_id not in seen
        was_departing = departing.get(client_id) == page_id
        if update_seen:
            seen[client_id] = now
        if page_id and (pages.get(client_id) != page_id or departing.get(client_id) == page_id):
            pages[client_id] = page_id
            departing.pop(client_id, None)
        if is_new or was_departing:
            room["seq"] += 1
            room["cond"].notify_all()
        return True


def leave_guest(room: dict, session_id: str, page_id: str, delay: float = GUEST_LEAVE_GRACE) -> None:
    """Release a departing page after a short grace period, unless a reload replaces it."""
    if not session_id or not page_id or len(session_id) > 64 or len(page_id) > 64:
        return
    with room["cond"]:
        if room.get("guest_pages", {}).get(session_id) != page_id:
            return
        departing = room.setdefault("guest_departing", {})
        if departing.get(session_id) == page_id:
            return
        departing[session_id] = page_id
        room["seq"] += 1
        room["cond"].notify_all()

    def release():
        with room["cond"]:
            if (room.get("guest_pages", {}).get(session_id) != page_id
                    or room.get("guest_departing", {}).get(session_id) != page_id):
                return
            room["seen"].pop(session_id, None)
            room["guest_pages"].pop(session_id, None)
            room["guest_departing"].pop(session_id, None)
            room.get("guest_clients", {}).pop(session_id, None)
            for member_key, member in list(room.get("member_sessions", {}).items()):
                member.get("sessions", {}).pop(session_id, None)
                if not member.get("sessions"):
                    room["member_sessions"].pop(member_key, None)
        bump(room)

    timer = threading.Timer(delay, release)
    timer.daemon = True
    timer.start()


def guests_online(room: dict) -> int:
    admin_page_ids = {
        page_id
        for session in online_admin_sessions(room)
        for page_id in session.get("pageIds", [])
    }
    with room["cond"]:
        expire_guests(room)
        pages = room.get("guest_pages", {})
        clients = room.get("guest_clients", {})
        # Count people/devices, not tabs. Admins have a separate counter and
        # should not make the regular listener count look nonzero by themselves.
        return len({
            clients.get(session_id) or session_id
            for session_id in room["seen"]
            if pages.get(session_id, "") not in admin_page_ids
        })


def clean_presence_label(value, fallback: str, limit: int = 40) -> str:
    label = re.sub(r"[\x00-\x1f\x7f<>]", "", str(value or ""))
    label = re.sub(r"\s+", " ", label).strip()[:limit]
    return label or fallback


def track_guest_device(room: dict, session_id: str, device_id: str, name: str = "") -> None:
    if not session_id or not device_id or len(session_id) > 64 or len(device_id) > 64:
        return
    with room["cond"]:
        if session_id not in room["seen"]:
            return
        changed = room.setdefault("guest_clients", {}).get(session_id) != device_id
        room["guest_clients"][session_id] = device_id
        if name:
            label = clean_presence_label(
                name, f"ผู้ฟัง {device_id[-4:]}", 24
            )
            names = room.setdefault("guest_names", {})
            changed = changed or names.get(device_id) != label
            names[device_id] = label
        if changed:
            room["seq"] += 1
            room["cond"].notify_all()


def guest_is_kicked(room: dict, device_id: str) -> bool:
    return bool(device_id) and device_id in room.get("kicked_guests", {})


def clear_guest_kick(room: dict, device_id: str) -> bool:
    with room["cond"]:
        return room.setdefault("kicked_guests", {}).pop(device_id, None) is not None


def kick_guest(room: dict, device_id: str) -> int:
    if not device_id or len(device_id) > 64:
        return 0
    with room["cond"]:
        guests = room.setdefault("guest_clients", {})
        sessions = [session_id for session_id, current in guests.items()
                    if current == device_id and session_id in room["seen"]]
        if not sessions:
            return 0
        room.setdefault("kicked_guests", {})[device_id] = time.time()
        page_ids = {room.get("guest_pages", {}).get(session_id, "") for session_id in sessions}
        page_ids.discard("")
        for session_id in sessions:
            room["seen"].pop(session_id, None)
            room.get("guest_pages", {}).pop(session_id, None)
            room.get("guest_departing", {}).pop(session_id, None)
            guests.pop(session_id, None)
            for member_key, member in list(room.get("member_sessions", {}).items()):
                member.get("sessions", {}).pop(session_id, None)
                if not member.get("sessions"):
                    room["member_sessions"].pop(member_key, None)
        # A kicked admin must lose the room token as well as the guest presence,
        # otherwise the admin event stream can keep controlling the room.
        admin_sessions = room.setdefault("admin_sessions", {})
        for admin_key, admin_session in list(admin_sessions.items()):
            if not page_ids.intersection(admin_session.setdefault("pages", {})):
                continue
            room.setdefault("admins", {}).pop(admin_key, None)
            room.setdefault("admin_departing", {}).pop(admin_key, None)
            removed = admin_sessions.pop(admin_key, None)
            if removed:
                record_admin_departure(room, removed)
        room["seq"] += 1
        room["cond"].notify_all()
    schedule_save()
    return len(sessions)


def record_admin_departure(room: dict, session: dict) -> None:
    events = room.setdefault("admin_events", [])
    events.append({
        "id": secrets.token_urlsafe(8),
        "type": "leave",
        "name": session.get("name") or "ผู้ดูแล",
        "device": session.get("device") or "อุปกรณ์",
        "at": time.time(),
    })
    del events[:-32]


def touch_admin(room: dict, token: str, page_id: str, name: str, device: str) -> bool:
    key = _hash_token(token)
    expire_admin_sessions(room)
    now = time.time()
    with room["cond"]:
        if key not in room.get("admins", {}):
            return False
        departing = room.setdefault("admin_departing", {})
        page_marks = departing.get(key, {})
        was_departing = page_id in page_marks
        page_marks.pop(page_id, None)
        if not page_marks:
            departing.pop(key, None)
        sessions = room.setdefault("admin_sessions", {})
        session = sessions.get(key)
        is_new = not session
        if is_new:
            session = {
                "id": secrets.token_urlsafe(8),
                "joinedAt": now,
                "pages": {},
                "leaving": {},
            }
            sessions[key] = session
            room["seq"] += 1
            room["cond"].notify_all()
        session["name"] = clean_presence_label(name, "ผู้ดูแล", 32)
        session["device"] = clean_presence_label(device, "อุปกรณ์", 48)
        session.setdefault("pages", {})[page_id] = now
        session.setdefault("leaving", {}).pop(page_id, None)
        if was_departing and not is_new:
            room["seq"] += 1
            room["cond"].notify_all()
    return True


def leave_admin(room: dict, token: str, page_id: str) -> None:
    key = _hash_token(token)
    with room["cond"]:
        room.setdefault("admin_departing", {}).setdefault(key, {})[page_id] = time.time() + ADMIN_STALE
        session = room.setdefault("admin_sessions", {}).get(key)
        if not session or page_id not in session.setdefault("pages", {}):
            room["cond"].notify_all()
            return
        presence_id = session.get("id")
        leaving_at = time.time()
        session.setdefault("leaving", {})[page_id] = leaving_at
        room["seq"] += 1
        room["cond"].notify_all()

    def release() -> None:
        with room["cond"]:
            current = room.setdefault("admin_sessions", {}).get(key)
            if (not current or current.get("id") != presence_id
                    or current.setdefault("leaving", {}).get(page_id) != leaving_at):
                return
            current.setdefault("pages", {}).pop(page_id, None)
            current["leaving"].pop(page_id, None)
            if not current["pages"]:
                room["admin_sessions"].pop(key, None)
                record_admin_departure(room, current)
                room["seq"] += 1
                room["cond"].notify_all()

    timer = threading.Timer(GUEST_LEAVE_GRACE, release)
    timer.daemon = True
    timer.start()


def revoke_admin(room: dict, token: str) -> None:
    key = _hash_token(token)
    with room["cond"]:
        room.setdefault("admins", {}).pop(key, None)
        room.setdefault("admin_departing", {}).pop(key, None)
        session = room.setdefault("admin_sessions", {}).pop(key, None)
        if session:
            record_admin_departure(room, session)
        room["seq"] += 1
        room["cond"].notify_all()
    schedule_save()


def expire_admin_sessions(room: dict) -> None:
    now = time.time()
    with room["cond"]:
        departing = room.setdefault("admin_departing", {})
        for key, page_marks in list(departing.items()):
            for page_id, expires in list(page_marks.items()):
                if float(expires or 0) <= now:
                    page_marks.pop(page_id, None)
            if not page_marks:
                departing.pop(key, None)
        sessions = room.setdefault("admin_sessions", {})
        changed = False
        for key, session in list(sessions.items()):
            pages = session.setdefault("pages", {})
            stale_pages = [page for page, seen in pages.items()
                           if now - float(seen or 0) >= ADMIN_STALE]
            for page in stale_pages:
                pages.pop(page, None)
                session.setdefault("leaving", {}).pop(page, None)
                changed = True
            if not pages:
                removed = sessions.pop(key, None)
                if removed:
                    record_admin_departure(room, removed)
                changed = True
        if changed:
            room["seq"] += 1
            room["cond"].notify_all()


def online_admin_sessions(room: dict) -> list[dict]:
    expire_admin_sessions(room)
    with room["cond"]:
        return [
            {
                **{key: session.get(key) for key in ("id", "name", "device", "joinedAt")},
                "pageIds": list(session.setdefault("pages", {})),
            }
            for session in room.setdefault("admin_sessions", {}).values()
            if session.setdefault("pages", {})
        ]


def valid_guest_limit(value) -> bool:
    return type(value) is int and 0 <= value <= 1000


def host_active(room: dict) -> bool:
    return bool(room.get("host_token_hash")) and (time.time() - room["host_seen"]) < 45


def effective_playing(room: dict) -> bool:
    """The clock only runs while the big screen really is playing (and reporting)."""
    if not room["playing"] or not room["now"]:
        return False
    if not host_active(room):
        return False
    # the big screen reports every few seconds — if reports stop, freeze the clock
    return (time.time() - float(room.get("at") or 0)) < 14


def decorated(item: dict, viewer: str) -> dict:
    return {
        "id": item["id"],
        "videoId": item["videoId"],
        "title": item["title"],
        "author": item["author"],
        "thumb": item["thumb"],
        "art": item.get("art") or item["thumb"],
        "duration": item["duration"],
        "byName": item.get("byName", ""),
        "mine": bool(viewer) and item.get("by") == viewer,
    }


def public_state(room: dict, viewer: str = "", include_admins: bool = False) -> dict:
    online = guests_online(room)
    admin_sessions = online_admin_sessions(room)
    vote_percent = max(1, min(100, int(room.get("vote_percent", 50))))
    vote_need = max(1, (online * vote_percent + 99) // 100)
    queue = [dict(decorated(i, viewer), votes=len(i.get("votes", [])), need=vote_need,
                  promoted=len(i.get("votes", [])) >= vote_need) for i in room["queue"]]
    auto_next = room.get("auto_next") or {}
    played = room.get("played") or []
    state = {
        "room": room["key"],
        "closed": room["closed"],
        "guests": guests_online(room),
        "adminsOnline": len(admin_sessions),
        "hostActive": host_active(room),
        "now": decorated(room["now"], viewer) if room["now"] else None,
        "queue": queue,
        "played": [dict(decorated(i, viewer), playedAt=i.get("playedAt")) for i in reversed(played[-30:])],
        "autoplayEnabled": bool(room.get("autoplay_enabled", True)),
        "autoStatus": room.get("auto_status", "idle"),
        "autoNext": decorated(auto_next["item"], viewer) if auto_next.get("item") else None,
        "songLimit": int(room.get("song_limit", 3)),
        "guestLimit": int(room.get("guest_limit", 0)),
        "votePercent": int(room.get("vote_percent", 50)),
        "displaySettings": {
            "normalScale": 100, "fullscreenScale": 100, "lyricsEnabled": True,
            "speed": 1, "volume": 100, "muted": False, "qrHidden": False,
            **(room.get("display_settings") or {}),
        },
        "displayRevision": room.get("display_revision", 0),
        "lyricsOptions": room.get("lyrics_options"),
        "mine": sum(1 for i in room["queue"] if i.get("by") == viewer),
        "playback": {
            "playing": effective_playing(room),
            "requestedPlaying": room["playing"],
            "revision": room["playback_revision"],
            "pos": room["pos"],
            "at": room["at"],
            "dur": room["dur"] or (room["now"] or {}).get("duration") or 0,
        },
        "cmd": {"action": room["cmd"], "value": room.get("cmd_value"), "seq": room["cmd_seq"]},
        "cmdHistory": list(room.get("cmd_history") or []),
        "lastSkip": room.get("last_skip"),
        "accepting": room.get("accepting", True),
        "fullscreen": bool(room.get("fullscreen", False)),
        "summaryDisplay": bool(room.get("summary_display", False)),
        "summaryPage": int(room.get("summary_page", 0)),
        "fullscreenMode": room.get("fullscreen_mode", ""),
        "seq": room["seq"],
    }
    if include_admins:
        state["adminSessions"] = admin_sessions
        state["adminEvents"] = list(room.get("admin_events") or [])
        admin_page_ids = {page_id for session in admin_sessions for page_id in session.get("pageIds", [])}
        with room["cond"]:
            pages = room.get("guest_pages", {})
            by_device = {}
            admin_client_ids = set()
            for session_id, device_id in room.get("guest_clients", {}).items():
                if session_id not in room["seen"]:
                    continue
                by_device[device_id] = by_device.get(device_id, 0) + 1
                if pages.get(session_id) in admin_page_ids:
                    admin_client_ids.add(device_id)
            names = room.get("guest_names", {})
            state["guestList"] = [
                {"clientId": device_id,
                 "name": names.get(device_id) or f"ผู้ฟัง {device_id[-4:]}",
                 "sessions": count,
                 "isAdmin": device_id in admin_client_ids,
                 "isSelf": device_id == viewer}
                for device_id, count in sorted(by_device.items(), key=lambda item: item[0])
            ]
    return state


# ---- persistence (cheap: rooms survive a service restart) ------------------ #

def _dumpable():
    out = {}
    for key, room in ROOMS.items():
        snap = {k: v for k, v in room.items() if k not in ("cond", "guest_pages", "guest_departing", "guest_clients", "guest_names", "guest_rejoin_nonces", "member_sessions", "admin_sessions", "admin_departing", "admin_events")}
        snap["seen"] = {}
        out[key] = snap
    return out


def _rooms_cipher(create: bool = True) -> Fernet:
    if ROOMS_ENCRYPTION_KEY:
        try:
            return Fernet(ROOMS_ENCRYPTION_KEY)
        except (TypeError, ValueError) as exc:
            raise RuntimeError("Invalid FAKSONG_ENCRYPTION_KEY; use a URL-safe Fernet key.") from exc
    state_dir = Path(os.environ.get("FAKSONG_STATE_DIR") or Path.home() / ".faksong")
    key_file = state_dir / "rooms.key"
    try:
        key = key_file.read_bytes()
    except FileNotFoundError:
        if not create:
            raise
        state_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
        try:
            with key_file.open("xb") as stream:
                key = Fernet.generate_key()
                stream.write(key)
                stream.flush()
                os.fsync(stream.fileno())
            if os.name == "posix":
                os.chmod(key_file, 0o600)
        except FileExistsError:
            key = key_file.read_bytes()
    try:
        return Fernet(key)
    except (TypeError, ValueError) as exc:
        raise RuntimeError(f"Invalid FakSong room-encryption key: {key_file}") from exc


def save_rooms() -> bool:
    try:
        ROOMS_FILE.parent.mkdir(parents=True, exist_ok=True)
        tmp = ROOMS_FILE.with_suffix(".tmp")
        encrypted = _rooms_cipher().encrypt(json.dumps(_dumpable()).encode("utf-8"))
        tmp.write_bytes(ROOMS_FORMAT + encrypted)
        os.chmod(tmp, 0o600)
        tmp.replace(ROOMS_FILE)
        return True
    except Exception as exc:  # noqa: BLE001
        print(f"[rooms] encrypted save failed: {type(exc).__name__}: {exc}")
        return False


def load_rooms():
    try:
        raw = ROOMS_FILE.read_bytes()
    except FileNotFoundError:
        return
    legacy_plaintext = not raw.startswith(ROOMS_FORMAT)
    if legacy_plaintext:
        data = json.loads(raw.decode("utf-8"))
    else:
        try:
            payload = _rooms_cipher(create=False).decrypt(raw[len(ROOMS_FORMAT):])
        except (FileNotFoundError, InvalidToken) as exc:
            raise RuntimeError(
                "Cannot decrypt rooms.json. Restore the original FAKSONG_ENCRYPTION_KEY or rooms.key."
            ) from exc
        data = json.loads(payload.decode("utf-8"))
    if not isinstance(data, dict):
        raise RuntimeError("Invalid room data in rooms.json")
    needs_save = legacy_plaintext
    for key, snap in data.items():
        room = new_room(snap["key"], snap.get("password", ""))
        room.update({k: v for k, v in snap.items() if k not in ("cond",)})
        if not isinstance(room.get("join_token"), str) or not room["join_token"]:
            room["join_token"] = secrets.token_urlsafe(24)
            needs_save = True
        if room.pop("join_token_previous", None) is not None:
            needs_save = True
        room["cond"] = threading.Condition()
        room["seen"] = {}
        room["guest_clients"] = {}
        room["guest_names"] = {}
        room["guest_rejoin_nonces"] = {}
        room["member_sessions"] = {}
        room["admin_sessions"] = {}
        room["admin_departing"] = {}
        room["admin_events"] = []
        # Old saved votes were keyed by client-supplied IDs, so they cannot be trusted.
        if any(item.get("votes") for item in room.get("queue", [])):
            for item in room.get("queue", []):
                item["votes"] = []
            needs_save = True
        old_fak = room.get("fak")
        if isinstance(old_fak, dict):
            old_skip = old_fak.get("skip") or [None, []]
            if len(old_skip) > 1 and old_skip[1]:
                old_fak["skip"] = [(room.get("now") or {}).get("id"), []]
                needs_save = True
            if old_fak.get("vote"):
                old_fak["vote"] = {}
                needs_save = True
        room.pop("guest_pages", None)
        room.pop("guest_departing", None)
        # Migrate legacy data from raw tokens to hashes.
        if snap.get("host_token") and not room.get("host_token_hash"):
            room["host_token_hash"] = _hash_token(snap["host_token"])
        room.pop("host_token", None)
        # Hash a legacy plain-text room password as soon as it is loaded.
        if isinstance(room.get("password"), str):
            room["password"] = _hash_password(room["password"])
        adm = room.get("admins") or {}
        if adm and any(len(k) != 64 for k in adm):
            room["admins"] = {_hash_token(k): v for k, v in adm.items()}
        if room["closed"]:
            room["closed_at"] = room.get("closed_at") or time.time()
        ROOMS[key] = room
    if needs_save:
        if not save_rooms():
            raise RuntimeError("Could not persist room security migration; room data remains unchanged.")


# --------------------------------------------------------------------------- #
import youtube_service as _youtube_service
_youtube_service.configure(sys.modules[__name__])
for _name in dir(_youtube_service):
    if ((_name.startswith("_") and not _name.startswith("__"))
            or _name.startswith("yt_") or _name in ("extract_video_id", "link_item")):
        if _name not in ("_RUNTIME", "configure", "runtime"):
            globals()[_name] = getattr(_youtube_service, _name)
del _name


# Queue operations
# --------------------------------------------------------------------------- #


META_CACHE: dict = {}
META_LOCK = threading.Lock()


def meta_cached(vid: str):
    with META_LOCK:
        return META_CACHE.get(vid)


def meta_store(vid: str, info: dict) -> None:
    with META_LOCK:
        if len(META_CACHE) > 512:
            META_CACHE.clear()
        META_CACHE[vid] = info


def _clean_str(value, limit: int) -> str:
    s = "".join(ch for ch in str(value or "") if ch >= " " or ch == " ").strip()
    return s[:limit]


def _num_dur(value):
    try:
        n = int(float(value or 0))
    except (TypeError, ValueError):
        n = 0
    return n if 0 < n <= 86400 else None


def enrich_item(room: dict, item: dict) -> None:
    """Fetch the canonical title and artwork in the background, then update every screen without delaying the queue."""
    def work():
        try:
            vid = item["videoId"]
            info = meta_cached(vid) or link_item(vid)
            meta_store(vid, info)
            item["title"] = info.get("title") or item["title"]
            item["author"] = info.get("author") or item["author"]
            item["thumb"] = info.get("thumb") or item["thumb"]
            item["art"] = info.get("art") or item.get("art") or item["thumb"]
            if info.get("duration"):
                item["duration"] = info["duration"]
                if room.get("now") is item:
                    room["dur"] = info["duration"]
            bump(room)
        except Exception:  # noqa: BLE001
            pass

    threading.Thread(target=work, daemon=True).start()


def make_item(info: dict, client_id: str, name: str = "") -> dict:
    return {
        "id": secrets.token_urlsafe(6),
        "videoId": info["videoId"],
        "title": info["title"],
        "author": info.get("author", ""),
        "thumb": info.get("thumb") or f"https://i.ytimg.com/vi/{info['videoId']}/hqdefault.jpg",
        "art": info.get("art") or info.get("thumb"),
        "duration": info.get("duration"),
        "by": client_id,
        "byName": _clean_str(name, 24),
        "at": time.time(),
    }


# --------------------------------------------------------------------------- #
import autoplay_service as _autoplay_service
_autoplay_service.configure(sys.modules[__name__])
for _name in (
    "AUTO_HISTORY", "AUTO_MIN_SECS", "AUTO_MAX_SECS", "AUTO_RETRY_SECS",
    "AUTO_SOURCE_TIMEOUT_SECS", "AUTO_SEARCH_TIMEOUT_SECS", "AUTO_SPREAD",
    "AUTO_BUSY", "AUTO_FAILED", "AUTO_RETRY_TIMERS", "AUTO_LOCK",
    "AUTO_FALLBACK_SONGS", "_title_key", "autoplay_song_choices", "_panel_items",
    "yt_radio", "yt_mix", "_artist_keys", "_same_artist", "find_next_song",
    "recommendation_choices", "take_auto", "_schedule_autoplay_retry",
    "maybe_autoplay", "advance", "close_room", "cleanup_worker",
):
    globals()[_name] = getattr(_autoplay_service, _name)
del _name


# HTTP server
# --------------------------------------------------------------------------- #

import http_handler as _http_handler
_http_handler.configure(sys.modules[__name__])
Handler = _http_handler.Handler
STATIC = _http_handler.STATIC
CONTENT_TYPES = _http_handler.CONTENT_TYPES


def main():
    load_rooms()
    threading.Thread(target=cleanup_worker, daemon=True).start()
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    server.daemon_threads = True
    print(f"[faksong] listening on http://{HOST}:{PORT}  (public: {PUBLIC_URL or 'auto from request host'})")
    server.serve_forever()


if __name__ == "__main__":
    main()
