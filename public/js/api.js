// 与本地服务端通信：SSE 실시간流 + 普通接口
let demoMode = false;
let generation = 0;
export function setApiMode(demo) { demoMode = !!demo; generation++; }
export function apiURL(url, demo = demoMode) {
  if (!demo || !url.startsWith('/api/')) return url;
  return `${url}${url.includes('?') ? '&' : '?'}mode=demo`;
}
export async function getJSON(url, { demo = demoMode, showServerError = false } = {}) {
  const at = generation;
  const r = await fetch(apiURL(url, demo), { cache: 'no-store' });
  if (!r.ok) {
    const data = showServerError ? await r.json().catch(() => ({})) : {};
    throw new Error(data?.error || `${url} ${r.status}`);
  }
  const data = await r.json();
  if (at !== generation) throw new Error('데이터 모드 전환됨');
  return data;
}

export async function postJSON(url, body) {
  const r = await fetch(apiURL(url), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `요청 실패 ${r.status}`);
  return data;
}

/** 连上 /api/stream；断켜기후탐색器会自动重连 */
export function connect({ onState, onEvent, onStatus, onCollaboration, onCommand }) {
  const at = generation;
  const es = new EventSource(apiURL('/api/stream'));
  es.addEventListener('state', (e) => { if (at === generation) { onStatus?.(true); onState(JSON.parse(e.data)); } });
  es.addEventListener('event', (e) => { if (at === generation) onEvent(JSON.parse(e.data)); });
  es.addEventListener('command', (e) => { if (at === generation) onCommand?.(JSON.parse(e.data)); });
  es.addEventListener('collaboration', () => { if (at === generation) onCollaboration?.(); });
  es.onopen = () => onStatus?.(true);
  es.onerror = () => onStatus?.(false);
  return es;
}
