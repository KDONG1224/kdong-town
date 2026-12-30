import test from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../server/store.js';
import { ingest, applyHook } from '../server/hooks.js';
import { CodexSource } from '../server/codex.js';
import { ClaudeSource } from '../server/claude.js';

function fixture(start = Date.now() - 10000) {
  const store = new Store();
  const ev = (kind, offset = 0, fields = {}) => store.apply({ agent: 'demo', sid: 's', kind, ts: start + offset, ...fields });
  const summary = () => store.sessionDetail('s').turnSummary;
  return { store, ev, summary, start };
}

test('本轮统计与会话 / 项目累计分离，重复交付不增加调用和错误', () => {
  const { store, ev, summary, start } = fixture();
  ev('turnStart', 0, { prompt: '第一轮' });
  ev('toolStart', 100, { toolId: 'a', tool: 'Read', cat: 'read' });
  ev('toolEnd', 200, { toolId: 'a' });
  ev('tokens', 250, { input: 400, output: 100 });
  ev('turnEnd', 300, { reason: 'done' });
  ev('turnStart', 400, { prompt: '第二轮' });
  for (let i = 0; i < 2; i++) ev('toolStart', 500, { toolId: 'b', tool: 'Bash', label: '执行 npm test', cat: 'bash' });
  for (let i = 0; i < 2; i++) ev('toolEnd', 700, { toolId: 'b', isError: true, errorText: 'test failed' });
  ev('turnEnd', 900, { reason: 'done' });
  const r = summary();
  assert.equal(r.prompt, '第二轮'); assert.equal(r.toolCalls, 1); assert.equal(r.toolErrors, 1);
  assert.equal(r.startedAt, start + 400); assert.equal(r.durationMs, 500);
  assert.equal(r.outcome, 'ended'); assert.equal(r.coverage, 'observed');
  assert.equal(r.confirmation, 'review'); assert.equal(r.tokens, undefined);
  assert.equal(store.sessionDetail('s').tokens, 500);
  assert.equal(store.sessionDetail('s').today.tools, 2);
  ev('sessionEnd', 950); assert.equal(summary().outcome, 'ended');
});

test('缺失边界、异常退出和缺失工具结果保守降级', () => {
  const { ev, summary } = fixture();
  ev('toolStart', 0, { tool: 'Read', toolId: 'a' });
  ev('sessionEnd', 100);
  const r = summary();
  assert.equal(r.startedAt, null); assert.equal(r.durationMs, null);
  assert.equal(r.outcome, 'exited'); assert.equal(r.interrupted, null);
  assert.equal(r.coverage, 'partial'); assert.equal(r.pendingTools, 1);
  const f = fixture(); f.ev('turnEnd', 20, { reason: 'done' });
  assert.equal(f.summary().coverage, 'partial'); assert.equal(f.summary().durationMs, null);
});

test('中断与异常结束不会被当作成功，运行错误独立于工具错误', () => {
  for (const reason of ['interrupted', 'error']) {
    const { ev, summary, store } = fixture();
    ev('turnStart'); ev('error', 20, { text: 'API 断连' }); ev('turnEnd', 100, { reason });
    assert.equal(summary().outcome, reason); assert.equal(summary().runtimeErrors, 1);
    assert.equal(summary().toolErrors, 0); assert.notEqual(store.snapshot().sessions[0].reason, '刚完成');
  }
});

test('等待有事实与推测之分，长时间无活动不伪造结束', () => {
  const { store, ev, summary, start } = fixture(Date.now() - 100000);
  ev('turnStart'); ev('toolStart', 10, { toolId: 'a', tool: 'Read', cat: 'read', label: '读 app.js' });
  const s = store.sessions.get('s');
  assert.equal(store.status(s, start + 9000).guess, true);
  ev('wait', 9010, { reason: '请确认读取' });
  assert.equal(store.status(s, start + 10000).guess, undefined);
  assert.equal(summary().confirmation, 'required');
  ev('resume', 10010);
  assert.equal(store.status(s, start + 700000).status, 'stalled');
  assert.equal(store.status(s, start + 3 * 3600e3).status, 'stalled');
  assert.equal(summary().endedAt, null); assert.equal(summary().durationMs, null);
  ev('sessionEnd', 1000000); assert.equal(store.status(s).status, 'sleep');
});

test('独立等待事件、问询工具和 hooks 都是明确等待；恢复后清除', () => {
  const { store, ev } = fixture();
  ev('wait', 0, { reason: '确认' }); assert.equal(store.snapshot().sessions[0].status, 'waiting');
  ev('resume', 10); ev('toolStart', 20, { tool: 'AskUserQuestion', toolId: 'q' });
  assert.equal(store.snapshot().sessions[0].guess, false);
  ev('toolEnd', 30, { toolId: 'q' });
  applyHook(store, 'demo', { session_id: 's', hook_event_name: 'PermissionRequest', tool_name: 'Bash' });
  assert.equal(store.snapshot().sessions[0].status, 'waiting');
  ev('sessionEnd', 50); assert.equal(store.snapshot().sessions[0].status, 'sleep');
});

test('时间线裁剪不影响本轮统计，重启无日志时不恢复编造的摘要', () => {
  const { store, ev, summary } = fixture();
  ev('turnStart');
  for (let i = 0; i < 150; i++) {
    ev('toolStart', i * 10 + 1, { toolId: `t${i}`, tool: 'Read' });
    ev('toolEnd', i * 10 + 2, { toolId: `t${i}` });
  }
  ev('turnEnd', 2000, { reason: 'done' });
  store.ring = [];
  assert.equal(summary().toolCalls, 150); assert.equal(summary().recentTools.length, 6);
  const restarted = new Store(); restarted.apply({ sid: 's', agent: 'demo', kind: 'meta', title: '旧会话' });
  assert.equal(restarted.sessionDetail('s').turnSummary, null);
  assert.equal(restarted.sessionDetail('missing'), null);
});

test('上一轮子代理的迟到结果不污染本轮，空 prompt 不复用上轮指令', () => {
  const { ev, summary } = fixture();
  ev('turnStart', 0, { prompt: '旧任务' });
  ev('toolStart', 10, { tool: 'Read', toolId: 'sub', sub: true });
  ev('turnEnd', 20, { reason: 'done' });
  ev('turnStart', 30);
  ev('toolEnd', 40, { toolId: 'sub', isError: true });
  assert.equal(summary().toolErrors, 0); assert.equal(summary().prompt, '');
  ev('meta', 50, { prompt: '新任务' }); assert.equal(summary().prompt, '新任务');
});

test('真实适配器格式夹具：Codex + Claude 日志经 Store 生成摘要', () => {
  for (const agent of ['codex', 'claude']) {
    const store = new Store(), ts = Date.now() - 2000;
    if (agent === 'codex') {
      const src = new CodexSource(store, {}), ctx = { sid: 's', lastTs: ts, titled: true };
      const rec = (type, payload, offset) => src.handle(ctx, { type, payload, timestamp: new Date(ts + offset).toISOString() });
      rec('event_msg', { type: 'task_started' }, 0);
      rec('event_msg', { type: 'user_message', message: '跑测试' }, 10);
      rec('response_item', { type: 'function_call', name: 'exec_command', call_id: 'a', arguments: '{"cmd":"npm test"}' }, 20);
      rec('response_item', { type: 'function_call_output', call_id: 'a', output: 'Process exited with code 1' }, 30);
      rec('event_msg', { type: 'task_complete' }, 40);
    } else {
      const src = new ClaudeSource(store, {}), ctx = { sid: 's', sub: false, seenMsg: new Set(), lastTs: ts };
      const rec = (o, offset) => src.handle(ctx, { ...o, timestamp: new Date(ts + offset).toISOString() });
      rec({ type: 'user', message: { content: '跑测试' } }, 0);
      rec({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'a', name: 'Bash', input: { command: 'npm test' } }] } }, 20);
      rec({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'a', is_error: true, content: 'test failed' }] } }, 30);
      rec({ type: 'assistant', message: { content: [], stop_reason: 'end_turn' } }, 40);
    }
    const r = store.sessionDetail('s').turnSummary;
    assert.equal(r.prompt, '跑测试'); assert.equal(r.toolCalls, 1); assert.equal(r.toolErrors, 1);
    assert.equal(r.durationMs, 40); assert.equal(r.outcome, 'ended');
  }
});

test('ingest 事件流程复用原接口归一化', () => {
  const store = new Store(), ts = Date.now() - 200;
  assert.equal(ingest(store, { agent: 'demo', events: [
    { sid: 'x', kind: 'turnStart', ts, prompt: '读文件' },
    { sid: 'x', kind: 'toolStart', ts: ts + 10, tool: 'Read', toolId: 'r' },
    { sid: 'x', kind: 'toolEnd', ts: ts + 50, toolId: 'r' },
    { sid: 'x', kind: 'turnEnd', ts: ts + 100 },
  ] }), 4);
  assert.equal(store.sessionDetail('x').turnSummary.toolCalls, 1);
});

test('한도 소진 등 치명 에러는 열린 턴을 비정상 종료로 닫는다 (유령 진행중 방지)', () => {
  const now = Date.now();
  const { store, ev } = fixture(now);
  ev('turnStart', 0, { prompt: '고척 아이파크 질문' });
  // 치명 에러 전: working
  assert.equal(store.status(store.session('s', 'demo'), now + 100).status, 'working');
  ev('error', 200, { text: "You've hit your individual spend limit. Your Fable limit resets Jan 2, 2027" });
  const st = store.status(store.session('s', 'demo'), now + 300);
  assert.equal(st.status, 'done');       // working 아님 → 비정상 종료로 닫힘
  assert.equal(st.reason, '이번 턴 비정상 종료');
  // 일반(치명 아님) 에러는 턴 유지
  const b = fixture(now);
  b.ev('turnStart', 0, { prompt: 'x' });
  b.ev('error', 100, { text: 'test failed' });
  assert.equal(b.store.status(b.store.session('s', 'demo'), now + 200).status, 'working');
});
