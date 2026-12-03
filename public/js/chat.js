// kdong: 지휘 채팅 — 오른쪽 패널, 카톡처럼 내 말은 오른쪽 노란 말풍선, 봇 답은 왼쪽 흰 말풍선.
// 봇의 가장 최근 세션 대화(로컬 로그)를 읽어 보여 주고, 보내면 /api/command 로 그 봇 tmux 에 넣는다.
import { GROUPS, BOT_NAME } from './groups.js';
import { STATUS, esc } from './util.js';

const PREFIX = '[KDONG Town 지시] ';
/** ponytail: 봇 답에 쓰는 만큼만 마크다운(굵게·기울임·코드·링크·목록·제목·구분선). 먼저 이스케이프해서 안전하다 */
function md(src) {
  const inline = (s) => s
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>')
    .replace(/(https?:\/\/[^\s<)]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
  const out = [];
  let list = null;
  for (const raw of esc(src).split('\n')) {
    const li = raw.match(/^\s*(?:[-*•]|\d+\.)\s+(.*)$/);
    if (li) { (list ||= []).push(`<li>${inline(li[1])}</li>`); continue; }
    if (list) { out.push(`<ul>${list.join('')}</ul>`); list = null; }
    if (/^\s*(---+|\*\*\*+)\s*$/.test(raw)) out.push('<hr>');
    else if (/^#{1,4}\s+/.test(raw)) out.push(`<b class="h">${inline(raw.replace(/^#{1,4}\s+/, ''))}</b>`);
    else out.push(raw.trim() ? `<span>${inline(raw)}</span>` : '<span class="gap"></span>');
  }
  if (list) out.push(`<ul>${list.join('')}</ul>`);
  return out.join('');
}

const hhmm = (ts) => { const d = new Date(ts); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };

/** 로그의 사람 쪽 글을 말풍선으로: 타운 지시·디스코드 메시지만 남기고 시스템 알림류는 뺀다 */
function mine(text) {
  const t = text.trim();
  const at = t.indexOf(PREFIX);
  if (at >= 0 && at < 80) return { via: '타운', text: t.slice(at + PREFIX.length) }; // 앞에 남은 입력 찌꺼기는 버린다
  const m = t.match(/^<channel [^>]*>([\s\S]*?)<\/channel>/);
  if (m) return { via: '디스코드', text: m[1].trim() };
  if (t.startsWith('<') || t.startsWith('[SYSTEM') || t.startsWith('This session is being continued')) return null;
  return { via: '', text: t };
}

export class Chat {
  constructor({ onSent }) {
    this.onSent = onSent;
    this.sessions = [];
    this.project = 'control-agent';
    this.pending = [];
    const el = (this.el = document.createElement('aside'));
    el.className = 'chat-panel';
    el.hidden = true;
    el.innerHTML = `<header><b>지휘</b><button class="btn" data-x aria-label="닫기">×</button></header>
      <nav class="chat-bots"></nav>
      <div class="chat-title"></div>
      <div class="chat-log" aria-live="polite"></div>
      <form class="chat-input"><textarea rows="1" maxlength="2000" placeholder="메시지 입력 (Enter 보내기, Shift+Enter 줄바꿈)"></textarea><button class="send" type="submit">전송</button></form>`;
    document.body.appendChild(el);
    // 왼쪽 가장자리를 끌어 가로 크기 조절(기기에 기억)
    const grip = document.createElement('div');
    grip.className = 'chat-grip';
    el.appendChild(grip);
    try { const w = +localStorage.getItem('kdong:chatW'); if (w) el.style.width = `${w}px`; } catch {}
    grip.addEventListener('pointerdown', (e) => {
      e.preventDefault(); grip.setPointerCapture(e.pointerId);
      const right = innerWidth - el.getBoundingClientRect().right;
      const move = (ev) => { el.style.width = `${Math.max(300, Math.min(innerWidth - 120, innerWidth - right - ev.clientX))}px`; };
      const up = () => { grip.removeEventListener('pointermove', move); try { localStorage.setItem('kdong:chatW', parseInt(el.style.width)); } catch {} };
      grip.addEventListener('pointermove', move);
      grip.addEventListener('pointerup', up, { once: true });
    });
    this.log = el.querySelector('.chat-log');
    this.input = el.querySelector('textarea');
    el.querySelector('[data-x]').onclick = () => this.close();
    el.querySelector('.chat-bots').innerHTML = Object.values(GROUPS).flatMap((G) => G.bots.map((b) => `<button type="button" data-bot="${b}"><i></i>${esc(BOT_NAME[b] || b)}</button>`)).join('');
    el.querySelector('.chat-bots').addEventListener('click', (e) => { const b = e.target.closest('[data-bot]'); if (b) this.select(b.dataset.bot); });
    el.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); this.send(); });
    this.input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); this.send(); } });
    this.input.addEventListener('input', () => { this.input.style.height = 'auto'; this.input.style.height = `${Math.min(120, this.input.scrollHeight)}px`; });
  }

  get open_() { return !this.el.hidden; }
  open(project) { this.el.hidden = false; document.body.classList.add('chat-open'); this.select(project && BOT_NAME[project] ? project : this.project); this.input.focus(); }
  close() { this.el.hidden = true; document.body.classList.remove('chat-open'); clearInterval(this.timer); }
  toggle() { this.open_ ? this.close() : this.open(); }

  setState(s) {
    this.sessions = s.sessions || [];
    for (const b of this.el.querySelectorAll('[data-bot]')) {
      const st = this.statusOf(b.dataset.bot);
      b.querySelector('i').style.background = STATUS[st]?.color || '#c2c6cc';
      b.title = STATUS[st]?.text || '';
    }
    if (this.open_) this.title();
  }
  statusOf(p) {
    const RANK = { waiting: 0, working: 1, stalled: 2, done: 3, idle: 4, sleep: 5 };
    return this.sessions.filter((x) => x.project === p).reduce((m, x) => ((RANK[x.status] ?? 9) < (RANK[m] ?? 9) ? x.status : m), 'sleep');
  }
  latest(p) { return this.sessions.filter((x) => x.project === p).sort((a, b) => b.lastActivity - a.lastActivity)[0]; }
  title() { const st = this.statusOf(this.project); this.el.querySelector('.chat-title').innerHTML = `<b>${esc(BOT_NAME[this.project])}</b><span style="color:${STATUS[st]?.color}">● ${STATUS[st]?.text || ''}</span>`; }

  select(p) {
    this.project = p;
    this.pending = [];
    for (const b of this.el.querySelectorAll('[data-bot]')) b.classList.toggle('on', b.dataset.bot === p);
    this.el.querySelector(`[data-bot="${p}"]`)?.scrollIntoView({ inline: 'center', block: 'nearest' });
    this.title();
    this.log.innerHTML = '<div class="chat-empty">불러오는 중…</div>';
    this.load(true);
    clearInterval(this.timer);
    this.timer = setInterval(() => this.load(false), 3000); // ponytail: 열려 있는 동안 3초 폴링, SSE 붙일 일 생기면 교체
  }

  async load(scroll) {
    const s = this.latest(this.project), p = this.project;
    if (!s) { this.log.innerHTML = '<div class="chat-empty">최근 대화가 없어요. 지시를 보내면 여기서 이어져요.</div>'; return; }
    let r;
    try { r = await (await fetch(`/api/session/${encodeURIComponent(s.id)}/messages?limit=60`)).json(); } catch { return; }
    if (p !== this.project) return;
    const near = this.log.scrollHeight - this.log.scrollTop - this.log.clientHeight < 60;
    const items = [];
    // 디스코드로 받은 일은 디스코드로 보낸 답만, 타운 지시는 터미널 답을 보여 준다(봇의 터미널 요약은 겹치니 뺀다)
    let lastVia = '';
    for (const m of r.messages || []) {
      if (m.role === 'user') { const x = mine(m.text || ''); if (x) { items.push({ me: true, ...x, ts: m.ts }); lastVia = x.via; } }
      else if (m.role === 'assistant' && (m.text || '').trim()) {
        if (m.kind === 'discord') items.push({ me: false, text: m.text.trim(), ts: m.ts, via: '디스코드' });
        else if (lastVia !== '디스코드') items.push({ me: false, text: m.text.trim(), ts: m.ts, via: '' });
      }
    }
    // 보냈지만 아직 로그에 안 잡힌 내 말
    // 로그에 잡혔거나(끝부분 일치) 1분이 지난 '보내는 중'은 지운다
    this.pending = this.pending.filter((q) => Date.now() - q.ts < 60000 && !items.some((it) => it.me && it.text.endsWith(q.text)));
    const all = [...items, ...this.pending.map((q) => ({ ...q, me: true, wait: true }))];
    this.log.innerHTML = all.length ? all.map((it) => it.me
      ? `<div class="msg me${it.wait ? ' wait' : ''}"><span class="meta">${it.via ? `${it.via} · ` : ''}${it.wait ? '보내는 중' : hhmm(it.ts)}</span><p>${esc(it.text)}</p></div>`
      : `<div class="msg bot"><div class="who">${esc(BOT_NAME[p])}</div><div class="line"><div class="md">${md(it.text)}</div><span class="meta">${it.via ? `${it.via} · ` : ''}${hhmm(it.ts)}</span></div></div>`).join('')
      : '<div class="chat-empty">아직 대화가 없어요.</div>';
    if (scroll || near) this.log.scrollTop = this.log.scrollHeight;
  }

  async send() {
    const text = this.input.value.trim();
    if (!text) return;
    const project = this.project;
    this.input.value = ''; this.input.style.height = 'auto';
    this.pending.push({ text, via: '타운', ts: Date.now() });
    this.load(true);
    try {
      const r = await (await fetch('/api/command', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ project, text }) })).json();
      if (!r.ok) { this.pending = this.pending.filter((q) => q.text !== text); this.log.insertAdjacentHTML('beforeend', `<div class="chat-empty err">${esc(r.error || '보내지 못했어요')}</div>`); return; }
      if (r.cleared) this.log.insertAdjacentHTML('beforeend', `<div class="chat-empty">봇 입력창에 남아 있던 글(${esc(r.cleared.slice(0, 40))})을 지우고 보냈어요</div>`);
      this.onSent?.(project);
    } catch (e) { this.log.insertAdjacentHTML('beforeend', `<div class="chat-empty err">${esc(e.message)}</div>`); }
  }
}
