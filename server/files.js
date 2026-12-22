// kdong: 채팅 첨부. 올리기(/api/upload)는 uploads/ 에 저장하고 경로를 돌려준다(봇이 그 경로를 Read 한다).
// 보기(/api/file?p=)는 정해진 폴더 안의 파일만. 둘 다 KDONG Tailscale 계정일 때만.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const OWNER = process.env.TOWN_OWNER || '';
const HOME = os.homedir();
export const UPLOADS = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'uploads');
const ROOTS = [UPLOADS, path.join(HOME, '.claude/channels/discord/inbox'), path.join(HOME, 'vault'), '/tmp/claude-1001'];
const TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.pdf': 'application/pdf', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.csv': 'text/csv; charset=utf-8', '.html': 'text/plain; charset=utf-8', '.xlsx': 'application/octet-stream', '.zip': 'application/octet-stream' };
const MAX = 25 << 20;

export const isOwner = (req) => !!OWNER && req.headers['tailscale-user-login'] === OWNER;

export function upload(req) {
  return new Promise((resolve) => {
    const name = path.basename(decodeURIComponent(String(req.headers['x-name'] || 'file'))).normalize('NFC').replace(/[^\w.\-가-힣]/g, '_').slice(-80) || 'file';
    const now = new Date(Date.now() + 9 * 3600e3).toISOString().replace(/[-:T]/g, '').slice(0, 14);
    fs.mkdirSync(UPLOADS, { recursive: true });
    const file = path.join(UPLOADS, `${now}_${Math.random().toString(36).slice(2, 6)}_${name}`); // kdong: 같은 초에 같은 이름(image.png)이 여러 개 와도 안 겹치게
    let size = 0;
    const out = fs.createWriteStream(file);
    req.on('data', (c) => { size += c.length; if (size > MAX) { req.destroy(); out.destroy(); fs.rmSync(file, { force: true }); resolve({ status: 413, error: '25MB까지' }); } });
    req.pipe(out);
    out.on('finish', () => size <= MAX && resolve({ status: 200, ok: true, path: file, name, size }));
    out.on('error', (e) => resolve({ status: 500, error: e.message }));
  });
}

export function serveFile(res, p, req) {
  let real;
  try { real = fs.realpathSync(String(p || '')); } catch { res.writeHead(404); return res.end(); }
  if (!ROOTS.some((r) => real.startsWith(r + path.sep))) { res.writeHead(403); return res.end(); }
  const type = TYPES[path.extname(real).toLowerCase()] || 'application/octet-stream';
  // kdong: 같은 경로를 고쳐 다시 줘도 옛 파일이 보이던 문제 — 매번 확인(no-cache), 안 바뀌었으면 304
  const st = fs.statSync(real), etag = `"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`;
  if (req?.headers['if-none-match'] === etag) { res.writeHead(304, { etag }); return res.end(); }
  res.writeHead(200, { 'content-type': type, 'cache-control': 'private, no-cache', etag, 'x-content-type-options': 'nosniff',
    'content-disposition': `${type.startsWith('image/') || type === 'application/pdf' ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(path.basename(real))}` });
  fs.createReadStream(real).pipe(res);
}
