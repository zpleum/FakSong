# FakSong

A shared YouTube queue for rooms, parties, and events. Put the host screen on a TV, let guests join from their phones, and control playback from the room.

[ภาษาไทย](#ภาษาไทย) · [English](#english)

## ภาษาไทย

FakSong เป็นเว็บเปิดเพลงร่วมกันผ่าน YouTube ผู้ดูแลเปิดจอหลักไว้บนทีวีหรือคอมพิวเตอร์ ส่วนผู้ร่วมงานเข้าห้องผ่าน QR Code เพื่อส่งเพลงเข้าคิวและโหวตดันคิว

โปรเจกต์นี้พัฒนาต่อยอดจาก [WaterMusic โดย Tonwalter888](https://github.com/Tonwalter888/WaterMusic) ขอบคุณผู้พัฒนาต้นฉบับสำหรับแนวคิดและผลงานที่เป็นจุดเริ่มต้น

### ความสามารถ

- จอหลักแสดงวิดีโอ คิวเพลง และ QR Code สำหรับเข้าห้อง
- ผู้ร่วมงานเพิ่มเพลงด้วยลิงก์ YouTube หรือค้นหาด้วยชื่อเพลง จำกัดเพลงที่รออยู่ได้ไม่เกิน 3 เพลงต่อคน
- โหวตดันเพลงขึ้นคิวตามเกณฑ์เปอร์เซ็นต์ที่ตั้งไว้ตอนเปิดห้อง ค่าเริ่มต้นคือ 50% ของผู้ฟังที่ออนไลน์
- โหวตข้ามเพลงที่กำลังเล่น โดยต้องได้เสียงข้างมากของผู้ฟังที่ออนไลน์
- ผู้ดูแลควบคุมเล่น/หยุด ข้าม เริ่มเพลงใหม่ ปรับเสียง ลากตำแหน่งเพลง จัดคิว และปิดห้องได้
- ข้อความจากผู้ฟังแสดงบนจอหลักชั่วคราว
- สถานะเพลงและคิวอัปเดตสดด้วย Server-Sent Events

### เริ่มใช้งานในเครื่อง

ต้องใช้ Python 3.10 ขึ้นไป และติดตั้งแพ็กเกจ `qrcode` ซึ่งเป็น dependency ภายนอกเพียงตัวเดียว

```bash
git clone https://github.com/zpleum/FakSong.git
cd FakSong
python -m venv .venv
```

เปิด virtual environment แล้วติดตั้งแพ็กเกจ:

```powershell
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python server.py
```

บน macOS หรือ Linux ใช้คำสั่งนี้แทนการเปิด virtual environment:

```bash
source .venv/bin/activate
pip install -r requirements.txt
python server.py
```

เปิด `http://localhost:8080` ในเบราว์เซอร์ จากนั้นเปิด `/host/<ชื่อห้อง>` บนจอหลักเพื่อสร้างห้อง

### ตั้งค่าเซิร์ฟเวอร์

| ตัวแปร | ค่าเริ่มต้น | ใช้ทำอะไร |
| --- | --- | --- |
| `FAKSONG_HOST` | `0.0.0.0` | ที่อยู่สำหรับ bind เซิร์ฟเวอร์ |
| `PORT` | ใช้ค่าจากผู้ให้บริการ หรือ `8080` | พอร์ตที่เซิร์ฟเวอร์รับการเชื่อมต่อ |
| `FAKSONG_PORT` | `8080` | พอร์ตสำรองเมื่อไม่มี `PORT` |
| `FAKSONG_PUBLIC_URL` | `https://faksongserver.freeddns.org` | URL สาธารณะที่ใช้สร้างลิงก์ห้องและ QR บางส่วน |
| `FAKSONG_BASE` | ว่าง | path prefix หากติดตั้งใต้ path เช่น `/music` |

เมื่อรันบน Render ให้สร้าง **Web Service** จาก repository นี้ แล้วตั้งค่า:

- Build Command: `pip install -r requirements.txt`
- Start Command: `python server.py`
- Root Directory: เว้นว่างเมื่อ `server.py` อยู่ที่ root ของ repository
- ตั้ง `FAKSONG_PUBLIC_URL` เป็น URL ของบริการ Render เช่น `https://ชื่อบริการ.onrender.com`

Render ส่งพอร์ตผ่านตัวแปร `PORT` ซึ่ง FakSong อ่านให้อัตโนมัติ

### ข้อมูลห้องและข้อจำกัดของโฮสต์ฟรี

สถานะห้องถูกบันทึกลงไฟล์ `rooms.json` ในโฟลเดอร์แอป โดยไฟล์นี้ถูกสร้างให้อัตโนมัติ เซิร์ฟเวอร์จะเขียนไฟล์ชั่วคราวแล้วแทนที่ไฟล์เดิมเพื่อลดโอกาสที่ข้อมูลเสียหาย

ระบบไม่ได้ใช้ฐานข้อมูลภายนอก ดังนั้นบนโฮสต์ที่มี filesystem ชั่วคราว เช่น Render Free ข้อมูลห้องอาจหายเมื่อบริการรีสตาร์ตหรือ deploy ใหม่ และบริการฟรีอาจพักเมื่อไม่มีการใช้งาน หากต้องการเก็บข้อมูลต่อเนื่อง ต้องใช้ persistent disk หรือปรับระบบไปใช้ฐานข้อมูลที่เก็บข้อมูลถาวร

ห้องจะปิดเองเมื่อจอหลักไม่เชื่อมต่อเกิน 5 นาที

### เส้นทางหลัก

| Path | หน้าที่ |
| --- | --- |
| `/` | หน้าแรกสำหรับเข้าห้อง |
| `/host/<ชื่อห้อง>` | จอหลักสำหรับเปิดห้องและเล่นเพลง |
| `/r/<ชื่อห้อง>` | หน้าผู้ฟังสำหรับเพิ่มเพลงและโหวต |

API ของแอปใช้ path prefix `/fs` เช่น `/fs/add`, `/fs/room`, `/fs/events`, `/fs/host/claim` และ `/fs/fak/fx`

### โครงสร้างไฟล์

```text
server.py          HTTP server, API, ห้อง, คิว, SSE และการเล่นเพลง
fak.py             ข้อความ, ปฏิกิริยา, สรุป และโหวต
public/            หน้าเว็บ, JavaScript, CSS และรูปคู่มือ
requirements.txt   Python dependencies
rooms.json         สถานะห้องขณะรัน (สร้างอัตโนมัติ)
```

### ความปลอดภัย

- รหัสผ่านห้องเก็บเป็น salted scrypt hash
- โทเคน session เก็บเป็น SHA-256 hash ฝั่งเซิร์ฟเวอร์ และส่งให้เบราว์เซอร์ผ่านคุกกี้ HttpOnly, Secure และ SameSite
- มีการหน่วงการลองรหัสผ่านซ้ำ
- ใช้ HTTPS ในการเผยแพร่สู่สาธารณะ เพื่อให้กล้องสแกน QR และการเล่นวิดีโอทำงานได้เหมาะสม

### สัญญาอนุญาต

เผยแพร่ภายใต้ [GNU GPL v3.0 หรือใหม่กว่า](./LICENSE)

## English

FakSong builds on [WaterMusic by Tonwalter888](https://github.com/Tonwalter888/WaterMusic). Credit and thanks to the original project for the foundation and ideas behind this work.

FakSong is a shared YouTube queue for parties and events. A host displays the room on a TV or computer; guests join by QR code, submit songs, and vote to move tracks up the queue.

### Features

- Host screen with the current video, live queue, and room QR code
- Guests can submit YouTube links or search by song name; each guest can have up to three waiting songs
- Queue promotion requires the room's configured vote percentage, set when opening the room; the default is 50% of online guests
- Skipping the current song requires a majority vote from online guests
- Host controls for play/pause, skip, restart, volume, seeking, queue ordering, and room closure
- Temporary on-screen messages from guests
- Live room and playback updates over Server-Sent Events

### Run locally

Requires Python 3.10 or newer. The only external Python dependency is `qrcode`.

```bash
git clone https://github.com/zpleum/FakSong.git
cd FakSong
python -m venv .venv
```

Activate the virtual environment, install dependencies, and run the server:

```powershell
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python server.py
```

On macOS or Linux, activate it with `source .venv/bin/activate`. Open `http://localhost:8080`, then visit `/host/<room-name>` on the host screen.

### Deploy on Render

Create a **Web Service** from the repository and use:

- Build Command: `pip install -r requirements.txt`
- Start Command: `python server.py`
- Root Directory: leave blank when `server.py` is at the repository root
- Set `FAKSONG_PUBLIC_URL` to the service's public URL, for example `https://service-name.onrender.com`

Render provides the `PORT` environment variable; FakSong binds to it automatically.

Render Free uses an ephemeral filesystem for web services. Since room state is stored in `rooms.json`, it can be lost on restart or redeploy. The free service can also spin down when idle. Use persistent storage or move room state to a durable database if that behavior is not acceptable.

### Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `FAKSONG_HOST` | `0.0.0.0` | Address to bind |
| `PORT` | Provider-defined, otherwise `8080` | Listening port; takes precedence over `FAKSONG_PORT` |
| `FAKSONG_PORT` | `8080` | Fallback listening port |
| `FAKSONG_PUBLIC_URL` | `https://faksongserver.freeddns.org` | Public URL used to build room links and some QR responses |
| `FAKSONG_BASE` | Empty | Optional path prefix, such as `/music` |

### Main routes

| Path | Purpose |
| --- | --- |
| `/` | Landing page |
| `/host/<room-name>` | Host screen and room setup |
| `/r/<room-name>` | Guest page |

API routes use the `/fs` prefix, including `/fs/add`, `/fs/room`, `/fs/events`, `/fs/host/claim`, and `/fs/fak/fx`.

### Project files

```text
server.py          HTTP server, API, rooms, queue, SSE, and playback state
fak.py             Messages, reactions, summaries, and voting
public/            HTML, JavaScript, stylesheets, and guide images
requirements.txt   Python dependencies
rooms.json         Runtime room state, created automatically
```

### Security

Room passwords are stored as salted scrypt hashes. Session tokens are stored server-side as SHA-256 hashes and delivered in HttpOnly, Secure, SameSite cookies. HTTPS is recommended for public deployments.

### License

Released under the [GNU General Public License v3.0 or later](./LICENSE).
