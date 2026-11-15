# 验证记录

日期：2026-11-15，用户时区 Asia/Hong_Kong。环境：Windows、Node.js 24.22.1、npm 10.9.2、Edge + Playwright（headless，软件 WebGL）。无新增产品运行依赖。

## 开发前基线

先解压并以原始 42 个文件建立 Git 提交 `348318f`，标签 `original-upload`，之后才修改源码。ZIP 文件级 SHA-256 清单见 [BASELINE_MANIFEST.json](BASELINE_MANIFEST.json)。开发分支：`feat/lightweight-product-upgrade`。

环境初始无 npm 命令；将 npm 10.9.2 解包到项目外的临时工具目录，以 `node npm-cli.js install` / `start` 运行原始 package 脚本，没有修改产品依赖或全局环境。

| 原始项目检查 | 实际结果 |
|---|---|
| 启动 | 成功，监听 `127.0.0.1:4317`，首次读取 31 天日志获得 8 个会话 |
| HTTP | `/api/state`、`/api/events`、`/api/report`、`/api/jobs` 均为 200 |
| 模型与依赖 | `props.glb`、Three.js 模块请求为 200 |
| 3D 与状态 | Edge 加载场景与会话列表成功，捕获到的浏览器运行异常 0 |
| 真实日志 | 快照返回 7 个最近 7 天内的 Codex 会话；Claude 会话为 0。Store 的 31 天范围与快照的 7 天范围不同 |

真实日志检查没有向用户的 Codex / Claude 日志写入模拟内容，也没有为测试改装用户 hooks。交付截图使用隔离临时目录和 demo 事件，不含真实会话内容。

## 开发后自动化验证

运行 `npm test`：**15 个测试全部通过，0 失败、0 跳过**。不是仅做语法检查。

| 范围 | 验证内容 |
|---|---|
| Store 实际事件流 | 多轮会话统计隔离、重复工具 ID、明确开始/结束时间、工具错误与运行错误区分、Token 不进入本轮摘要 |
| 缺失与异常 | 缺少开始/结束、缺少工具结果、会话退出、中断、异常结束、两小时以上无活动、时间线被清空后的摘要、重启无日志时的空摘要 |
| 子代理与指令 | 上一轮子代理迟到结果不污染本轮；空指令不复用上一轮；Codex 后续 meta 指令填入当前轮 |
| 日志适配器夹具 | Codex function_call / output / task_complete 与 Claude tool_use / result / end_turn，通过原解析器和 Store 形成摘要。此项是模拟日志格式测试，不是 Claude 真实运行测试 |
| 动作文案 | Read / Edit、普通 Bash、测试命令；不将安装依赖、读取 test.txt、echo npm test 标为运行测试 |
| 提醒 | 60 秒冷却、不同会话独立、确认等待升级、缓存上限；toast / 音效 / 系统通知共用去重；模拟系统通知点击回调直达 sid；关闭通知时不发送 |
| 独立 HTTP 进程 | 空数据、404 会话、POST ingest → SSE event → state / session / events / report / jobs、静态模型请求 |
| 本机访问限制 | 错误 Host / 跨站 Origin 返回 403；未知 agent / 未登记目录派单返回 400 |
| 派单正向流程 | 在独立临时 HOME 中模拟 CLI spawn，检查 Claude / Codex 参数、工作目录、退出码和 jobs 日志；未执行真实 Agent |

## 实际浏览器流程

运行 `node scripts/browser-check.js`：**通过**。使用独立 `4318` 服务、临时 HOME / USERPROFILE、`demo-*` 会话和模拟事件。没有网络数据库或外部模型服务参与。

实际操作与断言：

1. 空会话页面正常；WebGL canvas 与场景加载完成。
2. 发送 Read → 普通 Bash → npm test，详情卡片分别更新为阅读、终端命令、运行测试。
3. 明确等待与推测等待显示不同标记；疑似等待升级明确等待时，状态同为 Waiting 也能更新。
4. 重复发送 5 个等待事件，页面仅有一个相应提示；关闭抽屉并隐藏面板，点击提示后恢复面板并打开正确会话。
5. 工具错误有可操作提示；结束后摘要显示实际 3 次调用、1 次错误和事件时间，而不显示成功结论。
6. 长时间无活动显示结束未知；退出缺少 turnEnd 显示无结束记录；中断明确显示本轮中断。
7. 打开报表、派单表单；实际点击进入并退出回放；切换昼夜。
8. 检查 1366×768、1920×1080、1024×768 的抽屉边界和内容横向溢出；新增卡片均通过。截图使用 1440×1000。
9. 捕获到的浏览器运行异常为 0；除可选天气接口外被监测的请求无 4xx/5xx。

浏览器首次回归发现原小地图遮挡回放按钮，调整其底部位置后，回放实际点击通过。已查看白天、夜间和结束摘要截图，保留原有模型、角色、传送带、包裹、天气与镜头样式。

截图：[工作](screenshots/task-working.png)、[确认等待](screenshots/task-waiting.png)、[疑似等待](screenshots/task-suspected.png)、[摘要](screenshots/task-summary.png)、[夜间](screenshots/task-night.png)。

## 交付包校验

从源码 ZIP 重新解压，在新目录执行 `npm ci` 和 `node --test`，15 项测试再次通过。完整二进制 patch 已对原始 ZIP 解压目录进行应用检查；Git bundle 通过完整性验证。原始 42 个文件的 ZIP 哈希与 Git 基线逐文件一致。交付源码不包含本机日志、`node_modules` 或用户配置。

## 验证范围与尚未验证部分

- 已测试本机真实 Codex 日志读取；**未测试真实 Claude CLI 运行**，仅测试原适配器格式夹具。
- 派单完成路径使用受控模拟 CLI，界面和权限使用实际 HTTP / 浏览器测试；**未派发真实付费 Agent 任务**。
- 系统通知点击用 API 替身测试逻辑，未向 Windows 申请通知权限，也未验证系统通知中心实际显示。
- 软件 WebGL 下验证页面和动画流程，没有开展真实 GPU 的长期性能基准、帧率对比或长时稳定性实验；渲染循环、3D 代码和素材未修改。
- 尚未开展产品用户实验；不将自动化通过率当作产品易用性或理解率提升结果。
- 本轮数据是已收到事件的结构化记录；原日志源完全遗漏的活动无法发现。HTTP 模拟数据不持久化，重启服务后消失。
