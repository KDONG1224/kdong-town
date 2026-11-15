import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import http from 'node:http';

test('独立 HTTP 服务：空数据、ingest、SSE、摘要、报表、回放数据及本机权限', async (t) => {
  const home = await mkdtemp(path.join(os.tmpdir(), 'agent-town-test-'));
  const socket = net.createServer();
  await new Promise((resolve) => socket.listen(0, '127.0.0.1', resolve));
  const port = socket.address().port;
  await new Promise((resolve) => socket.close(resolve));
  const child = spawn(process.execPath, ['server/index.js'], {
    cwd: new URL('..', import.meta.url), env: { ...process.env, PORT: String(port), HOME: home, USERPROFILE: home }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
  const stopped = new Promise((resolve) => child.once('exit', resolve));
  t.after(async () => { child.kill(); await stopped; await rm(home, { recursive: true, force: true }); });
  let output = '';
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`server timeout: ${output}`)), 15000);
    child.stdout.on('data', (chunk) => { output += chunk; if (output.includes(`http://localhost:${port}`)) { clearTimeout(timer); resolve(); } });
    child.stderr.on('data', (chunk) => output += chunk);
    child.once('error', reject);
  });
  const base = `http://127.0.0.1:${port}`;
  const get = async (p) => (await fetch(base + p)).json();
  const post = (p, body, headers = {}) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  assert.deepEqual((await get('/api/state')).sessions, []);
  assert.equal((await fetch(base + '/api/session/missing')).status, 404);
  const ac = new AbortController();
  const stream = await fetch(base + '/api/stream', { signal: ac.signal });
  const reader = stream.body.getReader();
  assert.match(new TextDecoder().decode((await reader.read()).value), /event: state/);
  const ts = Date.now() - 5000;
  const events = [
    { sid: 'http-demo', kind: 'turnStart', ts, prompt: '修复示例登录错误' },
    { sid: 'http-demo', kind: 'toolStart', ts: ts + 100, tool: 'Bash', toolId: 'a', label: 'npm test' },
    { sid: 'http-demo', kind: 'toolEnd', ts: ts + 1000, toolId: 'a', isError: true, errorText: '模拟断言失败' },
    { sid: 'http-demo', kind: 'turnEnd', ts: ts + 3000, reason: 'done' },
  ];
  assert.equal((await (await post('/api/ingest', { agent: 'demo', events })).json()).accepted, 4);
  assert.match(new TextDecoder().decode((await reader.read()).value), /event: event/);
  ac.abort(); await reader.cancel().catch(() => {});
  const detail = await get('/api/session/http-demo');
  assert.equal(detail.turnSummary.durationMs, 3000); assert.equal(detail.turnSummary.toolErrors, 1);
  assert.equal(detail.turnSummary.outcome, 'ended'); assert.equal(detail.timeline.length, 4);
  assert.equal((await get('/api/events?sid=http-demo')).length, 4);
  assert.equal((await get('/api/report?days=7')).length, 7);
  assert.equal((await get('/api/report?days=7')).at(-1).total.tools, 1);
  assert.deepEqual(await get('/api/jobs'), []);
  for (const p of ['/', '/js/task.js', '/style.css', '/assets/props.glb', '/vendor/three/build/three.module.js']) assert.equal((await fetch(base + p)).status, 200);
  assert.equal((await post('/api/ingest', { agent: 'demo', events }, { Origin: 'https://outside.example' })).status, 403);
  const badHost = await new Promise((resolve, reject) => {
    http.get(base + '/api/state', { headers: { Host: 'outside.example' } }, (res) => { res.resume(); resolve(res.statusCode); }).on('error', reject);
  });
  assert.equal(badHost, 403);
  assert.equal((await post('/api/dispatch', { agent: 'other', cwd: home, prompt: 'test' })).status, 400);
  assert.equal((await post('/api/dispatch', { agent: 'codex', cwd: home, prompt: 'test' })).status, 400);
});
