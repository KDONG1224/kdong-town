// 可选浏览器回归：npm install --no-save --package-lock=false playwright
// Windows 可用自带 Edge。AT_PLAYWRIGHT_MODULE 允许指定已有 Playwright 模块 URL。
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = await import(process.env.AT_PLAYWRIGHT_MODULE || 'playwright');
const root = fileURLToPath(new URL('..', import.meta.url));
const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-town-browser-'));
const screenshots = path.join(root, 'docs', 'screenshots');
await fs.mkdir(screenshots, { recursive: true });
const port = 4318, base = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, ['server/index.js'], { cwd: root, env: { ...process.env, PORT: String(port), HOME: temp, USERPROFILE: temp }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
const stopped = new Promise((resolve) => server.once('exit', resolve));
let browser;
try {
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('测试服务未能启动，请检查 4318 端口')), 15000);
    server.stdout.on('data', (d) => { if (d.toString().includes(`localhost:${port}`)) { clearTimeout(timer); resolve(); } });
    server.on('error', (e) => { clearTimeout(timer); reject(e); });
  });
  browser = await chromium.launch({ headless: true, ...(process.platform === 'win32' ? { channel: 'msedge' } : {}), args: ['--enable-webgl', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [], failed = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('response', (r) => { if (r.status() >= 400 && !r.url().includes('/api/weather')) failed.push(r.url()); });
  await page.addInitScript(() => localStorage.setItem('agent-town:prefs', JSON.stringify({ time: 'day', weather: 'clear' })));
  await page.goto(base);
  await page.waitForFunction(() => document.querySelector('#sessions')?.textContent.includes('还没有活跃'));
  assert.equal(await page.locator('#scene canvas').count(), 1);
  const send = async (events) => {
    const r = await page.request.post(`${base}/api/ingest`, { data: { agent: 'demo', name: '演示 Agent', color: '#4aa3df', events: events.map((e) => ({ cwd: 'C:\\Demo\\Login', ...e })) } });
    assert.equal(r.status(), 200);
  };
  const waitText = async (selector, text) => page.waitForFunction(({ selector, text }) => document.querySelector(selector)?.textContent.includes(text), { selector, text });
  const sid = 'demo-flow';
  await send([{ sid, kind: 'turnStart', ts: Date.now() - 120000, prompt: '【模拟】修复示例项目登录异常' }, { sid, kind: 'toolStart', tool: 'Read', toolId: 'read', label: '读 login.js' }]);
  await page.locator(`#sessions [data-sid="${sid}"]`).click();
  await waitText('.task-action', '阅读');
  await page.locator('#agent-cards [data-agent="demo"]').click(); // 聚焦演示街区，截图无真实日志。
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(screenshots, 'task-working.png') });
  console.log('浏览器检查：空数据、3D 场景、任务卡片通过');
  await send([{ sid, kind: 'toolEnd', toolId: 'read' }, { sid, kind: 'toolStart', tool: 'Bash', toolId: 'shell', label: '执行 npm install' }]);
  await waitText('.task-action', '执行终端命令');
  await send([{ sid, kind: 'toolEnd', toolId: 'shell' }, { sid, kind: 'toolStart', tool: 'Bash', toolId: 'test', label: '执行 npm test' }]);
  await waitText('.task-action', '运行测试');
  await send([{ sid, kind: 'wait', reason: '【模拟】请确认测试环境' }]);
  await waitText('.task-card', '已确认等待');
  const toast = page.locator(`#toasts [data-sid="${sid}"]`).filter({ hasText: '已确认等待' });
  await toast.waitFor();
  for (let i = 0; i < 5; i++) await send([{ sid, kind: 'wait', reason: '【模拟】请确认测试环境' }]);
  assert.equal(await toast.count(), 1);
  await page.locator('#drawer-close').click();
  await page.locator('#toolbar [data-act="panel"]').click();
  assert.equal(await page.locator('body').evaluate((e) => e.classList.contains('nopanel')), true);
  await toast.click();
  assert.equal(await page.locator('body').evaluate((e) => e.classList.contains('nopanel')), false);
  await waitText('.task-card', '已确认等待');
  await page.screenshot({ path: path.join(screenshots, 'task-waiting.png') });
  await send([{ sid, kind: 'resume' }, { sid, kind: 'toolEnd', toolId: 'test', isError: true, errorText: '【模拟】登录断言失败' }]);
  await page.locator(`#toasts [data-sid="${sid}"]`).filter({ hasText: '存在工具错误' }).waitFor();
  await send([{ sid, kind: 'turnEnd', reason: 'done' }]);
  await waitText('.turn-summary', '本轮已结束');
  assert.match(await page.locator('.turn-summary').innerText(), /3 次/);
  assert.match(await page.locator('.turn-summary').innerText(), /1 次/);
  await page.screenshot({ path: path.join(screenshots, 'task-summary.png') });
  console.log('浏览器检查：工具切换、提醒点击与去重、结束摘要通过');
  await send([{ sid: 'demo-guess', kind: 'turnStart', ts: Date.now() - 12000, prompt: '【模拟】读取配置文件' }, { sid: 'demo-guess', kind: 'toolStart', ts: Date.now() - 11000, tool: 'Read', toolId: 'guess', label: '读 config.js' }]);
  await page.locator('#sessions [data-sid="demo-guess"]').click();
  await waitText('.task-card', '疑似等待');
  await page.screenshot({ path: path.join(screenshots, 'task-suspected.png') });
  await send([{ sid: 'demo-guess', kind: 'wait', reason: '【模拟】明确请求确认' }]);
  await waitText('.task-card', '已确认等待');
  await send([{ sid: 'demo-stalled', kind: 'turnStart', ts: Date.now() - 7200000, prompt: '【模拟】构建未收到结束事件' }]);
  await page.locator('#sessions [data-sid="demo-stalled"]').click();
  await waitText('.task-card', '长时间无活动'); await waitText('.turn-summary', '结束情况未知');
  await send([{ sid: 'demo-exit', kind: 'turnStart', prompt: '【模拟】退出时缺失结果' }, { sid: 'demo-exit', kind: 'sessionEnd' }]);
  await page.locator('#show-sleep').check();
  await page.locator('#sessions [data-sid="demo-exit"]').click();
  await waitText('.turn-summary', '未收到本轮结束事件');
  await send([{ sid: 'demo-interrupt', kind: 'turnStart', prompt: '【模拟】中断' }, { sid: 'demo-interrupt', kind: 'turnEnd', reason: 'interrupted' }]);
  await page.locator('#sessions [data-sid="demo-interrupt"]').click();
  await waitText('.turn-summary', '本轮已中断');
  await page.locator('#toolbar [data-act="report"]').click(); await waitText('#drawer-body', '按项目');
  await page.locator('#toolbar [data-act="dispatch"]').click(); await page.locator('#drawer-body textarea').waitFor();
  assert.equal(await page.locator('#drawer-body select option').count(), 1);
  await page.locator('#toolbar [data-act="replay"]').click();
  await page.waitForFunction(() => !document.querySelector('#replay').hidden);
  await page.locator('#replay-stop').click();
  await page.locator('#toolbar [data-act="time"]').click();
  await page.waitForFunction(() => document.body.classList.contains('night'));
  await page.locator('#sessions [data-sid="demo-flow"]').click();
  await waitText('.turn-summary', '本轮已结束');
  await page.waitForTimeout(2000);
  await page.screenshot({ path: path.join(screenshots, 'task-night.png') });
  for (const [width, height] of [[1366, 768], [1920, 1080], [1024, 768]]) {
    await page.setViewportSize({ width, height });
    assert.equal(await page.locator('#drawer-body').evaluate((e) => e.scrollWidth <= e.clientWidth + 1), true, `${width} 抽屉不得横向溢出`);
    const rect = await page.locator('#drawer').boundingBox();
    assert.ok(rect.x >= 0 && rect.x + rect.width <= width);
  }
  assert.deepEqual(errors, []); assert.deepEqual(failed, []);
  console.log('浏览器回归通过：动作切换、真假等待、通知点击/去重、复盘、无结束事件/退出/中断、报表、派单表单、回放、昼夜、3 种桌面分辨率；浏览器异常 0。');
} finally {
  await browser?.close(); server.kill(); await stopped;
  await fs.rm(temp, { recursive: true, force: true });
}
