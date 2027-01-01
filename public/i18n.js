/* FakSong — TH/EN language switcher (default: TH).
   Translates page text and provides a globe button with a menu-state indicator. */
   (function () {
    "use strict";
  
    const LS_KEY = "fs.lang";
    let LANG = "th";
    try { LANG = localStorage.getItem(LS_KEY) || "th"; } catch (_) {}
    if (LANG !== "en") LANG = "th";
  
    // ---- Dictionary: Thai to English (keys are the Thai strings used in the UI). ----
    const MAP = {
      // General.
      "ชื่อห้อง": "Room name",
      "รหัสห้อง": "Room password",
      "รหัสผ่านปัจจุบัน": "Current password",
      "รหัสผ่านใหม่": "New password",
      "เปลี่ยนรหัสผ่าน": "Change password",
      "กรอกรหัสปัจจุบัน": "Enter current password",
      "กรอกรหัสผ่านปัจจุบันก่อน": "Enter your current password first.",
      "อย่างน้อย 6 ตัวอักษร": "At least 6 characters",
      "เปลี่ยนรหัสที่ใช้เปิดจอและเข้าสู่ระบบผู้ดูแล ผู้ดูแลที่เข้าระบบอยู่จะถูกออกจากระบบ": "Change the password used for the big screen and admin sign-in. Current admins will be signed out.",
      "เปลี่ยนรหัสเข้าใช้ห้อง ผู้ดูแลที่เข้าระบบอยู่จะถูกออกจากระบบ": "Change the room password. Current admins will be signed out.",
      "กรอกรหัสผ่านใหม่ไม่เกิน 128 ตัวอักษร": "Enter a new password up to 128 characters.",
      "รหัสผ่านใหม่ต้องมี 6-128 ตัวอักษร": "The new password must be 6–128 characters.",
      "รหัสผ่านห้องใหม่ต้องมี 6-128 ตัวอักษร": "A new room password must be 6–128 characters.",
      "ห้องใหม่ใช้รหัส 6-128 ตัวอักษร · ห้องเดิมใช้รหัสปัจจุบัน": "New rooms need a 6–128 character password · existing rooms use the current password.",
      "รหัสผ่านปัจจุบันไม่ถูกต้อง": "The current password is incorrect.",
      "ลองเปลี่ยนรหัสอีกครั้งในอีกสักครู่": "Please wait a bit before trying to change the password again.",
      "กำลังเปลี่ยนรหัส…": "Changing password…",
      "เปลี่ยนรหัสห้องแล้ว": "Room password changed",
      "เปลี่ยนรหัสแล้ว ผู้ดูแลที่เข้าระบบอยู่ถูกออกแล้ว": "Password changed. All signed-in admins were logged out.",
      "เปลี่ยนรหัสห้องแล้ว คุณออกจากระบบผู้ดูแลแล้ว": "Room password changed. You have been signed out as an admin.",
      "ใช้รหัสเดียวกับตอนเปิดจอใหญ่ ไม่ใช่รหัสเชิญหรือ QR": "Use the same room password as the big screen, not the invite or QR code.",
      "รหัสห้อง (ถ้าเป็นห้องใหม่ ตั้งเองได้เลย)": "Room password (for a new room, pick your own)",
      "เข้าห้อง": "Join room",
      "เข้า": "Enter",
      "สร้าง": "Create",
      "สร้างห้อง": "Create room",
      "ตั้งชื่อห้องเพื่อเปิดจอใหญ่และจัดการคิวเพลง": "Name your room to open the big screen and manage the song queue.",
      "ตั้งชื่อให้จำง่าย ผู้ฟังจะเห็นชื่อนี้เมื่อสแกน QR เข้าห้อง": "Choose an easy-to-remember name. Listeners will see it when they scan the room QR code.",
      "จอใหญ่": "Big screen",
      "ออกห้อง": "Leave room",
      "ผู้ดูแล": "Admin",
      "ผู้ดูแลออนไลน์": "Admins online",
      "ชื่อเรียกที่แสดง (ไม่บังคับ)": "Display name (optional)",
      "เช่น แพรว": "e.g. Ploy",
      "จอใหญ่จะแจ้งชื่อและอุปกรณ์เมื่อคุณเข้าเป็นผู้ดูแล": "The big screen will show your name and device when you join as an admin.",
      "เข้าร่วมเป็นผู้ดูแล": "joined as an admin",
      "ออกจากโหมดผู้ดูแล": "left admin mode",
      "ออกจากผู้ดูแล": "Exit admin",
      "ควบคุมจอใหญ่": "Control big screen",
      "กลับหน้าแรก": "Back to home",
      "เล่น": "Play",
      "เนื้อเพลง": "Lyrics",
      "เปิดเนื้อเพลง": "Show lyrics",
      "ปิดเนื้อเพลง": "Hide lyrics",
      "เนื้อเพลงจาก": "Lyrics from",
      "เปลี่ยนแหล่งเนื้อเพลง": "Change lyrics source",
      "เลือกแหล่งเนื้อเพลง": "Choose lyrics source",
      "กำลังหาแหล่งอื่น…": "Looking for other sources…",
      "ไม่พบแหล่งอื่น": "No other sources found",
      "หาแหล่งอื่นไม่สำเร็จ": "Couldn't load other sources",
      "ลองอีกครั้ง": "Try again",
      "เปลี่ยนแหล่งเนื้อเพลงแล้ว": "Lyrics source changed",
      "กำลังหาเนื้อเพลง…": "Looking for lyrics…",
      "ไม่พบเนื้อเพลง": "No lyrics found for this track",
      "กำลังรอผลจากแหล่งที่เหลือ": "Waiting for the remaining lyric sources",
      "พบเนื้อเพลงแล้ว": "Lyrics found",
      "คัดลอก error": "Copy error details",
      "คัดลอก error แล้ว": "Error details copied",
      "คัดลอกไม่สำเร็จ": "Couldn't copy error details",
      "เหตุผล": "Reason",
      "คำค้น": "Search terms",
      "ไม่มีคำค้น": "No search terms available",
      "เซิร์ฟเวอร์ไม่ได้ส่งคำค้นกลับมา": "The server did not return the search terms",
      "เซิร์ฟเวอร์ไม่ได้ส่งข้อมูลวินิจฉัยกลับมา": "The server did not return lookup diagnostics",
      "ไม่มีรหัสวิดีโอให้ค้นหา": "This track has no video ID to search",
      "แหล่งค้นหาไม่ตอบกลับ": "None of the lyric sources responded",
      "บางแหล่งไม่ตอบกลับทันเวลา": "Some lyric sources did not respond in time",
      "บางแหล่งค้นหาไม่สำเร็จ": "Some lyric sources failed; the others had no synced match",
      "ไม่พบเนื้อเพลงที่ซิงก์กับคลิปนี้": "No synced lyrics matched this video",
      "หาเนื้อเพลงไม่สำเร็จ": "Couldn't load lyrics",
      "เปิดเนื้อเพลงแล้ว": "Lyrics on",
      "ปิดเนื้อเพลงแล้ว": "Lyrics off",
      "ปรับซิงก์เนื้อเพลงด้วย": "Adjust lyric sync with",
      "ปรับซิงก์เนื้อเพลง": "Adjust lyric sync",
      "เปิดเนื้อเพลงเพื่อปรับซิงก์": "Enable lyrics to adjust sync",
      "ปรับซิงก์เนื้อเพลงแล้ว": "Lyric sync set to",
      "หยุด": "Pause",
      "ข้าม": "Skip",
      "เพลงก่อนหน้า": "Previous track",
      "ย้อนเพลงแล้ว": "Playing previous track",
      "ย้อนเพลงได้เฉพาะจอใหญ่หรือผู้ดูแล": "Only the big screen or admins can play a previous track",
      "เพลงปัจจุบันเปลี่ยนแล้ว กรุณาลองอีกครั้ง": "The current song changed. Please try again.",
      "ยังไม่มีเพลงก่อนหน้าให้ย้อน": "There is no previous song to play",
      "เริ่มใหม่": "Restart",
      "ลดเสียง": "Volume down",
      "เพิ่มเสียง": "Volume up",
      "เต็มจอ": "Fullscreen",
      "ออกจากเต็มจอ": "Exit fullscreen",
      "เต็มคลิป": "Video fullscreen",
      "ออกจากเต็มคลิป": "Exit video fullscreen",
      "ซ่อนคิว": "Hide queue",
      "แสดงคิว": "Show queue",
      "ล้างคิว": "Clear queue",
      "ปิดห้อง": "Close room",
      "ล้างคิว": "Clear queue",
      "ยกเลิก": "Cancel",
      "ยืนยันการล้างคิว": "Confirm queue clear",
      "ยืนยันการปิดห้อง": "Confirm room closure",
      "หยุดรับเพลง": "Stop accepting songs",
      "เปิดรับเพลง": "Resume accepting songs",
      "อันดับคิว": "Queue position",
      "ผ่านเกณฑ์ดันคิว": "Promotion threshold reached",
      "โหวตดันคิว": "Promotion votes",
      "พบเพลงซ้ำ": "Duplicate song found",
      "เพลงนี้": "This song",
      "อยู่ในคิว": "is already in the queue",
      "เพิ่งเล่นไป": "was played recently",
      "ต้องการเพิ่มซ้ำหรือไม่?": "Would you like to add it anyway?",
      "เพิ่มซ้ำ": "Add anyway",
      "ยกเลิกได้อีก": "Undo available for",
      "วินาที": "seconds",
      "กู้คืนเพลง": "Restored",
      "กู้คืนคิว": "Restore queue",
      "เพลงเข้าคิวแล้ว": "songs to the queue",
      "บันทึกรูปสรุป": "Share / save image",
      "บันทึกรูปสรุปแล้ว": "Summary image saved",
      "แชร์สรุปแล้ว": "Summary shared",
      "แชร์ / บันทึกภาพ": "Share / save image",
      "สร้างรูปสรุปไม่สำเร็จ": "Couldn't create the summary image",
      "สรุปอันดับ": "Room rankings",
      "ปิดสรุปอันดับ": "Close room rankings",
      "แตะเพลงที่อยากฟังเพื่อโหวต": "Choose a song to vote for",
      "เพิ่มโดย": "Added by",
      "เสียง": "votes",
      "โหวตเพลง": "Vote for this song",
      "ยกเลิกโหวตเพลง": "Remove your vote",
      "โหวตแล้ว": "Voted",
      "โหวต": "Vote",
      "ถึงเกณฑ์": "Threshold met",
      "ยังไม่มีเพลงในคิว": "No songs in the queue",
      "เพิ่มเพลงเข้ามา แล้วกลับมาโหวตดันคิวได้เลย": "Add a song to the queue, then come back to vote for it.",
      "สถิติในห้อง": "Room stats",
      "เรื่องราวและสถิติของห้องนี้": "Stories and stats from this room",
      "สรุปอันดับจากห้องเพลงนี้": "Room summary",
      "รางวัลประจำงาน": "Event awards",
      "อันดับของห้อง": "Room rankings",
      "ยังไม่มีข้อมูลในหมวดนี้": "No data in this category yet",
      "เพลงที่ขอทั้งหมด": "Songs requested",
      "จาก": "from",
      "ประวัติที่บันทึกไว้": "Recorded history",
      "หัวใจที่ส่ง": "Hearts sent",
      "กำลังใจให้เพลงที่เล่น": "Support for the tracks played",
      "ข้อความฝากถึง": "Dedications",
      "ปฏิกิริยาทั้งหมด": "Reactions",
      "เพลงในคิวตอนนี้": "Songs in the queue",
      "มี": "with",
      "โหวตรออยู่": "votes waiting",
      "โหวตข้ามเพลงสำเร็จ": "Successful skip votes",
      "นับเฉพาะรอบที่โหวตผ่าน": "Only completed votes are counted",
      "มือปั่นคิวแห่งงาน": "Queue regular",
      "ส่งเพลงเข้าคิว": "Added songs to the queue",
      "เพลงประจำใจ": "Favorite song",
      "ได้รับหัวใจ": "Received hearts",
      "ครั้ง": "times",
      "ข้อความถึงใจ": "Heartfelt notes",
      "บรรยากาศในห้อง": "The room's spirit",
      "รอให้ผู้ร่วมงานขอเพลง": "Waiting for the first song request",
      "รอหัวใจแรกจากผู้ฟัง": "Waiting for the first heart from a listener",
      "รอข้อความแรกจากผู้ร่วมงาน": "Waiting for the first note from a guest",
      "ดีเจประจำงาน": "Event DJ",
      "คนขอเพลงมากที่สุด": "Most requests",
      "เพลงขวัญใจ": "Crowd favorite",
      "เพลงที่ได้หัวใจมากที่สุด": "Most loved track",
      "ผู้ส่งต่อความรัก": "Love spreader",
      "คนที่เพลงได้รับหัวใจจากเพลงของเขา": "Guest whose track received the most hearts",
      "เพลงที่คนเชียร์": "Most supported tracks",
      "คะแนนโหวตของเพลงที่ยังอยู่ในคิว": "Votes for tracks still in the queue",
      "ขึ้น": "Up",
      "ลง": "Down",
      "ลบ": "Delete",
      "เพิ่ม": "Add",
      "แสดง": "show",
      "ซ่อน": "hide",
  
      // Landing page.
      "สแกน QR บนจอใหญ่เพื่อเข้าห้องเพลง": "Scan the QR code on the big screen to join the room",
      "สแกน QR บนจอใหญ่เพื่อเข้าห้อง": "Scan the QR code on the big screen to join the room",
      "ให้ผู้ฟังสแกน QR บนจอเพื่อเข้าห้อง": "Ask guests to scan the QR code on the screen to join",
      "ไม่ต้องติดตั้งแอป เปิดกล้องมือถือสแกน QR บนจอแล้วเข้าผ่านเบราว์เซอร์ได้": "No app is needed. Scan the screen's QR code with your phone camera and open it in a browser.",
      "คัดลอกลิงก์เชิญ": "Copy invite link",
      "รหัสเชิญซ่อนอยู่": "invite code hidden",
      "ลิงก์เชิญสำหรับสแกน QR": "QR invite link",
      "รีรหัสเชิญ": "Regenerate invite",
      "รีรหัสเชิญ?": "Regenerate invite?",
      "ลิงก์เชิญเก่าจะใช้เข้าห้องไม่ได้ ผู้ฟังที่อยู่ในห้องแล้วจะยังใช้งานต่อได้": "The old invite will stop working for new guests. People already in the room can stay connected.",
      "รหัสเชิญเปลี่ยนแล้ว QR ใหม่จะแสดงบนจอ": "Invite refreshed. The new QR will appear on the screen.",
      "ลิงก์เชิญ": "Invite link",
      "เปลี่ยน QR สำหรับผู้ฟังที่จะเข้าห้องใหม่": "Change the QR code for new guests.",
      "QR ใหม่จะแสดงบนจอใหญ่ ผู้ฟังที่อยู่ในห้องแล้วจะยังใช้งานต่อได้": "The new QR will appear on the big screen. Current guests can stay connected.",
      "สร้างลิงก์เชิญใหม่ไม่สำเร็จ": "Couldn't create a new invite link",
      "เว็บเปิดเพลงร่วมกันผ่าน YouTube ให้ทุกคนเพิ่มเพลงเข้าคิวและโหวตจากมือถือ เหมาะสำหรับงานเลี้ยงและกิจกรรม": "A shared YouTube music room where everyone can add songs and vote from their phone — made for parties and events.",
      'หน้าใหม่ใช่ไหม? กดปุ่ม "จอใหญ่" (มุมขวาล่าง) เพื่อเริ่มห้อง': 'New here? Tap "Big screen" (bottom-right) to start a room',
  
      // Guest page.
      "วางลิงก์ YouTube หรือพิมพ์ชื่อเพลง": "Paste a YouTube link or type a song name",
      "ลิงก์จะเข้าคิวทันที": "Links go straight to the queue",
      "ชื่อเพลงจะค้นจาก YouTube ให้เลือก": "Names are searched on YouTube for you to pick",
      "เล่นตามลำดับที่เพิ่มเข้ามา": "Songs play in the order they were added",
      "จำนวนเพลงรอสูงสุดต่อคน": "Maximum waiting songs per guest",
      "เล่นเพลงแนะนำอัตโนมัติเมื่อคิวหมด": "Play recommended songs automatically when the queue is empty",
      "เล่นต่ออัตโนมัติปิดอยู่": "Automatic playback is off",
      "เพลงแนะนำถัดไป": "Recommended next",
      "กำลังหาเพลงแนะนำอัตโนมัติ…": "Finding a recommended song…",
      "ยังหาเพลงแนะนำไม่เจอ จะลองใหม่อีกครั้ง": "No recommendation found yet. We’ll try again.",
      "เพลงที่เล่นแล้ว": "Recently played",
      "ยังไม่มีประวัติเพลง": "No recently played songs",
      "ผู้ฟัง": "Guest",
      "ผู้ฟังทั้งหมด": "Total guests",
      "หน้า": "Page",
      "ก่อนหน้า": "Previous",
      "ถัดไป": "Next",
      "ผู้ฟังในห้อง": "Guests in room",
      "เตะผู้ฟังออกจากห้องได้ ผู้ฟังที่ถูกเตะต้องสแกน QR ใหม่": "Kick a guest from the room. They must scan the QR code again to rejoin.",
      "ยังไม่มีผู้ฟังออนไลน์": "No guests are online",
      "แท็บที่เปิด": "open tabs",
      "เตะออก": "Kick out",
      "เตะ": "Kick",
      "ออกจากห้อง? ต้องสแกน QR ใหม่เพื่อเข้าร่วมอีกครั้ง": "out of the room? They must scan the QR code again to rejoin.",
      "เตะผู้ฟังออก?": "Kick this guest out?",
      "เตะผู้ฟังออกแล้ว": "Guest kicked out",
      "ถูกเตะออกจากห้องแล้ว กรุณาสแกน QR ใหม่": "You were kicked from the room. Scan the QR code again to rejoin.",
      "ถูกเตะออกจากห้องแล้ว กรุณาสแกน QR ใหม่เพื่อเข้าร่วมอีกครั้ง": "You were kicked from the room. Scan the QR code again to rejoin.",
      "ใส่กลับเข้าคิว": "Add to queue",
      "เพิ่มเพลงกลับเข้าคิวแล้ว": "Added back to queue",
      "คิวของคุณเต็มแล้ว ลบเพลงที่รอก่อนเพิ่มใหม่": "Your waiting queue is full. Remove a song before adding another.",
      "ไม่พบรหัสอุปกรณ์ กรุณาโหลดหน้าใหม่แล้วลองอีกครั้ง": "Device ID not found. Reload the page and try again.",
      "จำกัดเพลงต่อคนได้ตั้งแต่ 1-10 เพลง": "Set the guest song limit from 1 to 10.",
      "ตั้งค่าห้อง": "Room settings",
      "เกณฑ์โหวตดันคิว": "Queue promotion threshold",
      "สัดส่วนของคนออนไลน์ที่ต้องเห็นด้วย": "Share of online guests who must agree",
      "เพลงรอสูงสุดต่อคน": "Waiting songs per guest",
      "จำนวนผู้เข้าร่วมสูงสุด": "Maximum guests",
      "นับผู้เข้าร่วมหน้า R ไม่รวมจอใหญ่ · 0 = ไม่จำกัด": "Counts room guests, excluding the big screen. 0 = unlimited.",
      "0 = ไม่จำกัด · ไม่รวมจอใหญ่": "0 = unlimited · excludes big screen",
      "ลดจำนวนผู้เข้าร่วม": "Decrease guest limit",
      "เพิ่มจำนวนผู้เข้าร่วม": "Increase guest limit",
      "ห้องเต็มแล้ว กรุณาลองใหม่ภายหลัง": "This room is full. Please try again later.",
      "เชื่อมต่อห้องไม่ได้ กรุณาลองใหม่": "Could not connect to the room. Please try again.",
      "จำนวนผู้เข้าร่วมต้องเป็นจำนวนเต็ม 0-1000": "Guest limit must be a whole number from 0 to 1000.",
      "คน": "people",
      "จำนวนเพลงที่แต่ละคนใส่คิวพร้อมกัน": "Songs each guest can have waiting",
      "ลดเกณฑ์โหวตทีละ 5%": "Lower vote threshold by 5%",
      "เพิ่มเกณฑ์โหวตทีละ 5%": "Raise vote threshold by 5%",
      "ลดจำนวนเพลงต่อคน": "Lower song limit per guest",
      "เพิ่มจำนวนเพลงต่อคน": "Raise song limit per guest",
      "ผู้ดูแลปิดรับเพลงชั่วคราว": "Admin stopped accepting songs temporarily",
      "วิดีโอที่จำกัดอายุจะไม่สามารถเล่นได้": "Age-restricted videos cannot be played",
      "วิดีโอนี้ถูกจำกัดอายุและเพิ่มเข้าห้องไม่ได้": "This age-restricted video cannot be added to the room",
      "ตรวจสอบข้อจำกัดอายุของวิดีโอไม่ได้ ลองใหม่อีกครั้ง": "Could not verify this video's age restriction. Please try again.",
      "ฝากข้อความขึ้นจอ": "Display a message",
      "เขียนข้อความสั้น ๆ แล้วเลือกได้ว่าจะให้ขึ้นตอนไหน": "Write a short message and choose when it appears",
      "จำนวนอักขระในข้อความ": "Message character count",
      "ชื่อเล่น": "Display name",
      "ใส่ชื่อที่อยากให้แสดง": "Name to show",
      "ตั้งชื่อ": "Set name",
      "ตั้งชื่อผู้ฟัง": "Set listener name",
      "เปลี่ยนชื่อผู้ฟัง": "Change listener name",
      "ไม่ระบุตัวตน": "Anonymous",
      "แสดงชื่อเป็น “ผู้ฟังไม่ระบุตัวตน”": "Show name as “Anonymous listener”",
      "ชื่อที่แสดงในห้อง": "Name shown in the room",
      "ชื่อนี้จะแสดงกับเพลงและข้อความของคุณ": "This name appears with your songs and messages",
      "ชื่อจะแสดงข้างเพลงและข้อความของคุณ": "Your name appears beside your songs and messages",
      "บันทึกชื่อ": "Save name",
      "ขอโดย": "Requested by",
      "ตั้งชื่อผู้ฟังก่อนเพิ่มเพลง": "Set a listener name before adding a song",
      "ข้อความ": "Message",
      "เช่น เพลงนี้ให้คนชื่อ...": "For example, dedicate this song to someone",
      "ผูกข้อความกับเพลง": "Attach the message to a song",
      "ไม่เลือกเพลงก็ส่งข้อความขึ้นจอได้": "You can display a message without choosing a song",
      "ลิงก์ YouTube หรือชื่อเพลง": "YouTube link or song title",
      "เพลงจากลิงก์ YouTube": "Song from a YouTube link",
      "เลือก": "Select",
      "เอาเพลงออก": "Remove song",
      "ให้ข้อความขึ้นเมื่อ": "Show the message",
      "วิธีเพิ่มเพลง": "How to add songs",
      "ค้นหาเพลง": "Search the song",
      "ค้นหาเพลงในแอป YouTube": "Search in the YouTube app",
      "เปิดแอป YouTube แล้วค้นหาเพลงที่ต้องการ": "Open YouTube and search for your song",
      "แตะปุ่มแชร์": "Tap the share button",
      "แตะปุ่มแชร์ใต้วิดีโอ": "Tap the share button under the video",
      "ที่หน้าวิดีโอ แตะปุ่มแชร์ (ลูกศร) ในแถวปุ่มใต้คลิป": "On the video page, tap the share button (arrow) in the row under the clip",
      "คัดลอกลิงก์": "Copy link",
      "คัดลอกลิงก์แล้ว": "Link copied",
      "คัดลอกลิงก์ไม่สำเร็จ": "Couldn't copy the link",
      "เลือกคัดลอกลิงก์ในหน้าแชร์": "Choose Copy link in the share sheet",
      'กด "คัดลอกลิงก์" แล้วกลับมาวางในช่องด้านบน แล้วกดปุ่ม เพิ่ม': 'Tap "Copy link", then paste it in the box above and hit Add',
      "หรือพิมพ์ชื่อเพลงในช่องด้านบน แล้วเลือกจากผลค้นหาก็ได้": "Or type the song name in the box above and pick from the results",
      "ไม่ต้องเปิดแอปอื่นเลย": "No need to open other apps",
      "กำลังเล่นบนจอใหญ่": "Playing on the big screen",
      "คิวถัดไป": "Up next",
      "กำลังเล่น": "Playing",
      "หยุดอยู่": "Paused",
      "ยังไม่มีจอใหญ่": "No big screen",
      "ยังไม่มีจอใหญ่ เพลงจะรออยู่ในคิว": "No big screen yet — songs will wait in the queue",
      "ยังไม่มีเพลงในตอนนี้": "No song right now",
      "คิวว่าง": "Queue is empty",
      "คิวว่าง ไม่มีเพลงให้ล้าง": "The queue is empty — there are no songs to clear",
      "เพลง": "songs",
      "ของคุณ": "yours",
      "ออนไลน์": "online",
      "สด": "LIVE",
      "กำลังค้นใน YouTube…": "Searching YouTube…",
      "ไม่เจอเพลง ลองชื่ออื่นดูนะ": "Nothing found — try another name",
  
      // Host page.
      'อุปกรณ์นี้จะเป็น "จอใหญ่" ทุกคนจะเพิ่มเพลงมาขึ้นที่นี่': "This device becomes the big screen — everyone adds songs to it",
      "เปิดห้อง": "Open room",
      "กรอกรหัสห้อง": "Enter room password",
      "เข้าสู่ระบบผู้ดูแล": "Admin sign-in",
      "ใส่รหัสห้องเพื่อจัดการคิวและควบคุมการเล่น": "Enter the room password to manage the queue and playback.",
      "เข้าสู่ระบบ": "Sign in",
      "จอใหญ่กำลังเชื่อมต่อจากอุปกรณ์อื่น": "The big screen is connected from another device.",
      "กลับไปหน้าเปิดห้องเพื่อเชื่อมต่อจอใหญ่อีกครั้ง": "Return to room setup to reconnect the big screen.",
      "กลับไปหน้าเปิดห้อง": "Return to room setup",
      "มีจอใหญ่กำลังใช้งาน": "A big screen is already active",
      "ยึดจอเพื่อย้ายการควบคุมมาที่อุปกรณ์นี้": "Take over the screen to move its controls to this device.",
      "ยึดจอใหญ่นี้": "Take over this screen",
      "ห้องใหม่ตั้งรหัสได้เอง": "Choose a password for a new room.",
      "ลิงก์เข้าห้อง": "Room link",
      "ผู้เข้าร่วมเพิ่มเพลงผ่านลิงก์นี้ได้โดยไม่ต้องใช้รหัส": "Guests can add songs using this link without a password.",
      "เปิดห้องใหม่": "Open a new room",
      "สามารถเพิ่มเพลงได้ที่": "Add songs at",
      "โดยไม่ต้องใช้รหัส": "no password needed",
      "สแกนเพื่อเพิ่มเพลง": "Scan to add songs",
      "ชื่อห้อง:": "Room:",
      "ยังไม่มีเพลง": "Nothing playing",
      "คิวว่าง": "No songs yet — let everyone add some",
      "แตะเพื่อเล่น": "Tap to play",
      "กำลังลองเล่นอีกครั้ง": "Trying to play again",
  
      // Status and notification messages.
      "น่า": "",
      "หยุดรับเพลงชั่วคราว? (คิวเดิมยังอยู่)": "Stop accepting songs temporarily? (the queue stays)",
      "ล้างคิวทั้งหมดของห้องนี้?": "Clear the entire queue of this room?",
      "ล้างคิวเพลงทั้งหมดใช่ไหม?": "Delete all queued songs?",
      "ล้างคิวทั้งหมดใช่ไหม?": "Clear the whole queue?",
      "ถูกปิดแล้ว": "is closed",
      "ถูกปิดแล้ว สร้างห้องใหม่ด้วยชื่อห้องเดิมได้เลย": "is closed — you can create a new room with the same name",
      "ถูกผู้ดูแลปิดแล้ว": "was closed by the admin",
      "ปิดแล้ว (จอใหญ่ไม่อยู่นานเกิน 5 นาที)": "closed (big screen away for more than 5 minutes)",
      "ไม่มีห้อง": "No room named",
      "ลองเช็กชื่อห้องอีกที": "check the room name again",
      "ห้อง": "Room",
      "เพิ่มเพลงแล้ว": "Song added",
      "ข้ามแล้ว": "Skipped",
      "ลบออกจากคิวแล้ว": "Removed from queue",
      "ล้างคิวแล้ว": "Queue cleared",
      "เป็นผู้ดูแลห้องนี้แล้ว": "You are now admin of this room",
      "ไม่สามารถเล่นวีดีโอได้": "This video can't be played",
      "สิทธิ์ผู้ดูแลหมดอายุ": "Admin access expired",
      "หยุดรับเพลงแล้ว": "Stopped accepting songs",
      "เปิดรับเพลงแล้ว": "Now accepting songs",
      "ห้องปิดรับเพลงชั่วคราว": "Room is not accepting songs right now",
      "ปิดห้องแล้ว": "Room closed",
      "เกิดข้อผิดพลาด": "Something went wrong",
      "ลองอีกครั้งในอีกสักครู่": "Try again in a moment",
      "ห้องถูกปิดแล้ว": "Room is closed",
      "ห้องนี้ถูกปิดแล้ว": "This room is closed",
      "ห้องนี้หมดอายุแล้ว เปิดห้องใหม่ด้วยชื่อเดิมได้เลย": "This room has expired. Open a new room with the same name",
      "หมดอายุหรือถูกปิดแล้ว กำลังกลับไปเมนูหลัก": "has expired or was closed. Returning to the main menu",
      "เปิดห้องแล้ว อย่าลืมรหัสห้องที่ตั้งไว้นะ": "Room opened — remember the password you set",
      "เริ่มใหม่ตั้งแต่ต้น": "Restarted from the beginning",
      "ความดัง": "Volume",
      "กด Esc หรือ F11 เพื่อออกจากเต็มจอ": "Press Esc or F11 to exit fullscreen",
      "โหลดตัวเล่น YouTube ไม่สำเร็จ": "Failed to load the YouTube player",
      "ใช้ตัวเล่นแบบง่าย ควบคุมด้วยปุ่มของ YouTube เอง": "Basic player mode — use YouTube's own controls",
      "เคล็ดลับ: ใช้ HTTPS เพื่อให้เล่นอัตโนมัติลื่น ๆ": "Tip: use HTTPS for smooth autoplay",
  
      // Server messages.
      "ไม่พบห้องชื่อนี้": "Room not found",
      "มีคนแย่งจอไป": "Someone took over the big screen",
      "ตกลง": "OK",
      "ออกจากโหมดผู้ดูแลแล้ว": "Exited admin mode",
      "รหัสห้องไม่ถูกต้อง": "Wrong room password",
      "ห้องนี้มีจอใหญ่อยู่แล้ว": "This room already has a big screen",
      "ห้องนี้มีจอใหญ่อยู่แล้ว จะให้เครื่องนี้ยึดจอแทนไหม?": "This room already has a big screen — take it over with this device?",
      "ยึดจอใหญ่ของห้องนี้แทน": "Take over this room's big screen",
      "ใส่ชื่อห้องก่อน": "Enter a room name first",
      "ใส่รหัสห้องก่อน (ถ้าเป็นห้องใหม่ ตั้งเองได้เลย)": "Enter the room password first (for a new room, pick your own)",
      "ยึดห้องไม่สำเร็จ": "Could not claim the room",
      "เซสชันหมดอายุ  ใส่รหัสห้องอีกครั้ง": "Session expired  enter the room password again",
      "ชื่อห้องใช้ได้ 1-40 ตัวอักษร ห้ามมีอักขระพัง URL เช่น / ? # % & = + : ; \" < > | และห้ามเป็นจุดล้วน":
        "Room name: 1–40 characters, no URL-breaking characters like / ? # % & = + : ; \" < > | and not dots only",
      "ต้องตั้งรหัสผ่าน": "You must set a password",
      "คิวเต็มแล้ว": "Queue is full",
      "ไม่รู้จักลิงก์ YouTube นี้": "Unrecognized YouTube link",
      "ไม่มีเพลงให้เพิ่ม": "Nothing to add",
      "เฉพาะจอใหญ่หรือผู้ดูแลเท่านั้น": "Big screen or admin only",
      "ไม่พบเพลงนี้ในคิว": "Song not in queue",
      "ลบได้เฉพาะเพลงของตัวเองเท่านั้น": "You can only delete your own songs",
      "ยังไม่มีเพลงกำลังเล่นอยู่": "Nothing is playing",
      "เพลงนั้นไม่ได้กำลังเล่น": "That song is not playing",
      "ข้ามได้เฉพาะเจ้าของเพลง จอใหญ่ หรือผู้ดูแลเท่านั้น": "Only the song owner, big screen, or admin can skip",
      "ไม่รู้จักคำสั่งนี้": "Unknown command",
      "โทเคนผู้ดูแลไม่ถูกต้อง": "Invalid admin token",
      "ไม่ใช่จอใหญ่ของห้องนี้": "Not the big screen of this room",
    };
  
    function t(s) {
      if (LANG === "th" || typeof s !== "string") return s;
      return Object.prototype.hasOwnProperty.call(MAP, s) ? MAP[s] : s;
    }
  
    function translateTree(root) {
      if (!root) return;
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
      const nodes = [];
      while (walker.nextNode()) nodes.push(walker.currentNode);
      for (const n of nodes) {
        const parent = n.parentElement;
        if (!parent) continue;
        const tag = parent.tagName;
        if (tag === "SCRIPT" || tag === "STYLE") continue;
        const val = n.nodeValue;
        if (!val || !val.trim()) continue;
        const lead = val.match(/^\s*/)[0];
        const trail = val.match(/\s*$/)[0];
        const core = val.trim();
        const mapped = t(core);
        if (mapped !== core) n.nodeValue = lead + mapped + trail;
      }
      root.querySelectorAll ? root.querySelectorAll("input[placeholder], textarea[placeholder]").forEach((el) => {
        const orig = el.dataset.ph || el.placeholder;
        el.dataset.ph = orig;
        el.placeholder = t(orig);
      }) : null;
    }
  
    function translatePage() {
      if (LANG !== "en") return;   // Thai is the source text; skip DOM traversal to keep updates fast.
      translateTree(document.body || document.documentElement);
      if (document.title) {
        if (!window.__origTitle) window.__origTitle = document.title;
        document.title = LANG === "en" ? t(window.__origTitle) : window.__origTitle;
      }
    }
  
    // ---- Language button: globe, current language, and menu-state indicator. ----
    function injectSwitcher() {
      if (document.getElementById("langSw")) return;
      const wrap = document.createElement("div");
      wrap.className = "langsw";
      wrap.id = "langSw";
      wrap.innerHTML =
        '<button class="langbtn" type="button" id="langBtn">' +
        '<svg class="ic" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17"/><path d="M12 3.5c2.3 2.4 3.5 5.3 3.5 8.5S14.3 18.1 12 20.5c-2.3-2.4-3.5-5.3-3.5-8.5S9.7 5.9 12 3.5z"/></svg>' +
        '<span class="lang-code" id="langCurrent">' + (LANG === "en" ? "EN" : "TH") + '</span>' +
        '<svg class="ic chev" viewBox="0 0 24 24"><path d="M6 9.5l6 6 6-6"/></svg>' +
        "</button>" +
        '<div class="langmenu hidden ui-popup-surface" id="langMenu" role="menu" aria-label="เลือกภาษา">' +
        '<button type="button" role="menuitemradio" data-lang="th">ไทย' + "</button>" +
        '<button type="button" role="menuitemradio" data-lang="en">English' + "</button>" +
        "</div>";
      // Place the button in the guest-page header slot; otherwise keep it in the top-right corner.
      const slot = document.getElementById("langSlot");
      if (slot) {
        wrap.classList.add("inline");
        slot.appendChild(wrap);
      } else {
        document.body.appendChild(wrap);
      }
  
      const menu = document.getElementById("langMenu");
      const btn = document.getElementById("langBtn");
      const setMenu = (open) => {
        if (window.FakUI) window.FakUI.setOpen(menu, open);
        else menu.classList.toggle("hidden", !open);
        wrap.classList.toggle("open", open);
        btn.setAttribute("aria-expanded", String(open));
      };
      btn.setAttribute("aria-haspopup", "menu");
      btn.setAttribute("aria-label", t("เลือกภาษา"));
      btn.title = t("เลือกภาษา");
      btn.setAttribute("aria-expanded", "false");
      menu.querySelectorAll("[data-lang]").forEach((item) => {
        const selected = item.dataset.lang === LANG;
        item.classList.toggle("on", selected);
        item.setAttribute("aria-checked", String(selected));
      });
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        setMenu(menu.classList.contains("hidden"));
      });
      menu.addEventListener("click", (e) => {
        const b = e.target.closest("button[data-lang]");
        if (!b) return;
        try { localStorage.setItem(LS_KEY, b.dataset.lang); } catch (_) {}
        location.reload();
      });
      document.addEventListener("click", (e) => {
        if (!wrap.contains(e.target)) {
          setMenu(false);
        }
      });
    }
  
    document.documentElement.lang = LANG === "en" ? "en" : "th";
  
    function start() {
      injectSwitcher();
      translatePage();
    }
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", start);
    } else {
      start();
    }
  
    window.FSLang = LANG;
    window.t = t;
    window.translatePage = translatePage;
  })();
