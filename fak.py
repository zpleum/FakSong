"""FakSong: song dedications, emoji reactions, queue votes, random picks, and event summaries."""
import random, time
from collections import Counter
from pathlib import Path

EMOJI = ["❤️", "🔥", "😂", "👏", "🥹", "🎉"]
SONGS = Path(__file__).with_name("songs.txt")
DEFAULT_SONGS = (
    "ทรงอย่างแบด Paper Planes",
    "ธาตุทองซาวด์ YOUNGOHM",
    "ฤดูที่ฉันเหงา Flure",
    "แสงสุดท้าย Bodyslam",
    "คุกเข่า Cocktail",
    "ลาลาลอย The TOYS",
    "ทุกฤดู Lomosonic",
    "พริบตา Stamp",
)

def song_choices():
    try:
        choices = [song.strip() for song in SONGS.read_text("utf-8").splitlines() if song.strip()]
    except OSError:
        choices = []
    return choices or list(DEFAULT_SONGS)


def data(room):
    d = room.setdefault("fak", {})
    # Fill in missing keys for rooms saved by older versions.
    for k, v in (("n", 0), ("fx", []), ("names", {}), ("req", {}), ("love", {}),
                 ("song", {}), ("vote", {}), ("cool", {}), ("skip", [None, []]),
                 ("messages", 0), ("reactions", 0), ("skipPassed", 0)):
        d.setdefault(k, v)
    return d

def added(room, item):
    d = data(room)
    d["req"][item["by"]] = d["req"].get(item["by"], 0) + 1

def handle(h, path, q, get_room, bump, search, advance, online):
    act = path.rsplit("/", 1)[-1]
    room = get_room(q.get("room", ""))
    if not room or room["closed"]:
        return h._json(404, {"error": "ไม่พบห้อง"})
    cid = str(q.get("clientId", ""))[:64]
    if act == "random":
        try:
            pick = random.choice(song_choices())
            return h._json(200, {"videoId": search(pick, 1)[0]["videoId"], "name": pick})
        except Exception:
            return h._json(502, {"error": "สุ่มไม่สำเร็จ ลองอีกครั้ง"})
    with room["cond"]:
        d = data(room)
        if cid:
            room["seen"][cid] = time.time()
        if cid and q.get("name"):
            d["names"][cid] = str(q["name"]).strip()[:24]
        who = lambda c: d["names"].get(c) or ("แขก " + c[:4] if c else "จอใหญ่")

        def push(**e):
            d["n"] += 1
            d["fx"] = (d["fx"] + [dict(e, n=d["n"])])[-60:]

        def cool(sec):
            if time.time() - d["cool"].get(act + cid, 0) < sec:
                return True
            d["cool"][act + cid] = time.time()

        now = room["now"]
        nid = now["id"] if now else None
        if d["skip"][0] != nid:
            d["skip"] = [nid, []]  # Use a list because sets cannot be serialized to JSON.
        percent = max(1, min(100, int(room.get("vote_percent", 50))))
        online_count = max(0, int(online(room)))
        voters = max(1, online_count)
        need = max(1, (voters * percent + 99) // 100)
        skip_need = max(1, online_count // 2 + 1)

        if act == "msg":
            text = str(q.get("text", "")).strip()[:120]
            if not cid or not text:
                return h._json(400, {"error": "พิมพ์ข้อความก่อนนะ"})
            if cool(5):
                return h._json(429, {"error": "รอ 5 วิแล้วส่งใหม่"})
            target = next((i for i in room["queue"] if i["id"] == q.get("id") and i.get("by") == cid), None)
            if target:
                target["note"] = {"name": who(cid), "text": text}
            else:
                push(type="msg", name=who(cid), text=text)
            d["messages"] += 1
        elif act == "react" and cid and q.get("emoji") in EMOJI and not cool(0.25):
            push(type="react", emoji=q["emoji"])
            d["reactions"] += 1
            if q["emoji"] == "❤️" and now:
                d["song"][now["title"]] = d["song"].get(now["title"], 0) + 1
                if now.get("by"):
                    d["love"][now["by"]] = d["love"].get(now["by"], 0) + 1
        elif act == "vote" and cid:
            selected = None
            for i in room["queue"]:
                if i["id"] == q.get("id"):
                    i["votes"] = list(set(i.get("votes", [])) ^ {cid})
                    d["vote"][i["title"]] = len(i["votes"])
                    selected = i
                    break
            if selected:
                # A song moves ahead only after the configured share of guests votes for it.
                room["queue"].sort(key=lambda i: (
                    0 if len(i.get("votes", [])) >= need else 1,
                    -len(i.get("votes", [])) if len(i.get("votes", [])) >= need else 0,
                    float(i.get("at", 0)),
                ))
            bump(room)
        elif act == "skip" and cid and now and q.get("id") == nid:
            d["skip"][1] = list(set(d["skip"][1]) ^ {cid})
            if len(d["skip"][1]) >= skip_need:
                push(type="msg", name="โหวตผ่าน", text="ข้ามเพลงแล้ว")
                d["skipPassed"] += 1
                advance(room)
                bump(room)
                now = room["now"]
                d["skip"] = [now["id"] if now else None, []]

        if now and now.get("note"):
            push(type="msg", **now.pop("note"))

        if act == "summary":
            top = lambda m, f=str: [[f(k), v] for k, v in Counter(m).most_common(3) if v]
            requests = sum(d["req"].values())
            hearts = sum(d["song"].values())
            played = room.get("played", [])
            queued_votes = Counter()
            for item in room["queue"]:
                votes = len(item.get("votes", []))
                if votes:
                    queued_votes[item["title"]] += votes
            rankings = [
                {"title": "ดีเจประจำงาน", "caption": "คนขอเพลงมากที่สุด", "rows": top(d["req"], who)},
                {"title": "เพลงขวัญใจ", "caption": "เพลงที่ได้หัวใจมากที่สุด", "rows": top(d["song"])},
                {"title": "ผู้ส่งต่อความรัก", "caption": "คนที่เพลงได้รับหัวใจจากเพลงของเขา", "rows": top(d["love"], who)},
                {"title": "เพลงที่คนเชียร์", "caption": "คะแนนโหวตของเพลงที่ยังอยู่ในคิว", "rows": top(queued_votes)},
            ]
            request_winner = top(d["req"], who)
            heart_winner = top(d["song"])
            awards = [
                {"icon": "star", "title": "มือปั่นคิวแห่งงาน", "name": request_winner[0][0] if request_winner else "ยังไม่มีผู้ได้รับ", "detail": f"ส่งเพลงเข้าคิว {request_winner[0][1]} เพลง" if request_winner else "รอให้ผู้ร่วมงานขอเพลง"},
                {"icon": "heart", "title": "เพลงประจำใจ", "name": heart_winner[0][0] if heart_winner else "ยังไม่มีผู้ได้รับ", "detail": f"ได้รับหัวใจ {heart_winner[0][1]} ครั้ง" if heart_winner else "รอหัวใจแรกจากผู้ฟัง"},
                {"icon": "mail", "title": "ข้อความถึงใจ", "name": "บรรยากาศในห้อง", "detail": f"มีข้อความฝากถึง {d['messages']} ข้อความ" if d["messages"] else "รอข้อความแรกจากผู้ร่วมงาน"},
            ]
            return h._json(200, {
                "metrics": [
                    {"label": "เพลงที่ขอทั้งหมด", "value": requests, "note": f"จาก {len(d['req'])} คน"},
                    {"label": "เพลงที่เล่นแล้ว", "value": len(played), "note": "ประวัติที่บันทึกไว้"},
                    {"label": "หัวใจที่ส่ง", "value": hearts, "note": "กำลังใจให้เพลงที่เล่น"},
                    {"label": "ข้อความฝากถึง", "value": d["messages"], "note": f"ปฏิกิริยาทั้งหมด {d['reactions']} ครั้ง"},
                    {"label": "เพลงในคิวตอนนี้", "value": len(room["queue"]), "note": f"มี {sum(len(i.get('votes', [])) for i in room['queue'])} โหวตรออยู่"},
                    {"label": "โหวตข้ามเพลงสำเร็จ", "value": d["skipPassed"], "note": "นับเฉพาะรอบที่โหวตผ่าน"},
                ],
                "awards": awards,
                "rankings": rankings,
            })

        since = int(q.get("since", -1))
        return h._json(200, {
            "n": d["n"],
            "accepting": room.get("accepting", True),
            "fx": [e for e in d["fx"] if since >= 0 and e["n"] > since],
            "now": now and {"id": now["id"], "title": now["title"]},
            "skip": {"count": len(d["skip"][1]), "need": skip_need, "mine": cid in d["skip"][1]},
            "votePercent": percent,
            "queue": [{"id": i["id"], "title": i["title"], "by": who(i.get("by", "")), "mine": i.get("by") == cid,
                       "votes": len(i.get("votes", [])), "need": need,
                       "promoted": len(i.get("votes", [])) >= need,
                       "voted": cid in i.get("votes", [])} for i in room["queue"][:30]]})
