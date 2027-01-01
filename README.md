<p align="center">
  <img src="logo.svg" width="480" alt="FakSong — ฝากซอง">
</p>

<p align="center">
  <strong>เปิดเพลงร่วมกัน ส่งเพลงเข้าคิว และโหวตเพลงจากมือถือ</strong><br>
  Shared YouTube queue for rooms, parties, and events.
</p>

<p align="center">
  <a href="https://faksong.onrender.com"><strong>เปิดเว็บ FakSong</strong></a>
</p>

<p align="center">
  <a href="https://github.com/zpleum/FakSong/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/zpleum/FakSong?style=for-the-badge&amp;logo=github&amp;color=17191d"></a>
  <a href="https://github.com/zpleum/FakSong/network/members"><img alt="GitHub forks" src="https://img.shields.io/github/forks/zpleum/FakSong?style=for-the-badge&amp;logo=github&amp;color=17191d"></a>
  <a href="./LICENSE"><img alt="License: GPL v3 or later" src="https://img.shields.io/badge/license-GPL--3.0--or--later-4aa8ff?style=for-the-badge"></a>
  <img alt="Python 3.10+" src="https://img.shields.io/badge/python-3.10%2B-3776ab?style=for-the-badge&amp;logo=python&amp;logoColor=white">
</p>

<p align="center">
  <a href="#ภาษาไทย">ภาษาไทย</a> · <a href="#english">English</a> ·
  <a href="https://github.com/zpleum/FakSong/issues">แจ้งปัญหา / Issues</a>
</p>

---

## ภาษาไทย

FakSong ใช้ทีวีหรือคอมพิวเตอร์เป็นเครื่องเล่นกลาง ผู้ร่วมงานสแกน QR เพื่อเข้าห้อง ส่งเพลงจาก YouTube และช่วยกันโหวตคิว ผู้ดูแลควบคุมการเล่นได้จากจอหลักหรือโทรศัพท์

### วิธีใช้งาน

1. เปิด <code>/host/&lt;ชื่อห้อง&gt;</code> บนจอหลัก แล้วตั้งชื่อห้องกับรหัสผู้ดูแล
2. ให้ผู้ร่วมงานสแกน QR บนจอเพื่อเข้าห้อง ลิงก์หน้าห้องที่ไม่มีรหัสเชิญจาก QR จะเข้าไม่ได้
3. วางลิงก์ YouTube หรือค้นหาชื่อเพลงเพื่อเพิ่มเข้าคิว
4. โหวตดันคิวหรือโหวตข้ามเพลงร่วมกับผู้ฟังคนอื่น

### ความสามารถ

| | |
| --- | --- |
| **คิวเพลงร่วมกัน** | เพิ่มจากลิงก์ YouTube หรือค้นหาด้วยชื่อเพลง ตั้งจำนวนเพลงที่รอได้ต่อคนตอนเปิดห้อง (1–10 เพลง; ค่าเริ่มต้น 3) |
| **โหวตในห้อง** | ตั้งเกณฑ์ดันคิวตอนเปิดห้อง ค่าเริ่มต้น 50% ของผู้ฟังออนไลน์ การข้ามเพลงใช้เสียงข้างมาก |
| **ควบคุมจากมือถือ** | เล่น/หยุด ข้าม เริ่มใหม่ ปรับเสียง เลื่อนเพลง จัดคิว และปิดห้อง |
| **เพลงแนะนำต่อเนื่อง** | เลือกเปิดหรือปิดเพลงแนะนำอัตโนมัติเมื่อคิวหมด พร้อมแสดงเพลงที่เตรียมไว้และสถานะค้นหา |
| **เนื้อเพลงคาราโอเกะ** | ค้นจากหลายแหล่งเมื่อมีข้อมูล เลือกแหล่งและปรับซิงก์ได้ ดูข้อพึ่งพาและเครดิตของผู้ให้บริการที่ [คู่มือ lyrics](docs/lyrics-providers.md) |
| **ประวัติเพลง** | ดูเพลงที่เล่นหรือถูกข้ามไปแล้ว และเพิ่มกลับเข้าคิวได้ |
| **ดูแลคิว** | หยุดรับเพลงชั่วคราว ลบเพลงที่ไม่เหมาะสม และจำกัดจำนวนเพลงรอต่อคน |
| **จอสำหรับงาน** | แสดงวิดีโอ คิวเพลง จำนวนผู้ฟัง และ QR Code เข้าห้อง |
| **ข้อความถึงจอ** | ส่งข้อความสั้นให้แสดงบนจอระหว่างงาน |
| **อัปเดตสด** | คิวและสถานะการเล่นอัปเดตผ่าน Server-Sent Events |

### คู่มือเพิ่มเพลง

<p align="center">
  <img src="public/guide/step-search.jpg" width="30%" alt="ค้นหาเพลงใน YouTube">
  <img src="public/guide/step-share.jpg" width="30%" alt="แชร์วิดีโอจาก YouTube">
  <img src="public/guide/step-copy.jpg" width="30%" alt="คัดลอกลิงก์เพลง">
</p>

### เริ่มใช้งานในเครื่อง

ต้องใช้ Python 3.10 ขึ้นไป โดยติดตั้งแพ็กเกจจาก <code>requirements.txt</code>

<pre><code>git clone https://github.com/zpleum/FakSong.git
cd FakSong
python -m venv .venv</code></pre>

ติดตั้งแพ็กเกจและเริ่มเซิร์ฟเวอร์ บน Windows PowerShell:

<pre><code>.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python server.py</code></pre>

บน macOS หรือ Linux:

<pre><code>source .venv/bin/activate
pip install -r requirements.txt
python server.py</code></pre>

เปิด <code>http://localhost:8080</code> แล้วไปที่ <code>/host/&lt;ชื่อห้อง&gt;</code> เพื่อสร้างห้อง

### Deploy บน Render

สร้าง **Web Service** จาก repository แล้วกำหนดค่า:

| การตั้งค่า | ค่า |
| --- | --- |
| Build Command | <code>pip install -r requirements.txt</code> |
| Start Command | <code>python server.py</code> |
| Root Directory | เว้นว่างเมื่อ <code>server.py</code> อยู่ที่ root |
| <code>FAKSONG_PUBLIC_URL</code> | URL สาธารณะของบริการ เช่น <code>https://ชื่อบริการ.onrender.com</code> |

เซิร์ฟเวอร์อ่านพอร์ตจาก <code>PORT</code> และ URL จาก <code>RENDER_EXTERNAL_URL</code> ให้อัตโนมัติ หากตั้ง <code>FAKSONG_PUBLIC_URL</code> เอง ให้ใช้ URL จริงของบริการ

> [!NOTE]
> ห้องและคิวถูกเข้ารหัสไว้ใน <code>rooms.json</code> แต่ filesystem ของ Render Free อาจถูกล้างเมื่อ restart หรือ deploy ใหม่ หากต้องการเก็บข้อมูลถาวร ให้เก็บทั้งไฟล์ห้องและกุญแจบน persistent disk

### ตั้งค่าเซิร์ฟเวอร์

| ตัวแปร | ค่าเริ่มต้น | รายละเอียด |
| --- | --- | --- |
| <code>FAKSONG_HOST</code> | <code>0.0.0.0</code> | ที่อยู่สำหรับ bind เซิร์ฟเวอร์ |
| <code>PORT</code> | จากผู้ให้บริการ หรือ <code>8080</code> | พอร์ตที่ใช้ โดยมีลำดับก่อน <code>FAKSONG_PORT</code> |
| <code>FAKSONG_PORT</code> | <code>8080</code> | พอร์ตสำรองเมื่อไม่มี <code>PORT</code> |
| <code>FAKSONG_PUBLIC_URL</code> | ไม่กำหนด; ใช้ URL จาก Render หรือ host ที่เปิดเว็บ | URL สำหรับสร้างลิงก์ห้องและ QR บางส่วน |
| <code>FAKSONG_BASE</code> | ว่าง | path prefix สำหรับติดตั้งใต้ path เช่น <code>/music</code> |
| <code>FAKSONG_ROOMS_FILE</code> | <code>rooms.json</code> ข้าง <code>server.py</code> | ตำแหน่งไฟล์ข้อมูลห้องที่เข้ารหัส |
| <code>FAKSONG_STATE_DIR</code> | <code>~/.faksong</code> | โฟลเดอร์เก็บกุญแจเข้ารหัสในเครื่อง |
| <code>FAKSONG_ENCRYPTION_KEY</code> | ไม่กำหนด | กุญแจ Fernet แบบ URL-safe ที่กำหนดเองและใช้ซ้ำทุกครั้ง |
| <code>FAKSONG_YOUTUBE_API_KEY</code> | ไม่กำหนด | API key เสริมสำหรับตรวจข้อจำกัดอายุ; หากไม่กำหนดจะตรวจจากหน้า YouTube |

### เส้นทางหลัก

| Path | หน้า |
| --- | --- |
| <code>/</code> | หน้าเริ่มต้น |
| <code>/host/&lt;ชื่อห้อง&gt;</code> | จอหลักและหน้าเปิดห้อง |
| <code>/r/&lt;ชื่อห้อง&gt;</code> | หน้าผู้ฟัง (ต้องมีคุกกี้เชิญที่ได้จาก QR) |
| <code>/fs/...</code> | API สำหรับห้อง คิว และข้อมูลสด |
| <code>/robots.txt</code> / <code>/sitemap.xml</code> | คำแนะนำ crawler และรายการหน้าเว็บ |

ห้องจะปิดเองเมื่อจอหลักขาดการเชื่อมต่อเกิน 5 นาที

### โครงสร้างโปรเจกต์

<pre><code>server.py          HTTP server, API, room state, queue, and SSE
fak.py             Guest messages, reactions, summaries, and voting
lyrics_service.py  Multilingual lyrics lookup, matching, timing parsers, and caches
youtube_service.py YouTube search, metadata, link parsing, and age checks
autoplay_service.py Recommendation search, fallback catalog, and playback flow
public/            HTML, CSS, JavaScript, favicon, and guide images
docs/              System, feature, security, deployment, and provider guides
requirements.txt   Python dependencies
rooms.json         Runtime room state (created automatically; ignored by Git)</code></pre>

เอกสารระบบฉบับเต็มอยู่ใน [docs/](docs/README.md): [ภาพรวมระบบ](docs/architecture.md), [วิธีใช้งาน](docs/features.md), [ห้องและความปลอดภัย](docs/rooms-and-security.md), [ติดตั้งและดูแล](docs/operations.md) และ [แหล่งเนื้อเพลง](docs/lyrics-providers.md)

### ความปลอดภัยและเครดิต

- รหัสผ่านห้องจัดเก็บเป็น salted scrypt hash
- ข้อมูลห้องที่บันทึกลงดิสก์เข้ารหัสและตรวจสอบความถูกต้องด้วย Fernet; ข้อมูลห้องแบบเดิมจะถูกเข้ารหัสใหม่เมื่อเปิดเซิร์ฟเวอร์
- โทเคนจอใหญ่และผู้ดูแลใช้คุกกี้แยกกัน และจัดเก็บฝั่งเซิร์ฟเวอร์เป็น SHA-256 hash
- ผู้ฟังตั้งชื่อประจำห้องหรือเลือกแสดงเป็น “ไม่ระบุตัวตน” ได้ ชื่อนี้ใช้กับเพลงที่ขอและข้อความที่ส่งขึ้นจอ
- ระบบซ่อนคลิปที่ยืนยันได้ว่าจำกัดอายุ และปฏิเสธการเพิ่มคลิปหากตรวจสอบอายุไม่สำเร็จ
- มีการหน่วงการลองรหัสผ่านซ้ำ แนะนำให้ใช้ HTTPS เมื่อเผยแพร่สู่สาธารณะ
- สำรองกุญแจเข้ารหัส `~/.faksong/rooms.key` ไว้ด้วย หรือกำหนด `FAKSONG_ENCRYPTION_KEY`; หากกุญแจหายจะถอดรหัส `rooms.json` ไม่ได้
- หากใช้ดิสก์ถาวร ให้เก็บทั้งไฟล์ห้องและกุญแจไว้บนดิสก์นั้น; Render Free ไม่มีพื้นที่ถาวรสำหรับไฟล์เหล่านี้
- FakSong พัฒนาต่อยอดจาก [WaterMusic โดย Tonwalter888](https://github.com/Tonwalter888/WaterMusic) ขอบคุณผู้พัฒนาต้นฉบับสำหรับแนวคิดและผลงานที่เป็นจุดเริ่มต้น

เผยแพร่ภายใต้ [GNU GPL v3.0 หรือใหม่กว่า](./LICENSE)

---

## English

FakSong turns a TV or computer into a shared YouTube player. Guests join by QR code, submit songs, and vote on the queue. The host can manage playback from the main screen or a phone.

### How it works

1. Open <code>/host/&lt;room-name&gt;</code> on the host screen and create a room.
2. Guests scan the QR code to join. A room URL without the QR invite secret cannot join.
3. Add a YouTube link or search for a song by name.
4. Vote with the room to promote songs or skip the current track.

### Features

| | |
| --- | --- |
| **Shared queue** | Submit YouTube links or search by song name; set each guest's waiting song limit from one to ten (three by default). |
| **Room voting** | Set the promotion threshold when opening a room. The default is 50% of online guests; skipping requires a majority. |
| **Phone controls** | Play/pause, skip, restart, adjust volume, seek, reorder the queue, and close the room. |
| **Continuous recommendations** | Choose whether to play recommended songs when the queue is empty, and see the next recommendation and search status. |
| **Karaoke lyrics** | Search multiple sources when available, choose a source, and adjust timing. See the [lyrics provider notes](docs/lyrics-providers.md) for dependencies and attribution. |
| **Listening history** | Review songs that finished or were skipped, then add them back to the queue. |
| **Queue moderation** | Pause new submissions, remove songs, and limit each guest's waiting queue. |
| **Event display** | Current video, queue, guest count, and room QR code on one screen. |
| **Guest messages** | Send short messages to the host screen during the event. |
| **Live updates** | Room and playback state update over Server-Sent Events. |

### Run locally

Requires Python 3.10 or newer. The only external Python dependency is <code>qrcode</code>.

<pre><code>git clone https://github.com/zpleum/FakSong.git
cd FakSong
python -m venv .venv</code></pre>

On Windows PowerShell:

<pre><code>.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python server.py</code></pre>

On macOS or Linux:

<pre><code>source .venv/bin/activate
pip install -r requirements.txt
python server.py</code></pre>

Open <code>http://localhost:8080</code>, then visit <code>/host/&lt;room-name&gt;</code> to create a room.

### Deploy on Render

Create a **Web Service** from this repository:

| Setting | Value |
| --- | --- |
| Build Command | <code>pip install -r requirements.txt</code> |
| Start Command | <code>python server.py</code> |
| Root Directory | Leave blank when <code>server.py</code> is at the repository root |
| <code>FAKSONG_PUBLIC_URL</code> | Service URL, for example <code>https://service-name.onrender.com</code> |

FakSong reads the listening port from <code>PORT</code> and its public URL from <code>RENDER_EXTERNAL_URL</code>. On Render Free, <code>rooms.json</code> is stored on an ephemeral filesystem and may be cleared on restart or redeploy. Use persistent storage or a database for durable room state.

### Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| <code>FAKSONG_HOST</code> | <code>0.0.0.0</code> | Address to bind |
| <code>PORT</code> | Provider-defined, otherwise <code>8080</code> | Listening port; takes precedence over <code>FAKSONG_PORT</code> |
| <code>FAKSONG_PORT</code> | <code>8080</code> | Fallback listening port |
| <code>FAKSONG_PUBLIC_URL</code> | Unset; falls back to Render URL or request host | Public URL for room links and some QR responses |
| <code>FAKSONG_BASE</code> | Empty | Optional path prefix, such as <code>/music</code> |
| <code>FAKSONG_ROOMS_FILE</code> | <code>rooms.json</code> next to <code>server.py</code> | Encrypted room-state file path |
| <code>FAKSONG_STATE_DIR</code> | <code>~/.faksong</code> | Directory for the local room-encryption key |
| <code>FAKSONG_ENCRYPTION_KEY</code> | Unset | Optional stable Fernet key for room encryption |
| <code>FAKSONG_YOUTUBE_API_KEY</code> | Unset | Optional YouTube Data API key for age checks; public YouTube page checks are used without it |

Create a stable Fernet key with <code>python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"</code> and save it as the <code>FAKSONG_ENCRYPTION_KEY</code> secret in your hosting service. If using a persistent disk, set <code>FAKSONG_ROOMS_FILE</code> and <code>FAKSONG_STATE_DIR</code> to paths on that disk.

### Routes

| Path | Purpose |
| --- | --- |
| <code>/</code> | Landing page |
| <code>/host/&lt;room-name&gt;</code> | Host screen and room setup |
| <code>/r/&lt;room-name&gt;</code> | Guest page (requires the invite cookie issued by the QR link) |
| <code>/fs/...</code> | Room, queue, and live state API |
| <code>/robots.txt</code> / <code>/sitemap.xml</code> | Crawler rules and public page list |

Rooms close automatically after the host screen has been disconnected for more than five minutes.

See the [documentation index](docs/README.md) for the [system architecture](docs/architecture.md), [feature guide](docs/features.md), [room security](docs/rooms-and-security.md), [operations guide](docs/operations.md), and [lyrics provider notes](docs/lyrics-providers.md).

### Security and attribution

- Room passwords are stored as salted scrypt hashes.
- Room state is encrypted and authenticated at rest with Fernet. Back up its matching key (`~/.faksong/rooms.key`) or set a stable `FAKSONG_ENCRYPTION_KEY`; losing the key makes saved rooms unreadable.
- Persistent deployments must keep the encrypted room file and matching key across restarts. Render Free storage is ephemeral.
- Host and admin sessions use separate HttpOnly, Secure, SameSite cookies; token hashes stay server-side.
- Listener display names are scoped to a room; guests can show a name or choose the anonymous display label for submitted songs and messages.
- Confirmed age-restricted videos are filtered from search and recommendations. A result recently returned by search or recommendations can still be added or played if its follow-up age check is temporarily unavailable; direct submissions are rejected until they can be checked.
- Repeated password attempts are rate limited. HTTPS is recommended for public deployments.
- FakSong builds on [WaterMusic by Tonwalter888](https://github.com/Tonwalter888/WaterMusic). Credit and thanks to the original project for its foundation and ideas.

Released under the [GNU General Public License v3.0 or later](./LICENSE).
