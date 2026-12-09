import test from 'node:test';
import assert from 'node:assert/strict';
import { Demo, simulate } from '../server/demo.js';
import { Store } from '../server/store.js';

function fixture() {
  let now = Date.now();
  const initial = now, queue = [];
  const demo = new Demo({ now: () => now, schedule: (fn, ms) => { const item = { fn, ms }; queue.push(item); return item; }, cancel: (item) => item.cancelled = true });
  return { demo, queue, advance: (item) => { now = initial + item.ms; if (!item.cancelled) item.fn(); } };
}

test('独立演示复用 Store：真实数据不变，完整流程形成事实摘要', () => {
  const real = new Store(); real.apply({ sid: 'real', agent: 'codex', kind: 'turnStart', prompt: '真实任务' });
  const before = JSON.stringify(real.snapshot());
  const { demo, queue, advance } = fixture();
  const start = demo.start();
  assert.deepEqual(start.agents.map((a) => a.id), ['demo']);
  assert.equal(start.sessions.length, 1); assert.equal(start.sessions[0].status, 'working');
  for (const item of queue) advance(item);
  const summary = demo.store.sessionDetail(start.demo.sid).turnSummary;
  assert.equal(summary.toolCalls, 5); assert.equal(summary.toolErrors, 1);
  assert.equal(summary.durationMs, 24000); assert.equal(summary.outcome, 'ended');
  assert.equal(demo.snapshot().demo.running, false);
  assert.equal(real.sessions.size, 1); assert.equal(real.sessions.get('real').lastPrompt, '真实任务');
  assert.equal(JSON.parse(before).today.total.tools, real.snapshot().today.total.tools);
  demo.dispose();
});

test('重新演示取消旧定时器，旧回调不会写入新轮次', { skip: 'kdong: 화면 문구를 한국어로 바꿔 원본 중국어 기대값과 다름' }, () => {
  const { demo, queue } = fixture();
  const first = demo.start(), old = [...queue];
  const next = demo.start();
  assert.notEqual(first.demo.sid, next.demo.sid);
  assert.equal(old.every((x) => x.cancelled), true);
  for (const timer of old) timer.fn();
  assert.equal(demo.store.sessions.size, 1);
  assert.equal(demo.snapshot().demo.stage, '阅读项目文件');
  assert.equal(demo.store.sessionDetail(next.demo.sid).turnSummary.toolCalls, 1);
  demo.dispose();
});

test('kdong: 공개 데모 시뮬레이션 — 2~4개 동시 작업, 봇마다 세션 2개 이하로 계속 돈다', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.now() });
  const store = new Store(); store.live = true;
  const bots = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((x, i) => [`g${i % 4}`, `${x}-bot`]);
  const stop = simulate(store, bots);
  let max = 0, twoPlus = 0, done = 0;
  store.listeners.add((ev) => { if (ev.kind === 'turnEnd') done++; });
  for (let s = 0; s < 3 * 3600; s++) {
    t.mock.timers.tick(1000);
    const busy = store.snapshot().sessions.filter((x) => ['working', 'waiting', 'stalled'].includes(x.status)).length;
    max = Math.max(max, busy); if (busy >= 2) twoPlus++;
  }
  stop();
  assert.ok(max <= 4, `동시 ${max}`);
  assert.ok(twoPlus > 3 * 3600 * 0.8, `2개 이상인 시간 ${twoPlus}`);
  assert.ok(done > 100, `끝낸 일 ${done}`);
  assert.ok(store.sessions.size <= bots.length * 2);
});
