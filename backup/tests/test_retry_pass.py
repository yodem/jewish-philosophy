"""Offline test: backup-strapi.sh retries failed parts once, after a delay.

A fake Strapi fails chosen paths a set number of times. Each request gets 3 tries per pass,
so 3 failures break the first pass and the second pass succeeds.
Run: python3 -I backup/tests/test_retry_pass.py
"""
import http.server, json, os, shutil, subprocess, sys, tempfile, threading, urllib.parse

SCRIPT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "backup-strapi.sh")
ALWAYS = 10 ** 6
VIDEO_MEDIA = "/uploads/only-in-videos.jpg"
OTHER_MEDIA = "/uploads/in-blogs.jpg"
PASS_MARK = "--- Retry pass"

fails = {}  # key -> [remaining failures, status; 0 drops the connection]
hits = {}   # key -> requests seen


class Fake(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        u = urllib.parse.urlparse(self.path)
        draft = "status=draft" in u.query
        key = u.path + (" draft" if draft else "")
        hits[key] = hits.get(key, 0) + 1
        rule = fails.get(key)
        if rule and rule[0] > 0:
            rule[0] -= 1
            if rule[1] == 0:
                self.close_connection = True
                return
            return self.reply(rule[1], b"{}")
        if u.path.startswith("/uploads/"):
            return self.reply(200, b"image-bytes")
        url = {"/api/videos": VIDEO_MEDIA, "/api/blogs": OTHER_MEDIA}.get(u.path)
        data = [{"id": 1, "cover": {"url": url, "mime": "image/jpeg"}}] if url else []
        if u.path == "/api/upload/files":
            body = []
        else:
            body = {"data": data, "meta": {"pagination": {"page": 1, "pageCount": 1, "total": len(data)}}}
        self.reply(200, json.dumps(body).encode())

    def reply(self, status, body):
        self.send_response(status)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *a):
        pass


srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Fake)
threading.Thread(target=srv.serve_forever, daemon=True).start()
# isolated copy so a real .env next to the script is never read
iso = tempfile.mkdtemp()
script = os.path.join(iso, "backup-strapi.sh")
shutil.copy(SCRIPT, script)


def run(rules, **extra):
    hits.clear()
    fails.clear()
    fails.update({k: list(v) for k, v in rules.items()})
    out = tempfile.mkdtemp(dir=iso)
    env = {"PATH": os.environ.get("PATH", "/usr/bin:/bin"), "HOME": iso,
           "STRAPI_BASE_URL": f"http://127.0.0.1:{srv.server_address[1]}",
           "STRAPI_API_TOKEN": "TEST-TOKEN", "BACKUP_OUT_DIR": out,
           "BACKUP_RETRY_DELAY_SECONDS": "1", "BACKUP_BACKOFF_SECONDS": "0", **extra}
    p = subprocess.run(["bash", script], env=env, cwd=iso, capture_output=True, text=True, timeout=60)
    output = p.stdout + p.stderr
    assert "TEST-TOKEN" not in output, "token printed"
    assert "Traceback" not in output, output
    runs = [n for n in os.listdir(out) if n != "media"]
    meta, rundir = None, None
    if runs:
        rundir = os.path.join(out, runs[0])
        with open(os.path.join(rundir, "_metadata.json")) as f:
            meta = json.load(f)
    return p.returncode, output, meta, rundir, out


def media_exists(out, url):
    return os.path.isfile(os.path.join(out, "media", url.lstrip("/")))


def case_recovers():
    rc, output, meta, rundir, out = run({
        "/api/videos": (3, 525), "/api/banner": (3, 0), "/api/upload/files": (3, 429),
        OTHER_MEDIA: (3, 408)})
    assert rc == 0 and meta["status"] == "ok" and meta["errors"] == [], output
    for name in ("videos.json", "banner.json", "upload-files.json"):
        assert os.path.isfile(os.path.join(rundir, name)), name
    assert media_exists(out, VIDEO_MEDIA), "media of the recovered type not downloaded"
    assert media_exists(out, OTHER_MEDIA), "failed media not retried"
    assert meta["counts"]["videos"] == {"published": 1, "draft": 1}, meta["counts"]["videos"]
    assert meta["media"] == {"referenced": 2, "downloaded_new": 2, "already_present": 0,
                             "failed": 0, "total_on_disk": 2}, meta["media"]
    assert meta["media_sources"] == {"content_walk_urls": 2, "upload_library_files": 0}
    assert sorted(meta["recovered"]) == sorted(
        ["videos (published)", "banner (published)", "upload/files", f"media {OTHER_MEDIA}"]), meta["recovered"]
    assert hits["/api/videos"] == 4 and hits["/api/videos draft"] == 1, "a part that succeeded was fetched again"
    assert hits["/api/blogs"] == 1, hits


def case_keeps_failing():
    rc, output, meta, rundir, out = run({"/api/videos": (ALWAYS, 525)})
    assert rc == 1 and meta["status"] == "failed", output
    assert len(meta["errors"]) == 1 and "videos (published): HTTP 525" in meta["errors"][0], meta["errors"]
    assert PASS_MARK in output and hits["/api/videos"] == 6, hits
    assert not os.path.exists(os.path.join(rundir, "videos.json"))
    assert meta["counts"]["videos"]["published"] is None and meta["recovered"] == []


def case_all_fine():
    rc, output, meta, _, _ = run({}, BACKUP_RETRY_DELAY_SECONDS="600")  # a wait would time out
    assert rc == 0 and meta["status"] == "ok" and PASS_MARK not in output, output
    assert hits["/api/videos"] == 1 and meta["recovered"] == [], hits


def case_403_not_retried():
    rc, output, meta, _, _ = run({"/api/videos": (ALWAYS, 403)}, BACKUP_RETRY_DELAY_SECONDS="600")
    assert rc == 1 and meta["status"] == "failed" and PASS_MARK not in output, output
    assert hits["/api/videos"] == 1, hits


def case_403_left_alone_in_second_pass():
    rc, output, meta, _, _ = run({"/api/videos": (ALWAYS, 403), "/api/blogs": (3, 503)})
    assert rc == 1 and PASS_MARK in output and hits["/api/videos"] == 1, output
    assert len(meta["errors"]) == 1 and "HTTP 403" in meta["errors"][0], meta["errors"]
    assert meta["recovered"] == ["blogs (published)"], meta["recovered"]


def case_bad_delay():
    rc, output, meta, _, _ = run({}, BACKUP_RETRY_DELAY_SECONDS="10m")
    assert rc == 1 and meta is None and "BACKUP_RETRY_DELAY_SECONDS must be" in output, output


for case in (case_recovers, case_keeps_failing, case_all_fine, case_403_not_retried,
             case_403_left_alone_in_second_pass, case_bad_delay):
    case()
    print(f"ok  {case.__name__}", flush=True)
srv.shutdown()
print("ALL OK")
