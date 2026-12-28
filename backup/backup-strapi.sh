#!/bin/bash
#
# Strapi Content Backup Script
# Downloads all content (published + drafts) from Strapi as JSON, and mirrors media files.
#
# Usage:
#   ./backup-strapi.sh                        # settings from env or backup/.env
#   ./backup-strapi.sh http://localhost:1337  # override STRAPI_BASE_URL
#
# Env (or backup/.env next to this script):
#   STRAPI_BASE_URL    Strapi instance URL (required)
#   STRAPI_API_TOKEN   read-only API token (required)
#   BACKUP_OUT_DIR     output root (default: <script dir>/data)
#   BACKUP_KEEP_DAYS   delete run dirs older than N days after a good run (default: 30)
#   BACKUP_RETRY_DELAY_SECONDS  wait before the one retry pass over failed parts (default: 600)
#   BACKUP_BACKOFF_SECONDS      first pause between tries of one request, then doubled (default: 2)
#
# Exit code: 0 only if every type and every media file was backed up.

set -euo pipefail
umask 077   # output contains emails / PII

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [ -f "$SCRIPT_DIR/.env" ]; then
  set -a
  # shellcheck disable=SC1091
  source "$SCRIPT_DIR/.env"
  set +a
fi

STRAPI_BASE_URL="${1:-${STRAPI_BASE_URL:-}}"
STRAPI_BASE_URL="${STRAPI_BASE_URL%/}"
STRAPI_API_TOKEN="${STRAPI_API_TOKEN:-}"
BACKUP_OUT_DIR="${BACKUP_OUT_DIR:-$SCRIPT_DIR/data}"
BACKUP_KEEP_DAYS="${BACKUP_KEEP_DAYS:-30}"
BACKUP_RETRY_DELAY_SECONDS="${BACKUP_RETRY_DELAY_SECONDS:-600}"
BACKUP_BACKOFF_SECONDS="${BACKUP_BACKOFF_SECONDS:-2}"

if [ -z "$STRAPI_BASE_URL" ]; then
  echo "Error: STRAPI_BASE_URL not set. Pass as argument or set in .env" >&2
  exit 1
fi
if [ -z "$STRAPI_API_TOKEN" ]; then
  echo "Error: STRAPI_API_TOKEN not set. Set in .env file" >&2
  exit 1
fi
case "$BACKUP_KEEP_DAYS" in
  ''|*[!0-9]*) echo "Error: BACKUP_KEEP_DAYS must be a non-negative integer" >&2; exit 1 ;;
esac
case "$BACKUP_RETRY_DELAY_SECONDS" in
  ''|*[!0-9]*) echo "Error: BACKUP_RETRY_DELAY_SECONDS must be a non-negative integer" >&2; exit 1 ;;
esac
case "$BACKUP_BACKOFF_SECONDS" in
  ''|*[!0-9]*) echo "Error: BACKUP_BACKOFF_SECONDS must be a non-negative integer" >&2; exit 1 ;;
esac
command -v python3 >/dev/null || { echo "Error: python3 not found" >&2; exit 1; }

TIMESTAMP=$(date +"%Y-%m-%d_%H-%M-%S")
mkdir -p "$BACKUP_OUT_DIR"
BACKUP_OUT_DIR="$(cd "$BACKUP_OUT_DIR" && pwd)"
BACKUP_DIR="$BACKUP_OUT_DIR/$TIMESTAMP"
mkdir -p "$BACKUP_DIR" "$BACKUP_OUT_DIR/media"

# Content types, by REST API id. Keep in sync with server/src/api/ (contact-email and search are not content).
COLLECTION_TYPES="authors blogs categories comments email-issue-categories newsletter-signups pages playlists responsas terms threads videos writings"
SINGLE_TYPES="banner global home-page"

echo "=== Strapi Backup ==="
echo "Source:  $STRAPI_BASE_URL"
echo "Output:  $BACKUP_DIR"
echo ""

# The token travels via the environment, never argv or output.
export STRAPI_API_TOKEN STRAPI_BASE_URL BACKUP_OUT_DIR BACKUP_DIR TIMESTAMP BACKUP_KEEP_DAYS \
       COLLECTION_TYPES SINGLE_TYPES BACKUP_RETRY_DELAY_SECONDS BACKUP_BACKOFF_SECONDS

rc=0
python3 -I - <<'PYEOF' || rc=$?
import json, os, re, shutil, sys, time, datetime
import http.client
import urllib.request, urllib.error, urllib.parse

TOKEN = os.environ["STRAPI_API_TOKEN"]
BASE = os.environ["STRAPI_BASE_URL"]
OUT = os.environ["BACKUP_OUT_DIR"]
RUN = os.environ["BACKUP_DIR"]
TS = os.environ["TIMESTAMP"]
KEEP_DAYS = int(os.environ["BACKUP_KEEP_DAYS"])
COLLECTIONS = os.environ["COLLECTION_TYPES"].split()
SINGLES = os.environ["SINGLE_TYPES"].split()
PAGE_SIZE = 100
TIMEOUT = 60
RETRIES = 3
BACKOFF = int(os.environ["BACKUP_BACKOFF_SECONDS"])
RETRY_DELAY = int(os.environ["BACKUP_RETRY_DELAY_SECONDS"])
RETRY_PASS_LIMIT = 45 * 60  # no new requests in the second pass after this
deadline = None             # set while the second pass runs

os.umask(0o077)
errors = []
base_host = urllib.parse.urlparse(BASE).netloc


def fail(msg):
    errors.append(msg)
    print(f"  ERROR: {msg}", flush=True)


class _SameHostRedirects(urllib.request.HTTPRedirectHandler):
    """Never forward the Authorization header to a different host after a redirect."""

    @staticmethod
    def _origin(url):
        u = urllib.parse.urlparse(url)
        port = u.port or {"http": 80, "https": 443}.get(u.scheme)
        return (u.scheme, (u.hostname or "").lower(), port)

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        old_o, new_o = self._origin(req.full_url), self._origin(newurl)
        if old_o[0] == "https" and new_o[0] != "https":
            raise urllib.error.HTTPError(newurl, code, "refusing HTTPS-to-HTTP redirect", headers, fp)
        new = super().redirect_request(req, fp, code, msg, headers, newurl)
        # keep Authorization only for the same scheme + hostname + effective port
        if new is not None and new_o != old_o:
            for store in (new.headers, new.unredirected_hdrs):
                for k in [k for k in store if k.lower() == "authorization"]:
                    del store[k]
        return new


OPENER = urllib.request.build_opener(_SameHostRedirects)


class DeadlineExceeded(Exception):
    pass


def open_url(url, auth):
    """GET with timeout and retries. Returns bytes. Raises last error."""
    headers = {"User-Agent": "strapi-backup/2"}
    if auth:
        headers["Authorization"] = f"Bearer {TOKEN}"
    last = None
    for attempt in range(1, RETRIES + 1):
        if deadline is not None and time.monotonic() >= deadline:
            raise DeadlineExceeded()
        try:
            req = urllib.request.Request(url, headers=headers)
            with OPENER.open(req, timeout=TIMEOUT) as resp:
                return resp.read()
        except urllib.error.HTTPError as e:
            last = e
            # client errors (except 408/429) will not fix themselves
            if 400 <= e.code < 500 and e.code not in (408, 429):
                raise
        except Exception as e:  # URLError, timeout, connection reset, short read
            last = e
        if attempt < RETRIES:
            time.sleep(BACKOFF * 2 ** (attempt - 1))  # 2s, 4s by default
    raise last


def describe(e):
    if isinstance(e, urllib.error.HTTPError):
        return f"HTTP {e.code} {e.reason}"
    return f"{type(e).__name__}: {e}"


def fetch_json(path_and_query):
    return json.loads(open_url(f"{BASE}/api/{path_and_query}", True))


def write_json(path, obj):
    tmp = path + ".part"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, indent=2, ensure_ascii=False)
    os.replace(tmp, path)


def fetch_collection(t, status):
    """All items of a collection, or raises (nothing partial is returned)."""
    items, page = [], 1
    while True:
        q = f"{t}?populate=*&sort=id&pagination[page]={page}&pagination[pageSize]={PAGE_SIZE}"
        if status:
            q += f"&status={status}"
        body = fetch_json(q)
        data = body.get("data")
        if not isinstance(data, list):
            raise ValueError(f"unexpected response shape on page {page}")
        items.extend(data)
        meta = (body.get("meta") or {}).get("pagination") or {}
        page_count = meta.get("pageCount")
        if page_count is not None:
            if page >= page_count:
                break
        elif len(data) < PAGE_SIZE:
            break
        page += 1
    total = ((body.get("meta") or {}).get("pagination") or {}).get("total")
    if total is not None and total != len(items):
        raise ValueError(f"fetched {len(items)} items but API reports total {total}")
    return items


def retryable(e):
    """True for errors a later try can fix: 5xx, 408, 429 and network failures."""
    if isinstance(e, urllib.error.HTTPError):
        return e.code >= 500 or e.code in (408, 429)
    return isinstance(e, (OSError, http.client.HTTPException))


retry_queue = []  # (name, error message, fetch, save) for the second pass


def attempt(name, fetch, save):
    """First pass for one part: save what fetch returns, or record the failure."""
    try:
        result = fetch()
    except DeadlineExceeded:
        raise
    except Exception as e:
        msg = f"{name}: {describe(e)}"
        fail(msg)
        if retryable(e):
            retry_queue.append((name, msg, fetch, save))
        return
    save(result)  # outside the try: a local write error aborts the run


counts = {}
saved_files = []
warnings = []


def save_content(fname, t, label, body, count):
    write_json(os.path.join(RUN, fname), body)
    saved_files.append(fname)
    counts[t][label] = count


def collection_part(t, label, status, fname):
    def save(items):
        save_content(fname, t, label, items, len(items))
    attempt(f"{t} ({label})", lambda: fetch_collection(t, status), save)


def single_part(t, label, status, fname):
    q = f"{t}?populate=*" + (f"&status={status}" if status else "")

    def fetch():
        try:
            return fetch_json(q)
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None  # Strapi answers 404 for a single type with no content yet
            raise

    def save(body):
        if body is None:
            counts[t][label] = 0
        else:
            save_content(fname, t, label, body, 1)
    attempt(f"{t} ({label})", fetch, save)


for title, types, part in (("Collection types", COLLECTIONS, collection_part),
                           ("Single types", SINGLES, single_part)):
    print(f"--- {title} ---", flush=True)
    for t in types:
        counts[t] = {"published": None, "draft": None}
        part(t, "published", None, f"{t}.json")
        part(t, "draft", "draft", f"{t}.draft.json")
        print(f"{t}: published={counts[t]['published']} draft={counts[t]['draft']}", flush=True)

# ---- media mirror ----
print("--- Media ---", flush=True)


def collect_media(node, found):
    if isinstance(node, dict):
        url = node.get("url")
        if isinstance(url, str) and url and ("mime" in node or "hash" in node):
            found.add(url)
        for v in node.values():
            collect_media(v, found)
    elif isinstance(node, list):
        for v in node:
            collect_media(v, found)


media_urls = set()
walk_urls = set()


def walk_content(fnames):
    for fname in fnames:
        with open(os.path.join(RUN, fname), encoding="utf-8") as f:
            collect_media(json.load(f), walk_urls)
    media_urls.update(walk_urls)


walk_content(saved_files)

# Media library listing (catches unattached uploads). Strapi returns a plain array
# and ignores pagination params; handle a {data, meta} shape too, in case it changes.
library_count = None


def fetch_library():
    """All library files, or None if the token may not list them."""
    files, page = [], 1
    try:
        while True:
            body = fetch_json("upload/files" if page == 1 else f"upload/files?pagination[page]={page}&pagination[pageSize]={PAGE_SIZE}")
            if isinstance(body, list):
                return body
            if not isinstance(body, dict) or not isinstance(body.get("data"), list):
                raise ValueError("unexpected response shape")
            files.extend(body["data"])
            pc = ((body.get("meta") or {}).get("pagination") or {}).get("pageCount")
            if pc is None or page >= pc:
                return files
            page += 1
    except urllib.error.HTTPError as e:
        if e.code == 403:
            return None
        raise


def save_library(files):
    global library_count
    if files is None:
        msg = "GET /api/upload/files is 403 for this token; media taken from content walk only (grant the token upload 'find' permission)"
        warnings.append(msg)
        print(f"  WARNING: {msg}", flush=True)
        return
    write_json(os.path.join(RUN, "upload-files.json"), files)
    collect_media(files, media_urls)
    library_count = len(files)
    print(f"upload library: {library_count} files listed", flush=True)


attempt("upload/files", fetch_library, save_library)

media_root = os.path.realpath(os.path.join(OUT, "media"))
new_files = existing = failed_media = 0
media_done = set()


def media_part(url):
    global existing, failed_media
    media_done.add(url)
    full = url if re.match(r"^https?://", url) else BASE + (url if url.startswith("/") else "/" + url)
    parsed = urllib.parse.urlparse(full)
    rel = urllib.parse.unquote(parsed.path).lstrip("/")
    dest = os.path.realpath(os.path.join(media_root, rel))
    if not rel or not dest.startswith(media_root + os.sep):
        fail(f"media: refusing unsafe path from url {url}")
        failed_media += 1
        return
    if os.path.isfile(dest) and os.path.getsize(dest) > 0:
        existing += 1
        return

    def fetch():
        data = open_url(full, False)  # media downloads never carry the token
        if not data:
            raise ValueError("empty response")
        return data

    def save(data):
        global new_files
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        with open(dest + ".part", "wb") as f:
            f.write(data)
        os.replace(dest + ".part", dest)
        new_files += 1

    before = len(errors)
    attempt(f"media {url}", fetch, save)
    failed_media += len(errors) - before


for url in sorted(media_urls):
    media_part(url)

# ---- second pass: one more try for what a short outage broke ----
recovered = []
if retry_queue:
    queue, retry_queue = retry_queue, []
    print(f"--- Retry pass: {len(queue)} failed parts, waiting {RETRY_DELAY}s ---", flush=True)
    time.sleep(RETRY_DELAY)
    deadline = time.monotonic() + RETRY_PASS_LIMIT

    def retry(name, msg, fetch, save):
        global failed_media
        at = errors.index(msg)
        try:
            result = fetch()
        except DeadlineExceeded:
            errors[at] = f"{msg} (not retried: second pass time limit)"
            return
        except Exception as e:
            errors[at] = f"{name}: {describe(e)}"
            print(f"  ERROR: {errors[at]}", flush=True)
            return
        del errors[at]
        if name.startswith("media "):
            failed_media -= 1
        save(result)
        recovered.append(name)
        print(f"recovered: {name}", flush=True)

    already_saved = len(saved_files)
    for part in queue:
        if not part[0].startswith("media "):
            retry(*part)
    walk_content(saved_files[already_saved:])
    for part in queue:
        if part[0].startswith("media "):
            retry(*part)
    # media that only a recovered type or listing refers to; no further retry for these
    for url in sorted(media_urls - media_done):
        try:
            media_part(url)
        except DeadlineExceeded:
            fail(f"media {url}: not attempted, second pass time limit")
            failed_media += 1

media_total = 0
for _, _, files in os.walk(media_root):
    media_total += sum(1 for n in files if not n.endswith(".part"))
print(f"media referenced={len(media_urls)} new={new_files} already_present={existing} failed={failed_media} total_on_disk={media_total}", flush=True)

# ---- metadata ----
status = "ok" if not errors else "failed"
write_json(os.path.join(RUN, "_metadata.json"), {
    "timestamp": TS,
    "source": BASE,
    "status": status,
    "counts": counts,
    "media": {"referenced": len(media_urls), "downloaded_new": new_files,
              "already_present": existing, "failed": failed_media, "total_on_disk": media_total},
    "media_sources": {"content_walk_urls": len(walk_urls), "upload_library_files": library_count},
    "warnings": warnings,
    "errors": errors,
    "recovered": recovered,
})

# ---- retention (only after a successful run) ----
if status == "ok":
    pat = re.compile(r"^(\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2})$")
    cutoff = datetime.datetime.now() - datetime.timedelta(days=KEEP_DAYS)
    for name in sorted(os.listdir(OUT)):
        m = pat.match(name)
        p = os.path.join(OUT, name)
        if not m or name == TS or not os.path.isdir(p) or os.path.islink(p):
            continue
        try:
            when = datetime.datetime.strptime(name, "%Y-%m-%d_%H-%M-%S")
        except ValueError:
            continue
        if when < cutoff:
            shutil.rmtree(p)
            print(f"retention: removed {name}", flush=True)

if errors:
    print(f"BACKUP FAILED {len(errors)} errors")
    sys.exit(1)
print(f"BACKUP OK {RUN}")
PYEOF

exit "$rc"
