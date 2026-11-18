import { getJSON } from './api.js';
import { AGENT, esc, displayTitle, STATUS } from './util.js';
import { currentAction, stateInfo, nextStep } from './task.js';

const ACTIVE = new Set(['working', 'waiting', 'stalled']);
export function inspectorSessions(snap, { mode, agent, project }) {
  return (snap?.sessions || []).filter((s) => s.agent === agent && (mode === 'agent' ? ACTIVE.has(s.status) : project && s.project === project))
    .sort((a, b) => (mode === 'agent' ? ({ working: 0, waiting: 1, stalled: 2 }[a.status] - { working: 0, waiting: 1, stalled: 2 }[b.status]) : 0) || b.lastActivity - a.lastActivity);
}
const when = (ts) => ts == null ? '暂无时间记录' : new Date(ts).toLocaleString();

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
    this.title.textContent = context.mode === 'agent' ? `${AGENT[context.agent]?.name || context.agent} · 当前任务与指令` : `${context.project || '空闲车间'} · 历史对话`;
    document.getElementById('inspector-description').textContent = context.mode === 'agent'
      ? '展示正在处理的任务、用户指令与已记录的公开动作。'
      : '车间对应项目；有多个会话时，可切换查看各自的对话记录。';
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
    document.getElementById('inspector-count').textContent = this.context.mode === 'agent' ? `${list.length} 个进行中的会话` : `${list.length} 个已发现的会话`;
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
    this.body.innerHTML = '<div class="empty-tip">正在读取会话记录…</div>';
    this.refresh();
  }

  renderEmpty() {
    const ctx = this.context;
    if (!ctx) return;
    const recent = (this.snap?.sessions || []).filter((s) => s.agent === ctx.agent).slice(0, 3);
    const html = `<div class="inspector-empty"><b>${ctx.mode === 'agent' ? '暂未记录正在执行的任务' : ctx.project ? '这个项目暂无可选会话' : '这个车间尚未关联项目'}</b>${ctx.mode === 'agent' ? '<p>不会将已结束的任务显示为正在思考。</p>' : ''}
      ${ctx.mode === 'agent' && recent.length ? `<div class="hint">最近会话，可查看历史：</div>${recent.map((s) => `<button class="btn" data-history-session="${esc(s.id)}" data-project="${esc(s.project)}">${esc(displayTitle(s))}</button>`).join('')}` : '<p>打开对应 Agent 执行任务后，可在这里查看已发现的会话。</p>'}</div>`;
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
      if (this.context && this.epoch === epoch && !this.detail) this.body.innerHTML = '<div class="empty-tip">暂时无法读取会话，请确认本地服务仍在运行。<br><button class="btn" data-history-retry>重试</button></div>';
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
    } catch { if (button?.isConnected) { button.textContent = '读取失败，点击重试'; button.disabled = false; } }
    finally { if (this.loadingOlder === epoch) this.loadingOlder = null; }
  }

  render(prepend = false) {
    const { mode } = this.context;
    const d = this.detail, p = this.page;
    const agentName = AGENT[d.agent]?.name || d.agent;
    const instruction = p.latestInstruction;
    const step = nextStep(d, { demo: this.snap?.mode === 'demo', agentName });
    const html = mode === 'agent' ? `<section class="agent-work"><div class="row"><span class="chip" style="--c:${STATUS[d.status]?.color || '#999'}">${esc(stateInfo(d).name)}</span><span>${esc(d.project)}</span></div>
      <h3>${esc(d.turnSummary?.prompt || d.lastPrompt || displayTitle(d))}</h3><div class="work-action">${esc(currentAction(d))}</div><p class="hint">${esc(step.text)}</p>
      <h4>最近用户指令${instruction?.truncated ? '（内容较长，已截断）' : !instruction ? '（仅日志摘要）' : '（日志记录）'}</h4><div class="instruction-text">${esc(instruction?.text || d.lastPrompt || '暂无指令记录')}</div>
      ${this.messages.filter((m) => m.role === 'assistant').length ? `<h4>最近公开回复 / 进展</h4>${this.messageHtml(this.messages.filter((m) => m.role === 'assistant').at(-1), agentName)}` : '<p class="hint">尚无公开回复记录。</p>'}
      ${p.notice ? `<p class="inspector-note">${esc(p.notice)}</p>` : ''}
      <p class="inspector-note">这里只展示日志中的用户指令和公开记录，不展示内部推理或推测思考过程。</p></section>`
      : `<div class="history-toolbar"><span>${esc(agentName)} · ${esc(displayTitle(d))}</span>${p.hasMore ? '<button class="btn" data-history-older>加载更早对话</button>' : ''}</div>
      ${p.notice ? `<p class="inspector-note">${esc(p.notice)}</p>` : ''}
      <div class="chat-list">${this.messages.length ? this.messages.map((m) => this.messageHtml(m, agentName)).join('') : '<div class="empty-tip">暂无对话正文记录。只有工具调用时，不会补造用户与 Agent 的聊天。</div>'}</div>
      <p class="inspector-note">来源：${esc(p.source || (this.snap?.mode === 'demo' ? '隔离演示消息' : '本机接入消息'))} · 仅用户消息与助手公开回复。</p>`;
    if (html === this.rendered) return;
    const scroll = this.body.scrollTop, height = this.body.scrollHeight;
    const atEnd = height - scroll - this.body.clientHeight < 80;
    this.body.innerHTML = html;
    this.rendered = html;
    this.body.scrollTop = prepend ? scroll + this.body.scrollHeight - height : mode === 'workshop' && atEnd ? this.body.scrollHeight : scroll;
  }

  messageHtml(m, agentName) {
    return `<article class="chat-message ${m.role}" data-message-id="${m.id}"><header><b>${m.role === 'user' ? '用户' : esc(agentName)}${m.kind === 'commentary' ? ' · 公开进展' : ''}</b><time>${esc(when(m.ts))}</time></header><div>${esc(m.text)}</div>${m.truncated ? '<small>单条内容较长，仅显示前 64,000 字符。</small>' : ''}</article>`;
  }
}
