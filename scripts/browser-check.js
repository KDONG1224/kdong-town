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
let browser, page;
try {
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('测试服务未能启动，请检查 4318 端口')), 15000);
    server.stdout.on('data', (d) => { if (d.toString().includes(`localhost:${port}`)) { clearTimeout(timer); resolve(); } });
    server.on('error', (e) => { clearTimeout(timer); reject(e); });
  });
  browser = await chromium.launch({ headless: true, ...(process.platform === 'win32' ? { channel: 'msedge' } : {}), args: ['--enable-webgl', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [], failed = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('response', (r) => { if (r.status() >= 400 && !r.url().includes('/api/weather')) failed.push(r.url()); });
  await page.addInitScript(() => { if (!localStorage.getItem('agent-town:prefs')) localStorage.setItem('agent-town:prefs', JSON.stringify({ time: 'day', weather: 'clear' })); });
  await page.goto(base);
  await page.waitForFunction(() => document.querySelector('#sessions')?.textContent.includes('还没有活跃'));
  assert.equal(await page.locator('#scene canvas').count(), 1);
  const send = async (events) => {
    const r = await page.request.post(`${base}/api/ingest`, { data: { agent: 'demo', name: '演示 Agent', color: '#4aa3df', events: events.map((e) => ({ cwd: 'C:\\Demo\\Login', ...e })) } });
    assert.equal(r.status(), 200);
  };
  const waitText = async (selector, text) => page.waitForFunction(({ selector, text }) => document.querySelector(selector)?.textContent.includes(text), { selector, text });
  const waitSceneLabel = async (selector, text) => {
    let previous = null, stable = 0;
    for (let i = 0; i < 120; i++) {
      const b = await page.locator(selector).filter({ hasText: text }).boundingBox();
      const size = page.viewportSize();
      if (b && b.y > 100 && b.y + b.height < size.height - 150 && b.x > 340 && b.x + b.width < size.width - 20 && previous && Math.abs(previous.x - b.x) + Math.abs(previous.y - b.y) < 0.3) stable++; else stable = 0;
      if (stable >= 3) return;
      previous = b;
      await page.waitForTimeout(250);
    }
    throw new Error(`场景名牌未稳定进入视野：${text} ${JSON.stringify(previous)}`);
  };
  if (!process.env.AT_CENTRAL_ONLY) {
  const sid = 'demo-flow';
  await send([{ sid, kind: 'turnStart', ts: Date.now() - 120000, prompt: '【模拟】修复示例项目登录异常' }, { sid, kind: 'toolStart', tool: 'Read', toolId: 'read', label: '读 login.js' }]);
  await page.locator(`#sessions [data-sid="${sid}"]`).click();
  await waitText('.task-action', '阅读');
  assert.equal(await page.locator('details[data-section][open]').count(), 0);
  assert.equal(await page.locator('[data-section="technical"] .kv').isVisible(), false);
  assert.equal(await page.locator('[data-section="timeline"] .tl').isVisible(), false);
  await page.locator('#agent-cards [data-agent="demo"]').click(); // 聚焦演示街区，截图无真实日志。
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(screenshots, 'task-working.png') });
  console.log('浏览器检查：空数据、3D 场景、任务卡片通过');
  await page.locator('[data-section="technical"] > summary').click();
  await send([{ sid, kind: 'toolEnd', toolId: 'read' }, { sid, kind: 'toolStart', tool: 'Bash', toolId: 'shell', label: '执行 npm install' }]);
  await waitText('.task-action', '执行终端命令');
  assert.equal(await page.locator('[data-section="technical"]').evaluate((e) => e.open), true);
  await page.locator('[data-section="technical"] > summary').click();
  await send([{ sid, kind: 'toolEnd', toolId: 'shell' }, { sid, kind: 'toolStart', tool: 'Bash', toolId: 'test', label: '执行 npm test' }]);
  await waitText('.task-action', '运行测试');
  await send([{ sid, kind: 'wait', reason: '【模拟】请确认测试环境' }]);
  await waitText('.task-card', '已确认等待');
  await page.locator(`.attention-row[data-sid="${sid}"]`).waitFor();
  assert.equal(await page.locator(`#sessions [data-sid="${sid}"]`).count(), 1);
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
  await page.waitForFunction((id) => !document.querySelector(`.attention-row[data-sid="${id}"]`), sid);
  const errorToast = page.locator(`#toasts [data-sid="${sid}"]`).filter({ hasText: '存在工具错误' });
  await errorToast.waitFor();
  await send([{ sid, kind: 'error', text: '较新的另一个错误' }, ...Array.from({ length: 130 }, () => ({ sid, kind: 'compact' }))]);
  await errorToast.click();
  await waitText('.error-focus', '登录断言失败');
  assert.doesNotMatch(await page.locator('.error-focus').innerText(), /较新的另一个错误/);
  assert.equal(await page.locator('.error-focus').evaluate((e) => e === document.activeElement), true);
  await page.locator('[data-do="overview"]').click();
  await send([{ sid, kind: 'turnEnd', reason: 'done' }]);
  await waitText('.turn-summary', '本轮已结束');
  assert.match(await page.locator('.turn-summary').innerText(), /3 次/);
  assert.match(await page.locator('.turn-summary').innerText(), /1 次/);
  await page.screenshot({ path: path.join(screenshots, 'task-summary.png') });
  await page.screenshot({ path: path.join(screenshots, 'compact-detail.png') });
  console.log('浏览器检查：工具切换、提醒点击与去重、结束摘要通过');
  await send([{ sid: 'demo-guess', kind: 'turnStart', ts: Date.now() - 12000, prompt: '【模拟】读取配置文件' }, { sid: 'demo-guess', kind: 'toolStart', ts: Date.now() - 11000, tool: 'Read', toolId: 'guess', label: '读 config.js' }]);
  await page.locator('#sessions [data-sid="demo-guess"]').click();
  await waitText('.task-card', '疑似等待');
  assert.equal(await page.locator('.attention-row[data-sid="demo-guess"]').count(), 0);
  await page.screenshot({ path: path.join(screenshots, 'task-suspected.png') });
  await send([{ sid: 'demo-guess', kind: 'wait', reason: '【模拟】明确请求确认' }]);
  await waitText('.task-card', '已确认等待');
  await send([{ sid: 'demo-stalled', kind: 'turnStart', ts: Date.now() - 7200000, prompt: '【模拟】构建未收到结束事件' }]);
  await page.locator('#sessions [data-sid="demo-stalled"]').click();
  await waitText('.task-card', '长时间无活动'); await waitText('.turn-summary', '结束情况未知');
  assert.deepEqual(await page.locator('.attention-row').evaluateAll((rows) => rows.map((r) => r.dataset.sid)), ['demo-guess', 'demo-stalled']);
  await page.locator('.attention-row[data-sid="demo-guess"]').focus();
  await page.locator('.attention-row[data-sid="demo-guess"]').press('Enter');
  await waitText('.task-card', '明确请求确认');
  assert.equal(await page.locator('[data-section="technical"]').evaluate((e) => e.open), false);
  await page.screenshot({ path: path.join(screenshots, 'attention-overview.png') });
  await send([{ sid: 'attention-other-project', cwd: 'C:\\Demo\\Other', kind: 'turnStart', prompt: '【模拟】其他项目等待' }, { sid: 'attention-other-project', kind: 'wait', reason: '【模拟】其他项目需要确认' }]);
  await page.locator('.attention-row[data-sid="attention-other-project"]').waitFor();
  await page.locator('[data-do="filter"]').click();
  await page.waitForFunction(() => !document.querySelector('.attention-row[data-sid="attention-other-project"]'));
  assert.match(await page.locator('.attention-head').innerText(), /当前筛选/);
  await page.locator('#filter button').click();
  await page.locator('.attention-row[data-sid="attention-other-project"]').waitFor();
  await send([{ sid: 'demo-exit', kind: 'turnStart', prompt: '【模拟】退出时缺失结果' }, { sid: 'demo-exit', kind: 'sessionEnd' }]);
  await page.locator('#show-sleep').check();
  await page.locator('#sessions [data-sid="demo-exit"]').click();
  await waitText('.turn-summary', '未收到本轮结束事件');
  await send([{ sid: 'demo-interrupt', kind: 'turnStart', prompt: '【模拟】中断' }, { sid: 'demo-interrupt', kind: 'turnEnd', reason: 'interrupted' }]);
  await page.locator('#sessions [data-sid="demo-interrupt"]').click();
  await waitText('.turn-summary', '本轮已中断');
  await page.locator('#toolbar [data-act="report"]').click(); await waitText('#drawer-body', '按项目');
  await page.locator('#toolbar [data-act="dispatch"]').click(); await page.locator('#drawer-body textarea').waitFor();
  await page.waitForFunction(() => document.querySelector('#drawer-body select')?.options.length === 2);
  assert.equal(await page.locator('#drawer-body select option').count(), 2);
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
  console.log('浏览器检查：原功能回归及超出详情时间线的错误精确定位通过');

  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.locator('#toolbar [data-act="time"]').click();
  await page.locator('#toolbar [data-act="time"]').click();
  const realBefore = await (await page.request.get(`${base}/api/state`)).json();
  await page.getByRole('button', { name: '体验演示', exact: true }).click();
  await waitText('#demo-banner', '仅模拟数据');
  await waitText('.task-card', '阅读');
  assert.match(page.url(), /demo=1/);
  const firstDemo = await (await page.request.get(`${base}/api/state?mode=demo`)).json();
  assert.deepEqual(firstDemo.agents.map((a) => a.id), ['demo']);
  assert.equal(await page.locator('#agent-cards .agent-card').count(), 1);
  assert.match(await page.locator('#stats').innerText(), /模拟 tokens/);
  assert.equal(await page.locator('#sessions [data-sid="demo-flow"]').count(), 0);
  await page.screenshot({ path: path.join(screenshots, 'demo-mode.png') });
  // 在另一个真实数据源写入一条事件，演示视图和事件面板不能收到它。
  await send([{ sid: 'live-only', kind: 'turnStart', prompt: '仅真实数据源可见的任务' }]);
  await page.getByRole('button', { name: '重新演示', exact: true }).click();
  await waitText('#demo-stage', '阅读项目文件');
  const restarted = await (await page.request.get(`${base}/api/state?mode=demo`)).json();
  assert.notEqual(restarted.demo.sid, firstDemo.demo.sid);
  await page.reload();
  await waitText('#demo-banner', '仅模拟数据');
  const refreshed = await (await page.request.get(`${base}/api/state?mode=demo`)).json();
  assert.equal(refreshed.demo.sid, restarted.demo.sid);
  await page.locator('#toasts .toast').filter({ hasText: '存在工具错误' }).waitFor({ timeoutMs: 30000 });
  await page.locator('#toasts .toast').filter({ hasText: '存在工具错误' }).click();
  await waitText('.error-focus', '空密码没有被拦截');
  await page.screenshot({ path: path.join(screenshots, 'error-location.png') });
  await page.locator('[data-do="overview"]').click();
  await waitText('.turn-summary', '本轮已结束');
  assert.match(await page.locator('.turn-summary').innerText(), /5 次/);
  await page.screenshot({ path: path.join(screenshots, 'demo-recap.png') });
  await page.locator('#toolbar [data-act="report"]').click();
  await waitText('#drawer-body', '按项目');
  assert.doesNotMatch(await page.locator('#drawer-body').innerText(), /Claude Code|Codex/);
  await page.locator('#toolbar [data-act="dispatch"]').click();
  await waitText('#drawer-body', '演示不会派发真实任务');
  assert.equal(await page.locator('#drawer-body textarea').count(), 0);
  await page.getByRole('button', { name: '退出', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('#demo-banner').hidden);
  assert.doesNotMatch(page.url(), /demo=1/);
  assert.match(await page.locator('#sessions').innerText(), /仅真实数据源可见的任务/);
  assert.doesNotMatch(await page.locator('#stats').innerText(), /模拟/);
  const realAfter = await (await page.request.get(`${base}/api/state`)).json();
  assert.equal(realAfter.today.total.tools, realBefore.today.total.tools);
  assert.equal(realAfter.sessions.some((s) => s.id === restarted.demo.sid), false);
  console.log('浏览器检查：一键演示、重播、刷新保留、真实数据/SSE/报表隔离、安全派单、退出恢复通过');
  }
  // 中央面板：不同车间、同项目多会话、两种角色及只读消息。
  const postScene = async (agent, events) => {
    const response = await page.request.post(`${base}/api/ingest`, { data: { agent, name: agent === 'codex' ? 'Codex' : 'Claude Code', events } });
    assert.equal(response.status(), 200);
  };
  await postScene('codex', [
    { sid: 'scene-alpha-old', kind: 'turnStart', ts: Date.now() - 120000, cwd: 'C:\\Demo\\SceneAlpha', prompt: '【模拟】旧版本登录对话' },
    { sid: 'scene-alpha-old', kind: 'message', role: 'user', text: '【模拟】旧版本的用户指令' },
    { sid: 'scene-alpha-old', kind: 'message', role: 'assistant', text: '【模拟】旧版本的公开回复' },
    { sid: 'scene-alpha-old', kind: 'turnEnd', ts: Date.now() - 60000, reason: 'done' },
    { sid: 'scene-alpha', kind: 'turnStart', cwd: 'C:\\Demo\\SceneAlpha', prompt: '【模拟】当前登录任务' },
    ...Array.from({ length: 52 }, (_, i) => ({ sid: 'scene-alpha', kind: 'message', role: i % 2 ? 'assistant' : 'user', text: i === 20 ? '【模拟安全测试】<script>window.unwanted = true</script>' : `【模拟】历史消息 ${i}` })),
    { sid: 'scene-alpha', kind: 'message', role: 'user', text: '【模拟】请修复登录校验，保留空密码用例。\n这是完整用户指令，请不要删除原有测试。' },
    { sid: 'scene-alpha', kind: 'message', role: 'assistant', channel: 'commentary', text: '【模拟】正在检查登录文件与公开测试结果。' },
    { sid: 'scene-alpha', kind: 'message', role: 'assistant', channel: 'analysis', text: '不应出现的内部推理' },
    { sid: 'scene-alpha', kind: 'toolStart', toolId: 'scene-read', tool: 'Read', label: '读 login.js' },
  ]);
  await postScene('claude', [
    { sid: 'scene-beta', kind: 'turnStart', cwd: 'C:\\Demo\\SceneBeta', prompt: '【模拟】整理设计说明' },
    { sid: 'scene-beta', kind: 'message', role: 'user', text: '【模拟】请整理设计说明，说明与登录车间不同。' },
    { sid: 'scene-beta', kind: 'message', role: 'assistant', text: '【模拟】正在整理设计说明。' },
  ]);
  await page.locator('#sessions [data-sid="scene-alpha"]').waitFor();
  await page.locator('#sessions .group-head[data-project="SceneAlpha"]').click();
  const factory = page.locator('.factory-pill').filter({ hasText: 'SceneAlpha' });
  await factory.waitFor();
  await waitSceneLabel('.factory-pill', 'SceneAlpha');
  const factoryRect = await factory.boundingBox();
  await page.mouse.click(factoryRect.x + factoryRect.width / 2, factoryRect.y + factoryRect.height + 18);
  await waitText('#inspector-title', 'SceneAlpha');
  await waitText('#inspector-body', '完整用户指令');
  assert.equal(await page.locator('#inspector-session option').count(), 2);
  assert.equal(await page.locator('#inspector-body .chat-message').count(), 40);
  assert.doesNotMatch(await page.locator('#inspector-body').innerText(), /不应出现的内部推理/);
  assert.equal(await page.evaluate(() => window.unwanted), undefined);
  await page.locator('[data-history-older]').click();
  await waitText('#inspector-body', '历史消息 0');
  await page.locator('#inspector-body .chat-message').last().scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(screenshots, 'workshop-conversation.png') });
  await page.locator('#inspector-session').selectOption('scene-alpha-old');
  await waitText('#inspector-body', '旧版本的公开回复');
  await page.locator('#inspector-close').click();
  await page.locator('#filter button').click();
  await page.locator('#sessions .group-head[data-project="SceneBeta"]').click();
  await page.locator('.factory-pill').filter({ hasText: 'SceneBeta' }).click();
  await waitText('#inspector-body', '与登录车间不同');
  assert.doesNotMatch(await page.locator('#inspector-body').innerText(), /旧版本的公开回复/);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.querySelector('#inspector').hidden);
  await page.locator('#filter button').click();
  await page.locator('#agent-cards [data-agent="codex"]').click();
  await waitSceneLabel('.agent-pill', 'Codex');
  const codexActor = page.locator('.agent-pill').filter({ hasText: 'Codex' });
  const actorRect = await codexActor.boundingBox();
  await page.mouse.click(actorRect.x + actorRect.width / 2, actorRect.y + actorRect.height + 28);
  await waitText('#inspector-title', '当前任务与指令');
  await waitText('#inspector-body', '完整用户指令');
  assert.doesNotMatch(await page.locator('#inspector-session').innerText(), /旧版本登录对话/);
  await page.screenshot({ path: path.join(screenshots, 'agent-current-task.png') });
  await page.locator('#inspector-close').click();
  await page.locator('#agent-cards [data-agent="claude"]').click();
  await waitSceneLabel('.agent-pill', 'Claude Code');
  await page.locator('.agent-pill').filter({ hasText: 'Claude Code' }).click();
  await waitText('#inspector-body', '请整理设计说明');
  await postScene('claude', [{ sid: 'scene-beta', kind: 'turnEnd', reason: 'done' }]);
  await waitText('#inspector-body', '暂未记录正在执行的任务');
  await page.locator('[data-history-session="scene-beta"]').click();
  await waitText('#inspector-title', '历史对话');
  for (const [width, height] of [[1366, 768], [1024, 768], [800, 700]]) {
    await page.setViewportSize({ width, height });
    const bounds = await page.locator('#inspector').boundingBox();
    assert.ok(bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= width && bounds.y + bounds.height <= height);
    assert.equal(await page.locator('#inspector-body').evaluate((e) => e.scrollWidth <= e.clientWidth + 1), true);
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  const checkPanel = async (id) => {
    const panel = page.locator(`#${id}`), toggle = panel.locator(':scope > .panel-toggle');
    assert.equal(await toggle.count(), 1);
    const controls = await toggle.getAttribute('aria-controls');
    await toggle.click();
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(await page.locator(`#${controls}`).isVisible(), false);
    assert.equal(await page.locator(`#${controls}`).evaluate((e) => e.inert), true);
    const bounds = await panel.boundingBox(); assert.ok(bounds.height <= 40.5);
    await toggle.press('Enter');
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
    assert.equal(await page.locator(`#${controls}`).isVisible(), true);
  };
  await checkPanel('inspector');
  await page.locator('#toolbar [data-act="audio"]').click();
  assert.equal(await page.locator('#inspector').isVisible(), false, '声音设置不会被中央面板遮住');
  assert.equal(await page.locator('#audio-content').isVisible(), true);
  await page.locator('#audio-close').click();
  console.log('浏览器检查：车间实体点击、不同项目/会话历史、分页、Codex 实体点击、Claude 角色点击、结束降级、纯文本安全与中央面板尺寸通过');

  // 所有浮层可以独立收起，收起后的恢复按钮始终留在页面上。
  const basePanels = ['brand-panel', 'stats-panel', 'clock', 'left', 'toolbar-panel', 'minimap-panel'];
  for (const id of basePanels) await checkPanel(id);
  for (const id of basePanels) await page.locator(`#${id} > .panel-toggle`).click();
  await page.screenshot({ path: path.join(screenshots, 'collapsed-panels.png') });
  await page.reload();
  await page.locator('#toolbar-panel > .panel-toggle').waitFor();
  for (const id of basePanels) {
    assert.equal(await page.locator(`#${id} > .panel-toggle`).getAttribute('aria-expanded'), 'false');
    await page.locator(`#${id} > .panel-toggle`).click();
  }
  await page.locator('#toolbar [data-act="report"]').click();
  await waitText('#drawer-body', '按项目');
  await checkPanel('drawer');
  await page.locator('#drawer > .panel-toggle').click();
  await page.locator('#toolbar [data-act="report"]').click();
  assert.equal(await page.locator('#drawer > .panel-toggle').getAttribute('aria-expanded'), 'true');
  await page.locator('#drawer-close').click();
  await page.locator('#toolbar [data-act="replay"]').click();
  await page.locator('#replay').waitFor();
  await checkPanel('replay');
  await page.locator('#replay-stop').click();
  await page.locator('#toolbar [data-act="audio"]').click();
  await checkPanel('audio-panel');

  // 使用浏览器实际 Web Audio 图验证开关、独立通道和非零波形。
  const installAudioProbe = async () => page.evaluate(async () => {
    const { townAudio } = await import('/js/audio.js');
    window.audioPlayed = [];
    const play = townAudio.play.bind(townAudio);
    townAudio.play = (name, options) => { const result = play(name, options); if (result) window.audioPlayed.push(name); return result; };
  });
  const audioState = () => page.evaluate(async () => {
    const { townAudio } = await import('/js/audio.js');
    return { state: townAudio.ctx?.state || null, music: townAudio.musicState, nodes: townAudio.musicNodes.size, settings: townAudio.settings, played: window.audioPlayed || [], failure: townAudio.failureReason };
  });
  await installAudioProbe();
  await page.locator('#music-enabled').check();
  await page.waitForFunction(() => document.querySelector('#toolbar [data-act="music"]').textContent.includes('播放中'));
  assert.ok((await audioState()).nodes > 0);
  await page.locator('#sound-enabled').check();
  for (const [id, value] of [['music-volume', 12], ['sound-volume', 35]]) {
    await page.locator(`#${id}`).press('Home');
    for (let i = 0; i < value; i++) await page.locator(`#${id}`).press('ArrowRight');
  }
  const volumes = await audioState();
  assert.equal(volumes.settings.musicVolume, 0.12); assert.equal(volumes.settings.soundVolume, 0.35);
  await page.waitForTimeout(1400);
  await page.locator('#sound-preview').click();
  const waveform = await page.evaluate(async () => {
    const { townAudio } = await import('/js/audio.js');
    const analyzer = townAudio.ctx.createAnalyser(); analyzer.fftSize = 2048;
    townAudio.effects.connect(analyzer); // 只测提示音通道，不让音乐冒充完成提示音。
    const samples = new Float32Array(analyzer.fftSize);
    let peak = 0;
    for (let i = 0; i < 8; i++) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      analyzer.getFloatTimeDomainData(samples);
      for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
    }
    townAudio.effects.disconnect(analyzer); analyzer.disconnect();
    return peak;
  });
  assert.ok(waveform > 0.0001 && waveform < 1, `提示音波形必须非零且不削波：${waveform}`);
  await page.screenshot({ path: path.join(screenshots, 'audio-controls.png') });
  await page.locator('#audio-close').click();
  await page.reload();
  await page.locator('#toolbar [data-act="music"]').waitFor();
  const restored = await audioState();
  assert.equal(restored.state, null); assert.equal(restored.music, '待点击');
  assert.equal(restored.settings.musicVolume, 0.12); assert.equal(restored.settings.soundVolume, 0.35);
  await installAudioProbe();
  await page.locator('#toolbar [data-act="audio"]').click();
  await page.waitForFunction(() => document.querySelector('#toolbar [data-act="music"]').textContent.includes('播放中'));
  assert.deepEqual((await audioState()).played, [], '刷新后首个快照不补响历史完成事件');
  await page.locator('#music-enabled').uncheck();
  assert.equal((await audioState()).nodes, 0);
  await page.locator('#sound-preview').click();
  assert.deepEqual((await audioState()).played, ['done']);
  await page.waitForTimeout(1400);
  await send([{ sid: 'audio-complete', kind: 'turnStart', prompt: '【模拟】验证完成提示音' }, { sid: 'audio-complete', kind: 'turnEnd', reason: 'done' }]);
  await page.waitForTimeout(1400);
  assert.deepEqual((await audioState()).played, ['done', 'done'], '事件和后续快照合并为一次完成音');
  await send([{ sid: 'audio-complete', kind: 'turnStart', prompt: '【模拟】一分钟内的新轮次' }, { sid: 'audio-complete', kind: 'turnEnd', reason: 'done' }]);
  await page.waitForTimeout(1400);
  assert.deepEqual((await audioState()).played, ['done', 'done', 'done']);
  await send([{ sid: 'audio-interrupted', kind: 'turnStart', prompt: '【模拟】中断任务' }, { sid: 'audio-interrupted', kind: 'turnEnd', reason: 'interrupted' }]);
  await page.waitForTimeout(1400);
  assert.deepEqual((await audioState()).played, ['done', 'done', 'done', 'error']);
  await page.locator('#sound-enabled').uncheck();
  await send([{ sid: 'audio-muted', kind: 'turnStart', prompt: '【模拟】静音任务' }, { sid: 'audio-muted', kind: 'turnEnd', reason: 'done' }]);
  await page.waitForTimeout(1400);
  assert.deepEqual((await audioState()).played, ['done', 'done', 'done', 'error']);
  for (const [width, height] of [[1366, 768], [1024, 768], [800, 700]]) {
    await page.setViewportSize({ width, height });
    for (const id of ['toolbar-panel', 'stats-panel', 'left', 'audio-panel']) {
      const bounds = await page.locator(`#${id}`).boundingBox();
      assert.ok(bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= width + 1 && bounds.y + bounds.height <= height + 1, `${width} ${id} 面板边界`);
      const toggle = await page.locator(`#${id} > .panel-toggle`).boundingBox();
      assert.ok(toggle.x + toggle.width <= width && toggle.y + toggle.height <= height, `${id} 收起按钮应可见`);
    }
  }
  await page.locator('#audio-close').click();
  console.log('浏览器检查：十个浮层折叠/键盘恢复、刷新记忆、音乐开关与音量、实际提示音波形、逐轮完成去重、中断与静音、窄屏边界通过');
  assert.deepEqual(errors, []); assert.deepEqual(failed, []);
  console.log(process.env.AT_CENTRAL_ONLY ? '中央面板与声音/折叠专项回归通过；浏览器异常 0。' : '完整浏览器回归通过：任务与提醒、复盘、演示隔离、报表、派单、回放、昼夜、车间对话、角色任务、折叠与声音；浏览器异常 0。');
} catch (error) {
  if (process.env.AT_FAILURE_SCREENSHOT) await page?.screenshot({ path: process.env.AT_FAILURE_SCREENSHOT }).catch(() => {});
  throw error;
} finally {
  await browser?.close(); server.kill(); await stopped;
  await fs.rm(temp, { recursive: true, force: true });
}
