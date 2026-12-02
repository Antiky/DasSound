#!/usr/bin/env bash
# Repeatedly probe the whole channel list via one domestic egress until complete.
# Usage: run_egress.sh <report-dir> <method> <host:port>
set -u
R="$1"; M="$2"; E="$3"
for i in $(seq 1 100); do
  python3 tools/availability/stream_probe.py --report-dir "$R" --batch "$R/batches/_all.json" --status --methods "$M" >/dev/null 2>&1
  [ $? -eq 0 ] && { echo "$M complete after $i rounds"; exit 0; }
  python3 tools/availability/stream_probe.py --report-dir "$R" --batch "$R/batches/_all.json" \
    --methods "$M" --egress "$M=$E" --window 120 --concurrency 14 --max-seconds 7200
done
echo "$M DID NOT FINISH in 100 rounds" >&2
exit 1
