import { BOT_NAME, GROUPS } from './groups.js';
const pname = (p) => BOT_NAME[p] || p; // kdong: 폴더 이름 대신 한국어 봇 이름
// 2D 패널：统计条、세션列表、右侧抽屉（상세 / 통계 / 예약 / 작업 보내기 / 이벤트）、도구 바、提示
import { getJSON, postJSON } from './api.js';
import { unread, talkAt } from './util.js';
import { AGENT, CAT, STATUS, esc, fmtAgo, fmtDur, fmtHM, fmtClock, fmtNum, localParts, displayTitle, rename } from './util.js';
import { stateInfo, currentAction, toolAction, matchesError, attentionInfo, nextStep } from './task.js';

const $ = (id) => document.getElementById(id);
const ORDER = { waiting: 0, stalled: 1, working: 2, done: 3, idle: 4, sleep: 5 };

const ICONS = {
  home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/>',
  rotL: '<path d="M4 12a8 8 0 1 0 3-6.2"/><path d="M4 4v5h5"/>',
  rotR: '<path d="M20 12a8 8 0 1 1-3-6.2"/><path d="M20 4v5h-5"/>',
  zoomIn: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.5-4.5M8 11h6M11 8v6"/>',
  zoomOut: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.5-4.5M8 11h6"/>',
  labels: '<path d="M4 7h16v10H4z"/><path d="M8 11h8"/>',
  tour: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  tank: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M7 14c2-3 4-3 6 0s4 3 4 0"/>',
  weather: '<path d="M7 17a4 4 0 1 1 1-7.9A5 5 0 0 1 18 10a3.5 3.5 0 0 1 0 7z"/>',
  time: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  sound: '<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16 9a4 4 0 0 1 0 6"/>',
  music: '<path d="M9 18V5l12-2v13M9 9l12-2"/><ellipse cx="6" cy="18" rx="3" ry="3"/><ellipse cx="18" cy="16" rx="3" ry="3"/>',
  audio: '<path d="M5 3v18M12 3v18M19 3v18M2 8h6M9 16h6M16 10h6"/>',
  notify: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  replay: '<path d="M12 7v5l3 2"/><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
  quality: '<path d="M12 3l2.4 5.6L20 9.3l-4.3 3.9 1.2 5.8L12 16l-4.9 3 1.2-5.8L4 9.3l5.6-.7z"/>',
  panel: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>',
  report: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  dispatch: '<path d="M22 2L11 13"/><path d="M22 2l-7 20-4-9-9-4z"/>',
  collaborate: '<path d="M3 8h17m-4-4 4 4-4 4M21 16H4m4-4-4 4 4 4"/>',
  command: '<path d="M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1z"/><path d="M15 9a3 3 0 0 1 0 6M18 6a7 7 0 0 1 0 12"/>',
  agents: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M19 8v6M16 11h6"/>',
};
// kdong: 필요한 것만. 회전·확대는 드래그·휠·핀치로, 날씨·낮밤은 자동, 감상 모드·음악·다시 보기는 뺐다
const TOOLS = [
  ['command', '지휘'], ['home', '전체 보기'], '|',
  ['labels', '이름표'], ['report', '통계'], ['panel', '패널'],
];

const agentTag = (a) => `<span class="ag" style="--c:${AGENT[a]?.color || '#888'}">${esc(AGENT[a]?.name || a)}</span>`;
const chip = (st) => `<span class="chip" style="--c:${STATUS[st]?.color || '#999'}">${STATUS[st]?.text || st}</span>`;
const sessionChip = (s) => s.status === 'done' ? `<span class="chip" style="--c:${STATUS.done.color}">${s.lastTurnEndReason === 'interrupted' ? '이번 턴 중단' : s.lastTurnEndReason && s.lastTurnEndReason !== 'done' ? '비정상 종료' : '이번 턴 종료'}</span>` : chip(s.status);
const sum = (a, b) => { for (const k of ['prompts', 'turns', 'tools', 'errors', 'tokens', 'output', 'cacheRead', 'minutes']) a[k] = (a[k] || 0) + (b?.[k] || 0); return a; };

function eventText(ev) {
  switch (ev.kind) {
    case 'turnStart': return `질문: ${ev.prompt || ''}`;
    case 'toolStart': return `${ev.sub ? '서브에이전트 · ' : ''}${ev.label || ev.tool}`;
    case 'toolEnd': return ev.isError ? `오류: ${ev.errorText || ev.label || ev.tool}` : `${ev.label || ev.tool} 완료 · ${fmtDur(ev.dur)}`;
    case 'turnEnd': return `${ev.reason === 'interrupted' ? '이번 턴 중단됨' : ev.reason && ev.reason !== 'done' ? '이번 턴 비정상 종료' : '이번 턴 종료됨'} · ${fmtDur(ev.dur)}`;
    case 'wait': return `처리 대기: ${ev.reason || ''}`;
    case 'compact': return '컨텍스트 압축';
    case 'sessionEnd': return '세션 종료';
    default: return ev.kind;
  }
}
const eventColor = (ev) => (ev.isError ? '#d64541' : ev.kind === 'wait' ? STATUS.waiting.color : ev.kind === 'turnEnd' ? STATUS.done.color : ev.kind === 'turnStart' ? '#1f2633' : CAT[ev.cat]?.color || '#bbb');

export class Hud {
  constructor({ onAction, onSelectSession, onFilter, onLayout }) {
    this.onAction = onAction;
    this.onSelectSession = onSelectSession;
    this.onFilter = onFilter;
    this.onLayout = onLayout;
    this.snap = null;
    this.filter = null;
    this.showSleep = false;
    this.tab = null;
    this.sid = null;
    this.events = [];
    this.schedule = [];
    this.report = { days: 7, metric: 'turns', data: null, at: 0 };
    this.html = {};
    this.toastsShown = new Map();
    this.sections = new Map();
    this.detailAt = 0;
    this.timers = {};

    this.buildToolbar();
    $('left').addEventListener('click', (e) => {
      const action = e.target.closest('[data-demo-action]');
      if (action) this.onAction('demo', action.dataset.demoAction);
    });
    $('sessions').addEventListener('click', (e) => {
      const bot = e.target.closest('[data-bot]'); // kdong: 봇 줄 → 그 봇 채팅방
      if (bot) return this.onOpenBot?.(bot.dataset.bot);
      const row = e.target.closest('[data-sid]');
      if (row) return this.openDetail(row.dataset.sid);
      const g = e.target.closest('[data-project]');
      if (g) this.setFilter({ project: g.dataset.project });
    });
    $('agent-cards').addEventListener('click', (e) => {
      const c = e.target.closest('[data-agent]');
      if (c) this.setFilter(this.filter?.agent === c.dataset.agent ? null : { agent: c.dataset.agent });
    });
    $('filter').addEventListener('click', (e) => { if (e.target.closest('button')) this.setFilter(null); });
    $('show-sleep').addEventListener('change', (e) => { this.showSleep = e.target.checked; this.onAction('showSleep', this.showSleep); this.renderSessions(); });
    addEventListener('kdong:seen', () => this.renderSessions());
    $('tabs').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.id === 'drawer-close') this.closeDrawer();
      else this.openTab(b.dataset.tab);
    });
    document.querySelector('.fold-all').addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); this.openTab('schedule'); });
    // kdong: 접기·펼치기 상태 기억
    for (const d of document.querySelectorAll('details.fold')) {
      try { const v = localStorage.getItem(`kdong:${d.id}`); if (v) d.open = v === '1'; } catch {}
      d.addEventListener('toggle', () => { try { localStorage.setItem(`kdong:${d.id}`, d.open ? '1' : '0'); } catch {} });
    }
    $('sched-mini').addEventListener('click', (e) => { const r = e.target.closest('[data-sched]'); if (r) this.openSched(+r.dataset.sched); });
    $('drawer-body').addEventListener('toggle', (e) => { const d = e.target; if (d.matches?.('details[data-sched]')) { const i = +d.dataset.sched; this.schedOpen ||= new Set(); if (d.open === this.schedOpen.has(i)) return; d.open ? this.openSched(i, false) : (this.schedOpen.delete(i), this.html.drawer = null); } }, true);
    $('drawer-body').addEventListener('change', (e) => { if (e.target.id === 'cfg-pick') this.loadConfig(e.target.value); });
    $('drawer-body').addEventListener('click', (e) => { const b = e.target.closest('[data-cfg]'); if (b) this.saveConfig(b.dataset.cfg === 'restart'); });
    $('stats').addEventListener('click', (e) => {
      const s = e.target.closest('[data-click]');
      if (s) this.openTab(s.dataset.click);
    });
    $('toasts').addEventListener('click', (e) => {
      const t = e.target.closest('.toast');
      if (!t) return;
      // kdong: 알림 카드를 누르면 그 봇 지휘 창(채팅)으로. 봇을 모르면 예전처럼 상세
      const proj = this.snap?.sessions.find((x) => x.id === t.dataset.sid)?.project;
      if (proj && this.onOpenBot) this.onOpenBot(proj);
      else if (t.dataset.sid) this.openDetail(t.dataset.sid, t.dataset.eventTarget ? JSON.parse(t.dataset.eventTarget) : null);
      t.remove();
    });
    $('toasts').addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.toast')) { e.preventDefault(); e.target.click(); }
    });
    $('drawer-body').addEventListener('click', (e) => this.onDrawerClick(e));
    $('drawer-body').addEventListener('toggle', (e) => {
      const section = e.target;
      if (!section.matches('details[data-section]') || !section.isConnected || section.dataset.detailSid !== this.sid) return;
      const open = this.sections.get(this.sid) || new Set();
      if (section.open) open.add(section.dataset.section); else open.delete(section.dataset.section);
      this.sections.set(this.sid, open);
    }, true);
    $('drawer-body').addEventListener('submit', (e) => { e.preventDefault(); e.target.id === 'agent-form' ? this.addAgent(e.target) : this.submitDispatch(e.target); });
  }

  // ---------- 도구 바 ----------
  buildToolbar() {
    $('toolbar').innerHTML = TOOLS.map((t) => (t === '|' ? '<i class="tb-sep"></i>'
      : `<button class="tb" data-act="${t[0]}" title="${t[1]}"><svg viewBox="0 0 24 24">${ICONS[t[0]]}</svg><span>${t[1]}</span></button>`)).join('');
    $('toolbar').addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      const act = b.dataset.act;
      if (act === 'report' || act === 'dispatch' || act === 'agents') this.tab === act && !$('drawer').classList.contains('is-collapsed') ? this.closeDrawer() : this.openTab(act);
      else this.onAction(act);
    });
  }

  setToggle(act, on, title) {
    const b = document.querySelector(`.tb[data-act="${act}"]`);
    if (!b) return;
    b.classList.toggle('on', !!on);
    b.setAttribute('aria-pressed', String(!!on));
    if (title) { b.title = title; b.querySelector('span').textContent = title; }
  }

  setLive(ok) {
    $('live').classList.toggle('off', !ok);
    $('live').querySelector('em').textContent = ok ? '실시간' : '재연결 중';
  }

  put(id, html) {
    if (this.html[id] === html) return;
    this.html[id] = html;
    $(id).innerHTML = html;
  }

  // ---------- 快照 ----------
  resetView() {
    this.closeDrawer(false); // kdong: 모드 전환으로 닫힐 땐 '열려 있었음'을 지우지 않음
    this.sid = null;
    this.detail = null;
    this.errorTarget = null;
    this.errorContext = undefined;
    this.events = [];
    this.sections.clear();
    this.detailAt = 0;
    this.report = { days: 7, metric: 'turns', data: null, at: 0 };
    this.html = {};
    this.setFilter(null);
    $('toasts').replaceChildren();
    this.toastsShown.clear();
  }

  setDemo(demo, busy = false) {
    this.demo = !!demo;
    $('demo-banner').hidden = !demo;
    const de = document.querySelector('.demo-entry'); if (de) de.hidden = !!demo; // kdong: 버튼 뺌
    $('demo-stage').textContent = demo?.stage || '';
    for (const button of document.querySelectorAll('[data-demo-action]')) button.disabled = busy;
  }

  setState(snap) {
    this.snap = snap;
    const c = {};
    for (const s of snap.sessions) c[s.status] = (c[s.status] || 0) + 1;
    const t = snap.today?.total || {};
    this.put('stats', [
      ['run', c.working || 0, '실행 중'],
      ['hot', snap.sessions.filter((s) => s.status === 'waiting' && !s.guess).length, '확인 대기'],
      ['warn', c.stalled || 0, '점검 권장'],
      ['', t.turns || 0, this.demo ? '데모 종료 턴' : '오늘 완료 턴', 'report'],
      ['', fmtNum(t.tokens), this.demo ? '모의 tokens' : '오늘 tokens', 'report'],
      ['', `${Math.round(t.minutes || 0)}`, this.demo ? '모의 작업 분' : '오늘 작업 분', 'report'],
    ].map(([cls, n, label, click]) => `<div class="stat ${cls && n ? cls : ''}"${click ? ` data-click="${click}"` : ''}><b>${n}</b><span>${label}</span></div>`).join(''));
    this.renderSessions();
    this.renderAgents();
    if (this.tab === 'detail' && this.sid && (!this.detailAt || Date.now() - this.detailAt >= 3000)) this.loadDetail();
  }

  setFilter(f) {
    this.filter = f;
    const el = $('filter');
    if (f) {
      el.hidden = false;
      el.innerHTML = `<span>${esc(f.project || AGENT[f.agent]?.name || f.agent)}</span><button title="필터 해제">×</button>`;
    } else el.hidden = true;
    this.onFilter?.(f);
    this.renderSessions();
    this.renderAgents();
  }

  /** kdong: 봇마다 한 줄 — 이름 · 상태, 아래에 지금 하는 일(일하는 중) 또는 마지막으로 받은 말. 누르면 그 봇 채팅방 */
  renderSessions() {
    if (!this.snap) return;
    const now = this.snap.now;
    const RANK = { waiting: 0, stalled: 1, working: 2, done: 3, idle: 4, sleep: 5 };
    const clean = (t) => String(t || '').replace(/<channel [^>]*>/g, '').replace(/<\/channel>/g, '').replace(/<\/?pasted_content[^>]*>/g, '').replace(/^\[KDONG Town 지시\]\s*/, '').replace(/\s+/g, ' ').trim();
    const rows = Object.values(GROUPS).flatMap((G) => G.bots).map((bot, order) => {
      const ss = this.snap.sessions.filter((x) => x.project === bot).sort((x, y) => talkAt(y) - talkAt(x));
      const st = ss.reduce((m, x) => ((RANK[x.status] ?? 9) < (RANK[m] ?? 9) ? x.status : m), 'sleep');
      const s = ss[0];
      const doing = !s ? '최근 7일 활동 없음'
        : st === 'waiting' ? `답을 기다리는 중 · ${s.reason || '확인 필요'}`
        : st === 'working' && s.current ? s.current.label || s.current.tool
        : clean(s.lastPrompt) || '최근 지시 없음';
      return { bot, order, st, s, doing };
    }).filter((r) => this.showSleep || r.st !== 'sleep')
      .sort((x, y) => talkAt(y.s) - talkAt(x.s) || x.order - y.order); // kdong: 최근 대화순
    const hidden = Object.values(GROUPS).flatMap((G) => G.bots).length - rows.length;
    const html = rows.map((r) => `<button type="button" class="bot-row ${r.st}" data-bot="${r.bot}">
        <span class="name">${esc(BOT_NAME[r.bot] || r.bot)}${unread(r.bot, this.snap.sessions) ? '<i class="new-badge" title="안 읽은 답">새 답</i>' : ''}</span>${r.st === 'working' ? '<span class="st working"><i class="spin" aria-hidden="true"></i>작업 중</span>' : `<span class="st" style="--c:${STATUS[r.st]?.color || '#9aa0a6'}">${STATUS[r.st]?.text || ''}</span>`}
        <span class="doing">${esc(r.doing)}</span><span class="ago">${talkAt(r.s) ? fmtAgo(talkAt(r.s), now) : ''}</span></button>`).join('')
      + (hidden ? `<div class="hidden-tip">쉬는 봇 ${hidden}개 숨김 · 위 "잠듦 표시"로 보기</div>` : '');
    this.put('sessions', html || '<div class="empty-tip">봇 없음</div>');
  }

  attentionHtml(list, suspected = 0) {
    if (!list.length) return `<div class="attention-empty">명확한 대기/멈춤 없음${suspected ? ` · ${suspected} 개 대기 추정, 아래 참고` : ''}</div>`;
    return `<section class="attention" aria-label="주의가 필요한 세션"><div class="attention-head"><b>주의 필요</b><span>${this.filter ? '현재 필터 · ' : ''}${list.length} 개 세션</span></div>
      ${list.map((s) => { const info = attentionInfo(s); return `<button type="button" class="attention-row ${s.status}${s.id === this.sid && this.tab === 'detail' ? ' sel' : ''}" data-sid="${esc(s.id)}" style="--attention-color:${STATUS[s.status].color}">
        <span class="attention-top"><b>${esc(displayTitle(s))}</b><em>${info.label}</em></span>
        <span class="attention-meta">${esc(AGENT[s.agent]?.name || s.agent)} · ${esc(s.project || '알 수 없는 프로젝트')}</span>
        <span class="attention-reason">${esc(s.reason || stateInfo(s).text)}</span><span class="attention-advice">${esc(info.advice)} →</span></button>`; }).join('')}
    </section>`;
  }

  renderAgents() {
    if (!this.snap) return;
    const by = this.snap.today?.byAgent || {};
    this.put('agent-cards', (this.snap.agents?.map((a) => a.id) || Object.keys(AGENT)).map((a) => {
      const ss = this.snap.sessions.filter((s) => s.agent === a);
      const live = ss.filter((s) => ['working', 'waiting', 'stalled'].includes(s.status)).length;
      const b = by[a] || {};
      const cats = b.cats || {};
      const total = Object.values(cats).reduce((x, y) => x + y, 0) || 1;
      const bar = Object.keys(CAT).map((k) => (cats[k] ? `<i style="width:${(cats[k] / total) * 100}%;background:${CAT[k].color}" title="${CAT[k].name} ${cats[k]}"></i>` : '')).join('');
      void bar; // kdong: 카드 대신 한 줄 표(구역 · 실행 중 · 오늘 턴 · 토큰)
      return `<div class="zone-row${this.filter?.agent === a ? ' sel' : ''}" data-agent="${a}"><span>${esc(AGENT[a].name)}</span><span>${live ? `실행 ${live}` : ''}</span><span>${b.turns || 0}턴</span><span>${fmtNum(b.tokens)}</span></div>`;
    }).join(''));
  }

  // ---------- 时钟、날씨、예약 ----------
  setClock(now) {
    const p = localParts(now);
    $('clock-time').textContent = `${p.hh}:${p.mm}:${p.ss}`; // kdong: 초까지
    $('clock-date').textContent = `${p.month}월 ${p.day}일 (${p.week})`;
  }

  setWeather(w, override) {
    const text = w?.ok ? `${w.city} · ${w.text} ${Math.round(w.temp)}°` : '날씨 사용 불가';
    $('clock-weather').textContent = override ? `${text}(데모: ${override}）` : text;
  }

  setSchedule(items) {
    this.schedule = items || [];
    const top = this.schedule.filter((x) => x.enabled).slice(0, 4);
    this.put('sched-mini', top.length ? top.map((x) => `<button type="button" class="sched-row" data-sched="${this.schedule.indexOf(x)}" title="${esc(x.command)}"><b>${esc(x.name)}</b><span>${x.next ? fmtHM(x.next) : esc(x.human)}</span></button>`).join('')
      : '<div class="sched-row"><span>예약 작업 없음</span></div>');
    if (this.tab === 'schedule') this.renderTab();
  }

  // ---------- 抽屉 ----------
  openDetail(sid, target = null) {
    this.onAction?.('showDetail');
    this.sid = sid;
    this.detail = null;
    this.detailAt = 0;
    this.errorTarget = target;
    this.errorContext = undefined;
    this.errorFocusPending = !!target;
    this.onSelectSession?.(sid);
    this.openTab('detail');
  }

  openTab(tab) {
    if (tab === 'detail' && !this.sid) tab = 'report';
    this.tab = tab;
    try { localStorage.setItem('kdong:drawer', tab); } catch {} // kdong: 새로고침해도 열린 채로
    $('drawer').hidden = false;
    document.dispatchEvent(new CustomEvent('panel-expand', { detail: 'drawer' }));
    document.body.classList.add('drawer-open');
    this.onLayout?.();
    for (const b of $('tabs').querySelectorAll('[data-tab]')) b.classList.toggle('on', b.dataset.tab === tab);
    clearInterval(this.timers.tab);
    this.renderTab();
    this.renderSessions();
    if (tab === 'detail') { this.loadDetail(); this.timers.tab = setInterval(() => this.loadDetail(), 3000); }
    if (tab === 'report') this.loadReport();
    if (tab === 'config') this.loadConfig();
    if (tab === 'mcp') { this.loadMcp(); this.timers.tab = setInterval(() => this.loadMcp(), 15000); }
    if (tab === 'dispatch') { this.loadDispatch(); this.timers.tab = setInterval(() => this.loadJobs(), 3000); }
    if (tab === 'agents') this.loadAgents();
  }

  closeDrawer(forget = true) {
    this.tab = null;
    if (forget) try { localStorage.removeItem('kdong:drawer'); } catch {}
    clearInterval(this.timers.tab);
    $('drawer').hidden = true;
    document.body.classList.remove('drawer-open');
    this.onLayout?.();
    this.renderSessions();
  }

  renderTab() {
    const body = $('drawer-body');
    const keep = body.scrollTop;
    const active = document.activeElement;
    const focusedSection = body.contains(active) && active.matches('summary') ? active.parentElement.dataset.section : null;
    const html = this.tab === 'detail' ? this.detailHtml()
      : this.tab === 'report' ? this.reportHtml()
      : this.tab === 'schedule' ? this.scheduleHtml()
      : this.tab === 'config' ? this.configHtml()
      : this.tab === 'mcp' ? this.mcpHtml()
      : this.tab === 'dispatch' ? this.dispatchHtml()
      : this.tab === 'agents' ? this.agentsHtml()
      : this.tab === 'events' ? this.eventsHtml(this.events) : '';
    if (this.html.drawer === html) return;
    // 작업 보내기、추가 agent 的表单正在输入时不整块重绘
    if (this.tab === 'dispatch' && body.querySelector('form')) { this.renderJobs(); return; }
    if (this.tab === 'agents' && body.querySelector('#agent-form input:focus')) return;
    if (this.tab === 'config' && body.querySelector('#cfg-text') && !this.cfgRedraw) return; // kdong: 고치는 중엔 다시 그리지 않음
    this.cfgRedraw = false;
    this.html.drawer = html;
    body.innerHTML = html;
    body.scrollTop = keep;
    if (focusedSection) body.querySelector(`details[data-section="${focusedSection}"] > summary`)?.focus({ preventScroll: true });
    if (this.errorFocusPending) {
      const el = body.querySelector('.error-focus');
      if (el) {
        body.scrollTop += el.getBoundingClientRect().top - body.getBoundingClientRect().top - 10;
        el.focus({ preventScroll: true });
        this.errorFocusPending = false;
      }
    }
  }

  // 상세
  async loadDetail() {
    if (!this.sid) return;
    const sid = this.sid;
    const target = this.errorTarget;
    try {
      const d = await getJSON(`/api/session/${encodeURIComponent(sid)}`);
      if (sid !== this.sid || target !== this.errorTarget) return;
      if (target && this.errorContext === undefined) {
        let found = d.timeline?.find((ev) => matchesError(ev, target));
        if (!found) {
          try {
            const events = await getJSON(`/api/events?sid=${encodeURIComponent(sid)}${target.seq != null ? `&seq=${target.seq}` : `&since=${target.ts}`}`);
            found = events.find((ev) => matchesError(ev, target));
          } catch { found = { unavailable: true }; }
        }
        if (sid !== this.sid || target !== this.errorTarget) return;
        this.errorContext = found || null;
      }
      this.detail = d;
      this.detailAt = Date.now();
    } catch { if (sid !== this.sid || target !== this.errorTarget) return; this.detail = { missing: true }; }
    if (this.tab === 'detail') this.renderTab();
  }

  detailHtml() {
    const d = this.detail;
    if (!d) return '<div class="empty-tip">불러오는 중…</div>';
    if (d.missing) return '<div class="empty-tip">이 세션은 이미 없음</div>';
    const now = Date.now();
    const st = STATUS[d.status] || STATUS.idle;
    const t = d.today || {};
    let h = `<h3><span class="dot" style="width:10px;height:10px;border-radius:50%;background:${st.color}"></span>${esc(displayTitle(d))}</h3>
      <div class="row">${agentTag(d.agent)}${sessionChip(d)}<span class="hint" style="margin:0">${d.guess ? '상태는 추정 · ' : ''}${fmtAgo(d.lastActivity, now)}활성</span></div>
      <div class="btns"><button class="btn" data-do="rename">이름 변경</button><button class="btn" data-do="filter" data-project="${esc(d.project)}">이 프로젝트만 보기</button></div>
      ${this.errorContextHtml()}
      ${this.taskCardHtml(d)}${this.turnSummaryHtml(d)}`;
    let technical = `<div class="kv"><span>프로젝트</span><b>${esc(pname(d.project))}</b><span>디렉터리</span><code>${esc(d.cwd || '—')}</code>
      <span>모델</span><code>${esc(d.model || '—')}</code><span>권한 모드</span><code>${esc(d.permissionMode || '—')}</code>
      <span>시작:</span><span style="color:inherit">${d.createdAt ? `${fmtClock(d.createdAt)} · ${fmtAgo(d.createdAt, now)}` : '—'}</span>
      <span>세션 ID</span><code>${esc(d.id)}</code></div>`;
    if (d.current) technical += `<div class="box"><b>도구 원본 기록</b>：${esc(d.current.tool)} · ${esc(d.current.label || '')} · 완료 ${fmtDur(now - d.current.since)}</div>`;
    if (d.subagents?.length) technical += `<div class="box"><b>서브에이전트 ${d.subagents.length} 개</b>${d.subagents.map((s) => `<br>· ${esc(s.label)} · ${fmtDur(now - s.since)}`).join('')}</div>`;
    if (d.lastError) technical += `<div class="box err" id="error-detail"><b>최근 오류 · ${fmtClock(d.lastError.ts)}</b><br>${esc(d.lastError.text || d.lastError.label || '오류 상세 없음')}<br>과거 오류가 현재도 실패 중이라는 뜻은 아님.</div>`;
    if (d.lastPrompt) technical += `<h4>최근 질문</h4><div class="box">${esc(d.lastPrompt)}</div>`;
    technical += `<h4>${this.demo ? '이번 데모 통계' : '오늘 Agent / 프로젝트 통계'}</h4><div class="hint">같은 Agent의 이 프로젝트 전체 세션 합계, 이번 턴 요약과 별개.</div><div class="mini-stats"><div><b>${t.turns || 0}</b><span>턴</span></div><div><b>${t.tools || 0}</b><span>도구 호출</span></div><div><b>${t.errors || 0}</b><span>오류</span></div><div><b>${fmtNum(t.tokens)}</b><span>tokens</span></div></div>`;
    if (d.tokens) technical += `<div class="hint">이 세션 누적 tokens: ${fmtNum(d.tokens)}</div>`;
    if (d.tools?.length) {
      technical += `<h4>도구 소요 시간</h4><table><tr><th>도구</th><th class="num">횟수</th><th class="num">평균</th><th class="num">최장</th><th class="num">오류</th></tr>${d.tools.slice(0, 12).map((x) => `<tr><td>${esc(x.tool)}</td><td class="num">${x.n}</td><td class="num">${fmtDur(x.avg)}</td><td class="num">${fmtDur(x.max)}</td><td class="num">${x.errors || ''}</td></tr>`).join('')}</table>`;
    }
    h += this.detailSection('technical', '기술 상세', '모델, 권한, 누적 통계', technical);
    h += this.detailSection('timeline', '이벤트 타임라인', `최근 ${d.timeline?.length || 0} 개 기록`, this.eventsHtml([...(d.timeline || [])].reverse(), true));
    return h;
  }

  detailSection(key, title, caption, html) {
    const open = this.sections?.get(this.sid)?.has(key);
    return `<details class="detail-section" data-section="${key}" data-detail-sid="${esc(this.sid)}"${open ? ' open' : ''}><summary><b>${esc(title)}</b><span>${esc(caption)}</span></summary><div class="detail-section-body">${html}</div></details>`;
  }

  errorContextHtml() {
    if (!this.errorTarget) return '';
    const ev = this.errorContext;
    return `<section class="error-focus box err" tabindex="-1" aria-label="알림과 연결된 오류"><b>알림과 연결된 오류</b>
      ${ev?.isError ? `<div class="hint">${esc(new Date(ev.ts).toLocaleString())} · ${esc(ev.tool || '실행')}</div><p>${esc(ev.errorText || ev.label || '오류 상세 없음')}</p>${ev.label && ev.errorText ? `<div>${esc(ev.label)}</div>` : ''}` : `<p>${ev?.unavailable ? '연결된 오류를 읽을 수 없음, 잠시 후 알림을 다시 여세요.' : '원래 오류가 이벤트 보관 범위를 넘었거나 서비스 재시작 후 기록이 바뀜. 대응 기록 없음.'}</p>`}
      <button class="btn" data-do="overview">작업 개요로</button></section>`;
  }

  taskCardHtml(d) {
    const info = stateInfo(d);
    const step = nextStep(d, { demo: this.demo, agentName: AGENT[d.agent]?.name });
    const resume = step.resume && !this.demo && AGENT[d.agent]?.resume ? `cd ${JSON.stringify(d.cwd || '.')} && ${AGENT[d.agent].resume(d.id)}` : '';
    return `<section class="task-card" aria-label="작업 카드" style="--task-color:${STATUS[d.status]?.color || '#9aa0a6'}">
      <div class="task-heading"><b>작업 카드</b><span>${esc(info.name)}</span></div>
      <div class="task-label">작업 목표</div><div class="task-goal">${esc((d.turnSummary ? d.turnSummary.prompt : d.lastPrompt) || d.title || '기록 없음')}</div>
      <div class="task-label">현재 동작</div><b class="task-action">${esc(currentAction(d))}</b>
      <p>${esc(info.text)}${d.status === 'waiting' || d.status === 'stalled' ? `<br>${esc(d.reason || '')}` : ''}</p>
      <div class="task-advice"><b>${esc(step.title)}</b><p>${esc(step.text)}</p>${step.note ? `<small>${esc(step.note)}</small>` : ''}
      ${resume ? `<button class="btn" data-do="copy" data-text="${esc(resume)}">복구 명령 복사</button>` : ''}</div>
    </section>`;
  }

  turnSummaryHtml(d) {
    const r = d.turnSummary;
    if (!r) return '<section class="turn-summary"><h4>이번 턴 실행 요약</h4><div class="hint">기록 없음</div></section>';
    const outcome = { running: '이번 턴 진행 중', unconfirmed: '종료 상태 알 수 없음', ended: '이번 턴 종료됨', interrupted: '이번 턴 중단됨', exited: '세션이 종료됐으며 이번 턴 종료 이벤트를 받지 못함', error: '이번 턴 비정상 종료' }[r.outcome] || '기록 없음';
    const date = (ts) => ts ? esc(new Date(ts).toLocaleString()) : '기록 없음';
    const confirmation = { required: '명확한 대기 기록 있음, 터미널에서 확인', suspected: '확인이 필요해 보임, 터미널 확인', review: '실행 결과 확인 필요; 종료 이벤트가 품질 충족을 뜻하지는 않음', unknown: '명확한 확인 요청 기록 없음' }[r.confirmation];
    const count = (n) => r.coverage === 'partial' && !n ? '기록 없음' : `${n} 회`;
    const records = `<div class="kv"><span>시작 시간</span><b>${date(r.startedAt)}</b><span>종료 시간</span><b>${date(r.endedAt)}</b>
      <span>중단 여부</span><b>${r.interrupted === true ? '예(중단 이벤트 있음)' : r.interrupted === false ? '중단 이벤트 기록 없음' : '기록 없음'}</b><span>추가 확인</span><b>${esc(confirmation)}</b></div>
      ${r.tools?.length ? `<div class="turn-tools">${r.tools.slice(0, 6).map((x) => `<span>${esc(x.tool)} × ${x.count}</span>`).join('')}</div>` : ''}
      ${r.recentTools?.length ? `<ol class="turn-records">${r.recentTools.map((x) => `<li><time>${fmtClock(x.ts)}</time> ${x.sub ? '서브에이전트 · ' : ''}${esc(x.label || x.tool)}</li>`).join('')}</ol>` : ''}`;
    return `<section class="turn-summary" aria-label="이번 턴 실행 요약"><h4>이번 턴 실행 요약 <span>최근 1턴만</span></h4><b class="turn-outcome">${esc(outcome)}</b>
      <div class="recap-metrics"><div><b>${r.durationMs == null ? '기록 없음' : fmtDur(r.durationMs)}</b><span>실행 시간</span></div><div><b>${count(r.toolCalls)}</b><span>도구 호출</span></div><div class="${r.toolErrors ? 'has-errors' : ''}"><b>${count(r.toolErrors)}</b><span>도구 오류</span></div></div>
      ${r.runtimeErrors ? `<div class="hint">외 ${r.runtimeErrors} 회 실행 오류; 타임라인에는 최근 기록만 표시.</div>` : ''}
      ${r.lastAction ? `<div class="hint">마지막 동작: ${esc(toolAction(r.lastAction))}</div>` : ''}
      <div class="hint">${r.coverage === 'partial' ? '기록이 불완전해 숫자는 관측된 값일 뿐임.' : '수신한 이번 턴 이벤트 기준.'}${!r.endedAt ? '종료 기록이 불완전해 시간을 계산하지 않음.' : '이번 턴 종료가 작업 품질 충족을 뜻하지는 않음.'}</div>
      ${this.detailSection('round-records', '이번 턴 기록', '시간·도구 내역', records)}</section>`;
  }

  // 통계
  async loadReport(force) {
    const r = this.report;
    if (!force && r.data && r.data.length === r.days && Date.now() - r.at < 60e3) return;
    try {
      r.data = await getJSON(`/api/report?days=${r.days}`);
      r.at = Date.now();
    } catch { r.data = []; }
    if (this.tab === 'report') this.renderTab();
  }

  reportHtml() {
    const r = this.report;
    const seg = (key, opts) => `<div class="seg">${opts.map(([v, t]) => `<button data-${key}="${v}" class="${String(r[key]) === String(v) ? 'on' : ''}">${t}</button>`).join('')}</div>`;
    let h = `<h3>통계</h3><div class="row" style="margin-top:8px">${seg('days', [[7, '최근 7일'], [30, '최근 30일']])}${seg('metric', [['turns', '턴'], ['tokens', 'tokens'], ['minutes', '작업 분']])}</div>`;
    if (!r.data) return h + '<div class="empty-tip">불러오는 중…</div>';
    const metric = r.metric;
    const val = (b) => (b?.[metric] || 0);
    const agents = this.snap?.agents?.map((a) => a.id) || Object.keys(AGENT);
    const max = Math.max(1, ...r.data.map((d) => agents.reduce((s, a) => s + val(d.byAgent?.[a]), 0)));
    const W = 380, H = 160, pad = 22, bw = (W - pad) / r.data.length;
    let bars = '';
    r.data.forEach((d, i) => {
      let y = H - 18;
      for (const a of agents) {
        const hgt = (val(d.byAgent?.[a]) / max) * (H - 34);
        if (hgt > 0) bars += `<rect x="${pad + i * bw + bw * 0.15}" y="${y - hgt}" width="${bw * 0.7}" height="${hgt}" rx="2" fill="${AGENT[a].color}"><title>${d.date} ${esc(AGENT[a].name)}：${fmtNum(val(d.byAgent?.[a]))}</title></rect>`;
        y -= hgt;
      }
      const step = r.data.length > 10 ? 5 : 1;
      if (i % step === 0 || i === r.data.length - 1) bars += `<text x="${pad + i * bw + bw / 2}" y="${H - 4}" text-anchor="middle">${d.date.slice(5).replace('-', '/')}</text>`;
    });
    const grid = [0, 0.5, 1].map((f) => { const y = H - 18 - f * (H - 34); return `<line class="grid" x1="${pad}" x2="${W}" y1="${y}" y2="${y}"/><text x="${pad - 3}" y="${y + 3}" text-anchor="end">${fmtNum(max * f)}</text>`; }).join('');
    const total = r.data.reduce((acc, d) => sum(acc, d.total), {});
    h += `<div class="big-total"><div><b>${total.turns || 0}</b><span>턴</span></div><div><b>${total.tools || 0}</b><span>도구 호출</span></div><div><b>${fmtNum(total.tokens)}</b><span>tokens</span></div><div><b>${Math.round(total.minutes || 0)}</b><span>작업 분</span></div><div><b>${total.errors || 0}</b><span>오류</span></div></div>
      <div class="legend">${agents.map((a) => `<span><i style="background:${AGENT[a].color}"></i>${esc(AGENT[a].name)}</span>`).join('')}</div>
      <svg class="chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${grid}${bars}</svg>`;
    // 프로젝트汇总
    const projects = {};
    for (const d of r.data) for (const [p, b] of Object.entries(d.byProject || {})) {
      const x = projects[p] || (projects[p] = { agents: {} });
      sum(x, b);
      for (const [a, ab] of Object.entries(b.agents || {})) x.agents[a] = sum(x.agents[a] || {}, ab);
    }
    const rows = Object.entries(projects).sort((a, b) => (b[1][metric] || 0) - (a[1][metric] || 0)).slice(0, 15);
    if (rows.length) {
      h += `<h4>프로젝트별</h4><table><tr><th>프로젝트</th><th class="num">턴</th><th class="num">도구</th><th class="num">오류</th><th class="num">tokens</th><th class="num">분</th></tr>${rows.map(([p, b]) => {
        const dots = Object.keys(b.agents).map((a) => `<span style="color:${AGENT[a]?.color}">●</span>`).join('');
        return `<tr><td>${dots} ${esc(pname(p))}</td><td class="num">${b.turns || 0}</td><td class="num">${b.tools || 0}</td><td class="num">${b.errors || ''}</td><td class="num">${fmtNum(b.tokens)}</td><td class="num">${Math.round(b.minutes || 0)}</td></tr>`;
      }).join('')}</table>`;
    } else h += '<div class="empty-tip">이 기간 기록 없음</div>';
    const cats = {};
    for (const d of r.data) for (const [k, n] of Object.entries(d.total?.cats || {})) cats[k] = (cats[k] || 0) + n;
    const ct = Object.values(cats).reduce((a, b) => a + b, 0);
    if (ct) h += `<h4>도구 유형</h4><div class="catbar" style="height:10px">${Object.keys(CAT).map((k) => (cats[k] ? `<i style="width:${(cats[k] / ct) * 100}%;background:${CAT[k].color}"></i>` : '')).join('')}</div>
      <div class="legend" style="flex-wrap:wrap">${Object.keys(CAT).filter((k) => cats[k]).map((k) => `<span><i style="background:${CAT[k].color}"></i>${CAT[k].name} ${cats[k]}</span>`).join('')}</div>`;
    return h;
  }

  // 예약
  /** kdong: 예약 작업 하나 펼치기(+스크립트·로그 불러오기) */
  async openSched(i, tab = true) {
    this.schedOpen ||= new Set(); this.schedOpen.add(i); this.schedDetail ||= {};
    if (tab) this.openTab('schedule'); else this.renderTab();
    if (tab) requestAnimationFrame(() => document.querySelector(`#drawer-body details[data-sched="${i}"]`)?.scrollIntoView({ block: 'start' }));
    try { this.schedDetail[i] = await getJSON(`/api/schedule/detail?i=${i}`, { showServerError: true }); } catch (e) { this.schedDetail[i] = { error: e.message }; }
    this.renderTab();
  }

  // kdong: 설정 파일 고치기 — 공통·봇별 CLAUDE.md, settings.json
  async loadConfig(id) {
    try { this.cfgFiles ||= await getJSON('/api/admin/files', { showServerError: true }); } catch (e) { this.cfg = { error: e.message }; this.cfgRedraw = true; this.renderTab(); return; }
    id ||= this.cfg?.id || this.cfgFiles[0]?.id;
    try { this.cfg = await getJSON(`/api/admin/file?id=${encodeURIComponent(id)}`, { showServerError: true }); } catch (e) { this.cfg = { id, error: e.message }; }
    this.cfgMsg = ''; this.cfgRedraw = true; this.renderTab();
  }
  configHtml() {
    const c = this.cfg, files = this.cfgFiles || [];
    if (!c) return '<h3>설정 파일</h3><div class="hint">불러오는 중…</div>';
    const pick = `<select id="cfg-pick">${files.map((f) => `<option value="${esc(f.id)}"${f.id === c.id ? ' selected' : ''}>${esc(f.label)}</option>`).join('')}</select>`;
    if (c.error) return `<h3>설정 파일</h3>${files.length ? pick : ''}<div class="hint">${esc(c.error)}</div>`;
    return `<h3>설정 파일</h3>${pick}<div class="hint">${esc(c.path)} · 저장하면 원본은 town/backups 에 남아요. 봇은 재시작해야 바뀐 내용을 읽어요.</div>
      <textarea id="cfg-text" class="cfg-text mono" spellcheck="false">${esc(c.text)}</textarea>
      <div class="cfg-actions"><span class="cfg-msg">${esc(this.cfgMsg || '')}</span><button class="btn" data-cfg="save">저장</button>${c.project ? `<button class="btn primary" data-cfg="restart">저장하고 ${esc(BOT_NAME[c.project] || '')} 재시작</button>` : ''}</div>`;
  }
  async saveConfig(andRestart) {
    const c = this.cfg, text = $('cfg-text')?.value, msg = (t) => { this.cfgMsg = t; const m = document.querySelector('.cfg-msg'); if (m) m.textContent = t; };
    if (!c || text == null) return;
    if (andRestart && !confirm(`${BOT_NAME[c.project]} 봇을 재시작할까요? 하던 일이 있으면 끊겨요.`)) return;
    try {
      if (text !== c.text) { const r = await postJSON('/api/admin/file', { id: c.id, text, mtime: c.mtime }); c.text = text; c.mtime = r.mtime; }
      if (andRestart) { await postJSON('/api/admin/restart', { project: c.project }); msg('저장함 · 재시작 중(10초쯤)'); } else msg('저장함');
    } catch (e) { msg(`실패: ${e.message}`); }
  }

  // kdong: 봇마다 MCP 서버·플러그인 연결 상태
  async loadMcp() {
    try { this.mcp = await getJSON('/api/mcp', { showServerError: true }); } catch (e) { this.mcp = { error: e.message }; }
    this.renderTab();
  }
  mcpHtml() {
    const m = this.mcp;
    const h = '<h3>연결</h3><div class="hint">봇마다 붙어 있는 MCP 서버와 플러그인. 초록 점 = 지금 떠 있음, 회색 = 설정만 있고 안 떠 있음, 파랑 = 원격(서버 밖) 연결.</div>';
    if (!m) return h + '<div class="hint">불러오는 중…</div>';
    if (m.error) return h + `<div class="hint">${esc(m.error)}</div>`;
    const dot = (x) => (x.remote ? 'remote' : x.running ? 'on' : 'off');
    const state = (x) => (x.disabled ? '꺼 둠' : x.remote ? '원격' : x.running ? '실행 중' : '안 떠 있음');
    return h + m.map((b) => `<div class="mcp-bot${b.alive ? '' : ' dead'}"><div class="row"><b>${esc(b.name)}</b><span class="hint">${b.alive ? '' : '세션 꺼짐'}</span></div>
      ${b.mcp.map((x) => `<div class="mcp-row"><i class="mcp-dot ${dot(x)}"></i><span>${esc(x.name)}</span><small>${state(x)}</small></div>`).join('')}
      ${b.plugins.filter((x) => x.running).map((x) => `<div class="mcp-row"><i class="mcp-dot on"></i><span>${esc(x.name)}</span><small>플러그인 · 실행 중</small></div>`).join('')}
      <div class="mcp-plugins">${b.plugins.filter((x) => !x.running).map((x) => `<span>${esc(x.name)}</span>`).join('')}</div></div>`).join('');
  }

  scheduleHtml() {
    const items = this.schedule;
    let h = '<h3>예약 작업</h3><div class="hint">로컬 crontab, launchd, Claude 예약 작업 등; agent 관련 항목이 앞에 표시.</div>';
    if (!items.length) return h + '<div class="empty-tip">예약 작업 없음</div>';
    // kdong: 누르면 펼쳐서 실행하는 스크립트 내용과 최근 로그를 보여 준다
    const det = (i) => { const d = this.schedDetail?.[i]; if (!d) return '<div class="hint">불러오는 중…</div>'; if (d.error) return `<div class="hint">${esc(d.error)}</div>`;
      return (d.scripts.map((f) => `<div class="sched-file"><b>스크립트 · ${esc(f.path)}</b><pre class="mono">${esc(f.text)}</pre></div>`).join('') || '<div class="hint">읽을 수 있는 스크립트 파일 없음</div>')
        + d.logs.map((f) => `<div class="sched-file"><b>최근 로그 · ${esc(f.path)}</b><pre class="mono">${esc(f.text) || '(비어 있음)'}</pre></div>`).join(''); };
    return h + items.map((x, i) => `<details class="sched" data-sched="${i}"${this.schedOpen?.has(i) ? ' open' : ''}><summary><div class="row"><b>${esc(x.name)}</b>${x.agentRelated ? '<span class="tag agent">agent</span>' : ''}<span class="tag${x.enabled ? '' : ' off'}">${esc(x.source)}</span></div>
      <div class="hint" style="margin-top:2px">${esc(x.human || x.schedule)}${x.next ? ` · 다음 ${fmtClock(x.next).slice(0, 5)}（${fmtAgo(2 * Date.now() - x.next).replace('전', '후')}）` : ''}${x.enabled ? '' : ' · 비활성'}</div>
      <code class="mono">${esc(x.command)}</code></summary>${this.schedOpen?.has(i) ? det(i) : ''}</details>`).join('');
  }

  // 작업 보내기
  async loadDispatch() {
    try { this.projects = await getJSON('/api/projects'); } catch { this.projects = []; }
    this.html.drawer = null;
    if (this.tab === 'dispatch') {
      const body = $('drawer-body');
      body.innerHTML = this.html.drawer = this.dispatchHtml();
    }
    this.loadJobs();
  }

  async loadJobs() {
    try { this.jobs = await getJSON('/api/jobs'); } catch { this.jobs = []; }
    if (this.tab === 'dispatch') this.renderJobs();
  }

  dispatchHtml() {
    if (this.demo) return '<h3>데모 모드</h3><div class="box">데모는 실제 작업을 보내지 않음. 먼저 데모를 종료한 뒤 작업 보내기를 사용하세요.</div>';
    const ps = this.projects || [];
    return `<h3>작업 보내기</h3><div class="hint">기존 프로젝트 디렉터리에서 헤드리스 agent 실행(<code class="mono">claude -p</code> / <code class="mono">codex exec</code>), 끝나면 자동 종료, 진행 상황은 타운에 표시됨. 받는 권한은 터미널에서 직접 실행할 때와 같음.</div>
      <form class="form"><label>누구에게</label><div class="seg" id="dispatch-agent">${Object.keys(AGENT).filter((a) => AGENT[a].resume).map((a, i) => `<button type="button" data-agent-pick="${a}" class="${i ? '' : 'on'}">${esc(AGENT[a].name)}</button>`).join('')}</div>
      <label>어느 프로젝트에서</label><select name="cwd">${ps.length ? ps.map((p) => `<option value="${esc(p.cwd)}">${esc(p.name)} — ${esc(p.cwd)}</option>`).join('') : '<option value="">(확인된 프로젝트 디렉터리 없음)</option>'}</select>
      <label>작업</label><textarea name="prompt" placeholder="예: 테스트를 돌려 실패한 케이스 수정"></textarea>
      <div class="btns"><button class="btn primary" type="submit"${ps.length ? '' : ' disabled'}>보내기</button><span class="hint" id="dispatch-msg" style="margin:0;align-self:center"></span></div></form>
      <h4>최근 보낸 작업</h4><div id="jobs"></div>`;
  }

  renderJobs() {
    const el = document.getElementById('jobs');
    if (!el) return;
    const jobs = this.jobs || [];
    const html = jobs.length ? jobs.map((j) => {
      const st = j.exitCode == null ? ['실행 중', STATUS.working.color] : j.exitCode === 0 ? ['완료', STATUS.done.color] : [`종료 코드 ${j.exitCode}`, '#d64541'];
      return `<div class="job"><div class="row">${agentTag(j.agent)}<b title="${esc(j.prompt)}">${esc(j.prompt)}</b><span class="chip" style="--c:${st[1]}">${st[0]}</span></div>
        <div class="hint" style="margin-top:3px">${esc(j.cwd)} · ${fmtAgo(j.startedAt)}${j.endedAt ? ` · 소요 ${fmtDur(j.endedAt - j.startedAt)}` : ''}</div>${j.tail ? `<pre>${esc(j.tail)}</pre>` : ''}</div>`;
    }).join('') : '<div class="empty-tip">보낸 작업 없음</div>';
    if (el.dataset.html !== html) { el.dataset.html = html; el.innerHTML = html; }
  }

  async submitDispatch(form) {
    const agent = form.querySelector('[data-agent-pick].on')?.dataset.agentPick || 'claude';
    const cwd = form.cwd.value, prompt = form.prompt.value.trim();
    const msg = document.getElementById('dispatch-msg');
    if (!prompt) { msg.textContent = '작업 내용부터 입력'; return; }
    const btn = form.querySelector('[type=submit]');
    btn.disabled = true;
    msg.textContent = '보내는 중…';
    try {
      await postJSON('/api/dispatch', { agent, cwd, prompt });
      form.prompt.value = '';
      msg.textContent = '보냄';
      this.loadJobs();
    } catch (e) { msg.textContent = e.message; }
    btn.disabled = false;
  }

  // agent：检测本机装了哪些 agent，手动추가或제거
  async loadAgents() {
    try { this.detected = await getJSON('/api/agents/detect'); } catch { this.detected = []; }
    if (this.tab === 'agents') this.renderTab();
  }

  agentsHtml() {
    if (this.demo) return '<h3>데모 모드</h3><div class="box">여기에는 모의 Agent만 표시. 데모 종료 후 실제 Agent 관리 가능.</div>';
    const list = this.detected;
    const known = new Set((list || []).map((a) => a.id));
    const added = Object.entries(AGENT).filter(([id]) => !known.has(id));
    const row = (a) => {
      const on = !!AGENT[a.id] || a.added;
      const btn = on ? (a.log ? '<span class="hint" style="margin:0">로컬 로그 읽기</span>' : `<button class="btn" data-agent-remove="${esc(a.id)}">제거</button>`)
        : `<button class="btn primary" data-agent-add="${esc(a.id)}">추가</button>`;
      const where = a.installed ? (a.path.includes('/bin/') ? `명령 찾음 <code class="mono">${esc(a.path)}</code>` : `설정 디렉터리 찾음 <code class="mono">${esc(a.path)}</code>`) : '로컬에서 못 찾음';
      return `<div class="agent-row"><i style="background:${a.color}"></i><div><b>${esc(a.name)}</b><div class="hint" style="margin:2px 0 0">${where}</div></div>${btn}</div>`;
    };
    let h = `<h3>agent</h3><div class="hint">로컬에 설치된 AI 코딩 agent를 감지합니다. 추가하면 타운에 해당 agent의 구역이 생깁니다. Claude Code와 Codex는 로컬 로그를 바로 읽고, 다른 agent는 타운으로 이벤트를 보내야 하며 방법은 아래를 참고하세요.</div>`;
    h += list ? list.map(row).join('') : '<div class="empty-tip">감지 중…</div>';
    if (added.length) h += `<h4>직접 추가한 것</h4>${added.map(([id, a]) => row({ id, name: a.name, color: a.color, installed: false, path: '', added: true, log: false }).replace('로컬에서 못 찾음', `식별자 <code class="mono">${esc(id)}</code>`)).join('')}`;
    h += `<h4>다른 agent 추가</h4><form class="form" id="agent-form"><label>이름</label><input name="name" placeholder="예: 내 스크립트 agent" maxlength="24">
      <label>색상</label><input name="color" type="color" value="#4aa3df">
      <div class="btns"><button class="btn primary" type="submit">추가</button><span class="hint" id="agent-msg" style="margin:0;align-self:center"></span></div></form>
      <h4>타운에 이벤트 보내는 방법</h4><div class="hint">hook 지원 agent: hook 설정에서 호출 <code class="mono">node scripts/hook.js &lt;식별자&gt;</code>. 다른 프로그램: 다음으로 전송  <code class="mono">POST /api/ingest</code> 이벤트 전송, 형식은 README 참고.</div>`;
    return h;
  }

  async changeAgent(kind, id) {
    try {
      if (kind === 'add') { const a = this.detected?.find((x) => x.id === id); await postJSON('/api/agents', { id, name: a?.name, color: a?.color }); }
      else await postJSON('/api/agents/remove', { id });
      if (kind === 'remove') delete AGENT[id];
    } catch (e) { this.toast({ kind: 'error', title: kind === 'add' ? '추가 실패' : '제거 실패', body: e.message }); }
    this.loadAgents();
  }

  async addAgent(form) {
    const name = form.name.value.trim();
    const msg = document.getElementById('agent-msg');
    if (!name) { msg.textContent = '이름부터 입력'; return; }
    // 식별자由이름生成；이름里没有英文字母或数字时（比如纯中文），用时间戳兜底
    const id = name.toLowerCase().replace(/[^a-z0-9_.-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32) || `agent-${Date.now().toString(36)}`;
    try {
      await postJSON('/api/agents', { id, name, color: form.color.value });
      form.name.value = '';
      msg.textContent = `추가됨, 식별자 ${id}`;
    } catch (e) { msg.textContent = e.message; }
    this.loadAgents();
  }

  // 이벤트
  pushEvent(ev) {
    this.events.unshift(ev);
    if (this.events.length > 200) this.events.length = 200;
    if (this.tab === 'events' && !this.timers.ev) this.timers.ev = setTimeout(() => { this.timers.ev = null; this.renderTab(); }, 400);
  }

  eventsHtml(list, inDetail) {
    if (!list.length) return '<div class="empty-tip">이벤트 없음, agent가 일하면 여기가 움직이기 시작함</div>';
    const names = new Map((this.snap?.sessions || []).map((s) => [s.id, displayTitle(s)]));
    return `${inDetail ? '' : '<h3>실시간 이벤트</h3><div class="hint">최근 200건, 오류를 누르면 관련 기록으로 바로 이동.</div>'}<ul class="tl">${list.map((ev) => `<li${inDetail ? '' : ` data-sid="${esc(ev.sid)}"${ev.isError ? ` data-event-target="${esc(JSON.stringify({ seq: ev.seq, ts: ev.ts, toolId: ev.toolId }))}"` : ''} style="cursor:pointer"`}><time>${fmtClock(ev.ts)}</time><i class="ic" style="background:${eventColor(ev)}"></i>
      <div class="tx${ev.isError ? ' err' : ''}">${inDetail ? '' : `<span class="who">${esc(AGENT[ev.agent]?.name || ev.agent)} · ${esc(names.get(ev.sid) || pname(ev.project))}：</span>`}${esc(eventText(ev))}</div></li>`).join('')}</ul>`;
  }

  onDrawerClick(e) {
    const t = e.target;
    const add = t.closest('[data-agent-add]'), del = t.closest('[data-agent-remove]');
    if (add || del) return this.changeAgent(add ? 'add' : 'remove', (add || del).dataset.agentAdd || del.dataset.agentRemove);
    const days = t.closest('[data-days]'), metric = t.closest('[data-metric]');
    if (days) { this.report.days = +days.dataset.days; this.html.drawer = null; this.renderTab(); this.loadReport(true); return; }
    if (metric) { this.report.metric = metric.dataset.metric; this.renderTab(); return; }
    const pick = t.closest('[data-agent-pick]');
    if (pick) { for (const b of pick.parentElement.children) b.classList.toggle('on', b === pick); return; }
    const act = t.closest('[data-do]');
    if (act?.dataset.do === 'overview') {
      this.errorTarget = null; this.errorContext = undefined; this.renderTab(); $('drawer-body').scrollTop = 0; return;
    }
    if (act?.dataset.do === 'rename' && this.detail) {
      const name = prompt('이 세션에 알아보기 쉬운 이름 지정(이 브라우저에만 저장, 비우면 원래 이름)', displayTitle(this.detail));
      if (name !== null) { rename(this.detail.id, name.trim()); this.html = {}; this.renderSessions(); this.renderTab(); }
    } else if (act?.dataset.do === 'copy') {
      navigator.clipboard?.writeText(act.dataset.text).then(() => { act.textContent = '복사됨'; setTimeout(() => (act.textContent = '복구 명령 복사'), 1500); });
    } else if (act?.dataset.do === 'filter') this.setFilter({ project: act.dataset.project });
    const ev = t.closest('li[data-sid]');
    if (ev) this.openDetail(ev.dataset.sid, ev.dataset.eventTarget ? JSON.parse(ev.dataset.eventTarget) : null);
  }

  // ---------- 提示 ----------
  toast({ kind, title, body, sid, target, guess }) {
    const key = `${kind}:${sid}:${title}`;
    const now = Date.now();
    if (now - (this.toastsShown.get(key) || 0) < 3000) return;
    this.toastsShown.set(key, now);
    const color = kind === 'wait' ? STATUS.waiting.color : kind === 'done' ? STATUS.done.color : kind === 'error' ? '#d64541' : kind === 'stalled' ? STATUS.stalled.color : '#3b7ddd';
    const el = document.createElement('div');
    el.className = `toast${guess ? ' low-priority' : ''}`;
    el.style.setProperty('--c', color);
    if (sid) { el.dataset.sid = sid; el.tabIndex = 0; el.setAttribute('role', 'button'); el.setAttribute('aria-label', `${title}, 세션 상세 열기`); }
    if (target) el.dataset.eventTarget = JSON.stringify(target);
    el.innerHTML = `<b>${esc(title)}</b>${body ? `<span>${esc(body)}</span>` : ''}`;
    const box = $('toasts');
    box.prepend(el);
    while (box.children.length > 4) box.lastChild.remove();
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 300); }, kind === 'wait' ? 9000 : 5000);
  }

  tip(x, y, html) {
    const el = $('tooltip');
    if (x == null) { el.hidden = true; return; }
    el.hidden = false;
    if (el.dataset.html !== html) { el.dataset.html = html; el.innerHTML = html; }
    const w = el.offsetWidth, h = el.offsetHeight;
    el.style.left = `${Math.min(innerWidth - w - 8, x + 14)}px`;
    el.style.top = `${Math.min(innerHeight - h - 8, y + 14)}px`;
  }

  replayBar(st) {
    const el = $('replay');
    if (!st) { el.hidden = true; return; }
    el.hidden = false;
    $('replay-clock').textContent = fmtClock(st.clock);
    $('replay-progress').style.width = `${(st.progress * 100).toFixed(1)}%`;
    for (const b of el.querySelectorAll('[data-speed]')) b.classList.toggle('on', +b.dataset.speed === st.speed);
  }
}
