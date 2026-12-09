import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { Collaboration } from '../server/collaboration.js';
import { ConversationReader } from '../server/conversation.js';
import { Store } from '../server/store.js';

test('交接冻结公开上下文，重复发送只运行一次，同名目录不会共享记忆', { timeout: 5000 }, async (t) => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'town-collab-test-'));
  t.after(() => fs.rm(temp, { recursive: true, force: true }));
  const cwd = path.join(temp, 'team-a', 'project');
  const anotherCwd = path.join(temp, 'team-b', 'project');
  await Promise.all([fs.mkdir(cwd, { recursive: true }), fs.mkdir(anotherCwd, { recursive: true })]);
  const store = new Store();
  const event = (value, sid = 'source', dir = cwd) => store.apply({ sid, cwd: dir, agent: 'codex', ...value });
  event({ kind: 'turnStart', prompt: 'SOURCE_GOAL' });
  event({ kind: 'message', role: 'user', text: 'PUBLIC_CONTEXT' });
  event({ kind: 'message', role: 'assistant', channel: 'analysis', text: 'INTERNAL_ANALYSIS' });
  event({ kind: 'meta' }, 'other', anotherCwd);

  const file = path.join(temp, 'collaboration.json');
  const calls = [];
  let complete;
  const done = new Promise((resolve) => {
    complete = resolve;
  });
  const a = new Collaboration({
    getStore: () => store, conversations: new ConversationReader(), file,
    capabilities: () => ({ claude: { installed: true }, codex: { installed: true } }),
    runner: async (job) => { calls.push(job); return { text: 'REVIEW_RESULT' }; },
    onChange: () => { if (a.data.handoffs.some((item) => item.status === 'answered')) complete(); },
  });
  await a.updateMemory({ sid: 'source', memory: 'FIRST_MEMORY', revision: 0 });
  const draft = await a.prepare({ sid: 'source', target: 'claude', instruction: '评审', includeRecent: true });
  assert.match(draft.prompt, /PUBLIC_CONTEXT/);
  assert.doesNotMatch(draft.prompt, /INTERNAL_ANALYSIS/);
  await a.updateMemory({ sid: 'source', memory: 'NEXT_MEMORY', revision: 1 });
  await assert.rejects(() => a.updateMemory({ sid: 'source', memory: 'STALE_MEMORY', revision: 1 }), { status: 409 });
  const results = await Promise.all([a.send(draft.id), a.send(draft.id)]);
  assert.equal(results[0].id, results[1].id);
  await done;
  assert.equal(calls.length, 1);
  assert.equal(calls[0].prompt, draft.prompt);
  assert.match(calls[0].prompt, /FIRST_MEMORY/);
  assert.doesNotMatch(calls[0].prompt, /NEXT_MEMORY/);

  const next = await a.prepare({ sid: 'source', target: 'codex', instruction: '复核', includeRecent: false, parentId: draft.id });
  assert.equal(next.sourceAgent, 'claude');
  assert.match(next.prompt, /REVIEW_RESULT/);
  assert.match(next.prompt, /NEXT_MEMORY/);
  assert.doesNotMatch(next.prompt, /PUBLIC_CONTEXT|SOURCE_GOAL/);
  await assert.rejects(() => a.prepare({ sid: 'other', target: 'codex', instruction: '复核', parentId: draft.id }), { status: 400 });
  assert.equal((await a.view('other')).project.memory, '');
  assert.deepEqual((await a.view('other')).handoffs, []);
  const restored = new Collaboration({ getStore: () => store, conversations: new ConversationReader(), file });
  const view = await restored.view('source');
  assert.equal(view.project.memory, 'NEXT_MEMORY');
  assert.equal(view.handoffs.find((item) => item.id === draft.id).answer, 'REVIEW_RESULT');
});

test('重新演示取消在途交接，并且不调用真实执行器', { timeout: 5000 }, async () => {
  const store = new Store();
  store.apply({ sid: 'source', agent: 'demo', cwd: '/demo/project', kind: 'turnStart', prompt: '模拟任务' });
  const a = new Collaboration({
    getStore: () => store, demo: true, conversations: new ConversationReader(),
    runner: () => assert.fail('演示不得运行真实 CLI'),
  });
  const draft = await a.prepare({ sid: 'source', target: 'codex', instruction: '模拟评审' });
  const started = new Promise((resolve) => store.listeners.add(resolve));
  store.live = true;
  await a.send(draft.id);
  await started;
  await a.reset();
  assert.deepEqual((await a.view('source')).handoffs, []);
  assert.equal((await a.view('source')).project.revision, 0);
  await assert.rejects(() => a.send(draft.id), { status: 404 });
});
