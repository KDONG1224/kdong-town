import test from 'node:test';
import assert from 'node:assert/strict';
import { AlertCooldown, alerts } from '../public/js/alerts.js';
import { stateInfo, toolAction, currentAction, matchesError } from '../public/js/task.js';
import { Hud } from '../public/js/hud.js';

test('工具动作只在有明确测试证据时标为测试', () => {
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

test('无数据、未知状态、HTML 输入均能安全展示', () => {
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

test('错误定位同时核对序号、时间与工具，过期记录不替换成最近错误', () => {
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
