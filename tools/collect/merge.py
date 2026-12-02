#!/usr/bin/env python3
"""Merge agent batch JSONL files: dedupe, validate, re-prescreen, and count.

Usage:
  merge.py --status                     # 概览：各批次条数、总量、距 2000 的差额
  merge.py --validate                   # 校验所有记录格式+查重，列出问题
  merge.py --prescreen [--refresh]      # 对还没跑过预筛的记录跑 prescreen（直连+代理），F 级标记剔除
"""
import argparse
import json
import re
import subprocess
import sys
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
INCOMING = ROOT / "incoming"
BATCH = INCOMING / "batch"

SCENES = {'study', 'coding', 'reading', 'writing', 'work', 'focus', 'relax', 'meditation', 'sleep', 'sport', 'gaming'}
GENRES = {'ambient', 'chill', 'classical', 'edm', 'electronic', 'folk', 'hiphop', 'instrumental', 'jazz',
          'latin', 'lofi', 'meditation', 'nature', 'noise', 'pop', 'rock', 'soul', 'soundtrack', 'variety'}
LANGS = {'cmn', 'de', 'en', 'fr', 'ja', 'mul', 'pt', 'sa', 'und', 'yue', 'zxx'}
MODES = {'live', 'hls'}
TARGET = 4000
ONLINE = 750


def norm_url(u):
    if not u:
        return ''
    u = u.strip().lower()
    u = re.sub(r'^https?://', '', u).rstrip('/')
    return u


def norm_name(n):
    n = unicodedata.normalize('NFKC', n or '').lower()
    return re.sub(r'[^a-z0-9\u4e00-\u9fff]+', '', n)


def load_all():
    records = []
    if not BATCH.exists():
        return records
    for f in sorted(BATCH.glob('*.jsonl')):
        for ln, line in enumerate(f.read_text(encoding='utf-8').splitlines(), 1):
            line = line.strip()
            if not line:
                continue
            try:
                records.append((f.name, ln, json.loads(line)))
            except json.JSONDecodeError as e:
                records.append((f.name, ln, {'_error': str(e), '_raw': line[:120]}))
    return records


def existing_keys():
    urls = set(filter(None, (INCOMING / 'existing-urls.txt').read_text().splitlines()))
    names = set(filter(None, (INCOMING / 'existing-names.txt').read_text().splitlines()))
    ids = set(filter(None, (INCOMING / 'existing-ids.txt').read_text().splitlines()))
    return urls, names, ids


def validate(rec, urls, names, ids, seen_ids, seen_urls):
    errs = []
    for k in ('id', 'name', 'description', 'scene', 'genre', 'languageCode', 'source', 'mode', 'url'):
        if k not in rec:
            errs.append(f'缺字段 {k}')
    if errs:
        return errs
    if rec['id'] in ids:
        errs.append(f'id 与线上冲突: {rec["id"]}')
    elif rec['id'] in seen_ids:
        errs.append(f'id 重复')
    if norm_url(rec['url']) in urls:
        errs.append('URL 与线上重复')
    elif norm_url(rec['url']) in seen_urls:
        errs.append('URL 与其他批次重复')
    if norm_name(rec['name']) in names:
        errs.append(f'名称与线上近似: {rec["name"]}')
    if rec['scene'] not in SCENES:
        errs.append(f'scene 非法: {rec["scene"]}')
    if rec['genre'] not in GENRES:
        errs.append(f'genre 非法: {rec["genre"]}')
    if rec['languageCode'] not in LANGS:
        errs.append(f'languageCode 非法: {rec["languageCode"]}')
    if rec['mode'] not in MODES:
        errs.append(f'mode 非法: {rec["mode"]}（本流水线只收 live/hls）')
    if not re.match(r'^dir-[a-z0-9-]+-[0-9a-f]{6,8}$', rec['id']):
        errs.append(f'id 格式不规范: {rec["id"]}')
    if not rec.get('cover'):
        errs.append('缺 cover 封面原图')
    if not rec.get('details'):
        errs.append('缺 details 中文详情')
    ps = rec.get('prescreen') or {}
    if not (ps.get('direct') or ps.get('proxy')):
        errs.append('预筛两路都失败（F 级，应剔除）')
    return errs


def run_prescreen(url, proxy, seconds=8):
    cmd = [sys.executable, str(ROOT / 'tools/collect/prescreen.py'), url, '--seconds', str(seconds)]
    if proxy:
        cmd.append('--proxy')
    try:
        out = subprocess.run(cmd, capture_output=True, timeout=seconds * 4 + 20).stdout.decode()
        line = next((l for l in out.splitlines() if l.startswith('{')), '')
        return json.loads(line) if line else {'ok': False, 'reason': 'no-output'}
    except Exception as e:
        return {'ok': False, 'reason': str(e)[:80]}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--status', action='store_true')
    ap.add_argument('--validate', action='store_true')
    ap.add_argument('--prescreen', action='store_true')
    ap.add_argument('--refresh', action='store_true')
    ap.add_argument('--seconds', type=int, default=8)
    ap.add_argument('--concurrency', type=int, default=8)
    args = ap.parse_args()

    records = load_all()
    ok_recs = [(f, n, r) for f, n, r in records if '_error' not in r]
    bad_json = [(f, n, r) for f, n, r in records if '_error' in r]

    print(f'批次文件: {len(list(BATCH.glob("*.jsonl"))) if BATCH.exists() else 0}')
    print(f'记录总数: {len(records)}（坏行 {len(bad_json)}）')
    from collections import Counter
    by_batch = Counter(f for f, _, _ in ok_recs)
    for name, cnt in sorted(by_batch.items()):
        print(f'  {name}: {cnt}')
    prescreened = sum(1 for _, _, r in ok_recs if r.get('prescreen', {}).get('direct') or r.get('prescreen', {}).get('proxy'))
    print(f'预筛通过: {prescreened}')
    print(f'线上现有: {ONLINE}，目标: {TARGET}，还需约: {max(0, TARGET - ONLINE - prescreened)}')


    if args.status:
        return

    urls, names, ids = existing_keys()
    seen_ids, seen_urls = set(), set()
    problems, f_grade = [], []
    for f, n, rec in ok_recs:
        errs = validate(rec, urls, names, ids, seen_ids, seen_urls)
        seen_ids.add(rec.get('id'))
        seen_urls.add(norm_url(rec.get('url')))
        if any('F 级' in e for e in errs):
            f_grade.append((f, n, rec.get('id')))
        if errs:
            problems.append((f, n, rec.get('id', '?'), errs))
    print(f'\n格式/查重问题: {len(problems)}；F 级待剔除: {len(f_grade)}')
    for f, n, rid, errs in problems[:40]:
        print(f'  {f}:{n} {rid}: {"; ".join(errs)}')
    if len(problems) > 40:
        print(f'  …还有 {len(problems) - 40} 条')

    if args.prescreen:
        todo = [(f, n, r) for f, n, r in ok_recs
                if args.refresh or not (r.get('prescreen') or {}).get('tested')]
        print(f'\n需预筛: {len(todo)}')
        # 就地改写各批次文件
        by_file = {}
        for f, n, r in todo:
            by_file.setdefault(f, []).append((n, r))

        def screen(rec):
            d = run_prescreen(rec['url'], False, args.seconds)
            p = run_prescreen(rec['url'], True, args.seconds) if not d.get('ok') else {'ok': False, 'skipped': 'direct-ok'}
            return {'tested': True, 'direct': bool(d.get('ok')), 'proxy': bool(p.get('ok')),
                    'kind': d.get('kind') or p.get('kind') or '', 'kbps': d.get('kbps') or p.get('kbps') or 0}

        for fname, items in by_file.items():
            path = BATCH / fname
            lines = path.read_text(encoding='utf-8').splitlines()
            with ThreadPoolExecutor(max_workers=args.concurrency) as pool:
                results = list(pool.map(screen, (r for _, r in items)))
            for (ln_no, rec), ps in zip(items, results):
                rec['prescreen'] = ps
                lines[ln_no - 1] = json.dumps(rec, ensure_ascii=False)
            path.write_text('\n'.join(lines) + '\n', encoding='utf-8')
            passed = sum(1 for ps in results if ps['direct'] or ps['proxy'])
            print(f'  {fname}: 预筛 {len(items)}，通过 {passed}，F 级 {len(items) - passed}')


if __name__ == '__main__':
    main()
