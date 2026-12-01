# DasSound

[简体中文](#简体中文) · [English](#english)

## 简体中文

DasSound 是一个面向专注、放松和助眠的浏览器音频项目，包含在线电台 **DasRadio** 和环境音混音器 **DasSound**。前端使用 HTML、CSS、原生 JavaScript 和 Web Audio API。仓库包含已生成的电台目录，启动页面无需先构建。

### 功能

- **DasRadio**：按场景浏览电台，按来源、曲风、地区和类型筛选，支持直播流与曲库歌单。
- **DasSound**：同时播放雨声、海浪、白噪音等 10 种环境音，独立调节每条音轨的音量。支持定时停止、渐弱、自定义预设、JSON 导入导出和混音分享链接。

在线体验：[DasRadio](https://das.qd.je/sound) · [DasSound 混音器](https://das.qd.je/sound/mixer)

### 本地运行

在仓库根目录执行[本地启动命令](#local-preview)，需要 Python 3.9 或更新版本。启动后，访问 [电台](http://127.0.0.1:8080/sound) 或 [混音器](http://127.0.0.1:8080/sound/mixer)。按 `Ctrl+C` 停止服务。

本地预览沿用 `/sound` 路径。部分电台的实时曲目信息需要额外配置 `/sound/np/` 代理，具体见[部署说明](deploy/README.md)。

### 维护与部署

- 修改电台数据后，从仓库根目录使用 Node.js 24 运行 `node tools/build-radio.mjs`。
- 新增或更换封面后，先执行 `python3 tools/cache-radio-covers.py`，再重建目录。封面脚本需要 Requests 和支持 WebP 的 Pillow。
- 生产环境将 `public/` 的内容部署到 `/sound`，路由、缓存和曲目信息代理配置见[部署说明](deploy/README.md)。
- 源码和第三方依赖的授权信息见下方[版权与许可](#credits-and-licenses)。

## English

DasSound is a browser-based audio project for focus, relaxation, and sleep. It combines the **DasRadio** online radio player with the **DasSound** ambient mixer. The frontend uses HTML, CSS, vanilla JavaScript, and the Web Audio API. The generated station catalog is included, so the pages are ready to serve without a build step.

### Features

- **DasRadio** lets you browse stations by listening scene and filter by source, genre, region, or type. It supports live streams and curated playlists.
- **DasSound** mixes ten ambient sounds, including rain, ocean waves, and white noise, with independent volume controls. It offers a sleep timer with optional fade-out, custom presets, JSON import and export, and shareable mix links.

Try it online at [DasRadio](https://das.qd.je/sound) or the [DasSound mixer](https://das.qd.je/sound/mixer).

### Local preview

Run the following from the repository root with Python 3.9 or later. It serves the static files and maps `/sound` URLs to their local pages.

```sh
python3 - <<'PY'
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

class Preview(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory="public", **kwargs)

    def translate_path(self, path):
        path = urlsplit(path).path
        if path.rstrip("/") == "/sound":
            path = "/index.html"
        elif path.rstrip("/") == "/sound/mixer" or path.startswith("/sound/sounds/"):
            path = "/mixer.html"
        elif path.startswith("/sound/"):
            path = path.removeprefix("/sound")
        return super().translate_path(path)

ThreadingHTTPServer(("127.0.0.1", 8080), Preview).serve_forever()
PY
```

Open the [radio](http://127.0.0.1:8080/sound) or [mixer](http://127.0.0.1:8080/sound/mixer). Press `Ctrl+C` to stop the server. Some stations use the optional `/sound/np/` proxy for now-playing metadata. See the [deployment notes](deploy/README.md) for its configuration.

### Maintenance and deployment

- After editing station records, run `node tools/build-radio.mjs` from the repository root with Node.js 24.
- After adding or changing cover URLs, run `python3 tools/cache-radio-covers.py` before rebuilding the catalog. The script requires Requests and Pillow with WebP support.
- Serve the contents of `public/` under `/sound` in production. The [deployment notes](deploy/README.md) cover routing, caching, and the now-playing proxy.

## 目录结构 / Repository layout

| 路径 / Path | 说明 / Contents |
| --- | --- |
| `public/index.html` | DasRadio 电台入口 / DasRadio entry point |
| `public/mixer.html` | DasSound 混音器入口 / DasSound mixer entry point |
| `public/assets/` | 前端代码、电台数据、目录与封面 / Frontend code, station data, catalog, and covers |
| `public/audio/` | 混音器音频文件 / Mixer audio files |
| `deploy/` | Nginx 配置及部署说明 / Nginx configuration and deployment notes |
| `tools/` | 目录构建、封面缓存与电台可用性测试工具 / Catalog build, cover cache, and stream availability tools |
| `reports/` | 电台可用性测量与地区标注审计 / Stream availability measurements and region metadata audits |

## Credits and licenses

项目采用 [MIT 许可证](LICENSE)。项目版权见网页页脚。第三方组件的许可证分别随 [hls.js](public/assets/hls-license.txt)、[Tabler Icons](public/assets/tabler-license.txt) 和 [Noto Sans SC](public/assets/noto-sans-sc-license.txt) 一同提供。

This project is licensed under the [MIT License](LICENSE). See the site footer for the project copyright notice. Bundled third-party license notices are available for [hls.js](public/assets/hls-license.txt), [Tabler Icons](public/assets/tabler-license.txt), and [Noto Sans SC](public/assets/noto-sans-sc-license.txt).
