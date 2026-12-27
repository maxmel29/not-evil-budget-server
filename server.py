#!/usr/bin/env python3
"""Not Evil Budget: a small self-hosted budget app. Needs only Python 3.10+, no extra packages.

  python3 server.py             start the app
  python3 server.py password    set a new password and sign out all devices
  python3 server.py backup      write a backup right now

Settings via environment variables: BUDGET_DATA (data folder), BUDGET_HOST, BUDGET_PORT,
BUDGET_LOG_LEVEL (DEBUG also logs every request), PUID and PGID (owner of the data when started as root).
"""
import contextlib
import datetime
import getpass
import gzip
import hashlib
import hmac
import json
import logging
import os
import re
import secrets
import signal
import socket
import sqlite3
import sys
import threading
import time
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

APP = Path(__file__).resolve().parent / "app"
DATA = Path(os.environ.get("BUDGET_DATA", Path(__file__).resolve().parent / "data"))
HOST = os.environ.get("BUDGET_HOST", "0.0.0.0")
PORT = int(os.environ.get("BUDGET_PORT", "8344"))
LOG_LEVEL = os.environ.get("BUDGET_LOG_LEVEL", "INFO").upper()
log = logging.getLogger("budget")

LISTS = ("expenses", "received", "fixed", "income")
DOC_PATH = re.compile(rf"lists/({'|'.join(LISTS)})/[\w-]{{1,64}}|settings", re.ASCII)
MAX_BODY = 1_000_000
MAX_CONNECTIONS = 64
SESSION_SECONDS = 180 * 86400
BACKUP_DAYS = 30
MIN_PASSWORD = 8

TYPES = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json",
    ".png": "image/png",
    ".txt": "text/plain; charset=utf-8",
    ".webmanifest": "application/manifest+json",
    ".woff2": "font/woff2",
}


def load_static():
    files = {}
    for path in APP.rglob("*.*"):
        plain = path.read_bytes()
        packed = None if path.suffix in (".png", ".woff2") else gzip.compress(plain, mtime=0)
        etag = f'W/"{hashlib.sha256(plain).hexdigest()[:20]}"'
        files["/" + path.relative_to(APP).as_posix()] = (plain, packed, etag, TYPES[path.suffix])
    return files


STATIC = load_static()


class HttpError(Exception):
    def __init__(self, status, text):
        super().__init__(text)
        self.status, self.text = status, text


def number(x):
    return isinstance(x, (int, float)) and not isinstance(x, bool) and abs(x) <= 1e15


def text(x):
    return isinstance(x, str)


def one_of(*values):
    return lambda x: number(x) and x in values


def pattern(regex):
    return lambda x: text(x) and re.fullmatch(regex, x, re.ASCII) is not None


def list_of(check):
    return lambda x: isinstance(x, list) and all(map(check, x))


def table(check):
    return lambda x: isinstance(x, dict) and all(map(check, x.values()))


def fields(needed, **optional):
    """Fields that are not named here are allowed."""
    return lambda x: (
        isinstance(x, dict)
        and all(check(x.get(k)) for k, check in needed.items())
        and all(x.get(k) is None or check(x[k]) for k, check in optional.items())
    )


# The same rules as in phone/web/js/backend.js. The app does not start with settings that break them.
day, month = pattern(r"\d{4}-\d\d-\d\d"), pattern(r"\d{4}-\d\d")
dated = {"date": day, "amount": number, "what": text}
regular = {"name": text, "amount": number, "every": one_of(1, 3, 6, 12)}
CHECKS = {
    "expenses": fields({**dated, "category": text}, pot=text, created=number),
    "received": fields({**dated, "type": text}, pot=text, created=number),
    "fixed": fields(regular, day=one_of(*range(32)), cancelBy=day),
    "income": fields(regular),
    "settings": fields(
        {},
        lang=text,
        currency=text,
        start=lambda x: x == "" or month(x),
        lastBackup=day,
        savings=number,
        fund=number,
        fundRate=number,
        goal=fields({}, amount=number, months=number),
        budgets=table(number),
        categories=list_of(fields({"id": text, "name": text})),
        pots=list_of(fields({"id": text, "name": text, "kind": text, "amount": number}, due=month, before=table(number))),
        presets=list_of(fields({"name": text, "category": text})),
        wishes=list_of(fields({"id": text, "name": text, "amount": number, "created": number})),
        snapshots=table(fields({"budgets": table(number)}, fundRate=number)),
        moves=table(list_of(fields({"id": text, "from": text, "to": text, "amount": number, "date": day}))),
        closed=table(fields({"rest": text})),
    ),
}


def check_doc(path, data):
    match = DOC_PATH.fullmatch(path)
    if not match:
        raise HttpError(400, "Unknown path")
    if not CHECKS[match[1] or "settings"](data):
        raise HttpError(400, f"Not valid: {path}")


def parse_json(text):
    """Strict JSON: no NaN or Infinity, because browsers cannot read them."""
    try:
        d = json.loads(text)
        json.dumps(d, allow_nan=False, ensure_ascii=False).encode()
        return d
    except (ValueError, RecursionError):
        raise HttpError(400, "Not valid JSON") from None


class Store:
    """All entries as JSON documents in one SQLite file. rev counts every change."""

    def __init__(self, folder):
        self.backups = folder / "backups"
        self.backups.mkdir(parents=True, exist_ok=True)
        self.lock = threading.RLock()
        self.backup_failed = False
        self.db = sqlite3.connect(folder / "budget.db", check_same_thread=False)
        self.db.executescript(
            "PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;"
            "CREATE TABLE IF NOT EXISTS docs(path TEXT PRIMARY KEY, data TEXT NOT NULL);"
            "CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT NOT NULL);"
            "CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY, expires INTEGER NOT NULL);"
        )

    def meta(self, k, default=None):
        with self.lock:
            r = self.db.execute("SELECT v FROM meta WHERE k=?", (k,)).fetchone()
        return r[0] if r else default

    def _set_meta(self, k, v):
        self.db.execute("INSERT INTO meta VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", (k, str(v)))

    def ping(self):
        with self.lock:
            self.db.execute("SELECT 1 FROM meta").fetchone()

    def close(self):
        with self.lock:
            self.db.close()

    def rev(self):
        return int(self.meta("rev", "0"))

    def everything(self):
        with self.lock:
            docs = {p: json.loads(d) for p, d in self.db.execute("SELECT path, data FROM docs")}
            return self.rev(), docs

    def write(self, docs):
        """Saves several documents at once. None deletes."""
        for path, data in docs.items():
            if data is not None:
                check_doc(path, data)
        return self._save(docs)

    def _save(self, docs):
        with self.lock, self.db:
            for path, data in docs.items():
                if data is None:
                    self.db.execute("DELETE FROM docs WHERE path=?", (path,))
                else:
                    self.db.execute("INSERT OR REPLACE INTO docs VALUES(?,?)", (path, json.dumps(data, ensure_ascii=False)))
            return self._next_rev()

    def merge(self, path, changes):
        """Changes single fields, so two devices do not overwrite each other's settings. None removes a field.
        Checks only the changes, so an old value cannot block new ones."""
        check_doc(path, changes)
        with self.lock:
            row = self.db.execute("SELECT data FROM docs WHERE path=?", (path,)).fetchone()
            merged = {**(json.loads(row[0]) if row else {}), **changes}
            data = {k: v for k, v in merged.items() if v is not None}
            return self._save({path: data}), data

    def wipe(self):
        with self.lock, self.db:
            self.db.execute("DELETE FROM docs")
            return self._next_rev()

    def _next_rev(self):
        n = self.rev() + 1
        self._set_meta("rev", n)
        return n

    def has_password(self):
        return self.meta("password") is not None

    def set_password(self, pw, only_first=False):
        if len(pw.strip()) < MIN_PASSWORD:
            raise HttpError(400, f"The password needs at least {MIN_PASSWORD} characters.")
        if only_first and self.has_password():
            raise HttpError(409, "A password has already been set.")
        salt = secrets.token_bytes(16)
        value = salt.hex() + ":" + self._hash(pw, salt).hex()
        with self.lock, self.db:
            if only_first and self.has_password():
                raise HttpError(409, "A password has already been set.")
            self._set_meta("password", value)
            self.db.execute("DELETE FROM sessions")

    @staticmethod
    def _hash(pw, salt):
        return hashlib.scrypt(pw.encode(), salt=salt, n=2**14, r=8, p=1)

    def check_password(self, pw):
        salt, expected = self.meta("password").split(":")
        return hmac.compare_digest(self._hash(pw, bytes.fromhex(salt)), bytes.fromhex(expected))

    def new_session(self):
        t = secrets.token_urlsafe(32)
        now = int(time.time())
        with self.lock, self.db:
            self.db.execute("DELETE FROM sessions WHERE expires<?", (now,))
            self.db.execute("INSERT INTO sessions VALUES(?,?)", (self._token_hash(t), now + SESSION_SECONDS))
        return t

    @staticmethod
    def _token_hash(t):
        return hashlib.sha256(t.encode()).hexdigest()

    def session(self, t):
        """0 = invalid, 1 = valid, 2 = valid and just extended (send the cookie again)."""
        if not t:
            return 0
        now = int(time.time())
        with self.lock, self.db:
            r = self.db.execute("SELECT expires FROM sessions WHERE hash=?", (self._token_hash(t),)).fetchone()
            if not r or r[0] < now:
                return 0
            if r[0] > now + SESSION_SECONDS - 7 * 86400:
                return 1
            self.db.execute("UPDATE sessions SET expires=? WHERE hash=?", (now + SESSION_SECONDS, self._token_hash(t)))
            return 2

    def end_session(self, t):
        with self.lock, self.db:
            self.db.execute("DELETE FROM sessions WHERE hash=?", (self._token_hash(t or ""),))

    def backup(self):
        rev, docs = self.everything()
        lists = {k: [] for k in LISTS}
        for p, d in docs.items():
            if p.startswith("lists/"):
                _, k, i = p.split("/")
                lists[k].append({**d, "id": i})
        if not any(lists.values()):
            # Never replace a good backup with an empty one.
            return None
        today = datetime.date.today().isoformat()
        content = {"app": "not-evil-budget", "version": 1, "date": today, **lists, "settings": docs.get("settings", {})}
        target = self.backups / f"not-evil-budget-backup-{today}.json"
        tmp = target.with_suffix(".tmp")
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(content, f, ensure_ascii=False)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, target)
        self._clean_up()
        log.info("backup written: %s", target.name)
        with self.lock, self.db:
            self._set_meta("backup_rev", rev)
            self._set_meta("backup_date", today)
        return target

    def _clean_up(self):
        """Keeps the last 30 backup days and the last backup of every month."""
        files = sorted(self.backups.glob("not-evil-budget-backup-????-??-??.json"))
        last_of_month = {f.stem[-10:-3]: f for f in files}
        for f in files[:-BACKUP_DAYS]:
            if last_of_month[f.stem[-10:-3]] != f:
                f.unlink()

    def backup_if_changed(self):
        try:
            if self.meta("backup_rev") != str(self.rev()):
                self.backup()
            self.backup_failed = False
        except Exception as e:
            self.backup_failed = True
            log.error("backup failed: %r", e)

    def backup_loop(self):
        while True:
            self.backup_if_changed()
            time.sleep(3600)


class LoginLimit:
    def __init__(self):
        self.lock, self.failed, self.until = threading.Lock(), 0, 0.0

    def attempt(self, check):
        with self.lock:
            if time.monotonic() < self.until:
                raise HttpError(429, "Too many attempts. Wait a minute.")
            if check():
                self.failed = 0
                return True
            self.failed += 1
            if self.failed >= 5:
                self.failed, self.until = 0, time.monotonic() + 60
            return False


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version, sys_version = "Budget", ""
    timeout = 15
    # Send headers and body in one packet, otherwise every response waits about 40 ms.
    wbufsize, disable_nagle_algorithm = -1, True
    store: Store
    limit: LoginLimit

    def log_message(self, fmt, *args):
        log.debug("%s %r", self.client_address[0], fmt % args)  # %r keeps line breaks out of the log

    def reply(self, status, body=b"", content_type="application/json", headers=()):
        if not isinstance(body, bytes):
            body = json.dumps(body, ensure_ascii=False).encode()
        self.send_response(status)
        if status not in (204, 304):
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
        if self.close_connection:
            self.send_header("Connection", "close")
        if not any(k == "Cache-Control" for k, _ in headers):
            self.send_header("Cache-Control", "no-store")
        for k, v in (
            ("X-Content-Type-Options", "nosniff"),
            ("X-Frame-Options", "DENY"),
            ("Referrer-Policy", "no-referrer"),
            ("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; "
             "frame-ancestors 'none'; base-uri 'none'; form-action 'self'"),
            *headers,
        ):
            self.send_header(k, v)
        self.end_headers()
        if status not in (204, 304) and self.command != "HEAD":
            self.wfile.write(body)

    def cookie(self, t, max_age=SESSION_SECONDS):
        secure = "; Secure" if self.headers.get("X-Forwarded-Proto") == "https" else ""
        return ("Set-Cookie", f"budget_session={t}; Path=/; HttpOnly; SameSite=Lax; Max-Age={max_age}{secure}")

    def token(self):
        try:
            c = SimpleCookie(self.headers.get("Cookie", "")).get("budget_session")
        except Exception:
            return None
        return c.value if c else None

    def body(self):
        """Reads the body. Anything unclear closes the connection, so leftovers never count as a new request."""
        sizes = self.headers.get_all("Content-Length", [])
        if len(sizes) > 1 or "Transfer-Encoding" in self.headers or not all(re.fullmatch(r"[0-9]{1,12}", n) for n in sizes):
            self.close_connection = True
            raise HttpError(400, "Unclear request length")
        size = int(sizes[0]) if sizes else 0
        if size > MAX_BODY:
            self.close_connection = True
            raise HttpError(413, "Request too large")
        raw = self.rfile.read(size)
        if self.command in ("GET", "HEAD", "DELETE"):
            return {}
        d = parse_json(raw or b"{}")
        if not isinstance(d, dict):
            raise HttpError(400, "Object expected")
        return d

    def handle_request(self):
        try:
            self.route()
        except HttpError as e:
            self.reply(e.status, {"error": e.text})
        except (ConnectionError, TimeoutError):
            self.close_connection = True
        except Exception as e:
            log.error("error during %s: %r", self.command, e)
            self.close_connection = True
            self.reply(500, {"error": "Internal error"})

    do_GET = do_HEAD = do_PUT = do_PATCH = do_DELETE = do_POST = handle_request

    def route(self):
        u = urlsplit(self.path)
        p = unquote(u.path)
        reading = self.command in ("GET", "HEAD")
        data = self.body()
        # Other websites cannot send this header.
        if not reading and self.headers.get("X-Budget-App") != "1":
            raise HttpError(403, "Not allowed")

        if reading and p == "/healthz":
            self.store.ping()
            return self.reply(200, {"ok": True})
        if reading and p == "/login":
            return self.file("/login.html")
        if reading and p in STATIC and p != "/index.html":
            return self.file(p)
        if reading and p == "/api/status":
            return self.reply(200, {"configured": self.store.has_password()})
        if self.command == "POST" and p in ("/api/setup", "/api/login"):
            pw = data.get("password")
            if not isinstance(pw, str) or len(pw) > 200:
                raise HttpError(400, "Password missing")
            if p == "/api/setup":
                self.store.set_password(pw, only_first=True)
            elif not self.store.has_password():
                raise HttpError(409, "There is no password yet.")
            elif not self.limit.attempt(lambda: self.store.check_password(pw)):
                log.warning("wrong password from %s (forwarded for %r)", self.client_address[0], self.headers.get("X-Forwarded-For"))
                raise HttpError(401, "The password is wrong.")
            return self.reply(200, {"ok": True}, headers=[self.cookie(self.store.new_session())])

        t = self.token()
        valid = self.store.session(t)
        if not valid:
            if reading and p == "/":
                return self.reply(303, headers=[("Location", "/login")])
            raise HttpError(401, "Please sign in")
        headers = [self.cookie(t)] if valid == 2 else []

        if reading and p == "/":
            return self.file("/index.html", headers)
        if reading and p == "/api/data":
            query, failed = parse_qs(u.query), self.store.backup_failed
            if query.get("rev") == [str(self.store.rev())] and (query.get("backupFailed") == ["true"]) == failed:
                return self.reply(204, headers=headers)
            rev, docs = self.store.everything()
            state = {"rev": rev, "docs": docs, "backedUp": self.store.meta("backup_date"), "backupFailed": failed}
            body = json.dumps(state, ensure_ascii=False).encode()
            if self.accepts_gzip():
                body = gzip.compress(body, 5)
                headers.append(("Content-Encoding", "gzip"))
            return self.reply(200, body, headers=headers)
        if self.command == "POST" and p == "/api/logout":
            self.store.end_session(t)
            return self.reply(200, {"ok": True}, headers=[self.cookie("", 0)])
        if p == "/api/data" and self.command == "POST":
            return self.reply(200, {"rev": self.store.write(data)})
        if p == "/api/data" and self.command == "DELETE":
            return self.reply(200, {"rev": self.store.wipe()})
        if p.startswith("/api/doc/"):
            path = p[len("/api/doc/"):]
            if self.command == "PUT":
                return self.reply(200, {"rev": self.store.write({path: data}), "data": data})
            if self.command == "PATCH" and path == "settings":
                rev, merged = self.store.merge(path, data)
                return self.reply(200, {"rev": rev, "data": merged})
            if self.command == "DELETE":
                return self.reply(200, {"rev": self.store.write({path: None})})
        raise HttpError(404, "Not found")

    def accepts_gzip(self):
        return "gzip" in self.headers.get("Accept-Encoding", "")

    def file(self, path, headers=()):
        plain, packed, etag, content_type = STATIC[path]
        headers = [*headers, ("Cache-Control", "no-cache"), ("ETag", etag), ("Vary", "Accept-Encoding")]
        if etag in self.headers.get("If-None-Match", ""):
            return self.reply(304, headers=headers)
        if packed and self.accepts_gzip():
            return self.reply(200, packed, content_type, [*headers, ("Content-Encoding", "gzip")])
        self.reply(200, plain, content_type, headers)


class Server(ThreadingHTTPServer):
    daemon_threads = True
    request_queue_size = 64  # the default of 5 drops connections when a page loads many files

    def __init__(self, *args):
        self.connections = {}
        super().__init__(*args)

    def process_request(self, request, client_address):
        """When too many connections are open, the oldest one makes room. Browsers connect again on their own."""
        if len(self.connections) >= MAX_CONNECTIONS:
            oldest = next(iter(self.connections))
            self.connections.pop(oldest, None)
            with contextlib.suppress(OSError):
                oldest.shutdown(socket.SHUT_RDWR)
        self.connections[request] = None
        super().process_request(request, client_address)

    def shutdown_request(self, request):
        self.connections.pop(request, None)
        super().shutdown_request(request)

    def handle_error(self, request, client_address):
        """Phones drop connections all the time. Other errors do not get here, see Handler.handle_request."""
        log.debug("connection to %s lost: %r", client_address[0], sys.exc_info()[1])


def prepare_data():
    """Started as root, as in the container: hands the data to PUID and PGID, then gives up root for good."""
    if os.getuid() == 0 and "PUID" in os.environ:
        try:
            uid, gid = int(os.environ["PUID"]), int(os.environ.get("PGID") or os.environ["PUID"])
        except ValueError:
            sys.exit("PUID and PGID must be numbers.")
        DATA.mkdir(parents=True, exist_ok=True)
        # Only our own files, in case the wrong folder is mounted.
        for p in (DATA, *DATA.glob("budget.db*"), DATA / "backups", *DATA.glob("backups/not-evil-budget-backup-*")):
            if p.exists() and (p.stat().st_uid, p.stat().st_gid) != (uid, gid):
                try:
                    os.chown(p, uid, gid, follow_symlinks=False)
                except OSError as e:
                    log.warning("cannot change the owner of %s: %s", p, e.strerror)
        os.setgroups([])
        os.setgid(gid)
        os.setuid(uid)
    try:
        DATA.mkdir(parents=True, exist_ok=True)
        writable = os.access(DATA, os.W_OK | os.X_OK)
    except OSError:
        writable = False
    if not writable:
        sys.exit(f"Cannot write to {DATA}. The folder must belong to user {os.getuid()}: chown -R {os.getuid()}:{os.getgid()} <folder>")


def main():
    os.umask(0o077)
    logging.basicConfig(level=LOG_LEVEL, format="%(asctime)s %(levelname)s %(message)s")
    command = sys.argv[1] if len(sys.argv) > 1 else ""
    prepare_data()
    store = Store(DATA)
    if command == "password":
        pw = getpass.getpass("New password: ")
        if pw != getpass.getpass("Once more: "):
            sys.exit("The two entries do not match. Nothing changed.")
        try:
            store.set_password(pw)
        except HttpError as e:
            sys.exit(e.text)
        print("Password set. All devices have to sign in again.")
    elif command == "backup":
        print(store.backup() or "No entries yet, nothing backed up.")
    elif command:
        sys.exit(__doc__)
    else:
        Handler.store, Handler.limit = store, LoginLimit()
        threading.Thread(target=store.backup_loop, daemon=True).start()
        server = Server((HOST, PORT), Handler)
        # shutdown() waits for serve_forever(), so it has to run in another thread.
        for sig in (signal.SIGTERM, signal.SIGINT):
            signal.signal(sig, lambda *_: threading.Thread(target=server.shutdown).start())
        log.info("running on port %s, data in %s", PORT, DATA)
        server.serve_forever()
        server.server_close()
        store.close()
        log.info("stopped")


if __name__ == "__main__":
    main()
