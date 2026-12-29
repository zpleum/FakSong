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
import math
import os
import random
import re
import secrets
import threading
import time
import traceback
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor, wait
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



def _lyrics_http(url: str, timeout: float = 2.5, headers=None) -> str:
    request_headers = {"User-Agent": LYRICS_UA, "Accept": "application/json, application/xml, text/plain, */*"}
    request_headers.update(headers or {})
    req = urllib.request.Request(url, headers=request_headers)
    with urllib.request.urlopen(req, timeout=timeout) as response:
        return response.read(1_500_000).decode("utf-8", "replace")


def _lyrics_time(value) -> float | None:
    if value is None:
        return None
    value = str(value).strip()
    try:
        if value.endswith("ms"):
            return float(value[:-2]) / 1000
        if value.endswith("s"):
            return float(value[:-1])
        parts = value.split(":")
        if len(parts) == 3:
            return float(parts[0]) * 3600 + float(parts[1]) * 60 + float(parts[2])
        if len(parts) == 2:
            return float(parts[0]) * 60 + float(parts[1])
        return float(value)
    except (TypeError, ValueError):
        return None


def _lyrics_duration_matches(item: dict, duration) -> bool:
    delta = _lyrics_duration_delta(item, duration)
    if delta is None:
        return True
    return delta <= _lyrics_duration_tolerance(duration)


def _lyrics_duration_tolerance(duration) -> float:
    try:
        expected = float(duration or 0)
    except (TypeError, ValueError):
        expected = 0
    return max(45, expected * 0.25)


def _lyrics_duration_delta(item: dict, duration):
    try:
        expected = float(duration or 0)
    except (TypeError, ValueError):
        expected = 0
    if expected <= 0:
        return None
    raw = item.get("duration") or item.get("duration_secs") or item.get("totalDuration")
    actual = _lyrics_time(raw)
    if actual is None:
        return None
    if actual > 10000:
        actual /= 1000
    return abs(actual - expected)


def _lyrics_lrc(value: str) -> list[dict]:
    rows = []
    stamp = re.compile(r"\[(\d{1,3}):(\d{2}(?:\.\d+)?)\]")
    section_tag = re.compile(r"^\[(?:pre[- ]?chorus|post[- ]?chorus|chorus|verse|bridge|intro|outro|hook|refrain|instrumental)(?:\s*\d+)?\]\s*", re.IGNORECASE)
    for raw in (value or "").splitlines():
        matches = list(stamp.finditer(raw))
        if not matches:
            continue
        text = stamp.sub("", raw).strip()
        text = section_tag.sub("", text).strip()
        if not text or text.startswith(("[ar:", "[ti:", "[al:", "[by:", "[re:", "[ve:")):
            continue
        for match in matches:
            rows.append({"time": int(match.group(1)) * 60 + float(match.group(2)), "text": text})
    rows.sort(key=lambda row: row["time"])
    return rows


def _lyrics_ttml(value: str) -> list[dict]:
    try:
        root = ET.fromstring(value)
    except (ET.ParseError, ValueError, TypeError):
        return []
    rows = []
    for node in root.iter():
        if node.tag.rsplit("}", 1)[-1].lower() != "p":
            continue
        at = _lyrics_time(node.attrib.get("begin") or node.attrib.get("start"))
        text = "".join(node.itertext()).replace("\n", " ").strip()
        text = re.sub(r"\s+", " ", text)
        if at is not None and text:
            rows.append({"time": at, "text": text})
    rows.sort(key=lambda row: row["time"])
    return rows


def _lyrics_plain(value: str) -> list[dict]:
    return [{"time": None, "text": line.strip()} for line in (value or "").splitlines() if line.strip()]


def _lyrics_kpoe(data: dict, duration_hint=0) -> list[dict]:
    lyrics = data.get("lyrics") if isinstance(data, dict) else None
    if not isinstance(lyrics, list):
        return []
    rows = []
    metadata = data.get("metadata") or {}
    duration = _lyrics_time(metadata.get("totalDuration")) if isinstance(metadata, dict) else None
    duration = duration or float(duration_hint or 0)
    raw_times = []
    for line in lyrics:
        if not isinstance(line, dict) or line.get("time") is None:
            continue
        try:
            raw_times.append(float(line["time"]))
        except (TypeError, ValueError):
            pass
    # LyricsPlus KPOE stores times in milliseconds; a few mirrors expose seconds instead.
    millis = bool(raw_times and (max(raw_times) > duration + 10 if duration else max(raw_times) > 10000))
    for line in lyrics:
        if not isinstance(line, dict):
            continue
        raw_time = line.get("time", line.get("startTime"))
        at = _lyrics_time(raw_time)
        if at is not None and millis:
            at /= 1000
        text = line.get("text") or ""
        if not text:
            syllables = line.get("syllabus") or line.get("syllables") or []
            if isinstance(syllables, list):
                text = "".join(str(part.get("text") or "") for part in syllables if isinstance(part, dict))
        text = re.sub(r"\s+", " ", str(text)).strip()
        if text:
            rows.append({"time": at, "text": text})
    rows.sort(key=lambda row: row["time"] if row["time"] is not None else float("inf"))
    return rows


def _lyrics_result(lines, source: str, source_url: str, *, synced=True, quality=1, match="metadata", duration=None, submitter="", submitter_url=""):
    if not lines:
        return None
    return {"lines": lines, "source": source, "sourceUrl": source_url,
            "synced": bool(synced and any(line.get("time") is not None for line in lines)),
            "quality": quality, "match": match, "duration": _lyrics_time(duration),
            "submitter": submitter or "", "submitterUrl": submitter_url or ""}


def _lyrics_artist_parts(value: str) -> list[str]:
    """Return primary and alternate catalog spellings from a video credit."""
    value = re.sub(
        r"(?i)\s*[\[(（]\s*(?:prod(?:uced)?\.?\s*(?:by\s*)?|production\s+by\s*|arranged\s+by\s*)[^\])）]*[\])）]",
        " ", value,
    )
    value = re.sub(r"(?i)\b(?:feat(?:uring)?|ft)\.?\s*", " feat ", value)
    parts = re.split(r"(?i)\s+(?:feat|ft|featuring|x|×|&|with)\s+|\s*[|｜]\s*|\s*×\s*", value)
    names = []
    for part in parts:
        aliases = re.findall(r"[\[(（]([^\])）]+)[\])）]", part)
        primary = re.sub(r"[\[(（][^\])）]*[\])）]", " ", part)
        for name in [primary, *aliases]:
            name = re.sub(r"\s+", " ", name).strip(" -|｜,")
            if name and name not in names:
                names.append(name)
    return names


def _lyrics_clean_metadata(value: str) -> str:
    return re.sub(r"[\u200b-\u200f\u202a-\u202e\u2060\ufeff]", "", str(value or ""))


def _lyrics_strip_video_labels(value: str) -> str:
    """Remove karaoke and performance labels that are not part of the song title."""
    value = re.sub(
        r"(?i)^\s*(?:karaoke(?:\s+(?:version|track|instrumental))?|instrumental|"
        r"backing[\s-]*track|sing[\s-]*along|minus[\s-]*one|คาราโอเกะ|カラオケ|노래방)"
        r"\s*[-|｜:：–—]+\s*",
        "", value,
    )
    marker = re.compile(
        r"(?i)(?:^|[\s|｜:：–—-])(?:"
        r"karaoke(?:\s+(?:version|track|instrumental))?|instrumental(?:\s+version)?|"
        r"backing[\s-]*track|sing[\s-]*along|minus[\s-]*one|no[\s-]*vocals|"
        r"without[\s-]*vocals|vocals?[\s-]*removed|คาราโอเกะ|ร้องตาม|"
        r"ไม่มีเสียงร้อง|ดนตรี|カラオケ|伴奏|노래방)"
        r"(?=\s|$|[-|｜:：–—])"
    )
    found = marker.search(value)
    if found:
        value = value[:found.start()]
    return re.sub(r"\s+", " ", value).strip(" \t-–—|｜:：")


def _lyrics_channel_is_brand(value: str) -> bool:
    channel = re.sub(
        r"(?i)\s*(?:-\s*)?(?:official\s+(?:channel|artist)|topic)\s*$", "", str(value or "")
    ).strip()
    return bool(re.search(
        r"(?i)\b(?:official|records?|music|entertainment|grammy|label|channel|topic|studio|vevo|joox|"
        r"karaoke|sing\s+king)\b|oke\s+online"
        r"|จีเอ็มเอ็ม|แกรมมี่|บ็อกซ์|ยีนแล็บ|จีนี|what\s+the\s+duck|loveis|spicydisc|smallroom",
        channel,
    ))


def _lyrics_credit_first(left: str, right: str, channel: str) -> bool:
    """Recognize artist-first credits even when the channel is a label."""
    if re.search(r"(?i)\s+(?:feat(?:uring)?|ft)\.?\s*\S|\s+[x×&]\s+", left):
        return True
    # Some label-uploaded videos put the performer and Thai title before a
    # pipe-separated English title alias, e.g. "WANYAi แว่นใหญ่ เจ็บจนพอ | Enough".
    # The label itself is not a performer credit, so recognize known artist prefixes.
    if _lyrics_channel_is_brand(channel) and re.search(r"^[A-Za-z0-9][A-Za-z0-9 '\-]*$", right):
        left_key = _lyrics_match_key(left)
        if any(left_key.startswith(_lyrics_match_key(prefix))
               for prefix in ("WANYAi แว่นใหญ่", "WANYAi")):
            return True
    channel_key = _lyrics_match_key(channel)
    left_key, right_key = _lyrics_match_key(left), _lyrics_match_key(right)
    return bool(channel_key and left_key and (channel_key in left_key or left_key in channel_key)
                and not (right_key and (channel_key in right_key or right_key in channel_key)))


def _lyrics_metadata(track: dict) -> tuple[str, str]:
    """Extract the song and primary artist from common video credits."""
    title = _lyrics_clean_metadata(track.get("title")).strip()
    channel = _lyrics_clean_metadata(track.get("author")).strip()
    title = re.sub(r"(?i)^\s*(?:\[?autoplay\]?\s*[:|\-]?\s*)?mix\s*:\s*|^\s*\[?autoplay\]?\s*[:|\-]\s*", "", title)
    # Collaboration notes are sometimes embedded in Thai video titles rather
    # than written as a separate artist credit. Keep them out of the song name.
    title = re.sub(
        r"\s*[\[(（【]\s*(?:ร่วมกับ|feat(?:uring)?\.?|ft\.?)\s*[^\])）】]+[\])）】]",
        "", title, flags=re.I,
    )
    # Video packaging can use Japanese corner quotes as well as Latin brackets.
    packaging = r"(?i)official\s*(?:music\s*)?(?:video|audio|mv)|lyrics?|เนื้อเพลง|เนื้อร้อง|karaoke|visuali[sz]er|live\s+session|special\s+version|^(?:hd|4k|joox\b.*(?:season|100\s*[x×]\s*100).*)$"
    def strip_packaging(match):
        content = match.group(1).strip()
        return " " if re.search(packaging, content) else match.group(0)
    title = re.sub(r"[\[(（【「『]([^\])）】」』]*)[\])）】」』]", strip_packaging, title)
    title = _lyrics_strip_video_labels(title)
    title = re.sub(r"(?i)\s*[-|｜–—:]*\s*(?:official\s*(?:music\s*)?(?:video|audio|mv)|lyrics?(?:\s+video)?|เนื้อเพลง|เนื้อร้อง|karaoke|special\s+version)\s*[|｜]?\s*$", "", title)
    title = re.sub(r"\s+", " ", title).strip(" \t-–—|｜")
    channel = re.sub(r"(?i)\s*(?:-\s*)?(?:official\s+(?:channel|artist)|topic)\s*$", "", channel).strip()
    credit = channel
    parts = re.split(r"\s+[-–—|｜]\s+", title, maxsplit=1)
    if len(parts) == 2:
        left, right = (part.strip(" \t|｜") for part in parts)
        if _lyrics_credit_first(left, right, channel):
            if _lyrics_channel_is_brand(channel) and re.search(r"^[A-Za-z0-9][A-Za-z0-9 '\-]*$", right):
                artist_prefix = next((prefix for prefix in ("WANYAi แว่นใหญ่", "WANYAi")
                                      if _lyrics_match_key(left).startswith(_lyrics_match_key(prefix))), "")
                if artist_prefix:
                    song_title = left[len(artist_prefix):].strip()
                    title = f"{song_title} ({right})" if song_title else right
                    credit = "WANYAi" if _lyrics_match_key(artist_prefix) in {
                        "wanyai", "wanyaiแว่นใหญ่"
                    } else artist_prefix
                else:
                    credit, title = left, right
            else:
                credit, title = left, right
        else:
            title, credit = left, right
    else:
        leading = re.match(r"(?i)^\s*(เอเชียเซเว่น|asia\s*0?7)\s+(.+?)\s*$", title)
        if leading:
            credit, title = leading.group(1), leading.group(2)
        else:
            # A feature credit may be attached to an otherwise unseparated title.
            feature = re.split(r"(?i)\s+(?:feat(?:uring)?|ft)\.?\s*", title, maxsplit=1)
            if len(feature) == 2:
                title = feature[0]
    artists = _lyrics_artist_parts(credit)
    artist = artists[0] if artists else ""
    if _lyrics_match_key(artist) in {"wanyai", "wanyaiแว่นใหญ่"}:
        artist = "WANYAi"
    if _lyrics_match_key(artist) in {"เอเชียเซเว่น", "asia7", "asia07"}:
        artist = "ASIA7"
    return title.strip(), artist


def _lyrics_query_variants(track: dict) -> list[str]:
    title, artist = _lyrics_metadata(track)
    raw = _lyrics_clean_metadata(track.get("title"))
    # Extract alternative spellings and collaborators from the original credit.
    split = re.split(r"\s+[-–—|｜]\s+", raw, maxsplit=1)
    channel = _lyrics_clean_metadata(track.get("author")).strip()
    credit = (split[0] if _lyrics_credit_first(split[0], split[1], channel) else split[1]) if len(split) == 2 else channel
    if len(split) == 2 and _lyrics_channel_is_brand(channel) and re.search(
        r"^[A-Za-z0-9][A-Za-z0-9 '\-]*$", split[1].strip()
    ):
        artist_prefix = next((prefix for prefix in ("WANYAi แว่นใหญ่", "WANYAi")
                              if _lyrics_match_key(split[0]).startswith(_lyrics_match_key(prefix))), "")
        if artist_prefix:
            credit = "WANYAi"
    credit = re.sub(r"[\[(（【「『](?:[^)\]）】」』]*(?:official|joox|lyrics|เนื้อเพลง)[^)\]）】」』]*)[\])）】」』]", " ", credit, flags=re.I)
    aliases = _lyrics_artist_parts(credit)
    if channel and not _lyrics_channel_is_brand(channel):
        aliases.extend(_lyrics_artist_parts(channel))
    collaborators = []
    for name in re.findall(
        r"[\[(（【]\s*(?:ร่วมกับ|feat(?:uring)?\.?|ft\.?)\s*([^\])）】]+)[\])）】]",
        raw, flags=re.I,
    ):
        collaborators.extend(_lyrics_artist_parts(name))

    # Thai spellings in YouTube titles often differ from the Latin artist names
    # used by lyric catalogs. Include a few established spellings as fallbacks.
    known_search_aliases = {
        "ลิปตา": ("Lipta",),
        "เมอร์": ("Mirrr",),
        "มิรร": ("Mirrr",),
        "ป๊อบปองกูล": ("Pop Pongkool",),
        "ดาเอ็นโดรฟิน": ("Da Endorphine",),
        "ทิลลี่เบิร์ด": ("Tilly Birds",),
        "ไมยราพ": ("MAIYARAP",),
        "ส้มมารี": ("Zom Marie",),
    }
    artist_search_aliases = list(aliases)
    if artist:
        artist_search_aliases.extend(known_search_aliases.get(_lyrics_match_key(artist), ()))
    collaborator_search_aliases = list(collaborators)
    for collaborator in collaborators:
        collaborator_search_aliases.extend(
            known_search_aliases.get(_lyrics_match_key(collaborator), ())
        )
    # English title aliases appear both in parentheses and after a pipe.
    title_alias = (
        re.fullmatch(r"(.+?)\s*[（(]([A-Za-z0-9][A-Za-z0-9 '\-]*)[)）]", title)
        or re.fullmatch(r"(.+?)\s*[|｜]\s*([A-Za-z0-9][A-Za-z0-9 '\-]*)", title)
    )
    base_title = title_alias.group(1).strip() if title_alias else title
    credited_artists = _lyrics_credit_artists(track)
    credit_query = " ".join(credited_artists)
    featured_artists = [name for name in credited_artists if not _lyrics_artist_matches(artist, name)]
    values = [
        f"{title} {artist}" if artist else title,
        f"{base_title} {credit_query}" if credit_query else base_title,
    ]
    if title_alias:
        values.append(f"{title_alias.group(2)} {credit_query}".strip())
    values.extend(f"{base_title} {name}" for name in featured_artists)
    values.append(f"{base_title} {artist}" if artist else base_title)
    # Search the clean song title with its embedded collaborators before
    # falling back to title-only queries; otherwise the first few provider
    # searches can all be near-duplicates of the same incorrect title.
    primary_aliases = [
        alias for alias in artist_search_aliases
        if _lyrics_artist_matches(artist, alias)
        and _lyrics_match_key(alias) != _lyrics_match_key(artist)
    ]
    featured_aliases = [
        alias for alias in [*collaborator_search_aliases, *aliases]
        if alias and not _lyrics_artist_matches(artist, alias)
    ]
    for alias in primary_aliases:
        values.append(f"{base_title} {alias}")
    for alias in featured_aliases:
        values.append(f"{base_title} {artist} {alias}".strip())
    for alias in featured_aliases:
        values.append(f"{base_title} {alias}")
    if base_title != title:
        values.append(f"{base_title} {artist}" if artist else base_title)
    if base_title != title:
        values.append(base_title)
    if title_alias:
        values.extend([f"{title_alias.group(2)} {artist}".strip(), title])
    else:
        values.append(base_title)
    for alias in aliases:
        if _lyrics_match_key(alias) != _lyrics_match_key(artist):
            values.append(f"{base_title} {alias}")
            if base_title != title:
                values.append(f"{title} {alias}")
    values.append(f"{artist} {title}" if artist else title)
    variants = []
    for value in values:
        value = re.sub(r"\s+", " ", value).strip()
        if value and value not in variants:
            variants.append(value)
    return variants


def _lyrics_match_key(value) -> str:
    """Normalize metadata for language-neutral, punctuation-tolerant matching."""
    return re.sub(r"[^a-z0-9\u0e00-\u0e7f]", "", str(value or "").lower())


def _lyrics_artist_matches(expected: str, actual: str) -> bool:
    """Compare artist names across common Thai and Latin catalog spellings."""
    expected_key = _lyrics_match_key(expected)
    actual_key = _lyrics_match_key(actual)
    if not expected_key or not actual_key:
        return False
    equivalents = (
        {"ลิปตา", "lipta"},
        {"เมอร์", "มิรร", "mirrr"},
        {"ป๊อบปองกูล", "poppongkool"},
        {"ดาเอ็นโดรฟิน", "daendorphine"},
        {"ทิลลี่เบิร์ด", "tillybirds"},
        {"ไมยราพ", "maiyarap"},
        {"ส้มมารี", "zommarie"},
    )
    expected_keys = {expected_key}
    for group in equivalents:
        if expected_key in group:
            expected_keys.update(group)
    return any(key in actual_key or actual_key in key for key in expected_keys)


def _lyrics_credit_artists(track: dict) -> list[str]:
    """Collect the primary and featured performers from a video title/credit."""
    raw = _lyrics_clean_metadata(track.get("title"))
    channel = _lyrics_clean_metadata(track.get("author")).strip()
    parts = re.split(r"\s+[-–—|｜]\s+", raw, maxsplit=1)
    credit = channel
    if len(parts) == 2:
        left, right = (part.strip() for part in parts)
        credit = left if _lyrics_credit_first(left, right, channel) else right
        if _lyrics_channel_is_brand(channel) and re.search(r"^[A-Za-z0-9][A-Za-z0-9 '\-]*$", right):
            artist_prefix = next((prefix for prefix in ("WANYAi แว่นใหญ่", "WANYAi")
                                  if _lyrics_match_key(left).startswith(_lyrics_match_key(prefix))), "")
            if artist_prefix:
                credit = "WANYAi"
    credit = re.sub(
        r"[\[(（【「『](?:[^)\]）】」』]*(?:official|joox|lyrics|เนื้อเพลง)[^)\]）】」』]*)[\])）】」』]",
        " ", credit, flags=re.I,
    )
    names = _lyrics_artist_parts(credit)
    channel_name = re.sub(
        r"(?i)\s*(?:-\s*)?(?:official\s+(?:channel|artist)|topic)\s*$", "", channel
    ).strip()
    if channel_name and not _lyrics_channel_is_brand(channel_name):
        names.extend(_lyrics_artist_parts(channel_name))
    for collaborator in re.findall(
        r"[\[(（【]\s*(?:ร่วมกับ|feat(?:uring)?\.?|ft\.?)\s*([^)\]）】]+)[\])）】]",
        raw, flags=re.I,
    ):
        names.extend(_lyrics_artist_parts(collaborator))
    known = {
        "ลิปตา": "Lipta", "เมอร์": "Mirrr", "มิรร": "Mirrr",
        "ป๊อบปองกูล": "Pop Pongkool", "ดาเอ็นโดรฟิน": "Da Endorphine",
        "ทิลลี่เบิร์ด": "Tilly Birds", "ไมยราพ": "MAIYARAP",
        "ส้มมารี": "Zom Marie", "wanyai": "WANYAi", "wanyaiแว่นใหญ่": "WANYAi",
    }
    output, seen = [], set()
    for name in names:
        candidate = known.get(_lyrics_match_key(name), name)
        key = _lyrics_match_key(candidate)
        if key and key not in seen:
            seen.add(key)
            output.append(candidate)
    primary = _lyrics_metadata(track)[1]
    if primary and not any(_lyrics_artist_matches(primary, name) for name in output):
        output.insert(0, primary)
    return output


def _lyrics_artist_matches_track(track: dict, actual: str) -> bool:
    return any(_lyrics_artist_matches(name, actual) for name in _lyrics_credit_artists(track))


def _lyrics_unison(track: dict):
    video_id = track.get("videoId", "")
    base = "https://unison.betterlyrics.org/lyrics?"
    try:
        data = json.loads(_lyrics_http(base + urllib.parse.urlencode({"v": video_id})))
    except urllib.error.HTTPError as exc:
        # Unison returns HTTP 404 when a video has no direct entry. Continue
        # with its documented song + artist lookup instead of stopping here.
        if exc.code != 404:
            raise
        data = {}
    video_match = bool(data.get("success"))
    if not data.get("success"):
        title, artist = _lyrics_metadata(track)
        if title and artist:
            params = {"song": title, "artist": artist}
            if track.get("album"):
                params["album"] = track["album"]
            if track.get("duration"):
                params["duration"] = str(int(track["duration"]))
            data = json.loads(_lyrics_http(base + urllib.parse.urlencode(params)))
    if not data.get("success"):
        return None
    payload = data.get("data") or {}
    value = payload.get("lyrics") or ""
    fmt = (payload.get("format") or "").lower()
    lines = _lyrics_ttml(value) if fmt == "ttml" else _lyrics_lrc(value) if fmt == "lrc" else _lyrics_plain(value)
    matched_video_id = payload.get("videoId") or payload.get("video_id") or video_id
    href = "https://unison.betterlyrics.org/song/" + urllib.parse.quote(str(matched_video_id), safe="")
    submitter = payload.get("submitter") or payload.get("submittedBy") or payload.get("contributor") or ""
    submitter_url = payload.get("submitterUrl") or payload.get("contributorUrl") or payload.get("curatorUrl") or ""
    if isinstance(submitter, dict):
        key_id = submitter.get("keyId") or ""
        submitter_url = submitter_url or submitter.get("url") or submitter.get("profileUrl")
        submitter_url = submitter_url or ("https://unison.betterlyrics.org/curator/" + urllib.parse.quote(str(key_id), safe="") if key_id else "")
        submitter = submitter.get("displayName") or submitter.get("name") or submitter.get("username") or ""
    sync_type = (payload.get("syncType") or "").lower()
    quality = 4 if fmt == "ttml" and sync_type == "richsync" else 3 if fmt == "ttml" else 2 if fmt == "lrc" else 1
    return _lyrics_result(lines, "Unison", href, synced=fmt in ("ttml", "lrc"), quality=quality,
                          match="video" if video_match else "metadata",
                          duration=payload.get("duration") or payload.get("trackDuration"),
                          submitter=submitter, submitter_url=submitter_url)


def _lyrics_betterlyrics(track: dict):
    title, artist = _lyrics_metadata(track)
    params = {"s": title, "a": artist, "al": track.get("album", ""),
              "d": str(int(track.get("duration") or 0)), "v": track.get("videoId", "")}
    data = json.loads(_lyrics_http("https://api.betterlyrics.org/getLyrics?" + urllib.parse.urlencode(params)))
    value = data.get("ttml") or data.get("lyrics") or ""
    lines = _lyrics_ttml(value)
    quality = 4 if lines else 2
    lines = lines or _lyrics_lrc(value)
    return _lyrics_result(lines, "BetterLyrics", "https://betterlyrics.org/", synced=True, quality=quality, match="metadata")


def _lyrics_lrc_red(track: dict):
    title, artist = _lyrics_metadata(track)
    all_hits = []

    # The metadata match endpoint is more reliable than a free-text search when
    # YouTube's title and channel name are reasonably clean.
    if title and artist:
        params = {"title": title, "artist": artist}
        if track.get("duration"):
            params["duration"] = str(int(track["duration"]))
        try:
            data = json.loads(_lyrics_http("https://lrc.red/match.json?" + urllib.parse.urlencode(params)))
            all_hits.extend(data.get("hits") or [] if isinstance(data, dict) else [])
        except Exception:
            pass

    # Search using both the cleaned title/artist and title alone. A lot of
    # YouTube uploads put the label or channel in the author field.
    for query in _lyrics_query_variants(track)[:3]:
        try:
            data = json.loads(_lyrics_http("https://lrc.red/search.json?" + urllib.parse.urlencode({"q": query, "in": "title,artist"})))
        except Exception:
            continue
        hits = data if isinstance(data, list) else data.get("results") or data.get("hits") or data.get("data") or []
        if isinstance(hits, dict):
            hits = hits.get("results") or hits.get("hits") or []
        if isinstance(hits, list):
            all_hits.extend(hits)

    wanted = _lyrics_match_key(title + artist)
    wanted_title = _lyrics_match_key(title)
    ranked = []
    seen_isrc = set()
    for hit in all_hits:
        if not isinstance(hit, dict):
            continue
        duration_fit = _lyrics_duration_matches(hit, track.get("duration"))
        isrc = hit.get("isrc") or hit.get("ISRC")
        if not isrc or isrc in seen_isrc:
            continue
        seen_isrc.add(isrc)
        hit_title = str(hit.get("title") or "")
        hit_artist = str(hit.get("artist") or hit.get("artists") or "")
        title_key, artist_key = _lyrics_match_key(hit_title), _lyrics_match_key(hit_artist)
        title_match = bool(title_key and wanted_title and (title_key in wanted_title or wanted_title in title_key))
        artist_match = _lyrics_artist_matches_track(track, artist_key)
        actual = _lyrics_match_key(hit_title + hit_artist)
        score = (2 if title_match else 0) + (1 if artist_match else 0)
        if wanted and actual and (actual in wanted or wanted in actual):
            score += 2
        # Keep a strong title+artist match even when an MV has extra intro or
        # outro time that makes its total duration differ from the song.
        if score <= 0 or (not duration_fit and not (title_match and artist_match)):
            continue
        ranked.append((score, duration_fit, hit, isrc))
    if not ranked:
        return None
    ranked.sort(key=lambda item: (item[0], item[1]), reverse=True)
    for _, _, hit, isrc in ranked[:5]:
        href = "https://lrc.red/s/" + urllib.parse.quote(str(isrc), safe="")
        try:
            raw = _lyrics_http(href + ".ttml")
            lines = _lyrics_ttml(raw) or _lyrics_lrc(raw)
            if lines:
                return _lyrics_result(lines, "lrc.red", href, synced=True, quality=3 if raw.lstrip().startswith("<") else 2,
                                      duration=hit.get("duration"))
        except Exception:
            continue
    return None


def _lyrics_binimum(track: dict):
    """Fallback through BiniLyrics' metadata index and its TTML storage URL."""
    queries = _lyrics_query_variants(track)
    if not queries:
        return None
    results = []
    for query in queries[:3]:
        try:
            data = json.loads(_lyrics_http(
                "https://lyrics-api.binimum.org/getLyrics?" + urllib.parse.urlencode({"q": query}),
                timeout=4.0,
            ))
        except Exception:
            continue
        if isinstance(data, dict) and isinstance(data.get("results"), list):
            results.extend(data["results"])
    if not results:
        return None

    target_title, target_artist = _lyrics_metadata(track)
    target_title_key = _lyrics_match_key(target_title)
    target = _lyrics_match_key(target_title + target_artist)
    ranked = []
    seen = set()
    for item in results:
        if not isinstance(item, dict):
            continue
        duration_fit = _lyrics_duration_matches(item, track.get("duration"))
        isrc = str(item.get("isrc") or item.get("id") or "")
        if not isrc or isrc in seen:
            continue
        seen.add(isrc)
        item_title = str(item.get("track_name") or "")
        item_artist = str(item.get("artist_name") or "")
        item_title_key, item_artist_key = _lyrics_match_key(item_title), _lyrics_match_key(item_artist)
        title_match = bool(item_title_key and target_title_key and (item_title_key in target_title_key or target_title_key in item_title_key))
        artist_match = _lyrics_artist_matches_track(track, item_artist_key)
        actual = _lyrics_match_key(item_title + item_artist)
        score = (2 if title_match else 0) + (1 if artist_match else 0)
        if target and actual and (actual in target or target in actual):
            score += 2
        if score <= 0 or (not duration_fit and not (title_match and artist_match)):
            continue
        ranked.append((score, duration_fit, item, isrc))
    ranked.sort(key=lambda row: (row[0], row[1]), reverse=True)

    for _, _, item, isrc in ranked[:4]:
        urls = [item.get("lyricsUrl")]
        # Some index entries omit lyricsUrl even though the ISRC file exists.
        urls.append("https://lyrics-storage.binimum.org/" + urllib.parse.quote(isrc, safe="") + ".ttml")
        for url in urls:
            if not isinstance(url, str) or urllib.parse.urlparse(url).hostname not in ("lrc.red", "lyrics-storage.binimum.org"):
                continue
            try:
                raw = _lyrics_http(url, timeout=4.0)
            except Exception:
                continue
            lines = _lyrics_ttml(raw) or _lyrics_lrc(raw)
            if lines:
                timing = str(item.get("timing_type") or "").lower()
                quality = 4 if timing == "word" else 3
                return _lyrics_result(lines, "BiniLyrics", url, synced=True, quality=quality,
                                      duration=item.get("duration"))
    return None


def _lyrics_lyricsplus(track: dict):
    title, artist = _lyrics_metadata(track)
    params = {"title": title, "artist": artist,
              "duration": str(int(track.get("duration") or 0))}
    raw = _lyrics_http("https://lyricsplus.binimum.org/v2/lyrics/get?" + urllib.parse.urlencode(params),
                       headers={"X-Client-Package": "FakSong <https://github.com/zpleum/FakSong>"})
    try:
        data = json.loads(raw)
    except json.JSONDecodeError:
        data = {"lyrics": raw}
    lines = _lyrics_kpoe(data, track.get("duration"))
    if lines:
        synced = (data.get("type") or "").lower() != "plain"
        quality = 4 if (data.get("type") or "").lower() == "word" else 3 if synced else 1
        metadata = data.get("metadata") or {}
        return _lyrics_result(lines, "LyricsPlus", "https://lyricsplus.binimum.org/", synced=synced,
                              quality=quality, duration=metadata.get("totalDuration") if isinstance(metadata, dict) else None)
    value = data.get("ttml") or data.get("syncedLyrics") or data.get("lyrics") or ""
    fmt = (data.get("format") or "").lower()
    lines = _lyrics_ttml(value) or _lyrics_lrc(value) or _lyrics_plain(value)
    quality = 4 if _lyrics_ttml(value) else 2 if _lyrics_lrc(value) else 1
    metadata = data.get("metadata") or {}
    return _lyrics_result(lines, "LyricsPlus", "https://lyricsplus.binimum.org/", synced=fmt != "plain",
                          quality=quality, duration=metadata.get("totalDuration") if isinstance(metadata, dict) else None)


def _lyrics_lrclib(track: dict):
    title, artist = _lyrics_metadata(track)
    params = {"track_name": title, "artist_name": artist}
    duration = int(track.get("duration") or 0)
    if duration:
        params["duration"] = str(duration)
    base = "https://lrclib.net/api/"
    headers = {"User-Agent": "FakSong/1.0 (https://github.com/zpleum/FakSong)"}
    candidates = []
    exact_candidate = None
    try:
        exact = json.loads(_lyrics_http(base + "get?" + urllib.parse.urlencode(params), headers=headers))
        if isinstance(exact, dict):
            exact_candidate = exact
            candidates.append((exact, "exact"))
    except Exception:
        pass
    if not exact_candidate or not exact_candidate.get("syncedLyrics"):
        for query in _lyrics_query_variants(track)[:3]:
            try:
                search = json.loads(_lyrics_http(base + "search?" + urllib.parse.urlencode({"q": query}), headers=headers))
            except Exception:
                continue
            if isinstance(search, list):
                candidates.extend((item, "metadata") for item in search[:5] if isinstance(item, dict))
    expected_title = _lyrics_match_key(title)
    ranked = []
    for item, match_type in candidates:
        if not isinstance(item, dict):
            continue
        duration_fit = _lyrics_duration_matches(item, duration)
        item_title = _lyrics_match_key(item.get("trackName") or item.get("track_name") or item.get("name"))
        item_artist = _lyrics_match_key(item.get("artistName") or item.get("artist_name") or item.get("artist"))
        title_match = bool(item_title and expected_title and (item_title in expected_title or expected_title in item_title))
        artist_match = _lyrics_artist_matches_track(track, item_artist)
        if not duration_fit and not (title_match and artist_match):
            continue
        score = 0
        if title_match:
            score += 2
        if artist_match:
            score += 1
        if match_type == "exact":
            score += 2
        if score:
            delta = _lyrics_duration_delta(item, duration)
            ranked.append((score, duration_fit, item, match_type, delta))
    ranked.sort(key=lambda row: (
        row[0], row[3] == "exact", row[1],
        -row[4] if row[4] is not None else float("-inf"),
    ), reverse=True)
    best = None
    best_match = "metadata"
    best_duration = None
    for _, _, item, match_type, _delta in ranked:
        if not isinstance(item, dict):
            continue
        lyrics = item.get("syncedLyrics") or ""
        lines = _lyrics_lrc(lyrics)
        if lines:
            best = lines
            best_match = match_type
            best_duration = item.get("duration")
            break
    if best:
        return _lyrics_result(best, "LRCLIB", "https://lrclib.net/", synced=True, quality=2,
                              match=best_match, duration=best_duration)
    return None


def _lyrics_youtube_music(track: dict):
    try:
        from ytmusicapi import YTMusic
        client = YTMusic()
        watch = client.get_watch_playlist(videoId=track.get("videoId", ""), limit=1) or {}
        lyrics_info = watch.get("lyrics") or {}
        browse_id = lyrics_info.get("browseId") if isinstance(lyrics_info, dict) else lyrics_info
        if not browse_id:
            return None
        result = client.get_lyrics(browse_id, timestamps=True) or {}
        value = result.get("lyrics") or result.get("timedLyrics") or ""
        lines = []
        if isinstance(value, list):
            for item in value:
                if isinstance(item, dict):
                    text = item.get("text") or ""
                    at = item.get("start_time", item.get("startTime", item.get("time")))
                else:
                    text = getattr(item, "text", "")
                    at = getattr(item, "start_time", getattr(item, "startTime", getattr(item, "time", None)))
                try:
                    at = float(at) / 1000 if at is not None else None
                except (TypeError, ValueError):
                    at = None
                if at is not None and text:
                    lines.append({"time": at, "text": str(text).strip()})
            lines.sort(key=lambda row: row["time"])
        elif isinstance(value, str):
            lines = _lyrics_lrc(value)
        synced = bool(lines)
        if not lines:
            lines = _lyrics_plain(value if isinstance(value, str) else "")
        return _lyrics_result(lines, "YouTube Music", "https://music.youtube.com/watch?v=" + urllib.parse.quote(track.get("videoId", "")),
                              synced=synced, quality=2 if synced else 1, match="video")
    except Exception:
        return None


def _lyrics_liriqo_candidates(track: dict, *, full=False):
    """Fetch LiriQo results, optionally waiting for its full provider set."""
    title, artist = _lyrics_metadata(track)
    params = {
        "v": track.get("videoId", ""),
        "title": title,
        "artist": artist,
    }
    if full:
        params["full"] = "1"
    if track.get("duration"):
        params["duration"] = str(int(track["duration"]))
    url = "https://api.liriqo-alfarrizi.my.id/v1/lyrics?" + urllib.parse.urlencode(params)
    headers = {
        "User-Agent": "FakSong/1.0 (+https://github.com/zpleum/FakSong)",
        "X-Client-ID": "faksong-lyrics-integration",
    }
    data = json.loads(_lyrics_http(url, timeout=12.0 if full else 7.0, headers=headers))
    tracks = data.get("tracks") if isinstance(data, dict) else None
    primary = data.get("primary") if isinstance(data, dict) else None
    candidates = ([primary] if isinstance(primary, dict) else [])
    if isinstance(tracks, list):
        candidates.extend(item for item in tracks if isinstance(item, dict) and item is not primary)

    source_names = {
        "apple_music_liriqo": "Apple Music",
        "unison_community": "Unison",
        "netease": "NetEase",
        "petitlyrics": "PetitLyrics",
        "kugou_legato": "KuGou",
        "kuwo": "Kuwo",
        "migu": "Migu",
        "qq_portato": "QQ Music",
        "lrclib": "LRCLIB",
        "ytm_line": "YouTube Music",
    }
    metadata = data.get("metadata") if isinstance(data, dict) else {}
    if not isinstance(metadata, dict):
        metadata = {}
    results = []
    for item in candidates:
        timed = item.get("timed") or []
        if not isinstance(timed, list):
            continue
        lines = []
        for row in timed:
            if not isinstance(row, dict):
                continue
            raw_at = row.get("start", row.get("startTimeMs", row.get("time")))
            try:
                at = _lyrics_time(raw_at) if isinstance(raw_at, str) and ":" in raw_at else float(raw_at) / 1000
            except (TypeError, ValueError):
                continue
            text = str(row.get("text") or "")
            if not text and isinstance(row.get("words"), list):
                text = "".join(str(word.get("text") or "") for word in row["words"] if isinstance(word, dict))
            text = re.sub(r"\s+", " ", text).strip()
            if text:
                lines.append({"time": at, "text": text})
        if not lines:
            continue
        lines.sort(key=lambda line: line["time"])
        provider = str(item.get("upstreamProvider") or item.get("lyricsSource") or item.get("provider") or "")
        provider_name = source_names.get(provider, provider.replace("_", " ").strip().title())
        source = f"{provider_name} via LiriQo" if provider_name else "LiriQo"
        source_url = item.get("sourceUrl") or "https://github.com/AlFarrizi-Studio/LiriQo"
        if not str(source_url).startswith("https://"):
            source_url = "https://github.com/AlFarrizi-Studio/LiriQo"
        sync_level = str(item.get("syncLevel") or "").lower()
        quality = 4 if sync_level == "word" else 3 if sync_level == "line" else 2
        result = _lyrics_result(
            lines, source, source_url, synced=True, quality=quality,
            match="metadata", duration=item.get("duration") or (metadata or {}).get("duration"),
        )
        if result:
            provider_key = re.sub(r"[^a-z0-9]+", "_", provider.lower()).strip("_") or "unknown"
            result["sourceKey"] = "liriqo:" + provider_key
            results.append(result)
    return results


def _lyrics_liriqo(track: dict):
    candidates = _lyrics_liriqo_candidates(track)
    return max(candidates, key=lambda item: _lyrics_rank(item, track), default=None)


def _lyrics_liriqo_full(track: dict):
    return _lyrics_liriqo_candidates(track, full=True)


LYRICS_PROVIDERS = (
    (_lyrics_unison, "unison"),
    (_lyrics_youtube_music, "youtube_music"),
    (_lyrics_betterlyrics, "betterlyrics"),
    (_lyrics_binimum, "binimum"),
    (_lyrics_lyricsplus, "lyricsplus"),
    (_lyrics_lrclib, "lrclib"),
    (_lyrics_lrc_red, "lrc_red"),
    (_lyrics_liriqo, "liriqo"),
)


def _lyrics_cache_key(track: dict) -> str:
    return track.get("videoId", "") + "|" + str(track.get("title", "")) + "|" + str(track.get("author", ""))


def _lyrics_candidates_cache_key(track: dict, *, full=False) -> str:
    key = _lyrics_cache_key(track)
    return key + ("|full" if full else "")


def _lyrics_rank(item: dict, track: dict):
    match_rank = {"metadata": 0, "exact": 1, "video": 2}
    expected_duration = track.get("duration") or 0
    delta = _lyrics_duration_delta({"duration": item.get("duration")}, expected_duration)
    duration_fit = delta is not None and delta <= _lyrics_duration_tolerance(expected_duration)
    lines = item.get("lines") or []
    times = [
        float(line["time"])
        for line in lines
        if line.get("time") is not None
        and isinstance(line.get("time"), (int, float))
        and math.isfinite(float(line["time"]))
    ]
    try:
        expected_seconds = float(expected_duration or 0)
    except (TypeError, ValueError):
        expected_seconds = _lyrics_time(expected_duration) or 0.0
    coverage = min(max(times) / expected_seconds, 1.0) if times and expected_seconds > 0 else 0.0
    return (
        bool(item.get("synced")), min(len(lines), 250), coverage, duration_fit,
        -delta if delta is not None else float("-inf"),
        match_rank.get(item.get("match"), 0), item.get("quality", 1),
    )


def _usable_lyrics(candidate):
    return bool(candidate and candidate.get("lines") and candidate.get("synced"))


def _rank_unique_lyrics_candidates(candidates: list[dict], track: dict) -> list[dict]:
    candidates.sort(key=lambda item: _lyrics_rank(item, track), reverse=True)
    unique = []
    seen = set()
    for candidate in candidates:
        identity = candidate.get("sourceKey") or candidate.get("source")
        if identity in seen:
            continue
        seen.add(identity)
        unique.append(candidate)
    return unique


def _finish_lyrics_provider(cache_key: str, lookup_id: str, track: dict,
                            source_key: str, provider, future) -> None:
    new_candidates = []
    failed = False
    try:
        result = future.result()
        provider_candidates = result if isinstance(result, list) else [result]
        for candidate in provider_candidates:
            if not _usable_lyrics(candidate):
                continue
            candidate = dict(candidate)
            candidate.setdefault("sourceKey", source_key)
            new_candidates.append(candidate)
    except Exception as exc:
        failed = True
        print(f"[lyrics-options] {provider.__name__} failed: {type(exc).__name__}")

    with LYRICS_CACHE_LOCK:
        cached = LYRICS_CANDIDATES_CACHE.get(cache_key)
        if not cached or len(cached) < 7 or cached[6] != lookup_id:
            return
        candidates = list(cached[1])
        seen = {item.get("sourceKey") or item.get("source") for item in candidates}
        candidates.extend(candidate for candidate in new_candidates
                          if (candidate.get("sourceKey") or candidate.get("source")) not in seen)
        candidates = _rank_unique_lyrics_candidates(candidates, track)
        failed_sources = cached[3] + int(failed)
        outstanding = max(0, cached[5] - 1)
        LYRICS_CANDIDATES_CACHE[cache_key] = (
            time.time(), candidates, outstanding == 0, failed_sources,
            cached[4], outstanding, lookup_id,
        )
        if new_candidates:
            # A previous fast miss must not hide a result returned by a slow provider.
            LYRICS_CACHE.pop(_lyrics_cache_key(track), None)


def find_lyrics_candidates(track: dict, *, full=False):
    """Find alternate synchronized lyric sources on demand for the host picker."""
    video_id = track.get("videoId", "")
    if not VIDEO_ID_RE.fullmatch(video_id or ""):
        return []
    cache_key = _lyrics_candidates_cache_key(track, full=full)
    now = time.time()
    with LYRICS_CACHE_LOCK:
        cached = LYRICS_CANDIDATES_CACHE.get(cache_key)
        cached_complete = len(cached) > 2 and cached[2] if cached else False
        cached_ttl = LYRICS_CANDIDATES_CACHE_TTL if cached_complete else 60
        if cached and now - cached[0] < cached_ttl:
            return cached[1]

    providers = tuple(
        (_lyrics_liriqo_full if full and source_key == "liriqo" else provider, source_key)
        for provider, source_key in LYRICS_PROVIDERS
    )
    futures = {
        LYRICS_CANDIDATES_POOL.submit(provider, track): (provider, source_key)
        for provider, source_key in providers
    }
    done, pending = wait(futures, timeout=5.5)
    candidates = []
    failed_sources = 0
    for future in done:
        provider, source_key = futures[future]
        try:
            result = future.result()
            provider_candidates = result if isinstance(result, list) else [result]
            for candidate in provider_candidates:
                if not _usable_lyrics(candidate):
                    continue
                candidate = dict(candidate)
                candidate.setdefault("sourceKey", source_key)
                candidates.append(candidate)
        except Exception as exc:
            failed_sources += 1
            print(f"[lyrics-options] {provider.__name__} failed: {type(exc).__name__}")
    unique = _rank_unique_lyrics_candidates(candidates, track)
    lookup_id = secrets.token_hex(8)

    with LYRICS_CACHE_LOCK:
        if len(LYRICS_CANDIDATES_CACHE) > 100:
            for key, value in list(LYRICS_CANDIDATES_CACHE.items()):
                if now - value[0] >= LYRICS_CANDIDATES_CACHE_TTL:
                    LYRICS_CANDIDATES_CACHE.pop(key, None)
            if len(LYRICS_CANDIDATES_CACHE) > 100:
                LYRICS_CANDIDATES_CACHE.clear()
        LYRICS_CANDIDATES_CACHE[cache_key] = (
            now, unique, not pending, failed_sources, len(futures), len(pending), lookup_id,
        )
    # Keep slow providers alive and merge their results into the same lookup.
    # The host can retry briefly and pick up a result without restarting every source.
    for future in pending:
        provider, source_key = futures[future]
        def on_done(completed, key=cache_key, run_id=lookup_id, item=dict(track),
                    source=source_key, fn=provider):
            _finish_lyrics_provider(key, run_id, item, source, fn, completed)
        future.add_done_callback(on_done)
    return unique


def find_lyrics(track: dict):
    video_id = track.get("videoId", "")
    if not VIDEO_ID_RE.fullmatch(video_id or ""):
        return None
    cache_key = _lyrics_cache_key(track)
    now = time.time()
    with LYRICS_CACHE_LOCK:
        cached = LYRICS_CACHE.get(cache_key)
        ttl = LYRICS_CACHE_TTL if cached and cached[1] else LYRICS_MISS_CACHE_TTL
        if cached and now - cached[0] < ttl:
            return cached[1]

    # Query sources concurrently and rank every result returned in the short
    # lookup window. This prevents the first qualifying source from winning
    # simply because it appears earlier in a serial provider list.
    candidates = find_lyrics_candidates(track)
    result = candidates[0] if candidates else None
    with LYRICS_CACHE_LOCK:
        # A provider may have finished just after find_lyrics_candidates returned.
        latest = LYRICS_CANDIDATES_CACHE.get(cache_key)
        if not result and latest and latest[1]:
            result = latest[1][0]
        if len(LYRICS_CACHE) > 200:
            for key, value in list(LYRICS_CACHE.items()):
                ttl = LYRICS_CACHE_TTL if value[1] else LYRICS_MISS_CACHE_TTL
                if now - value[0] >= ttl:
                    LYRICS_CACHE.pop(key, None)
            if len(LYRICS_CACHE) > 200:
                LYRICS_CACHE.clear()
        LYRICS_CACHE[cache_key] = (now, result)
    return result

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
        was_departing = client_id in departing
        if update_seen:
            seen[client_id] = now
        if page_id and (pages.get(client_id) != page_id or departing.get(client_id) == page_id):
            pages[client_id] = page_id
            departing.pop(client_id, None)
        if (is_new or was_departing) and update_seen:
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
        bump(room)

    timer = threading.Timer(delay, release)
    timer.daemon = True
    timer.start()


def guests_online(room: dict) -> int:
    with room["cond"]:
        expire_guests(room)
        departing = room.get("guest_departing", {})
        return sum(1 for client_id in room["seen"] if client_id not in departing)


def clean_presence_label(value, fallback: str, limit: int = 40) -> str:
    label = re.sub(r"[\x00-\x1f\x7f<>]", "", str(value or ""))
    label = re.sub(r"\s+", " ", label).strip()[:limit]
    return label or fallback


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
            {key: session.get(key) for key in ("id", "name", "device", "joinedAt")}
            for session in room.setdefault("admin_sessions", {}).values()
            if any(page_id not in session.setdefault("leaving", {})
                   for page_id in session.setdefault("pages", {}))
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
    online = max(1, guests_online(room))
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
    return state


# ---- persistence (cheap: rooms survive a service restart) ------------------ #

def _dumpable():
    out = {}
    for key, room in ROOMS.items():
        snap = {k: v for k, v in room.items() if k not in ("cond", "guest_pages", "guest_departing", "admin_sessions", "admin_departing", "admin_events")}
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
    for key, snap in data.items():
        room = new_room(snap["key"], snap.get("password", ""))
        room.update({k: v for k, v in snap.items() if k not in ("cond",)})
        room["cond"] = threading.Condition()
        room["seen"] = {}
        room["admin_sessions"] = {}
        room["admin_departing"] = {}
        room["admin_events"] = []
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
    if legacy_plaintext:
        if not save_rooms():
            raise RuntimeError("Could not encrypt legacy rooms.json; room data remains unchanged.")


# --------------------------------------------------------------------------- #
# YouTube helpers
# --------------------------------------------------------------------------- #


def _text(node) -> str:
    if not node:
        return ""
    if isinstance(node, str):
        return node
    if "simpleText" in node:
        return node["simpleText"]
    if "runs" in node:
        return "".join(r.get("text", "") for r in node["runs"])
    return ""


def _dur_secs(text: str):
    text = (text or "").strip()
    if not text:
        return None
    parts = text.split(":")
    try:
        nums = [int(p) for p in parts]
    except ValueError:
        return None
    secs = 0
    for n in nums:
        secs = secs * 60 + n
    return secs or None


def yt_search(query: str, limit: int = 12, timeout: float = 12) -> list:
    url = "https://www.youtube.com/results?search_query=" + urllib.parse.quote_plus(query)
    req = urllib.request.Request(
        url,
        headers={"User-Agent": UA, "Accept-Language": "en-US,en;q=0.9", "Cookie": "CONSENT=YES+1"},
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        html = resp.read().decode("utf-8", "replace")
    m = re.search(r"var ytInitialData = (\{.*?\});</script>", html)
    if not m:
        raise RuntimeError("could not parse YouTube results")
    data = json.loads(m.group(1))

    found, seen = [], set()
    candidate_limit = min(max(limit * 2, limit + 6), 40)

    def walk(node):
        if len(found) >= candidate_limit:
            return
        if isinstance(node, dict):
            vr = node.get("videoRenderer")
            if isinstance(vr, dict):
                vid = vr.get("videoId")
                if vid and vid not in seen:
                    seen.add(vid)
                    thumbs = (vr.get("thumbnail") or {}).get("thumbnails") or []
                    thumb = (
                        thumbs[-1]["url"]
                        if thumbs
                        else f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg"
                    )
                    if thumb.startswith("//"):
                        thumb = "https:" + thumb
                    art = re.sub(r"/[^/]+$", "/hqdefault.jpg", thumb)
                    found.append(
                        {
                            "videoId": vid,
                            "title": _text(vr.get("title")),
                            "author": _text(vr.get("ownerText"))
                            or _text(vr.get("longBylineText")),
                            "album": "",
                            "duration": _dur_secs(_text(vr.get("lengthText"))),
                            "art": art,
                            "thumb": thumb,
                        }
                    )
            for value in node.values():
                walk(value)
        elif isinstance(node, list):
            for value in node:
                walk(value)

    walk(data)
    if not found:
        return found

    # Screen age gates in parallel so one search result page does not stall on
    # serial video checks. A confirmed age-restricted result is never shown.
    statuses = _youtube_age_batch([item["videoId"] for item in found], min(4.0, timeout)) if YOUTUBE_API_KEY else None
    unresolved = [item["videoId"] for item in found if statuses is None or statuses.get(item["videoId"]) is None]
    futures = {vid: AGE_CHECK_POOL.submit(_video_age_status, vid, min(4.0, timeout), False)
               for vid in unresolved}
    deadline = time.monotonic() + min(3.0, max(0.5, timeout * 0.35))
    results = []
    for item in found:
        vid = item["videoId"]
        restricted = statuses.get(vid) if statuses is not None else None
        if restricted is None:
            future = futures.get(vid)
            remaining = deadline - time.monotonic()
            try:
                restricted = future.result(timeout=max(0, remaining)) if future and remaining > 0 else None
            except Exception:  # A transient check error is resolved again before enqueue.
                restricted = None
        if restricted is not True:
            results.append(item)
            if len(results) >= limit:
                break
    # Search already removes every result that is confirmed age restricted.
    # Remember these results so a temporary YouTube check failure on Render
    # does not block a user from selecting a song they just found.
    _remember_discovered_results(results)
    return results


def _remember_discovered_results(items: list) -> None:
    now = time.time()
    with AGE_LOCK:
        expired = [vid for vid, seen_at in DISCOVERED_RESULT_CACHE.items()
                   if now - seen_at >= DISCOVERED_RESULT_TTL]
        for vid in expired:
            DISCOVERED_RESULT_CACHE.pop(vid, None)
        if len(DISCOVERED_RESULT_CACHE) + len(items) > 4096:
            DISCOVERED_RESULT_CACHE.clear()
        for item in items:
            video_id = item.get("videoId")
            if VIDEO_ID_RE.fullmatch(video_id or ""):
                DISCOVERED_RESULT_CACHE[video_id] = now


def _was_recent_discovered_result(video_id: str) -> bool:
    with AGE_LOCK:
        seen_at = DISCOVERED_RESULT_CACHE.get(video_id)
        if seen_at is None:
            return False
        if time.time() - seen_at >= DISCOVERED_RESULT_TTL:
            DISCOVERED_RESULT_CACHE.pop(video_id, None)
            return False
        return True


def _youtube_age_batch(video_ids: list, timeout: float = 5.0):
    """Check up to fifty IDs in one YouTube Data API request; return None on API failure."""
    ids = list(dict.fromkeys(vid for vid in video_ids if VIDEO_ID_RE.fullmatch(vid or "")))[:50]
    if not ids or not YOUTUBE_API_KEY:
        return {}
    params = urllib.parse.urlencode({"part": "contentDetails", "id": ",".join(ids), "key": YOUTUBE_API_KEY})
    req = urllib.request.Request(
        "https://www.googleapis.com/youtube/v3/videos?" + params,
        headers={"User-Agent": UA, "Accept": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            payload = json.loads(resp.read(500_000).decode("utf-8", "replace"))
    except Exception:  # noqa: BLE001
        return None
    statuses = {vid: None for vid in ids}
    for item in payload.get("items") or []:
        vid = item.get("id")
        if vid in statuses:
            rating = ((item.get("contentDetails") or {}).get("contentRating") or {}).get("ytRating")
            statuses[vid] = rating == "ytAgeRestricted"
    with AGE_LOCK:
        now = time.time()
        for vid, status in statuses.items():
            if status is not None:
                AGE_CACHE[vid] = (now, status)
    return statuses


def _video_age_status(video_id: str, timeout: float = 5.0, use_api: bool = True):
    """Return True for age restricted, False for verified playable, or None if unknown."""
    now = time.time()
    with AGE_LOCK:
        cached = AGE_CACHE.get(video_id)
        if cached and now - cached[0] < (AGE_CACHE_TTL if cached[1] is not None else AGE_UNKNOWN_TTL):
            return cached[1]

    status = None
    if YOUTUBE_API_KEY and use_api:
        try:
            params = urllib.parse.urlencode({"part": "contentDetails", "id": video_id, "key": YOUTUBE_API_KEY})
            req = urllib.request.Request(
                "https://www.googleapis.com/youtube/v3/videos?" + params,
                headers={"User-Agent": UA, "Accept": "application/json"},
            )
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                payload = json.loads(resp.read(200_000).decode("utf-8", "replace"))
            items = payload.get("items") or []
            if items and items[0].get("id") == video_id:
                rating = ((items[0].get("contentDetails") or {}).get("contentRating") or {}).get("ytRating")
                status = rating == "ytAgeRestricted"
            elif not payload.get("error"):
                # An ID absent from a successful videos.list result is unavailable,
                # so keep it unknown and let the watch-page check try as a fallback.
                status = None
        except Exception:  # noqa: BLE001
            status = None

    if status is None:
        try:
            req = urllib.request.Request(
                f"https://www.youtube.com/watch?v={video_id}&hl=en",
                headers={"User-Agent": UA, "Accept-Language": "en-US,en;q=0.9", "Cookie": "CONSENT=YES+1"},
            )
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                html = resp.read(2_500_000).decode("utf-8", "replace")
            if re.search(r'<meta[^>]+(?:property|name)=["\'](?:og:restrictions:age|rating)["\'][^>]+content=["\'](?:18\+|adult)["\']', html, re.I):
                status = True
            else:
                marker = "var ytInitialPlayerResponse = "
                index = html.find(marker)
                if index >= 0:
                    start = html.find("{", index + len(marker))
                    if start >= 0:
                        player, _ = json.JSONDecoder().raw_decode(html[start:])
                        playability = player.get("playabilityStatus") or {}
                        details = player.get("videoDetails") or {}
                        reason = " ".join((playability.get("reason") or "", json.dumps(playability.get("messages") or [])))
                        status_value = playability.get("status")
                        rating = (details.get("contentRating") or {}).get("ytRating")
                        if rating == "ytAgeRestricted" or status_value == "AGE_CHECK_REQUIRED" or (
                            status_value == "LOGIN_REQUIRED" and re.search(r"age|birth|verify", reason, re.I)
                        ) or any(tag in html.lower() for tag in ("ageverificationrequired", "age_check_required", "desktoplegacyagegatereason")):
                            status = True
                        elif status_value == "OK" and details.get("videoId") == video_id:
                            status = False
        except Exception:  # noqa: BLE001
            status = None

    with AGE_LOCK:
        if len(AGE_CACHE) > 4096:
            AGE_CACHE.clear()
        AGE_CACHE[video_id] = (time.time(), status)
    return status


def _verified_age_safe(items: list, timeout: float = 3.0, *, allow_unknown: bool = False) -> list:
    """Filter confirmed age-restricted videos, optionally keeping unchecked results."""
    unique = {item.get("videoId"): item for item in items if VIDEO_ID_RE.fullmatch(item.get("videoId") or "")}
    statuses = _youtube_age_batch(list(unique), min(4.0, timeout)) if YOUTUBE_API_KEY else None
    unresolved = [vid for vid in unique if statuses is None or statuses.get(vid) is None]
    futures = {vid: AGE_CHECK_POOL.submit(_video_age_status, vid, min(4.0, timeout), False) for vid in unresolved}
    deadline = time.monotonic() + timeout
    safe = []
    for item in items:
        vid = item.get("videoId")
        if vid not in unique:
            continue
        future = futures.get(vid)
        remaining = deadline - time.monotonic()
        status = statuses.get(vid) if statuses is not None else None
        if status is None and future and remaining > 0:
            try:
                status = future.result(timeout=remaining)
            except Exception:  # noqa: BLE001
                status = None
        if status is False or (allow_unknown and status is None):
            safe.append(item)
    return safe


def extract_video_id(url: str):
    url = (url or "").strip()
    if VIDEO_ID_RE.match(url):
        return url
    patterns = [
        r"(?:youtube\.com/watch\?(?:[^&\s]*&)*v=)([A-Za-z0-9_-]{11})",
        r"(?:youtu\.be/)([A-Za-z0-9_-]{11})",
        r"(?:youtube\.com/shorts/)([A-Za-z0-9_-]{11})",
        r"(?:youtube\.com/embed/)([A-Za-z0-9_-]{11})",
        r"(?:youtube\.com/live/)([A-Za-z0-9_-]{11})",
        r"(?:music\.youtube\.com/watch\?(?:[^&\s]*&)*v=)([A-Za-z0-9_-]{11})",
    ]
    for pat in patterns:
        m = re.search(pat, url)
        if m:
            return m.group(1)
    return None


def _watch_details(video_id: str) -> dict:
    url = f"https://www.youtube.com/watch?v={video_id}"
    req = urllib.request.Request(
        url, headers={"User-Agent": UA, "Accept-Language": "en-US,en;q=0.9", "Cookie": "CONSENT=YES+1"}
    )
    with urllib.request.urlopen(req, timeout=12) as resp:
        html = resp.read().decode("utf-8", "replace")
    marker = "var ytInitialPlayerResponse = "
    idx = html.find(marker)
    if idx < 0:
        return {}
    start = html.index("{", idx)
    data, _ = json.JSONDecoder().raw_decode(html[start:])
    details = data.get("videoDetails") or {}
    thumbs = (details.get("thumbnail") or {}).get("thumbnails") or []
    secs = int(details.get("lengthSeconds") or 0)
    return {
        "title": details.get("title", ""),
        "author": details.get("author", ""),
        "duration": None if secs == 0 or secs > 108000 else secs,
        "thumb": thumbs[-1]["url"] if thumbs else "",
    }


def link_item(video_id: str) -> dict:
    item = {
        "videoId": video_id,
        "title": "",
        "author": "",
        "duration": None,
        "thumb": f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg",
    }
    try:
        url = (
            "https://www.youtube.com/oembed?format=json&url="
            + urllib.parse.quote(f"https://www.youtube.com/watch?v={video_id}", safe="")
        )
        req = urllib.request.Request(url, headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=10) as resp:
            data = json.loads(resp.read().decode("utf-8", "replace"))
        item["title"] = data.get("title", "")
        item["author"] = data.get("author_name", "")
        if data.get("thumbnail_url"):
            item["thumb"] = data["thumbnail_url"]
    except Exception:  # noqa: BLE001
        pass

    if not item["title"] or not item["author"] or item["duration"] is None:
        try:
            for key, value in _watch_details(video_id).items():
                if value and not item.get(key):
                    item[key] = value
        except Exception:  # noqa: BLE001
            pass

    if not item["title"]:
        item["title"] = f"YouTube video {video_id}"
    item["art"] = re.sub(
        r"/[^/]+$", "/hqdefault.jpg", item["thumb"].split("?")[0]
    )
    return item


# --------------------------------------------------------------------------- #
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
# Autoplay: find another song when the queue is empty.
# --------------------------------------------------------------------------- #

AUTO_HISTORY = 50          # Remember recent tracks to avoid repeats.
AUTO_MIN_SECS = 60         # Exclude Shorts and other short clips.
AUTO_MAX_SECS = 600        # Exclude compilations and long live streams.
AUTO_RETRY_SECS = 15
AUTO_SOURCE_TIMEOUT_SECS = 6
AUTO_SEARCH_TIMEOUT_SECS = 25
AUTO_SPREAD = 5            # Avoid artists from this many recent tracks when possible.
AUTO_BUSY: set = set()     # Kept in memory; not saved to rooms.json.
AUTO_FAILED: dict = {}
AUTO_RETRY_TIMERS: dict = {}
AUTO_LOCK = threading.Lock()
AUTO_FALLBACK_SONGS = (
    "ทรงอย่างแบด Paper Planes",
    "ธาตุทองซาวด์ YOUNGOHM",
    "ฤดูที่ฉันเหงา Flure",
    "แสงสุดท้าย Bodyslam",
    "คุกเข่า Cocktail",
    "ลาลาลอย The TOYS",
    "ทุกฤดู Lomosonic",
    "พริบตา Stamp",
)


def _title_key(title: str) -> str:
    """Normalize a title so duplicate songs uploaded as different clips can be detected."""
    t = re.sub(r"\([^)]*\)|\[[^\]]*\]|【[^】]*】", "", (title or "").lower())
    t = re.split(r"\bofficial\b|\bmv\b|\|", t)[0]
    return re.sub(r"[\s\-_/.,'\"!?:]+", "", t)


def autoplay_song_choices() -> list[str]:
    """Read the optional private fallback catalog used only by autoplay."""
    try:
        choices = [line.strip() for line in (BASE_DIR / "songs.txt").read_text("utf-8").splitlines() if line.strip()]
    except OSError:
        choices = []
    return choices or list(AUTO_FALLBACK_SONGS)


def _panel_items(data) -> list:
    """Extract song entries from YouTube or YouTube Music responses."""
    found = []

    def walk(node):
        if isinstance(node, dict):
            vr = node.get("playlistPanelVideoRenderer") or node.get("compactVideoRenderer")
            if isinstance(vr, dict) and VIDEO_ID_RE.match(vr.get("videoId") or ""):
                vid = vr["videoId"]
                byline = _text(vr.get("longBylineText")) or _text(vr.get("shortBylineText"))
                found.append(
                    {
                        "videoId": vid,
                        "title": _text(vr.get("title")),
                        "author": byline.split(" • ")[0],
                        "duration": _dur_secs(_text(vr.get("lengthText"))),
                        "thumb": f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg",
                    }
                )
            for value in node.values():
                walk(value)
        elif isinstance(node, list):
            for value in node:
                walk(value)

    walk(data)
    return found


def yt_radio(video_id: str, timeout: float = 12) -> list:
    """Fetch a YouTube Music radio mix with similar songs from different artists."""
    body = {
        "context": {"client": {"clientName": "WEB_REMIX", "clientVersion": "1.20240101.01.00",
                               "hl": "th", "gl": "TH"}},
        "videoId": video_id,
        "playlistId": "RDAMVM" + video_id,
        "isAudioOnly": True,
    }
    req = urllib.request.Request(
        "https://music.youtube.com/youtubei/v1/next?prettyPrint=false",
        data=json.dumps(body).encode("utf-8"),
        headers={"User-Agent": UA, "Content-Type": "application/json",
                 "Origin": "https://music.youtube.com"},
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return _panel_items(json.loads(resp.read().decode("utf-8", "replace")))


def yt_mix(video_id: str, timeout: float = 12) -> list:
    """Fetch YouTube's Mix playlist for this clip as a fallback."""
    url = f"https://www.youtube.com/watch?v={video_id}&list=RD{video_id}"
    req = urllib.request.Request(
        url,
        headers={"User-Agent": UA, "Accept-Language": "en-US,en;q=0.9", "Cookie": "CONSENT=YES+1"},
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        html = resp.read().decode("utf-8", "replace")
    marker = "var ytInitialData = "
    start = html.index("{", html.index(marker))
    data, _ = json.JSONDecoder().raw_decode(html[start:])
    return _panel_items(data)


def _artist_keys(song: dict):
    """Return the channel name and title fragments used to identify the artist."""
    squash = lambda t: re.sub(r"[\s_.,'\"!?:]+", "", t)
    author = (song.get("author") or "").lower()
    author = squash(re.sub(r"- topic$|official|vevo|channel", "", author.strip()))
    title = re.sub(r"\([^)]*\)|\[[^\]]*\]|【[^】]*】", " ", (song.get("title") or "").lower())
    parts = re.split(r"\s[-–—]\s|[|｜]|\bfeat\b\.?|\bft\b\.?|\bofficial\b|\bmv\b", title)
    return author, {squash(p) for p in parts} - {""}


def _same_artist(a: dict, b: dict) -> bool:
    author_a, parts_a = _artist_keys(a)
    author_b, parts_b = _artist_keys(b)
    if author_a and (author_a == author_b or author_a in parts_b):
        return True
    if author_b and author_b in parts_a:
        return True
    return any(len(p) >= 3 for p in parts_a & parts_b)


def find_next_song(seed: dict, history: list):
    """Choose a song similar to the latest track while avoiding recently played artists."""
    deadline = time.monotonic() + AUTO_SEARCH_TIMEOUT_SECS

    def request_timeout():
        remaining = deadline - time.monotonic()
        return min(AUTO_SOURCE_TIMEOUT_SECS, remaining) if remaining > 0 else None

    played_ids = {h["videoId"] for h in history}
    played_titles = {_title_key(h["title"]) for h in history} - {""}

    def usable(results):
        candidates = [
            r for r in results
            if r["videoId"] not in played_ids
            and _title_key(r["title"]) not in played_titles
            and AUTO_MIN_SECS <= (r.get("duration") or 0) <= AUTO_MAX_SECS
        ]
        return _verified_age_safe(candidates, timeout=3.0, allow_unknown=True)

    pool, seen = [], set()
    for name, source in (("radio", yt_radio), ("mix", yt_mix)):
        timeout = request_timeout()
        if timeout is None:
            break
        try:
            results = usable(source(seed["videoId"], timeout=timeout))
        except Exception as exc:  # noqa: BLE001
            print(f"[autoplay] {name} unavailable: {type(exc).__name__}: {exc}", flush=True)
            continue
        for r in results:
            if r["videoId"] not in seen:
                seen.add(r["videoId"])
                pool.append(r)
        # First avoid artists from several recent tracks, then relax to the latest track only.
        for spread in (AUTO_SPREAD, 1):
            recent = history[-spread:]
            good = [r for r in pool if not any(_same_artist(r, h) for h in recent)]
            if good:
                pick = random.choice(good[:20])
                print(f"[autoplay] {name}: {pick['title']} ({pick['author']})", flush=True)
                return pick

    # If YouTube Radio/Mix is unavailable (often HTTP 403), search around the
    # current song before falling back to the built-in catalog. `songs.txt` is
    # optional and may not exist in a deployment.
    if not pool:
        title, artist = _lyrics_metadata(seed)
        query = " ".join(part for part in ("เพลงคล้าย", title, artist) if part).strip()
        timeout = request_timeout()
        try:
            results = usable(yt_search(query, 12, timeout=timeout)) if query and timeout else []
            pool.extend(results)
            seen.update(r["videoId"] for r in results)
            if pool:
                recent = history[-AUTO_SPREAD:]
                good = [r for r in pool if not any(_same_artist(r, h) for h in recent)]
                pick = random.choice((good or pool)[:20])
                print(f"[autoplay] search: {pick['title']} ({pick['author']})", flush=True)
                return pick
        except Exception as exc:  # noqa: BLE001
            print(f"[autoplay] search unavailable: {type(exc).__name__}: {exc}", flush=True)

    if not pool:
        try:
            lines = autoplay_song_choices()
            random.shuffle(lines)
            for line in lines[:3]:
                timeout = request_timeout()
                if timeout is None:
                    break
                try:
                    results = usable(yt_search(line, 4, timeout=timeout))
                except Exception as exc:  # noqa: BLE001
                    print(f"[autoplay] fallback search unavailable: {type(exc).__name__}: {exc}", flush=True)
                    continue
                for result in results:
                    if result["videoId"] not in seen:
                        seen.add(result["videoId"])
                        pool.append(result)
                if pool:
                    break
        except Exception as exc:  # noqa: BLE001
            print(f"[autoplay] fallback unavailable: {type(exc).__name__}: {exc}", flush=True)
    if not pool:
        return None
    pick = random.choice(pool[:20])
    print(f"[autoplay] fallback: {pick['title']} ({pick['author']})", flush=True)
    return pick


def recommendation_choices(seed: dict | None, excluded: set) -> list:
    """Collect a browsable set of tracks, keeping the autoplay decision separate."""
    results, seen = [], set(excluded)

    def collect(items):
        for item in _verified_age_safe(items, allow_unknown=True):
            vid = item.get("videoId")
            if (not vid or vid in seen or not item.get("title")
                    or not AUTO_MIN_SECS <= (item.get("duration") or 0) <= AUTO_MAX_SECS):
                continue
            seen.add(vid)
            results.append(item)
            if len(results) >= 12:
                break

    if seed and VIDEO_ID_RE.fullmatch(seed.get("videoId") or ""):
        for source in (yt_radio, yt_mix):
            try:
                collect(source(seed["videoId"], timeout=6))
            except Exception as exc:
                print(f"[recommendations] {source.__name__}: {exc}", flush=True)
            if len(results) >= 12:
                break
    queries = []
    if seed:
        title, artist = _lyrics_metadata(seed)
        if title:
            queries.append(" ".join(p for p in ("เพลงคล้าย", title, artist) if p))
    catalog = autoplay_song_choices()
    queries.extend(random.sample(catalog, min(4, len(catalog))))
    for query in queries:
        if len(results) >= 12:
            break
        try:
            collect(yt_search(query, 6, timeout=6))
        except Exception as exc:
            print(f"[recommendations] search: {exc}", flush=True)
    random.shuffle(results)
    _remember_discovered_results(results)
    return results[:12]


def take_auto(room: dict):
    """Take the prepared song if it still matches the latest track."""
    ready = room.pop("auto_next", None)
    history = room.get("history") or []
    if ready and history and ready["seed"] == history[-1]["videoId"]:
        print(f"[autoplay] starting: {ready['item']['title']} ({ready['item'].get('author', '')})", flush=True)
        room["auto_status"] = "idle"
        return ready["item"]
    if ready:
        print("[autoplay] discarded recommendation for an older track", flush=True)
    return None


def _schedule_autoplay_retry(room: dict, seed_id: str) -> None:
    """Retry a failed recommendation search for the same still-current track."""
    key = (id(room), seed_id)
    with AUTO_LOCK:
        current = AUTO_RETRY_TIMERS.get(key)
        if current and current.is_alive():
            return

        def retry():
            with AUTO_LOCK:
                AUTO_RETRY_TIMERS.pop(key, None)
            with room["cond"]:
                history = room.get("history") or []
                still_current = bool(
                    history
                    and history[-1].get("videoId") == seed_id
                    and not room["closed"]
                    and room.get("autoplay_enabled", True)
                    and not room["queue"]
                )
            if still_current:
                maybe_autoplay(room)

        timer = threading.Timer(AUTO_RETRY_SECS, retry)
        timer.daemon = True
        AUTO_RETRY_TIMERS[key] = timer
        timer.start()


def maybe_autoplay(room: dict) -> None:
    """Record room changes, prepare the next song, and start it if the player is idle."""
    with room["cond"]:
        if room["closed"]:
            return
        history = room.setdefault("history", [])
        now = room["now"]
        if now:
            entry = {"videoId": now["videoId"], "title": now["title"], "author": now.get("author", "")}
            if history and history[-1]["videoId"] == now["videoId"]:
                history[-1] = entry          # The canonical title may have just been fetched.
            else:
                history.append(entry)
                del history[:-AUTO_HISTORY]
        if not room.get("autoplay_enabled", True):
            room["auto_next"] = None
            room["auto_status"] = "off"
            return
        if room["queue"] or not history or not host_active(room):
            if room["auto_status"] in ("searching", "ready"):
                room["auto_next"] = None
                room["auto_status"] = "idle"
            return
        seed = dict(history[-1])
        ready = room.get("auto_next")
        if ready and ready["seed"] != seed["videoId"]:
            room["auto_next"] = None
            room["auto_status"] = "idle"
            ready = None
        if ready and ready["seed"] == seed["videoId"]:
            if now is None:
                advance(room)
                bump(room)
            return
        key = (id(room), seed["videoId"])
        retry_after_cooldown = False
        with AUTO_LOCK:
            if key in AUTO_BUSY:
                return
            failed_at = AUTO_FAILED.get(key, 0)
            if failed_at and time.time() - failed_at < AUTO_RETRY_SECS:
                room["auto_status"] = "unavailable"
                retry_after_cooldown = True
            else:
                AUTO_BUSY.add(key)
        if retry_after_cooldown:
            _schedule_autoplay_retry(room, seed["videoId"])
            return
        past = list(history)
        room["auto_status"] = "searching"
        bump(room)

    def work():
        info = None
        try:
            info = find_next_song(seed, past)
        except Exception as exc:  # noqa: BLE001
            print(f"[autoplay] search failed: {type(exc).__name__}: {exc}", flush=True)
        finally:
            with AUTO_LOCK:
                AUTO_BUSY.discard(key)
                if info:
                    AUTO_FAILED.pop(key, None)
                    timer = AUTO_RETRY_TIMERS.pop(key, None)
                    if timer:
                        timer.cancel()
                else:
                    AUTO_FAILED[key] = time.time()
        retry = False
        stale = False
        with room["cond"]:
            if room["closed"] or not room.get("autoplay_enabled", True):
                return
            current_history = room.get("history") or []
            if not current_history or current_history[-1].get("videoId") != seed["videoId"]:
                stale = True
            elif room["queue"]:
                room["auto_next"] = None
                room["auto_status"] = "idle"
                bump(room)
            elif not info:
                room["auto_status"] = "unavailable"
                bump(room)
                retry = True
            else:
                room["auto_next"] = {"seed": seed["videoId"], "item": make_item(info, "")}
                room["auto_status"] = "ready"
                print(f"[autoplay] ready: {info['title']} ({info.get('author', '')})", flush=True)
                if room["now"] is None:
                    maybe_autoplay(room)
                else:
                    bump(room)
        if stale:
            # A slow lookup for the previous song must not leave the new song
            # stuck in its old status or replace its recommendation.
            maybe_autoplay(room)
        elif retry:
            _schedule_autoplay_retry(room, seed["videoId"])

    threading.Thread(target=work, daemon=True).start()


def advance(room: dict) -> None:
    current = room.get("now")
    if current:
        played = room.setdefault("played", [])
        if not played or played[-1].get("id") != current.get("id"):
            entry = {k: current.get(k) for k in ("id", "videoId", "title", "author", "thumb", "duration", "by", "byName")}
            entry["playedAt"] = time.time()
            played.append(entry)
            del played[:-50]
    room["play_guard_until"] = time.time() + 8
    item = room["queue"].pop(0) if room["queue"] else take_auto(room)
    if item:
        room["now"] = item
        room["playing"] = True
        room["dur"] = item.get("duration") or 0
    else:
        room["now"] = None
        room["playing"] = False
        room["dur"] = 0
    room["pos"] = 0.0
    room["at"] = time.time()


def close_room(room: dict, reason: str) -> str:
    with room["cond"]:
        if room["closed"]:
            return room["closed"]
        room["closed"] = reason
        room["closed_at"] = time.time()
        room["playing"] = False
        room["now"] = None
        room["queue"] = []
        bump(room)
    save_rooms()
    return reason


def cleanup_worker():
    while True:
        time.sleep(20)
        now = time.time()
        with LOCK:
            rooms = list(ROOMS.items())
        for key, room in rooms:
            try:
                if room["closed"]:
                    if room["closed_at"] and now - room["closed_at"] > ROOM_TTL_AFTER_CLOSE:
                        with LOCK:
                            ROOMS.pop(key, None)
                        save_rooms()
                elif room.get("host_token_hash") and room["host_seen"] and now - room["host_seen"] > HOST_TIMEOUT:
                    close_room(room, "timeout")
                else:
                    maybe_autoplay(room)    # Retry if the previous recommendation search failed.
            except Exception:  # noqa: BLE001
                traceback.print_exc()


# --------------------------------------------------------------------------- #
# HTTP server
# --------------------------------------------------------------------------- #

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
                return fak.handle(self, path, query, get_room, bump, advance, guests_online)
            if path == "/fs/room":
                room = get_room(query.get("room", ""))
                if not room:
                    return self._json(404, {"error": "ไม่พบห้องชื่อนี้"})
                if room["closed"]:
                    return self._room_closed(room["closed"])
                viewer = query.get("clientId", "")
                session_id = query.get("sessionId") or viewer
                page_id = query.get("pageId", "")
                joining = query.get("join") == "1"
                if session_id and not touch_guest(room, session_id, page_id, bool(page_id and not joining)):
                    if page_id and not joining:
                        with room["cond"]:
                            owner = room.get("guest_pages", {}).get(session_id)
                        code = "session_replaced" if owner else "session_expired"
                        return self._json(409, {"code": code})
                    return self._json(409, {"code": "room_full", "error": "ห้องเต็มแล้ว กรุณาลองใหม่ภายหลัง"})
                return self._json(200, public_state(room, viewer, self._is_host(room)))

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
                return self._json(200, {"ok": True, "cmdSeq": room["cmd_seq"]})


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
                    if not viewer or len(viewer) > 64 or not session_id or len(session_id) > 64:
                        return self._json(400, {"error": "ไม่พบรหัสอุปกรณ์"})
                    if not touch_guest(room, session_id, page_id, bool(page_id)):
                        return self._json(409, {"code": "room_full", "error": "ห้องเต็มแล้ว กรุณาลองใหม่ภายหลัง"})
                    bump(room)
                elif role == "host":
                    room["host_seen"] = time.time()
                return self._sse(
                    room, viewer, role == "host", role == "guest", session_id, page_id,
                    is_admin=role == "admin", admin_token=token,
                    admin_name=admin_name, admin_device=admin_device,
                )

            if path.startswith("/r/"):
                return self._static("guest.html")
            if path.startswith("/host/"):
                return self._static("host.html")
            if path.startswith("/guide/"):
                name = path[len("/guide/") :]
                if re.fullmatch(r"[A-Za-z0-9._-]+", name or ""):
                    return self._static("guide/" + name)
                return self._send(404, b"not found", "text/plain")
            if path in STATIC:
                return self._static(STATIC[path])

            return self._json(404, {"error": "not found"})
        except RoomClosed as exc:
            return self._room_closed(str(exc))
        except ConnectionError:
            self.close_connection = True
            return
        except Exception as exc:  # noqa: BLE001
            traceback.print_exc()
            return self._json(500, {"error": str(exc)})

    def do_POST(self):
        try:
            parsed = urllib.parse.urlparse(self.path)
            path = parsed.path
            body = self._read_json()
            room = None


            if path.startswith("/fs/fak/"):
                return fak.handle(self, path, body, get_room, bump, advance, guests_online)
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
                session_id, page_id = body.get("sessionId"), body.get("pageId")
                if room and isinstance(session_id, str) and isinstance(page_id, str):
                    leave_guest(room, session_id, page_id)
                return self._json(200, {"ok": True})
            if path == "/fs/add":
                room = get_or_die(body.get("room", ""))
                client_id = str(body.get("clientId") or "")[:64]
                session_id = body.get("sessionId") or client_id
                is_staff = self._is_staff(room, body.get("token", ""))
                if not client_id and not is_staff:
                    return self._json(400, {"error": "ไม่พบรหัสอุปกรณ์ กรุณาโหลดหน้าใหม่แล้วลองอีกครั้ง"})
                if not isinstance(session_id, str) or len(session_id) > 64:
                    return self._json(400, {"error": "ไม่พบรหัสอุปกรณ์"})
                page_id = body.get("pageId") or ""
                if not isinstance(page_id, str):
                    return self._json(400, {"error": "ไม่พบรหัสอุปกรณ์"})
                if client_id and not touch_guest(room, session_id, page_id, bool(page_id)) and not is_staff:
                    return self._json(409, {"code": "room_full", "error": "ห้องเต็มแล้ว กรุณาลองใหม่ภายหลัง"})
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
                item_id = body.get("id", "")
                idx = next((i for i, it in enumerate(room["queue"]) if it["id"] == item_id), None)
                if idx is None:
                    return self._json(404, {"error": "ไม่พบเพลงนี้ในคิว"})
                item = room["queue"][idx]
                allowed = bool(body.get("clientId")) and item.get("by") == body.get("clientId")
                allowed = allowed or self._is_staff(room, body.get("token", ""))
                if not allowed:
                    return self._json(403, {"error": "ลบได้เฉพาะเพลงของตัวเองเท่านั้น"})
                room["queue"].pop(idx)
                bump(room)
                return self._json(200, public_state(room, body.get("clientId", "")))

            if path == "/fs/skip":
                room = get_or_die(body.get("room", ""))
                with room["cond"]:
                    now = room["now"]
                    if not now:
                        return self._json(400, {"error": "ยังไม่มีเพลงกำลังเล่นอยู่"})
                    if body.get("id") and body.get("id") != now["id"]:
                        return self._json(409, {"error": "เพลงนั้นไม่ได้กำลังเล่น"})
                    allowed = bool(body.get("clientId")) and now.get("by") == body.get("clientId")
                    allowed = allowed or self._is_staff(room, body.get("token", ""))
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
                if not password:
                    return self._json(400, {"error": "ต้องตั้งรหัสผ่าน"})
                rl_tag = f"pw|{key}"   # Apply the limit across the service, not per IP (shared networks may share an IP).
                if rate_limited(rl_tag):
                    return self._json(429, {"error": "ลองอีกครั้งในอีกสักครู่"})
                room = get_room(key)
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
                        "joinUrl": f"{self._public_origin()}{BASE_PATH}/r/{urllib.parse.quote(room['key'], safe='')}",
                    },
                    cookies=[self._set_auth_cookie(room["key"], host_raw, "host")],
                )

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
            return self._send(404, b"not found", "text/plain")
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
                        payload = json.dumps(public_state(room, viewer, include_admins=is_host))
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


def main():
    load_rooms()
    threading.Thread(target=cleanup_worker, daemon=True).start()
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    server.daemon_threads = True
    print(f"[faksong] listening on http://{HOST}:{PORT}  (public: {PUBLIC_URL or 'auto from request host'})")
    server.serve_forever()


if __name__ == "__main__":
    main()
