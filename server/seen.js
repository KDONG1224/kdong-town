// kdong 12-22: 봇별 '읽음' 시각을 서버에 하나로 둔다(예전엔 기기마다 localStorage 라 폰에서 읽어도 노트북 점이 안 사라졌다).
// 이 기록으로 안 읽음 점을 기기 사이에 맞추고, 최근에 읽은 봇이면 알림도 억제한다.
import fs from 'node:fs';
const FILE = new URL('../.seen.json', import.meta.url);
let map = {};
try { map = JSON.parse(fs.readFileSync(FILE, 'utf8')) || {}; } catch {}

export const seenMap = () => ({ ...map });
export const seenAt = (project) => map[project] || 0;

export function setSeen(body) {
  const project = String(body?.project || '');
  const ts = Number(body?.ts) || Date.now();
  if (!project) return { status: 400, error: 'project 없음' };
  if ((map[project] || 0) < ts) {
    map[project] = ts;
    try { fs.writeFileSync(FILE, JSON.stringify(map)); } catch {}
  }
  return { status: 200, ok: true };
}
