#!/usr/bin/env python3
"""Mainland probe queue: single HTTP measurements from two Globalping home-broadband probes.

Globalping allows 250 unauthenticated measurements per rolling hour per source address, so
submissions are paced across two egress addresses (this server and the local proxy) and a
submission is only sent once the hour-long window has room for it. Results are written one
JSON file per channel and city; re-running skips everything already on disk.

Phases: main (every channel's configured URL), retry (failed or redirected requests, once),
fallback (the fallback URL of channels that still fail).

Usage: gp_worker.py --report-dir <dir> [--limit N] [--phases main,retry,fallback]
"""
import argparse
import json
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import deque
from pathlib import Path

API = "https://api.globalping.io/v1/measurements"
WINDOW_SECONDS = 3600
WINDOW_LIMIT = 244           # 250 is enforced server-side; the rest is head-room
MIN_INTERVAL = 13            # seconds between two submissions on one egress address
POLL_TIMEOUT = 75
PROXY = "http://127.0.0.1:7890"
UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
PATHS = ("direct", "proxy")

# Candidate probes in priority order; the first entry with an online probe is used.
CITIES = {
    "sh-unicom": {
        "label": "上海 · 联通",
        "locations": [
            # Tags are matched together; "u-caoer:shanghai" alone also hits a China Telecom probe.
            {"magic": "Shanghai", "asn": 17621, "limit": 1},
            {"magic": "Shanghai", "tags": ["u-caoer:shanghai", "eyeball-network"], "limit": 1},
            {"city": "Shanghai", "tags": ["eyeball-network"], "limit": 1},
            {"magic": "Shanghai", "tags": ["eyeball-network"], "limit": 1},
        ],
    },
    "gz-mobile": {
        "label": "广州 · 移动",
        "locations": [
            {"magic": "Guangzhou", "asn": 56040, "limit": 1},
            {"city": "Guangzhou", "asn": 56040, "limit": 1},
            {"city": "Guangzhou", "tags": ["eyeball-network"], "limit": 1},
            {"magic": "Guangzhou", "asn": 45090, "limit": 1},
            {"magic": "Beijing", "asn": 56048, "limit": 1},
        ],
    },
}
SUFFIX = {"main": "", "retry": ".retry", "fallback": ".fallback"}


def opener(via):
    if via == "direct":
        return urllib.request.build_opener()
    return urllib.request.build_opener(urllib.request.ProxyHandler({"http": PROXY, "https": PROXY}))


def request(op, req, timeout=45):
    """Returns (status, headers, body); status 0 means the measurement API itself was unreachable."""
    try:
        with op.open(req, timeout=timeout) as response:
            return response.status, dict(response.headers), response.read()
    except urllib.error.HTTPError as error:
        return error.code, dict(error.headers), error.read()
    except Exception as error:
        return 0, {}, str(error).encode()


def probe_target(channel, fallback=False):
    """A playlist channel's own "url" is a catalogue key; probes must address real audio."""
    if channel["mode"] == "playlist":
        return channel["trackSamples"][0]["url"] if channel["trackSamples"] else None
    return channel["fallback"] if fallback else channel["url"]


def write_stub(report_dir, job, error):
    out = result_file(report_dir, job)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps({
        "station": job["station"], "city": job["city"], "city_label": CITIES[job["city"]]["label"],
        "role": job["role"], "via": job["via"], "url": job["url"], "measurement_id": None,
        "tested_at": time.strftime("%Y-%m-%dT%H:%M:%S%z"), "harness_error": error,
        "ok": False, "probe": None, "resolved": None, "status": None, "location": None, "content_type": "",
        "looks_audio": False, "icy_br": None, "icy_name": None, "timings_ms": {}, "error": error,
        "truncated": False, "body_head": "",
    }, ensure_ascii=False, indent=1) + "\n")


def first(value):
    """Repeated response headers arrive as a list; the value is the same on every line."""
    return value[0] if isinstance(value, list) and value else value if not isinstance(value, list) else None


def build_measurement(url):
    parts = urllib.parse.urlsplit(url)
    path, _, query = parts.path.partition("?")
    options = {
        "protocol": "HTTPS" if parts.scheme == "https" else "HTTP",
        "port": parts.port or (443 if parts.scheme == "https" else 80),
        "request": {"method": "GET", "path": path or "/",
                    "headers": {"Icy-MetaData": "1", "User-Agent": UA}},
    }
    if query:
        options["request"]["query"] = urllib.parse.parse_qs(query, keep_blank_values=True)
    return parts.hostname, options


def summarize(result):
    headers = {key.lower(): value for key, value in (result.get("headers") or {}).items()}
    raw_timings = result.get("timings") or {}
    if isinstance(raw_timings, dict):
        timings_ms = {"total": raw_timings.get("total"), "dns": raw_timings.get("dns"), "tcp": raw_timings.get("tcp"),
                      "tls": raw_timings.get("tls") or 0, "first_byte": raw_timings.get("firstByte"),
                      "download": raw_timings.get("download")}
    else:
        # Older builds report [total, dns, tcp, (tls,) firstByte, download]; tls is absent over plain HTTP.
        timings = raw_timings
        tls = len(timings) == 6
        timings_ms = {"total": timings[0] if timings else None, "dns": timings[1] if len(timings) > 3 else None,
                      "tcp": timings[2] if len(timings) > 3 else None, "tls": timings[3] if tls else 0,
                      "first_byte": timings[4] if tls else timings[3] if timings else None,
                      "download": timings[5] if tls else timings[4] if len(timings) > 4 else None} if len(timings) >= 5 else {}
    status = result.get("statusCode")
    content_type = headers.get("content-type", "")
    body = result.get("rawBody") or ""
    lowered = content_type.split(";")[0].strip().lower()
    page = lowered.startswith(("text/html", "application/json"))
    output = (result.get("rawOutput") or "").strip()
    _, _, error_text = output.partition("\n\n")
    return {
        # A 2xx that carries an HTML or JSON page is a block page or an API error, not audio.
        "ok": isinstance(status, int) and 200 <= status < 300 and not page,
        "location": first(headers.get("location")),
        "resolved": result.get("resolvedAddress"),
        "status": status,
        "content_type": lowered,
        "looks_audio": lowered.startswith("audio/") or lowered in (
            "application/ogg", "application/vnd.apple.mpegurl", "application/x-mpegurl", "application/mp4",
            "audio/mpegurl", "video/mp2t") or body.lstrip().startswith("#EXTM3U"),
        "icy_br": first(headers.get("icy-br") or headers.get("ice-bitrate")),
        "icy_name": headers.get("icy-name"),
        "timings_ms": timings_ms,
        "error": (output.strip()[:300] or None) if not status
          else (f"HTTP {status} {result.get('statusCodeName') or ''} {error_text[:120]}".strip() if status >= 400 else None),
        "truncated": bool(result.get("truncated")),
        "body_head": body[:4000] if lowered.startswith(("application/vnd.apple.mpegurl", "application/x-mpegurl", "audio/mpegurl", "text/plain")) or body.lstrip().startswith("#EXTM3U") else "",
    }


def poll_result(op, measurement_id):
    deadline = time.time() + POLL_TIMEOUT
    while time.time() < deadline:
        time.sleep(1.2)
        status, headers, payload = request(op, urllib.request.Request(
            API + "/" + measurement_id, headers={"User-Agent": UA, "Accept": "application/json"}))
        if status == 429:
            try:
                time.sleep(int(headers.get("X-RateLimit-Reset") or 5) + 1)
            except ValueError:
                time.sleep(5)
            continue
        if status != 200:
            time.sleep(2)
            continue
        data = json.loads(payload)
        if data.get("status") != "in-progress":
            results = data.get("results") or []
            return results[0] if results else {"result": {"status": "failed", "rawOutput": "no result"}}
    return None


class Pacer:
    """One egress address: sliding-hour budget plus a minimum spacing between submissions."""

    def __init__(self):
        self.sent = deque()
        self.last = 0.0

    def wait_for_slot(self):
        while True:
            now = time.time()
            while self.sent and now - self.sent[0] >= WINDOW_SECONDS:
                self.sent.popleft()
            wait = max(0.0, self.last + MIN_INTERVAL - now, WINDOW_SECONDS - (now - self.sent[0]) + 1 if len(self.sent) >= WINDOW_LIMIT else 0.0)
            if wait <= 0:
                self.sent.append(now)
                self.last = now
                return
            time.sleep(min(wait, 20))


def exit_address(op):
    status, _, payload = request(op, urllib.request.Request(
        "https://ipinfo.io/json", headers={"User-Agent": "dasradio-availability/1.0"}), 20)
    try:
        data = json.loads(payload)
        return (status, f"{data.get('ip')} {data.get('city')} {data.get('country')} {data.get('org')}")
    except Exception:
        return status, payload[:80].decode("utf-8", "replace") or "unreachable"


class Queue:
    def __init__(self, jobs, report_dir, limit):
        self.jobs = jobs
        self.report_dir = report_dir
        self.limit = limit
        self.lock = threading.Lock()
        self.done = 0

    def take(self, via):
        with self.lock:
            if self.done >= self.limit:
                return None
            for index, job in enumerate(self.jobs):
                if job["via"] == via and pending(self.report_dir, job):
                    del self.jobs[index]
                    self.done += 1
                    return job
            return None

    def count(self):
        with self.lock:
            return self.done


def result_file(report_dir, job):
    return report_dir / "gp" / job["city"] / (job["station"] + SUFFIX[job["role"]] + ".json")


def pending(report_dir, job):
    """A job still needs a probe unless a real measurement is stored ("no probe" stubs do not count)."""
    path = result_file(report_dir, job)
    if not path.exists():
        return True
    return json.loads(path.read_text()).get("harness_error", "").startswith("no online probe")


def probe(job, pacer, report_dir, log):
    """Runs one measurement. Returns OK, or a sentinel telling the caller how to reschedule."""
    op = opener(job["via"])
    host, options = build_measurement(job["url"])
    for location in CITIES[job["city"]]["locations"]:
        pacer.wait_for_slot()
        body = {"type": "http", "target": host, "locations": [location], "measurementOptions": options}
        status, headers, payload = request(op, urllib.request.Request(
            API, data=json.dumps(body).encode(), headers={"Content-Type": "application/json", "User-Agent": UA}))
        if status == 422 and b"no_probes_found" in payload:
            log(f"no online probe for {job['city']} ({location}), next candidate: {job['station']}")
            continue
        if status == 429:
            try:
                delay = int(headers.get("X-RateLimit-Reset") or 60) + 2
            except ValueError:
                delay = 62
            log(f"rate limited on {job['via']}, sleeping {delay}s")
            time.sleep(delay)
            continue
        if status == 400:
            log(f"rejected {job['station']} ({job['city']}): {payload[:160]!r}")
            write_stub(report_dir, job, "measurement rejected: " + payload[:200].decode("utf-8", "replace"))
            return "OK"
        if status not in (200, 201, 202):
            log(f"submit failed on {job['via']} status={status} {payload[:120]!r}; retrying in 30s")
            time.sleep(30)
            pacer.sent.pop()
            continue
        measurement_id = json.loads(payload)["id"]
        entry = poll_result(op, measurement_id)
        if entry is None:
            log(f"poll timeout id={measurement_id} {job['station']}; submitting again later")
            return "RESUBMIT"
        result = entry.get("result") or {}
        probe = entry.get("probe") or {}
        record = {
            "station": job["station"],
            "city": job["city"],
            "city_label": CITIES[job["city"]]["label"],
            "role": job["role"],
            "via": job["via"],
            "url": job["url"],
            "measurement_id": measurement_id,
            "tested_at": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
            "probe": {key: probe.get(key) for key in ("city", "asn", "network", "tags")},
            **summarize(result),
        }
        out = result_file(report_dir, job)
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(record, ensure_ascii=False, indent=1) + "\n")
        log(f"{job['city']} {job['station']}: HTTP {record['status']} {record['content_type'] or '-'} "
            f"first_byte={record['timings_ms'].get('first_byte')} ok={record['ok']}")
        return "OK"
    write_stub(report_dir, job, "no online probe for this city")
    return "NOPROBE"


def worker(via, queues, report_dir, log, status):
    pacer = Pacer()
    op = opener(via)
    failures = 0
    for queue in queues:
        while True:
            job = queue.take(via)
            if job is None:
                break
            try:
                outcome = probe(job, pacer, report_dir, log)
            except Exception as error:  # a bug in one record must not stop the queue
                log(f"ERROR {job['station']} {job['city']}: {error!r}")
                outcome = "ERROR"
            with status["lock"]:
                status["processed"] += 1
            if outcome in ("RESUBMIT", "ERROR"):
                failures += 1
                with queue.lock:
                    queue.jobs.insert(min(len(queue.jobs), 25), job)
                if failures > 40:
                    log(f"too many failures on {via}, stopping this egress")
                    return
                time.sleep(10)
            elif outcome == "NOPROBE":
                failures += 1
                with queue.lock:
                    queue.done -= 1
                    queue.jobs.append(job)
                log(f"all candidates offline for {job['city']}, {job['station']} deferred 2 min")
                time.sleep(120)
                if failures > 40:
                    log(f"{via} gives up: {job['city']} probes stayed offline")
                    return
            else:
                failures = 0
    log(f"{via} worker finished")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--report-dir", required=True)
    parser.add_argument("--limit", type=int, default=0, help="maximum number of new measurements in this run")
    parser.add_argument("--phases", default="main,retry,fallback")
    args = parser.parse_args()
    report_dir = Path(args.report_dir).resolve()
    gp_dir = report_dir / "gp"
    gp_dir.mkdir(parents=True, exist_ok=True)
    channels = json.loads((report_dir / "channels.json").read_text())["channels"]
    log_file = (gp_dir / "worker.log").open("a", encoding="utf-8")
    lock = threading.Lock()
    status = {"processed": 0, "lock": lock}

    def log(message):
        line = time.strftime("%H:%M:%S") + " " + message
        with lock:
            print(line, flush=True)
            log_file.write(line + "\n")
            log_file.flush()

    limit = args.limit or 10 ** 9
    order = [channels[i] for offset in range(37) for i in range(offset, len(channels), 37)]

    def succeeded(channel, city):
        """True once any attempt for the channel returned usable audio."""
        for role in ("main", "retry", "fallback"):
            path = gp_dir / city / (channel["id"] + SUFFIX[role] + ".json")
            if path.exists() and json.loads(path.read_text()).get("ok"):
                return True
        return False

    def jobs_for(phase):
        jobs = []
        for index, channel in enumerate(order):
            for city in CITIES:
                if phase == "main":
                    target = probe_target(channel)
                    if target:
                        jobs.append({"station": channel["id"], "url": target, "role": "main", "city": city})
                elif phase == "retry":
                    base = gp_dir / city / (channel["id"] + ".json")
                    if not base.exists() or (gp_dir / city / (channel["id"] + ".retry.json")).exists():
                        continue
                    data = json.loads(base.read_text())
                    if data.get("ok"):
                        continue
                    target = urllib.parse.urljoin(data["url"], data["location"]) if data.get("location") else data["url"]
                    if not data.get("harness_error"):
                        jobs.append({"station": channel["id"], "url": target, "role": "retry", "city": city})
                elif phase == "fallback":
                    if not channel["fallback"] or channel["fallback"] == channel["url"]:
                        continue
                    if (gp_dir / city / (channel["id"] + ".fallback.json")).exists():
                        continue
                    if succeeded(channel, city):
                        continue
                    jobs.append({"station": channel["id"], "url": probe_target(channel, fallback=True),
                                 "role": "fallback", "city": city})
        for index, job in enumerate(jobs):
            job["via"] = PATHS[index % len(PATHS)]
        return jobs

    for phase in args.phases.split(","):
        jobs = jobs_for(phase)
        if not jobs:
            log(f"phase {phase}: nothing to do")
            continue
        log(f"phase {phase}: {len(jobs)} measurements queued")
        jobs = [job for job in jobs if pending(report_dir, job)]
        if not jobs:
            log(f"phase {phase}: nothing left to do")
            continue
        queue = Queue(jobs, report_dir, limit)
        threads = [threading.Thread(target=worker, args=(via, [queue], report_dir, log, status), daemon=True) for via in PATHS]
        for thread in threads:
            thread.start()
        tick = 0
        while any(thread.is_alive() for thread in threads):
            if tick % 30 == 0:
                exits = {}
                for via in PATHS:
                    exits[via] = exit_address(opener(via))
                    log(f"egress {via}: {exits[via]}")
            time.sleep(30)
            tick += 1
            snapshot = {
                "phase": phase,
                "processed": status["processed"],
                "queued_at_start": len(jobs),
                "updated_at": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
                "exit": exits,
            }
            (gp_dir / "_status.json").write_text(json.dumps(snapshot, ensure_ascii=False, indent=1) + "\n")
        for thread in threads:
            thread.join()
    log("all phases finished")


if __name__ == "__main__":
    main()
