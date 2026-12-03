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
- 也可以不改前端直接部署到 Cloudflare Workers，见下文[部署到 Cloudflare Workers](#部署到-cloudflare-workers)。
- 源码和第三方依赖的授权信息见下方[版权与许可](#credits-and-licenses)。

### 部署到 Cloudflare Workers

不改前端也能整套跑在 Cloudflare Workers 上：Static Assets 直接托管 `public/`（由 `cloudflare/build.sh` 打包到 `/sound/` 路径，这些请求免费、不限量），`cloudflare/worker.js` 复刻了 Nginx 的路由、缓存头和 `/sound/np/` 曲目代理。它与线上 Nginx 互不影响，可以并行运行。默认配置只发布到 Worker 自带的 `workers.dev` 地址，不依赖任何域名或 DNS 设置。两种部署方式二选一，读取的是同一份 `wrangler.toml`：

**方式一：Workers Builds（推荐，不需要 Token 和 Secret）**

1. Cloudflare Dashboard → **Workers & Pages** → **Create** → **Import a repository**，授权 GitHub 并选择本仓库。
2. 构建配置保持默认：Build command 留空，Deploy command 为 `npx wrangler deploy`。打包由 `wrangler.toml` 的 `[build] command` 在部署时自动执行。
3. 完成创建。地址是 `https://dassound.<子域>.workers.dev/sound`，其中 `<子域>` 是你账号的 workers.dev 子域。

之后每次推送到 `main` 都会自动构建部署，构建日志在 Worker 概览页最新一次部署的 **View details** 里。

**方式二：GitHub Actions**

1. **创建 API Token**：右上角头像 → **My Profile** → **API Tokens** → **Create Token** → 使用模板 **Edit Cloudflare Workers**。Account Resources 选 **Include** 并指定自己的账号。Continue to summary → Create Token，复制 Token（只显示一次）。
2. **复制 Account ID**：Dashboard 右侧栏的 **Account ID**（或 Workers & Pages 概览页右侧）。
3. **添加仓库 Secrets**：本仓库 → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**，添加 `CLOUDFLARE_API_TOKEN` 和 `CLOUDFLARE_ACCOUNT_ID` 两条。
4. **触发部署**：**Actions** → **Deploy to Cloudflare Workers** → **Run workflow**。Secret 未配置时这个工作流只会跳过部署并给出提示，所以只用方式一时放着不管即可；配置好后每次推送到 `main`（改动了 `public/`、`cloudflare/`、`wrangler.toml` 或工作流文件）都会自动部署。

**验收**：打开 `https://dassound.<子域>.workers.dev/sound`，确认能切换到 `/sound/mixer`，并播放一个会显示"当前曲目"的台（例如 Calm Radio 的频道）确认代理正常。注意 `workers.dev` 在部分网络环境（如中国大陆的常见网络）下无法访问，打不开不等于部署失败：构建是否成功以 Worker 页面里的构建记录为准。

**自定义域名（可选）**：默认不绑定，面向无法访问 `workers.dev` 的访客时才需要。最简单的做法是在 Workers & Pages → `dassound` → **Settings → Domains & Routes** → **Add → Custom domain** 里添加，证书签发后即可访问，而且不影响之后的构建；域名必须是同一 Cloudflare 账号下的 zone。也可以写进 `wrangler.toml`（`routes = [{ pattern = "你的域名", custom_domain = true }]`），但它会成为每次部署的一部分：主机名上不能已有普通 DNS 记录（A、CNAME 等），否则 Cloudflare 报 `code: 100117` 并让整个构建失败，需要先在 DNS 里删掉旧记录；`workers.dev` 地址也会默认关闭，想保留要加 `workers_dev = true`。根路径会跳转到 `/sound`。回滚：**Workers & Pages** → `dassound` → **Deployments**，在旧版本上点 **Rollback**。

本地调试（需要 Node.js，无需登录 Cloudflare）：

```sh
npx wrangler dev      # 先自动打包，再启动 http://localhost:8787/sound
```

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
- The site also deploys to Cloudflare Workers without frontend changes; see [Deploy to Cloudflare Workers](#deploy-to-cloudflare-workers).

### Deploy to Cloudflare Workers

The site also runs on Cloudflare Workers as is: Static Assets serves `public/` from the `/sound/` path that `cloudflare/build.sh` bundles it into (these requests are free and unlimited), and `cloudflare/worker.js` reproduces the Nginx routes, cache headers, and `/sound/np/` proxy. It can run alongside the Nginx deployment. By default the Worker is published to its `workers.dev` address only, so no domain or DNS setup is involved. Pick one of two ways to deploy; both read the same `wrangler.toml`:

**Option 1: Workers Builds (recommended, no token or secrets)**

1. Cloudflare dashboard → **Workers & Pages** → **Create** → **Import a repository**, authorize GitHub, and pick this repository.
2. Keep the default build configuration: Build command empty, Deploy command `npx wrangler deploy`. The `[build] command` in `wrangler.toml` runs the bundling during the deploy.
3. Finish creating it. The site is at `https://dassound.<subdomain>.workers.dev/sound`, where `<subdomain>` is your account's workers.dev subdomain.

Every later push to `main` builds and deploys automatically; the build log is under **View details** of the latest deployment on the Worker's overview page.

**Option 2: GitHub Actions**

1. **Create an API token**: avatar → **My Profile** → **API Tokens** → **Create Token** → **Edit Cloudflare Workers** template. Under Account Resources, **Include** your own account. Continue to summary → Create Token, then copy it; it is shown once.
2. **Copy the Account ID** from the right sidebar of the dashboard, or the Workers & Pages overview.
3. **Add repository secrets**: **Settings** → **Secrets and variables** → **Actions** → **New repository secret**, for both `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
4. **Deploy**: **Actions** → **Deploy to Cloudflare Workers** → **Run workflow**. Until the secrets exist the workflow only skips the deploy and says so, so it can stay untouched if you use option 1; afterwards every push to `main` that changes `public/`, `cloudflare/`, `wrangler.toml`, or the workflow deploys automatically.

**Verify** by opening `https://dassound.<subdomain>.workers.dev/sound`, switching to `/sound/mixer`, and playing a station that shows now-playing metadata (for example a Calm Radio channel). Note that `workers.dev` is unreachable from some networks (commonly in mainland China); failing to open it does not mean the deploy failed. Rely on the build records on the Worker's page for that.

**Custom domain (optional)**: none is bound by default; it only matters for visitors who cannot reach `workers.dev`. The simplest way is Workers & Pages → `dassound` → **Settings → Domains & Routes** → **Add → Custom domain**, which works once the certificate is issued and leaves later builds untouched; the hostname must be a zone on the same Cloudflare account. Writing it into `wrangler.toml` (`routes = [{ pattern = "your.hostname", custom_domain = true }]`) also works, but it then becomes part of every deploy: the hostname must not have plain DNS records (A, CNAME, and so on), or Cloudflare fails the whole build with `code: 100117` until they are removed, and the `workers.dev` address is turned off unless `workers_dev = true` is added. The root redirects to `/sound`. Roll back under **Workers & Pages** → `dassound` → **Deployments**.

To try it locally (requires Node.js, no Cloudflare login):

```sh
npx wrangler dev      # bundles first, then serves http://localhost:8787/sound
```

## 目录结构 / Repository layout

| 路径 / Path | 说明 / Contents |
| --- | --- |
| `public/index.html` | DasRadio 电台入口 / DasRadio entry point |
| `public/mixer.html` | DasSound 混音器入口 / DasSound mixer entry point |
| `public/assets/` | 前端代码、电台数据、目录与封面 / Frontend code, station data, catalog, and covers |
| `public/audio/` | 混音器音频文件 / Mixer audio files |
| `deploy/` | Nginx 配置及部署说明 / Nginx configuration and deployment notes |
| `cloudflare/` | Workers 入口、静态资源缓存头与打包脚本 / Worker entry, asset cache headers, and bundle script |
| `wrangler.toml` | Cloudflare Workers 配置 / Cloudflare Workers configuration |
| `.github/workflows/` | 推送到 `main` 时自动部署到 Workers / Workflow that deploys to Workers on pushes to `main` |
| `tools/` | 目录构建、封面缓存与电台可用性测试工具 / Catalog build, cover cache, and stream availability tools |
| `reports/` | 电台可用性测量与地区标注审计 / Stream availability measurements and region metadata audits |

## Credits and licenses

项目采用 [MIT 许可证](LICENSE)。项目版权见网页页脚。第三方组件的许可证分别随 [hls.js](public/assets/hls-license.txt)、[Tabler Icons](public/assets/tabler-license.txt) 和 [Noto Sans SC](public/assets/noto-sans-sc-license.txt) 一同提供。

This project is licensed under the [MIT License](LICENSE). See the site footer for the project copyright notice. Bundled third-party license notices are available for [hls.js](public/assets/hls-license.txt), [Tabler Icons](public/assets/tabler-license.txt), and [Noto Sans SC](public/assets/noto-sans-sc-license.txt).
