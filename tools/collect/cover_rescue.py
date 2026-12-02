#!/usr/bin/env python3
"""Deep cover rescue for channels whose recorded cover URL failed to cache.

Reads incoming/cover-missing.json (list of {id,name,cover,origin,genre,genres,country,scene,source}).
Strategy per channel, in order:
  1. re-fetch the recorded cover URL (some failed only because the proxy hiccupped)
  2. favicon aggregators for the cover host / origin host, larger sizes first
  3. radio-browser.info lookup by name -> station logo (via proxy if needed)
  4. origin page og:image / apple-touch-icon scrape (text search in HTML)
No style-fallback generation here: that is a later, deliberate step.

Appends successful webp files into public/assets/covers/ and updates manifest.json
exactly like tools/cache-radio-covers.py does (same naming: sha256[:16].webp).
Writes progress to incoming/cover-rescue-result.jsonl for later merges.
"""
import hashlib
import io
import json
import re
import sys
import time
import urllib.parse
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import requests
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
ASSETS = ROOT / "public/assets"
COVERS = ASSETS / "covers"
MANIFEST = COVERS / "manifest.json"
WORKLIST = ROOT / "incoming/cover-missing.json"
RESULT = ROOT / "incoming/cover-rescue-result.jsonl"

PROXY = {"http": "http://127.0.0.1:7890", "https": "http://127.0.0.1:7890"}
UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
MAX_BYTES = 12 * 1024 * 1024

# Aggregators tried in order; {d} = domain. Sizes are the biggest commonly available.
FAVICON_SOURCES = [
    "https://www.google.com/s2/favicons?domain={d}&sz=128",
    "https://icons.duckduckgo.com/ip3/{d}.ico",
    "https://favicone.com/{d}?s=256",
    "https://favicon.im/{d}?larger=true",
    "https://unavatar.io/{d}",
    "https://api.faviconkit.com/{d}/144",
    "https://t1.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&url=https://{d}&size=128",
]


def session(proxy=True):
    s = requests.Session()
    s.trust_env = False  # we control the proxy explicitly
    if proxy:
        s.proxies.update(PROXY)
    s.headers.update({"User-Agent": UA, "Accept": "image/avif,image/webp,image/*,*/*;q=0.8"})
    return s


def fetch_image(s, url, timeout=(8, 20)):
    with s.get(url, stream=True, timeout=timeout, allow_redirects=True) as r:
        r.raise_for_status()
        ctype = (r.headers.get("Content-Type") or "").lower()
        if not (ctype.startswith("image/") or "octet-stream" in ctype):
            return None
        buf = io.BytesIO()
        total = 0
        for chunk in r.iter_content(chunk_size=64 * 1024):
            total += len(chunk)
            if total > MAX_BYTES:
                return None
            buf.write(chunk)
        data = buf.getvalue()
        if len(data) < 200:  # tiny placeholder / 1px
            return None
        return data


def to_webp(data):
    img = Image.open(io.BytesIO(data))
    img = img.convert("RGBA") if img.mode not in ("RGB", "RGBA") else img
    w, h = img.size
    side = min(w, h)
    img = img.crop(((w - side) // 2, (h - side) // 2, (w + side) // 2, (h + side) // 2)).resize((128, 128), Image.LANCZOS)
    out = io.BytesIO()
    img.save(out, "WEBP", quality=76, method=6)
    return out.getvalue()


def domain_of(url):
    try:
        return urllib.parse.urlsplit(url).netloc.replace("www.", "")
    except Exception:
        return ""


def html_meta_image(s, page_url):
    """og:image / twitter:image / apple-touch-icon from the station home page."""
    try:
        with s.get(page_url, stream=True, timeout=(8, 15), headers={"Accept": "text/html,*/*"}) as r:
            r.raise_for_status()
            buf = io.BytesIO()
            for chunk in r.iter_content(chunk_size=16 * 1024):
                buf.write(chunk)
                if buf.tell() > 400 * 1024:
                    break
            html = buf.getvalue().decode("utf-8", "replace")
    except Exception:
        return []
    found = []
    for prop in ("og:image", "twitter:image"):
        m = re.search(r'<meta[^>]+(?:property|name)=["\']' + prop + r'["\'][^>]+content=["\']([^"\']+)["\']', html, re.I)
        if not m:
            m = re.search(r'<meta[^>]+content=["\']([^"\']+)["\'][^>]+(?:property|name)=["\']' + prop + r'["\']', html, re.I)
        if m:
            found.append(urllib.parse.urljoin(page_url, m.group(1)))
    m = re.search(r'<link[^>]+rel=["\']apple-touch-icon[^"\']*["\'][^>]+href=["\']([^"\']+)["\']', html, re.I)
    if m:
        found.append(urllib.parse.urljoin(page_url, m.group(1)))
    return found


RB_CACHE = {}


def radiobrowser_logo(s, name):
    if name in RB_CACHE:
        return RB_CACHE[name]
    url = "https://de1.api.radio-browser.info/json/stations/search?limit=3&name=" + urllib.parse.quote(name)
    logo = ""
    try:
        with s.get(url, timeout=(8, 15), headers={"User-Agent": "DasRadio cover rescue/1.0"}) as r:
            r.raise_for_status()
            for st in r.json():
                u = (st.get("favicon") or "").strip()
                if u.startswith("http"):
                    logo = u
                    break
    except Exception:
        pass
    RB_CACHE[name] = logo
    return logo


def rescue_one(item, s_prox, s_dir):
    candidates = []
    cover_host = domain_of(item.get("cover") or "")
    origin = item.get("origin") or ""
    origin_host = domain_of(origin) if origin else ""
    # 1. recorded URL again
    if item.get("cover"):
        candidates.append(item["cover"])
    # 2. aggregators on both hosts
    for d in dict.fromkeys(filter(None, (origin_host, cover_host))):
        for tmpl in FAVICON_SOURCES:
            candidates.append(tmpl.format(d=d))
    # 3. origin page meta images
    if origin:
        for u in html_meta_image(s_dir, origin):
            candidates.append(u)
    # 4. radio-browser by name
    logo = radiobrowser_logo(s_prox, item["name"])
    if logo:
        candidates.append(logo)

    tried = set()
    for url in candidates:
        if url in tried:
            continue
        tried.add(url)
        for s in (s_prox, s_dir):
            try:
                data = fetch_image(s, url)
            except Exception:
                continue
            if not data:
                continue
            try:
                webp = to_webp(data)
            except Exception:
                continue
            name = hashlib.sha256(webp).hexdigest()[:16] + ".webp"
            path = COVERS / name
            if not path.exists():
                path.write_bytes(webp)
            return {"id": item["id"], "ok": True, "url": url, "webp": name}
    return {"id": item["id"], "ok": False, "tried": len(tried)}


def main():
    items = json.loads(WORKLIST.read_text())
    print(f"worklist: {len(items)} channels", flush=True)
    s_prox = session(True)
    s_dir = session(False)
    manifest = json.loads(MANIFEST.read_text())
    done_ids = set()
    if RESULT.exists():
        for line in RESULT.read_text().splitlines():
            try:
                done_ids.add(json.loads(line)["id"])
            except Exception:
                pass
    todo = [i for i in items if i["id"] not in done_ids]
    print(f"already rescued: {len(done_ids)}, to do: {len(todo)}", flush=True)

    ok = fail = 0
    with open(RESULT, "a") as out:
        def run(item):
            return item, rescue_one(item, s_prox, s_dir)

        with ThreadPoolExecutor(max_workers=10) as pool:
            for n, (item, res) in enumerate(pool.map(run, todo), 1):
                out.write(json.dumps(res, ensure_ascii=False) + "\n")
                if res["ok"]:
                    manifest[item["cover"]] = res["webp"]
                    ok += 1
                else:
                    fail += 1
                if n % 50 == 0:
                    out.flush()
                    MANIFEST.write_text(json.dumps(manifest, ensure_ascii=False, indent=0))
                    print(f"{n}/{len(todo)}  ok={ok} fail={fail}", flush=True)
    MANIFEST.write_text(json.dumps(manifest, ensure_ascii=False, indent=0))
    print(f"final: ok={ok} fail={fail} (of {len(todo)})", flush=True)


if __name__ == "__main__":
    main()
