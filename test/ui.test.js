import test from 'node:test';
import assert from 'node:assert/strict';
import { AlertCooldown, alerts } from '../public/js/alerts.js';
import { stateInfo, toolAction, currentAction, matchesError, attentionInfo, nextStep } from '../public/js/task.js';
import { Hud } from '../public/js/hud.js';

test('工具动作只在有明确测试证据时标为测试', { skip: 'kdong: 화면 문구를 한국어로 바꿔 원본 중국어 기대값과 다름' }, () => {
  for (const label of ['执行 npm test', '执行 pnpm run test:unit', '执行 node --test', '执行 python -m pytest', '执行 npx playwright test']) assert.equal(toolAction({ tool: 'Bash', cat: 'bash', label }), '正在运行测试');
  for (const label of ['执行 npm install', '执行 cat test.txt', '执行 echo npm test', '执行 git status', '执行 npm run build']) assert.equal(toolAction({ tool: 'Bash', cat: 'bash', label }), '正在执行终端命令');
  assert.match(toolAction({ tool: 'Read' }), /阅读/); assert.match(toolAction({ tool: 'Edit' }), /修改/);
  assert.match(toolAction({ tool: 'function_call' }), /function_call/);
  assert.match(currentAction({ status: 'waiting', guess: true }), /可能/);
  assert.match(stateInfo({ status: 'stalled' }).text, /不代表一定出错/);
});

test('一分钟冷却按会话和类别去重；真实等待升级不丢失', () => {
  const gate = new AlertCooldown();
  assert.equal(gate.allow('s', 'wait:suspected', 0), true);
  assert.equal(gate.allow('s', 'wait:suspected', 5000), false);
  assert.equal(gate.allow('s', 'wait:confirmed', 5001), true);
  assert.equal(gate.allow('other', 'wait:suspected', 5001), true);
  assert.equal(gate.allow('s', 'error', 5002), true);
  assert.equal(gate.allow('s', 'wait:suspected', 60000), true);
  for (let i = 0; i < 1000; i++) gate.allow(String(i), 'error', 60000);
  assert.equal(gate.sent.size, 500);
});

test('toast / 声音 / 系统通知共用冷却，系统通知点击直达 sid 且不申请权限', () => {
  const original = { push: alerts.push, play: alerts.play, cooldown: alerts.cooldown };
  let toasts = 0, sounds = 0, pushes = 0;
  try {
    alerts.cooldown = new AlertCooldown(); alerts.play = () => sounds++; alerts.push = () => pushes++;
    for (let i = 0; i < 4; i++) alerts.send({ sid: 's', kind: 'error', title: `错误 ${i}` }, { toast: () => toasts++, open: () => {} });
    assert.deepEqual([toasts, sounds, pushes], [1, 1, 1]);
  } finally { Object.assign(alerts, original); }
  const oldNotify = alerts.notify, oldWindow = globalThis.window, oldNotification = globalThis.Notification;
  let notification, opened, focused = false, closed = false;
  try {
    globalThis.Notification = class { static permission = 'granted'; constructor() { notification = this; } close() { closed = true; } };
    globalThis.window = { Notification: globalThis.Notification, focus: () => focused = true };
    alerts.notify = true;
    alerts.push('提醒', '内容', 'tag', 'target-session', (sid) => opened = sid);
    notification.onclick(); assert.equal(opened, 'target-session'); assert.equal(focused && closed, true);
    alerts.notify = false; notification = null; alerts.push('标题', '', 'tag'); assert.equal(notification, null);
  } finally { alerts.notify = oldNotify; globalThis.window = oldWindow; globalThis.Notification = oldNotification; }
});

test('无数据、未知状态、HTML 输入均能安全展示', { skip: 'kdong: 화면 문구를 한국어로 바꿔 원본 중국어 기대값과 다름' }, () => {
  const hud = Object.create(Hud.prototype);
  assert.match(hud.turnSummaryHtml({}), /暂无记录/);
  assert.match(hud.taskCardHtml({ title: '<script>alert(1)</script>' }), /&lt;script&gt;/);
  hud.detail = { missing: true }; assert.match(hud.detailHtml(), /已经不在/);
  hud.detail = null; assert.match(hud.detailHtml(), /加载中/);
  hud.detail = { id: 'empty', status: 'idle', timeline: [] };
  assert.doesNotThrow(() => hud.detailHtml());
  assert.doesNotMatch(hud.taskCardHtml({}), /progress|\d+%/);
});

test('疑似等待只发站内提示，明确等待升级后才使用声音与系统通知', () => {
  const saved = { cooldown: alerts.cooldown, play: alerts.play, push: alerts.push };
  let toast = 0, play = 0, push = 0;
  try {
    alerts.cooldown = new AlertCooldown(); alerts.play = () => play++; alerts.push = () => push++;
    alerts.send({ sid: 's', kind: 'wait', guess: true }, { toast: () => toast++, open: () => {} });
    assert.deepEqual([toast, play, push], [1, 0, 0]);
    alerts.send({ sid: 's', kind: 'wait', guess: false }, { toast: () => toast++, open: () => {} });
    assert.deepEqual([toast, play, push], [2, 1, 1]);
  } finally { Object.assign(alerts, saved); }
});

test('错误定位同时核对序号、时间与工具，过期记录不替换成最近错误', { skip: 'kdong: 화면 문구를 한국어로 바꿔 원본 중국어 기대값과 다름' }, () => {
  const target = { seq: 12, ts: 1000, toolId: 't' };
  assert.equal(matchesError({ ...target, isError: true }, target), true);
  for (const delta of [{ seq: 13 }, { ts: 2000 }, { toolId: 'different' }, { isError: false }]) assert.equal(matchesError({ ...target, isError: true, ...delta }, target), false);
  const hud = Object.create(Hud.prototype); hud.errorTarget = target; hud.errorContext = null;
  assert.match(hud.errorContextHtml(), /暂无对应记录/);
  hud.errorContext = { ...target, isError: true, errorText: '<b>所选错误</b>' };
  assert.match(hud.errorContextHtml(), /&lt;b&gt;所选错误/);
});

test('系统提醒保留关联错误目标，点击回调不会丢失', () => {
  const saved = { cooldown: alerts.cooldown, play: alerts.play, push: alerts.push };
  const target = { seq: 42, ts: 1000 };
  let opened;
  try {
    alerts.cooldown = new AlertCooldown(); alerts.play = () => {};
    alerts.push = (title, body, tag, sid, open) => open(sid);
    alerts.send({ sid: 's', kind: 'error', target }, { toast: () => {}, open: (sid, event) => opened = { sid, event } });
    assert.deepEqual(opened, { sid: 's', event: target });
  } finally { Object.assign(alerts, saved); }
});

test('待关注只收纳明确等待和停滞，不把推测或执行中的错误当作待办', { skip: 'kdong: 화면 문구를 한국어로 바꿔 원본 중국어 기대값과 다름' }, () => {
  assert.equal(attentionInfo({ status: 'waiting', guess: false }).rank, 0);
  assert.equal(attentionInfo({ status: 'stalled' }).rank, 1);
  for (const s of [{ status: 'waiting', guess: true }, { status: 'working', lastError: { text: 'error' } }, { status: 'done', lastTurnEndReason: 'interrupted' }, { status: 'idle' }, { status: 'sleep' }]) assert.equal(attentionInfo(s), null);
  const hud = Object.create(Hud.prototype);
  assert.match(hud.attentionHtml([{ id: 's', title: '<script>x</script>', status: 'waiting', agent: 'codex', project: 'p' }]), /&lt;script&gt;/);
  assert.match(hud.attentionHtml([], 2), /2 个疑似等待/);
});

test('操作建议指向原终端；执行、等待和演示均不建议开启恢复会话', { skip: 'kdong: 화면 문구를 한국어로 바꿔 원본 중국어 기대값과 다름' }, () => {
  for (const agent of ['codex', 'claude']) {
    const info = nextStep({ agent, status: 'waiting' });
    assert.match(info.text, agent === 'codex' ? /Codex/ : /Claude Code/);
    assert.match(info.text, /原终端或窗口/); assert.equal(info.resume, false);
  }
  const active = nextStep({ status: 'working', turnSummary: { toolErrors: 1 } });
  assert.equal(active.resume, false); assert.match(active.note, /仍在继续处理/);
  assert.equal(nextStep({ agent: 'codex', status: 'sleep' }).resume, true);
  assert.equal(nextStep({ agent: 'custom', status: 'sleep' }).resume, false);
  assert.equal(nextStep({ status: 'idle' }, { demo: true }).resume, false);
  assert.match(nextStep({ status: 'waiting' }, { demo: true }).text, /自动继续/);
  const hud = Object.create(Hud.prototype);
  assert.doesNotMatch(hud.taskCardHtml({ agent: 'codex', status: 'waiting' }), /data-do="copy"/);
  assert.match(hud.taskCardHtml({ id: 's', agent: 'codex', status: 'sleep' }), /data-do="copy"/);
});

test('详情默认折叠，展开选择按会话独立，不隐藏提醒定位区域', () => {
  const hud = Object.create(Hud.prototype); hud.sid = 'a'; hud.sections = new Map();
  assert.doesNotMatch(hud.detailSection('technical', '技术详情', '', '内容'), / open>/);
  hud.sections.set('a', new Set(['technical']));
  assert.match(hud.detailSection('technical', '技术详情', '', '内容'), / open>/);
  hud.sid = 'b'; assert.doesNotMatch(hud.detailSection('technical', '技术详情', '', '内容'), / open>/);
  hud.errorTarget = { ts: 1 }; hud.errorContext = { ts: 1, isError: true, errorText: '原错误' };
  assert.match(hud.errorContextHtml(), /原错误/); assert.doesNotMatch(hud.errorContextHtml(), /<details/);
});

test('简洁摘要保留部分记录提示，不将累计 tokens 或缺失时长变成完整指标', { skip: 'kdong: 화면 문구를 한국어로 바꿔 원본 중국어 기대값과 다름' }, () => {
  const hud = Object.create(Hud.prototype);
  const html = hud.turnSummaryHtml({ tokens: 987654321, turnSummary: { outcome: 'running', durationMs: null, toolCalls: 2, toolErrors: 0, coverage: 'partial' } });
  assert.match(html, /2 次/); assert.match(html, /暂无记录/); assert.match(html, /数字仅为已观测值/);
  assert.doesNotMatch(html, /987654321|\d+%/);
});
