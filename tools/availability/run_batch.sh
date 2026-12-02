#!/usr/bin/env bash
# Repeatedly probe one batch (direct,proxy) until fully complete.
# Usage: run_batch.sh <report-dir> <batch-number> [concurrency]
set -u
R="$1"; N="$2"; C="${3:-2}"
B="$R/batches/batch-$(printf '%02d' "$N").json"
for i in $(seq 1 200); do
  python3 tools/availability/stream_probe.py --report-dir "$R" --batch "$B" --status >/dev/null 2>&1
  [ $? -eq 0 ] && { echo "batch-$N complete after $i rounds"; exit 0; }
  python3 tools/availability/stream_probe.py --report-dir "$R" --batch "$B" \
    --methods direct,proxy --window 120 --concurrency "$C" --max-seconds 560
done
echo "batch-$N DID NOT FINISH in 200 rounds" >&2
exit 1
