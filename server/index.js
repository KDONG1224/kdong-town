import zlib from 'node:zlib';
import { GROUPS } from './groups.js';
import { sendCommand, cancelCommand, queued, setOnQueue, resumeQueue, interrupt } from './command.js';
import { upload, serveFile as serveUpload, isOwner } from './files.js';
import { hiddenList, setHidden } from './hidden.js';
import { seenMap, setSeen } from './seen.js';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store } from './store.js';
import { Tailer } from './tail.js';
import { ClaudeSource } from './claude.js';
import { applyHook, ingest, AGENT_ID } from './hooks.js';
import { listSchedules } from './schedule.js';
import { publicKey, subscribe, watchPush, pushAll, deviceOf } from './push.js';
import { usage, watchUsage } from './usage.js';
import { mcpStatus } from './mcp.js';
import { configFiles, readConfig, writeConfig, restartBot, scheduleDetail } from './admin.js';
import { detectAgents, loadManualAgents, addAgent, removeAgent } from './agents.js';
import { getWeather } from './weather.js';
import { dispatch, listJobs } from './dispatch.js';
import { Demo } from './demo.js';
import { ConversationReader } from './conversation.js';
import { Collaboration, CollaborationError } from './collaboration.js';

const PORT = +(process.env.PORT || 4317);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'public');
const LOCAL_GROUPS = path.join(ROOT, 'local', 'groups.js');
const THREE = path.join(ROOT, 'node_modules', 'three');
const HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);
const ORIGINS = new Set([`http://localhost:${PORT}`, `http://127.0.0.1:${PORT}`]);
// kdong: tailscale serve 로 들어오는 이름 허용 (TOWN_HOSTS=내기기.tailnet.ts.net, 쉼표로 여러 개)
for (const h of (process.env.TOWN_HOSTS || '').split(',').filter(Boolean)) { HOSTS.add(h); ORIGINS.add(`https://${h}`); }

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.glb': 'model/gltf-binary', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.otf': 'font/otf', '.webp': 'image/webp', '.webmanifest': 'application/manifest+json' };

const store = new Store();
const demo = new Demo();
const conversations = new ConversationReader();
const tailer = new Tailer();
// 일志适配器：매개都实现 poll()，新增월种 agent 일志就在这里加월개
const sources = [new ClaudeSource(store, tailer)]; // kdong: Codex 안 씀
// kdong: 구역 = agent. 본부 + 4구역
for (const [id, g] of Object.entries(GROUPS)) store.agent(id, { name: g.name, color: g.color, log: true });
loadManualAgents(store); // 사용자手动추가过的 agent

const t0 = Date.now();
for (const s of sources) await s.poll();
store.live = true;
console.log(`[agent-town] 최근 31일 로그 읽기 완료: ${store.sessions.size} 개 세션, 소요  ${((Date.now() - t0) / 1000).toFixed(1)}s`);

let polling = false;
setInterval(async () => {
  if (polling) return;
  polling = true;
  try { for (const s of sources) await s.poll(); } catch (e) { console.error('[agent-town] 폴링 실패', e); }
  polling = false;
}, 1000);
setInterval(() => store.prune(), 10 * 60e3);

// SSE：이벤트即时推送，状态快照最多매초월회
const clients = new Map(); // response -> 是否为演示数据流
const collaboration = new Collaboration({ getStore: () => store, conversations, onChange: () => broadcast('collaboration', {}) });
const demoCollaboration = new Collaboration({ getStore: () => demo.store, conversations, demo: true, onChange: () => broadcast('collaboration', {}, true) });
store.listeners.add((ev) => broadcast('event', ev));
// kdong 12-22: 안전 필터에 걸린 지시는 그 봇 세션을 바로 중단(ESC). 알림은 watchPush 가 따로 보냄
store.listeners.add(async (ev) => { if (ev.kind === 'flag') console.log('[flag] 안전 필터 — 중단', ev.project, (await interrupt(ev.project)).ok); });
watchPush(store, conversations); // kdong: 폰 푸시
watchUsage(pushAll); // kdong: 한도 90% 경고
const isBusy = (proj) => store.snapshot().sessions.some((x) => x.project === proj && x.status === 'working');
resumeQueue(isBusy);
setOnQueue((project) => broadcast('command', { project })); // kdong: 채팅 대기 지시 갱신
demo.listeners.add((ev) => broadcast('event', ev, true));
const withSeen = (snap) => ({ ...snap, seen: seenMap() }); // kdong: 안 읽음 점을 기기 사이에 맞추려 읽음 기록을 상태에 실어 보낸다
setInterval(() => {
  if (!clients.size) return;
  broadcast('state', withSeen(store.snapshot()));
  if ([...clients.values()].some(Boolean)) broadcast('state', demo.snapshot(), true);
}, 1000);
setInterval(() => { for (const res of clients.keys()) res.write(': ping\n\n'); }, 20e3);
function broadcast(type, data, isDemo = false) {
  const msg = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const [res, mode] of clients) if (mode === isDemo) res.write(msg);
}

const json = (res, data, code = 200) => {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(data));
};

function readBody(req, limit = 1 << 20) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(new Error('too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch (e) { reject(e); }
    });
    req.on('error', reject);
  });
}

// kdong: 정적 파일 — ETag 로 안 바뀐 건 304, 글·모델은 brotli 압축(한 번 만들어 메모리에 둠).
// 폰에서 Tailscale 로 받으면 4MB 넘는 마을 모델이 매번 새로 내려와 로딩이 길었다.
const PACK = new Map(); // 파일 → { key, br }
const BR = { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9 } };
const SQUEEZE = /\.(js|css|json|html|glb|svg|otf|webmanifest)$/;
// 서버 켤 때 큰 파일은 미리 압축해 둔다(첫 접속이 압축을 기다리지 않게)
function warmPack() {
  const big = ['assets/district.glb', 'assets/props.glb', 'assets/factories.glb', 'assets/trees.glb', 'assets/town.json'].map((f) => path.join(PUBLIC, f));
  for (const f of big) fs.stat(f, (e, st) => { if (e) return; fs.readFile(f, (e2, buf) => { if (e2) return; zlib.brotliCompress(buf, BR, (e3, br) => { if (!e3) PACK.set(f, { key: `"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`, br }); }); }); });
}
// kdong 12-15: 앱 버전 = 화면 파일(html·js·css) 중 가장 최근 수정 시각. 파일만 바꿔도(서버 재시작 없이) 버전이 바뀐다
// ponytail: 요청마다 stat 몇십 개 — 5초 캐시로 충분
let verAt = 0, ver = '';
function appVersion() {
  if (Date.now() - verAt < 5000) return ver;
  let m = 0;
  for (const f of ['index.html', 'style.css', 'sw.js', ...fs.readdirSync(path.join(PUBLIC, 'js')).map((x) => `js/${x}`)]) {
    try { m = Math.max(m, fs.statSync(path.join(PUBLIC, f)).mtimeMs); } catch {}
  }
  verAt = Date.now(); ver = Math.floor(m).toString(36);
  return ver;
}
function serveFile(res, file, base, req) {
  const resolved = path.resolve(file);
  if (!resolved.startsWith(base + path.sep)) return json(res, { error: 'not found' }, 404);
  fs.stat(resolved, (err, st) => {
    if (err || !st.isFile()) return json(res, { error: 'not found' }, 404);
    const etag = `"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`;
    const head = { 'content-type': MIME[path.extname(resolved)] || 'application/octet-stream', 'cache-control': base === THREE ? 'max-age=86400' : 'no-cache', etag, vary: 'accept-encoding' };
    if (req?.headers['if-none-match'] === etag) { res.writeHead(304, head); return res.end(); }
    fs.readFile(resolved, (e2, buf) => {
      if (e2) return json(res, { error: 'not found' }, 404);
      if (SQUEEZE.test(resolved) && buf.length > 1024 && /\bbr\b/.test(req?.headers['accept-encoding'] || '')) {
        let c = PACK.get(resolved);
        if (!c || c.key !== etag) { c = { key: etag, br: zlib.brotliCompressSync(buf, BR) }; PACK.set(resolved, c); }
        res.writeHead(200, { ...head, 'content-encoding': 'br' }); return res.end(c.br);
      }
      res.writeHead(200, head); res.end(buf);
    });
  });
}

const server = http.createServer(async (req, res) => {
  // 只接受本机地址，挡住 DNS rebinding
  if (!HOSTS.has(req.headers.host)) return json(res, { error: 'bad host' }, 403);
  const url = new URL(req.url, `http://${req.headers.host}`);
  const p = url.pathname;
  const isDemo = url.searchParams.get('mode') === 'demo';
  const activeStore = isDemo ? demo.store : store;
  const activeCollaboration = isDemo ? demoCollaboration : collaboration;
  try {
    if (req.method === 'POST') {
      // hook 脚本不带 Origin；탐색器请求必须출처本页面
      const origin = req.headers.origin;
      if (origin && !ORIGINS.has(origin)) return json(res, { error: 'bad origin' }, 403);
      if (p === '/api/upload') { // kdong: 채팅 첨부(본문이 JSON 이 아니라 파일 그대로)
        if (!origin || !isOwner(req)) return json(res, { error: '첨부는 KDONG 계정의 Tailscale 접속에서만 됩니다' }, 403);
        const r = await upload(req); return json(res, r, r.status);
      }
      const body = await readBody(req);
      if (p === '/api/demo') {
        if (!['start', 'ensure'].includes(body.action)) return json(res, { error: '알 수 없는 데모 동작' }, 400);
        if (body.action === 'start' || !demo.sid) {
          const resetting = demoCollaboration.reset();
          const initial = demo.start();
          await resetting;
          return json(res, initial);
        }
        return json(res, demo.snapshot());
      }
      // 演示协作只访问隔离内存；不호출真实 CLI 或쓰기入真实공유 메모리。
      if (p.startsWith('/api/collaboration/')) {
        if (!body || typeof body !== 'object' || Array.isArray(body)) return json(res, { error: '유효하지 않은 협업 요청.' }, 400);
        if (p === '/api/collaboration/memory') return json(res, await activeCollaboration.updateMemory(body));
        if (p === '/api/collaboration/prepare') return json(res, await activeCollaboration.prepare(body));
        if (p === '/api/collaboration/send') return json(res, await activeCollaboration.send(body.id));
      }
      // 演示视图不允许向真实数据或真实 Agent 쓰기入；权限检查仍在원래入口실행。
      if (isDemo) return json(res, { error: '데모 모드는 실제 조작을 하지 않음, 먼저 데모 종료' }, 403);
      const hm = p.match(/^\/hook\/([^/]+)$/);
      if (hm && AGENT_ID.test(hm[1])) return json(res, { ok: applyHook(store, hm[1], body) });
      if (p === '/api/ingest') return json(res, { accepted: ingest(store, body) });
      if (p === '/api/agents' || p === '/api/agents/remove') {
        try { return json(res, p === '/api/agents' ? addAgent(store, body) : { ok: removeAgent(store, String(body.id || '')) }); } catch (e) { return json(res, { error: e.message }, 400); }
      }
      if (p === '/api/push/subscribe') { // kdong: 폰 푸시 구독
        if (!origin || !isOwner(req)) return json(res, { error: 'KDONG 계정의 Tailscale 접속에서만 됩니다' }, 403);
        const r = subscribe(body, await deviceOf(req)); return json(res, r, r.status);
      }
      if (p.startsWith('/api/admin/')) { // kdong: 설정 파일 저장·봇 재시작
        if (!origin || !isOwner(req)) return json(res, { error: 'KDONG 계정의 Tailscale 접속에서만 됩니다' }, 403);
        const r = p === '/api/admin/file' ? writeConfig(body) : p === '/api/admin/restart' ? restartBot(String(body.project || '')) : { status: 404, error: 'not found' };
        return json(res, r, r.status);
      }
      if (p === '/api/hidden' || p === '/api/command/cancel') { // kdong: 메시지 숨기기·대기 지시 취소
        if (!origin || !isOwner(req)) return json(res, { error: 'KDONG 계정의 Tailscale 접속에서만 됩니다' }, 403);
        const r = p === '/api/hidden' ? setHidden(body) : cancelCommand(body); return json(res, r, r.status);
      }
      if (p === '/api/seen') { // kdong: 봇 대화를 읽은 시각을 서버에 기록(기기 공용)
        if (!origin || !isOwner(req)) return json(res, { error: 'KDONG 계정의 Tailscale 접속에서만 됩니다' }, 403);
        const r = setSeen(body); return json(res, r, r.status);
      }
      if (p === '/api/command' && !origin) return json(res, { error: 'origin 필요' }, 403);
      if (p === '/api/command') { const r = await sendCommand(req, body, isBusy); return json(res, r, r.status); } // kdong: 지휘
      // kdong: 새 Claude 세션 띄우기(작업 보내기·협업 실행)는 Team 한도를 먹으니 막는다
      if (p === '/api/dispatch' || p === '/api/collaboration/send') return json(res, { error: 'disabled' }, 403);
      if (p === '/api/dispatch') {
        const allowed = new Set([...store.sessions.values()].map((s) => s.cwd).filter(Boolean));
        try { return json(res, dispatch(body, allowed)); } catch (e) { return json(res, { error: e.message }, 400); }
      }
      return json(res, { error: 'not found' }, 404);
    }

    if (p === '/api/stream') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
      res.write(`event: state\ndata: ${JSON.stringify(isDemo ? demo.snapshot() : store.snapshot())}\n\n`);
      clients.set(res, isDemo);
      req.on('close', () => clients.delete(res));
      return;
    }
    if (p === '/api/state') return json(res, isDemo ? demo.snapshot() : withSeen(store.snapshot()));
    if (p === '/api/collaboration') return json(res, await activeCollaboration.view(url.searchParams.get('sid')));
    if (p === '/api/agents/detect') return json(res, isDemo ? [] : detectAgents(store));
    if (p === '/api/events') {
      let events = activeStore.events(+url.searchParams.get('since') || 0, url.searchParams.get('sid') || undefined);
      if (url.searchParams.has('limit')) events = events.slice(-Math.min(1000, +url.searchParams.get('limit') || 300)); // kdong: 채팅 작업 기록용
      if (url.searchParams.has('seq')) events = events.filter((e) => e.seq === +url.searchParams.get('seq'));
      return json(res, events);
    }
    const messagesPath = p.match(/^\/api\/session\/([^/]+)\/messages$/);
    if (messagesPath) {
      const session = activeStore.sessions.get(decodeURIComponent(messagesPath[1]));
      if (!session) return json(res, { error: 'not found' }, 404);
      const limit = Math.max(1, Math.min(300, Math.floor(+url.searchParams.get('limit') || 40))); // kdong: 채팅 위로 올리면 더
      const before = Math.max(0, Math.floor(+url.searchParams.get('before') || 0));
      return json(res, await conversations.read(session, { limit, before }));
    }
    if (p === '/api/hidden') return isOwner(req) ? json(res, hiddenList()) : json(res, [], 403);
    if (p === '/api/command/queue') return json(res, queued(url.searchParams.get('project'))); // kdong: 대기 중 지시
    if (p === '/api/file') { // kdong: 채팅 첨부 보기
      if (!isOwner(req)) return json(res, { error: 'forbidden' }, 403);
      return serveUpload(res, url.searchParams.get('p'), req);
    }
    if (p.startsWith('/api/session/')) {
      const d = activeStore.sessionDetail(decodeURIComponent(p.slice(13)));
      return d ? json(res, d) : json(res, { error: 'not found' }, 404);
    }
    if (p === '/api/report') return json(res, activeStore.report(Math.min(31, +url.searchParams.get('days') || 7)));
    if (p === '/api/schedule') return json(res, isDemo ? [] : await listSchedules());
    if (p === '/api/usage') return isOwner(req) ? json(res, await usage()) : json(res, { error: 'forbidden' }, 403); // kdong: 사용 한도
    if (p === '/api/online') return isOwner(req) ? json(res, Object.fromEntries((await mcpStatus()).map((b) => [b.project, b.alive && b.plugins.some((x) => x.name === 'discord' && x.running)]))) : json(res, {}, 403); // kdong: 봇 켜짐 = tmux 세션 + 디스코드 연결 살아 있음
    if (p === '/api/mcp') return isOwner(req) ? json(res, await mcpStatus()) : json(res, { error: 'KDONG 계정의 Tailscale 접속에서만 됩니다' }, 403); // kdong: 봇별 연결
    if (p === '/api/push/click') { console.log('[push click]', new Date().toISOString(), url.searchParams.get('n'), url.searchParams.get('u')); return json(res, { ok: true }); } // kdong: 알림 누름 진단
    if (p === '/api/version') return json(res, { v: appVersion() }); // kdong: 열린 앱이 새 버전을 알아채게
    if (p === '/api/push/device') return isOwner(req) ? json(res, { device: await deviceOf(req) }) : json(res, { error: 'forbidden' }, 403); // kdong: 이 기기가 무엇으로 보이는지 확인용
    if (p === '/api/push/key') return isOwner(req) ? json(res, { key: publicKey() }) : json(res, { error: 'forbidden' }, 403);
    if (p === '/api/schedule/detail' || p.startsWith('/api/admin/')) { // kdong: 파일 내용은 KDONG 만
      if (!isOwner(req)) return json(res, { error: 'KDONG 계정의 Tailscale 접속에서만 됩니다' }, 403);
      if (p === '/api/admin/files') return json(res, configFiles().map(({ id, label, project }) => ({ id, label, project })));
      const r = p === '/api/admin/file' ? readConfig(url.searchParams.get('id')) : scheduleDetail((await listSchedules())[+url.searchParams.get('i')]);
      return json(res, r, r.status || 200);
    }
    if (p === '/api/weather') return json(res, await getWeather());
    if (p === '/api/projects') {
      if (isDemo) return json(res, []);
      const map = new Map();
      for (const s of store.sessions.values()) if (s.cwd && (!map.has(s.cwd) || map.get(s.cwd) < s.lastActivity)) map.set(s.cwd, s.lastActivity);
      return json(res, [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([cwd, last]) => ({ cwd, name: path.basename(cwd), last })));
    }
    if (p === '/api/jobs') return json(res, isDemo ? [] : listJobs());

    if (p.startsWith('/vendor/three/')) return serveFile(res, path.join(THREE, p.slice(14)), THREE, req);
    if (p.startsWith('/vendor/lottie/')) { const L = path.join(ROOT, 'node_modules', 'lottie-web', 'build', 'player'); return serveFile(res, path.join(L, p.slice(15)), L, req); } // kdong: 스플래시 로띠
    if (p === '/js/groups.js' && fs.existsSync(LOCAL_GROUPS)) return serveFile(res, LOCAL_GROUPS, path.dirname(LOCAL_GROUPS), req); // kdong: 내 봇 표(local/groups.js, 저장소 밖)
    return serveFile(res, path.join(PUBLIC, p === '/' ? 'index.html' : p), PUBLIC, req);
  } catch (e) {
    if (e instanceof CollaborationError) return json(res, { error: e.message }, e.status);
    console.error(e);
    json(res, { error: String(e.message || e) }, 500);
  }
});

server.listen(PORT, '127.0.0.1', () => { console.log(`[agent-town] http://localhost:${PORT}`); warmPack(); });
