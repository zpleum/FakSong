"""Small, behavior-focused service modules for the FakSong HTTP application."""

import json
import re
import time
import urllib.parse
import urllib.request

_RUNTIME = None

def configure(runtime):
    """Bind this service to the active server module and its shared state."""
    global _RUNTIME
    _RUNTIME = runtime

def runtime():
    if _RUNTIME is None:
        raise RuntimeError("service has not been configured by server.py")
    return _RUNTIME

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
        headers={"User-Agent": runtime().UA, "Accept-Language": "en-US,en;q=0.9", "Cookie": "CONSENT=YES+1"},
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
    statuses = _youtube_age_batch([item["videoId"] for item in found], min(4.0, timeout)) if runtime().YOUTUBE_API_KEY else None
    unresolved = [item["videoId"] for item in found if statuses is None or statuses.get(item["videoId"]) is None]
    futures = {vid: runtime().AGE_CHECK_POOL.submit(_video_age_status, vid, min(4.0, timeout), False)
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
    with runtime().AGE_LOCK:
        expired = [vid for vid, seen_at in runtime().DISCOVERED_RESULT_CACHE.items()
                   if now - seen_at >= runtime().DISCOVERED_RESULT_TTL]
        for vid in expired:
            runtime().DISCOVERED_RESULT_CACHE.pop(vid, None)
        if len(runtime().DISCOVERED_RESULT_CACHE) + len(items) > 4096:
            runtime().DISCOVERED_RESULT_CACHE.clear()
        for item in items:
            video_id = item.get("videoId")
            if runtime().VIDEO_ID_RE.fullmatch(video_id or ""):
                runtime().DISCOVERED_RESULT_CACHE[video_id] = now


def _was_recent_discovered_result(video_id: str) -> bool:
    with runtime().AGE_LOCK:
        seen_at = runtime().DISCOVERED_RESULT_CACHE.get(video_id)
        if seen_at is None:
            return False
        if time.time() - seen_at >= runtime().DISCOVERED_RESULT_TTL:
            runtime().DISCOVERED_RESULT_CACHE.pop(video_id, None)
            return False
        return True


def _youtube_age_batch(video_ids: list, timeout: float = 5.0):
    """Check up to fifty IDs in one YouTube Data API request; return None on API failure."""
    ids = list(dict.fromkeys(vid for vid in video_ids if runtime().VIDEO_ID_RE.fullmatch(vid or "")))[:50]
    if not ids or not runtime().YOUTUBE_API_KEY:
        return {}
    params = urllib.parse.urlencode({"part": "contentDetails", "id": ",".join(ids), "key": runtime().YOUTUBE_API_KEY})
    req = urllib.request.Request(
        "https://www.googleapis.com/youtube/v3/videos?" + params,
        headers={"User-Agent": runtime().UA, "Accept": "application/json"},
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
    with runtime().AGE_LOCK:
        now = time.time()
        for vid, status in statuses.items():
            if status is not None:
                runtime().AGE_CACHE[vid] = (now, status)
    return statuses


def _video_age_status(video_id: str, timeout: float = 5.0, use_api: bool = True):
    """Return True for age restricted, False for verified playable, or None if unknown."""
    now = time.time()
    with runtime().AGE_LOCK:
        cached = runtime().AGE_CACHE.get(video_id)
        if cached and now - cached[0] < (runtime().AGE_CACHE_TTL if cached[1] is not None else runtime().AGE_UNKNOWN_TTL):
            return cached[1]

    status = None
    if runtime().YOUTUBE_API_KEY and use_api:
        try:
            params = urllib.parse.urlencode({"part": "contentDetails", "id": video_id, "key": runtime().YOUTUBE_API_KEY})
            req = urllib.request.Request(
                "https://www.googleapis.com/youtube/v3/videos?" + params,
                headers={"User-Agent": runtime().UA, "Accept": "application/json"},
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
                headers={"User-Agent": runtime().UA, "Accept-Language": "en-US,en;q=0.9", "Cookie": "CONSENT=YES+1"},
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

    with runtime().AGE_LOCK:
        if len(runtime().AGE_CACHE) > 4096:
            runtime().AGE_CACHE.clear()
        runtime().AGE_CACHE[video_id] = (time.time(), status)
    return status


def _verified_age_safe(items: list, timeout: float = 3.0, *, allow_unknown: bool = False) -> list:
    """Filter confirmed age-restricted videos, optionally keeping unchecked results."""
    unique = {item.get("videoId"): item for item in items if runtime().VIDEO_ID_RE.fullmatch(item.get("videoId") or "")}
    statuses = _youtube_age_batch(list(unique), min(4.0, timeout)) if runtime().YOUTUBE_API_KEY else None
    unresolved = [vid for vid in unique if statuses is None or statuses.get(vid) is None]
    futures = {vid: runtime().AGE_CHECK_POOL.submit(_video_age_status, vid, min(4.0, timeout), False) for vid in unresolved}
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
    if runtime().VIDEO_ID_RE.match(url):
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
        url, headers={"User-Agent": runtime().UA, "Accept-Language": "en-US,en;q=0.9", "Cookie": "CONSENT=YES+1"}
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
        req = urllib.request.Request(url, headers={"User-Agent": runtime().UA})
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
