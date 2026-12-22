// kdong: 폰 푸시 알림(Web Push). 타운에서 지시한 일이 끝났을 때 · 비정상 종료 · 오래 멈춤일 때만 보낸다.
// 구독 정보와 VAPID 키는 저장소 밖 파일(.push.json, .vapid.json — gitignore)에 둔다.
import fs from 'node:fs';
import webpush from 'web-push';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const run = promisify(execFile);
import { BOT_NAME } from './groups.js';
import { ASK_TOOLS } from './util.js';
import { seenAt } from './seen.js';
const SUPPRESS_MS = 45e3; // kdong: 최근 이 시간 안에 (어느 기기로든) 읽은 봇이면 = 보고 있는 중 → 알림 안 보냄

const KEYS = new URL('../.vapid.json', import.meta.url);
const SUBS = new URL('../.push.json', import.meta.url);
const load = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };

let vapid = load(KEYS, null);
if (!vapid) { vapid = webpush.generateVAPIDKeys(); fs.writeFileSync(KEYS, JSON.stringify(vapid), { mode: 0o600 }); }
// 연락처(sub)는 애플이 'localhost' 메일을 BadJwtToken 으로 거절해서 실제 https 주소로
webpush.setVapidDetails(process.env.TOWN_PUSH_SUB || 'mailto:admin@example.com', vapid.publicKey, vapid.privateKey);
let subs = load(SUBS, []);
const save = () => fs.writeFileSync(SUBS, JSON.stringify(subs), { mode: 0o600 });

export const publicKey = () => vapid.publicKey;

// kdong 12-15: 알림 기기의 기본 키 = Tailscale 기기. 아이폰 Safari·홈 화면 앱은 저장 공간이 달라도 같은 Tailscale 주소로 들어온다.
// tailscale serve 가 붙여 주는 X-Forwarded-For(접속한 기기의 100.x 주소) → tailscale whois 로 기기 이름
const names = new Map();
export async function deviceOf(req) {
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  if (!/^100\.\d+\.\d+\.\d+$/.test(ip)) return '';
  if (!names.has(ip)) {
    try { const w = JSON.parse((await run('tailscale', ['whois', '--json', ip])).stdout); names.set(ip, w.Node?.ComputedName || w.Node?.Name || ip); }
    catch { return ip; }
  }
  return names.get(ip);
}

export function subscribe(sub, node = '') {
  if (!sub?.endpoint || !/^https:\/\//.test(sub.endpoint) || !sub.keys?.p256dh || !sub.keys?.auth) return { status: 400, error: '구독 정보가 이상해요' };
  const isNew = !subs.some((x) => x.endpoint === sub.endpoint);
  const device = typeof sub.device === 'string' ? sub.device.slice(0, 64) : '';
  const host = new URL(sub.endpoint).host;
  // 같은 Tailscale 기기의 옛 구독은 지운다. node 를 모르면(예전 방식) 브라우저 id 로
  // ponytail: node 없는 옛 구독은 같은 푸시 서비스(애플/구글)면 같이 지운다 — 다른 기기는 Town 을 한 번 열면 다시 등록된다
  subs = subs.filter((x) => x.endpoint !== sub.endpoint && !(node && (x.node === node || (!x.node && new URL(x.endpoint).host === host)))
    && !(device && (x.device === device || (!x.node && !x.device && new URL(x.endpoint).host === host))))
    .concat({ endpoint: sub.endpoint, keys: sub.keys, device, node, at: Date.now() });
  save();
  // 처음 연결된 기기엔 확인용 알림 한 번
  if (isNew) webpush.sendNotification({ endpoint: sub.endpoint, keys: sub.keys }, JSON.stringify({ title: 'KDONG Town', body: '이 기기로 알림이 연결됐어요', tag: 'hello', url: '/' })).catch(() => {});
  return { status: 200, ok: true, count: subs.length };
}

// tag 는 알림마다 다르게(같은 tag 면 아이폰이 소리·배너 없이 조용히 바꿔 끼워서 '안 온' 것처럼 보였다). 페이지 알림과는 같은 값이라 둘이 겹치면 하나로
async function send(title, body, project, tag) {
  // kdong 12-22: 방금 그 봇 대화를 읽었으면(보고 있는 중) 모든 기기에 안 울린다. pushAll(project 없음)은 그대로 보냄
  if (project && Date.now() - seenAt(project) < SUPPRESS_MS) { console.log('[push 억제]', new Date().toISOString(), title, '(최근 읽음)'); return; }
  const payload = JSON.stringify({ title, body, url: project ? `/?bot=${encodeURIComponent(project)}` : '/', tag: tag || project || 'town' });
  for (const s of [...subs]) {
    try { const r = await webpush.sendNotification(s, payload, { TTL: 3600, urgency: 'high' }); console.log('[push]', new Date().toISOString(), title, r.statusCode); }
    catch (e) { console.log('[push 실패]', new Date().toISOString(), title, e.statusCode, String(e.body || e.message).slice(0, 120)); if (e.statusCode === 404 || e.statusCode === 410) { subs = subs.filter((x) => x !== s); save(); } } // 만료된 구독 정리
  }
}

/** 아무 알림 한 건(한도 경고 등) */
export const pushAll = (title, body) => send(title, body, null, `misc:${Date.now()}`);

const clip = (t, n) => { t = String(t || '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
// 알림 글은 마크다운 기호·첨부 표시를 걷어 낸 평문으로
const plain = (t) => String(t || '')
  .replace(/\[\[files:[^\]]*\]\]/g, '').replace(/```[\s\S]*?```/g, ' ')
  .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/\*\*|__|`/g, '')
  .replace(/^\s{0,3}(#{1,6}\s+|[-*+]\s+|\d+\.\s+|>\s?)/gm, '').replace(/\n{2,}/g, '\n');

/** store 이벤트·상태를 보고 알림 */
export function watchPush(store, conversations) {
  store.listeners.add(async (ev) => {
    // kdong 12-22: 안전 필터(사이버)에 걸려 중단한 지시 — 폰으로 바로 알림
    if (ev.kind === 'flag') { if (!subs.length) return; const n = BOT_NAME[ev.project] || ev.project; return send(`${n} · 안전 필터`, '사이버 보안으로 분류돼 지시를 중단했어요. 다시 할지 정해 주세요.', ev.project, `flag:${ev.sid}:${ev.ts}`); }
    // kdong 12-22: 봇이 사용자 선택을 기다릴 때(질문·계획 확인·승인/입력 대기) — 폰 알림. 답은 Town 채팅에서 하면 됨
    if ((ev.kind === 'toolStart' && ASK_TOOLS.has(ev.tool) && !ev.sub) || (ev.kind === 'wait' && !ev.guess)) {
      if (!subs.length) return; const n = BOT_NAME[ev.project]; if (!n) return;
      const what = ev.kind === 'wait' ? ev.reason : ev.label;
      return send(`${n} · 선택 필요`, clip(what, 120) || 'Town에서 정해 주세요.', ev.project, `ask:${ev.sid}:${ev.toolId || ev.ts}`);
    }
    if (ev.kind !== 'turnEnd' || !subs.length) return;
    const s = store.sessions.get(ev.sid);
    const name = BOT_NAME[ev.project];
    if (!s || !name) return;
    const prompt = String(s.turn?.prompt || s.lastPrompt || '');
    const town = s.townTurn || prompt.slice(0, 100).includes('[KDONG Town 지시]'); // store 가 표시해 둔 '타운 지시로 시작한 턴'
    if (ev.reason !== 'done' && ev.reason !== 'interrupted') return send(`${name} · 비정상 종료`, clip(prompt.replace(/^\[KDONG Town 지시\]\s*/, ''), 80) || '확인이 필요해요', ev.project, `error:${ev.sid}:${ev.ts}`);
    if (ev.reason !== 'done' || !town) { console.log('[push 건너뜀]', name, ev.reason, prompt.slice(0, 40)); return; }
    // 답 본문 첫머리를 같이 보여 준다
    let reply = '';
    try { const r = await conversations.read(s, { limit: 3 }); reply = [...(r.messages || [])].reverse().find((m) => m.role === 'assistant')?.text || ''; } catch {}
    send(name, clip(plain(reply), 140) || clip(`시킨 일: ${prompt.replace(/^\[KDONG Town 지시\]\s*/, '')}`, 140), ev.project, `done:${ev.sid}:${ev.ts}`);
  });
  // 오래 멈춤(stalled)은 상태로만 알 수 있어 1분마다 본다. 같은 세션은 한 번만
  const told = new Set();
  setInterval(() => {
    if (!subs.length) return;
    for (const x of store.snapshot().sessions) {
      if (x.status !== 'stalled') { told.delete(x.id); continue; }
      if (told.has(x.id) || !BOT_NAME[x.project]) continue;
      told.add(x.id);
      send(`${BOT_NAME[x.project]} · 오래 멈춤`, '한동안 움직임이 없어요. 확인해 주세요', x.project, `stalled:${x.id}`);
    }
  }, 60e3);
}
