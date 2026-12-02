#!/usr/bin/env python3
"""Import vetted incoming batch records into the live catalogue pipeline.

Steps (each optional, run in order):
  1. load incoming/batch/*.jsonl, dedupe against catalogue + incoming, drop F-grade
  2. --covers   run tools/cache-radio-covers.py (downloads + 128px WebP thumbnails)
  3. --build    node tools/build-radio.mjs
  4. --deploy   rsync to /var/www/sound/releases/<hash>, flip current symlink, prune

Usage:
  import_merge.py --dry-run        # show what would be imported
  import_merge.py --do [--covers] [--build] [--deploy]

Writes new stations to public/assets/radio-imported-incoming.js (generated) and
prepends its import to public/assets/radio-catalog.js (idempotent by module path).
"""
import argparse
import hashlib
import json
import re
import subprocess
import sys
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
A = ROOT / 'public/assets'
INCOMING = ROOT / 'incoming'
GEN_FILE = A / 'radio-imported-incoming.js'
CAT_FILE = A / 'radio-catalog.js'

SCENES = {'study', 'coding', 'reading', 'writing', 'work', 'focus', 'relax', 'meditation', 'sleep', 'sport', 'gaming'}
GENRES = {'ambient', 'chill', 'classical', 'edm', 'electronic', 'folk', 'hiphop', 'instrumental', 'jazz',
          'latin', 'lofi', 'meditation', 'nature', 'noise', 'pop', 'rock', 'soul', 'soundtrack', 'variety'}
LANGS = {'cmn', 'de', 'en', 'fr', 'ja', 'mul', 'pt', 'sa', 'und', 'yue', 'zxx'}
MODES = {'live', 'hls'}


def norm_url(u):
    u = (u or '').strip().lower()
    return re.sub(r'^https?://', '', u).rstrip('/')


def norm_name(n):
    return re.sub(r'[^a-z0-9\u4e00-\u9fff]+', '', unicodedata.normalize('NFKC', n or '').lower())


def manifest_directory():
    man = (A / 'radio-data-manifest.js').read_text(encoding='utf-8')
    ref = re.search(r'from\s+[\'"]([^\'"]*directory[^\'"]*)[\'"]', man).group(1).replace('./', '')
    body = (A / ref).read_text(encoding='utf-8').strip()
    body = re.sub(r'^export default\s*', '', body)
    return json.loads(re.sub(r';\s*$', '', body))


def catalogue_stations():
    """Full station objects incl. per-station metadata via node."""
    code = ("const m = await import(process.argv[1]);"
            "console.log(JSON.stringify(m.stations.map(s => ({id:s.id,name:s.name,url:s.url,fallback:s.fallback,cover:s.cover}))))")
    out = subprocess.check_output(['node', '--input-type=module', '-e', code, (A / 'radio-catalog.js').as_uri()])
    return json.loads(out)


def load_batches():
    recs = []
    for f in sorted((INCOMING / 'batch').glob('*.jsonl')):
        for ln, line in enumerate(f.read_text(encoding='utf-8').splitlines(), 1):
            line = line.strip()
            if not line:
                continue
            try:
                recs.append((f.name, ln, json.loads(line)))
            except json.JSONDecodeError:
                print(f'WARN 坏行 {f.name}:{ln}，跳过')
    return recs


def already_imported():
    if not GEN_FILE.exists():
        return {}
    m = re.search(r'export const incomingStations = (\[.*?\n\]);', GEN_FILE.read_text(encoding='utf-8'), re.S)
    return {s['id']: s for s in json.loads(m.group(1))} if m else {}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--dry-run', action='store_true')
    ap.add_argument('--do', action='store_true', help='write the generated module + catalog import')
    ap.add_argument('--covers', action='store_true')
    ap.add_argument('--build', action='store_true')
    ap.add_argument('--deploy', action='store_true')
    args = ap.parse_args()

    cat = catalogue_stations()
    cur = manifest_directory()['stations']
    print(f'线上频道: {len(cur)} / 目标 2000')

    cat_ids = {s['id'] for s in cat}
    cat_urls = {norm_url(u) for s in cat for u in (s.get('url'), s.get('fallback')) if u}
    cat_names = {norm_name(s['name']) for s in cat}
    prev = already_imported()
    taken_ids = cat_ids | set(prev)

    kept, dropped = [], []
    seen_batch = set()
    for fname, ln, r in load_batches():
        why = None
        ps = r.get('prescreen') or {}
        if not (ps.get('direct') or ps.get('proxy')):
            why = 'F级(预筛双失败)'
        elif r.get('id') in taken_ids or norm_url(r.get('url')) in cat_urls or norm_name(r.get('name')) in cat_names:
            why = '与目录重复'
        elif not (r.get('id') in prev or r['id'] not in seen_batch):
            why = '批次内重复'
        elif r.get('scene') not in SCENES or r.get('genre') not in GENRES or r.get('mode') not in MODES \
                or r.get('languageCode') not in LANGS or not r.get('name') or not r.get('url') \
                or not r.get('description') or not r.get('details') or not r.get('cover'):
            why = '字段不全/非法'
        if why:
            dropped.append((fname, ln, r.get('id', '?'), why))
        else:
            kept.append(r)
            seen_batch.add(r['id'])

    # records previously imported stay in the generated file (so rebuilds don't lose them)
    merged = {**prev, **{r['id']: r for r in kept}}
    merged_list = sorted(merged.values(), key=lambda r: (r['source'], r['id']))

    print(f'待新增: {len(kept)}，跳过: {len(dropped)}（其中 F 级 {sum(1 for d in dropped if "F级" in d[3])}，重复 {sum(1 for d in dropped if "重复" in d[3])}）')
    for d in dropped[:20]:
        print(f'  跳过 {d[0]}:{d[1]} {d[2]}: {d[3]}')
    print(f'生成模块将含: {len(merged_list)} 条 → 合并后全站: {len(cur) + len(merged_list) - len(prev)}')

    if args.dry_run or not (args.do or args.covers or args.build or args.deploy):
        print('（dry-run，未写入。用 --do 合并，--build 构建，--deploy 发布）')
        return

    if args.do:
        sources = {}
        for r in merged_list:
            sources.setdefault(r['source'], None)
        # source metadata comes from records if the agent logged it; else minimal from origin domain
        src_objs = {}
        for r in merged_list:
            if r['source'] not in src_objs:
                origin = r.get('origin') or ('https://' + re.sub(r'^directory-', '', r['source']).replace('-', '.') + '/')
                src_objs[r['source']] = {'name': r.get('sourceName') or r['name'].split(' - ')[0], 'url': origin}
        body = ('// Generated by tools/collect/import_merge.py from incoming/batch — do not edit by hand.\n'
                'export const incomingSources = ' + json.dumps(src_objs, ensure_ascii=False, indent=2) + ';\n\n'
                'export const incomingStations = ' + json.dumps(merged_list, ensure_ascii=False, indent=1) + ';\n')
        GEN_FILE.write_text(body, encoding='utf-8')

        cat = CAT_FILE.read_text(encoding='utf-8')
        imp = "import { incomingSources, incomingStations } from './radio-imported-incoming.js';"
        if imp not in cat:
            cat = cat.replace("import { coverAdditions } from './radio-cover-additions.js';",
                              "import { coverAdditions } from './radio-cover-additions.js';\n" + imp)
            cat = cat.replace("const sources = { ...baseSources, ...extraSources, ...importedSources, ...retestSources };",
                              "const sources = { ...baseSources, ...extraSources, ...importedSources, ...retestSources, ...incomingSources };")
            cat = cat.replace("const stations = [...baseStations, ...extraStations, ...importedStations, ...retestStations]",
                              "const stations = [...baseStations, ...extraStations, ...importedStations, ...retestStations, ...incomingStations]")
            cat = cat.replace("...retestSources };\n", "...retestSources, ...incomingSources };\n")
            CAT_FILE.write_text(cat, encoding='utf-8')
        print(f'已写 {GEN_FILE.name}（{len(merged_list)} 条）并接线 radio-catalog.js')

    if args.covers:
        subprocess.run([sys.executable, str(ROOT / 'tools/cache-radio-covers.py')], check=False)
    if args.build:
        subprocess.run(['node', str(ROOT / 'tools/build-radio.mjs'), str(A)], check=True)
    if args.deploy:
        h = hashlib.sha256(str(sorted(r['id'] for r in merged_list)).encode()).hexdigest()[:12]
        rel = f'/var/www/sound/releases/incoming-{h}-{len(merged_list)}'
        subprocess.run(['sudo', 'mkdir', '-p', rel], check=True)
        subprocess.run(['sudo', 'rsync', '-a', '--delete', str(ROOT / 'public') + '/', rel + '/'], check=True)
        subprocess.run(['sudo', 'ln', '-sfn', rel, '/var/www/sound/current'], check=True)
        subprocess.run(['sudo', str(ROOT / 'tools/prune-releases.sh')], check=False)
        print(f'已发布 {rel}')


if __name__ == '__main__':
    main()
