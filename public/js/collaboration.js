import { getJSON, postJSON } from './api.js';
import { AGENT, displayTitle, esc } from './util.js';

const get = (name) => document.getElementById('collab-' + name);
const names = { codex: 'Codex', claude: 'Claude Code' };
const agentName = (id) => names[id] || AGENT[id]?.name || id;
const states = { queued: '실행 대기', running: '처리 중', answered: '답변함', failed: '실행 실패' };

export class CollaborationPanel {
  constructor({ onOpen, onResult }) {
    this.root = document.getElementById('collaboration');
    this.onOpen = onOpen;
    this.onResult = onResult;
    this.epoch = 0;
    get('close').onclick = () => this.close();
    get('source').onchange = (e) => this.selectSource(e.target.value);
    get('save').onclick = () => this.saveMemory();
    get('reload').onclick = () => { this.loadMemory(); this.status('최신 메모리 불러옴.'); };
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
      get('source').innerHTML = options || '<option>프로젝트 세션 없음</option>';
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
    this.status(sid ? '프로젝트 협업 기록 읽는 중…' : '프로젝트 디렉터리가 있는 세션을 열거나 데모 모드로 협업 체험.');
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
      get('scope').textContent = (data.demo ? '모의 협업 · ' : '읽기 전용 협업 · ') + data.project.cwd;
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
    get('capability').textContent = this.data.demo ? '모의 답변' : installed ? '독립 세션 · 논의·리뷰' : '이 Agent를 설치하고 로그인해야 함';
    get('revision').textContent = 'v' + this.data.project.revision;
    get('save').disabled = this.busy || !dirty || changed;
    get('reload').hidden = !changed;
    get('prepare').disabled = this.busy || dirty;
    get('prepare').title = dirty ? '먼저 메모리를 저장하세요' : '';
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
      this.status('공유 메모리 저장됨.');
    }, '공유 메모리 저장 중…');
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
      get('preview-title').textContent = '전송 대상 ' + agentName(draft.target) + ' · 메모리 v' + draft.context.memoryRevision;
      get('prompt').textContent = draft.prompt;
      get('preview').hidden = false;
      get('preview-title').focus();
    }, '인수인계 미리보기 생성 중…');
  }

  send() {
    if (!this.draft || get('send').disabled) return;
    return this.run('send', { id: this.draft.id }, () => {
      this.invalidate();
      this.link(null);
      get('instruction').value = '';
      this.status('작업 전송됨. 답변은 인수인계 기록에 표시됨.');
      get('history').scrollIntoView({ block: 'nearest' });
    }, '전송 중…');
  }

  link(item) {
    this.parent = item;
    get('parent').hidden = !item;
    get('parent-text').textContent = item ? '포함 ' + agentName(item.target) + ' 의 이전 단계 답변' : '';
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
      get('instruction').value = '이전 단계의 결론을 재검토하고 누락된 점과 다음 단계를 짚어 주세요.';
      this.updateControls();
      get('instruction').focus();
    } else {
      const memory = get('memory');
      const appended = [memory.value, '출처 ' + agentName(item.target) + ' 의 협업 답변\n' + item.answer].filter(Boolean).join('\n\n');
      get('memory-block').open = true;
      memory.focus();
      if (appended.length > memory.maxLength) {
        this.status('공유 메모리는 최대 8,000자. 먼저 메모리를 정리하거나 답변을 직접 발췌하세요.', true);
        return;
      }
      memory.value = appended;
      this.invalidate();
      this.updateControls();
      this.status('메모리 편집창에 채움, 수정 후 저장 가능.');
    }
  }

  renderHistory() {
    const records = this.data.handoffs.filter((item) => item.status !== 'draft');
    const html = records.map((item) => {
      const chain = esc(agentName(item.sourceAgent) + ' → ' + agentName(item.target));
      const action = (kind, title) => '<button class="btn" data-action="' + kind + '" data-id="' + esc(item.id) + '">' + title + '</button>';
      const count = item.context.messages.length;
      const context = [
        item.context.goal && '출처 지시\n' + item.context.goal,
        item.context.memory && '공유 메모리 v' + item.context.memoryRevision + '\n' + item.context.memory,
        ...item.context.messages.map((m) => (m.role === 'user' ? '사용자' : 'Agent') + '\n' + m.text),
        item.context.previousReply && '이전 단계 답변\n' + item.context.previousReply,
      ].filter(Boolean).join('\n\n');
      return '<article class="collab-record" data-record="' + esc(item.id) + '">' +
        '<header><b>' + chain + '</b><span class="collab-pill ' + item.status + '">' + states[item.status] + '</span></header>' +
        '<p>' + esc(item.instruction) + '</p><small>' + esc(new Date(item.sentAt).toLocaleString()) +
        ' · 메모리 v' + item.context.memoryRevision + ' · ' + count + ' 개 메시지' + (item.parentId ? ' · 릴레이' : '') + '</small>' +
        (context ? '<details data-fold="context"><summary>인수인계 컨텍스트 보기</summary><div class="collab-text">' + esc(context) + '</div></details>' : '') +
        (item.error ? '<p class="collab-status error">' + esc(item.error) + '</p>' : '') +
        (item.answer ? '<details data-fold="answer"' + (item === records[0] ? ' open' : '') + '><summary>답변' + (item.truncated ? '(잘림)' : '') + '</summary><div class="collab-text">' +
          esc(item.answer) + '</div><div class="collab-actions">' + action('relay', '다른 Agent에게 릴레이') + action('memory', '공유 메모리로 정리') +
          (this.sources?.some((s) => s.id === item.resultSid) ? action('result', '대화 열기') : '') + '</div></details>' : '') +
        '</article>';
    }).join('') || '<p class="hint">전송 후 여기서 처리 상태와 답변 추적 가능.</p>';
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
