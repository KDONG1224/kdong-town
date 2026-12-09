// kdong: 공개 데모 서버(TOWN_DEMO_ONLY=1, Dockerfile.demo). index.js 대신 이걸 띄운다.
// 실제 로그 읽기·푸시·사용량·명령·날씨 모듈은 아예 import 하지 않는다 — 가짜 봇 시뮬레이션만 보여 준다.
// 허용: 정적 파일 GET, /api/state, /api/stream, /api/online(가짜 전부 켜짐). 그 밖의 /api/*·POST 는 전부 403
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { Store } from './store.js';
import { simulate } from './demo.js';
import { GROUPS } from './groups.js';

const PORT = +(process.env.PORT || 4318);
const HOST = process.env.HOST || '127.0.0.1'; // 컨테이너 안에선 0.0.0.0, 밖으로는 docker 가 127.0.0.1:4318 만 연다
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'public');
const VENDOR = { '/vendor/three/': path.join(ROOT, 'node_modules', 'three'), '/vendor/lottie/': path.join(ROOT, 'node_modules', 'lottie-web', 'build', 'player') };
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.glb': 'model/gltf-binary', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.otf': 'font/otf', '.webp': 'image/webp', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8' };
const SQUEEZE = /\.(js|css|json|html|glb|svg|otf|webmanifest)$/;
const MAX_CLIENTS = 300;

const store = new Store();
for (const [id, g] of Object.entries(GROUPS)) store.agent(id, { name: g.name, color: g.color, log: true });
store.live = true;
const bots = Object.entries(GROUPS).flatMap(([g, v]) => v.bots.map((b) => [g, b]));
simulate(store, bots);
const ONLINE = Object.fromEntries(bots.map(([, b]) => [b, true]));

const clients = new Set();
const send = (type, data) => { const msg = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`; for (const res of clients) res.write(msg); };
store.listeners.add((ev) => send('event', ev));
setInterval(() => { if (clients.size) send('state', store.snapshot()); }, 1000);
setInterval(() => { for (const res of clients) res.write(': ping\n\n'); }, 20e3);

const json = (res, data, code = 200) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(data)); };

// ponytail: 이미지 안 파일은 안 바뀌니 읽은 파일·압축본을 메모리에 계속 둔다(상한 = public + three + lottie 크기)
const cache = new Map();
function serveFile(req, res, file, base) {
  const f = path.resolve(file);
  if (!f.startsWith(base + path.sep)) return json(res, { error: 'not found' }, 404);
  let c = cache.get(f);
  if (!c) {
    let st, buf;
    try { st = fs.statSync(f); if (!st.isFile()) throw 0; buf = fs.readFileSync(f); } catch { return json(res, { error: 'not found' }, 404); }
    c = { buf, etag: `"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`, br: SQUEEZE.test(f) && buf.length > 1024 ? zlib.brotliCompressSync(buf, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9 } }) : null };
    cache.set(f, c);
  }
  const head = { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-cache', etag: c.etag, vary: 'accept-encoding', 'x-content-type-options': 'nosniff' };
  if (req.headers['if-none-match'] === c.etag) { res.writeHead(304, head); return res.end(); }
  if (c.br && /\bbr\b/.test(req.headers['accept-encoding'] || '')) { res.writeHead(200, { ...head, 'content-encoding': 'br' }); return res.end(c.br); }
  res.writeHead(200, head); res.end(c.buf);
}

http.createServer((req, res) => {
  const p = new URL(req.url, 'http://demo').pathname;
  if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, { error: '데모에서는 쓸 수 없어요' }, 403);
  if (p === '/api/state') return json(res, store.snapshot());
  if (p === '/api/online') return json(res, ONLINE);
  if (p === '/api/stream') {
    if (clients.size >= MAX_CLIENTS) return json(res, { error: 'busy' }, 503);
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
    res.write(`event: state\ndata: ${JSON.stringify(store.snapshot())}\n\n`);
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }
  if (p.startsWith('/api/') || p.startsWith('/hook/')) return json(res, { error: '데모에서는 쓸 수 없어요' }, 403);
  for (const [prefix, dir] of Object.entries(VENDOR)) if (p.startsWith(prefix)) return serveFile(req, res, path.join(dir, p.slice(prefix.length)), dir);
  serveFile(req, res, path.join(PUBLIC, p === '/' ? 'index.html' : p), PUBLIC);
}).listen(PORT, HOST, () => console.log(`[agent-town demo] http://${HOST}:${PORT}`));
