import { BOT_NAME } from './groups.js';
import { getJSON } from './api.js';
import { AGENT, esc, displayTitle, STATUS } from './util.js';
import { currentAction, stateInfo, nextStep } from './task.js';

const ACTIVE = new Set(['working', 'waiting', 'stalled']);
export function inspectorSessions(snap, { mode, agent, project }) {
  return (snap?.sessions || []).filter((s) => s.agent === agent && (mode === 'agent' ? ACTIVE.has(s.status) : project && s.project === project))
    .sort((a, b) => (mode === 'agent' ? ({ working: 0, waiting: 1, stalled: 2 }[a.status] - { working: 0, waiting: 1, stalled: 2 }[b.status]) : 0) || b.lastActivity - a.lastActivity);
}
const when = (ts) => ts == null ? '시간 기록 없음' : new Date(ts).toLocaleString();

export class Inspector {
  constructor({ onOpen, onCollaborate } = {}) {
    this.onOpen = onOpen;
    this.root = document.getElementById('inspector');
    this.body = document.getElementById('inspector-body');
    this.title = document.getElementById('inspector-title');
    this.select = document.getElementById('inspector-session');
    this.collaborate = document.getElementById('inspector-collaborate');
    this.collaborate.addEventListener('click', () => onCollaborate?.(this.sid));
    this.context = null;
    this.snap = null;
    this.epoch = 0;
    this.select.addEventListener('change', () => this.choose(this.select.value));
    document.getElementById('inspector-close').addEventListener('click', () => this.close());
    this.body.addEventListener('click', (e) => {
      if (e.target.closest('[data-history-older]')) this.loadOlder();
      if (e.target.closest('[data-history-retry]')) this.refresh();
      const recent = e.target.closest('[data-history-session]');
      if (recent) this.openWorkshop(this.context.agent, recent.dataset.project, recent.dataset.historySession);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.context) { e.stopPropagation(); this.close(); }
    });
  }

  setState(snap) {
    this.snap = snap;
    if (!this.context) return;
    const list = inspectorSessions(snap, this.context);
    this.renderOptions(list);
    if (this.sid && !list.some((s) => s.id === this.sid)) this.choose(list[0]?.id || '');
    else if (!this.sid && list.length) this.choose(list[0].id);
    else if (!list.length) this.renderEmpty();
  }

  openWorkshop(agent, project, sid) { this.open({ mode: 'workshop', agent, project }, sid); }
  openAgent(agent) { this.open({ mode: 'agent', agent }); }

  open(context, sid) {
    if (!this.context) this.returnFocus = document.activeElement;
    this.context = context;
    this.onOpen?.();
    this.root.hidden = false;
    document.dispatchEvent(new CustomEvent('panel-expand', { detail: 'inspector' }));
    this.title.textContent = context.mode === 'agent' ? `${AGENT[context.agent]?.name || context.agent} · 현재 작업과 지시` : `${context.project || '빈 작업장'} · 지난 대화`;
    document.getElementById('inspector-description').textContent = context.mode === 'agent'
      ? '처리 중인 작업, 사용자 지시, 기록된 공개 동작 표시.'
      : '작업장은 프로젝트에 대응; 세션이 여러 개면 전환해 각자의 대화 기록 확인.';
    const list = inspectorSessions(this.snap, context);
    this.renderOptions(list);
    this.choose(list.find((s) => s.id === sid)?.id || list[0]?.id || '');
    this.title.focus({ preventScroll: true });
    clearInterval(this.timer);
    this.timer = setInterval(() => this.refresh(), 3000);
  }

  close() {
    if (!this.context) return;
    this.context = null;
    this.epoch++;
    clearInterval(this.timer);
    this.root.hidden = true;
    this.body.replaceChildren();
    if (this.returnFocus?.isConnected) this.returnFocus.focus({ preventScroll: true });
  }

  renderOptions(list) {
    const html = list.map((s) => `<option value="${esc(s.id)}">${esc(displayTitle(s))} · ${STATUS[s.status]?.text || s.status} · ${esc(when(s.createdAt))}</option>`).join('');
    if (this.optionsHtml !== html) { this.select.innerHTML = html; this.optionsHtml = html; }
    this.select.disabled = !list.length;
    if (list.some((s) => s.id === this.sid)) this.select.value = this.sid;
    document.getElementById('inspector-count').textContent = this.context.mode === 'agent' ? `${list.length} 개 진행 중 세션` : `${list.length} 개 발견된 세션`;
  }

  choose(sid) {
    this.sid = sid;
    this.collaborate.disabled = !this.snap?.sessions.find((s) => s.id === sid)?.cwd;
    this.epoch++;
    this.messages = [];
    this.page = null;
    this.detail = null;
    this.rendered = '';
    if (!sid) { this.renderEmpty(); return; }
    this.select.value = sid;
    this.body.innerHTML = '<div class="empty-tip">세션 기록 읽는 중…</div>';
    this.refresh();
  }

  renderEmpty() {
    const ctx = this.context;
    if (!ctx) return;
    const recent = (this.snap?.sessions || []).filter((s) => s.agent === ctx.agent).slice(0, 3);
    const html = `<div class="inspector-empty"><b>${ctx.mode === 'agent' ? '실행 중인 작업 기록 없음' : ctx.project ? '이 프로젝트에 선택 가능한 세션 없음' : '이 작업장은 프로젝트와 연결되지 않음'}</b>${ctx.mode === 'agent' ? '<p>종료된 작업을 생각 중으로 표시하지 않음.</p>' : ''}
      ${ctx.mode === 'agent' && recent.length ? `<div class="hint">최근 세션, 기록 보기 가능: </div>${recent.map((s) => `<button class="btn" data-history-session="${esc(s.id)}" data-project="${esc(s.project)}">${esc(displayTitle(s))}</button>`).join('')}` : '<p>해당 Agent로 작업을 실행하면 여기서 발견된 세션 확인 가능.</p>'}</div>`;
    if (html !== this.rendered) { this.body.innerHTML = html; this.rendered = html; }
  }

  async refresh() {
    if (!this.context || !this.sid) return;
    const epoch = this.epoch, sid = this.sid;
    if (this.pending === epoch) return;
    this.pending = epoch;
    try {
      const [detail, page] = await Promise.all([getJSON(`/api/session/${encodeURIComponent(sid)}`), getJSON(`/api/session/${encodeURIComponent(sid)}/messages`)]);
      if (!this.context || this.epoch !== epoch) return;
      if (this.page?.version === page.version) {
        const map = new Map(this.messages.map((m) => [m.id, m]));
        for (const m of page.messages) map.set(m.id, m);
        this.messages = [...map.values()].sort((a, b) => a.id - b.id).slice(-800);
        page.hasMore = this.page.hasMore; page.nextBefore = this.page.nextBefore;
      } else this.messages = page.messages;
      this.detail = detail; this.page = page;
      this.render();
    } catch {
      if (this.context && this.epoch === epoch && !this.detail) this.body.innerHTML = '<div class="empty-tip">세션을 읽을 수 없음, 로컬 서비스가 실행 중인지 확인.<br><button class="btn" data-history-retry>재시도</button></div>';
    } finally { if (this.pending === epoch) this.pending = null; }
  }

  async loadOlder() {
    if (!this.page?.hasMore || this.loadingOlder === this.epoch) return;
    const epoch = this.epoch;
    this.loadingOlder = epoch;
    const button = this.body.querySelector('[data-history-older]'); if (button) button.disabled = true;
    try {
      const page = await getJSON(`/api/session/${encodeURIComponent(this.sid)}/messages?before=${this.page.nextBefore}`);
      if (!this.context || this.epoch !== epoch) return;
      if (page.version !== this.page.version) { this.page = null; await this.refresh(); return; }
      const map = new Map([...page.messages, ...this.messages].map((m) => [m.id, m]));
      this.messages = [...map.values()].sort((a, b) => a.id - b.id);
      this.page = { ...page, latestInstruction: this.page.latestInstruction };
      this.render(true);
    } catch { if (button?.isConnected) { button.textContent = '읽기 실패, 클릭해 재시도'; button.disabled = false; } }
    finally { if (this.loadingOlder === epoch) this.loadingOlder = null; }
  }

  render(prepend = false) {
    const { mode } = this.context;
    const d = this.detail, p = this.page;
    const agentName = AGENT[d.agent]?.name || d.agent;
    const instruction = p.latestInstruction;
    const step = nextStep(d, { demo: this.snap?.mode === 'demo', agentName });
    const html = mode === 'agent' ? `<section class="agent-work"><div class="row"><span class="chip" style="--c:${STATUS[d.status]?.color || '#999'}">${esc(stateInfo(d).name)}</span><span>${esc(BOT_NAME[d.project] || d.project)}</span></div>
      <h3>${esc(d.turnSummary?.prompt || d.lastPrompt || displayTitle(d))}</h3><div class="work-action">${esc(currentAction(d))}</div><p class="hint">${esc(step.text)}</p>
      <h4>최근 사용자 지시${instruction?.truncated ? '(내용이 길어 잘림)' : !instruction ? '(로그 요약만)' : '(로그 기록)'}</h4><div class="instruction-text">${esc(instruction?.text || d.lastPrompt || '지시 기록 없음')}</div>
      ${this.messages.filter((m) => m.role === 'assistant').length ? `<h4>최근 공개 답변 / 진행 상황</h4>${this.messageHtml(this.messages.filter((m) => m.role === 'assistant').at(-1), agentName)}` : '<p class="hint">공개 답변 기록 없음.</p>'}
      ${p.notice ? `<p class="inspector-note">${esc(p.notice)}</p>` : ''}
      <p class="inspector-note">로그의 사용자 지시와 공개 기록만 표시하며 내부 추론이나 추측성 사고 과정은 표시하지 않음.</p></section>`
      : `<div class="history-toolbar"><span>${esc(agentName)} · ${esc(displayTitle(d))}</span>${p.hasMore ? '<button class="btn" data-history-older>이전 대화 불러오기</button>' : ''}</div>
      ${p.notice ? `<p class="inspector-note">${esc(p.notice)}</p>` : ''}
      <div class="chat-list">${this.messages.length ? this.messages.map((m) => this.messageHtml(m, agentName)).join('') : '<div class="empty-tip">대화 본문 기록 없음. 도구 호출만 있을 때는 사용자와 Agent의 채팅을 만들어 내지 않음.</div>'}</div>
      <p class="inspector-note">출처: ${esc(p.source || (this.snap?.mode === 'demo' ? '격리된 데모 메시지' : '로컬 연동 메시지'))} · 사용자 메시지와 어시스턴트 공개 답변만.</p>`;
    if (html === this.rendered) return;
    const scroll = this.body.scrollTop, height = this.body.scrollHeight;
    const atEnd = height - scroll - this.body.clientHeight < 80;
    this.body.innerHTML = html;
    this.rendered = html;
    this.body.scrollTop = prepend ? scroll + this.body.scrollHeight - height : mode === 'workshop' && atEnd ? this.body.scrollHeight : scroll;
  }

  messageHtml(m, agentName) {
    return `<article class="chat-message ${m.role}" data-message-id="${m.id}"><header><b>${m.role === 'user' ? '사용자' : esc(agentName)}${m.kind === 'commentary' ? ' · 공개 진행 상황' : ''}</b><time>${esc(when(m.ts))}</time></header><div>${esc(m.text)}</div>${m.truncated ? '<small>단일 항목이 길어 앞 64,000자만 표시.</small>' : ''}</article>`;
  }
}
