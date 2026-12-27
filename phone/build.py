#!/usr/bin/env python3
"""Builds the version without a server: the app from app/ with storage on the phone.

  python3 phone/build.py dist              web app for any static web server with HTTPS
  python3 phone/build.py --android dist    files for the Android app
"""
import hashlib
import json
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CSP = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; form-action 'self'"


def replace(text, old, new):
    if text.count(old) != 1:
        sys.exit(f"Expected exactly once in index.html: {old}")
    return text.replace(old, new)


def build(out, android=False):
    if out.exists() and any(out.iterdir()):
        page = out / "index.html"
        if not page.exists() or 'class="phone"' not in page.read_text("utf-8", "replace"):
            sys.exit(f"{out} has other files in it. Choose a new or empty folder.")
        shutil.rmtree(out)
    shutil.copytree(ROOT / "app", out, dirs_exist_ok=True)
    for name in ("login.html", "js/login.js"):
        (out / name).unlink()
    shutil.copytree(ROOT / "phone" / "web", out, dirs_exist_ok=True)
    if android:
        shutil.copytree(ROOT / "android" / "web", out, dirs_exist_ok=True)
        for name in ("sw.js", "js/phone.js", "manifest.webmanifest"):
            (out / name).unlink()

    html = (out / "index.html").read_text("utf-8")
    html = replace(html, '<html lang="en">', '<html lang="en" class="phone">')
    policy = f'<meta http-equiv="Content-Security-Policy" content="{CSP}" />'
    html = replace(html, '<meta charset="utf-8" />', f'<meta charset="utf-8" />\n    {policy}')
    if android:
        html = replace(html, '    <link rel="manifest" href="manifest.webmanifest" />\n', "")
    else:
        html = replace(html, 'src="js/app.js"', 'src="js/phone.js"')
    (out / "index.html").write_text(html, "utf-8")

    if not android:
        files = sorted(p for p in out.rglob("*") if p.is_file() and p.name != "sw.js")
        version = hashlib.sha256(b"".join(p.relative_to(out).as_posix().encode() + p.read_bytes() for p in files)).hexdigest()[:12]
        names = ["./", *(p.relative_to(out).as_posix() for p in files if p.name != "index.html")]
        worker = (out / "sw.js").read_text("utf-8")
        (out / "sw.js").write_text(f"const VERSION = {json.dumps(version)};\nconst FILES = {json.dumps(names)};\n{worker}", "utf-8")


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if a != "--android"]
    if len(args) != 1:
        sys.exit(__doc__)
    build(Path(args[0]), "--android" in sys.argv)
