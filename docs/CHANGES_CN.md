# 修改说明与对照

原始代码基线：`348318f`，标签 `original-upload`，来自用户提供的 `agent-town-main.zip`，不包含上游 Git 历史。文件校验清单见 `BASELINE_MANIFEST.json`。

| 修改文件 | 用途 |
|---|---|
| `server/store.js` | 接入本轮记录；快照补结束原因；准确区分明确等待、推测与无活动；退出清等待；工具事件去重 |
| `server/turn.js`（新增） | 最近一轮观测统计、边界与缺失数据降级、有限的最近工具记录 |
| `public/js/hud.js` | 原详情抽屉加入任务卡片、摘要，标注统计范围；提醒键盘可达；修正会话切换时迟到请求覆盖 |
| `public/js/task.js`（新增） | 可测试的动作翻译与六种状态解释 |
| `public/js/alerts.js` | 统一冷却、去重、系统通知直达会话 |
| `public/js/main.js` | 将原状态与错误事件接入统一提醒；区别正常结束、中断、异常 |
| `public/style.css` | 沿用主题变量的紧凑卡片、摘要与键盘反馈；修复小地图遮挡工具栏 |
| `package.json` | 增加 `test` 与 `demo` 命令，运行依赖不变 |
| `package-lock.json` | npm 安装补齐根包原有 MIT license 元数据，依赖版本不变 |
| `scripts/demo.js`（新增） | 只发模拟事件的本机演示 |
| `scripts/browser-check.js`（新增） | 可选 Edge / Playwright 浏览器回归与截图生成 |
| `test/store.test.js`、`test/ui.test.js`、`test/http.test.js`、`test/dispatch.test.js`（新增） | Node 内置自动化测试 |
| `README.md` | 新功能、截图、Windows 安装、测试与演示说明 |
| `docs/PRODUCT_IMPROVEMENT_CN.md`（新增） | 产品设计、取舍、后续评测方案与开源归属 |
| `docs/TESTING_CN.md`、`docs/BASELINE_MANIFEST.json`（新增） | 实际验证范围、原始文件校验 |
| `docs/screenshots/*.png`（新增） | 五张隔离模拟数据的真实页面截图 |

没有修改 `server/index.js`、`server/dispatch.js`、`server/codex.js`、`server/claude.js`、`server/hooks.js`、前端 3D 世界 / 角色 / 包裹 / 镜头实现及原始素材。`LICENSE`、`THIRD_PARTY_NOTICES.md` 原样保留。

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
