#!/usr/bin/env python3
"""Apply classification fixes from incoming/review/fix-*.jsonl to station sources.

Each fix line: {"id": "...", "scene": "focus|work|relax|meditation|sport|gaming", "why": "..."}.
The 5 source files mix compact JSON, spaced pretty JSON and JS-style objects, so
we do text surgery: locate the station object enclosing its "id" value, replace
the scene value inside that object only. --dry-run reports match counts only.
"""
import glob
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCES = [
    "public/assets/radio-data.js",
    "public/assets/radio-extra.js",
    "public/assets/radio-imported.js",
    "public/assets/radio-imported-incoming.js",
    "public/assets/radio-retest-sources.js",
]
VALID = {"focus", "work", "relax", "meditation", "sport", "gaming"}


def load_fixes():
    fixes = {}
    conflicts = []
    for f in sorted(glob.glob(str(ROOT / "incoming/review/fix-*.jsonl"))):
        for line in Path(f).read_text().splitlines():
            if not line.strip():
                continue
            r = json.loads(line)
            sid, scene = r["id"], r["scene"]
            if scene not in VALID:
                raise SystemExit(f"invalid scene in {f}: {r}")
            if sid in fixes and fixes[sid] != scene:
                conflicts.append((sid, fixes[sid], scene))
                continue
            fixes[sid] = scene
    return fixes, conflicts


def enclosing_object(text, id_match_end):
    """Given end pos of the "id":"..." match, find the enclosing {...} span."""
    # scan backwards to the nearest '{' (station objects have no nested objects before id)
    start = text.rfind("{", 0, id_match_end)
    if start < 0:
        return None
    depth = 0
    in_str = ""
    esc = False
    for i in range(start, len(text)):
        c = text[i]
        if esc:
            esc = False
            continue
        if c == "\\":
            esc = True
            continue
        if in_str:
            if c == in_str:
                in_str = ""
            continue
        if c in "\"'":
            in_str = c
        elif c == "{":
            depth += 1
        elif c == "}":
            depth -= 1
            if depth == 0:
                return (start, i + 1)
    return None


def main():
    dry = "--dry-run" in sys.argv
    only = [a for a in sys.argv[1:] if not a.startswith("--")]
    fixes, conflicts = load_fixes()
    if conflicts:
        print(f"WARN {len(conflicts)} conflicting fixes (first wins): {conflicts[:5]}")
    print(f"loaded {len(fixes)} unique fixes")
    pending = dict(fixes)
    for path in SOURCES:
        if only and Path(path).name not in only:
            continue
        p = ROOT / path
        text = p.read_text()
        changed = 0
        for sid in list(pending):
            m = re.search(r'"id"\s*:\s*"' + re.escape(sid) + r'"', text)
            if not m:
                continue
            span = enclosing_object(text, m.end())
            if not span:
                print(f"  !! {sid}: no enclosing object in {p.name}")
                continue
            obj = text[span[0]:span[1]]
            new_obj, n = re.subn(r'("scene"\s*:\s*")[a-z]+(")', lambda mm: mm.group(1) + pending[sid] + mm.group(2) if mm.group(0)[span[0]-span[0]:] else mm.group(0), obj, count=1)
            # simpler: unconditional single replace (we already verified old != new at review time)
            if n == 0:
                print(f"  !! {sid}: no scene field in object ({p.name})")
                continue
            text = text[:span[0]] + new_obj + text[span[1]:]
            changed += 1
            del pending[sid]
        print(f"{p.name}: {changed} rewritten")
        if not dry and changed:
            p.write_text(text)
    if pending:
        print(f"NOT FOUND ({len(pending)}): {sorted(pending)[:10]} ...")
        sys.exit(1)
    print("all fixes located")


if __name__ == "__main__":
    main()
