#!/bin/sh
# Bundle public/ for Workers Static Assets. dist/ becomes the asset root, so the
# files must literally sit in dist/sound/ to be matched at /sound/ without
# invoking the Worker, which keeps those requests free and unlimited;
# cloudflare/worker.js receives everything else.
set -eu
cd "$(dirname "$0")/.."
rm -rf dist
mkdir -p dist/sound
cp -R public/. dist/sound/
cp cloudflare/_headers dist/_headers
