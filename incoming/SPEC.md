# 频道采集规范（sub-agent 必读）

目标：为 das.qd.je/sound 收集可用网络电台/音频流频道，最终全站达到 2000 个在线频道（现有 750）。

## 你（采集 agent）的工作流程

1. **发现**：多渠道搜索候选电台（聚合站 API、搜索引擎、目录站、官网）。每个场景×曲风组合都是新关键词。
2. **去重**：候选 URL 规范化后不得出现在 `incoming/existing-urls.txt`，名称去重对照 `existing-names.txt`（大小写/空格/标点不敏感）。同一 URL 不同协议(http/https)、尾斜杠视为重复。
3. **预筛**：对每个候选流跑预筛，**F 级（两路都失败）直接丢弃，不记录**：
   ```sh
   cd /home/chenxiang_bbf8b5e4/sound
   python3 tools/collect/prescreen.py '<流URL>' --seconds 8            # 直连
   python3 tools/collect/prescreen.py '<流URL>' --seconds 8 --proxy    # 香港代理
   ```
   直连 ok=true → 至少 B 级潜力；仅 proxy ok → E 级潜力；都失败 → 丢弃。
   预筛通过的才进入下一步。
4. **补全元数据**（每个预筛通过的频道都要）：
   - `description`：中文一句话简介（≤20 字）
   - `details`：中文 1-2 句详情（是哪家电台的什么频道、播什么、适合什么场景）
   - `cover`：封面原图 URL（正方形优先，≥128px；电台官网/favicon/Apple Music/电台目录站找）
   - `origin`：频道主页（不是流地址）
   - `country`：国家（中文）
   - `genres`：1-3 个曲风标签（从曲风词汇表选）
5. **落盘**：把预筛通过的频道追加写入你的批次文件 `incoming/batch/<name>.jsonl`（UTF-8，每行一个 JSON 对象）。

## 记录格式（JSONL 每行一个）

```json
{"id":"dir-<slug>-<8位hex>","name":"Nightwave Plaza","description":"城市夜波广场","details":"…中文详情…","scene":"relax","genre":"chill","genres":["chill","electronic"],"languageCode":"zxx","source":"directory-plaza-one","mode":"live","url":"https://radio.plaza.one/ogg","origin":"https://plaza.one/","country":"美国","bitrate":128,"cover":"https://plaza.one/cover.png","prescreen":{"direct":true,"proxy":true,"kind":"mp3","kbps":156}}
```

字段规则：
- `id`：`dir-<域名slug>-<8位hex任意>`，全局唯一，小写。
- `scene` 必须是 11 个之一：study coding reading writing work focus relax meditation sleep sport gaming
- `genre` 必须是曲风词汇表之一：ambient chill classical edm electronic folk hiphop instrumental jazz latin lofi meditation nature noise pop rock soul soundtrack variety
- `genres` 数组可含 1-3 个词汇表内的曲风（第一个=主曲风，与 genre 一致）
- `languageCode`：zxx(纯音乐) en ja fr de pt cmn yue sa mul und 之一
- `mode`：live（ICE/Shoutcast/AAC 直播流）| hls（.m3u8）。不收 playlist/track/loop（那两类需要整包曲目数据，由主线处理）
- `bitrate`：预筛/icy-br 估的 kbps，未知省略
- `source`：`directory-<域名slug>`，同一电台多个频道共用一个 source
- `prescreen`：你跑预筛的原始结果（direct/proxy 布尔 + kind + kbps）

## 收录原则

- 只要**正在播音频的流**（ICE/Shoutcast/AAC HTTP 直播流或 HLS）。不接受：YouTube/SoundCloud 频道、纯页面、需要登录/付费、地理锁死（连代理都不通）、纯谈话新闻台（找音乐/氛围/自然音为主）。
- 同一电台的**多个不同频道**都要（如 SomaFM 26 个台每个都算一条）。
- HLS 优先记录 `url_resolved` 的直连 m3u8。
- 质量优先于数量：宁缺毋滥，F 级绝不落盘。
- 遇到聚合站 API（radio-browser.info、radio.garden、community indexes），全量翻页拉取，用标签组合过滤。

## 已知主要来源（已大量使用，边际收益低，别重复深挖）

calm-radio(263) somafm(26) flow(41) moosti(41) lofi24(28) ella(22) nts(16) yourclassical(13) france(12) lautfm(9) dinamo(9) positivity(9) ucla(7) nightride-fm(7) montecarlo(6) klassik-radio(5) hotmix(5) emergent(5) radio-art(4) paradise(4) 0n-radio(4) 181fm(3) rainwave(3) splash-radio(3) record(3) toronto(3) atomic-radio(3) classic-fm(2) radio-orpheus(2) henan-radio(2) swiss-radio(2) 101-smooth-jazz(2) asura-hosting(2) relaxmd(2) reyfm(2) nature247(2)

以及 radio-imported.js 里已有的 ~180 个 `directory-*` 小台。**优先找全新来源**：国际广电（BBC/KEXP/ABC/NPR/SRF/Yle/RNE/RAI/NPO/CBC/CKUA…）、stream-the-world、shoutcast-directory、icecast directory、日本 radiko 系社区台、韩国/东南亚/拉美/欧洲社区电台、大学电台、Bandcamp 电台类、暗氛围/工业/世界音乐专门台、体育运动 BPM 台、游戏音乐台（Rainwave 已有，找 Remix Village / GameFM 类）、冥想唱诵台（印度/泰国）、古典乐专门台（Venice Classic Radio、Radio Classique…）、爵士专门台（JazzRadio、TSF Jazz、Jazz24…）。

## 汇报

每完成一批（或每 2 小时）汇报：新增多少条、来源分布、F 级淘汰率。主线会统一做：与线上 750 的最终去重、四路 120 秒评级（A-E 录入 / F 剔除）、封面 128px 缩略图、合并进 radio-imported 体系、构建、部署、计数。
