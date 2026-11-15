# Agent 小镇

**把你电脑上 AI 编程 agent 的实时工作，画成一座 3D 微缩小镇。**

每个 agent 一个街区，每个项目一间车间，每次工具调用是一件包裹：从车间出发，沿传送带经过中转站，送到 agent 所在的广场，干完一轮就打包发货。谁在干活、谁在等你确认、谁卡住了，扫一眼就知道。

内置 Claude Code 和 Codex，其他 agent 用一个 HTTP 接口推事件就能接入。纯本地运行，只读本机日志，不上传任何内容（只有天气会联网查询）。

<p align="center"><img src="docs/hero.webp" alt="Agent 小镇白天全景：左侧是会话列表，中间是车间、传送带、中转站和 Claude Code 的广场" width="100%"></p>

<table>
  <tr>
    <td width="50%"><img src="docs/close.webp" alt="近景：包裹堆在工作台上，小螃蟹正在干活"></td>
    <td width="50%"><img src="docs/night.webp" alt="夜景：路灯和正在干活的车间亮着灯"></td>
  </tr>
</table>

> 截图里的项目和会话都是演示数据。

## 快速开始

需要 Node 20+。

```bash
git clone https://github.com/yuyongyan29-dev/agent-town.git
cd agent-town
npm install
npm start
```

打开 http://localhost:4317 。端口可以用 `PORT=xxxx npm start` 修改。

开箱即用，不需要配置：小镇会实时读取这些日志。

| agent | 日志位置 |
|---|---|
| Claude Code | `~/.claude/projects/**/*.jsonl` |
| Codex | `~/.codex/sessions/**/*.jsonl` |

可选：装上 hook 之后，「等你授权」「回合结束」这类状态会更及时。

```bash
npm run hooks:install    # 卸载：npm run hooks:uninstall
```

它会把 hook 合并进 `~/.claude/settings.json` 和 `~/.codex/hooks.json`，保留已有配置，改之前先备份成 `*.agent-town.bak`。小镇没开时 hook 会静默跳过，不影响 agent。

## 小镇里能看到什么

- **车间**：每个 agent 最近活跃的 7 个项目各占一间。屋顶信标表示状态（运行中 / 等你处理 / 需留意 / 刚完成），冒烟表示正在干活，亮灯表示有会话在跑。
- **包裹**：一次工具调用。胶带颜色表示类别：读取、修改、命令、联网、子代理、其他。出错的包裹会变红，掉进次品箱。
- **中转站和广场**：工具调用结束后，包裹送到 agent 的工作台，再码到托盘上，攒满一托就发货。
- **角色**：Claude Code 是小螃蟹，Codex 是小云朵，其他 agent 是主题色的小机器人。在等你处理时头上冒出感叹号，休眠时打瞌睡，干完一轮会撒彩纸。
- **天气和昼夜**：昼夜按本机时间。天气默认取北京实况，可以用环境变量 `AT_CITY` / `AT_LAT` / `AT_LON` 换成你所在的城市。两者都能在工具栏手动切换。
- **无限画布**：一整片连续的大地，草地和树林跟着镜头无限延伸，走到哪里长到哪里。每多一个 agent，就自动在空地上开一个新街区；按住 Shift 拖动街区可以挪到任意位置，右下角小地图显示全部街区和当前视野。

## 功能

- **会话列表**：按项目分组，显示正在调用的工具、等待原因和卡住提示。可以给会话改名，也可以一键复制 `claude --resume` / `codex resume` 恢复命令。
- **提醒**：agent 等你授权、干完了、可能卡住时弹出提示；可以开声音和系统通知，标签页标题上会显示待处理数。
- **详情**：模型、权限模式、当前工具、最近错误、各工具耗时统计、时间线。
- **报表**：近 7 天或 30 天的轮次、工具调用、tokens 和工作分钟，按天、按项目、按 agent 统计。
- **定时任务**：读取本机的 crontab 和 launchd 用户任务。
- **派单**：在指定项目目录里，直接让 Claude Code 或 Codex 非交互地跑一条任务。
- **agent**：检测本机装了哪些 AI 编程 agent（Gemini CLI、Cursor Agent、Copilot CLI、OpenCode、Qwen Code、Aider、Goose、Amp、Crush、Kiro 等），一键添加成街区；也可以填名称和颜色添加自定义 agent。手动添加的记在 `~/.agent-town/agents.json`。
- **回放**：以 10 / 30 / 60 倍速重放最近 1 小时。
- **镜头**：左键平移、右键旋转、滚轮朝光标缩放。另有全景、巡游、鱼缸模式（隐藏面板缓慢旋转，适合挂在副屏上）。

## 本地增量版：任务理解、提醒与复盘

此版本基于上述开源项目的完整源码进行轻量迭代，保留原 3D 场景和技术栈。

- **任务卡片**：在会话详情中显示本轮目标、当前动作、状态解释和操作建议。测试动作只在有明确命令证据时展示，不提供推测的完成百分比。
- **提醒证据**：区分“已确认等待”“疑似等待”和“长时间无活动”；等待和错误共用按会话/类别的 60 秒冷却，完成提醒按轮次去重。疑似等待仅发轻量站内提示。点击错误提醒直达对应错误记录；音乐、提示音和系统通知默认关闭。
- **本轮执行摘要**：记录最近一轮的时间、工具调用与错误、结束/中断信息和最后动作；数据缺失时显示“暂无记录”或“已观测”。本轮结束不等于任务成功，摘要不包含会话累计 Token。
- **一键演示**：会话面板点击“体验演示”，约 24 秒自动播放完整流程；可重新演示或退出。演示的场景、会话、统计、报表、事件流均与真实会话隔离，不执行真实命令。
- **待关注会话**：左侧顶部集中展示明确等待和长时间无活动，直接显示原因与建议；疑似等待和仍在工作的报错会话保留在普通列表，不自动成为人工待办。筛选后关注区与列表使用相同范围。
- **简洁详情**：默认显示任务、动作、下一步建议与时长/调用/工具错误三个关键数字。“本轮记录”“技术详情”“事件时间线”按需展开，展开状态按会话记住，实时更新不会将其收起。
- **车间历史对话**：点击车间建筑或名牌，在屏幕中央阅读该项目的用户消息与助手公开回复；同项目多个会话可切换，可加载更早消息。
- **角色当前任务**：点击 Codex / Claude 角色或名牌，在屏幕中央查看正在处理的任务、用户指令、当前动作和最近公开进展；没有活动任务时明确显示空状态，不将旧任务当作正在思考。
- **独立收起**：品牌状态、统计、时间天气、会话、详情、工具栏、小地图、回放、中央面板与声音设置各有“−”按钮；收起后保留带名称的“＋”按钮，刷新后记住选择。
- **背景音乐与提示音**：工具栏分别控制音乐和提示音；“音量”可调节两个独立音量、试听完成音。音乐为原创本地合成轻音乐，无外部音频请求。

![简洁任务详情（全部为模拟数据）](docs/screenshots/compact-detail.png)

更多截图：[车间对话](docs/screenshots/workshop-conversation.png) · [角色当前任务](docs/screenshots/agent-current-task.png) · [待关注会话](docs/screenshots/attention-overview.png) · [一键演示](docs/screenshots/demo-mode.png) · [错误定位](docs/screenshots/error-location.png) · [演示复盘](docs/screenshots/demo-recap.png) · [工作中](docs/screenshots/task-working.png) · [明确等待](docs/screenshots/task-waiting.png) · [疑似等待](docs/screenshots/task-suspected.png) · [夜间](docs/screenshots/task-night.png)。截图为本机实际运行页面，内容均为模拟事件。

### 车间与角色的中央面板

车间仍对应一个项目，因此其会话选择框展示当前快照发现的该 Agent / 项目会话（快照覆盖最近 7 天活跃会话）。历史消息来自已登记的 Codex / Claude 本机 JSONL 日志，首次打开时读取，随后只读取追加内容；不让浏览器指定任意文件路径。自定义接入也可使用 `kind: "message"`、`role: "user" | "assistant"`、`text` 发送公开对话，演示使用独立内存消息。

中央面板可按 `Esc` 或右上角关闭，背景场景仍可点击切换；打开时关闭右侧详情抽屉，避免两个阅读面板同时占用画面。角色只列出 Working / Waiting / Stalled 会话，可在并行任务间选择；Idle / Done / Sleep 不会被展示成当前思考任务。

只显示用户正文和助手公开回复/进展，不展示系统/开发者指令、工具输出、Codex reasoning / analysis 或 Claude thinking。不存在的对话不会由工具时间线补造。正文按纯文本显示，保留换行，不执行 HTML。读取失败、正文缺失或过长时都有提示。内存缓存最多 6 个日志，每个保留最近 800 条、最多约 400 万字符；单条消息最多 64,000 字符，截断会标注。此功能不是永久聊天归档；原日志被清理后无法恢复。

新增只读接口：`GET /api/session/:id/messages?limit=40&before=<消息序号>`，`limit` 上限 80。演示继续使用 `mode=demo` 隔离。角色面板优先展示完整的最新用户消息；只有旧摘要可用时明确标注“仅日志摘要”。

### 面板收起与声音

每个浮层右上角点“−”收起，点“＋ 名称”恢复；也可聚焦按钮后按 Enter / 空格。收起保留内容、滚动位置和实时数据，详情与中央面板再次由任务入口打开时自动展开。原“面板”按钮仍统一控制左右面板，鱼缸模式仍可按 Esc 退出。折叠选择只保存在当前浏览器。

工具栏点“音乐：关”开始循环轻音乐，点“提示音：关”开启任务音效；“音量”面板提供音乐/提示音独立的 0–100% 音量与试听。首次默认关闭，记住开关和音量；浏览器刷新后须先点击页面或按键才能恢复声音，显示“待点击”时尚未播放。切到后台只暂停音乐，完成提示音仍可工作；浏览器或操作系统静音、休眠或限制后台音频时可能无法出声。

正常本轮结束播放三音提示，中断/异常用低音提醒；初始快照、重复事件和回放不会补播历史完成音。实时结束事件与后续状态快照按会话/结束时间合并，一分钟内的新轮次仍可提醒；同类音效在 1.2 秒内合并，避免多个任务同时结束时叠音。试听即使在提示音关闭时也可使用，音量为 0 时会明确提示。音频全由 Web Audio 合成，不增加媒体素材或运行依赖。

截图：[收起后的界面](docs/screenshots/collapsed-panels.png) · [声音设置](docs/screenshots/audio-controls.png)，均为模拟数据。

### Windows 安装与运行（PowerShell）

安装 Node.js 20+（自带 npm），将完整源码解压到本机目录，然后执行：

```powershell
cd 'D:\agent town\agent-town-main'
node --version
npm --version
npm install
npm start
```

打开 [http://localhost:4317](http://localhost:4317)。`Ctrl+C` 停止服务；修改 JavaScript 后重启服务并刷新页面。若 PowerShell 提示脚本执行策略不允许运行 npm.ps1，可使用 `npm.cmd install` / `npm.cmd start`。

修改端口采用 PowerShell 语法（需要在启动前设置）：

```powershell
$env:PORT = '4320'
npm start
```

此时访问 `http://localhost:4320`。服务仍只监听 `127.0.0.1`，Host / Origin 检查及派单目录限制均保留。端口被占用时可更换端口或先停止先前启动的服务。

Windows 的日志目录默认是 `%USERPROFILE%\.codex\sessions` 和 `%USERPROFILE%\.claude\projects`。无日志时页面显示空状态。演示无需终端操作：点击左侧“体验演示”，或直接访问 [演示入口](http://localhost:4317/?demo=1)。也可以在另一个 PowerShell 窗口启动同一个演示：

```powershell
cd 'D:\agent town\agent-town-main'
npm run demo
```

演示通过本机 `POST /api/demo` 启动独立内存 Store，约 24 秒展示阅读、修改、测试、明确等待、报错、修正和结束。**不会执行真实命令或启动 Agent**。刷新页面会继续当前演示；“重新演示”会清空上一轮模拟记录，“退出”立即恢复真实视图。多个演示页共享服务器上的当前演示轮次；任一页面重播都会重置该模拟轮次，但不影响真实日志采集。自定义端口时，在命令行演示窗口设置相同的 `$env:PORT`。重启服务会清除模拟数据。

演示查询复用 `/api/state`、`/api/session/:id`、`/api/events`、`/api/report`、`/api/stream`，使用 `mode=demo` 选择隔离数据源。演示下不展示真实项目、派单记录和 Agent 配置，派单、添加/删除 Agent、通用写入等操作会被服务端拒绝。退出演示后保留原本的派单权限限制。

点击红色错误提醒后，详情中会展开带时间和工具名的关联错误，并自动滚动、聚焦到该记录。即使最近错误已经变化，也不会跳错；记录超过事件保留范围或服务重启后无法匹配时，会明确显示“暂无对应记录”。

明确等待时，建议回到 Codex / Claude Code 等原终端或窗口处理授权或提问，小镇不能代为批准。待命或休眠时才提供按需复制恢复命令的入口，并提示原窗口仍开着时直接返回原窗口；复制命令不会执行任务。执行中的工具错误也可能由 Agent 继续处理，不应仅因报错就重复派单。

原有派单功能需要 Claude Code / Codex CLI 已安装、可从服务进程的 PATH 找到，且项目目录已在会话日志中出现。派单会启动真实 Agent；演示脚本和测试不启动真实 Agent。原有定时任务读取 crontab / launchd，Windows 没有这些来源时显示空列表，不会读取 Windows 任务计划程序。可选 hooks 安装会更改用户配置，建议确认 CLI 的 hook 格式兼容后再使用；无需安装 hooks 也可读取日志。

### 验证与开发对照

```powershell
npm test
git diff original-upload HEAD --stat
git diff original-upload HEAD
```

`npm test` 使用 Node 内置测试能力，无需新增依赖。可选浏览器回归使用 Windows Edge：

```powershell
npm install --no-save --package-lock=false playwright
node scripts/browser-check.js
```

浏览器脚本会在 `4318` 启动隔离测试服务，以临时用户目录隔离真实日志，并更新 `docs/screenshots/`。需要 4318 空闲；非 Windows 环境需另行准备 Playwright 的 Chromium。它不改变运行时依赖。

完整设计、指标方案与开源归属见 [产品迭代说明](docs/PRODUCT_IMPROVEMENT_CN.md)；验证范围与限制见 [测试记录](docs/TESTING_CN.md)；文件修改清单见 [修改说明](docs/CHANGES_CN.md)。工作目录保留 `original-upload` 标签和开发分支；分发源码 ZIP 不包含 `.git`，可结合单独交付的 Git bundle 或 patch 查看历史。

## 接入其他 agent

在工具栏「agent」里添加之后，街区就开好了；也可以跳过这一步，第一次推事件时自动开街区。任何能发 HTTP 请求的程序，都可以把事件推到 `POST /api/ingest`（只接受本机请求）。agent 名用小写字母、数字和 `_.-`：

```bash
curl -X POST http://localhost:4317/api/ingest -H 'Content-Type: application/json' -d '{
  "agent": "gemini", "name": "Gemini CLI", "color": "#4aa3df",
  "events": [
    { "sid": "s1", "kind": "turnStart", "cwd": "/path/to/project", "prompt": "跑测试" },
    { "sid": "s1", "kind": "toolStart", "toolId": "t1", "tool": "Bash", "label": "npm test" },
    { "sid": "s1", "kind": "toolEnd", "toolId": "t1" },
    { "sid": "s1", "kind": "turnEnd" }
  ]
}'
```

请求体也可以是单个事件，或者每个事件自带 `agent` 字段的事件数组。`kind` 常用 `turnStart`、`toolStart`、`toolEnd`（可带 `isError`）、`wait`、`turnEnd`、`sessionEnd`。`color` 不填时会按名字自动生成一个颜色。

支持 hook 的 agent，也可以直接把 hook 的标准输入转给小镇：在它的 hook 配置里调用 `node scripts/hook.js <agent 名>`，事件格式与 Claude Code hooks 相同。

## 画面是怎么做的

模型由 Blender 程序化生成（`tools/bake_town.py`）：砖墙厂房、彩钢瓦屋顶、橡胶传送带、钢板转盘、铺路石、池塘和树林。用 Cycles 把光照、阴影和角落的暗部烘焙进贴图，导出成 `public/assets/*.glb`，布局坐标一起导出到 `public/assets/town.json`。无缝草地 `grass.webp` 和街区地面的阴影图 `district-shadow.webp` 也在这里烘出；网页里的大地用同一张草地贴图铺满，街区外的树林按坐标随机生成，所以街区和外面的大地是连在一起的。

网页用 three.js 显示，所有模型都只贴烘焙好的图，不做实时光照和阴影。阴天、夜晚在贴图上整体调色，路灯和亮着的窗户单独发光。车间屋顶的漆色、包裹胶带的颜色、机器人的主题色都烘焙成浅色，在网页里再上色。

素材已经放在仓库里，运行时不需要 Blender。只有改了模型或布局时，才需要重新出图（要先装 [Blender](https://www.blender.org/)，`package.json` 里写的是 macOS 的安装路径，其他系统请改成本机路径；加 `-- --quick` 是低分辨率快速档）：

```bash
npm run assets
```

## 性能

小镇设计成可以一直挂着不占资源：

- **按需渲染**：画面没有变化时一帧都不画；agent 在干活时约 12 帧/秒，有包裹在路上时 30 帧/秒，操作镜头时才满帧。
- **光影全部烘焙**：网页里没有实时光照、阴影和后期特效，GPU 只做最基本的贴图绘制。
- **清晰度**：默认按 1 倍清晰度渲染，高分屏上不开多重采样抗锯齿；工具栏「画质：高」改为 2 倍清晰度。掉帧时会自动降低清晰度。
- **素材**：一共约 4MB；两个街区同屏时，每帧约 100 次绘制调用、40 多万个三角形。

## 目录

```
server/   日志解析、状态机、实时推送（SSE）、报表、定时任务、派单
scripts/  hook 脚本与 hook 安装脚本
tools/    Blender 建模与烘焙脚本
public/   网页；assets/ 是烘焙好的模型；js/ 下：
          world（加载模型、街区、天气昼夜）  agents（角色）  parcels（包裹）
          hud（面板）  main（入口、镜头、渲染调度、小地图）
docs/     README 用的截图
```

所有时间按本机时区显示和统计。

## 许可

[MIT](LICENSE)。第三方声明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

---

**English summary** — Agent Town turns the live activity of your local AI coding agents (Claude Code, Codex, or anything that can POST events) into a 3D miniature town. Each agent gets a district, each project a workshop, each tool call a parcel riding the conveyor belts. Models are procedurally built and light-baked in Blender, so the browser only draws pre-lit textures and renders on demand. Runs locally with `npm install && npm start`, reads local logs only.
