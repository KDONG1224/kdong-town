// 전端共用的配色、文案与格式化
export const CAT = {
  read: { color: '#6aa8ff', name: '읽기' },
  edit: { color: '#ff9a52', name: '수정' },
  bash: { color: '#9aa3b2', name: '명령' },
  web: { color: '#5cc98a', name: '웹 접속' },
  task: { color: '#a47bff', name: '서브에이전트' },
  other: { color: '#4cc6c0', name: '기타' },
};

// 内置两개；其余 agent 由服务端快照里的 agents 列表动态补进来
export const AGENT = {
  claude: { name: 'Claude Code', color: '#e07a5f', resume: (id) => `claude --resume ${id}` },
  codex: { name: 'Codex', color: '#7b7cff', resume: (id) => `codex resume ${id}` },
};

/** 用快照里的 [{id, name, color}] 更新 AGENT；没给색상的按名字算월개 */
export function setAgents(list = []) {
  for (const { id, name, color } of list) {
    const a = AGENT[id] || (AGENT[id] = {});
    a.name = name || a.name || id;
    a.color = color || a.color || `hsl(${hash(id) % 360}, 55%, 62%)`;
  }
}

export const STATUS = {
  working: { text: '실행 중', color: '#3fae5a' },
  waiting: { text: '처리 대기', color: '#f08c2e' },
  stalled: { text: '주의 필요', color: '#d9a21b' },
  done: { text: '방금 완료', color: '#4a8fe0' },
  idle: { text: '대기', color: '#9aa0a6' },
  sleep: { text: '잠듦', color: '#c2c6cc' },
};

export const ROOF_COLORS = ['#7fa7d9', '#e58a6d', '#86c5a4', '#f2c26b', '#b59ce0', '#7fc6d9', '#e89aa8'];

// 월律按本机时区
const timeFmt = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
const partsFmt = new Intl.DateTimeFormat('en-US', { month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
const WEEK = { Mon: '월', Tue: '화', Wed: '수', Thu: '목', Fri: '금', Sat: '토', Sun: '일' };

/** 本机时间的各개部분 */
export function localParts(ts = Date.now()) {
  const p = Object.fromEntries(partsFmt.formatToParts(new Date(ts)).map((x) => [x.type, x.value]));
  const hh = p.hour === '24' ? '00' : p.hour;
  return { hh, mm: p.minute, ss: p.second, month: +p.month, day: +p.day, week: WEEK[p.weekday] || p.weekday, minutes: +hh * 60 + +p.minute };
}

export const fmtClock = (ts) => timeFmt.format(new Date(ts));
export const fmtHM = (ts) => fmtClock(ts).slice(0, 5);

export function fmtDur(ms) {
  if (!ms || ms < 0) return '0초';
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}초`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}분${s % 60 ? (s % 60) + '초' : ''}`;
  const h = Math.floor(m / 60);
  return `${h}시간${m % 60 ? (m % 60) + '분' : ''}`;
}

export function fmtAgo(ts, now = Date.now()) {
  if (!ts) return '—';
  const d = now - ts;
  if (d < 60e3) return '방금';
  if (d < 3600e3) return `${Math.floor(d / 60e3)} 분 전`;
  if (d < 86400e3) return `${Math.floor(d / 3600e3)} 시간 전`;
  return `${Math.floor(d / 86400e3)} 일 전`;
}

export function fmtNum(n) {
  n = n || 0;
  if (n >= 1e8) return `${(n / 1e8).toFixed(n >= 1e9 ? 0 : 1)}억`;
  if (n >= 1e4) return `${(n / 1e4).toFixed(n >= 1e5 ? 0 : 1)}만`;
  return String(Math.round(n));
}

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** 可复现的伪随机数（种树、摆石头매회位置월致） */
export function rng(seed = 1) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

// 세션이름 변경只存本机탐색器
const NAMES_KEY = 'agent-town:names';
let names = {};
try { names = JSON.parse(localStorage.getItem(NAMES_KEY) || '{}'); } catch {}
export const displayTitle = (s) => names[s.id] || s.title || '이름 없는 세션';
export function rename(id, title) {
  if (title) names[id] = title; else delete names[id];
  try { localStorage.setItem(NAMES_KEY, JSON.stringify(names)); } catch {}
}

const PREFS_KEY = 'agent-town:prefs';
export function loadPrefs() {
  const def = { sound: false, music: false, soundVolume: 0.5, musicVolume: 0.18, notify: false, labels: true, weather: 'auto', time: 'auto', showSleep: false };
  try { return { ...def, ...JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') }; } catch { return def; }
}
export function savePrefs(p) { try { localStorage.setItem(PREFS_KEY, JSON.stringify(p)); } catch {} }

// kdong: 3D 이름표용 — 도구 이름을 짧은 한국어 동작으로
export function workVerb(tool = '') {
  const t = String(tool);
  if (/reply|discord/i.test(t)) return '답장 쓰는 중';
  if (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(t)) return '고치는 중';
  if (/^(Read)$/.test(t)) return '읽는 중';
  if (/^(Grep|Glob|LS)$/.test(t)) return '찾는 중';
  if (/^(Bash|BashOutput)$/.test(t)) return '명령 실행 중';
  if (/Web|fetch|search/i.test(t)) return '웹 찾는 중';
  if (/^(Task|Agent)$/.test(t)) return '도우미와 일하는 중';
  if (/^mcp__/.test(t)) return '도구 쓰는 중';
  return '생각하는 중';
}

// kdong 12-22: 안 읽은 답 — 읽은 시각을 서버에 하나로 둔다(기기 공용). 예전엔 기기마다 localStorage 라 폰에서 읽어도 노트북 점이 안 사라졌다.
let seen = {};        // 서버가 상태에 실어 주는 읽음 기록(봇 → 시각)
let seenJson = '';
const seenAll = () => seen;
/** 상태(onState)에서 서버 읽음 기록을 받아 맞춘다. 바뀐 때만 다시 그린다 */
export function setSeenMap(m) {
  if (!m || typeof m !== 'object') return;
  const j = JSON.stringify(m); if (j === seenJson) return;
  seenJson = j; seen = m;
  dispatchEvent(new Event('kdong:seen'));
}
export function markSeen(project, ts = Date.now()) {
  if ((seen[project] || 0) >= ts) return;
  seen = { ...seen, [project]: ts }; seenJson = JSON.stringify(seen); // 바로 반영(서버 왕복 기다리지 않고)
  dispatchEvent(new Event('kdong:seen'));
  try { fetch('/api/seen', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ project, ts }) }); } catch {}
}
export function unread(project, sessions) {
  const end = Math.max(0, ...sessions.filter((x) => x.project === project).map((x) => x.lastTurnEndAt || 0));
  if (!(project in seen)) { if (end) markSeen(project, end); return false; } // 처음이면 지금까지는 읽은 걸로
  return end > seen[project];
}

// kdong: 알림용 평문 — 마크다운 기호·첨부 표시를 걷어 낸다
export const plainText = (t) => String(t || '')
  .replace(/\[\[files:[^\]]*\]\]/g, '').replace(/```[\s\S]*?```/g, ' ')
  .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/\*\*|__|`/g, '')
  .replace(/^\s{0,3}(#{1,6}\s+|[-*+]\s+|\d+\.\s+|>\s?)/gm, '').replace(/\s+/g, ' ').trim();

// kdong: 목록 정렬·'몇 분 전' 기준
export const talkAt = (s) => (s?.townAt || 0); // kdong: 타운 채팅방에서 마지막으로 오간 시각(디스코드 제외)
