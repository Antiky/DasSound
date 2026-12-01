#!/usr/bin/env python3
"""Writes the Markdown summary report of the availability test from the stored records.

Usage: report.py --report-dir R --date 2026-11-30 [--top 10]
                 [--baseline reports/R/baseline-before-final-retest.csv]
"""
import argparse
import csv
import json
import statistics
import sys
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import aggregate as ag  # noqa: E402

GOOD = ("ok", "complete", "partial")


def collect(report_dir):
    """Evaluated view of every channel, plus the raw stream records."""
    channels = ag.load(report_dir / "channels.json")["channels"]
    stream, probes = {}, {}
    for method, _ in ag.STREAM_METHODS:
        for path in (report_dir / "stream" / method).glob("*.json"):
            if not path.name.startswith("_"):
                stream[(path.stem, method)] = ag.load(path)
    for city, _ in ag.PROBE_METHODS:
        for station in {path.name.split(".")[0] for path in (report_dir / "gp" / city).glob("*.json")}:
            records = {}
            for role, suffix in ag.SUFFIX.items():
                candidate = report_dir / "gp" / city / (station + suffix + ".json")
                if candidate.exists():
                    records[role] = ag.load(candidate)
            probes[(station, city)] = records
    views = {}
    for index, channel in enumerate(channels):
        views[channel["id"]] = ag.evaluate(channel, stream, probes)
        views[channel["id"]]["index"] = index
    return channels, views, stream


def attempt_note(stream, method, station):
    """Which attempt of the latest test produced audio, and whether earlier tests had failed."""
    record = stream.get((station, method))
    if not record:
        return ""
    attempts = [attempt for attempt in record.get("attempts") or [] if attempt]
    good = next((index for index, attempt in enumerate(attempts) if attempt.get("outcome") in GOOD), None)
    if good is None:
        return ""
    retries = sum(1 for attempt in attempts[:good] if attempt.get("role") == "retry")
    used = "备用流" if attempts[good].get("role") == "fallback" else "主源"
    note = used + (f"，第 {retries} 次重试才成功" if retries else "")
    earlier = sum(1 for entry in record.get("history") or [] if not entry.get("ok"))
    if earlier:
        note += f"；此前 {earlier} 轮曾记录为不通"
    return note


def rehabilitation(report_dir, channels, views, stream, baseline):
    """Section comparing the final re-test with the baseline table saved before it."""
    import csv
    rows = list(csv.reader(open(baseline, encoding="utf-8-sig")))
    header, data = rows[0], rows[1:]
    column = {name: index for index, name in enumerate(header)}
    before = {row[column["频道 ID"]]: row for row in data}
    rehabilitated, worsened, changed = [], [], []
    for channel in channels:
        old = before.get(channel["id"])
        if not old:
            continue
        view = views[channel["id"]]
        for rank, (method, label) in enumerate(ag.STREAM_METHODS):
            old_conn = old[column[f"{label}·连通性"]]
            if old_conn.startswith("不通") and view[method]["ok"]:
                rehabilitated.append((rank, channel, method, label, view[method], old_conn))
            elif not old_conn.startswith("不通") and not view[method]["ok"]:
                worsened.append((rank, channel, label, view[method]))
        old_grade, new_grade = old[column["综合评级"]][0], ag.GRADE_TEXT[view["grade"]][0]
        if old_grade != new_grade:
            changed.append((channel, old_grade, new_grade, old[column["国内直连分(三路均值，不通记0)"]], view["domestic"]))
    rehabilitated.sort(key=lambda item: (item[0], item[1]["scene"], item[1]["name"]))
    worsened.sort(key=lambda item: (item[0], item[1]["scene"], item[1]["name"]))
    out = ["## 3. 终审复测：平反名单", "",
           "终审复测只针对国内三条线路上记录为不通的“线路 × 频道”（以复测前存下的综合表为基线）：每条线路并发 2、"
           "观察窗口 180 秒、连接/首字节/无数据超时加长到 30/45/30 秒、比常规多一次重试。", "",
           f"平反（复测前不通，复测后可播）共 **{len(rehabilitated)}** 个线路对：", ""]
    if rehabilitated:
        out += ["| 频道 | 分类 | 线路 | 复测后流畅性 | 评分 | 观察秒 | 哪次尝试成功 | 复测前原因 |",
                "| --- | --- | --- | --- | --- | --- | --- | --- |"]
        for _, channel, method, label, item, old_conn in rehabilitated:
            out.append(f"| {channel['name']} | {channel['sceneLabel']} | {label} | {item['smooth']} | {item['score']:g} | "
                       f"{item['window'] or ''} | {attempt_note(stream, method, channel['id'])} | {old_conn[3:60]} |")
    else:
        out.append("没有线路对在终审复测中恢复。")
    if worsened:
        out += ["", "反过来，复测后变为不通的线路对（复测前能通）：", "",
                "| 频道 | 分类 | 线路 | 现在的原因 |", "| --- | --- | --- | --- |"]
        out += [f"| {channel['name']} | {channel['sceneLabel']} | {label} | {item['conn'][:70]} |"
                for _, channel, label, item in worsened]
    out += ["", f"综合评级发生变化的频道（{len(changed)} 个）：", "",
            "| 频道 | 分类 | 复测前 | 复测后 | 国内直连分 |", "| --- | --- | --- | --- | --- |"]
    out += [f"| {channel['name']} | {channel['sceneLabel']} | {old_grade} | {new_grade} | {old_mean} → {new_mean:g} |"
            for channel, old_grade, new_grade, old_mean, new_mean in changed] or ["| （没有） | | | | |"]
    return out + [""]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--report-dir", required=True)
    parser.add_argument("--date", default="2026-11-30")
    parser.add_argument("--top", type=int, default=10)
    parser.add_argument("--baseline", default="",
                        help="combined-results CSV saved before the final re-test (adds a before/after section)")
    args = parser.parse_args()
    report_dir = Path(args.report_dir).resolve()
    channels, views, stream = collect(report_dir)
    scenes = ag.load(report_dir / "channels.json")["scenes"]
    by_id = {channel["id"]: channel for channel in channels}
    out = [f"# DasRadio 频道可用性测试汇总报告（{args.date}）", ""]
    out += ["## 1. 测试方法", "",
            f"对目录中的全部 {len(channels)} 个频道，从四条线路各做一次 120 秒持续拉流：", "",
            "| 线路 | 出口 | 说明 |", "| --- | --- | --- |"]
    for method, label in ag.STREAM_METHODS:
        out.append(f"| {label} | {ag.EXIT[method]} | {ag.METHOD_NOTES[method]} |")
    out += ["", "三项指标：**连通性**（按页面播放器的方式请求音频，主源 → 备用流 → 重试）、**流畅性**"
            "（用 <audio> 式缓冲模型回放观察窗口内每个数据块的到达时间：缓冲 1 秒起播、耗尽即卡顿，"
            "得分 = 播放 /（播放 + 卡顿）；97 以上流畅，80 以上基本流畅，50 以上明显卡顿）、**音频码率**"
            "（直接解析音频帧实测，不依赖电台自报）。", "",
            "另有 Globalping 家庭宽带探针（上海·联通、广州·移动）的单次 HTTP 探测作为补充列，不参与评级。", ""]

    out += ["## 2. 总体结果", "",
            "| 线路 | 可播 | 流畅 | 基本流畅 | 明显卡顿 | 严重卡顿 | 不通 | 起播中位秒 |", "| --- | --- | --- | --- | --- | --- | --- | --- |"]
    for method, label in ag.STREAM_METHODS:
        items = [views[channel["id"]][method] for channel in channels]
        verdicts = Counter(item["smooth"] for item in items if item["ok"])
        starts = sorted(item["started"] for item in items if item["ok"] and item["started"] is not None)
        ok = sum(1 for item in items if item["ok"])
        out.append(f"| {label} | {ok} | {verdicts.get('流畅', 0)} | {verdicts.get('基本流畅', 0)} | {verdicts.get('明显卡顿', 0)} | "
                   f"{verdicts.get('严重卡顿', 0)} | {len(items) - ok} | {statistics.median(starts) if starts else 0:.1f} |")
    grades = Counter(views[channel["id"]]["grade"] for channel in channels)
    out += ["", "综合评级（国内多地可直连且流畅者优先）：", "", "| 评级 | 含义 | 频道数 |", "| --- | --- | --- |"]
    for grade in sorted(ag.GRADE_TEXT):
        out.append(f"| {ag.GRADE_TEXT[grade]} | {ag.GRADE_MEANING[grade]} | {grades.get(grade, 0)} |")
    out.append("")

    if args.baseline:
        out += rehabilitation(report_dir, channels, views, stream, args.baseline)

    scene_order = {scene["id"]: position for position, scene in enumerate(scenes)}
    ranked = sorted(channels, key=lambda channel: ag.sort_key(channel, views[channel["id"]], views[channel["id"]]["index"], scene_order))
    position, seen = {}, Counter()
    for channel in ranked:
        seen[channel["scene"]] += 1
        position[channel["id"]] = seen[channel["scene"]]
    out += [f"## 4. 各分类排序结果（每类前 {args.top} 名；完整 {len(channels)} 行见综合结果 CSV）", ""]
    for scene in scenes:
        members = [channel for channel in ranked if channel["scene"] == scene["id"]]
        counts = Counter(views[channel["id"]]["grade"] for channel in members)
        out += [f"### {scene['label']}（{len(members)} 个）", "",
                " / ".join(f"{ag.GRADE_TEXT[grade][0]} {counts.get(grade, 0)}" for grade in sorted(ag.GRADE_TEXT) if counts.get(grade)), "",
                "| 排名 | 频道 | 评级 | 国内直连分 | 码率 | 本机直连 | 广州 | 武汉 | 香港 |", "| --- | --- | --- | --- | --- | --- | --- | --- | --- |"]
        for channel in members[:args.top]:
            view = views[channel["id"]]
            flags = ["✓" if view[method]["ok"] and view[method]["score"] >= 97 else "△" if view[method]["ok"] else "✗"
                     for method, _ in ag.STREAM_METHODS]
            out.append(f"| {position[channel['id']]} | {channel['name']} | {ag.GRADE_TEXT[view['grade']][0]} | {view['domestic']:g} | "
                       f"{view['bitrate']['text'] or '—'} | {' | '.join(flags)} |")
        tail = [channel for channel in members if views[channel["id"]]["grade"] >= 4]
        if tail:
            out += ["", "分类末尾（仅代理可播 / 不可用）：" + "、".join(channel["name"] for channel in tail)]
        out.append("")

    for grade, title in ((5, "## 5. 四路都不通的频道"), (4, "## 6. 国内都不通、只有香港代理能播的频道")):
        members = [channel for channel in channels if views[channel["id"]]["grade"] == grade]
        out += [title + f"（{len(members)} 个）", ""]
        if members:
            out += ["| 频道 | 分类 | 本机直连 | 广州 | 武汉 | 香港 | 主要原因 |", "| --- | --- | --- | --- | --- | --- |"]
            for channel in sorted(members, key=lambda channel: (scene_order[channel["scene"]], position[channel["id"]])):
                view = views[channel["id"]]
                marks = ["✓" if view[method]["ok"] else "✗" for method, _ in ag.STREAM_METHODS]
                reason = next((view[method]["conn"] for method, _ in ag.STREAM_METHODS if not view[method]["ok"]), "")
                out.append(f"| {channel['name']} | {channel['sceneLabel']} | {' | '.join(marks)} | {reason[:90]} |")
        out.append("")

    out += ["## 7. 目录数据勘误（实测码率与目录登记不一致）", "", "| 频道 | 目录登记 | 实测 |", "| --- | --- | --- |"]
    for channel in channels:
        view = views[channel["id"]]
        declared = by_id[channel["id"]].get("bitrate")
        if view["bitrate"]["kbps"] and declared and abs(view["bitrate"]["kbps"] - declared) > max(8, 0.1 * declared):
            out.append(f"| {channel['name']} | {declared} kbps | {view['bitrate']['text']} |")
    out.append("")

    out += ["## 8. 解读时需要知道的事", ""] + [f"- {note}" for note in ag.CAVEATS] + [""]
    out += ["## 9. 文件清单", "", "| 文件 | 内容 |", "| --- | --- |"]
    for key, pattern in ag.FIGURES.items():
        out.append(f"| `reports/{pattern.format(date=args.date)}` | {ag.FIGURE_DESCRIPT[key]} |")
    out.append("")
    target = report_dir.parent / f"DasRadio-四路可用性测试-汇总报告-{args.date}.md"
    target.write_text("\n".join(out) + "\n")
    print("report written to", target)


if __name__ == "__main__":
    main()
