// kdong: 타운에서 봇 설정 파일 고치기 · 봇 재시작 · 예약 작업 자세히 보기. 전부 KDONG Tailscale 로그인일 때만(index.js 에서 검사).
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { promisify } from 'node:util';
import { BOT_NAME } from './groups.js';

const run = promisify(execFile);
const HOME = os.homedir();
const CONF = path.join(HOME, 'scripts', 'agents.conf');
const BACKUP = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'backups');

/** 고칠 수 있는 파일 목록: 공통(~/.claude) + 봇마다 CLAUDE.md·.claude/settings*.json. 있는 파일만 */
export function configFiles() {
  const list = [
    { id: 'g:CLAUDE.md', label: '공통 · CLAUDE.md', file: path.join(HOME, '.claude', 'CLAUDE.md') },
    { id: 'g:settings.json', label: '공통 · settings.json', file: path.join(HOME, '.claude', 'settings.json') },
  ];
  for (const [project, name] of Object.entries(BOT_NAME)) {
    const dir = path.join(HOME, 'projects', project);
    list.push({ id: `${project}:CLAUDE.md`, label: `${name} · CLAUDE.md`, file: path.join(dir, 'CLAUDE.md'), project });
    for (const f of ['settings.json', 'settings.local.json']) list.push({ id: `${project}:${f}`, label: `${name} · ${f}`, file: path.join(dir, '.claude', f), project });
  }
  return list.filter((x) => { try { return fs.statSync(x.file).isFile(); } catch { return false; } });
}
const find = (id) => configFiles().find((x) => x.id === id);

export function readConfig(id) {
  const f = find(String(id || ''));
  if (!f) return { status: 404, error: '없는 파일' };
  return { status: 200, id: f.id, label: f.label, path: f.file.replace(HOME, '~'), project: f.project, text: fs.readFileSync(f.file, 'utf8'), mtime: fs.statSync(f.file).mtimeMs };
}

export function writeConfig({ id, text, mtime }) {
  const f = find(String(id || ''));
  if (!f) return { status: 404, error: '없는 파일' };
  if (typeof text !== 'string' || text.length > 200_000) return { status: 400, error: '내용이 너무 길어요' };
  if (f.file.endsWith('.json')) { try { JSON.parse(text); } catch (e) { return { status: 400, error: `JSON 형식 오류: ${e.message}` }; } }
  const cur = fs.statSync(f.file).mtimeMs;
  if (mtime && Math.abs(cur - mtime) > 1) return { status: 409, error: '그 사이 다른 곳에서 파일이 바뀌었어요. 다시 불러온 뒤 고쳐 주세요' };
  // 덮어쓰기 전 원본을 backups/ 에 남긴다(되돌리기용)
  fs.mkdirSync(BACKUP, { recursive: true });
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  fs.copyFileSync(f.file, path.join(BACKUP, `${stamp}_${f.id.replace(/[^\w.-]/g, '_')}`));
  fs.writeFileSync(f.file, text);
  return { status: 200, ok: true, mtime: fs.statSync(f.file).mtimeMs };
}

/** 봇 재시작: agents.conf 의 기동 함수로 tmux 세션을 새로 띄운다. 응답을 먼저 보내도록 1초 뒤 따로 실행 */
export function restartBot(project) {
  if (!BOT_NAME[project]) return { status: 400, error: '모르는 봇' };
  const sess = project.replace(/-agent$/, '');
  const sh = `source "${CONF}"; for e in "\${AGENTS[@]}"; do IFS=: read -r s p b t <<< "$e"; [ "$s" = "${sess}" ] || continue; `
    + `sleep 1; tmux kill-session -t "$s" 2>/dev/null; sleep 1; start_agent_session "$s" "$p" "$t"; exit 0; done; exit 3`;
  const child = spawn('bash', ['-c', sh], { detached: true, stdio: 'ignore' });
  child.unref();
  return { status: 200, ok: true, project };
}

// 예약 작업 자세히: 명령 속 스크립트 파일 내용 + 로그 끝부분. 비밀값은 가린다
const mask = (t) => t
  .replace(/\b[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{20,}\b/g, '***')
  .replace(/\b([A-Z_]*(?:TOKEN|SECRET|PASSWORD|API_KEY)[A-Z_]*=["']?)[^\s"']+/g, '$1***');
const expand = (p) => p.replace(/^\$HOME|^~/, HOME);
function readSafe(p, tail) {
  try {
    const real = fs.realpathSync(expand(p));
    if (!real.startsWith(HOME + path.sep) || /\/\.ssh\/|agents\.conf|\.env|키설정|token|credential/i.test(real)) return null;
    const st = fs.statSync(real);
    if (!st.isFile()) return null;
    const buf = fs.readFileSync(real);
    if (buf.includes(0)) return null; // 바이너리
    let t = buf.toString('utf8');
    if (tail) t = t.split('\n').slice(-40).join('\n'); else if (t.length > 20000) t = `${t.slice(0, 20000)}\n…(뒤 생략)`;
    return { path: real.replace(HOME, '~'), text: mask(t) };
  } catch { return null; }
}
export function scheduleDetail(item) {
  if (!item) return { status: 404, error: '없는 예약 작업' };
  const cmd = item.command || '';
  const cwd = cmd.match(/\bcd\s+(\S+)/)?.[1];
  const words = cmd.split(/[\s;&|]+/).filter((w) => /\.(sh|py|js|mjs|ts)$/.test(w) || w.startsWith('/home/') || w.startsWith('$HOME/'));
  const scripts = [...new Set(words)].filter((w) => !/\.log$/.test(w))
    .map((w) => readSafe(w.startsWith('/') || w.startsWith('$HOME') || w.startsWith('~') || !cwd ? w : path.join(expand(cwd), w))).filter(Boolean).slice(0, 3);
  const logs = [...cmd.matchAll(/>>?\s*(\S+\.log)/g)].map((m) => readSafe(m[1].startsWith('/') || m[1].startsWith('$HOME') || !cwd ? m[1] : path.join(expand(cwd), m[1]), true)).filter(Boolean);
  return { status: 200, scripts, logs };
}
