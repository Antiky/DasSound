#!/usr/bin/env python3
"""Generate stylised fallback covers for channels with no recoverable artwork.

Reads incoming/cover-still-missing.json, draws a 128x128 WebP per channel:
genre-tinted diagonal gradient + channel initial. Content-addressed like the
normal pipeline (sha256[:16].webp) and registered in covers/manifest.json under
a synthetic local key that is also written into the station records via
incoming/cover-fallback-map.json (merged later by import_merge conventions).
"""
import hashlib
import io
import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2]
COVERS = ROOT / "public/assets/covers"
MANIFEST = COVERS / "manifest.json"
WORK = ROOT / "incoming/cover-still-missing.json"
OUT_MAP = ROOT / "incoming/cover-fallback-map.json"

# genre -> (top rgb, bottom rgb, text rgb)
PALETTE = {
    'ambient': ((46, 58, 89), (22, 28, 50), (216, 226, 255)),
    'chill': ((64, 108, 122), (28, 56, 68), (219, 242, 245)),
    'classical': ((139, 115, 78), (82, 66, 44), (255, 246, 224)),
    'edm': ((122, 42, 132), (58, 18, 66), (255, 205, 255)),
    'electronic': ((40, 70, 120), (16, 30, 56), (190, 220, 255)),
    'folk': ((110, 96, 56), (58, 50, 30), (255, 240, 200)),
    'hiphop': ((98, 46, 46), (48, 20, 20), (255, 215, 190)),
    'instrumental': ((86, 104, 120), (44, 56, 66), (226, 238, 250)),
    'jazz': ((44, 52, 96), (20, 24, 48), (226, 232, 255)),
    'latin': ((148, 66, 42), (84, 34, 20), (255, 228, 200)),
    'lofi': ((94, 70, 122), (44, 32, 60), (240, 226, 255)),
    'meditation': ((58, 92, 84), (26, 48, 44), (214, 244, 232)),
    'nature': ((52, 110, 74), (24, 58, 40), (220, 248, 228)),
    'noise': ((70, 70, 74), (36, 36, 40), (235, 235, 240)),
    'pop': ((132, 62, 110), (68, 28, 56), (255, 220, 242)),
    'rock': ((110, 44, 44), (54, 20, 20), (255, 222, 210)),
    'soul': ((112, 76, 52), (60, 38, 26), (255, 232, 210)),
    'soundtrack': ((56, 74, 110), (26, 34, 54), (214, 228, 255)),
    'variety': ((88, 88, 128), (44, 44, 68), (230, 230, 255)),
}
DEFAULT = ((74, 78, 92), (36, 38, 48), (232, 234, 244))

FONT_CANDIDATES = [
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
]


def font(size):
    for p in FONT_CANDIDATES:
        if Path(p).exists():
            return ImageFont.truetype(p, size)
    return ImageFont.load_default()


def make_cover(name, genre):
    top, bottom, txt = PALETTE.get(genre, DEFAULT)
    img = Image.new("RGB", (128, 128))
    px = img.load()
    for y in range(128):
        t = y / 127
        r = int(top[0] + (bottom[0] - top[0]) * t)
        g = int(top[1] + (bottom[1] - top[1]) * t)
        b = int(top[2] + (bottom[2] - top[2]) * t)
        for x in range(128):
            px[x, y] = (r, g, b)
    d = ImageDraw.Draw(img)
    initial = (name or "?").strip()[:1].upper()
    f = font(56)
    bbox = d.textbbox((0, 0), initial, font=f)
    w, h = bbox[2] - bbox[0], bbox[3] - bbox[1]
    d.text(((128 - w) / 2 - bbox[0], (128 - h) / 2 - bbox[1] - 6), initial, font=f, fill=txt)
    f2 = font(14)
    label = (genre or "radio").upper()
    b2 = d.textbbox((0, 0), label, font=f2)
    w2 = b2[2] - b2[0]
    d.text(((128 - w2) / 2 - b2[0], 100), label, font=f2, fill=(txt[0], txt[1], txt[2]))
    out = io.BytesIO()
    img.save(out, "WEBP", quality=76, method=6)
    return out.getvalue()


def main():
    items = json.loads(WORK.read_text())
    manifest = json.loads(MANIFEST.read_text())
    mapping = {}
    for it in items:
        webp = make_cover(it["name"], it.get("genre") or "")
        name = hashlib.sha256(webp).hexdigest()[:16] + ".webp"
        path = COVERS / name
        if not path.exists():
            path.write_bytes(webp)
        # synthetic manifest key: fallback-<id>; the merge step rewrites station.cover to this
        key = "fallback://" + it["id"]
        manifest[key] = name
        mapping[it["id"]] = key
    MANIFEST.write_text(json.dumps(manifest, ensure_ascii=False))
    OUT_MAP.write_text(json.dumps(mapping, ensure_ascii=False, indent=1))
    print(f"generated {len(mapping)} fallback covers -> {OUT_MAP.name}")


if __name__ == "__main__":
    main()
