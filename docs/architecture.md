# ภาพรวมระบบ

เอกสารนี้อธิบายว่าโค้ด FakSong แบ่งส่วนอย่างไร ห้องเก็บสถานะที่ไหน และหน้าจอรับการเปลี่ยนแปลงแบบสดอย่างไร

## ส่วนประกอบ

| ไฟล์/โฟลเดอร์ | หน้าที่ |
| --- | --- |
| `server.py` | สร้างห้อง จัดการสถานะและคิว เก็บข้อมูลห้อง จัดการ presence และเริ่ม HTTP server |
| `http_handler.py` | เสิร์ฟหน้าเว็บ ตรวจสิทธิ์ รับ API requests และเปิด SSE stream |
| `youtube_service.py` | ค้นหา YouTube แปลงลิงก์เป็น video ID อ่าน metadata และตรวจสถานะจำกัดอายุ |
| `autoplay_service.py` | หาเพลงแนะนำต่อ จัดการเพลงสำรอง กันเพลงหรือศิลปินที่เพิ่งเล่น และ retry เมื่อค้นหาไม่สำเร็จ |
| `lyrics_service.py` | หาและตรวจจับคู่เนื้อเพลงแบบซิงก์ รวมถึงแปลง LRC/TTML และเก็บ cache ในหน่วยความจำ |
| `fak.py` | ข้อความฝากถึงจอ ปฏิกิริยา emoji การโหวตเพลงและสรุปกิจกรรม |
| `public/host.html`, `public/host.js` | หน้าจอหลักสำหรับเปิดห้อง เล่นเพลง แสดงคิว และตั้งค่าห้อง |
| `public/guest.html`, `public/guest.js` | หน้าผู้ฟังสำหรับขอเพลง โหวต ส่งข้อความ และเข้าหน้าควบคุมของผู้ดูแล |
| `public/style.css`, `public/i18n.js` | รูปแบบหน้าจอและข้อความภาษา |
| `docs/` | คู่มือระบบและรายละเอียดการเชื่อมต่อกับแหล่งเนื้อเพลง |

## เส้นทางข้อมูล

1. หน้าจอ host สร้างหรือเปิดห้องผ่าน `/fs/host/claim` และได้รับ session token สำหรับจอหลัก
2. จอหลักแสดง QR ซึ่งบรรจุลิงก์คำเชิญของห้อง ผู้ฟังสแกนแล้ว server ตั้ง invite cookie ให้ จากนั้น redirect ไป URL ห้องที่ไม่มี secret ต่อท้าย
3. หน้าผู้ฟังและ host เปิด `/fs/events` เพื่อรับ state snapshots ผ่าน Server-Sent Events (SSE)
4. การกระทำ เช่น ขอเพลง โหวต เปลี่ยนการตั้งค่า หรือควบคุมการเล่น จะส่ง API request กลับ server
5. Server เปลี่ยนสถานะในห้อง เพิ่ม sequence number แล้วส่ง snapshot ใหม่ให้ SSE clients

SSE เป็นช่องทาง server-to-browser สำหรับแจ้งสถานะ ส่วนคำสั่งจาก browser ไป server ใช้ HTTP requests ไม่ใช่ WebSocket

## กลุ่ม API หลัก

| กลุ่ม | ตัวอย่าง | หน้าที่ |
| --- | --- | --- |
| ห้องและสด | `GET /fs/room`, `GET /fs/events` | อ่านสถานะห้องและรับ event stream |
| ค้นเพลง | `GET /fs/search` | ค้นหาวิดีโอ YouTube สำหรับเลือกเข้าคิว |
| คิว | `POST /fs/add`, `/fs/remove`, `/fs/skip`, `/fs/previous` | เพิ่มเพลง ลบเพลง และเปลี่ยนเพลงปัจจุบัน |
| ควบคุม host | `POST /fs/host/claim`, `/fs/host/cmd`, `/fs/host/settings` | เปิดจอหลัก ส่งคำสั่งเล่น และเปลี่ยนค่าห้อง |
| ความปลอดภัยห้อง | `POST /fs/host/password`, `/fs/host/rotate-invite`, `/fs/host/kick-guest` | เปลี่ยนรหัสห้อง/QR และเตะอุปกรณ์ |
| ผู้ดูแล | `POST /fs/admin/login`, `/fs/admin/logout`, `/fs/admin/close` | เข้าหรือออกจากสิทธิ์ผู้ดูแล และปิดห้อง |
| เนื้อเพลง | `GET /fs/lyrics`, `POST /fs/host/lyrics-options` | โหลดเนื้อเพลงและเลือกแหล่งที่จะแสดง |
| กิจกรรมผู้ฟัง | `/fs/fak/*` | ข้อความ reaction สรุป และคะแนนโหวต |

API ตรวจ room access และ role ตาม action อย่าเรียก route สำหรับ host/admin โดยไม่มี token ที่ถูกต้อง

## สถานะห้อง

ข้อมูลในห้องรวมถึงเพลงปัจจุบัน คิว ประวัติ ค่าการเล่น และการตั้งค่า ตัวอย่างสถานะที่ส่งไปยัง clients ได้แก่:

- `now`, `queue`, `played` และ `playback` สำหรับเพลงและคิว
- `guests`, `adminsOnline`, `guestList` สำหรับผู้เข้าร่วมที่ server เห็นว่าออนไลน์
- `votePercent`, `songLimit`, `guestLimit`, `accepting` และ `autoplayEnabled`
- `displaySettings`, `displayRevision`, `cmd` และ `cmdHistory` สำหรับการแสดงผลและคำสั่งจากผู้ดูแล
- `autoStatus`, `autoNext` สำหรับการค้นหาเพลงแนะนำ

การนับผู้ฟังแยกจากผู้ดูแล และรวมหลายแท็บของอุปกรณ์เดียวกันเป็นคนเดียว การเชื่อมต่อที่ขาดจะยังอยู่ในช่วง grace/stale ก่อนถูกนับออก เพื่อไม่ให้ reload ทำให้จำนวนเด้งทันที

## การเล่นและคำสั่ง

จอ host เป็นผู้เล่นเพลงและรายงานตำแหน่งการเล่นกลับ server เป็นระยะ Server เก็บคำสั่งล่าสุดพร้อม sequence/revision เพื่อให้หน้าจอ host ใช้คำสั่งตามลำดับ เช่น play/pause, seek, volume, fullscreen และคำสั่งปรับซิงก์เนื้อเพลง

เมื่อจอ host หยุดส่ง heartbeat เกินเวลาที่กำหนด ห้องจะถูกปิดโดย cleanup worker ห้องที่ปิดแล้วจะถูกล้างออกภายหลัง

## การจัดเก็บข้อมูล

- สถานะห้องถูก serialize เป็น JSON แล้วเข้ารหัสและตรวจสอบความถูกต้องด้วย Fernet ก่อนเขียนลง `rooms.json`
- การเขียนไฟล์ถูก debounce โดยประมาณ 5 วินาทีเพื่อรวมการเปลี่ยนแปลงที่เกิดติดกัน
- presence ของ guest/admin, page sessions และ member sessions เป็นข้อมูลชั่วคราว ไม่ถูกกู้คืนหลัง process restart
- cache ของ YouTube, อายุวิดีโอ, lyrics และ autoplay อยู่ในหน่วยความจำ
- ระบบนี้ใช้ state และ locks ใน process เดียว จึงไม่ควรรันหลาย instance ที่ไม่มี storage/coordination ร่วมกัน เพราะแต่ละ instance จะเห็นห้องและ presence คนละชุด

อ่านรายละเอียดคำเชิญและการเข้ารหัสใน [ห้องและความปลอดภัย](rooms-and-security.md) และวิธีเก็บไฟล์บน host ใน [ติดตั้งและดูแลระบบ](operations.md)
