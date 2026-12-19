import json
import time
import unittest
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from http.server import ThreadingHTTPServer
from unittest.mock import patch

import server


class QuietHandler(server.Handler):
    def log_message(self, format, *args):
        pass


class GuestLimitTests(unittest.TestCase):
    def test_stream_does_not_keep_a_disconnected_browser_online(self):
        room = server.new_room("test", {})
        self.assertTrue(server.touch_guest(room, "session", "page"))
        last_seen = room["seen"]["session"]
        self.assertTrue(server.touch_guest(room, "session", "page", refresh_only=True, update_seen=False))
        self.assertEqual(room["seen"]["session"], last_seen)
        room["seen"]["session"] = time.time() - server.GUEST_STALE - 1
        seq = room["seq"]
        self.assertEqual(server.guests_online(room), 0)
        self.assertGreater(room["seq"], seq)
        self.assertFalse(server.touch_guest(room, "session", "page", refresh_only=True, update_seen=False))

    def test_leave_and_reload_do_not_remove_new_page(self):
        room = server.new_room("test", {})
        room["guest_limit"] = 1
        self.assertTrue(server.touch_guest(room, "session", "old"))
        with patch.object(server, "bump"):
            server.leave_guest(room, "session", "old", delay=0.05)
            self.assertFalse(server.touch_guest(room, "session", "old", refresh_only=True))
            self.assertTrue(server.touch_guest(room, "session", "new"))
            server.leave_guest(room, "session", "old", delay=0.01)
            time.sleep(0.1)
            self.assertEqual(server.guests_online(room), 1)
            self.assertFalse(server.touch_guest(room, "session", "old", refresh_only=True))
            server.leave_guest(room, "session", "new", delay=0.02)
            time.sleep(0.1)
            self.assertEqual(server.guests_online(room), 0)
            self.assertTrue(server.touch_guest(room, "other", "page"))

    def test_admission_and_expiration(self):
        room = server.new_room("test", {})
        room["guest_limit"] = 2
        self.assertTrue(server.touch_guest(room, "a"))
        self.assertTrue(server.touch_guest(room, "b"))
        self.assertFalse(server.touch_guest(room, "c"))
        room["guest_limit"] = 1
        self.assertTrue(server.touch_guest(room, "a"))
        self.assertTrue(server.touch_guest(room, "b"))
        room["seen"]["a"] = time.time() - server.GUEST_STALE - 1
        room["seen"]["b"] = time.time() - server.GUEST_STALE - 1
        self.assertTrue(server.touch_guest(room, "c"))
        self.assertEqual(server.guests_online(room), 1)
        room["guest_limit"] = 0
        self.assertTrue(server.touch_guest(room, "d"))

    def test_concurrent_admission(self):
        room = server.new_room("test", {})
        room["guest_limit"] = 3
        with ThreadPoolExecutor(max_workers=12) as pool:
            admitted = list(pool.map(lambda i: server.touch_guest(room, str(i)), range(30)))
        self.assertEqual(sum(admitted), 3)
        self.assertEqual(server.guests_online(room), 3)

    def test_room_creation_and_settings_api(self):
        with patch.dict(server.ROOMS, clear=True), patch.object(server, "schedule_save"), \
             patch.object(server, "rate_limited", return_value=False):
            http = ThreadingHTTPServer(("127.0.0.1", 0), QuietHandler)
            import threading
            thread = threading.Thread(target=http.serve_forever, daemon=True)
            thread.start()
            base = f"http://127.0.0.1:{http.server_port}"

            def request(path, body=None):
                data = json.dumps(body).encode() if body is not None else None
                req = urllib.request.Request(base + path, data=data, headers={"Content-Type": "application/json"})
                try:
                    with urllib.request.urlopen(req, timeout=5) as response:
                        return response.status, json.load(response)
                except urllib.error.HTTPError as error:
                    return error.code, json.load(error)

            try:
                status, _ = request("/fs/host/claim", {"room": "limit", "password": "secret", "guestLimit": -1})
                self.assertEqual(status, 400)
                self.assertIsNone(server.get_room("limit"))
                status, claim = request("/fs/host/claim", {"room": "limit", "password": "secret", "guestLimit": 1})
                self.assertEqual(status, 200)
                self.assertEqual(claim["guestLimit"], 1)
                # Two tabs can share the same device ID and still occupy separate slots.
                self.assertEqual(request("/fs/room?room=limit&clientId=device&sessionId=a")[0], 200)
                status, error = request("/fs/room?room=limit&clientId=device&sessionId=b")
                self.assertEqual((status, error["code"]), (409, "room_full"))
                # Reloading either tab must preserve its admission result.
                self.assertEqual(request("/fs/room?room=limit&clientId=device&sessionId=b")[0], 409)
                self.assertEqual(request("/fs/events?role=guest&room=limit&clientId=device&sessionId=b")[0], 409)
                self.assertEqual(request("/fs/add", {"room": "limit", "clientId": "device", "sessionId": "b"})[0], 409)
                self.assertEqual(request("/fs/room?room=limit&clientId=device&sessionId=a")[0], 200)
                self.assertEqual(request("/fs/host/settings", {"room": "limit", "guestLimit": 2})[0], 403)
                status, state = request("/fs/host/settings", {"room": "limit", "token": claim["token"], "guestLimit": 2})
                self.assertEqual((status, state["guestLimit"]), (200, 2))
                self.assertEqual(request("/fs/room?room=limit&clientId=b")[0], 200)
                status, _ = request("/fs/host/settings", {"room": "limit", "token": claim["token"], "guestLimit": True})
                self.assertEqual(status, 400)
                status, state = request("/fs/host/settings", {"room": "limit", "token": claim["token"], "guestLimit": 0})
                self.assertEqual((status, state["guestLimit"]), (200, 0))
                self.assertEqual(request("/fs/room?room=limit&clientId=c")[0], 200)
            finally:
                http.shutdown()
                http.server_close()
                thread.join(timeout=5)


if __name__ == "__main__":
    unittest.main()
