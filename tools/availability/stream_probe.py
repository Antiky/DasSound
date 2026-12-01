#!/usr/bin/env python3
"""Continuous-stream probe for one network path: this server directly, or through the local proxy.

For every channel of a batch it requests the audio the way the page's player does, keeps
reading for the observation window and stores one JSON record per channel and method under
<report-dir>/stream/<method>/. Re-running skips records already on disk.

Exit codes: 0 batch complete, 3 tests still missing (time budget reached or failures). The run
never takes longer than --max-seconds, so it fits a foreground call with a 600 s tool timeout.

    stream_probe.py --report-dir R --batch batches/batch-01.json [--methods direct,proxy]
                    [--window 120] [--concurrency 5] [--max-seconds 480]
    stream_probe.py --report-dir R --batch batches/batch-01.json --status
    stream_probe.py --report-dir R --batch batches/batch-01.json --summary
"""
import argparse
import http.client
import json
import os
import re
import socket
import ssl
import sys
import tempfile
import threading
import time
import traceback
import urllib.parse
import zlib
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from audioinfo import analyze, detect  # noqa: E402

PROXY = ("127.0.0.1", 7890)
EGRESS = {}                     # extra egresses, "method name" -> (proxy host, port), see --egress
METHOD_ORDER = ("direct", "proxy", "cn-gz", "cn-wh")
UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
CONNECT_TIMEOUT, FIRST_BYTE_TIMEOUT, IDLE_TIMEOUT = 15, 25, 20
HEAD_LIMIT = 512 * 1024            # bytes of a stream kept for codec parsing
FILE_CAP = 64 * 1024 * 1024        # never pull more than this from a downloadable file
TAIL_LIMIT = 256 * 1024            # last bytes of a file, where .m4a keeps its duration box
PREFILL, RESUME = 1.0, 1.0         # player model: seconds of audio needed to start / to recover
HLS_STARTED_POSITION = 3           # hls.js starts this many segments behind the live edge
METHODS = {"direct": "服务器本机直连", "proxy": "国外代理（香港）", "cn-gz": "国内入口 · 广州移动",
           "cn-wh": "国内入口 · 武汉移动"}
GOOD = ("ok", "complete", "partial")
HTTP_TEXT = {401: "HTTP 401 需要授权", 403: "HTTP 403 拒绝访问（可能限制地区或 IP）", 404: "HTTP 404 地址不存在",
             410: "HTTP 410 已下线", 429: "HTTP 429 请求过多"}
CODEC_TYPES = {"audio/mpeg": "MP3", "audio/mp3": "MP3", "audio/aac": "AAC", "audio/aacp": "HE-AAC", "audio/ogg": "Ogg",
               "application/ogg": "Ogg", "audio/flac": "FLAC", "audio/mp4": "AAC", "audio/x-m4a": "AAC",
               "audio/wav": "PCM", "audio/x-wav": "PCM", "audio/wave": "PCM", "audio/webm": "WebM", "audio/amr": "AMR"}
AUDIO_MAGIC = ("mpeg", "aac", "ogg", "flac", "mp4", "webm", "wav", "hls")
KEEP_HEADERS = ("content-type", "content-length", "content-range", "accept-ranges", "server", "location", "cache-control",
                "transfer-encoding", "www-authenticate", "icy-br", "ice-bitrate", "icy-name", "icy-url", "icy-genre", "icy-metaint")
PROXY_CODES = ("proxy", "proxy_connect", "proxy_error")
INCIDENT_FILE = "_incidents-{method}.jsonl"   # moments at which an egress refused a tunnel


class Failure(Exception):
    def __init__(self, code, detail):
        super().__init__(detail)
        self.code, self.detail = code, detail


class WindowEnd(Exception):
    pass


def ms(seconds):
    return round(seconds * 1000)


def time_margin():
    """Kept in hand at the end of a test's budget for a connection and a first byte that never come."""
    return CONNECT_TIMEOUT + FIRST_BYTE_TIMEOUT + 10


def classify(exc):
    if isinstance(exc, Failure):
        return exc.code, exc.detail
    if isinstance(exc, (socket.timeout, TimeoutError)):
        return "timeout", "读取超时（长时间无数据）"
    if isinstance(exc, ssl.SSLCertVerificationError):
        return "tls_cert", f"证书校验失败: {exc.verify_message}"
    if isinstance(exc, ssl.SSLError):
        return "tls", f"TLS 错误: {getattr(exc, 'reason', None) or exc}"
    if isinstance(exc, http.client.IncompleteRead):
        return "eof", "数据不完整（服务端提前关闭）"
    if isinstance(exc, http.client.HTTPException):
        return "protocol", f"HTTP 协议错误: {exc}"
    if isinstance(exc, ConnectionRefusedError):
        return "refused", "连接被拒绝"
    if isinstance(exc, ConnectionResetError):
        return "reset", "连接被重置"
    if isinstance(exc, socket.gaierror):
        return "dns", f"域名解析失败: {exc.strerror}"
    if isinstance(exc, BrokenPipeError):
        return "closed", "连接已关闭"
    if isinstance(exc, OSError):
        return f"os_{exc.errno}", f"网络错误: {exc.strerror or exc}"
    return "error", repr(exc)[:200]


def epoch(text):
    """Local-time timestamp of a record ("2026-11-30T12:20:14+0800")."""
    try:
        return time.mktime(time.strptime(text[:19], "%Y-%m-%dT%H:%M:%S"))
    except (TypeError, ValueError):
        return None


def log_incident(report_dir, method):
    with open(report_dir / "stream" / INCIDENT_FILE.format(method=method), "a") as handle:
        handle.write(json.dumps({"t": round(time.time(), 1)}) + "\n")


def proxy_incidents(report_dir, method):
    path = report_dir / "stream" / INCIDENT_FILE.format(method=method)
    moments = []
    if path.exists():
        for line in path.read_text().splitlines():
            try:
                moments.append(float(json.loads(line)["t"]))
            except (ValueError, KeyError, TypeError):
                continue
    return moments


def hit_proxy_restart(record, moments):
    """True when a failed proxy test overlaps a moment at which the proxy itself was down.
    A tunnel cut by the restarting proxy looks exactly like a station closing the stream."""
    start, end = epoch(record.get("started_at")), epoch(record.get("finished_at"))
    if start is None or end is None:
        return False
    return any(start <= moment + 30 and end >= moment - 200 for moment in moments)


def stored_methods(report_dir):
    """Egresses that have result folders, in a stable order."""
    folder = report_dir / "stream"
    names = [path.name for path in folder.iterdir() if path.is_dir() and not path.name.startswith("_")] if folder.exists() else []
    ordered = [name for name in METHOD_ORDER if name in names]
    return ordered + sorted(set(names) - set(ordered))


def error_text(error):
    return (getattr(error, "strerror", None) or str(error)).strip()


def tcp_code(error):
    if error is None:
        return "tcp"
    if isinstance(error, socket.timeout) or error.errno in (getattr(socket, "ETIMEDOUT", 110), 110):
        return "timeout"
    if error.errno in (getattr(socket, "ECONNREFUSED", 111), 111):
        return "refused"
    if error.errno in (getattr(socket, "ENETUNREACH", 101), getattr(socket, "EHOSTUNREACH", 113), 101, 113):
        return "unreachable"
    return "tcp"


TLS_CONTEXT = ssl.create_default_context()
GEO_LOOKUPS = ("https://ipinfo.io/json", "https://api.ip.sb/geoip", "https://ipapi.co/json")


class Session:
    """Keep-alive HTTP client over one socket, optionally tunnelled through the local proxy."""

    def __init__(self, via, timeout=None):
        self.via, self.timeout = via, timeout or CONNECT_TIMEOUT
        self.conn = None
        self.sock = None
        self.key = None
        self.timing = {"dns": 0, "tcp": 0, "tls": 0, "requests": 0, "reconnects": 0}

    def close(self):
        if self.conn is not None:
            try:
                self.conn.close()
            except Exception:
                pass
        self.conn = None

    def connect(self, parts):
        host = parts.hostname
        port = parts.port or (443 if parts.scheme == "https" else 80)
        if self.conn is not None:
            self.timing["reconnects"] += 1
        self.close()
        sock = None
        for _ in range(3):
            leftover = b""
            started = time.monotonic()
            if self.via != "direct":
                try:
                    sock = socket.create_connection(EGRESS.get(self.via, PROXY), timeout=self.timeout)
                    sock.sendall(f"CONNECT {host}:{port} HTTP/1.1\r\nHost: {host}:{port}\r\n\r\n".encode())
                    reply = b""
                    while b"\r\n\r\n" not in reply:
                        part = sock.recv(4096)
                        if not part:
                            break
                        reply += part
                except OSError as exc:
                    if sock is not None:
                        sock.close()
                        sock = None
                    raise Failure("proxy", f"本地代理不可用: {exc.strerror or exc}")
                head, _, leftover = reply.partition(b"\r\n\r\n")
                status = head.split(b"\r\n", 1)[0]
                if b" 200" not in status:
                    sock.close()
                    sock = None
                    raise Failure("proxy_connect", f"代理 CONNECT 失败: {status.decode(errors='replace')}")
                self.timing["tcp"] += ms(time.monotonic() - started)
            else:
                try:
                    infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
                except socket.gaierror as exc:
                    raise Failure("dns", f"域名解析失败: {exc.strerror}")
                self.timing["dns"] += ms(time.monotonic() - started)
                connecting = time.monotonic()
                # IPv4 first: that is how nearly every listener reaches a stream.
                unique = list(dict.fromkeys(item[4][:2] for item in infos))
                addresses = [address for address in unique if ":" not in address[0]] or unique
                last = None
                for address in addresses[:2]:
                    try:
                        sock = socket.create_connection(address, timeout=self.timeout)
                        break
                    except OSError as exc:
                        last = last or exc
                self.timing["tcp"] += ms(time.monotonic() - connecting)
                if sock is None:
                    raise Failure(tcp_code(last), f"连接失败: {error_text(last) if last else '没有可用地址'}")
            if leftover:
                # The target spoke before we did; start over on a clean tunnel.
                sock.close()
                sock = None
                continue
            if parts.scheme == "https":
                handshaking = time.monotonic()
                try:
                    sock = TLS_CONTEXT.wrap_socket(sock, server_hostname=host)
                except ssl.SSLCertVerificationError as exc:
                    raise Failure("tls_cert", f"证书校验失败: {exc.verify_message}")
                except (ssl.SSLError, OSError) as exc:
                    raise Failure("tls", f"TLS 握手失败: {getattr(exc, 'reason', None) or exc.strerror or exc}")
                self.timing["tls"] += ms(time.monotonic() - handshaking)
            conn = http.client.HTTPConnection(host, port, timeout=self.timeout)
            conn.sock = sock
            self.conn, self.sock, self.key = conn, sock, (parts.scheme, host, port)
            return
        raise Failure("protocol", "目标在握手前发送了数据")

    def get(self, url, headers=None, method="GET"):
        """GET with redirects; reuses the tunnel while the host is unchanged and the socket alive."""
        headers = {"User-Agent": UA, "Accept": "*/*", "Accept-Encoding": "identity", **(headers or {})}
        started = time.monotonic()
        fresh = False
        for _ in range(6):
            parts = urllib.parse.urlsplit(url)
            key = (parts.scheme, parts.hostname, parts.port or (443 if parts.scheme == "https" else 80))
            if self.conn is None or self.key != key:
                self.connect(parts)
                fresh = True
            self.timing["requests"] += 1
            target = (parts.path or "/") + (f"?{parts.query}" if parts.query else "")
            try:
                self.conn.sock.settimeout(self.timeout)
                self.conn.request(method, target, headers=headers)
                response = self.conn.getresponse()
            except Failure:
                raise
            except Exception as exc:
                code, detail = classify(exc)
                if not fresh and code not in ("timeout",):
                    # A pooled connection the server closed meanwhile is not a channel failure.
                    self.close()
                    continue
                raise Failure(code, detail)
            fresh = False
            if 300 <= response.status < 400 and response.getheader("location"):
                response.read()
                url = urllib.parse.urljoin(url, response.getheader("location"))
                continue
            response.started = started
            return response
        raise Failure("redirect", "重定向次数过多")


def read_body(session, response, started, deadline, head_limit=HEAD_LIMIT, cap=None, tail_limit=TAIL_LIMIT):
    """Collects arrival times (seconds since the request started) until deadline, EOF or error."""
    events, head, tail, total, outcome, error = [], bytearray(), bytearray(), 0, "window", None
    while True:
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            break
        if cap is not None and total >= cap:
            outcome = "cap"
            break
        try:
            # Before the first byte the player only waits FIRST_BYTE_TIMEOUT, not the whole window.
            wait = min(FIRST_BYTE_TIMEOUT if not events else IDLE_TIMEOUT, remaining)
            session.sock.settimeout(wait)
            chunk = response.read1(65536)
        except Exception as exc:
            # A timeout that merely ran into the end of the window means the stream was still open.
            if isinstance(exc, (socket.timeout, TimeoutError)) and remaining <= wait + 0.05:
                break
            code, detail = classify(exc)
            outcome, error = "error", {"code": code, "detail": detail}
            break
        if not chunk:
            outcome = "eof"
            break
        total += len(chunk)
        events.append((time.monotonic() - started, len(chunk)))
        if len(head) < head_limit:
            head += chunk[:head_limit - len(head)]
        tail += chunk
        if len(tail) > tail_limit:
            del tail[:-tail_limit]
    first = events[0][0] if events else None
    last = events[-1][0] if events else None
    return {"events": events, "head": bytes(head), "tail": bytes(tail), "bytes": total, "outcome": outcome, "error": error,
            "first_byte_s": round(first, 2) if first is not None else None,
            "last_byte_s": round(last, 2) if last is not None else None,
            "kbps_avg": round(total * 8 / (last - first) / 1000, 1) if events and last - first >= 2 else None}


def simulate(events, until, complete=False, bitrate_kbps=None, bps=1.0):
    """A <audio>-like buffer: playback starts once PREFILL seconds are buffered and resumes after
    RESUME seconds whenever the buffer runs dry. Arrival times are seconds since the request and
    each event is a number of bytes, converted with bitrate_kbps, or a number of seconds (bps=1)."""
    empty = {"started": None, "play_s": 0.0, "stall_s": 0.0, "stall_count": 0, "score": None, "end_buffer_s": 0.0}
    if not events or (bitrate_kbps is not None and not bitrate_kbps):
        return empty
    if bitrate_kbps is not None:
        bps = bitrate_kbps * 1000 / 8
    state = {"buffer": 0.0, "playing": False, "started": None, "stall_start": None, "play": 0.0, "stall": 0.0,
             "stalls": 0, "previous": 0.0}

    def advance(to):
        step = max(0.0, to - state["previous"])
        if state["playing"]:
            consumed = min(step, state["buffer"])
            state["play"] += consumed
            state["buffer"] -= consumed
            if state["buffer"] <= 1e-9 and step - consumed > 1e-9:
                state["playing"] = False
                state["stall_start"] = state["previous"] + consumed
                state["stall"] += step - consumed
        elif state["stall_start"] is not None:
            state["stall"] += step

    for moment, size in events:
        advance(moment)
        state["buffer"] += size / bps
        if not state["playing"] and state["buffer"] >= (PREFILL if state["started"] is None else RESUME):
            state["playing"] = True
            if state["started"] is None:
                state["started"] = moment
            else:
                state["stalls"] += 1
                state["stall_start"] = None
        state["previous"] = moment
    if complete:
        # The file is fully downloaded: whatever is buffered plays to its end.
        state["play"] += state["buffer"]
        state["buffer"] = 0.0
    else:
        advance(max(until, state["previous"]))
    total = state["play"] + state["stall"]
    return {"started": None if state["started"] is None else round(state["started"], 2),
            "play_s": round(state["play"], 2), "stall_s": round(state["stall"], 2), "stall_count": state["stalls"],
            "score": round(100 * state["play"] / total, 1) if state["started"] is not None and total else None,
            "end_buffer_s": round(state["buffer"], 2)}


def verdict(score):
    if score is None:
        return "未起播"
    if score >= 97:
        return "流畅"
    if score >= 80:
        return "轻微卡顿"
    if score >= 50:
        return "明显卡顿"
    return "严重卡顿"


def http_text(status):
    return HTTP_TEXT.get(status, f"HTTP {status} 服务端错误" if status >= 500 else f"HTTP {status}")


def is_audio_response(head, content_type):
    ctype = (content_type or "").split(";")[0].strip().lower()
    return (detect(head) if head else None) in AUDIO_MAGIC or ctype.startswith("audio/") or ctype in (
        "application/ogg", "application/vnd.apple.mpegurl", "application/x-mpegurl", "video/mp2t", "application/mp4")


def describe_audio(head, headers, catalog_kbps, tail=b"", size=None):
    """Measured bitrate wins; declared values only fill in when the bytes cannot be parsed."""
    ctype = (headers.get("content-type") or "").split(";")[0].strip().lower()
    icy = headers.get("icy-br") or headers.get("ice-bitrate")
    info = analyze(head, tail, size) if head else None
    audio = {"codec": None, "bitrate_kbps": None, "source": None, "sample_rate": None, "channels": None,
             "vbr": None, "content_type": ctype or None, "icy_br": int(icy) if icy and icy.isdigit() else None,
             "catalog_kbps": catalog_kbps, "magic": detect(head) if head else None}
    if info:
        audio.update({key: info.get(key) for key in ("codec", "bitrate_kbps", "sample_rate", "channels", "vbr")})
        if info.get("bitrate_kbps"):
            audio["source"] = "file-size" if info.get("container_bitrate") else "frames"
    if ctype == "audio/aacp" and audio["codec"] in (None, "AAC"):
        audio["codec"] = "HE-AAC"
        # ADTS carries the core rate; SBR doubles it on output.
        if audio["sample_rate"] and audio["sample_rate"] <= 24000:
            audio["sample_rate"] *= 2
    if audio["bitrate_kbps"] is None and audio["icy_br"]:
        audio["bitrate_kbps"], audio["source"] = float(audio["icy_br"]), "icy-br"
    if audio["codec"] is None:
        audio["codec"] = CODEC_TYPES.get(ctype)
    if audio["bitrate_kbps"] is None and catalog_kbps:
        audio["bitrate_kbps"], audio["source"] = float(catalog_kbps), "catalog"
    if audio["bitrate_kbps"] is None:
        audio["bitrate_kbps"], audio["source"] = 128.0, "assumed"
    channels = audio["channels"]
    audio["label"] = " ".join(part for part in (
        audio["codec"], f"{audio['bitrate_kbps']:g} kbps",
        f"{audio['sample_rate'] / 1000:g} kHz" if audio["sample_rate"] else None,
        None if not channels else ("单声道" if channels == 1 else f"{channels} 声道")) if part)
    return audio


def gaps_and_buckets(events, window):
    """Arrival gaps after the first byte, plus a per-second byte histogram."""
    gaps, previous, longest = [], None, 0.0
    for moment, _ in events:
        if previous is not None:
            longest = max(longest, moment - previous)
            if moment - previous > 1.0:
                gaps.append([round(previous, 1), round(moment - previous, 1)])
        previous = moment
    buckets = [0] * int(window + 1.5)
    for moment, size in events:
        buckets[min(int(moment), len(buckets) - 1)] += size
    return {"max_gap_s": round(longest, 2), "gaps_over_1s": len(gaps),
            "gaps_over_2s": sum(1 for _, length in gaps if length >= 2), "gaps": gaps[:40]}, buckets


def fetch(session, url, window, is_file, catalog_kbps=None):
    """One attempt at one URL: connect, read until the window closes and judge what came back."""
    started = time.monotonic()
    deadline = started + window
    record = {"url": url, "outcome": "failed"}
    try:
        response = session.get(url, {"Range": "bytes=0-"} if is_file else None)
    except Failure as exc:
        return {**record, "code": exc.code, "detail": exc.detail, "timing": dict(session.timing)}
    except Exception as exc:
        code, detail = classify(exc)
        return {**record, "code": code, "detail": detail, "timing": dict(session.timing)}
    headers = {key.lower(): value for key, value in response.getheaders()}
    record.update({
        "status": response.status,
        "headers": {key: value for key, value in headers.items() if key in KEEP_HEADERS},
        "ttfb_ms": ms(time.monotonic() - response.started),
        "timing": dict(session.timing),
    })
    if response.status >= 400:
        session.close()
        return {**record, "outcome": "http", "code": f"http_{response.status}", "detail": http_text(response.status)}
    length, content_range = headers.get("content-length"), headers.get("content-range", "")
    total_in_range = content_range.rsplit("/", 1)[1] if "/" in content_range else ""
    size = int(total_in_range) if total_in_range.isdigit() else int(length) if length and length.isdigit() else None
    body = read_body(session, response, started, deadline, cap=FILE_CAP if is_file else None)
    session.close()
    events, head, state = body["events"], body["head"], body["outcome"]
    record.update({key: body[key] for key in ("bytes", "first_byte_s", "last_byte_s", "kbps_avg")})
    if not events:
        if body["error"]:
            return {**record, "code": body["error"]["code"], "detail": body["error"]["detail"]}
        if state == "eof":
            return {**record, "code": "closed_empty", "detail": "连接建立但未收到任何数据就被关闭"}
        return {**record, "code": "no_data", "detail": "收到响应头但在超时内没有任何音频数据"}
    if not is_audio_response(head, headers.get("content-type")):
        kind = headers.get("content-type") or "无类型"
        return {**record, "outcome": "non_audio", "code": "non_audio", "detail": f"返回的不是音频（{kind}，可能是网页或错误提示）"}
    complete = is_file and (state == "eof" or (size is not None and body["bytes"] >= size))
    audio = describe_audio(head, headers, catalog_kbps, body["tail"], size if complete else None)
    smooth = simulate(events, window, complete=complete, bitrate_kbps=audio["bitrate_kbps"])
    gap, buckets = gaps_and_buckets(events, window)
    if is_file:
        outcome = "complete" if complete else "partial" if state in ("window", "cap") else "died_error"
    else:
        outcome = "ok" if state in ("window", "cap") else "died_eof" if state == "eof" else "died_error"
    alive = (body["last_byte_s"] or 0) - (body["first_byte_s"] or 0)
    if outcome.startswith("died"):
        record["detail"] = (f"收到 {body['bytes'] // 1024} KB 后连接被对端关闭" if outcome == "died_eof"
                            else f"收到 {body['bytes'] // 1024} KB 后中断: {body['error']['detail'] if body['error'] else '未知'}")
        record["code"] = outcome
    record.update({
        "outcome": outcome, "complete": complete, "size_total": size, "error": body["error"],
        "content_type": audio["content_type"], "audio": audio, "buckets": buckets,
        "smoothness": {**smooth, **gap, "verdict": verdict(smooth["score"])},
    })
    return record


def parse_playlist(text):
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    if not lines or not lines[0].startswith("#EXTM3U"):
        return None
    playlist = {"variants": [], "segments": [], "target_duration": None, "media_sequence": 0, "end_list": False, "map": None}
    pending, pending_duration = None, 0.0
    for line in lines:
        tag, _, value = line.partition(":")
        if tag == "#EXT-X-STREAM-INF":
            pending = dict(re.findall(r'([A-Z0-9-]+)=("[^"]*"|[^,]*)', value))
        elif tag == "#EXTINF":
            try:
                pending_duration = float(value.split(",")[0])
            except ValueError:
                pending_duration = 0.0
        elif tag == "#EXT-X-TARGETDURATION":
            playlist["target_duration"] = int(value) if value.isdigit() else None
        elif tag == "#EXT-X-MEDIA-SEQUENCE":
            playlist["media_sequence"] = int(value) if value.lstrip("-").isdigit() else 0
        elif tag == "#EXT-X-ENDLIST":
            playlist["end_list"] = True
        elif tag == "#EXT-X-MAP":
            playlist["map"] = dict(re.findall(r'([A-Z0-9-]+)=("[^"]*"|[^,]*)', value)).get("URI", "").strip('"') or None
        elif not line.startswith("#"):
            if pending is not None:
                pending["uri"] = line
                playlist["variants"].append(pending)
                pending = None
            else:
                playlist["segments"].append({"uri": line, "duration": pending_duration})
            pending_duration = 0.0
    return playlist


def hls_attempt(session, url, window, catalog_kbps=None):
    """Loads the manifest like hls.js, then follows the media playlist downloading every new segment."""
    started = time.monotonic()
    deadline = started + window
    record = {"url": url, "outcome": "failed", "segments": []}
    stats = {"playlist_fetches": 0, "playlist_failures": 0, "max_playlist_gap_s": 0.0, "segments_seen": 0,
             "segments_ok": 0, "segments_failed": 0, "segment_bytes": 0, "audio_seconds": 0.0}
    flow = {"events": [], "buckets": [0] * int(window + 1.5), "failure": None, "last_ok": started, "consecutive": 0}

    def playlist_text(target):
        response = session.get(target)
        if response.status >= 400:
            session.close()
            raise Failure(f"http_{response.status}", http_text(response.status))
        text = response.read(262144).decode("utf-8", "replace")
        stats["playlist_fetches"] += 1
        now = time.monotonic()
        stats["max_playlist_gap_s"] = round(max(stats["max_playlist_gap_s"], now - flow["last_ok"]), 1)
        flow["last_ok"] = now
        return text, {key.lower(): value for key, value in response.getheaders()}, response.status

    def load(target, prefix=""):
        try:
            text, headers, status = playlist_text(target)
        except Failure as exc:
            session.close()
            return None, f"{exc.code}: {prefix}{exc.detail}"
        except Exception as exc:
            code, detail = classify(exc)
            session.close()
            return None, f"{code}: {prefix}{detail}"
        playlist = parse_playlist(text)
        if playlist is None:
            session.close()
            return None, "non_audio: " + prefix + "清单地址返回的不是 HLS 播放清单"
        return (playlist, headers, status), None

    loaded, problem = load(url)
    if loaded is None:
        return {**record, "code": problem.split(":")[0], "detail": problem.split(": ", 1)[1], "timing": dict(session.timing)}
    playlist, headers, status = loaded
    record.update({"status": status, "ttfb_ms": ms(time.monotonic() - started), "timing": dict(session.timing),
                   "headers": {key: value for key, value in headers.items() if key in KEEP_HEADERS}})
    variants, media_url = playlist["variants"], url
    if variants:
        # Same starting rule as hls.js' default estimate: the best level at or under 500 kb/s.
        affordable = [variant for variant in variants if (variant.get("BANDWIDTH") or "").isdigit() and int(variant["BANDWIDTH"]) <= 500000]
        chosen = max(affordable, key=lambda variant: int(variant["BANDWIDTH"])) if affordable else variants[0]
        media_url = urllib.parse.urljoin(url, chosen["uri"])
        loaded, problem = load(media_url, "子清单: ")
        if loaded is None:
            return {**record, "code": problem.split(":")[0], "detail": problem.split(": ", 1)[1]}
        playlist = loaded[0]
    declared = sorted({int(variant["BANDWIDTH"]) // 1000 for variant in variants if (variant.get("BANDWIDTH") or "").isdigit()})
    vod = playlist["end_list"]
    target = playlist["target_duration"] or max((segment["duration"] for segment in playlist["segments"]), default=6.0) or 6.0
    poll = min(max(target / 2, 1.0), 5.0)
    next_sequence = playlist["media_sequence"] + (0 if vod else max(0, len(playlist["segments"]) - HLS_STARTED_POSITION))
    finished_at = None
    try:
        if playlist["map"]:
            response = session.get(urllib.parse.urljoin(media_url, playlist["map"]))
            response.read(8 * 1024 * 1024)
        while True:
            if time.monotonic() >= deadline:
                raise WindowEnd
            for offset, segment in enumerate(playlist["segments"]):
                sequence = playlist["media_sequence"] + offset
                if sequence < next_sequence:
                    continue
                if time.monotonic() >= deadline:
                    raise WindowEnd
                stats["segments_seen"] += 1
                moment = time.monotonic() - started
                error, size = None, 0
                try:
                    response = session.get(urllib.parse.urljoin(media_url, segment["uri"]))
                    if response.status >= 400:
                        session.close()
                        raise Failure(f"http_{response.status}", f"{http_text(response.status)}（分片）")
                    session.sock.settimeout(min(30, max(5, 2 * segment["duration"])))
                    data = response.read(32 * 1024 * 1024)
                    size = len(data)
                    length = response.getheader("content-length") or ""
                    if length.isdigit() and size < int(length):
                        session.close()
                        raise Failure("truncated", f"分片不完整（收到 {size}/{length} 字节）")
                except Failure as exc:
                    error = f"{exc.code}: {exc.detail}"
                except Exception as exc:
                    code, detail = classify(exc)
                    error = f"{code}: {detail}"
                    session.close()
                done = time.monotonic() - started
                stats["segments_failed" if error else "segments_ok"] += 1
                record["segments"].append([sequence, round(moment, 1), round(done - moment, 1), size, error])
                if error is None:
                    stats["segment_bytes"] += size
                    stats["audio_seconds"] += segment["duration"]
                    flow["events"].append((done, segment["duration"]))
                    flow["buckets"][min(int(done), len(flow["buckets"]) - 1)] += size
                next_sequence = sequence + 1
            if vod:
                finished_at = round(time.monotonic() - started, 1)
                break
            leave = min(deadline, time.monotonic() + poll)
            while time.monotonic() < leave:
                time.sleep(min(0.25, max(0.01, leave - time.monotonic())))
            if time.monotonic() >= deadline:
                raise WindowEnd
            loaded, problem = load(media_url)
            if loaded is not None:
                playlist = loaded[0]
                flow["consecutive"] = 0
            else:
                # The playlist itself stopped answering; keep retrying for the rest of the window.
                flow["failure"], flow["consecutive"] = problem, flow["consecutive"] + 1
                stats["playlist_failures"] += 1
                time.sleep(min(2.0, max(0.0, deadline - time.monotonic())))
                if flow["consecutive"] >= 3:
                    break
    except WindowEnd:
        pass
    finally:
        session.close()
    events = flow["events"]
    if not events:
        return {**record, "code": flow["failure"].split(":")[0] if flow["failure"] else "no_segments",
                "detail": flow["failure"] or "清单可用但窗口内没有取到任何音频分片", **stats}
    died = bool(flow["failure"] and flow["consecutive"] >= 3)
    kbps = round(stats["segment_bytes"] * 8 / stats["audio_seconds"] / 1000, 1)
    label = f"HLS {kbps:g} kbps（含封装开销"
    label += f"；清单声明 {min(declared)}–{max(declared)} kbps）" if len(declared) > 1 else (
        f"；清单声明 {declared[0]} kbps）" if declared else "）")
    smooth = simulate(events, window, complete=bool(vod))
    gap, _ = gaps_and_buckets(events, window)
    span = events[-1][0] - events[0][0]
    record.update(stats)
    record.update({
        "outcome": "complete" if vod else "died_error" if died else "ok", "vod": vod or None,
        "finished_at": finished_at, "error": flow["failure"] if died else None,
        "audio": {"codec": "HLS", "bitrate_kbps": kbps, "source": "segments", "sample_rate": None, "channels": None,
                  "vbr": None, "declared_kbps": declared, "catalog_kbps": catalog_kbps, "label": label},
        "smoothness": {**smooth, **gap, "verdict": verdict(smooth["score"])},
        "buckets": flow["buckets"],
        "kbps_avg": round(stats["segment_bytes"] * 8 / span / 1000, 1) if span > 2 else None,
    })
    return record


def compact(attempt, role):
    """Attempt summary without bulky internals."""
    return {**attempt, "role": role, "buckets": None}


def plan_for(channel):
    """The URLs the page's player tries, in its order."""
    plan = [(channel["url"], "primary")]
    if channel.get("fallback") and channel["fallback"] != channel["url"]:
        plan.append((channel["fallback"], "fallback"))
    return plan


def span_of(attempts):
    return max((attempt.get("last_byte_s") or 0) for attempt in attempts) if attempts else 0


def ladder(channel, method, window, attempt_function, budget_end=None, extra_retries=0):
    """primary -> fallback -> retry; stop at the first attempt that streams.

    `extra_retries` adds further whole attempts for a final, more patient pass; those retries get the
    full window again instead of 60 seconds. With a budget_end, each attempt's window shrinks to what
    is left (time_margin() is kept for handshakes and timeouts)."""
    session = Session(method)
    attempts = []

    def left():
        if budget_end is None:
            return window
        return max(0.0, min(window, budget_end - time.monotonic() - time_margin()))

    def run(url, role, seconds):
        try:
            attempt = attempt_function(session, url, max(20, int(seconds)))
        except Exception as exc:  # a harness problem must not sink the whole batch
            attempt = {"url": url, "outcome": "failed", "code": "harness", "detail": repr(exc)[:240]}
        attempt["role"] = role
        attempt["window"] = int(max(20, seconds))
        attempts.append(attempt)

    try:
        run(channel["url"], "primary", left())
        for url, role in plan_for(channel)[1:]:
            if attempts[-1]["outcome"] in GOOD:
                break
            # A first attempt that streamed for a while leaves a shorter window for the fallback.
            seconds = min(60 if span_of(attempts) > 40 else window, left())
            if seconds < 20:
                break
            run(url, role, seconds)
        retries = 1 + max(0, extra_retries)
        for _ in range(retries):
            if attempts and attempts[-1]["outcome"] in GOOD:
                break
            seconds = min(window if extra_retries else 60, left())
            if seconds < 20:
                break
            time.sleep(4)
            run(channel["url"], "retry", seconds)
    finally:
        session.close()
    roles = [role for _, role in plan_for(channel)] + ["retry"] * retries
    for attempt, role in zip(attempts, roles):
        attempt["role"] = role
    return attempts


def ladder_cut(channel, attempts):
    """True when the primary failed and time ran out before the fallback/retry could be tried."""
    if not attempts or attempts[-1]["outcome"] in GOOD:
        return False
    planned = len(plan_for(channel)) + 1
    return len(attempts) < planned


def test_playlist(channel, method, window):
    """Up to three sampled tracks of the playlist, each with its own connection."""
    samples = channel.get("trackSamples") or []
    results = [None] * len(samples)

    def run(index):
        session = Session(method)
        try:
            results[index] = fetch(session, samples[index]["url"], window, True, channel["bitrate"])
        except Exception as exc:
            results[index] = {"url": samples[index]["url"], "outcome": "failed", "code": "harness", "detail": repr(exc)[:240]}
        finally:
            session.close()

    threads = [threading.Thread(target=run, args=(index,)) for index in range(len(samples))]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    return results


def track_summary(attempt):
    """Per-track view of one sampled playlist track."""
    if attempt is None:
        return {"outcome": "missing"}
    keys = ("url", "outcome", "code", "detail", "status", "size_total", "bytes", "first_byte_s", "kbps_avg")
    audio = attempt.get("audio") or {}
    smooth = attempt.get("smoothness") or {}
    return {**{key: attempt.get(key) for key in keys},
            "audio": {key: audio.get(key) for key in ("codec", "bitrate_kbps", "source", "sample_rate", "channels", "label")},
            "smoothness": {key: smooth.get(key) for key in ("score", "verdict", "started", "play_s", "stall_s", "stall_count")}}


def summarize_playlist(attempts):
    """A playlist channel works like the page's player: a failing track is skipped, the rest play on."""
    good = [attempt for attempt in attempts if attempt and attempt["outcome"] in GOOD]
    summary = {"connectivity": {"ok": bool(good), "verdict": None, "code": None, "detail": None},
               "smoothness": {"score": None, "verdict": "未起播"}, "audio": None,
               "tracks": [track_summary(attempt) for attempt in attempts]}
    if good:
        broken = len(attempts) - len(good)
        summary["connectivity"].update(code="ok" if not broken else "partial",
                                       verdict="连通" if not broken else f"连通（{len(good)}/{len(attempts)} 首采样曲目可用）")
        scored = [attempt for attempt in good if attempt["smoothness"]["score"] is not None]
        worst = min(scored, key=lambda attempt: attempt["smoothness"]["score"]) if scored else good[0]
        summary["smoothness"] = {**worst["smoothness"], "verdict": worst["smoothness"]["verdict"]}
        summary["smoothness"]["track_scores"] = [attempt["smoothness"].get("score") for attempt in good]
        rates = sorted({attempt["audio"]["bitrate_kbps"] for attempt in good})
        codecs = sorted({attempt["audio"]["codec"] for attempt in good if attempt["audio"]["codec"]})
        first = good[0]["audio"]
        label = first["label"]
        if len(rates) > 1:
            label = f"{'/'.join(codecs) or first['codec']} {'/'.join(f'{rate:g}' for rate in rates)} kbps（各采样曲目不同）"
        summary["audio"] = {**first, "codec": "/".join(codecs) or first["codec"],
                            # The midpoint stands in for ordering; the label keeps the real range.
                            "bitrate_kbps": rates[0] if len(rates) == 1 else round((rates[0] + rates[-1]) / 2, 1),
                            "bitrate_min_kbps": rates[0], "bitrate_max_kbps": rates[-1], "label": label}
    else:
        first = next((attempt for attempt in attempts if attempt), None)
        reason = (first.get("detail") or first.get("code")) if first else "没有可测的曲目"
        summary["connectivity"].update(verdict=f"不通：{reason}", code=(first.get("code") if first else None) or "no_tracks",
                                        detail="; ".join(f"{attempt.get('code')}" for attempt in attempts if attempt)[:300])
    return summary


def test_channel(channel, method, window, exit_details, budget_end=None, extra_retries=0):
    record = {"station": channel["id"], "name": channel["name"], "mode": channel["mode"], "method": method,
              "method_label": METHODS.get(method, method), "exit": exit_details, "window": window,
              "started_at": time.strftime("%Y-%m-%dT%H:%M:%S%z")}
    if channel["mode"] == "playlist":
        seconds = window if budget_end is None else max(20, int(min(window, budget_end - time.monotonic() - time_margin())))
        record["window"] = seconds
        record.update(summarize_playlist(test_playlist(channel, method, seconds)))
        record["finished_at"] = time.strftime("%Y-%m-%dT%H:%M:%S%z")
        return record
    try:
        if channel["mode"] == "hls":
            attempts = ladder(channel, method, window,
                              lambda session, url, seconds: hls_attempt(session, url, seconds, channel["bitrate"]),
                              budget_end, extra_retries)
        else:
            is_file = channel["mode"] in ("loop", "track")
            attempts = ladder(channel, method, window,
                              lambda session, url, seconds: fetch(session, url, seconds, is_file, channel["bitrate"]),
                              budget_end, extra_retries)
    except Exception as exc:  # never lose a slot: the record is still written and flagged
        record.update(harness_error=repr(exc)[:300],
                      connectivity={"ok": False, "verdict": "测试脚本异常", "code": "harness", "detail": repr(exc)[:300]},
                      smoothness={"score": None, "verdict": "未测试"}, audio=None, attempts=[])
        return record
    attempts = [attempt for attempt in attempts if attempt]
    chosen = next((attempt for attempt in attempts if attempt["outcome"] in GOOD), None)
    if chosen:
        role = chosen["role"]
        record.update(selected={"url": chosen["url"], "role": role},
                      connectivity={"ok": True, "code": "ok", "detail": None,
                                    "verdict": {None: "连通", "primary": "连通", "fallback": "连通（备用流）",
                                                "retry": "连通（重试后）"}[role]},
                      smoothness=chosen["smoothness"], audio=chosen["audio"],
                      kbps_avg=chosen.get("kbps_avg"), selected_attempts=len(attempts))
        record["window"] = chosen.get("window", window)
        record["timeline"] = chosen.pop("buckets", None)
    else:
        primary = attempts[0]
        detail = "; ".join(f"{attempt['role']}: {attempt.get('detail') or attempt.get('code')}" for attempt in attempts)
        record.update(selected={"url": primary["url"], "role": "primary"},
                      connectivity={"ok": False, "code": primary.get("code") or primary["outcome"],
                                    "verdict": "不通：" + (primary.get("detail") or primary.get("code") or "未知原因"),
                                    "detail": detail[:400]},
                      smoothness={"score": None, "verdict": "未起播"}, audio=None, selected_attempts=len(attempts))
        if ladder_cut(channel, attempts):
            record["redo"] = "时间不足，备用流/重试尚未测试"
    record["attempts"] = [compact(attempt, attempt["role"]) for attempt in attempts]
    record["finished_at"] = time.strftime("%Y-%m-%dT%H:%M:%S%z")
    return record


def exit_details(report_dir, methods):
    """Public address each method leaves from, refreshed at most every 15 minutes."""
    cache = report_dir / "stream" / "_exit.json"
    details = json.loads(cache.read_text()) if cache.exists() else {}
    expired = not cache.exists() or time.time() - cache.stat().st_mtime >= 900
    if expired:
        # Failed or unconfirmed lookups are retried; a confirmed address is kept as a fallback.
        details = {key: value for key, value in details.items() if not value.get("error")}
    for method in methods:
        if method in details and not expired:
            continue
        previous = details.get(method) if details.get(method, {}).get("ip") else None
        found, problem = None, None
        for lookup in GEO_LOOKUPS:
            session = Session(method)
            try:
                response = session.get(lookup, {"User-Agent": "dasradio-availability/1.0"})
                data = json.loads(response.read())
                found = {"ip": data.get("ip"), "city": data.get("city"), "country": data.get("country") or data.get("country_code"),
                         "org": data.get("org") or data.get("organisation") or data.get("org_name") or data.get("asn_organization"),
                         "checked_at": time.strftime("%Y-%m-%dT%H:%M:%S%z")}
                break
            except Exception as exc:
                problem = repr(exc)[:160]
            finally:
                session.close()
        # Keep serving the last confirmed address if every lookup fails just now.
        details[method] = found or (dict(previous, stale=True) if previous else {"error": problem})
    cache.parent.mkdir(parents=True, exist_ok=True)
    cache.write_text(json.dumps(details, ensure_ascii=False, indent=1) + "\n")
    return details


def load_record(path, window):
    """A stored record, or None when it is final. Records still needing work come back with a reason."""
    if not path.exists():
        return None, "missing"
    try:
        data = json.loads(path.read_text())
    except (OSError, ValueError):
        return None, "unreadable"
    if data.get("harness_error") or (data.get("connectivity") or {}).get("code") == "harness":
        return None, "harness"
    if data.get("redo"):
        return None, "redo"
    if data.get("window", window) < window and data.get("mode") in ("live", "hls"):
        return None, "short"
    return data, "final"


def recheck_proxy(report_dir, methods=None):
    """Marks failed tests that collided with a restart of their egress so the next run re-tests them.
    Incidents are also inferred from stored records, which covers runs that predate this check."""
    marked_total = 0
    for method in methods or [name for name in stored_methods(report_dir) if name != "direct"]:
        moments, records = proxy_incidents(report_dir, method), []
        for path in sorted((report_dir / "stream" / method).glob("*.json")):
            if path.name.startswith("_"):
                continue
            try:
                data = json.loads(path.read_text())
            except (OSError, ValueError):
                continue
            records.append((path, data))
            if any((attempt or {}).get("code") in PROXY_CODES for attempt in data.get("attempts") or []):
                moment = epoch(data.get("finished_at"))
                if moment:
                    moments.append(moment)
        moments = sorted(set(moments))
        marked = 0
        for path, data in records:
            if (data.get("connectivity") or {}).get("ok") or (data.get("redo_count") or 0) >= 3:
                continue
            if hit_proxy_restart(data, moments):
                data["redo"] = "出口重启期间，需重测"
                data["redo_count"] = (data.get("redo_count") or 0) + 1
                data["proxy_incident"] = True
                temporary = path.with_suffix(".tmp")
                temporary.write_text(json.dumps(data, ensure_ascii=False) + "\n")
                os.replace(temporary, path)
                marked += 1
        print(f"{METHODS.get(method, method)}: restart moments {len(moments)}; failed tests marked for re-test: {marked}", flush=True)
        marked_total += marked
    return marked_total


LEGACY_ALERTS = ("SSLV3_ALERT_HANDSHAKE_FAILURE", "NO_SHARED_CIPHER", "TLSV1_ALERT_PROTOCOL_VERSION",
                 "SSLV3_ALERT_PROTOCOL_VERSION", "UNSUPPORTED_PROTOCOL", "WRONG_VERSION_NUMBER")


def handshake(url, via, permissive=False):
    """One TLS handshake to `url`, with the normal policy or allowing every version and cipher.
    Returns (info, None) on success or (None, (kind, detail, reason)) on failure."""
    parts = urllib.parse.urlsplit(url)
    host, port = parts.hostname, parts.port or (443 if parts.scheme == "https" else 80)
    context = TLS_CONTEXT
    if permissive:
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
        context.check_hostname, context.verify_mode = False, ssl.CERT_NONE
        context.set_ciphers("DEFAULT:@SECLEVEL=0")
    sock = None
    try:
        if via != "direct":
            sock = socket.create_connection(EGRESS.get(via, PROXY), timeout=12)
            sock.sendall(f"CONNECT {host}:{port} HTTP/1.1\r\nHost: {host}:{port}\r\n\r\n".encode())
            reply = b""
            while b"\r\n\r\n" not in reply:
                part = sock.recv(4096)
                if not part:
                    break
                reply += part
            if b" 200" not in reply.split(b"\r\n", 1)[0]:
                return None, ("proxy_connect", "代理 CONNECT 失败", None)
        else:
            infos = socket.getaddrinfo(host, port, family=socket.AF_INET, type=socket.SOCK_STREAM)
            sock = socket.create_connection(infos[0][4], timeout=12)
        sock.settimeout(12)
        secure = context.wrap_socket(sock, server_hostname=host)
        # Read these before closing: afterwards the socket reports None for both.
        info = {"version": secure.version(), "cipher": secure.cipher()[0] if secure.cipher() else None}
        der = secure.getpeercert(binary_form=True)
        secure.close()
        sock = None
        if der:
            with tempfile.NamedTemporaryFile("w", suffix=".pem", delete=False) as handle:
                handle.write(ssl.DER_cert_to_PEM_cert(der))
                name = handle.name
            try:
                info["certificate"] = ssl._ssl._test_decode_cert(name)
            except Exception:
                info["certificate"] = {}
            finally:
                os.unlink(name)
        return info, None
    except Exception as exc:
        kind, detail = classify(exc)
        return None, (kind, detail, getattr(exc, "reason", None))
    finally:
        if sock is not None:
            try:
                sock.close()
            except Exception:
                pass


def explain_tls(report_dir, concurrency=8):
    """Maintenance: say why each TLS failure happens and whether a browser would agree."""
    jobs = []
    for method in stored_methods(report_dir):
        for path in sorted((report_dir / "stream" / method).glob("*.json")):
            if path.name.startswith("_"):
                continue
            record = json.loads(path.read_text())
            connectivity = record.get("connectivity") or {}
            if not connectivity.get("ok") and connectivity.get("code") in ("tls", "tls_cert"):
                jobs.append((method, path, record))

    def run(job):
        method, path, record = job
        connectivity = record["connectivity"]
        attempts = [attempt for attempt in record.get("attempts") or [] if attempt]
        primary = attempts[0] if attempts else {}
        url = primary.get("url") or (record.get("selected") or {}).get("url") or ""
        # An earlier pass may have folded the per-attempt reasons into one string; unfold them.
        folded = {}
        for segment in (connectivity.get("detail") or "").split("; "):
            role, separator, rest = segment.partition(": ")
            if separator and role in ("primary", "fallback", "retry"):
                folded[role] = rest
        for attempt in attempts:
            if attempt.get("role") in folded and attempt.get("code") in ("tls", "tls_cert"):
                attempt["detail"] = folded[attempt["role"]]
        now, failure = handshake(url, method)
        offered = now if now else handshake(url, method, True)[0]
        text = None

        def finish(message):
            """Store `message` as this record's reason and report it."""
            connectivity["detail"] = message
            connectivity["verdict"] = "不通：" + message
            temporary = path.with_suffix(".tmp")
            temporary.write_text(json.dumps(record, ensure_ascii=False) + "\n")
            os.replace(temporary, path)
            return method, record["station"], connectivity["verdict"]

        if failure and failure[0] == "tls_cert":
            certificate = (offered or {}).get("certificate") or {}
            host = urllib.parse.urlsplit(url).hostname or ""
            if not certificate:
                return finish(f"证书校验失败（{primary.get('detail') or failure[1]}），浏览器同样会拒绝")
            names = [name for kind, name in certificate.get("subjectAltName", ()) if kind == "DNS"]
            names += [value for rdn in certificate.get("subject", ()) for key, value in rdn if key == "commonName"]
            names = list(dict.fromkeys(names))
            matches = any(host == name or (name.startswith("*.") and host.endswith(name[1:])) for name in names)
            try:
                expired = bool(certificate.get("notAfter")) and time.mktime(time.strptime(
                    certificate["notAfter"], "%b %d %H:%M:%S %Y %Z")) < time.time()
            except (ValueError, OverflowError):
                expired = False
            if not matches:
                text = f"证书与地址不匹配：证书签发给 {'、'.join(names) or '其它域名'}，流地址用的是 {host}；浏览器同样会拒绝"
            elif expired:
                text = f"证书已于 {certificate.get('notAfter')} 过期，浏览器同样会拒绝"
            else:
                text = f"证书校验失败（{primary.get('detail') or failure[1]}），浏览器同样会拒绝"
        elif failure and failure[2] in LEGACY_ALERTS and offered and offered.get("cipher"):
            text = (f"加密握手失败：服务器只接受 {offered.get('version')} / {offered.get('cipher')} 这类旧式配置，"
                    "新版 Chrome、Firefox 默认同样无法连接")
        elif not failure:
            text = f"TLS 握手时好时坏：测试时失败（{(primary.get('detail') or '')[:60]}），复查时可正常握手，属线路抖动"
        # Timeouts and resets keep the reason recorded during the test.
        connectivity["detail"] = text or primary.get("detail") or connectivity.get("code")
        connectivity["verdict"] = "不通：" + str(connectivity["detail"])
        rest = "；".join(f"{attempt.get('role')}: {attempt.get('detail')}" for attempt in attempts[1:] if attempt.get("detail"))
        if rest:
            connectivity["detail"] = f"{connectivity['detail']}；{rest}"
        record["tls_diagnosis"] = {"default_now": failure, "checked_at": time.strftime("%Y-%m-%dT%H:%M:%S%z")}
        temporary = path.with_suffix(".tmp")
        temporary.write_text(json.dumps(record, ensure_ascii=False) + "\n")
        os.replace(temporary, path)
        return method, record["station"], connectivity["verdict"]

    with ThreadPoolExecutor(max_workers=concurrency) as pool:
        results = list(pool.map(run, jobs))
    for method, station, verdict in results:
        print(f"{method} {station}: {verdict[:110]}", flush=True)
    print(f"TLS failures explained: {len(results)}", flush=True)
    return 0


def remeasure_audio(report_dir, concurrency=4):
    """Maintenance: the audio format of live records that fell back to declared values is read
    again. The first parser missed streams that begin mid-frame and mis-read Ogg granule positions.
    Bitrate is a property of the bytes, so twelve seconds of the same stream are enough; playback
    results are kept. Also lists HLS tests whose segments look truncated and need a full re-run."""
    jobs, suspicious = [], []
    for method in stored_methods(report_dir):
        for path in sorted((report_dir / "stream" / method).glob("*.json")):
            if path.name.startswith("_"):
                continue
            record = json.loads(path.read_text())
            if not record.get("connectivity", {}).get("ok"):
                continue
            audio = record.get("audio") or {}
            if record.get("mode") == "hls":
                sizes = sorted(size for _, _, _, size, error in record.get("segments") or [] if not error)
                # HLS segments of one stream have near-constant size; a much smaller one was cut short.
                if len(sizes) <= 2 or sizes[0] < 0.6 * sizes[-1] or (record.get("segments_failed") or 0) >= 2:
                    suspicious.append(record["station"])
                continue
            if record.get("mode") != "live" or audio.get("source") == "frames" or record.get("audio_remeasured_at"):
                continue
            jobs.append((method, path, record))

    def run(job):
        method, path, record = job
        session = Session(method)
        try:
            attempt = fetch(session, record["selected"]["url"], 12, False)
        finally:
            session.close()
        fresh = attempt.get("audio") or {}
        if fresh.get("bitrate_kbps") and fresh.get("source") == "frames":
            for stored in record.get("attempts") or []:
                if stored and stored.get("role") == record["selected"].get("role"):
                    stored["audio"] = fresh
            before = (record.get("audio") or {}).get("label")
            record["audio"] = fresh
            record["audio_remeasured_at"] = time.strftime("%Y-%m-%dT%H:%M:%S%z")
            temporary = path.with_suffix(".tmp")
            temporary.write_text(json.dumps(record, ensure_ascii=False) + "\n")
            os.replace(temporary, path)
            print(f"{method} {record['station']}: {before} -> {fresh.get('label')}", flush=True)
            return True
        print(f"{method} {record['station']}: could not re-read ({attempt.get('code') or attempt.get('outcome')})", flush=True)
        return False

    with ThreadPoolExecutor(max_workers=concurrency) as pool:
        results = list(pool.map(run, jobs))
    print(f"audio re-measured: {sum(results)} of {len(jobs)}", flush=True)
    print("HLS tests whose segments look truncated (re-run these): " + ", ".join(sorted(set(suspicious))), flush=True)
    return 0


def resimulate(report_dir):
    """Maintenance: when a re-measured bitrate differs a lot from the declared one used during the
    test, the player model was fed the wrong bytes-to-seconds ratio. Replay the stored per-second
    arrival timeline with the corrected bitrate for those records."""
    updated = 0
    for method in stored_methods(report_dir):
        for path in sorted((report_dir / "stream" / method).glob("*.json")):
            if path.name.startswith("_"):
                continue
            record = json.loads(path.read_text())
            audio = record.get("audio") or {}
            if not record.get("audio_remeasured_at") or record.get("mode") != "live" or not record.get("timeline"):
                continue
            measured = audio.get("bitrate_kbps")
            # Before the fix the model was fed the declared rate, or 128 when nothing was declared.
            previous = audio.get("icy_br") or audio.get("catalog_kbps") or 128.0
            if not measured or abs(measured - previous) <= 0.10 * previous:
                continue
            buckets = record["timeline"]
            events = [(index + 0.5, size) for index, size in enumerate(buckets) if size]
            if not events:
                continue
            first = next((attempt.get("first_byte_s") for attempt in record.get("attempts") or []
                          if attempt and attempt.get("role") == (record.get("selected") or {}).get("role")
                          and attempt.get("first_byte_s") is not None), None)
            if first is not None and first < events[0][0]:
                events[0] = (first, events[0][1])
            # Longest run of seconds without data once the stream had started.
            longest = run = 0
            started = False
            for size in buckets:
                started = started or bool(size)
                run = run + 1 if started and not size else 0
                longest = max(longest, run)
            smooth = simulate(events, record.get("window") or len(buckets), bitrate_kbps=measured)
            smooth.update(max_gap_s=longest, verdict=verdict(smooth["score"]), recomputed=True)
            record["smoothness_before_bitrate_fix"] = record.get("smoothness")
            record["smoothness"] = smooth
            temporary = path.with_suffix(".tmp")
            temporary.write_text(json.dumps(record, ensure_ascii=False) + "\n")
            os.replace(temporary, path)
            updated += 1
            print(f"{method} {record['station']}: {previous:g} -> {measured:g} kbps, score "
                  f"{record['smoothness_before_bitrate_fix'].get('score')} -> {smooth['score']} ({smooth['verdict']})", flush=True)
    print(f"smoothness re-simulated for {updated} records", flush=True)
    return 0


TRANSIENT = ("timeout", "protocol", "reset", "closed_empty", "no_data", "died_eof", "died_error", "no_segments",
             "no_stream", "truncated", "eof", "closed", "proxy_retry_later")


def transient_failures(report_dir):
    """Maintenance helper: lists, per egress, the channels whose recorded failure looks like a passing
    network problem (timeouts, resets, a stream cut short) rather than a verdict on the channel, so a
    final re-test can be aimed at just those."""
    listing = {}
    for method in stored_methods(report_dir):
        ids = []
        for path in sorted((report_dir / "stream" / method).glob("*.json")):
            if path.name.startswith("_"):
                continue
            try:
                record = json.loads(path.read_text())
            except (OSError, ValueError):
                continue
            connectivity = record.get("connectivity") or {}
            if connectivity.get("ok") or record.get("redo"):
                continue
            if connectivity.get("code") in TRANSIENT or str(connectivity.get("code", "")).startswith("os_"):
                ids.append(record["station"])
        listing[method] = ids
    print(json.dumps(listing, ensure_ascii=False), flush=True)
    return 0


def failure_listing(report_dir, transient_only, shard=0, shards=1):
    """Maintenance helper: per egress, the channels whose latest record is a failure."""
    listing = {}
    for method in stored_methods(report_dir):
        ids = []
        for path in sorted((report_dir / "stream" / method).glob("*.json")):
            if path.name.startswith("_"):
                continue
            try:
                record = json.loads(path.read_text())
            except (OSError, ValueError):
                continue
            connectivity = record.get("connectivity") or {}
            if connectivity.get("ok") or record.get("redo"):
                continue
            code = connectivity.get("code")
            if transient_only and code not in TRANSIENT and not str(code or "").startswith("os_"):
                continue
            station = record["station"]
            if zlib.crc32(station.encode()) % shards != shard:
                continue
            ids.append(station)
        listing[method] = ids
    print(json.dumps(listing, ensure_ascii=False), flush=True)
    return 0


def status(report_dir, ids, methods):
    lines, complete = [], True
    for method in methods:
        done = connected = smooth = 0
        missing, broken, redo = [], [], []
        for station in ids:
            path = report_dir / "stream" / method / (station + ".json")
            data, state = load_record(path, 0)
            if data is None:
                (broken if state in ("harness", "unreadable") else redo if state == "redo" else missing).append(station)
                continue
            if data.get("harness_error") or (data.get("connectivity") or {}).get("code") == "harness":
                broken.append(station)
                continue
            done += 1
            connected += bool(data["connectivity"]["ok"])
            score = (data.get("smoothness") or {}).get("score")
            smooth += score is not None and score >= 80
        state = f"{method}({METHODS.get(method, method)}): {done}/{len(ids)} 完成, 连通 {connected}, 基本流畅 {smooth}"
        if missing or broken or redo:
            complete = False
            state += f", 未完成 {len(missing)}" + (f", 待复测 {len(redo)}" if redo else "")
            if broken:
                state += f", 脚本异常 {len(broken)}: {','.join(broken[:5])}"
        lines.append(state)
    print(" | ".join(lines), flush=True)
    return 0 if complete else 3


def summary(report_dir, ids, methods):
    """Table of the stored records for a batch, for the operator's report."""
    for method in methods:
        print(f"== {method} ({METHODS.get(method, method)}) ==")
        for station in ids:
            path = report_dir / "stream" / method / (station + ".json")
            data, state = load_record(path, 0)
            if data is None:
                print(f"{station:46s} [{state}]")
                continue
            connectivity, smoothness = data["connectivity"], data.get("smoothness") or {}
            audio = (data.get("audio") or {}).get("label") or "-"
            extra = " (待复测)" if data.get("redo") else ""
            print(f"{station:46s} {data['mode']:8s} {connectivity['verdict'][:34]:36s} {smoothness.get('verdict', '-'):6s} "
                  f"score={str(smoothness.get('score')):6s} win={data.get('window')}  {audio}{extra}")


def main():
    global CONNECT_TIMEOUT, FIRST_BYTE_TIMEOUT, IDLE_TIMEOUT
    parser = argparse.ArgumentParser(description="Continuous-stream probe for one batch of channels.")
    parser.add_argument("--report-dir", required=True)
    parser.add_argument("--batch", default="")
    parser.add_argument("--remeasure-audio", action="store_true",
                        help="maintenance: re-read the audio format of live Ogg/Opus records (all batches)")
    parser.add_argument("--retry-transient", action="store_true",
                        help="maintenance: list, per egress, the channels whose failure looks transient (JSON on stdout)")
    parser.add_argument("--list-failures", action="store_true",
                        help="maintenance: list, per egress, every channel whose latest test failed (JSON on stdout)")
    parser.add_argument("--shard", default="0/1", help="with --list-failures: take only shard K of N, as K/N")
    parser.add_argument("--resimulate", action="store_true",
                        help="maintenance: replay the arrival timeline with the re-measured bitrate (all batches)")
    parser.add_argument("--explain-tls", action="store_true",
                        help="maintenance: spell out why each TLS failure happens (all batches)")
    parser.add_argument("--recheck-proxy", action="store_true",
                        help="maintenance: mark failed proxy tests that hit a proxy restart (all batches)")
    parser.add_argument("--methods", default="direct,proxy")
    parser.add_argument("--egress", action="append", default=[], metavar="NAME=HOST:PORT",
                        help="route method NAME through the HTTP proxy at HOST:PORT (repeatable)")
    parser.add_argument("--window", type=int, default=120, help="observation window per stream in seconds")
    parser.add_argument("--concurrency", type=int, default=5, help="tests run at the same time")
    parser.add_argument("--max-seconds", type=int, default=560,
                        help="total runtime budget; tests that would not fit get a shorter single-attempt window")
    parser.add_argument("--only", default="", help="comma separated station ids to (re)test instead of the whole batch")
    parser.add_argument("--stagger", type=float, default=1.5, help="seconds between two test launches")
    parser.add_argument("--retries", type=int, default=0,
                        help="extra retries of the main stream after the usual one; those retries get the full window")
    parser.add_argument("--connect-timeout", type=int, default=CONNECT_TIMEOUT)
    parser.add_argument("--first-byte-timeout", type=int, default=FIRST_BYTE_TIMEOUT)
    parser.add_argument("--idle-timeout", type=int, default=IDLE_TIMEOUT)
    parser.add_argument("--clustered", action="store_true",
                        help="keep channels of one streaming host next to each other in the queue")
    parser.add_argument("--force", action="store_true", help="re-test channels that already have a record")
    parser.add_argument("--status", action="store_true", help="only report how complete the batch is")
    parser.add_argument("--summary", action="store_true", help="only print the stored results of the batch")
    args = parser.parse_args()
    report_dir = Path(args.report_dir).resolve()
    # Egresses are resolved first: the maintenance commands also talk through them.
    for spec in args.egress:
        name, _, address = spec.partition("=")
        host, _, port = address.rpartition(":")
        if not name or not host or not port.isdigit():
            sys.exit(f"--egress expects NAME=HOST:PORT, got {spec!r}")
        EGRESS[name] = (host, int(port))
    CONNECT_TIMEOUT, FIRST_BYTE_TIMEOUT, IDLE_TIMEOUT = args.connect_timeout, args.first_byte_timeout, args.idle_timeout
    if args.recheck_proxy:
        sys.exit(0 if recheck_proxy(report_dir) >= 0 else 1)
    if args.explain_tls:
        sys.exit(explain_tls(report_dir))
    if args.resimulate:
        sys.exit(resimulate(report_dir))
    if args.retry_transient:
        sys.exit(transient_failures(report_dir))
    if args.list_failures:
        shard, _, shards = args.shard.partition("/")
        sys.exit(failure_listing(report_dir, False, int(shard), int(shards or 1)))
    if args.remeasure_audio:
        sys.exit(remeasure_audio(report_dir))
    if not args.batch:
        sys.exit("--batch is required")
    batch_path = Path(args.batch).resolve()
    batch = json.loads(batch_path.read_text())
    ids = batch["stations"] if isinstance(batch, dict) else batch
    if args.only:
        wanted = set(args.only.split(","))
        ids = [station for station in ids if station in wanted]
    methods = args.methods.split(",")
    if args.status:
        sys.exit(status(report_dir, ids, methods))
    if args.summary:
        sys.exit(summary(report_dir, ids, methods))
    channels = {channel["id"]: channel for channel in json.loads((report_dir / "channels.json").read_text())["channels"]}
    unknown = [station for station in ids if station not in channels]
    if unknown:
        sys.exit("unknown stations in batch: " + ", ".join(unknown))
    exits = exit_details(report_dir, methods)
    for method in methods:
        (report_dir / "stream" / method).mkdir(parents=True, exist_ok=True)
    # Streams keep every slot busy for the whole window; files usually finish early, so they go last
    # and take the short windows that are left near the end of the time budget.
    todo = []
    for station in ids:
        for method in methods:
            if not args.force and load_record(report_dir / "stream" / method / (station + ".json"), args.window)[0]:
                continue
            mode = channels[station]["mode"]
            # Channels whose fallback/retry is still untested go first, then streams, then files.
            todo.append((0 if (report_dir / "stream" / method / (station + ".json")).exists() else 1,
                         0 if mode in ("live", "hls") else 1, station, method))
    todo.sort()
    todo = [(station, method) for _, _, station, method in todo]
    # Spread the channels of one streaming host across the queue: servers often cap listeners per
    # address, and testing dozens of channels of one host back to back looks like an outage to them.
    if not args.clustered:
        seen = Counter()

        def host(station):
            parts = urllib.parse.urlsplit(channels[station]["url"])
            return parts.hostname or channels[station]["source"]

        rank = []
        for station, _ in todo:
            rank.append(seen[host(station)])
            seen[host(station)] += 1
        todo = [item for _, item in sorted(zip(rank, todo), key=lambda pair: pair[0])]
    print(f"{batch_path.stem}: {len(ids)} channels, {len(todo)} tests to run; window {args.window}s, "
          f"{args.concurrency} at a time; exits: " + "; ".join(
              f"{method}={exits[method].get('ip')} {exits[method].get('city') or exits[method].get('error')}"
              for method in methods), flush=True)
    lock = threading.Lock()
    finished = []
    completed = set()       # (station, method) pairs tested in this run

    budget_end = time.monotonic() + args.max_seconds

    def launches_left(now, mode):
        """Streams are only started while a full window fits; files, which usually finish early,
        also take the shorter windows left near the end of the budget."""
        remaining = budget_end - now - time_margin()
        return remaining >= args.window or (remaining >= 20 and mode in ("loop", "track", "playlist"))

    def run(station, method):
        try:
            record = test_channel(channels[station], method, args.window, exits[method], budget_end, args.retries)
        except Exception as exc:  # never lose a slot: write a flagged record instead
            traceback.print_exc()
            record = {"station": station, "method": method, "harness_error": repr(exc)[:300],
                      "connectivity": {"ok": False, "verdict": "测试脚本异常", "code": "harness", "detail": repr(exc)[:300]},
                      "smoothness": {"score": None, "verdict": "未测试"}, "audio": None, "attempts": []}
        codes = [attempt.get("code") for attempt in record.get("attempts") or [] if attempt]
        if method != "direct" and not record["connectivity"]["ok"]:
            if any(code in PROXY_CODES for code in codes):
                log_incident(report_dir, method)
            if all(code in PROXY_CODES for code in codes) and budget_end - time.monotonic() > 100:
                # The egress hiccuped rather than the channel: one clean re-test after a pause.
                time.sleep(15)
                record = test_channel(channels[station], method, args.window, exits[method], budget_end, args.retries)
                record["proxy_retried"] = True
                codes = [attempt.get("code") for attempt in record.get("attempts") or [] if attempt]
            # A failed test is only a verdict on the channel when the egress itself was healthy.
            if (any(code in PROXY_CODES for code in codes) or hit_proxy_restart(record, proxy_incidents(report_dir, method))) \
                    and (record.get("redo_count") or 0) < 3:
                record["redo"] = "出口不可用/重启期间，需重测"
                record["redo_count"] = (record.get("redo_count") or 0) + 1
        path = report_dir / "stream" / method / (station + ".json")
        history = []
        if args.force and path.exists():
            try:
                earlier = json.loads(path.read_text())
                history = [{"tested_at": earlier.get("started_at"), "ok": bool((earlier.get("connectivity") or {}).get("ok")),
                            "verdict": (earlier.get("connectivity") or {}).get("verdict"),
                            "score": (earlier.get("smoothness") or {}).get("score")}] + (earlier.get("history") or [])
            except (OSError, ValueError):
                history = []
        if history:
            record["history"] = history
        temporary = path.with_suffix(".tmp")
        temporary.write_text(json.dumps(record, ensure_ascii=False) + "\n")
        os.replace(temporary, path)
        with lock:
            finished.append(station)
            completed.add((station, method))
            connectivity, smoothness, audio = record["connectivity"], record["smoothness"], record.get("audio") or {}
            print(f"[{len(finished):3d}/{len(todo)}] {method:6s} {station:44s} {connectity['verdict'][:30]:32s} "
                  f"{smoothness['verdict']:6s} score={smoothness.get('score')} {audio.get('label') or ''}"
                  + (f"  !! {record['harness_error']}" if record.get("harness_error") else ""), flush=True)

    pool = ThreadPoolExecutor(max_workers=args.concurrency)
    pending, running, stop_launching = list(todo), set(), False
    next_launch = 0.0
    try:
        while pending or running:
            while pending and len(running) < args.concurrency and time.monotonic() >= next_launch:
                now = time.monotonic()
                # Near the end of the budget only file channels are started; a stream ahead of
                # them in the queue waits while later file channels are picked from the list.
                index, gap = 0, 0
                while index < len(pending) and not launches_left(now, channels[pending[index][0]]["mode"]):
                    gap += 1 if channels[pending[index][0]]["mode"] in ("live", "hls") else 0
                    index += 1
                if index >= len(pending):
                    stop_launching = True
                    break
                station, method = pending.pop(index)
                future = pool.submit(run, station, method)
                running.add(future)
                future.add_done_callback(running.discard)
                next_launch = time.monotonic() + args.stagger
            if not running:
                if stop_launching:
                    break
                time.sleep(max(0.0, min(next_launch - time.monotonic(), 1.0)))
                continue
            time.sleep(0.25)
    finally:
        pool.shutdown(wait=True)
    if finished:
        print("", flush=True)
    code = status(report_dir, ids, methods)
    if args.force:
        # A forced re-test replaces records that already exist, so "record on disk" says nothing
        # about this run: judge by what the run actually tested.
        missing_pairs = sorted(set(todo) - completed)
        if missing_pairs:
            code = 3
            print(f"本次重测未启动 {len(missing_pairs)} 项（时间预算已用完，需再跑一轮）："
                  + " ".join(f"{method}:{station}" for station, method in missing_pairs), flush=True)
    sys.exit(code)


if __name__ == "__main__":
    main()
