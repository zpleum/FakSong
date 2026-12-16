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
2. ให้ผู้ร่วมงานสแกน QR บนจอ หรือเปิด <code>/r/&lt;ชื่อห้อง&gt;</code>
3. วางลิงก์ YouTube หรือค้นหาชื่อเพลงเพื่อเพิ่มเข้าคิว
4. โหวตดันคิวหรือโหวตข้ามเพลงร่วมกับผู้ฟังคนอื่น

### ความสามารถ

| | |
| --- | --- |
| **คิวเพลงร่วมกัน** | เพิ่มจากลิงก์ YouTube หรือค้นหาด้วยชื่อเพลง ตั้งจำนวนเพลงที่รอได้ต่อคนตอนเปิดห้อง (1–10 เพลง; ค่าเริ่มต้น 3) |
| **โหวตในห้อง** | ตั้งเกณฑ์ดันคิวตอนเปิดห้อง ค่าเริ่มต้น 50% ของผู้ฟังออนไลน์ การข้ามเพลงใช้เสียงข้างมาก |
| **ควบคุมจากมือถือ** | เล่น/หยุด ข้าม เริ่มใหม่ ปรับเสียง เลื่อนเพลง จัดคิว และปิดห้อง |
| **เพลงแนะนำต่อเนื่อง** | เลือกเปิดหรือปิดเพลงแนะนำอัตโนมัติเมื่อคิวหมด พร้อมแสดงเพลงที่เตรียมไว้และสถานะค้นหา |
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

ต้องใช้ Python 3.10 ขึ้นไป แพ็กเกจ Python ภายนอกมีเพียง <code>qrcode</code>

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
> ห้องและคิวถูกบันทึกใน <code>rooms.json</code> บน filesystem ของบริการ Render Free ซึ่งอาจถูกล้างเมื่อ restart หรือ deploy ใหม่ หากต้องการเก็บข้อมูลถาวร ให้ใช้ persistent disk หรือฐานข้อมูล

### ตั้งค่าเซิร์ฟเวอร์

| ตัวแปร | ค่าเริ่มต้น | รายละเอียด |
| --- | --- | --- |
| <code>FAKSONG_HOST</code> | <code>0.0.0.0</code> | ที่อยู่สำหรับ bind เซิร์ฟเวอร์ |
| <code>PORT</code> | จากผู้ให้บริการ หรือ <code>8080</code> | พอร์ตที่ใช้ โดยมีลำดับก่อน <code>FAKSONG_PORT</code> |
| <code>FAKSONG_PORT</code> | <code>8080</code> | พอร์ตสำรองเมื่อไม่มี <code>PORT</code> |
| <code>FAKSONG_PUBLIC_URL</code> | ไม่กำหนด; ใช้ URL จาก Render หรือ host ที่เปิดเว็บ | URL สำหรับสร้างลิงก์ห้องและ QR บางส่วน |
| <code>FAKSONG_BASE</code> | ว่าง | path prefix สำหรับติดตั้งใต้ path เช่น <code>/music</code> |

### เส้นทางหลัก

| Path | หน้า |
| --- | --- |
| <code>/</code> | หน้าเริ่มต้น |
| <code>/host/&lt;ชื่อห้อง&gt;</code> | จอหลักและหน้าเปิดห้อง |
| <code>/r/&lt;ชื่อห้อง&gt;</code> | หน้าผู้ฟัง |
| <code>/fs/...</code> | API สำหรับห้อง คิว และข้อมูลสด |
| <code>/robots.txt</code> / <code>/sitemap.xml</code> | คำแนะนำ crawler และรายการหน้าเว็บ |

ห้องจะปิดเองเมื่อจอหลักขาดการเชื่อมต่อเกิน 5 นาที

### โครงสร้างโปรเจกต์

<pre><code>server.py          HTTP server, API, room state, queue, and SSE
fak.py             Guest messages, reactions, summaries, and voting
public/            HTML, CSS, JavaScript, favicon, and guide images
requirements.txt   Python dependencies
rooms.json         Runtime room state (created automatically; ignored by Git)</code></pre>

### ความปลอดภัยและเครดิต

- รหัสผ่านห้องจัดเก็บเป็น salted scrypt hash
- โทเคน session จัดเก็บฝั่งเซิร์ฟเวอร์เป็น SHA-256 hash และส่งผ่านคุกกี้ HttpOnly, Secure และ SameSite
- มีการหน่วงการลองรหัสผ่านซ้ำ แนะนำให้ใช้ HTTPS เมื่อเผยแพร่สู่สาธารณะ
- FakSong พัฒนาต่อยอดจาก [WaterMusic โดย Tonwalter888](https://github.com/Tonwalter888/WaterMusic) ขอบคุณผู้พัฒนาต้นฉบับสำหรับแนวคิดและผลงานที่เป็นจุดเริ่มต้น

เผยแพร่ภายใต้ [GNU GPL v3.0 หรือใหม่กว่า](./LICENSE)

---

## English

FakSong turns a TV or computer into a shared YouTube player. Guests join by QR code, submit songs, and vote on the queue. The host can manage playback from the main screen or a phone.

### How it works

1. Open <code>/host/&lt;room-name&gt;</code> on the host screen and create a room.
2. Guests scan the QR code or open <code>/r/&lt;room-name&gt;</code>.
3. Add a YouTube link or search for a song by name.
4. Vote with the room to promote songs or skip the current track.

### Features

| | |
| --- | --- |
| **Shared queue** | Submit YouTube links or search by song name; set each guest's waiting song limit from one to ten (three by default). |
| **Room voting** | Set the promotion threshold when opening a room. The default is 50% of online guests; skipping requires a majority. |
| **Phone controls** | Play/pause, skip, restart, adjust volume, seek, reorder the queue, and close the room. |
| **Continuous recommendations** | Choose whether to play recommended songs when the queue is empty, and see the next recommendation and search status. |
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

### Routes

| Path | Purpose |
| --- | --- |
| <code>/</code> | Landing page |
| <code>/host/&lt;room-name&gt;</code> | Host screen and room setup |
| <code>/r/&lt;room-name&gt;</code> | Guest page |
| <code>/fs/...</code> | Room, queue, and live state API |
| <code>/robots.txt</code> / <code>/sitemap.xml</code> | Crawler rules and public page list |

Rooms close automatically after the host screen has been disconnected for more than five minutes.

### Security and attribution

- Room passwords are stored as salted scrypt hashes.
- Session tokens are stored server-side as SHA-256 hashes and delivered in HttpOnly, Secure, SameSite cookies.
- Repeated password attempts are rate limited. HTTPS is recommended for public deployments.
- FakSong builds on [WaterMusic by Tonwalter888](https://github.com/Tonwalter888/WaterMusic). Credit and thanks to the original project for its foundation and ideas.

Released under the [GNU General Public License v3.0 or later](./LICENSE).
