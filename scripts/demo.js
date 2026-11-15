// 演示只向本机 ingest 写入带有 demo 前缀的内存事件，不调用真实 Agent。
import { setTimeout as delay } from 'node:timers/promises';

const port = Number(process.env.PORT || 4317);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT 无效');
const base = `http://127.0.0.1:${port}`;
const prefix = `demo-${Date.now().toString(36)}`;
const cwd = process.cwd();
async function send(events) {
  const r = await fetch(`${base}/api/ingest`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ agent: 'demo', name: '演示 Agent', color: '#4aa3df', events: events.map((e) => ({ cwd, ...e })) }) });
  if (!r.ok) throw new Error(`演示发送失败：HTTP ${r.status}`);
}
const sid = `${prefix}-flow`;
try {
  console.log(`演示数据 → ${base}；请选择「演示 Agent」街区 / 会话。不会执行真实命令。`);
  await send([{ sid, kind: 'turnStart', prompt: '【模拟】修复示例项目登录异常' }, { sid, kind: 'toolStart', toolId: `${prefix}-read`, tool: 'Read', label: '读 login.js' }]);
  await delay(2000);
  await send([{ sid, kind: 'toolEnd', toolId: `${prefix}-read` }, { sid, kind: 'toolStart', toolId: `${prefix}-edit`, tool: 'Edit', label: '改 login.js' }]);
  await delay(2000);
  await send([{ sid, kind: 'toolEnd', toolId: `${prefix}-edit` }, { sid, kind: 'toolStart', toolId: `${prefix}-test`, tool: 'Bash', label: '执行 npm test' }]);
  await delay(2000);
  await send([{ sid, kind: 'wait', reason: '【模拟】请在终端确认测试环境' }]);
  await delay(3000);
  await send([{ sid, kind: 'resume' }, { sid, kind: 'toolEnd', toolId: `${prefix}-test`, isError: true, errorText: '【模拟】登录断言失败，请检查错误详情' }, { sid, kind: 'turnEnd', reason: 'done' }]);
  const now = Date.now();
  await send([
    { sid: `${prefix}-guess`, kind: 'turnStart', ts: now - 12000, prompt: '【模拟】疑似等待示例' },
    { sid: `${prefix}-guess`, kind: 'toolStart', ts: now - 11000, toolId: `${prefix}-guess-tool`, tool: 'Read', label: '读 config.js' },
    { sid: `${prefix}-wait`, kind: 'turnStart', prompt: '【模拟】已确认等待示例' },
    { sid: `${prefix}-wait`, kind: 'wait', reason: '【模拟】需要你确认操作' },
    { sid: `${prefix}-stalled`, kind: 'turnStart', ts: now - 700000, prompt: '【模拟】长时间无活动示例' },
    { sid: `${prefix}-stalled`, kind: 'toolStart', ts: now - 690000, toolId: `${prefix}-long`, tool: 'Bash', label: '执行 npm run build' },
    { sid: `${prefix}-exit`, kind: 'turnStart', prompt: '【模拟】异常退出示例' },
    { sid: `${prefix}-exit`, kind: 'sessionEnd' },
    { sid: `${prefix}-interrupt`, kind: 'turnStart', prompt: '【模拟】中断示例' },
    { sid: `${prefix}-interrupt`, kind: 'turnEnd', reason: 'interrupted' },
  ]);
  console.log('演示已完成。可查看本轮摘要、点击提醒、开启回放；勾选「显示休眠」查看退出示例。重启服务会清除模拟数据。');
} catch (e) { console.error(`${e.message}。请先运行 npm start。`); process.exitCode = 1; }
