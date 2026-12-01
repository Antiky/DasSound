#!/usr/bin/env python3
"""Download catalogue covers and store reusable 128px WebP thumbnails."""

import argparse
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor, as_completed
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import re
import subprocess
import tempfile
import threading
from urllib.parse import urlparse

from PIL import Image, ImageOps
import requests


SIZE = (128, 128)
FULL_FRAME = (0, 0, *SIZE)
MAX_BYTES = 12 * 1024 * 1024
Image.MAX_IMAGE_PIXELS = 60_000_000
OUTPUT_NAME = re.compile(r"[0-9a-f]{16}\.webp")
LOCAL_COVER = re.compile(r"/sound/assets/cover-originals/([0-9a-f]{16}\.png)")
LOCAL = threading.local()


def catalogue_covers(assets):
    code = """
        const { stations } = await import(process.argv[1]);
        console.log(JSON.stringify(stations.map(({id, cover}) => ({id, cover}))));
    """
    records = json.loads(subprocess.check_output([
        "node", "--input-type=module", "-e", code, (assets / "radio-catalog.js").as_uri(),
    ]))
    covers = defaultdict(list)
    for record in records:
        if record.get("cover"):
            covers[record["cover"]].append(record["id"])
    return records, covers


def download(url, direct):
    if not hasattr(LOCAL, "session"):
        LOCAL.session = requests.Session()
        LOCAL.session.trust_env = not direct
        LOCAL.session.headers["User-Agent"] = "Mozilla/5.0 (compatible; DasRadio cover cache)"
        LOCAL.session.headers["Accept"] = "image/avif,image/webp,image/*,*/*;q=0.4"
    with LOCAL.session.get(url, stream=True, timeout=(10, 20)) as response:
        response.raise_for_status()
        body = BytesIO()
        for chunk in response.iter_content(chunk_size=64 * 1024):
            body.write(chunk)
            if body.tell() > MAX_BYTES:
                raise ValueError("response exceeds 12 MiB")
        body.seek(0)
        return body


def cache_cover(url, output, host_limit, direct):
    local = LOCAL_COVER.fullmatch(url)
    if local:
        body = BytesIO((output.parent / "cover-originals" / local[1]).read_bytes())
    elif urlparse(url).scheme == "https":
        with host_limit:
            body = download(url, direct)
    else:
        raise ValueError("expected an HTTPS cover URL or a local cover original")
    return write_thumbnail(body, output)


def write_thumbnail(body, output):
    with Image.open(body) as original:
        if original.width * original.height > Image.MAX_IMAGE_PIXELS:
            raise ValueError("image exceeds 60 megapixels")
        image = ImageOps.exif_transpose(original).convert("RGBA")
    for _ in range(8):
        bounds = image.getchannel("A").getbbox()
        if not bounds:
            raise ValueError("cover is fully transparent")
        if image.size == SIZE and bounds == FULL_FRAME:
            break
        # A centered crop can reveal another empty edge in a transparent logo.
        image = ImageOps.fit(image.crop(bounds), SIZE, Image.Resampling.LANCZOS)
    else:
        raise ValueError("cover could not fill the thumbnail frame")
    webp = BytesIO()
    image.save(webp, "WEBP", quality=76, method=6)
    data = webp.getvalue()
    filename = sha256(data).hexdigest()[:16] + ".webp"
    target = output / filename
    if not target.exists():
        with tempfile.NamedTemporaryFile(dir=output, delete=False) as file:
            file.write(data)
        # Concurrent writes of the same thumbnail always contain identical bytes.
        temporary = Path(file.name)
        temporary.chmod(0o644)
        temporary.replace(target)
    return filename


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--assets", type=Path, default=Path("public/assets"))
    parser.add_argument("--refresh", action="store_true", help="re-download covers already cached")
    parser.add_argument("--direct", action="store_true", help="fetch without the environment's HTTP proxy")
    args = parser.parse_args()
    assets = args.assets.resolve()
    records, covers = catalogue_covers(assets)
    output = assets / "covers"
    output.mkdir(exist_ok=True)
    index = output / "manifest.json"
    previous = json.loads(index.read_text()) if index.is_file() else {}
    cached = {
        url: name for url, name in previous.items()
        if url in covers and OUTPUT_NAME.fullmatch(name) and (output / name).is_file()
    }
    pending = [url for url in covers if args.refresh or url not in cached]
    hosts = {url: urlparse(url).netloc for url in pending}
    host_limits = {host: threading.BoundedSemaphore(4) for host in set(hosts.values())}
    host_positions = defaultdict(int)

    def host_position(url):
        host = hosts[url]
        host_positions[host] += 1
        return host_positions[host]

    # Start requests across hosts before adding more work for any one source.
    pending.sort(key=host_position)
    errors = {}
    print(f"Checking {len(records)} channels, {len(covers)} cover URLs, {len(pending)} downloads.", flush=True)
    with ThreadPoolExecutor(max_workers=24) as pool:
        jobs = {pool.submit(cache_cover, url, output, host_limits[hosts[url]], args.direct): url for url in pending}
        for done, job in enumerate(as_completed(jobs), start=1):
            url = jobs[job]
            try:
                cached[url] = job.result()
            except (OSError, ValueError, requests.RequestException, Image.DecompressionBombError) as error:
                errors[url] = str(error)
            if done % 100 == 0:
                print(f"Checked {done}/{len(pending)} downloads.", flush=True)

    temporary = index.with_suffix(".tmp")
    temporary.write_text(json.dumps(cached, sort_keys=True, indent=2, ensure_ascii=False) + "\n")
    temporary.replace(index)
    for url, error in errors.items():
        print(f"{', '.join(covers[url])}\t{url}\t{error}")
    total = sum(len(covers[url]) for url in cached)
    print(f"{total}/{len(records)} channels cached in {len(set(cached.values()))} unique WebP files. "
          f"{len(errors)} downloads failed.")


if __name__ == "__main__":
    main()
