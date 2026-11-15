# 修改说明与对照

原始代码基线：`348318f`，标签 `original-upload`，来自用户提供的 `agent-town-main.zip`，不包含上游 Git 历史。文件校验清单见 `BASELINE_MANIFEST.json`。

| 修改文件 | 用途 |
|---|---|
| `server/store.js` | 接入本轮记录；快照补结束原因；准确区分明确等待、推测与无活动；退出清等待；工具事件去重 |
| `server/turn.js`（新增） | 最近一轮观测统计、边界与缺失数据降级、有限的最近工具记录 |
| `server/demo.js`（新增） | 复用 Store 的隔离演示，24 秒自动播放与重播取消旧定时器 |
| `server/conversation.js`（新增） | 只读增量日志解析、公开消息过滤、分页与有界缓存 |
| `server/hooks.js` | 通用 ingest 增加公开 message 类型；原 hooks 逻辑与权限边界保留 |
| `server/index.js` | 本机演示控制入口；查询/SSE按演示模式隔离；演示写入保护；错误事件按序号查询；会话对话只读分页接口 |
| `public/index.html`、`public/js/api.js` | 页面演示入口与状态条；统一 API 数据源、SSE 切换及迟到请求保护 |
| `public/js/hud.js` | 任务卡片、摘要、演示控制、错误直达、关注区与详情折叠；记住会话展开选择 |
| `public/js/task.js`（新增） | 动作翻译、六种状态解释、关注依据与原工具操作建议 |
| `public/js/alerts.js` | 统一冷却、去重、错误目标传递；疑似等待只发轻提示 |
| `public/js/main.js` | 提醒与演示数据源切换；保留真实街区布局；按面板留出的空间取景；车间和角色点击及键盘入口 |
| `public/js/inspector.js`（新增） | 车间历史对话与角色当前任务的中央面板，会话切换、刷新与空状态 |
| `public/js/panels.js`（新增） | 十个主要浮层的独立收起/展开、键盘操作与浏览器记忆 |
| `public/js/audio.js`（新增）、`public/js/util.js` | 原创本地循环轻音乐、独立音量、音频解锁与后台音乐暂停；声音偏好默认值 |
| `public/style.css` | 沿用主题变量的卡片、关注区、紧凑三项摘要、折叠区与键盘反馈；修复小地图遮挡工具栏 |
| `package.json` | 增加 `test` 与 `demo` 命令，运行依赖不变 |
| `package-lock.json` | npm 安装补齐根包原有 MIT license 元数据，依赖版本不变 |
| `scripts/demo.js`（新增） | 启动与页面同源的隔离演示，不再向真实数据源推送事件 |
| `scripts/browser-check.js`（新增） | 可选 Edge / Playwright 浏览器回归与截图生成 |
| `test/store.test.js`、`test/ui.test.js`、`test/http.test.js`、`test/dispatch.test.js`、`test/demo.test.js`、`test/conversation.test.js`、`test/audio.test.js`（新增） | Node 内置自动化测试 |
| `README.md` | 新功能、截图、Windows 安装、测试与演示说明 |
| `docs/PRODUCT_IMPROVEMENT_CN.md`（新增） | 产品设计、取舍、后续评测方案与开源归属 |
| `docs/TESTING_CN.md`、`docs/BASELINE_MANIFEST.json`（新增） | 实际验证范围、原始文件校验 |
| `docs/screenshots/*.png`（新增） | 十四张隔离模拟数据的真实页面截图 |

没有修改 `server/dispatch.js`、`server/codex.js`、`server/claude.js`、3D 世界 / 角色 / 包裹实现及原始素材。主入口将车间和角色点击接入中央面板，镜头控制方式保留。`LICENSE`、`THIRD_PARTY_NOTICES.md` 原样保留。

## 查看差异

在保留 `.git` 的本地工作目录执行：

```powershell
git log --oneline --all --decorate
git diff original-upload HEAD --stat
git diff original-upload HEAD -- server/store.js public/js/hud.js
git diff original-upload HEAD
```

交付目录还提供完整二进制 patch 和 Git bundle。源码 ZIP 包含可运行完整项目，不包含 `node_modules` 或本机用户日志，运行前执行 `npm install`。

从 bundle 恢复基线和开发历史（目录名可自行调整）：

```powershell
git clone .\agent-town-history.bundle agent-town-review
cd .\agent-town-review
git switch feat/lightweight-product-upgrade
git diff original-upload HEAD --stat
```

完整 patch 可应用于新解压的原版 ZIP 根目录：

```powershell
git apply --check ..\agent-town-product-upgrade.patch
git apply ..\agent-town-product-upgrade.patch
```
