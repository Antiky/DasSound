#!/usr/bin/env python3
"""Combines the test paths into one verdict per channel, plus one table per path.

Four paths stream every channel for 120 seconds (this server directly, through the proxy's
Guangzhou and Wuhan China Mobile entry nodes, and through the Hong Kong exit); two Globalping
home-broadband probes are kept as a supplementary start-of-stream check. Reads the records
under <report-dir>/stream/<method>/ and <report-dir>/gp/<city>/, writes UTF-8 CSV files (with
BOM, like the earlier reports) next to the report directory and, when asked, the per-scene
default order that tools/build-radio.mjs applies to the catalogue.

Usage: aggregate.py --report-dir R [--date 2026-11-30] [--write-ranking public/assets/radio-ranking.json]
"""
import argparse
import csv
import json
import sys
import time
from collections import Counter
from pathlib import Path

STREAM_METHODS = (("direct", "本机直连"), ("cn-gz", "广州移动入口"), ("cn-wh", "武汉移动入口"), ("proxy", "香港代理"))
PROBE_METHODS = (("sh-unicom", "上海联通探针"), ("gz-mobile", "广州移动探针"))
EXIT = {
    "direct": "服务器本机直连（上海 · 电信 IDC，117.50.146.34）",
    "cn-gz": "国内入口：广州移动节点（出口 183.232.141.206，AS56040 中国移动）",
    "cn-wh": "国内入口：武汉移动节点（出口 111.47.246.5，AS9808 中国移动）",
    "proxy": "国外代理：mihomo 出口香港（143.246.50.20）",
    "sh-unicom": "补充探针：上海 · 联通家庭宽带（AS17621）",
    "gz-mobile": "补充探针：广州 · 移动家庭宽带（AS56040）",
}
FIGURES = {
    "combined": "DasRadio-四路可用性测试-综合结果-{date}.csv",
    "direct": "DasRadio-四路可用性测试-本机直连-{date}.csv",
    "cn-gz": "DasRadio-四路可用性测试-广州移动入口-{date}.csv",
    "cn-wh": "DasRadio-四路可用性测试-武汉移动入口-{date}.csv",
    "proxy": "DasRadio-四路可用性测试-香港代理-{date}.csv",
    "sh-unicom": "DasRadio-四路可用性测试-补充-上海联通探针-{date}.csv",
    "gz-mobile": "DasRadio-四路可用性测试-补充-广州移动探针-{date}.csv",
}
TYPE_LABEL = {"broadcast": "电台广播", "single": "单曲 / 循环", "playlist": "曲库歌单"}
METHOD_NOTES = {
    "direct": "服务器自身出口，相当于一家上海电信 IDC 用户的直连体验",
    "cn-gz": "代理的国内区“广州移动”节点，真实国内移动网络出口",
    "cn-wh": "代理的国内区“武汉移动”节点，真实国内移动网络出口（IP 库标注归属地为北京）",
    "proxy": "共享 mihomo 的默认出口；它每次新建连接约 5 秒的握手耗时只影响起播秒",
}
GRADE_MEANING = {
    0: "国内三路全部直连且流畅（每路 97 分以上）", 1: "国内直连分 ≥ 90：多路直连、基本流畅",
    2: "国内直连分 ≥ 55：部分线路不通，或有卡顿", 3: "国内仅一路可达，或严重卡顿",
    4: "国内都不通，仅香港代理可播", 5: "四路都不通",
}
CAVEATS = [
    "流测试是 2026-11-30 12:15–16:15 之间的一次性采样；“不通”里有一部分是当时的线路抖动，重跑会变化。每条线路上失败的频道都已做过二次复核（表里“复测记录”列），复核仍不通的才算结论。",
    "同一来源的几百个频道在同一出口集中并发拉流，会被对方服务器的单 IP 并发限制误伤：Calm Radio 在三条国内线路上评分低于 97 的记录已用 6 并发重测过（平均分回到 94–99.7）。",
    "本机 mihomo 在 12:35、13:35、14:35 被系统定时任务重启过，撞上的香港代理测试都已自动重测；14:35 之后共享代理自动切到了另一个香港节点（45.196.221.222），仅影响个别复测记录。",
    "香港代理每次新建连接固定要 5 秒左右（代理自身握手耗时），所以香港线路的“起播秒”偏高，不计入流畅性。",
    "曲库歌单类频道只抽测 3 首曲目；单曲循环类文件较大时只测前 1–2 分钟的下载速度。",
    "“武汉入口”节点出口 IP 的归属地数据库标注为北京，这里按节点名称记录为武汉。",
    "“补充探针”两列来自 Globalping 家庭宽带探针，只见得到流的开头 10 KB，只反映连通与起播快慢。",
]
FIGURE_DESCRIPT = {
    "combined": "综合结果：每频道一行，评级、评分、四路连通/流畅/起播、码率、分类内排名",
    "direct": "本机直连单项", "cn-gz": "广州移动入口单项", "cn-wh": "武汉移动入口单项", "proxy": "香港代理单项",
    "sh-unicom": "补充：上海联通探针", "gz-mobile": "补充：广州移动探针",
}
# The three mainland paths carry most of the weight; the proxy tells whether the channel works at all.
WEIGHTS = {"direct": 0.30, "cn-gz": 0.25, "cn-wh": 0.25, "proxy": 0.20}
SUFFIX = {"main": "", "retry": ".retry", "fallback": ".fallback"}
GRADE_TEXT = {
    0: "A 国内三路直连且流畅", 1: "B 良好（国内多路直连，基本流畅）", 2: "C 一般（国内部分线路不通，或有卡顿）",
    3: "D 较差（国内仅一路可达，或严重卡顿）", 4: "E 仅代理可播", 5: "F 不可用",
}
# The default order puts channels that work straight from several mainland networks first.
DOMESTIC = ("direct", "cn-gz", "cn-wh")
DOMESTIC_LABEL = {"direct": "本机直连", "cn-gz": "广州", "cn-wh": "武汉"}
ROLE_LABEL = {"primary": "主源", "fallback": "备用流", "retry": "重试后主源"}
OUTCOME_LABEL = {"ok": "播放中", "complete": "下载完成", "partial": "窗口内未下载完", "died_eof": "流被对端关闭",
                 "died_error": "流中断", "failed": "连接失败", "http": "HTTP 错误", "non_audio": "非音频响应",
                 "no_segments": "清单可用但无分片", "no_stream": "无流"}
EXPECTED_PROBE = {"sh-unicom": "Shanghai · AS17621 China Unicom / AS4812 China Telecom", "gz-mobile": "Guangzhou · AS56040 China Mobile"}

STREAM_EMPTY = {"ok": False, "conn": "未测得", "score": None, "smooth": "未测得", "kbps": None, "codec": None, "label": "",
                "bitrate_source": "", "vbr": None, "started": None, "first_byte": None, "play": None, "stall": None, "stalls": None,
                "maxgap": None, "kbps_avg": None, "rate": None, "channels": None, "role": None, "url": "", "window": None,
                "tested_at": "", "ladder": "", "detail": "缺少测试记录", "tracks": 0, "tracks_all": 0, "redo": None,
                "mode": None, "history_text": ""}
PROBE_EMPTY = {"ok": False, "conn": "未测得", "quality": None, "ttfb_ms": None, "total_ms": None, "dns_ms": None,
               "tcp_ms": None, "tls_ms": None, "status": None, "ctype": None, "icy_br": None, "probe": "—", "url": "",
               "error": "缺少探针记录", "tested_at": "", "id": "", "retry": None, "fallback": None, "harness": None}


def labels(score):
    if score is None:
        return "未测得"
    return "流畅" if score >= 97 else "基本流畅" if score >= 80 else "明显卡顿" if score >= 50 else "严重卡顿"


def load(path):
    return json.loads(path.read_text())


def first(value):
    """Repeated response headers arrive as a list; the value is the same on every line."""
    return value[0] if isinstance(value, list) and value else value if not isinstance(value, list) else None


def fmt(value, digits=1):
    if value is None:
        return ""
    return f"{value:.{digits}f}" if isinstance(value, float) else str(value)


def seconds(milliseconds):
    return None if milliseconds is None else milliseconds / 1000


def stream_view(record):
    """Connectivity, smoothness and audio of one 120-second stream test."""
    view = dict(STREAM_EMPTY)
    if record is None:
        return view
    connectivity = record.get("connectivity") or {}
    smoothness = record.get("smoothness") or {}
    audio = record.get("audio") or {}
    attempts = [attempt for attempt in record.get("attempts") or [] if attempt]
    score = smoothness.get("score") if connectivity.get("ok") else None
    tracks = record.get("tracks") or []
    view.update({
        "ok": bool(connectivity.get("ok")), "conn": connectivity.get("verdict") or "未测得",
        "score": (score if score is not None else 0.0) if connectivity.get("ok") else None,
        "smooth": labels(score if connectivity.get("ok") else None),
        "kbps": audio.get("bitrate_kbps"), "codec": audio.get("codec"), "label": audio.get("label") or "",
        "bitrate_source": audio.get("source") or "", "vbr": audio.get("vbr"),
        "started": smoothness.get("started"),
        "first_byte": next((a.get("first_byte_s") for a in attempts if a.get("first_byte_s") is not None), None),
        "play": smoothness.get("play_s"), "stall": smoothness.get("stall_s"), "stalls": smoothness.get("stall_count"),
        "maxgap": smoothness.get("max_gap_s"), "kbps_avg": record.get("kbps_avg"),
        "rate": audio.get("sample_rate"), "channels": audio.get("channels"),
        "role": (record.get("selected") or {}).get("role"), "url": (record.get("selected") or {}).get("url") or "",
        "window": record.get("window"), "tested_at": (record.get("started_at") or "")[:19].replace("T", " "),
        "ladder": " → ".join(f"{ROLE_LABEL.get(a.get('role'), a.get('role'))}：{OUTCOME_LABEL.get(a.get('outcome'), a.get('outcome'))}"
                             for a in attempts),
        "detail": "" if connectivity.get("ok") else (connectivity.get("detail") or connectivity.get("verdict") or ""),
        "tracks": len([t for t in tracks if t.get("outcome") in ("complete", "partial")]), "tracks_all": len(tracks),
        "redo": record.get("redo"), "mode": record.get("mode"),
    })
    if view["ok"] and score is None:
        # Bytes arrived but never enough to start playback: that is not a playable stream.
        view["ok"] = False
        view["score"] = None
        view["conn"] = "不通：连上了但始终未能起播（清单可达，分片不足）"
        view["detail"] = view["conn"]
    history = record.get("history") or []
    if history:
        # A forced re-test keeps the outcomes it replaced: say whether this test passed only on a later try.
        first_failed = any(not entry.get("ok") for entry in reversed(history))
        view["history_text"] = (f"复测 {len(history)} 次后通过" if view["ok"] and first_failed
                                else f"共测 {len(history) + 1} 次" + ("，均不通" if not view["ok"] else ""))
    # Sampled tracks of a playlist each carry their own average rate: describe the measured range.
    # Tracks whose bitrate was only assumed (download cut short before the duration box) do not count.
    if view["mode"] == "playlist":
        measured = [(track["audio"]["codec"], track["audio"]["bitrate_kbps"]) for track in tracks
                    if track.get("outcome") in ("complete", "partial") and (track.get("audio") or {}).get("bitrate_kbps")
                    and (track.get("audio") or {}).get("source") not in ("assumed", "catalog", "icy-br", None)]
        if measured:
            rates = sorted({rate for _, rate in measured})
            codecs = [codec for codec in dict.fromkeys(codec for codec, _ in measured) if codec]
            view["codec"] = "/".join(codecs) or view["codec"]
            view["kbps"] = round((rates[0] + rates[-1]) / 2, 1)
            view["vbr"] = len(rates) > 1
            shown = f"{rates[0]:g}" if len(rates) == 1 else "/".join(f"{rate:g}" for rate in rates)
            view["label"] = f"{view['codec']} {shown} kbps" + ("（各采样曲目不同）" if len(rates) > 1 else "")
            view["bitrate_source"] = "file-size/frames per sampled track"
    return view


def probe_view(records):
    """One Globalping city: the best record wins, otherwise the most recent failure explains it."""
    view = dict(PROBE_EMPTY)
    if not records:
        return view
    used = None
    for role in ("main", "retry", "fallback"):
        candidate = records.get(role)
        if candidate and candidate.get("ok"):
            used = (role, candidate)
            break
    if used is None:
        role = "retry" if "retry" in records else "main"
        used = (role, records[role])
    role, record = used
    timings = record.get("timings_ms") or {}
    ok = bool(record.get("ok"))
    failure = record.get("error") or record.get("harness_error") or (f"HTTP {record.get('status')}" if record.get("status") else "无响应")
    if ok:
        text = "连通" + {"fallback": "（备用流）", "retry": "（重试后）"}.get(role, "")
    else:
        text = "不通：" + str(failure).splitlines()[0][:70]
    probe = record.get("probe") or {}
    first_byte = timings.get("first_byte")
    # Only the start of the stream is seen from a probe, so note how quickly audio began to arrive.
    quality = None
    if ok and first_byte is not None:
        quality = 100 if first_byte <= 1500 else 90 if first_byte <= 3000 else 75 if first_byte <= 6000 else 60
    view.update({
        "ok": ok, "conn": text, "quality": quality, "ttfb_ms": first_byte, "total_ms": timings.get("total"),
        "dns_ms": timings.get("dns"), "tcp_ms": timings.get("tcp"), "tls_ms": timings.get("tls") or 0,
        "status": record.get("status"), "ctype": record.get("content_type"), "icy_br": first(record.get("icy_br")),
        "probe": f"{probe.get('city')} · AS{probe.get('asn')} {probe.get('network')}" if probe else "—",
        "url": record.get("url") or "", "error": None if ok else str(failure).splitlines()[0][:160],
        "tested_at": (record.get("tested_at") or "")[:19].replace("T", " "), "id": record.get("measurement_id") or "",
        "harness": record.get("harness_error"),
    })
    for name in ("retry", "fallback"):
        extra = records.get(name)
        if extra is not None:
            reason = extra.get("error") or extra.get("harness_error") or f"HTTP {extra.get('status')}"
            view[name] = "连通" if extra.get("ok") else "不通：" + str(reason).splitlines()[0][:60]
    return view


def bitrate_summary(views):
    """One bitrate when the streaming paths agree, every path's value when they do not."""
    measured = [(label, views[method]) for method, label in STREAM_METHODS if views[method]["ok"] and views[method]["kbps"]]
    if not measured:
        declared = next((views[method]["icy_br"] for method, _ in PROBE_METHODS if views[method]["icy_br"]), None)
        if declared:
            return {"text": f"{declared} kbps", "same": "仅探针声明", "per_path": "", "basis": "国内探针响应头 icy-br（未能实测）", "kbps": float(declared)}
        return {"text": "", "same": "未测得", "per_path": "", "basis": "", "kbps": None}
    reference_label, reference = measured[0]
    # Variable-bitrate audio naturally differs by a few percent between two captures.
    agree = True
    for _, view in measured[1:]:
        tolerance = 0.2 if reference["vbr"] or view["vbr"] else 0.05
        if view["codec"] != reference["codec"] or abs(view["kbps"] - reference["kbps"]) > max(1.5, tolerance * reference["kbps"]):
            agree = False
    basis = "、".join(label for label, _ in measured) + " 120 秒拉流实测（" + reference["bitrate_source"] + "）"
    per_path = "；".join(f"{label} {view['label']}" for label, view in measured)
    same = "一致" if agree and len(measured) > 1 else "一致" if agree else "不一致（见各路实测码率）"
    if len(measured) == 1:
        same = "仅一路可测"
    return {"text": reference["label"], "same": same, "per_path": per_path if not agree else "",
            "basis": basis, "kbps": reference["kbps"]}


def domestic_mean(view):
    """Mean smoothness over the three mainland paths, with an unreachable path counting as 0."""
    return round(sum(view[method]["score"] if view[method]["ok"] else 0 for method in DOMESTIC) / len(DOMESTIC), 1)


def grade_of(view):
    """0 best … 5 unusable, by how widely a channel works straight from mainland networks."""
    connected = [view[method] for method in DOMESTIC if view[method]["ok"]]
    if not connected:
        return 4 if view["proxy"]["ok"] else 5
    worst = min(item["score"] for item in connected)
    mean = domestic_mean(view)
    if len(connected) == len(DOMESTIC) and worst >= 97:
        return 0
    return 1 if mean >= 90 else 2 if mean >= 55 else 3


def evaluate(channel, stream, probes):
    view = {}
    for method, _ in STREAM_METHODS:
        view[method] = stream_view(stream.get((channel["id"], method)))
        if view[method]["conn"] == "未测得":
            view[method]["conn"] = "未测得（缺少记录）"
    for method, _ in PROBE_METHODS:
        view[method] = probe_view(probes.get((channel["id"], method), {}))
        if view[method]["probe"] == "—" and probes.get((channel["id"], method)):
            # The first minutes of the run stored results without the probe's identity.
            view[method]["probe"] = EXPECTED_PROBE[method] + "（该条未记录节点）"
    up = [DOMESTIC_LABEL[method] for method in DOMESTIC if view[method]["ok"]]
    down = [DOMESTIC_LABEL[method] for method in DOMESTIC if not view[method]["ok"] and view[method]["conn"].startswith("不通")]
    unknown = [DOMESTIC_LABEL[method] for method in DOMESTIC if view[method]["conn"].startswith("未测得")]
    connectivity = f"国内直连 {len(up)}/3" + (f"（{'、'.join(up)}）" if up else "")
    if down:
        connectivity += f"；不通：{'、'.join(down)}"
    if unknown:
        connectivity += f"；未测：{'、'.join(unknown)}"
    connectivity += "；香港代理 " + ("可达" if view["proxy"]["ok"] else "不通" if view["proxy"]["conn"].startswith("不通") else "未测")
    probes_up = [label for method, label in PROBE_METHODS if view[method]["ok"]]
    supplementary = f"补充探针 {len(probes_up)}/2 可连" if all(not view[m]["conn"].startswith("未测得") for m, _ in PROBE_METHODS) else "补充探针未测完"
    scores = [view[method]["score"] for method, _ in STREAM_METHODS if view[method]["ok"]]
    if scores:
        worst = min(scores)
        weak = [f"{label} {view[method]['smooth']} {view[method]['score']:g}" for method, label in STREAM_METHODS
                if view[method]["ok"] and view[method]["score"] < 97]
        smoothness = labels(worst) if not weak else f"{labels(worst)}（{'；'.join(weak)}，其余流畅）"
    else:
        smoothness = "—（四路均未能持续播放）"
    total = round(sum(WEIGHTS[method] * (view[method]["score"] if view[method]["ok"] else 0) for method in WEIGHTS), 1)
    grade = grade_of(view)
    bitrate = bitrate_summary(view)
    notes = []
    for method, label in STREAM_METHODS:
        if view[method]["redo"]:
            notes.append(f"{label}备用流/重试未测完（时间不足）")
        elif view[method]["ok"] and "后通过" in view[method]["history_text"]:
            notes.append(f"{label}首测不通、复测通过")
        if view[method]["conn"].startswith("未测得"):
            notes.append(f"{label}缺少测试记录")
    if channel["mode"] == "playlist":
        tracks = next((view[m]["tracks"] for m, _ in STREAM_METHODS if view[m]["ok"]), 0)
        notes.append(f"曲库歌单采样 3 首中 {tracks} 首可用（探针只探测第 1 首）")
    for method, _ in PROBE_METHODS:
        if view[method]["harness"]:
            notes.append("国内探针一时无可用节点，该项未测")
    view.update(connectivity=connectivity, supplementary=supplementary, smoothness=smoothness, total=total,
                domestic=domestic_mean(view), grade=grade, bitrate=bitrate, notes="；".join(notes))
    return view


def base_columns(channel):
    return [channel["id"], channel["name"], channel["sceneLabel"], channel["genre"],
            TYPE_LABEL.get(channel["type"], channel["type"]), channel["sourceName"]]


def path_cells(view):
    """Connectivity, smoothness, score and start time of one streaming path."""
    return [view["conn"], view["smooth"] if view["ok"] else "—", fmt(view["score"]), fmt(view["started"], 2)]


STREAM_HEADER = ["频道 ID", "频道", "场景", "曲风", "类型", "来源", "测试出口", "实际使用的音源", "连通性", "失败原因", "流畅性",
                 "流畅度评分(0-100)", "起播秒", "首字节秒", "播放秒", "卡顿秒", "卡顿次数", "最长无数据间隙秒", "平均接收速度 kbps",
                 "实测音频码率", "编码", "采样率 Hz", "声道", "码率依据", "测试窗口秒", "测试时间", "复测记录", "尝试过程(主源→备用流→重试)"]


def stream_row(channel, view, method):
    source = " ".join(part for part in (ROLE_LABEL.get(view["role"], ""), view["url"]) if part)
    progress = f"采样曲目可用 {view['tracks']}/{view['tracks_all']}" if view["tracks_all"] else view["ladder"]
    return base_columns(channel) + [EXIT[method]] + [
        source, view["conn"], view["detail"], view["smooth"], fmt(view["score"]), fmt(view["started"], 2),
        fmt(view["first_byte"], 2), fmt(view["play"]), fmt(view["stall"]), fmt(view["stalls"]), fmt(view["maxgap"]),
        fmt(view["kbps_avg"]), view["label"], view["codec"] or "", fmt(view["rate"], 0), fmt(view["channels"], 0),
        view["bitrate_source"], fmt(view["window"], 0), view["tested_at"], view["history_text"], progress,
    ]


PROBE_HEADER = ["频道 ID", "频道", "场景", "曲风", "类型", "来源", "探测地址", "探针(城市 · 网络)", "连通性", "HTTP 状态", "响应类型",
                "首字节毫秒", "总耗时毫秒", "DNS毫秒", "TCP毫秒", "TLS毫秒", "失败原因", "重试结果", "备用流结果", "声明码率 icy-br",
                "测试时间", "Globalping 测量 ID"]


def probe_row(channel, view):
    return base_columns(channel) + [
        view["url"], view["probe"], view["conn"], fmt(view["status"], 0), view["ctype"] or "", fmt(view["ttfb_ms"], 0),
        fmt(view["total_ms"], 0), fmt(view["dns_ms"], 0), fmt(view["tcp_ms"], 0), fmt(view["tls_ms"], 0),
        view["error"] or "", view["retry"] or "", view["fallback"] or "", fmt(view["icy_br"]), view["tested_at"], view["id"],
    ]


COMBINED_HEADER = (["分类内排名", "频道 ID", "频道", "场景", "曲风", "类型", "来源", "综合评级", "综合评分(0-100)", "国内直连分(三路均值，不通记0)", "综合连通性", "综合流畅性"]
                   + [f"{label}·{column}" for _, label in STREAM_METHODS for column in ("连通性", "流畅性", "评分", "起播秒")]
                   + ["音频码率（各路一致时只列一次）", "码率是否一致", "各路实测码率（不一致时）", "码率依据", "说明",
                      "补充·上海联通探针（连通性 / 首字节秒）", "补充·广州移动探针（连通性 / 首字节秒）"])


def combined_row(channel, view, rank):
    cells = []
    for method, _ in STREAM_METHODS:
        cells += path_cells(view[method])
    probes = [f"{view[m]['conn']}" + (f" / {seconds(view[m]['ttfb_ms']):.2f} s" if view[m]["ttfb_ms"] is not None else "")
              for m, _ in PROBE_METHODS]
    return [rank] + base_columns(channel) + [
        GRADE_TEXT[view["grade"]], fmt(view["total"]), fmt(view["domestic"], 1),
        view["connectivity"] + "；" + view["supplementary"], view["smoothness"],
    ] + cells + [
        view["bitrate"]["text"], view["bitrate"]["same"], view["bitrate"]["per_path"], view["bitrate"]["basis"], view["notes"],
    ] + probes


def write_csv(path, header, rows):
    with open(path, "w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.writer(handle)
        writer.writerow(header)
        writer.writerows(rows)


def sort_key(channel, view, index, scene_order):
    """Best first inside a scene: grade, then how well it plays straight from the mainland (an
    unreachable path counts as 0), then whether the proxy works too, then audio bitrate, then the
    old position."""
    proxy = view["proxy"]["score"] if view["proxy"]["ok"] else 0
    return (scene_order[channel["scene"]], view["grade"], -view["domestic"], -proxy, -(view["bitrate"]["kbps"] or 0), index)


def main():
    parser = argparse.ArgumentParser(description="Build the availability tables from the stored test records.")
    parser.add_argument("--report-dir", required=True)
    parser.add_argument("--date", default="2026-11-30")
    parser.add_argument("--write-ranking", default="", help="also write the per-scene default order for the build")
    parser.add_argument("--allow-partial", action="store_true", help="write the ranking even if some tests are missing")
    args = parser.parse_args()
    report_dir = Path(args.report_dir).resolve()
    reports = report_dir.parent
    report = load(report_dir / "channels.json")
    channels, scenes = report["channels"], report["scenes"]
    stream, probes = {}, {}
    for method, _ in STREAM_METHODS:
        folder = report_dir / "stream" / method
        if not folder.exists():
            continue
        for path in sorted(folder.glob("*.json")):
            if not path.name.startswith("_"):
                try:
                    record = load(path)
                except (OSError, ValueError):
                    continue
                stream[(path.stem, method)] = record
    for city, _ in PROBE_METHODS:
        for station in {path.name.split(".")[0] for path in (report_dir / "gp" / city).glob("*.json")}:
            records = {}
            for role, suffix in SUFFIX.items():
                candidate = report_dir / "gp" / city / (station + suffix + ".json")
                if candidate.exists():
                    records[role] = load(candidate)
            probes[(station, city)] = records
    evaluated = [channel_index for channel_index in ((c, evaluate(c, stream, probes), i) for i, c in enumerate(channels))]
    scene_order = {scene["id"]: position for position, scene in enumerate(scenes)}
    evaluated.sort(key=lambda item: sort_key(item[0], item[1], item[2], scene_order))
    rank_in_scene, seen, order_by_scene = {}, Counter(), {scene["id"]: [] for scene in scenes}
    for channel, view, _ in evaluated:
        seen[channel["scene"]] += 1
        rank_in_scene[channel["id"]] = seen[channel["scene"]]
        order_by_scene[channel["scene"]].append(channel["id"])
    for method, _ in STREAM_METHODS:
        if (report_dir / "stream" / method).exists():
            write_csv(reports / FIGURES[method].format(date=args.date), STREAM_HEADER,
                      [stream_row(channel, view[method], method) for channel, view, _ in evaluated])
    for method, _ in PROBE_METHODS:
        if (report_dir / "gp" / method).exists():
            write_csv(reports / FIGURES[method].format(date=args.date), PROBE_HEADER,
                      [probe_row(channel, view[method]) for channel, view, _ in evaluated])
    write_csv(reports / FIGURES["combined"].format(date=args.date), COMBINED_HEADER,
              [combined_row(channel, view, rank_in_scene[channel["id"]]) for channel, view, _ in evaluated])
    untested = sum(1 for _, view, _ in evaluated for method, _ in STREAM_METHODS if view[method]["conn"].startswith("未测得"))
    untested_probes = sum(1 for _, view, _ in evaluated for method, _ in PROBE_METHODS if view[method]["conn"].startswith("未测得"))
    if args.write_ranking:
        if untested and not args.allow_partial:
            sys.exit(f"refusing to write the ranking: {untested} streaming test results are missing (pass --allow-partial to override)")
        ranking = Path(args.write_ranking)
        ranking.parent.mkdir(parents=True, exist_ok=True)
        ranking.write_text(json.dumps({
            "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
            "source": FIGURES["combined"].format(date=args.date),
            "order": order_by_scene,
        }, ensure_ascii=False, indent=1) + "\n")
    print(f"{len(channels)} channels; missing streaming results: {untested}; missing probe results: {untested_probes}")
    print("综合评级:", dict(sorted(Counter(f"{GRADE_TEXT[view['grade']][0]} {GRADE_TEXT[view['grade']][2:]}" for _, view, _ in evaluated).items())))
    for method, label in list(STREAM_METHODS) + list(PROBE_METHODS):
        connected = sum(1 for _, view, _ in evaluated if view[method]["ok"])
        missing = sum(1 for _, view, _ in evaluated if view[method]["conn"].startswith("未测得"))
        print(f"{label}: 连通 {connected}，未测 {missing}")
    for method, label in STREAM_METHODS:
        verdicts = Counter(view[method]["smooth"] for _, view, _ in evaluated if view[method]["ok"])
        print(f"{label} 流畅性: " + "，".join(f"{name} {verdicts.get(name, 0)}" for name in ("流畅", "基本流畅", "明显卡顿", "严重卡顿")))
    print("码率一致性:", dict(Counter(view["bitrate"]["same"].split("（")[0] for _, view, _ in evaluated)))
    if args.write_ranking:
        print("ranking written to", ranking)


if __name__ == "__main__":
    main()
