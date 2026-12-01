#!/usr/bin/env python3
"""Splits the exported channels into disjoint, similarly composed batches for parallel probing.

Each batch gets about the same share of every channel type, so the heavy stream types are
spread evenly. Re-running with the same channel list reproduces the same batches.

Usage: make_batches.py --report-dir R --count 15
"""
import argparse
import json
import random
from collections import defaultdict
from pathlib import Path


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--report-dir", required=True)
    parser.add_argument("--count", type=int, default=15)
    parser.add_argument("--seed", type=int, default=20261130)
    args = parser.parse_args()
    report_dir = Path(args.report_dir).resolve()
    channels = json.loads((report_dir / "channels.json").read_text())["channels"]
    groups = defaultdict(list)
    for channel in channels:
        groups[channel["mode"]].append(channel)
    batches = [{"batch": f"batch-{index + 1:02d}", "stations": []} for index in range(args.count)]
    rng = random.Random(args.seed)
    # Heaviest first so that the remainder spreads across batches rather than clustering.
    for mode in sorted(groups, key=lambda name: -len(groups[name])):
        members = groups[mode]
        rng.shuffle(members)
        for index, channel in enumerate(members):
            batches[(index * 7 + len(mode)) % args.count]["stations"].append(channel["id"])
    for batch in batches:
        batch["stations"].sort()
    output = report_dir / "batches"
    output.mkdir(exist_ok=True)
    for batch in batches:
        (output / (batch["batch"] + ".json")).write_text(json.dumps(batch, ensure_ascii=False, indent=1) + "\n")
    # Verification: nothing lost, nothing duplicated.
    seen = [station for batch in batches for station in batch["stations"]]
    assert len(seen) == len(set(seen)) == len(channels), "batches must partition the channel list"
    assert set(seen) == {channel["id"] for channel in channels}
    print(f"{len(channels)} channels -> {args.count} batches: " + ", ".join(str(len(batch["stations"])) for batch in batches))


if __name__ == "__main__":
    main()
