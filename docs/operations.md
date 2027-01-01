# ติดตั้งและดูแลระบบ

## รันในเครื่อง

ต้องใช้ Python 3.10 ขึ้นไป

```powershell
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python server.py
```

เปิด `http://localhost:8080` แล้วไป `/host/<ชื่อห้อง>` เพื่อเปิดจอ host

บน macOS หรือ Linux ให้เปิด virtual environment ด้วย `source .venv/bin/activate` แล้วใช้คำสั่ง pip และ `python server.py` เหมือนกัน

## Environment variables

| ตัวแปร | จำเป็นไหม | ค่าเริ่มต้น/ที่มา | ใช้ทำอะไร |
| --- | --- | --- | --- |
| `PORT` | ให้ host กำหนด หรือไม่ก็ได้ | `8080` | พอร์ตที่ server รับฟัง มีลำดับก่อน `FAKSONG_PORT` |
| `FAKSONG_PORT` | ไม่จำเป็น | `8080` | พอร์ตสำรองสำหรับรันในเครื่อง |
| `FAKSONG_HOST` | ไม่จำเป็น | `0.0.0.0` | network interface ที่ bind |
| `FAKSONG_PUBLIC_URL` | บาง deployment ควรกำหนด | ใช้ `RENDER_EXTERNAL_URL` หรือ host จาก request ถ้าไม่กำหนด | origin สำหรับลิงก์คำเชิญและ QR ตั้งเป็น URL จริงของบริการโดยไม่ใส่ path ต่อท้าย |
| `FAKSONG_BASE` | ใช้เมื่อมี reverse proxy ติดตั้งใต้ path | ว่าง | prefix เช่น `/music` |
| `FAKSONG_ROOMS_FILE` | ไม่จำเป็น | `rooms.json` ข้าง `server.py` | path ของไฟล์ข้อมูลห้องที่เข้ารหัส |
| `FAKSONG_STATE_DIR` | ไม่จำเป็น | `~/.faksong` | โฟลเดอร์เก็บ `rooms.key` เมื่อไม่ได้กำหนด key ผ่าน environment |
| `FAKSONG_ENCRYPTION_KEY` | แนะนำให้กำหนดบน host ที่มี persistent storage | ไม่มี | Fernet key แบบ URL-safe ที่คงเดิมทุกครั้งที่ restart |
| `FAKSONG_YOUTUBE_API_KEY` | ไม่จำเป็น | ไม่มี | YouTube Data API key เสริมสำหรับตรวจข้อจำกัดอายุวิดีโอ; ถ้าไม่มีระบบลองตรวจจากหน้า YouTube |
| `RENDER_EXTERNAL_URL` | Render ตั้งให้ | จาก Render | URL สำรองที่ FakSong ใช้เมื่อไม่ได้กำหนด `FAKSONG_PUBLIC_URL` |

สร้าง Fernet key ได้ด้วยคำสั่งนี้ แล้วบันทึกผลไว้ใน secret/environment variable ของ host:

```powershell
python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
```

สร้าง key ครั้งเดียวแล้วใช้ค่าเดิมต่อเนื่อง อย่าสร้างค่าใหม่ทุก deploy

## Deploy บน Render

สร้าง Web Service จาก repository แล้วตั้ง:

| ช่อง | ค่า |
| --- | --- |
| Build Command | `pip install -r requirements.txt` |
| Start Command | `python server.py` |
| Root Directory | เว้นว่างเมื่อ `server.py` อยู่ root ของ repo |
| Environment | ใส่ `FAKSONG_PUBLIC_URL` ถ้าต้องการกำหนด origin เอง; เพิ่ม `FAKSONG_ENCRYPTION_KEY` และ path ไฟล์บน persistent disk เมื่อต้องการเก็บข้อมูลถาวร |

ถ้าใช้ persistent disk ให้ตั้งทั้ง `FAKSONG_ROOMS_FILE` และ `FAKSONG_STATE_DIR` ให้อยู่บน disk เดียวกัน หรือใช้ `FAKSONG_ENCRYPTION_KEY` ที่เก็บเป็น secret ถาวร

## ตรวจสอบการทำงาน

- `GET /fs/health` ตอบสถานะ process และจำนวนห้องที่อยู่ใน memory
- ตรวจ log ของ server เมื่อค้น YouTube, autoplay หรือ lyrics ไม่สำเร็จ
- ตรวจว่า `FAKSONG_PUBLIC_URL` เป็น HTTPS origin ที่เปิดได้จริง และ QR ชี้ไป host/path ที่ถูกต้อง
- ตรวจว่า Render รัน process เดียว หากเปิดหลาย instance จำนวนออนไลน์และข้อมูลห้องอาจแยกกัน

## แก้ปัญหาที่พบบ่อย

| อาการ | จุดตรวจ |
| --- | --- |
| เปิด `/r/<ห้อง>` แล้วให้สแกน QR | เป็นพฤติกรรมตั้งใจ URL ชื่อห้องอย่างเดียวไม่ใช่คำเชิญ ให้สแกน QR ล่าสุด |
| QR เปิดเว็บผิด host หรือเปิดไม่ได้ | ตรวจ `FAKSONG_PUBLIC_URL`, `RENDER_EXTERNAL_URL`, HTTPS และ `FAKSONG_BASE` |
| ห้องหายหลัง restart/deploy | ตรวจว่าใช้ persistent disk หรือไม่ และไฟล์ห้อง/key อยู่บน disk นั้นทั้งคู่ |
| เปิด server แล้วถอดรหัสห้องไม่ได้ | คืน `FAKSONG_ENCRYPTION_KEY` หรือ `rooms.key` ตัวเดิม ห้ามสร้าง key ทดแทนสำหรับไฟล์เก่า |
| ผู้ดูแลเข้าไม่ได้หลังเปลี่ยนรหัสห้อง | session ผู้ดูแลเดิมถูกเพิกถอน ให้ล็อกอินใหม่ด้วยรหัสใหม่ |
| เพิ่มลิงก์แล้วได้ `503` จาก `/fs/add` | ตรวจ `code` ใน JSON response; `age_check_unavailable` หมายถึงตรวจข้อจำกัดอายุของวิดีโอไม่ได้ และวิดีโอนั้นยังไม่ผ่านการค้นหาล่าสุด ลองค้นหาชื่อเพลงในหน้าเว็บแล้วเลือกผล หรือเช็กการเชื่อมต่อ YouTube จาก host |
| จำนวนออนไลน์ไม่ตรงกันระหว่างหลาย instance | ใช้ process เดียวในปัจจุบัน หรือเพิ่ม shared storage/presence/event coordination ก่อน scale หลาย instance |
| ค้นเนื้อเพลงไม่เจอ | แหล่ง lyrics อาจไม่มีผลแบบซิงก์หรือ API อาจล้มเหลว ดูข้อความวินิจฉัยและ [คู่มือแหล่งเนื้อเพลง](lyrics-providers.md) |
| เพลงแนะนำขึ้น unavailable | การค้นหาแหล่งภายนอกไม่สำเร็จ ระบบจะ retry; ตรวจ log `[autoplay]` และการเชื่อมต่อ outbound ของ host |

## ขอบเขตของ deployment ปัจจุบัน

FakSong ใช้ HTTP server ในตัว, room state ใน memory และไฟล์เข้ารหัสสำหรับ persistence ไม่มีฐานข้อมูลกลางหรือ distributed event bus ใน repository นี้ จึงเหมาะกับการรันเป็น process เดียว การทำงานหลาย instance ต้องออกแบบ shared state และ session management เพิ่มเติมก่อน
