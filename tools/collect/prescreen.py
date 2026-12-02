#!/usr/bin/env python3
"""Fast pre-screen of one candidate stream URL (direct or via local mihomo proxy).

Usage: prescreen.py <url> [--proxy] [--seconds N]
Prints one JSON line: {ok, via, code, content_type, ttfb, bytes, kbps, kind, reason}
Direct success (audio bytes flowing) is what qualifies a channel for recording;
proxy-only success still qualifies (will be graded E centrally); both failing = F, drop.
"""
import argparse
import json
import re
import subprocess
import sys
import tempfile
import time
from pathlib import Path

UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"


def curl(url, proxy, seconds, extra=None):
    cmd = ["curl", "-s", "-L", "--max-time", str(seconds + 4), "-o", "-", "-D", "-",
           "-w", "\n__META__ %{http_code} %{content_type} %{time_starttransfer}",
           "-H", "Icy-MetaData: 1", "-H", "User-Agent: " + UA]
    if proxy:
        cmd += ["-x", proxy]
    if extra:
        cmd += extra
    cmd.append(url)
    t0 = time.time()
    try:
        out = subprocess.run(cmd, capture_output=True, timeout=seconds + 10).stdout
    except subprocess.TimeoutExpired:
        return {"ok": False, "reason": "timeout", "elapsed": round(time.time() - t0, 1), "bytes": 0}
    elapsed = max(time.time() - t0, 0.5)
    if b"__META__" not in out:
        return {"ok": False, "reason": "curl-failed", "elapsed": round(elapsed, 1), "bytes": 0}
    head, _, meta = out.rpartition(b"__META__")
    parts = meta.decode(errors="replace").split()
    code = int(parts[0]) if parts and parts[0].isdigit() else 0
    ctype = parts[1] if len(parts) > 1 else ""
    ttfb = float(parts[2]) if len(parts) > 2 and re.match(r"^[0-9.]+$", parts[2]) else -1
    body = head.split(b"\r\n\r\n", 1)[-1] if b"\r\n\r\n" in head else head.split(b"\n\n", 1)[-1]
    return {"ok": True, "code": code, "content_type": ctype, "ttfb": ttfb,
            "elapsed": round(elapsed, 1), "bytes": len(body), "head": head[:800]}


def sniff(body):
    if body[:3] == b"ID3" or (len(body) > 2 and body[0] == 0xFF and (body[1] & 0xE0) == 0xE0):
        return "mp3"
    if body[:4] == b"OggS":
        return "ogg"
    if body[:3] == b"\x1aE\xdf" or body[4:8] == b"ftyp":
        return "mp4/aac"
    if body[:4] == b"fLaC":
        return "flac"
    if body[:4] == b"RIFF":
        return "wav"
    if b"#EXTM3U" in body[:64]:
        return "hls"
    return "unknown"


def test(url, proxy, seconds):
    r = curl(url, proxy, seconds)
    if not r.get("ok"):
        return r, "unknown"
    kind = sniff(r.get("body", b"") if "body" in r else b"")
    return r, kind


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("url")
    ap.add_argument("--proxy", action="store_true", help="use local mihomo 127.0.0.1:7890")
    ap.add_argument("--seconds", type=int, default=10)
    args = ap.parse_args()
    proxy = "http://127.0.0.1:7890" if args.proxy else None

    def pull(n):
        return subprocess.run(["curl", "-s", "-L", "--max-time", str(n),
                               "-H", "User-Agent: " + UA] + (["-x", proxy] if proxy else []) + [args.url],
                              capture_output=True).stdout

    r = curl(args.url, proxy, args.seconds)
    kind = "unknown"
    if r.get("ok"):
        magic = pull(6)
        kind = sniff(magic if magic else b"")
        if kind == "hls":
            # Follow variant playlists (#EXT-X-STREAM-INF) down to a media playlist, then pull a segment.
            from urllib.parse import urlparse

            def resolve(u):
                if u.startswith("/"):
                    p = urlparse(args.url)
                    return f"{p.scheme}://{p.netloc}{u}"
                if not u.startswith("http"):
                    return args.url.rsplit("/", 1)[0] + "/" + u
                return u

            pl, target = magic.decode(errors="replace"), args.url
            for _ in range(3):  # master -> media playlist -> segment
                seg = next((ln.strip() for ln in pl.splitlines() if ln.strip() and not ln.startswith("#")), None)
                if not seg:
                    break
                target = resolve(seg)
                body = pull(8)
                if sniff(body) == "hls":
                    pl = body.decode(errors="replace")
                    continue
                r2 = curl(target, proxy, args.seconds)
                if r2.get("ok"):
                    r["bytes"] = max(r["bytes"], r2["bytes"])
                    r["code"] = r2.get("code", r["code"])
                    r["content_type"] = r2.get("content_type") or r["content_type"]
                    r["ttfb"] = r2.get("ttfb", r["ttfb"])
                    kind = "hls-segment"
                break

    audio_ct = (r.get("content_type") or "").startswith(("audio/", "application/ogg", "video/mp2t"))
    is_playlist = kind == "hls" or "mpegurl" in (r.get("content_type") or "")
    if is_playlist and kind not in ("mp3", "ogg", "mp4/aac", "flac", "wav"):
        kind = "hls"
    flowing = r.get("bytes", 0) >= 48 * 1024
    # Flowing audio data with an audio content-type is enough: some MP3/AAC streams start
    # with raw frames or interleave ICY metadata, so magic sniffing alone misses them.
    ct_flow = flowing and audio_ct and r.get("code") in (200, 206)
    seg_ok = kind in ("hls-segment",) and r.get("bytes", 0) > 8192
    ok = bool(r.get("ok") and r.get("code") in (200, 206) and (flowing and (kind != "unknown" or audio_ct) or seg_ok))
    if kind == "unknown" and ct_flow:
        kind = "audio-stream"
    if is_playlist and kind == "unknown":
        ok, kind = False, "hls-unverified"
    kbps = int(r.get("bytes", 0) * 8 / 1000 / r.get("elapsed", 1)) if ok else 0
    print(json.dumps({"ok": ok, "via": "proxy" if proxy else "direct", "code": r.get("code", 0),
                      "content_type": r.get("content_type", ""), "ttfb": r.get("ttfb", -1),
                      "bytes": r.get("bytes", 0), "kbps": kbps, "kind": kind,
                      "icy_name": (re.search(r"icy-name:\s*([^\r\n]*)", r.get("head", b"").decode(errors="replace"), re.I).group(1) if re.search(r"icy-name:", r.get("head", b"").decode(errors="replace"), re.I) else ""),
                      "reason": "" if ok else (r.get("reason") or "no-audio-or-not-flowing")}))


if __name__ == "__main__":
    main()
