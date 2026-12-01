#!/bin/bash
# Prune /var/www/sound/releases to the newest N releases *including* current
# (default 2). The `current` symlink target is always kept. Run after each
# deploy: sudo /home/chenxiang_bbf8b5e4/sound/tools/prune-releases.sh [keep]
set -euo pipefail

keep="${1:-2}"
releases_dir=/var/www/sound/releases
current_target=$(readlink -f /var/www/sound/current)

if ! [ "$keep" -ge 1 ] 2>/dev/null || [[ ! -d "$current_target" || "${current_target%/*}" != "$releases_dir" ]]; then
    echo "prune-releases: expected a positive release count and a valid current release." >&2
    exit 1
fi

# Newest first by mtime, excluding whatever `current` points at.
mapfile -t ordered < <(ls -1t "${releases_dir}")
kept=1
removed=0
for entry in "${ordered[@]}"; do
    path="${releases_dir}/${entry}"
    [ -d "$path" ] && [ "$path" != "$current_target" ] || continue
    if [ "$kept" -lt "$keep" ]; then
        kept=$((kept + 1))
        continue
    fi
    rm -rf "$path"
    removed=$((removed + 1))
    echo "removed ${entry}"
done
echo "prune-releases: kept ${kept} (current: ${current_target##*/}), removed ${removed}."
