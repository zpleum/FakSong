"""Small, behavior-focused service modules for the FakSong HTTP application."""

import json
import random
import re
import threading
import time
import traceback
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
    "วาดไว้ BOWKYLION",
    "ซ่อนกลิ่น PALMY",
    "ถ้าเราเจอกันอีก Tilly Birds",
    "เพื่อนเล่น ไม่เล่นเพื่อน Tilly Birds",
    "ทำได้เพียง 25hours",
    "ยินดีที่ไม่รู้จัก 25hours",
    "ใจกลางเมือง LABANOON",
    "เชือกวิเศษ LABANOON",
    "แพ้ทาง LABANOON",
    "คนไม่จำเป็น Getsunova",
    "ไกลแค่ไหนคือใกล้ Getsunova",
    "คำยินดี Klear",
    "สิ่งของ Klear",
    "รักแรกพบ Tattoo Colour",
    "ฟ้า Tattoo Colour",
    "ขาหมู Tattoo Colour",
    "แค่คุณ Musketeers",
    "ของขวัญ Musketeers",
    "จันทร์เจ้า Slot Machine",
    "ผ่าน Slot Machine",
    "เธอทั้งนั้น Groove Riders",
    "หยุด Groove Riders",
    "ลมหายใจ Boyd Kosiyabong",
    "ความเชื่อ Bodyslam",
    "ยาพิษ Bodyslam",
    "ชีวิตยังคงสวยงาม Bodyslam",
    "ฝนตกไหม Three Man Down",
    "ถ้าเธอรักฉันจริง Three Man Down",
    "ข้างกัน Three Man Down",
    "คู่ชีวิต Cocktail",
    "เธอ Cocktail",
    "ดึงดัน Cocktail",
    "โปรดเถิดรัก Cocktail",
    "ก่อนฤดูฝน The TOYS",
    "หน้าหนาวที่แล้ว The TOYS",
    "ฤดูร้อน Paradox",
    "ฤดูร้อน Scrubb",
    "ใกล้ Scrubb",
    "ทุกอย่าง Scrubb",
    "คนข้างๆ 25hours",
    "อยากเริ่มต้นใหม่กับคนเดิม Ink Waruntorn",
    "ดีใจด้วยนะ Ink Waruntorn",
    "ลบไม่ได้ช่วยให้ลืม INK WARUNTORN",
    "โต๊ะริม NONT TANONT",
    "รักแรก NONT TANONT",
    "วันครบเลิก NONT TANONT",
    "Undo POP PONGKOOL WONDERFRAME",
    "สลักจิต POP PONGKOOL DA ENDORPHINE",
    "วาฬเกยตื้น GUNGUN",
    "ถ้าเธอรักใครคนหนึ่ง INK WARUNTORN",
    "ท้องฟ้า PAPER",
    "เส้นบางๆ INDIGO",
    "ถ้าฉันเป็นเขา INDIGO",
    "ฉันเป็นของเธอ ETC",
    "เปลี่ยน ETC",
    "รักไม่ต้องการเวลา KLEAR",
    "เธอมีฉัน ฉันมีใคร Da Endorphine",
    "ไม่รู้จักฉันไม่รู้จักเธอ Da Endorphine",
    "คนใจง่าย Ice Sarunyu",
    "รักติดไซเรน Paris Intharakomalyasut Pearwah",
    "แพ้คำว่ารัก Calories Blah Blah",
    "ไม่บอกเธอ Bedroom Audio",
    "ปล่อย Potato",
    "ทิ้งไว้กลางทาง Potato",
    "เธอยังอยู่ในเพลงนี้ Tilly Birds",
    "คิดถึงแต่ไม่ถึง Getsunova",
    "ทางผ่าน PURE",
    "ฝุ่น Big Ass",
    "เล่นของสูง Big Ass",
    "คนไม่เอาถ่าน Big Ass",
    "ยิ่งรู้จักยิ่งรักเธอ Da Endorphine",
    "หนึ่งในไม่กี่คน Boyd Kosiyabong",
    "มหาลัยวัวชน วงพัทลุง",
    "ใจสั่งมา Loso",
    "14 อีกครั้ง Sek Loso",
    "ซมซาน Loso",
    "คนสุดท้าย อัสนี วสันต์",
    "บ้าบอ Silly Fools",
    "ขี้หึง Silly Fools",
    "จิ๊จ๊ะ Silly Fools",
    "น้ำลาย Silly Fools",
    "นอกใจ Clash",
    "กอด Clash",
    "เธอจะอยู่กับฉันตลอดไป Clash",
    "ยื้อ Potato",
    "รักเธอทั้งหมดของหัวใจ Pause",
    "ที่ว่าง Pause",
    "ดาว Pause",
    "ลึกสุดใจ ก้อง สหรัถ",
    "พูดไม่คิด Season Five",
    "ยกมือขึ้น Tattoo Colour",
    "เกรงใจ Raptor",
    "คนที่ถูกรัก Bodyslam",
    "คนมีเสน่ห์ ป้าง นครินทร์",
    "ภูมิแพ้กรุงเทพ ป้าง นครินทร์ ตั๊กแตน ชลดา",
    "ใจกลางความรู้สึกดีดี เอ๊ะ จิรากร วิน รัตนพล",
    "ระหว่างที่รอเขา ป๊อบ ปองกูล",
    "ปล่อย ป๊อบ ปองกูล",
    "Please Atom ชนกันต์",
    "ทางของฝุ่น อะตอม ชนกันต์",
    "แสงสุดท้าย Bodyslam",
    "A Thousand Years Christina Perri",
    "All of Me John Legend",
    "Someone Like You Adele",
    "Rolling in the Deep Adele",
    "Easy On Me Adele",
    "Perfect Ed Sheeran",
    "Thinking Out Loud Ed Sheeran",
    "Photograph Ed Sheeran",
    "Shape of You Ed Sheeran",
    "Viva La Vida Coldplay",
    "Yellow Coldplay",
    "Fix You Coldplay",
    "The Scientist Coldplay",
    "Counting Stars OneRepublic",
    "Apologize OneRepublic",
    "Secrets OneRepublic",
    "Demons Imagine Dragons",
    "Believer Imagine Dragons",
    "Radioactive Imagine Dragons",
    "Blinding Lights The Weeknd",
    "Save Your Tears The Weeknd",
    "Die For You The Weeknd",
    "Love Story Taylor Swift",
    "Blank Space Taylor Swift",
    "Cruel Summer Taylor Swift",
    "Anti Hero Taylor Swift",
    "You Belong With Me Taylor Swift",
    "Someone You Loved Lewis Capaldi",
    "Before You Go Lewis Capaldi",
    "Stay The Kid LAROI Justin Bieber",
    "Love Yourself Justin Bieber",
    "Sorry Justin Bieber",
    "When I Was Your Man Bruno Mars",
    "Just the Way You Are Bruno Mars",
    "Talking to the Moon Bruno Mars",
    "Uptown Funk Mark Ronson Bruno Mars",
    "Levitating Dua Lipa",
    "Dance The Night Dua Lipa",
    "Don't Start Now Dua Lipa",
    "Flowers Miley Cyrus",
    "Wrecking Ball Miley Cyrus",
    "drivers license Olivia Rodrigo",
    "good 4 u Olivia Rodrigo",
    "Numb Linkin Park",
    "In the End Linkin Park",
    "Bohemian Rhapsody Queen",
    "Don't Stop Me Now Queen",
    "We Will Rock You Queen",
    "Take on Me a ha",
    "I'm Yours Jason Mraz",
    "Lucky Jason Mraz Colbie Caillat",
    "Dancing Queen ABBA",
    "Mamma Mia ABBA",
    "I Want It That Way Backstreet Boys",
    "Everybody Backstreet Boys",
    "My Heart Will Go On Celine Dion",
    "Because You Loved Me Celine Dion",
    "Careless Whisper George Michael",
    "Stayin Alive Bee Gees",
    "How Deep Is Your Love Bee Gees",
    "Hotel California Eagles",
    "Wonderwall Oasis",
    "Don't Look Back in Anger Oasis",
    "Smells Like Teen Spirit Nirvana",
    "Come As You Are Nirvana",
    "Hey Jude The Beatles",
    "Let It Be The Beatles",
    "Yesterday The Beatles",
    "Imagine John Lennon",
    "Every Breath You Take The Police",
    "Can't Help Falling in Love Elvis Presley",
    "Unchained Melody Righteous Brothers",
    "Shallow Lady Gaga Bradley Cooper",
    "Bad Romance Lady Gaga",
    "Million Reasons Lady Gaga",
    "Memories Maroon 5",
    "Sugar Maroon 5",
    "She Will Be Loved Maroon 5",
    "A Sky Full of Stars Coldplay",
    "Viva Forever Spice Girls",
    "The Climb Miley Cyrus",
    "A Whole New World Peabo Bryson Regina Belle",
    "Lemon Kenshi Yonezu",
    "First Love Hikaru Utada",
    "Pretender Official HIGE DANdism",
    "Dynamite BTS",
    "Spring Day BTS",
    "Love Scenario iKON",
    "Gangnam Style PSY",
    "Cupid FIFTY FIFTY",
    "APT ROSÉ Bruno Mars",
    "Ditto NewJeans",
    "After LIKE IVE",
)


def _title_key(title: str) -> str:
    """Normalize a title so duplicate songs uploaded as different clips can be detected."""
    t = re.sub(r"\([^)]*\)|\[[^\]]*\]|【[^】]*】", "", (title or "").lower())
    t = re.split(r"\bofficial\b|\bmv\b|\|", t)[0]
    return re.sub(r"[\s\-_/.,'\"!?:]+", "", t)


def autoplay_song_choices() -> list[str]:
    """Combine the built-in fallback catalog with optional private additions."""
    try:
        custom = [line.strip() for line in (runtime().BASE_DIR / "songs.txt").read_text("utf-8").splitlines() if line.strip()]
    except OSError:
        custom = []
    choices = []
    seen = set()
    for line in (*AUTO_FALLBACK_SONGS, *custom):
        normalized = re.sub(r"\s+", " ", line).strip()
        key = normalized.casefold()
        if normalized and key not in seen:
            seen.add(key)
            choices.append(normalized)
    return choices


def _panel_items(data) -> list:
    """Extract song entries from YouTube or YouTube Music responses."""
    found = []

    def walk(node):
        if isinstance(node, dict):
            vr = node.get("playlistPanelVideoRenderer") or node.get("compactVideoRenderer")
            if isinstance(vr, dict) and runtime().VIDEO_ID_RE.match(vr.get("videoId") or ""):
                vid = vr["videoId"]
                byline = runtime()._text(vr.get("longBylineText")) or runtime()._text(vr.get("shortBylineText"))
                found.append(
                    {
                        "videoId": vid,
                        "title": runtime()._text(vr.get("title")),
                        "author": byline.split(" • ")[0],
                        "duration": runtime()._dur_secs(runtime()._text(vr.get("lengthText"))),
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
        headers={"User-Agent": runtime().UA, "Content-Type": "application/json",
                 "Origin": "https://music.youtube.com"},
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return _panel_items(json.loads(resp.read().decode("utf-8", "replace")))


def yt_mix(video_id: str, timeout: float = 12) -> list:
    """Fetch YouTube's Mix playlist for this clip as a fallback."""
    url = f"https://www.youtube.com/watch?v={video_id}&list=RD{video_id}"
    req = urllib.request.Request(
        url,
        headers={"User-Agent": runtime().UA, "Accept-Language": "en-US,en;q=0.9", "Cookie": "CONSENT=YES+1"},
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
        return runtime()._verified_age_safe(candidates, timeout=3.0, allow_unknown=True)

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
        title, artist = runtime()._lyrics_metadata(seed)
        query = " ".join(part for part in ("เพลงคล้าย", title, artist) if part).strip()
        timeout = request_timeout()
        try:
            results = usable(runtime().yt_search(query, 12, timeout=timeout)) if query and timeout else []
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
        lines = autoplay_song_choices()
        for line in random.sample(lines, k=min(3, len(lines))):
            timeout = request_timeout()
            if timeout is None:
                break
            try:
                results = usable(runtime().yt_search(line, 4, timeout=timeout))
            except Exception as exc:  # noqa: BLE001
                print(f"[autoplay] fallback search unavailable: {type(exc).__name__}: {exc}", flush=True)
                continue
            for result in results:
                if result["videoId"] not in seen:
                    seen.add(result["videoId"])
                    pool.append(result)
            if pool:
                break
    if not pool:
        return None
    pick = random.choice(pool[:20])
    print(f"[autoplay] fallback: {pick['title']} ({pick['author']})", flush=True)
    return pick


def recommendation_choices(seed: dict | None, excluded: set) -> list:
    """Collect a browsable set of tracks, keeping the autoplay decision separate."""
    results, seen = [], set(excluded)

    def collect(items):
        for item in runtime()._verified_age_safe(items, allow_unknown=True):
            vid = item.get("videoId")
            if (not vid or vid in seen or not item.get("title")
                    or not AUTO_MIN_SECS <= (item.get("duration") or 0) <= AUTO_MAX_SECS):
                continue
            seen.add(vid)
            results.append(item)
            if len(results) >= 12:
                break

    if seed and runtime().VIDEO_ID_RE.fullmatch(seed.get("videoId") or ""):
        for source in (yt_radio, yt_mix):
            try:
                collect(source(seed["videoId"], timeout=6))
            except Exception as exc:
                print(f"[recommendations] {source.__name__}: {exc}", flush=True)
            if len(results) >= 12:
                break
    queries = []
    if seed:
        title, artist = runtime()._lyrics_metadata(seed)
        if title:
            queries.append(" ".join(p for p in ("เพลงคล้าย", title, artist) if p))
    catalog = autoplay_song_choices()
    queries.extend(random.sample(catalog, min(4, len(catalog))))
    for query in queries:
        if len(results) >= 12:
            break
        try:
            collect(runtime().yt_search(query, 6, timeout=6))
        except Exception as exc:
            print(f"[recommendations] search: {exc}", flush=True)
    random.shuffle(results)
    runtime()._remember_discovered_results(results)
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
        if room["queue"] or not history or not runtime().host_active(room):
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
                runtime().bump(room)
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
        runtime().bump(room)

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
                runtime().bump(room)
            elif not info:
                room["auto_status"] = "unavailable"
                runtime().bump(room)
                retry = True
            else:
                room["auto_next"] = {"seed": seed["videoId"], "item": runtime().make_item(info, "")}
                room["auto_status"] = "ready"
                print(f"[autoplay] ready: {info['title']} ({info.get('author', '')})", flush=True)
                if room["now"] is None:
                    maybe_autoplay(room)
                else:
                    runtime().bump(room)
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
        runtime().bump(room)
    runtime().save_rooms()
    return reason


def cleanup_worker():
    while True:
        time.sleep(20)
        now = time.time()
        with runtime().LOCK:
            rooms = list(runtime().ROOMS.items())
        for key, room in rooms:
            try:
                if room["closed"]:
                    if room["closed_at"] and now - room["closed_at"] > runtime().ROOM_TTL_AFTER_CLOSE:
                        with runtime().LOCK:
                            runtime().ROOMS.pop(key, None)
                        runtime().save_rooms()
                elif room.get("host_token_hash") and room["host_seen"] and now - room["host_seen"] > runtime().HOST_TIMEOUT:
                    close_room(room, "timeout")
                else:
                    maybe_autoplay(room)    # Retry if the previous recommendation search failed.
            except Exception:  # noqa: BLE001
                traceback.print_exc()


# --------------------------------------------------------------------------- #
