Run `node tools/build-radio.mjs` after editing the station data and before publishing. The catalogue is built from the existing station records. Channel summaries are loaded on entry, each playlist is loaded when selected, and extended metadata is loaded when opening channel details. Keep previously published files in `assets/catalog/` available while open tabs can still reference them.

Run `python3 tools/cache-radio-covers.py` before building after adding or changing cover URLs. It uses Requests and Pillow with WebP support, reuses successful downloads, and writes center-cropped, content-addressed 128px thumbnails in `assets/covers/`. Use `--refresh` to re-fetch images whose upstream URLs stayed the same. Keep previously published thumbnails alongside the new files.

Include `nginx-sound-cache.conf` in the Nginx HTTP context and `nginx-sound.conf` in the DasSound server context. This host runs Nginx 1.18, where HTTP/2 is enabled with `listen 443 ssl http2;` and `listen [::]:443 ssl http2;` in the TLS virtual host. Bump the version in asset URLs (and in the modules importing them) when changing assets with versioned URLs.

Include `nginx-sound-np.conf` (as `snippets/sound-np-proxy.conf`) in the `das.qd.je` server block for the now-playing proxy at `/sound/np/<key>/…` — it forwards to upstream track APIs that lack CORS headers. After each release switch, prune old releases with `sudo tools/prune-releases.sh` (keeps the newest 2 including `current`).

The same routing, cache, and proxy rules run on Cloudflare Workers from `cloudflare/` (`worker.js`, `_headers`), so keep it in sync when editing these files. Its setup, including the GitHub Actions deploy, is in the root README under Deploy to Cloudflare Workers.
