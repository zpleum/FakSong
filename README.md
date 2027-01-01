<p align="center">
  <img src="logo.svg" width="440" alt="FakSong — ฝากซอง">
</p>

<p align="center">
  <strong>เปิดเพลงร่วมกัน ส่งเพลงเข้าคิว และโหวตจากมือถือ</strong><br>
  A shared YouTube music room for parties, events, and friends.
</p>

<p align="center">
  <a href="https://faksong.onrender.com"><strong>เปิด FakSong</strong></a> ·
  <a href="docs/README.md">เอกสารระบบ</a> ·
  <a href="https://github.com/zpleum/FakSong/issues">แจ้งปัญหา</a>
</p>

<p align="center">
  <a href="https://github.com/zpleum/FakSong/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/zpleum/FakSong?style=for-the-badge&amp;logo=github&amp;color=17191d"></a>
  <a href="https://github.com/zpleum/FakSong/network/members"><img alt="GitHub forks" src="https://img.shields.io/github/forks/zpleum/FakSong?style=for-the-badge&amp;logo=github&amp;color=17191d"></a>
  <a href="LICENSE"><img alt="License: GPL-3.0-or-later" src="https://img.shields.io/badge/license-GPL--3.0--or--later-4aa8ff?style=for-the-badge"></a>
  <img alt="Python 3.10+" src="https://img.shields.io/badge/python-3.10%2B-3776ab?style=for-the-badge&amp;logo=python&amp;logoColor=white">
</p>

<p align="center">
  <a href="#ภาษาไทย">ภาษาไทย</a> · <a href="#english">English</a>
</p>

---

## ภาษาไทย

FakSong เปลี่ยนทีวีหรือคอมพิวเตอร์ให้เป็นเครื่องเล่นเพลงกลางของห้อง ทุกคนสแกน QR จากมือถือเพื่อเข้าห้อง ค้นหาเพลงจาก YouTube ส่งเพลงเข้าคิว และโหวตเพลงร่วมกัน Host ควบคุมการเล่นได้จากจอหลักหรือโทรศัพท์

### เริ่มใช้งานแบบเร็ว

1. เปิด `/host/<ชื่อห้อง>` บนทีวีหรือคอมพิวเตอร์
2. ตั้งรหัสห้องและเปิดห้อง ชื่อห้องใช้ได้ 1–40 ตัวอักษร และรหัสผ่านห้องใหม่ต้องยาว 6–128 ตัวอักษร
3. ให้ผู้ฟังสแกน QR ที่จอหลักเพื่อเข้าห้อง
4. ค้นชื่อเพลงหรือวางลิงก์ YouTube แล้วส่งเข้าคิว
5. เปิดเพลงและจัดคิวจากจอหลัก หรือเข้าสู่ระบบผู้ดูแลจากมือถือด้วยรหัสห้อง

การเปิด `/r/<ชื่อห้อง>` ด้วยการพิมพ์ URL อย่างเดียวไม่ให้สิทธิ์เข้าห้อง ต้องสแกน QR ปัจจุบันก่อน

### บทบาทในห้อง

| บทบาท | วิธีเข้า | ทำอะไรได้บ้าง |
| --- | --- | --- |
| **Host / จอหลัก** | เปิดหน้าห้องและยืนยันรหัสห้อง | เล่นวิดีโอ แสดง QR จัดคิว ตั้งค่าห้อง ควบคุมการเล่น และปิดห้อง |
| **ผู้ดูแล** | ล็อกอินจากหน้าห้องด้วยรหัสห้อง | ควบคุมเพลงและจัดการห้องจากมือถือ เช่นเดียวกับ host |
| **ผู้ฟัง** | สแกน QR ของห้อง | ค้นหาและส่งเพลง โหวต ส่งข้อความและ emoji reaction |

### ความสามารถ

- **คิวเพลงร่วมกัน** — ค้นชื่อเพลงหรือวางลิงก์ YouTube เพลงที่ส่งจะเข้าคิวเดียวกันพร้อมชื่อผู้ขอ
- **โหวตเพลง** — ตั้งเกณฑ์โหวตเพื่อดันคิวได้ 1–100% ของผู้ฟังออนไลน์ ค่าเริ่มต้น 50%; การข้ามเพลงต้องได้เสียงข้างมาก
- **ควบคุมจากมือถือ** — เล่น/หยุด ข้าม ย้อนกลับ เริ่มใหม่ seek ปรับเสียง เปลี่ยนความเร็ว และเปิด fullscreen
- **จัดการห้อง** — จำกัดเพลงที่รอต่อคน (1–10; ค่าเริ่มต้น 3) จำกัดจำนวนผู้ฟัง (0 หมายถึงไม่จำกัด) หยุดรับเพลง ลบ/ย้ายเพลง และเตะผู้ฟัง
- **เพลงแนะนำอัตโนมัติ** — เตรียมเพลงถัดไปเมื่อคิวว่าง มีการกันเพลงหรือศิลปินที่เพิ่งเล่นซ้ำและมีรายการสำรอง
- **เนื้อเพลงคาราโอเกะ** — ค้นหลายแหล่ง แสดงผลที่ซิงก์ เลือกแหล่ง และปรับเวลา/ขนาดเนื้อเพลงได้
- **ประวัติและสรุปงาน** — ดูเพลงก่อนหน้า เพิ่มเพลงกลับเข้าคิว และแสดงสรุปการขอเพลง ปฏิกิริยา และข้อความ
- **ข้อความถึงจอ** — ผู้ฟังส่งข้อความสั้นหรือ reaction ให้แสดงระหว่างงาน
- **อัปเดตสด** — คิว สถานะเล่น และจำนวนคนอัปเดตผ่าน Server-Sent Events (SSE)
- **ความปลอดภัยของห้อง** — ใช้ QR invite สำหรับผู้ฟัง รหัสห้องสำหรับผู้ดูแล และเข้ารหัสข้อมูลห้องที่บันทึกลงดิสก์

### วิธีเพิ่มเพลง

เพิ่มเพลงได้ 2 วิธี: ค้นชื่อเพลงหรือศิลปินแล้วเลือกผลลัพธ์ หรือคัดลอกลิงก์ YouTube มาวางในช่องเพลง (ปุ่มจะเขียนว่า “ค้นหา” ทั้งสองกรณี)

**ค้นหาเพลง · 2 ขั้น**

1. พิมพ์ชื่อเพลง ศิลปิน หรือชื่อเพลงภาษาอังกฤษ แล้วแตะค้นหา
2. ตรวจชื่อ ศิลปิน และภาพปก จากนั้นแตะปุ่ม `+` เพื่อส่งเพลงเข้าคิว

<p><img src="public/guide/search-query.svg" width="48%" alt="ขั้นที่ 1 พิมพ์คำค้นใน FakSong"> <img src="public/guide/search-select.svg" width="48%" alt="ขั้นที่ 2 เลือกผลเพลงเพื่อเข้าคิว"></p>

**วางลิงก์ YouTube · 3 ขั้น**

1. เปิดคลิปเพลงที่ต้องการใน YouTube
2. แตะแชร์ แล้วเลือกคัดลอกลิงก์
3. กลับมาหน้าห้อง วางลิงก์ในช่องเพลง แล้วแตะค้นหา คลิปจะเข้าคิวทันที

<p><img src="public/guide/link-video.svg" width="32%" alt="ขั้นที่ 1 เปิดคลิปเพลง"> <img src="public/guide/link-copy-url.svg" width="32%" alt="ขั้นที่ 2 คัดลอกลิงก์"> <img src="public/guide/link-submit.svg" width="32%" alt="ขั้นที่ 3 วางลิงก์และส่งเพลง"></p>

อ่านคู่มือแบบเต็มได้ที่ [docs/song-submission-guide.md](docs/song-submission-guide.md) หรือเปิด [คู่มือใช้งานในเว็บ](https://faksong.onrender.com/how-to)

### รันในเครื่อง

ต้องใช้ Python 3.10 ขึ้นไป ติดตั้ง dependency จาก `requirements.txt` แล้วเริ่ม server:

```powershell
git clone https://github.com/zpleum/FakSong.git
cd FakSong
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python server.py
```

บน macOS หรือ Linux:

```sh
git clone https://github.com/zpleum/FakSong.git
cd FakSong
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python server.py
```

เปิด `http://localhost:8080` แล้วไปที่ `/host/<ชื่อห้อง>` เพื่อเปิดห้อง

**หมายเหตุ:** FakSong อ่าน environment variables จากระบบโดยตรง ไม่ได้โหลดไฟล์ `.env` ให้อัตโนมัติ หากต้องตั้งค่าในเครื่อง ให้ตั้งตัวแปรใน shell ก่อนรัน `python server.py`

### Deploy บน Render

สร้าง Web Service จาก repository แล้วตั้งค่าหลักดังนี้:

| ช่อง | ค่า |
| --- | --- |
| Build Command | `pip install -r requirements.txt` |
| Start Command | `python server.py` |
| Root Directory | เว้นว่างเมื่อ `server.py` อยู่ที่ root ของ repository |
| `FAKSONG_PUBLIC_URL` | URL สาธารณะของ service เช่น `https://ชื่อบริการ.onrender.com` (ไม่จำเป็นเมื่อ `RENDER_EXTERNAL_URL` ถูกตั้งให้แล้ว) |

ค่าพอร์ต `PORT` และ `RENDER_EXTERNAL_URL` ถูกใช้จาก environment ของ Render โดยอัตโนมัติ ตรวจหัวข้อ [ตัวแปรที่ตั้งค่าได้](#ตัวแปรที่ตั้งค่าได้) ก่อนเปิดใช้จริง

### ตัวแปรที่ตั้งค่าได้

| ตัวแปร | ค่าเริ่มต้น/ที่มา | ใช้ทำอะไร |
| --- | --- | --- |
| `PORT` | host กำหนด; fallback `8080` | พอร์ตที่ server รับฟัง มีลำดับก่อน `FAKSONG_PORT` |
| `FAKSONG_PORT` | `8080` | พอร์ตสำรองเมื่อไม่มี `PORT` |
| `FAKSONG_HOST` | `0.0.0.0` | ที่อยู่สำหรับ bind server |
| `FAKSONG_PUBLIC_URL` | ไม่กำหนด | origin สาธารณะสำหรับลิงก์เชิญและ QR มีลำดับก่อน `RENDER_EXTERNAL_URL` |
| `RENDER_EXTERNAL_URL` | จาก Render | URL สำรองเมื่อไม่มี `FAKSONG_PUBLIC_URL` |
| `FAKSONG_BASE` | ว่าง | path prefix เมื่อติดตั้งหลัง reverse proxy เช่น `/music` |
| `FAKSONG_ROOMS_FILE` | `rooms.json` ข้าง `server.py` | ตำแหน่งไฟล์ห้องที่เข้ารหัส |
| `FAKSONG_STATE_DIR` | `~/.faksong` | โฟลเดอร์เก็บ `rooms.key` เมื่อไม่ได้กำหนด key เอง |
| `FAKSONG_ENCRYPTION_KEY` | ไม่กำหนด | Fernet key แบบ URL-safe สำหรับเข้ารหัสไฟล์ห้อง ใช้ค่าเดิมทุกครั้งที่ restart |
| `FAKSONG_YOUTUBE_API_KEY` | ไม่กำหนด | API key เสริมสำหรับตรวจอายุวิดีโอ ถ้าไม่กำหนดจะลองตรวจจากหน้า YouTube |

สร้าง Fernet key สำหรับใช้บน host ได้ด้วยคำสั่งนี้ แล้วเก็บผลเป็น environment secret:

```sh
python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
```

สร้าง key ครั้งเดียวและสำรองไว้ ห้ามเปลี่ยน key โดยยังใช้ไฟล์ห้องเดิม เพราะจะถอดรหัสข้อมูลเดิมไม่ได้

### ข้อมูลถาวรและขอบเขตการ scale

- FakSong เข้ารหัสและตรวจสอบความถูกต้องของ room state ก่อนเขียนลง `rooms.json`
- ถ้าไม่ได้กำหนด `FAKSONG_ENCRYPTION_KEY` ระบบใช้ `rooms.key` ใน `FAKSONG_STATE_DIR` หรือ `~/.faksong`
- เมื่อต้องการเก็บห้องข้าม deploy/restart ให้เก็บทั้งไฟล์ห้องและ key เดิมไว้บน persistent storage
- Render หรือ host ที่ใช้ filesystem ชั่วคราวอาจล้างไฟล์เมื่อ restart/deploy
- presence ของผู้ฟัง/ผู้ดูแลและ cache ต่าง ๆ อยู่ในหน่วยความจำ จึงเริ่มใหม่หลัง process restart
- ระบบปัจจุบันใช้ state ใน process เดียว ไม่รองรับการ scale หลาย instance โดยตรง เพราะแต่ละ instance จะเห็นห้องและจำนวนออนไลน์คนละชุด

### เส้นทางหลัก

| Path | ใช้ทำอะไร |
| --- | --- |
| `/` | หน้าเริ่มต้นและทางเข้าหน้า host |
| `/host/<ชื่อห้อง>` | จอหลัก สร้าง/เปิดห้อง เล่นเพลง และตั้งค่าห้อง |
| `/r/<ชื่อห้อง>` | หน้าผู้ฟังและหน้าควบคุมผู้ดูแล (ต้องมี invite cookie จาก QR) |
| `/fs/health` | ตรวจว่า server ทำงานและดูจำนวนห้องใน memory |
| `/fs/search` | ค้นหาวิดีโอ YouTube |
| `/fs/room`, `/fs/events` | อ่านสถานะห้องและรับอัปเดตสด |
| `/fs/lyrics` | ขอเนื้อเพลงของเพลงที่กำลังเล่นจากจอ host |
| `/fs/...` | API สำหรับคิว การควบคุม ผู้ดูแล และกิจกรรมในห้อง |

ห้องปิดอัตโนมัติเมื่อจอ host หายไปเกิน 5 นาที ห้องที่ปิดแล้วจะถูกล้างออกภายหลัง

### เอกสารระบบ

ดู [สารบัญเอกสาร](docs/README.md) สำหรับ:

- [ภาพรวมระบบและ API](docs/architecture.md)
- [ความสามารถและวิธีใช้งาน](docs/features.md)
- [ห้องและความปลอดภัย](docs/rooms-and-security.md)
- [ติดตั้งและแก้ปัญหา](docs/operations.md)
- [แหล่งเนื้อเพลง เครดิต และการจับคู่](docs/lyrics-providers.md)

### ความปลอดภัยและสิทธิ์

- ผู้ฟังเข้าห้องด้วย QR invite; URL `/r/<ชื่อห้อง>` อย่างเดียวไม่ใช่คำเชิญ
- รหัสผ่านห้องถูกเก็บเป็น salted scrypt hash ส่วน host/admin tokens เก็บเป็น SHA-256 hash และใช้ cookie แยกบทบาท
- ข้อมูลห้องที่บันทึกลงดิสก์ถูกเข้ารหัสด้วย Fernet สำรอง key ไว้คู่กับ `rooms.json`
- เปลี่ยนรหัสห้องจากหน้าตั้งค่าได้ ต้องกรอกรหัสปัจจุบัน รหัสใหม่ใช้ได้ 6–128 ตัวอักษร และเมื่อเปลี่ยนแล้วผู้ดูแลที่ล็อกอินอยู่จะถูกออกจากระบบ
- ผู้ดูแลเตะอุปกรณ์ออกได้ อุปกรณ์นั้นต้องสแกน QR ปัจจุบันเพื่อกลับเข้าห้อง
- ระบบกรองวิดีโอที่ยืนยันว่าถูกจำกัดอายุ และปฏิเสธลิงก์ที่ตรวจสอบไม่ได้จนกว่าจะตรวจได้หรือมาจากผลค้นหาล่าสุด
- เปิดบริการผ่าน HTTPS เมื่อเผยแพร่บนอินเทอร์เน็ต และอย่า commit key หรือรหัสผ่านลง Git

### โครงสร้างโปรเจกต์

| ไฟล์ | หน้าที่ |
| --- | --- |
| `server.py` | สถานะห้อง คิว persistence และประกอบ service ต่าง ๆ |
| `http_handler.py` | HTTP routes, API, auth checks และ SSE |
| `youtube_service.py` | YouTube search, metadata, link parsing และ age checks |
| `autoplay_service.py` | เพลงแนะนำและคลังเพลงสำรอง |
| `lyrics_service.py` | ค้น/จับคู่เนื้อเพลงและแปลง LRC/TTML |
| `fak.py` | ข้อความ reaction การโหวต และสรุปกิจกรรม |
| `public/` | หน้าเว็บ JavaScript, CSS, ภาษา และภาพคู่มือ |
| `tests/` | ชุดทดสอบ Python |
| `docs/` | คู่มือระบบและข้อมูลแหล่งเนื้อเพลง |

รันชุดทดสอบในเครื่องด้วย `python -m unittest discover -s tests`

### แก้ปัญหาเบื้องต้น

| อาการ | ตรวจตรงไหนก่อน |
| --- | --- |
| หน้า `/r/<ชื่อห้อง>` ขอให้สแกน QR | เป็นพฤติกรรมป้องกันคนนอก ให้สแกน QR ล่าสุดจากจอ host |
| QR เปิด URL ผิด | ตรวจ `FAKSONG_PUBLIC_URL`, `RENDER_EXTERNAL_URL`, HTTPS และ `FAKSONG_BASE` |
| ห้องหายหลัง restart | ตรวจ persistent storage และตรวจว่า room file กับ encryption key เป็นคู่เดิม |
| เปลี่ยนรหัสแล้วผู้ดูแลเข้าไม่ได้ | session เดิมถูกยกเลิก ให้ล็อกอินใหม่ด้วยรหัสใหม่ |
| เพิ่มเพลงแล้ว `/fs/add` ตอบ `503` | ดู `code` ใน JSON; `age_check_unavailable` หมายถึงตรวจอายุวิดีโอไม่ได้ ลองค้นชื่อเพลงในหน้าเว็บแล้วเลือกผล หรือเช็กการเชื่อมต่อ YouTube ของ host |
| เนื้อเพลงไม่ขึ้น | แหล่งข้อมูลอาจไม่มีเนื้อเพลงแบบซิงก์หรือ API ขัดข้อง ดูข้อความวินิจฉัยและ [คู่มือแหล่งเนื้อเพลง](docs/lyrics-providers.md) |
| เพลงแนะนำไม่มา | ค้นหาแหล่งภายนอกอาจไม่สำเร็จ ระบบจะลองใหม่ ตรวจ server logs ที่ขึ้นต้นด้วย `[autoplay]` |

FakSong พัฒนาต่อยอดจาก [WaterMusic โดย Tonwalter888](https://github.com/Tonwalter888/WaterMusic) เผยแพร่ภายใต้ [GNU GPL v3.0 หรือใหม่กว่า](LICENSE)

---

## English

FakSong turns a TV or computer into a shared YouTube player. Guests scan a room QR code, submit songs, and vote on a shared queue. The host controls playback from the main screen or a phone.

### Quick start

1. Open `/host/<room-name>` on the main screen.
2. Create or reopen the room with its room password. New room passwords must be 6–128 characters.
3. Guests scan the QR code shown on the host screen.
4. Search YouTube by song name or paste a YouTube link to add a song.
5. Control playback from the host screen or log in as an admin from a phone with the room password.

Typing `/r/<room-name>` alone does not grant access. Guests need the current QR invite first.

### Roles and features

| Role | Access | Main actions |
| --- | --- | --- |
| **Host** | Claim the room on `/host/<room-name>` | Play videos, show the QR, manage the queue and settings, control playback, and close the room |
| **Admin** | Log in from the room page with the room password | Manage playback and room settings from a phone |
| **Guest** | Scan the room QR code | Search and submit songs, vote, and send messages or emoji reactions |

FakSong includes a shared YouTube queue, promotion and skip votes, phone playback controls, queue moderation, continuous recommendations, synchronized karaoke lyrics from multiple sources, playback history, event summaries, and live updates over Server-Sent Events (SSE). See the [feature guide](docs/features.md) for details.

### Run locally

Requires Python 3.10 or newer. Install dependencies from `requirements.txt`:

```sh
git clone https://github.com/zpleum/FakSong.git
cd FakSong
python -m venv .venv
```

On Windows PowerShell:

```powershell
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python server.py
```

On macOS or Linux:

```sh
source .venv/bin/activate
pip install -r requirements.txt
python server.py
```

Open `http://localhost:8080`, then visit `/host/<room-name>` to open a room. The server reads environment variables directly and does not load `.env` files.

### Deploy on Render

Create a Web Service from the repository:

| Setting | Value |
| --- | --- |
| Build Command | `pip install -r requirements.txt` |
| Start Command | `python server.py` |
| Root Directory | Leave blank when `server.py` is at the repository root |
| `FAKSONG_PUBLIC_URL` | Public service origin, for example `https://service-name.onrender.com`; optional when `RENDER_EXTERNAL_URL` is set |

The service provides `PORT` and `RENDER_EXTERNAL_URL`. Configure durable storage and a stable encryption key before relying on room files across restarts.

### Environment variables

| Variable | Default/source | Purpose |
| --- | --- | --- |
| `PORT` | Provider-defined; fallback `8080` | Listening port; takes precedence over `FAKSONG_PORT` |
| `FAKSONG_PORT` | `8080` | Fallback listening port |
| `FAKSONG_HOST` | `0.0.0.0` | Address to bind |
| `FAKSONG_PUBLIC_URL` | Unset | Public origin for room invite URLs; takes precedence over `RENDER_EXTERNAL_URL` |
| `RENDER_EXTERNAL_URL` | Render-provided | Fallback public origin |
| `FAKSONG_BASE` | Empty | Optional path prefix behind a reverse proxy, such as `/music` |
| `FAKSONG_ROOMS_FILE` | `rooms.json` next to `server.py` | Encrypted room-state file |
| `FAKSONG_STATE_DIR` | `~/.faksong` | Directory containing `rooms.key` when no environment key is set |
| `FAKSONG_ENCRYPTION_KEY` | Unset | Stable URL-safe Fernet key for room encryption |
| `FAKSONG_YOUTUBE_API_KEY` | Unset | Optional YouTube Data API key for age checks |

Generate a Fernet key once and store it as a hosting secret:

```sh
python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
```

Keep the same key across restarts. Losing or replacing it makes the saved room file unreadable.

### Persistence, security, and scale

- Room state is encrypted and authenticated with Fernet before it is written to `rooms.json`.
- Without `FAKSONG_ENCRYPTION_KEY`, the server uses `rooms.key` in `FAKSONG_STATE_DIR` or `~/.faksong`.
- Keep the room file and its matching key on persistent storage if rooms must survive deployment or restart.
- Guest/admin presence and provider caches are in memory and reset when the process restarts.
- The current implementation uses single-process state. Multiple instances do not share rooms or presence and are not supported without shared storage and event coordination.
- Room passwords use salted scrypt hashes. Host and admin tokens are stored as SHA-256 hashes and use separate HttpOnly cookies.
- Guests need the current QR invite. Changing the room password revokes all active admin sessions; guests who were kicked must scan the current QR to return.
- Use HTTPS for public deployments and never commit passwords or encryption keys.

### Routes and documentation

| Path | Purpose |
| --- | --- |
| `/` | Landing page |
| `/host/<room-name>` | Host screen, room setup, playback, and settings |
| `/r/<room-name>` | Guest and admin room page; requires an invite cookie for guests |
| `/fs/health` | Health status and in-memory room count |
| `/fs/search` | YouTube video search |
| `/fs/room`, `/fs/events` | Room state and live updates |
| `/fs/lyrics` | Lyrics lookup for the host screen |
| `/fs/...` | Queue, playback, admin, and room APIs |

Rooms close automatically after the host screen has been disconnected for five minutes. See the [documentation index](docs/README.md), [architecture](docs/architecture.md), [operations guide](docs/operations.md), and [lyrics provider notes](docs/lyrics-providers.md).

### Development and troubleshooting

Run the Python unittest suite with `python -m unittest discover -s tests`. Common operational issues and checks are listed in the [operations guide](docs/operations.md).

FakSong builds on [WaterMusic by Tonwalter888](https://github.com/Tonwalter888/WaterMusic) and is released under the [GNU General Public License v3.0 or later](LICENSE).
