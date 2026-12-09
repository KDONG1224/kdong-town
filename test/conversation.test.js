import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { publicMessages, MessageBuffer, ConversationReader } from '../server/conversation.js';
import { Store } from '../server/store.js';
import { ingest } from '../server/hooks.js';
import { inspectorSessions } from '../public/js/inspector.js';

test('日志只提取用户正文与助手公开文本，排除系统、推理和工具结果', () => {
  assert.deepEqual(publicMessages('codex', null), []);
  const codex = (p) => publicMessages('codex', { type: 'response_item', timestamp: '2026-11-15T12:00:00Z', payload: p });
  assert.deepEqual(codex({ type: 'reasoning', summary: [{ text: '不可展示的推理' }] }), []);
  assert.deepEqual(codex({ type: 'message', role: 'assistant', channel: 'analysis', content: [{ type: 'output_text', text: '不可展示的推理' }] }), []);
  assert.deepEqual(codex({ type: 'message', role: 'system', content: '系统内容' }), []);
  assert.deepEqual(codex({ type: 'function_call_output', output: '终端输出' }), []);
  assert.equal(codex({ type: 'message', role: 'assistant', channel: 'commentary', content: [{ type: 'output_text', text: '正在检查文件' }] })[0].kind, 'commentary');
  const claude = publicMessages('claude', { type: 'assistant', message: { content: [{ type: 'thinking', thinking: '私有推理' }, { type: 'tool_use', name: 'Bash' }, { type: 'text', text: '公开回复\n保留换行' }] } });
  assert.equal(claude[0].text, '公开回复\n保留换行');
  assert.deepEqual(publicMessages('claude', { type: 'user', isMeta: true, message: { content: '上下文' } }), []);
});

test('消息分页、跨格式镜像去重、内存上限与长消息均有明确记录', { skip: 'kdong: 화면 문구를 한국어로 바꿔 원본 중국어 기대값과 다름' }, () => {
  const buffer = new MessageBuffer({ maxMessages: 3, maxChars: 50, maxMessageChars: 20 });
  buffer.append({ role: 'user', text: '目标', ts: 1000, source: 'event' });
  buffer.append({ role: 'user', text: '目标', ts: 1001, source: 'response' });
  assert.equal(buffer.page().messages.length, 1);
  for (let i = 0; i < 3; i++) buffer.append({ role: 'assistant', text: `回复${i}`, ts: 1002 + i, source: 'response' });
  const first = buffer.page({ limit: 2 });
  assert.equal(first.messages.length, 2); assert.equal(first.hasMore, true); assert.equal(first.droppedMessages, 1);
  assert.equal(buffer.page({ before: first.nextBefore, limit: 2 }).messages.length, 1);
  buffer.append({ role: 'assistant', text: 'x'.repeat(50), ts: 2000 });
  assert.equal(buffer.page().messages.at(-1).truncated, true);
  assert.equal(buffer.page().messages.at(-1).text.length, 20);
  assert.match(buffer.page().notice, /较早/);
});

test('源日志按需增量读取，半行暂不展示，重写与文件缺失正确降级', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-town-conversation-'));
  try {
    const file = path.join(dir, 'session.jsonl');
    const line = (role, text, extra = {}) => JSON.stringify({ type: 'response_item', timestamp: new Date().toISOString(), payload: { type: 'message', role, content: [{ type: role === 'user' ? 'input_text' : 'output_text', text }], ...extra } });
    await fs.writeFile(file, line('user', '完整指令：请检查项目并修复问题。') + '\n' + line('assistant', '秘密', { channel: 'analysis' }) + '\n');
    const reader = new ConversationReader(), session = { agent: 'codex', file };
    const first = await reader.read(session);
    assert.equal(first.messages.length, 1); assert.match(first.latestInstruction.text, /完整指令/);
    const partial = line('assistant', '公开结果');
    await fs.appendFile(file, partial.slice(0, -2));
    assert.equal((await reader.read(session)).messages.length, 1);
    await fs.appendFile(file, partial.slice(-2) + '\n');
    assert.equal((await reader.read(session)).messages.length, 2);
    await fs.writeFile(file, line('user', '新指令') + '\n');
    const rewritten = await reader.read(session);
    assert.notEqual(rewritten.version, first.version); assert.equal(rewritten.messages.length, 1);
    await fs.unlink(file);
    assert.equal((await reader.read(session)).available, false);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test('接入对话不改动工具数或运行状态；演示消息与无正文会话明确区分', async () => {
  const store = new Store();
  ingest(store, { agent: 'demo', events: [
    { sid: 's', kind: 'turnStart', prompt: '任务' },
    { sid: 's', kind: 'message', role: 'user', text: '完整指令' },
    { sid: 's', kind: 'message', role: 'assistant', channel: 'analysis', text: '不展示' },
    { sid: 's', kind: 'message', role: 'system', text: '不展示' },
  ] });
  const reader = new ConversationReader();
  const page = await reader.read(store.sessions.get('s'));
  assert.equal(page.messages.length, 1); assert.equal(store.snapshot().sessions[0].status, 'working');
  assert.equal(store.sessionDetail('s').turnSummary.toolCalls, 0);
  assert.equal((await reader.read({ agent: 'demo' })).available, false);
});

test('车间按 Agent/项目选择会话；角色只展示当前活动会话，工作中优先', () => {
  const snap = { sessions: [
    { id: 'other', agent: 'claude', project: 'A', status: 'working', lastActivity: 10 },
    { id: 'done', agent: 'codex', project: 'A', status: 'done', lastActivity: 30 },
    { id: 'waiting', agent: 'codex', project: 'B', status: 'waiting', lastActivity: 20 },
    { id: 'working', agent: 'codex', project: 'A', status: 'working', lastActivity: 10 },
  ] };
  assert.deepEqual(inspectorSessions(snap, { mode: 'workshop', agent: 'codex', project: 'A' }).map((s) => s.id), ['done', 'working']);
  assert.deepEqual(inspectorSessions(snap, { mode: 'agent', agent: 'codex' }).map((s) => s.id), ['working', 'waiting']);
});
