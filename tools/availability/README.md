# 频道可用性测试（四路出口 · 三项指标）

对 `public/assets` 目录里的全部频道逐个测量，结果写到 `reports/`。脚本都放在 `tools/availability/`，只依赖 Python 3 标准库和 Node。

## 四条测试路径

| 代号 | 方式 | 实际出口 | 测法 |
| --- | --- | --- | --- |
| `direct` | 服务器本机直连 | 117.50.146.34（上海 · 电信 IDC，AS23724） | 持续拉流 120 秒 |
| `cn-gz` | 国内地址 A | 代理的"广州移动"节点，出口 183.232.141.206（AS56040 中国移动） | 持续拉流 120 秒 |
| `cn-wh` | 国内地址 B | 代理的"武汉移动"节点，出口 111.47.246.5（AS9808 中国移动） | 持续拉流 120 秒 |
| `proxy` | 国外代理 | 本机 mihomo `127.0.0.1:7890`，出口香港 143.246.50.20（AS401434） | 持续拉流 120 秒 |

两个国内地址来自代理订阅里的国内区节点。为了不动共享的 mihomo 实例（系统定时任务和其它进程都在用），测试时用这两个节点的定义单独起一个 mihomo 实例，各绑一个本地端口：

```sh
sudo python3 - <<'EOF'   # 节点定义含密钥：只在 root 下读取，直接写进自己家目录的 600 文件，不打印
import yaml, os, pwd
src = yaml.safe_load(open('/opt/mihomo/config.yaml'))
nodes = [p for p in src['proxies'] if p.get('name') in ('广州移动 01 | ws', '武汉移动 01 | ws')]
home = pwd.getpwnam('chenxiang_bbf8b5e4').pw_dir
path = os.path.join(home, '.cache', 'dasradio-egress', 'config.yaml')
config = {'allow-lan': False, 'bind-address': '127.0.0.1', 'mode': 'rule', 'log-level': 'warning', 'ipv6': False,
          'dns': {'enable': False}, 'proxies': nodes, 'rules': ['MATCH,DIRECT'],
          'listeners': [{'name': 'in-gz', 'type': 'mixed', 'port': 17891, 'listen': '127.0.0.1', 'proxy': '广州移动 01 | ws'},
                        {'name': 'in-wh', 'type': 'mixed', 'port': 17892, 'listen': '127.0.0.1', 'proxy': '武汉移动 01 | ws'}]}
with open(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), 'w') as handle:
    yaml.safe_dump(config, handle, allow_unicode=True, sort_keys=False)
EOF
/opt/mihomo/mihomo -d ~/.cache/dasradio-egress          # 测完 Ctrl-C，并删除 ~/.cache/dasradio-egress/config.yaml
```

此外还有两路补充数据：Globalping 的上海·联通、广州·移动家庭宽带探针（单次 HTTP 请求，正文截断在 10 KB，只能看出"连得上、多久出声"）。公共探针每个来源地址每小时只有 250 次额度，一轮要跑三个多小时，所以只作补充，不参与评级和排序。

## 三项指标

**连通性**：按页面播放器的方式请求音频（主源 → 备用流 → 重试一次）。能拿到音频数据即为连通；否则给出原因（DNS 失败、连接超时、被拒绝、证书与地址不匹配、HTTP 403/404 等、返回的是网页而不是音频）。

**流畅性**：把 120 秒内每个数据块的到达时间喂给一个 `<audio>` 式的缓冲模型——缓冲满 1 秒起播，播放中缓冲耗尽即卡顿，再攒满 1 秒恢复。得分 = 播放时长 /（播放 + 卡顿）× 100；97 以上"流畅"，80 以上"基本流畅"，50 以上"明显卡顿"，更低为"严重卡顿"。流在窗口内断掉，剩余时间计入卡顿。

**音频码率**：直接解析收到的音频帧（MP3 / AAC-ADTS / Ogg Vorbis·Opus·FLAC / MP4）算平均码率，不依赖电台自报；HLS 按分片大小 / 时长计算（含封装开销，并附清单声明值）。解析不出时才退回 `icy-br` 响应头或目录里的声明值，"码率依据"一列写明来源。

曲库歌单类频道抽取首、中、末 3 首曲目并行下载；单曲循环与单轨类按文件下载测速。

## 操作流程

```sh
cd /home/chenxiang_bbf8b5e4/sound
R=reports/availability-2026-11-30

# 1. 导出需要测试的频道与音源地址
node tools/availability/export-channels.mjs .

# 2. 切成 15 个互不重叠、类型配比相同的批次（子 Agent 各领一个）
python3 tools/availability/make_batches.py --report-dir $R --count 15

# 3. 每个批次持续拉流：反复运行直到退出码为 0（每轮最多 560 秒，可放进 10 分钟的前台命令）
python3 tools/availability/stream_probe.py --report-dir $R --batch $R/batches/batch-01.json \
  --methods direct,proxy --window 120 --concurrency 4 --max-seconds 560

# 3b. 国内入口：两个节点各起一个进程跑全部频道（--egress 指定出口，一条线路约 2 小时）
python3 tools/availability/stream_probe.py --report-dir $R --batch $R/batches/_all.json \
  --methods cn-gz --egress cn-gz=127.0.0.1:17891 --window 120 --concurrency 14 --max-seconds 7800
python3 tools/availability/stream_probe.py --report-dir $R --batch $R/batches/_all.json \
  --methods cn-wh --egress cn-wh=127.0.0.1:17892 --window 120 --concurrency 14 --max-seconds 7800

# 3c. 补充探针（可后台长跑；可随时中断，重开会跳过已完成项）
setsid nohup python3 tools/availability/gp_worker.py --report-dir $R >> $R/gp/worker.out 2>&1 < /dev/null &

# 4. 查看进度与结果
python3 tools/availability/stream_probe.py --report-dir $R --batch $R/batches/batch-01.json --status    # 0 完成 / 3 还有剩余
python3 tools/availability/stream_probe.py --report-dir $R --batch $R/batches/batch-01.json --summary   # 打印批次结果表

# 5. 收尾的维护命令：--recheck-proxy、--explain-tls、--remeasure-audio、--resimulate（见下）

# 6. 汇总七张表到 reports/，并把分类内排序写给构建脚本
python3 tools/availability/aggregate.py --report-dir $R --date 2026-11-30 --write-ranking public/assets/radio-ranking.json

# 7. 重建目录（ranking 文件存在时，各分类内按排名排列）
node tools/build-radio.mjs
```

常用参数：`--only <频道ID,…>` 配合 `--force` 只重测指定频道；`--methods direct` 只跑一条线路。

## 子 Agent 的分工

每个子 Agent 负责一个批次的第 3 步：反复运行同一条命令直到 `--status` 退出码为 0，最后用 `--summary` 输出结果并按要求汇报。子 Agent 不修改脚本、不调用 Globalping、不结束任何进程——国内入口进程和探针队列都在同一台机器上运行。子 Agent 线程本身即使报失败，已写入的结果文件也是完整的，用各批次的 `--status` 核对即可。

## 收尾的维护命令

只改写结果文件里的说明文字或音频信息，不重测播放：

```sh
# 出口被重启时（本机 mihomo 会被 vpn-subscription-cache.timer 等系统定时任务重启），撞上重启的测试会被标成"待复测"，
# 下一轮自动重测；全部结束后再跑一次，确保没有漏网的
python3 tools/availability/stream_probe.py --report-dir $R --recheck-proxy
# 把 TLS 失败的原因写具体：证书签给谁、服务器是否只支持旧式加密、还是握手时好时坏
python3 tools/availability/stream_probe.py --report-dir $R --explain-tls
# 重读未能按音频帧测出码率的直播记录（只抓 12 秒流解析），
# 并对自报码率与实测相差悬殊的记录用正确码率重放流畅性模型
python3 tools/availability/stream_probe.py --report-dir $R --remeasure-audio
python3 tools/availability/stream_probe.py --report-dir $R --resimulate
```

## 结果文件

| 文件 | 内容 |
| --- | --- |
| `reports/DasRadio-四路可用性测试-综合结果-<日期>.csv` | 每个频道一行：综合评级、综合评分、四路连通性与流畅性、音频码率（各路一致时只列一次，不一致时列出各路实测）、分类内排名，以及两路补充探针 |
| `reports/DasRadio-四路可用性测试-本机直连-<日期>.csv` | 本机直连单项：连通性、起播秒、播放/卡顿秒、实测码率、尝试过程 |
| `reports/DasRadio-四路可用性测试-广州移动入口-<日期>.csv` | 广州入口单项，同上 |
| `reports/DasRadio-四路可用性测试-武汉移动入口-<日期>.csv` | 武汉入口单项，同上 |
| `reports/DasRadio-四路可用性测试-香港代理-<日期>.csv` | 香港代理单项，同上 |
| `reports/DasRadio-四路可用性测试-补充-上海联通探针-<日期>.csv` | 上海探针：HTTP 状态、首字节、失败原因 |
| `reports/DasRadio-四路可用性测试-补充-广州移动探针-<日期>.csv` | 广州探针，同上 |
| `reports/availability-<日期>/stream/<线路>/<频道>.json` | 每个频道每条线路的原始记录（含每秒到达字节数、全部尝试） |
| `reports/availability-<日期>/gp/<城市>/<频道>.json` | 每个 Globalping 测量的原始返回与测量 ID |

## 综合评级与排序（国内多地可直连且流畅者优先）

国内直连分 = 本机直连、广州入口、武汉入口三路流畅分的平均值，不通的一路记 0——它同时衡量"多少个国内网络能直连"和"连上后流不流畅"。综合评分 = 0.30 × 本机直连 + 0.25 × 广州 + 0.25 × 武汉 + 0.20 × 香港代理（不通记 0）。

评级：A 国内三路全部直连且流畅；B 国内直连分 ≥ 90（多路直连，基本流畅）；C 国内直连分 ≥ 55（部分线路不通，或有卡顿）；D 国内仅一路可达或严重卡顿；E 国内都不通、仅代理可播；F 四路都不通。

页面默认排序在同一分类内按「评级 → 国内直连分 → 代理是否可播 → 码率 → 原顺序」从上到下排列，写到 `public/assets/radio-ranking.json`，由 `tools/build-radio.mjs` 应用；用户自己拖动保存的顺序仍然优先生效。E、F 两档自然落在每个分类末尾。

## 解读结果时需要知道的事

- 流测试是 2026-11-30 12:15–16:30 之间的一次性采样；"不通"里有一部分是当时的线路抖动，重跑会变化。
- 本机 mihomo 每隔几小时会被系统定时任务重启一次（12:20、13:35 各发生过一次），撞上的香港代理测试已自动重测。
- 香港代理每次新建连接固定要 5 秒左右（代理自身握手耗时），所以香港线路的"起播秒"偏高，这不计入流畅性。
- 综合表里的"补充"两列来自 Globalping 家庭宽带探针，只反映家庭宽带下的连通与起播快慢。
