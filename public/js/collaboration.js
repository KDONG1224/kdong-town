import { getJSON, postJSON } from './api.js';
import { AGENT, displayTitle, esc } from './util.js';

const get = (name) => document.getElementById('collab-' + name);
const names = { codex: 'Codex', claude: 'Claude Code' };
const agentName = (id) => names[id] || AGENT[id]?.name || id;
const states = { queued: '等待执行', running: '处理中', answered: '已回复', failed: '执行失败' };

export class CollaborationPanel {
  constructor({ onOpen, onResult }) {
    this.root = document.getElementById('collaboration');
    this.onOpen = onOpen;
    this.onResult = onResult;
    this.epoch = 0;
    get('close').onclick = () => this.close();
    get('source').onchange = (e) => this.selectSource(e.target.value);
    get('save').onclick = () => this.saveMemory();
    get('reload').onclick = () => { this.loadMemory(); this.status('已载入最新记忆。'); };
    get('memory').oninput = () => { this.invalidate(); this.updateControls(); };
    get('target').onchange = () => { this.invalidate(); this.updateControls(); };
    get('form').addEventListener('input', () => this.invalidate());
    get('form').onsubmit = (e) => { e.preventDefault(); this.prepare(); };
    get('unlink').onclick = () => this.link(null);
    get('send').onclick = () => this.send();
    get('history').onclick = (e) => this.handleHistory(e.target.closest('button'));
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !this.root.hidden) { e.stopPropagation(); this.close(); }
    });
  }

  setState(snap) {
    this.sources = snap.sessions.filter((s) => s.cwd);
    if (this.root.hidden) return;
    this.renderSources();
    if (!this.sid || !this.sources.some((s) => s.id === this.sid)) {
      const next = this.sources[0]?.id || '';
      if (this.sid !== next) this.selectSource(next);
    }
  }

  open(sid, returnFocus = document.activeElement) {
    this.returnFocus = returnFocus;
    this.onOpen?.();
    this.root.hidden = false;
    document.dispatchEvent(new CustomEvent('panel-expand', { detail: 'collaboration' }));
    this.renderSources();
    this.selectSource(this.sources?.find((s) => s.id === sid)?.id || this.sources?.[0]?.id || '');
    get('title').focus({ preventScroll: true });
    clearInterval(this.timer);
    this.timer = setInterval(() => this.refresh(), 4000);
  }

  close() {
    if (this.root.hidden) return;
    this.root.hidden = true;
    this.epoch++;
    clearInterval(this.timer);
    if (this.returnFocus?.isConnected) this.returnFocus.focus({ preventScroll: true });
  }

  renderSources() {
    const options = (this.sources || []).map((s) => {
      const label = s.project + ' · ' + agentName(s.agent) + ' · ' + displayTitle(s);
      return '<option value="' + esc(s.id) + '" title="' + esc(s.cwd) + '">' + esc(label) + '</option>';
    }).join('');
    if (this.sourceOptions !== options) {
      get('source').innerHTML = options || '<option>暂无项目会话</option>';
      this.sourceOptions = options;
    }
    get('source').disabled = !options || this.busy;
    if (this.sid) get('source').value = this.sid;
  }

  selectSource(sid) {
    this.epoch++;
    this.sid = sid;
    this.data = null;
    this.busy = false;
    this.invalidate();
    this.link(null);
    this.memoryRevision = null;
    this.savedMemory = '';
    get('source').value = sid;
    get('source').disabled = !sid;
    get('memory').value = '';
    get('memory-block').open = false;
    get('instruction').value = '';
    get('recent').checked = false;
    const source = this.sources?.find((s) => s.id === sid);
    get('target').value = source?.agent === 'codex' ? 'claude' : 'codex';
    get('workspace').hidden = true;
    get('history').replaceChildren();
    this.historyHtml = null;
    this.status(sid ? '正在读取项目协作记录…' : '打开有项目目录的会话，或进入演示模式体验协作。');
    this.refresh();
  }

  status(text, error = false) {
    get('status').textContent = text;
    get('status').classList.toggle('error', error);
  }

  async refresh() {
    if (!this.sid || this.root.hidden || this.busy) return;
    const epoch = this.epoch;
    if (this.refreshing === epoch) return;
    this.refreshing = epoch;
    try {
      const data = await getJSON('/api/collaboration?sid=' + encodeURIComponent(this.sid), { showServerError: true });
      if (epoch !== this.epoch || this.busy) return;
      if (!this.data) this.status('');
      this.data = data;
      get('workspace').hidden = false;
      get('scope').textContent = (data.demo ? '模拟协作 · ' : '只读协作 · ') + data.project.cwd;
      if (this.memoryRevision === null || get('memory').value === this.savedMemory) this.loadMemory();
      this.updateControls();
      this.renderHistory();
    } catch (error) {
      if (epoch === this.epoch && !this.data) this.status(error.message, true);
    } finally {
      if (this.refreshing === epoch) this.refreshing = null;
    }
  }

  loadMemory() {
    this.memoryRevision = this.data.project.revision;
    this.savedMemory = this.data.project.memory;
    get('memory').value = this.savedMemory;
    this.updateControls();
  }

  updateControls() {
    if (!this.data) return;
    const installed = this.data.capabilities[get('target').value]?.installed;
    const dirty = get('memory').value !== this.savedMemory;
    const changed = this.memoryRevision !== this.data.project.revision;
    get('capability').textContent = this.data.demo ? '模拟回复' : installed ? '独立会话 · 讨论与评审' : '需安装并登录此 Agent';
    get('revision').textContent = 'v' + this.data.project.revision;
    get('save').disabled = this.busy || !dirty || changed;
    get('reload').hidden = !changed;
    get('prepare').disabled = this.busy || dirty;
    get('prepare').title = dirty ? '请先保存记忆' : '';
    get('send').disabled = this.busy || !this.draft || !this.data.capabilities[this.draft.target]?.installed;
    get('source').disabled = this.busy;
    get('memory').disabled = this.busy;
    get('reload').disabled = this.busy;
    get('target').disabled = this.busy;
    get('instruction').disabled = this.busy;
    get('recent').disabled = this.busy;
    get('unlink').disabled = this.busy;
  }

  async run(action, body, apply, pending) {
    if (this.busy) return;
    const epoch = this.epoch;
    this.busy = true;
    this.updateControls();
    this.status(pending);
    try {
      const result = await postJSON('/api/collaboration/' + action, body);
      if (this.epoch !== epoch) return;
      this.status('');
      apply(result);
    } catch (error) {
      if (this.epoch === epoch) this.status(error.message, true);
    } finally {
      if (this.epoch === epoch) {
        this.busy = false;
        this.updateControls();
        this.refresh();
      }
    }
  }

  saveMemory() {
    return this.run('memory', {
      sid: this.sid, memory: get('memory').value, revision: this.memoryRevision,
    }, (project) => {
      Object.assign(this.data.project, project);
      this.loadMemory();
      this.invalidate();
      this.status('共享记忆已保存。');
    }, '正在保存共享记忆…');
  }

  invalidate() {
    this.draft = null;
    get('preview').hidden = true;
  }

  prepare() {
    if (get('prepare').disabled) return;
    return this.run('prepare', {
      sid: this.sid, target: get('target').value, instruction: get('instruction').value,
      includeRecent: get('recent').checked, parentId: this.parent?.id,
    }, (draft) => {
      this.draft = draft;
      get('preview-title').textContent = '发送给 ' + agentName(draft.target) + ' · 记忆 v' + draft.context.memoryRevision;
      get('prompt').textContent = draft.prompt;
      get('preview').hidden = false;
      get('preview-title').focus();
    }, '正在生成交接预览…');
  }

  send() {
    if (!this.draft || get('send').disabled) return;
    return this.run('send', { id: this.draft.id }, () => {
      this.invalidate();
      this.link(null);
      get('instruction').value = '';
      this.status('任务已发送。回复会出现在交接记录中。');
      get('history').scrollIntoView({ block: 'nearest' });
    }, '正在发送…');
  }

  link(item) {
    this.parent = item;
    get('parent').hidden = !item;
    get('parent-text').textContent = item ? '附带 ' + agentName(item.target) + ' 的上一棒回复' : '';
    this.invalidate();
  }

  handleHistory(button) {
    if (!button || this.busy) return;
    const item = this.data?.handoffs.find((record) => record.id === button.dataset.id);
    if (!item) return;
    if (button.dataset.action === 'result') return this.onResult?.(item.resultSid);
    if (button.dataset.action === 'relay') {
      this.link(item);
      get('target').value = item.target === 'codex' ? 'claude' : 'codex';
      get('instruction').value = '请复核上一棒的结论，指出遗漏和下一步。';
      this.updateControls();
      get('instruction').focus();
    } else {
      const memory = get('memory');
      const appended = [memory.value, '来自 ' + agentName(item.target) + ' 的协作回复\n' + item.answer].filter(Boolean).join('\n\n');
      get('memory-block').open = true;
      memory.focus();
      if (appended.length > memory.maxLength) {
        this.status('共享记忆最多 8,000 字符。请先整理记忆，或手动摘录回复。', true);
        return;
      }
      memory.value = appended;
      this.invalidate();
      this.updateControls();
      this.status('已填入记忆编辑框，可修改后保存。');
    }
  }

  renderHistory() {
    const records = this.data.handoffs.filter((item) => item.status !== 'draft');
    const html = records.map((item) => {
      const chain = esc(agentName(item.sourceAgent) + ' → ' + agentName(item.target));
      const action = (kind, title) => '<button class="btn" data-action="' + kind + '" data-id="' + esc(item.id) + '">' + title + '</button>';
      const count = item.context.messages.length;
      const context = [
        item.context.goal && '来源指令\n' + item.context.goal,
        item.context.memory && '共享记忆 v' + item.context.memoryRevision + '\n' + item.context.memory,
        ...item.context.messages.map((m) => (m.role === 'user' ? '用户' : 'Agent') + '\n' + m.text),
        item.context.previousReply && '上一棒回复\n' + item.context.previousReply,
      ].filter(Boolean).join('\n\n');
      return '<article class="collab-record" data-record="' + esc(item.id) + '">' +
        '<header><b>' + chain + '</b><span class="collab-pill ' + item.status + '">' + states[item.status] + '</span></header>' +
        '<p>' + esc(item.instruction) + '</p><small>' + esc(new Date(item.sentAt).toLocaleString()) +
        ' · 记忆 v' + item.context.memoryRevision + ' · ' + count + ' 条消息' + (item.parentId ? ' · 接力' : '') + '</small>' +
        (context ? '<details data-fold="context"><summary>查看交接上下文</summary><div class="collab-text">' + esc(context) + '</div></details>' : '') +
        (item.error ? '<p class="collab-status error">' + esc(item.error) + '</p>' : '') +
        (item.answer ? '<details data-fold="answer"' + (item === records[0] ? ' open' : '') + '><summary>回复' + (item.truncated ? '（已截断）' : '') + '</summary><div class="collab-text">' +
          esc(item.answer) + '</div><div class="collab-actions">' + action('relay', '接力给另一位 Agent') + action('memory', '整理进共享记忆') +
          (this.sources?.some((s) => s.id === item.resultSid) ? action('result', '打开对话') : '') + '</div></details>' : '') +
        '</article>';
    }).join('') || '<p class="hint">发送后，可在这里追踪处理状态和回复。</p>';
    if (html === this.historyHtml) return;
    const history = get('history');
    const folds = new Map(Array.from(history.querySelectorAll('[data-fold]'), (el) => [el.closest('article').dataset.record + el.dataset.fold, el.open]));
    history.innerHTML = html;
    for (const el of history.querySelectorAll('[data-fold]')) {
      const previous = folds.get(el.closest('article').dataset.record + el.dataset.fold);
      if (previous !== undefined) el.open = previous;
    }
    this.historyHtml = html;
  }
}
