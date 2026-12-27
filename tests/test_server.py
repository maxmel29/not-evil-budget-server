"""Server tests with invented data. Run: python3 -m unittest discover tests"""
import datetime
import gzip
import http.client
import json
import os
import re
import signal
import socket
import struct
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import server  # noqa: E402

ENTRY = {"date": "2027-01-05", "amount": 12.5, "category": "other", "what": "Shop", "created": 1}


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class Http(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.port = free_port()
        env = {**os.environ, "BUDGET_DATA": self.tmp.name, "BUDGET_PORT": str(self.port), "BUDGET_HOST": "127.0.0.1"}
        self.log = open(Path(self.tmp.name) / "log.txt", "w+")  # noqa: SIM115
        self.proc = subprocess.Popen([sys.executable, str(ROOT / "server.py")], env=env, stderr=self.log)
        self.cookie = ""
        for _ in range(100):
            try:
                if self.call("GET", "/healthz")[0] == 200:
                    break
            except OSError:
                time.sleep(0.05)

    def tearDown(self):
        self.proc.kill()
        self.proc.wait()
        self.log.close()
        self.tmp.cleanup()

    def call(self, method, path, body=None, headers=None):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        raw = body if isinstance(body, (bytes, type(None))) else json.dumps(body).encode()
        c.request(method, path, raw, {"X-Budget-App": "1", "Cookie": self.cookie, **(headers or {})})
        r = c.getresponse()
        data = r.read()
        c.close()
        return r.status, data, r.headers

    def sign_in(self):
        status, _, headers = self.call("POST", "/api/setup", {"password": "test-password"})
        self.assertEqual(status, 200)
        self.cookie = headers["Set-Cookie"].split(";")[0]

    def docs(self):
        return json.loads(self.call("GET", "/api/data")[1])["docs"]

    def test_everything_needs_sign_in(self):
        for method, path in (("GET", "/api/data"), ("PUT", "/api/doc/settings"), ("PATCH", "/api/doc/settings"),
                             ("DELETE", "/api/doc/settings"), ("POST", "/api/data"), ("DELETE", "/api/data"), ("POST", "/api/logout")):
            self.assertEqual(self.call(method, path, None if method in ("GET", "DELETE") else {})[0], 401, path)

    def test_cookie_and_headers(self):
        self.sign_in()
        _, _, h = self.call("POST", "/api/login", {"password": "test-password"}, {"X-Forwarded-Proto": "https"})
        for flag in ("HttpOnly", "SameSite=Lax", "Secure"):
            self.assertIn(flag, h["Set-Cookie"])
        self.assertEqual(h["X-Frame-Options"], "DENY")
        self.assertIn("frame-ancestors 'none'", h["Content-Security-Policy"])
        self.assertNotIn("Access-Control-Allow-Origin", h)

    def test_settings_of_two_devices_are_merged(self):
        self.sign_in()
        self.assertEqual(self.call("PATCH", "/api/doc/settings", {"currency": "CHF", "goal": {"months": 6}})[0], 200)
        self.call("PATCH", "/api/doc/settings", {"lang": "fr", "goal": None})
        self.assertEqual(self.docs()["settings"], {"currency": "CHF", "lang": "fr"})

    def test_bad_values_are_refused(self):
        self.sign_in()
        path = "/api/doc/lists/expenses/x1"
        for bad in (b'{"amount":NaN}', b'{"amount":1e999}', b'{"what":"\\ud800"}', b"[" * 100000, b"[]", {"amount": 1},
                    {**ENTRY, "amount": "1"}, {**ENTRY, "amount": True}, {**ENTRY, "date": 5}, {**ENTRY, "category": None}):
            self.assertEqual(self.call("PUT", path, bad)[0], 400, str(bad)[:60])
        self.assertEqual(self.call("PUT", "/api/doc/settings", b'{"budgets":{"other":NaN}}')[0], 400)
        self.assertEqual(self.call("PUT", "/api/doc/lists/fixed/x1", {"name": "Rent", "amount": 1, "every": 0})[0], 400)
        self.assertEqual(self.call("PUT", "/api/doc/lists/other/x1", ENTRY)[0], 400)
        for change in ({"day": "<b>"}, {"day": 32}, {"cancelBy": 5}):
            self.assertEqual(self.call("PUT", "/api/doc/lists/fixed/x1", {"name": "Rent", "amount": 1, "every": 1, **change})[0], 400)
        for key, values in json.loads((ROOT / "tests" / "broken-settings.json").read_text()).items():
            for value in values:
                self.assertEqual(self.call("PATCH", "/api/doc/settings", {key: value})[0], 400, f"{key}: {value}")
        self.assertEqual(self.docs(), {})

    def test_device_learns_about_a_failed_backup_without_a_new_entry(self):
        self.sign_in()
        rev = json.loads(self.call("GET", "/api/data")[1])["rev"]
        self.assertEqual(self.call("GET", f"/api/data?rev={rev}&backupFailed=false")[0], 204)
        status, body, _ = self.call("GET", f"/api/data?rev={rev}&backupFailed=true")
        self.assertEqual((status, json.loads(body)["backupFailed"]), (200, False))

    def test_many_at_once_or_nothing(self):
        self.sign_in()
        one, two = "lists/expenses/x1", "lists/expenses/x2"
        self.assertEqual(self.call("POST", "/api/data", {one: ENTRY, two: {}})[0], 400)
        self.assertEqual(self.docs(), {})
        self.assertEqual(self.call("POST", "/api/data", {one: ENTRY, two: ENTRY})[0], 200)
        self.call("POST", "/api/data", {one: None})
        self.assertEqual(self.docs(), {two: ENTRY})
        self.call("DELETE", "/api/data")
        self.assertEqual(self.docs(), {})

    def test_many_open_connections_do_not_block(self):
        idle = [socket.create_connection(("127.0.0.1", self.port)) for _ in range(200)]
        self.assertEqual(self.call("GET", "/healthz")[0], 200)
        status = Path(f"/proc/{self.proc.pid}/status")
        if status.exists():
            self.assertLess(int(re.search(r"Threads:\t(\d+)", status.read_text())[1]), 80)
        for s in idle:
            s.close()

    def test_lost_connection_is_no_error_in_the_log(self):
        with socket.create_connection(("127.0.0.1", self.port)) as s:
            s.setsockopt(socket.SOL_SOCKET, socket.SO_LINGER, struct.pack("ii", 1, 0))
            s.sendall(b"GET /healthz HTTP/1.1\r\nHost: a\r\n\r\n" * 200)
        time.sleep(0.3)
        self.log.seek(0)
        self.assertNotIn("Traceback", self.log.read())

    def test_no_second_request_inside_the_first(self):
        inner = b"GET /healthz HTTP/1.1\r\nHost: a\r\n\r\n"
        size = b"Content-Length: %d\r\n" % len(inner)
        for method in (b"GET", b"DELETE", b"HEAD", b"OPTIONS"):
            for head in (size, size + b"Content-Length: 0\r\n", b"Transfer-Encoding: chunked\r\n", b"Content-Length: \xb2\r\n"):
                with socket.create_connection(("127.0.0.1", self.port), timeout=5) as s:
                    s.sendall(method + b" /api/status HTTP/1.1\r\nHost: a\r\n" + head + b"\r\n" + inner)
                    s.settimeout(0.3)
                    answer = b""
                    try:
                        while part := s.recv(9999):
                            answer += part
                    except (TimeoutError, ConnectionResetError):
                        pass
                self.assertEqual(answer.count(b"HTTP/1.1 "), 1, (method, head))

    def test_readme_shows_the_current_compose_file(self):
        self.assertIn((ROOT / "docker-compose.yml").read_text(), (ROOT / "README.md").read_text())

    def test_static_files_are_cached_and_compressed(self):
        _, plain, h = self.call("GET", "/js/app.js")
        status, packed, h2 = self.call("GET", "/js/app.js", headers={"Accept-Encoding": "gzip"})
        self.assertEqual((status, h2["Content-Encoding"], gzip.decompress(packed)), (200, "gzip", plain))
        self.assertEqual(self.call("GET", "/js/app.js", headers={"If-None-Match": h["ETag"]})[:2], (304, b""))
        self.assertEqual(self.call("GET", "/", headers={"If-None-Match": "*"})[0], 303)
        self.sign_in()
        self.assertEqual(self.call("GET", "/api/data")[2]["Cache-Control"], "no-store")

    def test_stops_cleanly_and_logs_wrong_passwords(self):
        self.sign_in()
        self.call("POST", "/api/login", {"password": "wrong-secret"}, {"X-Forwarded-For": "10.0.0.9"})
        self.assertEqual(self.call("POST", "/api/setup", {"password": "x" * 20})[0], 409)
        self.proc.send_signal(signal.SIGTERM)
        self.assertEqual(self.proc.wait(3), 0)
        self.log.seek(0)
        text = self.log.read()
        self.assertIn("WARNING wrong password from 127.0.0.1 (forwarded for '10.0.0.9')", text)
        self.assertNotIn("secret", text)


class StoreTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.store = server.Store(Path(self.tmp.name))

    def tearDown(self):
        self.store.close()
        self.tmp.cleanup()

    def test_session_expires_and_is_extended(self):
        t = self.store.new_session()
        self.assertEqual(self.store.session(t), 1)
        self.store.db.execute("UPDATE sessions SET expires=?", (int(time.time()) + 1000,))
        self.assertEqual((self.store.session(t), self.store.session(t)), (2, 1))
        self.store.db.execute("UPDATE sessions SET expires=1")
        self.assertEqual(self.store.session(t), 0)

    def test_new_password_signs_everyone_out(self):
        self.store.set_password("first-password")
        t = self.store.new_session()
        self.store.set_password("second-password")
        self.assertEqual(self.store.session(t), 0)
        self.assertTrue(self.store.check_password("second-password"))
        self.assertFalse(self.store.check_password("first-password"))

    def test_old_broken_settings_do_not_block_changes(self):
        self.store._save({"settings": {"wishes": [{"id": 5}]}})
        self.assertEqual(self.store.merge("settings", {"lang": "fr"})[1], {"wishes": [{"id": 5}], "lang": "fr"})

    def test_backup(self):
        self.assertIsNone(self.store.backup())
        self.store.write({"lists/expenses/x1": ENTRY, "settings": {"lang": "fr"}})
        data = json.loads(self.store.backup().read_text())
        self.assertEqual((data["expenses"], data["settings"]), ([{**ENTRY, "id": "x1"}], {"lang": "fr"}))

    def test_failed_backup_is_remembered_until_one_works(self):
        self.store.write({"lists/expenses/x1": ENTRY})
        blocked = self.store.backups / f"not-evil-budget-backup-{datetime.date.today()}.tmp"
        blocked.mkdir()
        with self.assertLogs("budget", "ERROR"):
            self.store.backup_if_changed()
        self.assertTrue(self.store.backup_failed)
        blocked.rmdir()
        self.store.backup_if_changed()
        self.assertFalse(self.store.backup_failed)

    def test_old_backups_are_cleaned_up(self):
        first = datetime.date(2027, 1, 1)
        for i in range(90):
            (self.store.backups / f"not-evil-budget-backup-{first + datetime.timedelta(i)}.json").write_text("{}")
        self.store._clean_up()
        left = sorted(f.stem[-10:] for f in self.store.backups.iterdir())
        self.assertEqual(left[:2], ["2027-01-31", "2027-02-28"])
        self.assertEqual((len(left), left[-1]), (32, "2027-03-31"))


if __name__ == "__main__":
    unittest.main()
