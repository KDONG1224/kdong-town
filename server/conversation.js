import fs from 'node:fs/promises';
import { Tailer } from './tail.js';

let version = 0;
const textOf = (content) => typeof content === 'string' ? content : Array.isArray(content)
  ? content.filter((b) => b && ['text', 'input_text', 'output_text'].includes(b.type) && typeof b.text === 'string').map((b) => b.text).join('\n') : '';
const timestamp = (value) => { const n = typeof value === 'number' ? value : Date.parse(value); return Number.isFinite(n) ? n : null; };

/** 只提取사용자正文、助手公켜기답변/进展；不읽기 reasoning / thinking / 系统指令 / 도구输出。 */
export function publicMessages(agent, rec) {
  if (!rec || typeof rec !== 'object' || Array.isArray(rec)) return [];
  const ts = timestamp(rec.timestamp);
  if (agent === 'codex') {
    const p = rec.payload || {};
    if ([p.channel, rec.channel, p.phase].includes('analysis')) return [];
    if (rec.type === 'response_item' && p.type === 'message' && ['user', 'assistant'].includes(p.role)) {
      return [{ role: p.role, text: textOf(p.content), ts, source: 'response', sourceId: p.id, kind: p.channel === 'commentary' ? 'commentary' : 'message' }];
    }
    if (rec.type !== 'event_msg') return [];
    if (p.type === 'user_message') return [{ role: 'user', text: p.message, ts, source: 'event' }];
    if (p.type === 'agent_message') return [{ role: 'assistant', text: p.message, ts, source: 'event', kind: p.phase === 'commentary' ? 'commentary' : 'message' }];
    if (p.type === 'item_completed' && p.item?.type === 'UserMessage') return [{ role: 'user', text: textOf(p.item.content), ts, source: 'event', sourceId: p.item.id }];
    return [];
  }
  if (agent !== 'codex') { // kdong: 구역 id 가 agent 라 codex 외엔 전부 Claude 로그
    // kdong 12-22: 안전 필터(사이버)에 걸려 모델이 바뀐 지시 — 채팅에 눈에 띄게 남겨 다시 할지 정하게
    if (rec.type === 'system' && rec.subtype === 'model_refusal_fallback')
      return [{ role: 'assistant', text: '⚠️ 이 지시가 안전 필터(사이버 보안)에 걸렸어요. 중단을 시도했어요. 다시 할지 정해 주세요.', ts, source: 'claude', sourceId: `${rec.uuid}:flag`, kind: 'flag' }];
    const channelMsg = rec.type === 'user' && rec.origin?.kind === 'channel'; // kdong: 디스코드 메시지는 isMeta 로 들어온다
    if (!['user', 'assistant'].includes(rec.type) || (rec.isMeta && !channelMsg) || rec.isCompactSummary || rec.isSidechain || rec.message?.role === 'system' || rec.message?.role === 'developer') return [];
    const out = [{ role: rec.type, text: textOf(rec.message?.content), ts, source: 'claude', sourceId: rec.uuid }];
    // kdong: 봇이 디스코드로 보낸 답(reply 도구 입력)도 대화로 보여 준다
    const blocks = Array.isArray(rec.message?.content) ? rec.message.content : [];
    for (const b of blocks) if (rec.type === 'assistant' && b?.type === 'tool_use' && /discord.*__reply$/.test(b.name || '') && typeof b.input?.text === 'string')
      out.push({ role: 'assistant', text: b.input.text + (Array.isArray(b.input.files) && b.input.files.length ? `\n[[files:${b.input.files.join('|')}]]` : ''), ts, source: 'claude', sourceId: `${rec.uuid}:${b.id}`, kind: 'discord' });
    return out;
  }
  return [];
}

export class MessageBuffer {
  constructor({ maxMessages = 800, maxChars = 4 * 1024 * 1024, maxMessageChars = 64000 } = {}) {
    this.messages = [];
    this.maxMessages = maxMessages;
    this.maxChars = maxChars;
    this.maxMessageChars = Math.min(maxMessageChars, maxChars);
    this.chars = 0;
    this.seq = 0;
    this.dropped = 0;
    this.seen = new Set();
    this.version = `${Date.now()}-${++version}`;
  }

  append(raw) {
    if (!['user', 'assistant'].includes(raw.role) || typeof raw.text !== 'string' || !raw.text.trim() || raw.channel === 'analysis') return;
    const sourceKey = raw.sourceId ? `${raw.source}:${raw.sourceId}` : null;
    if (sourceKey && this.seen.has(sourceKey)) return;
    const text = raw.text.trim();
    const last = this.messages.at(-1);
    // Codex 的公켜기消息可能同时出现在 event_msg 和 response_item；只合并跨格式镜像。
    if (last && last.role === raw.role && last.source !== raw.source && last.text === text && last.ts != null && raw.ts != null && Math.abs(last.ts - raw.ts) < 3000) return;
    if (sourceKey) {
      this.seen.add(sourceKey);
      if (this.seen.size > 2000) this.seen.delete(this.seen.values().next().value);
    }
    const stored = text.slice(0, this.maxMessageChars).replace(/[\uD800-\uDBFF]$/, '');
    this.messages.push({ id: ++this.seq, role: raw.role, text: stored, ts: timestamp(raw.ts), kind: ['commentary', 'discord', 'flag'].includes(raw.kind) ? raw.kind : 'message', truncated: stored.length < text.length, source: raw.source, key: sourceKey }); // kdong: key = 숨기기용 고정 id
    this.chars += stored.length;
    while (this.messages.length > this.maxMessages || this.chars > this.maxChars) {
      this.chars -= this.messages.shift().text.length;
      this.dropped++;
    }
  }

  page({ before = 0, limit = 40 } = {}) {
    const eligible = this.messages.filter((m) => !before || m.id < before);
    const messages = eligible.slice(-limit).map(({ source, ...m }) => m);
    const latestUser = [...this.messages].reverse().find((m) => m.role === 'user');
    return { available: true, version: this.version, messages, hasMore: eligible.length > messages.length, nextBefore: messages[0]?.id || null, droppedMessages: this.dropped,
      latestInstruction: latestUser ? { text: latestUser.text, ts: latestUser.ts, truncated: latestUser.truncated } : null,
      notice: this.dropped ? `로컬 메모리 절약을 위해 최근  ${this.messages.length} 개 읽을 수 있는 메시지, 이전 것은 ${this.dropped} 건 미표시.` : '' };
  }
}

/** 按需、增量읽기已登记세션的일志，不接受탐색器传入的파일路径。 */
export class ConversationReader {
  constructor({ maxFiles = 6, ...bufferOptions } = {}) { this.entries = new Map(); this.maxFiles = maxFiles; this.bufferOptions = bufferOptions; }

  async read(session, options = {}) {
    if (!session.file || false) return session.messages?.page(options) || { available: false, messages: [], hasMore: false, latestInstruction: null, notice: '현재 세션에 읽을 대화 본문이 없으며 도구 타임라인은 채팅 기록으로 취급하지 않음.' };
    const file = session.file;
    let entry = this.entries.get(file);
    if (!entry) {
      entry = { tailer: new Tailer(), buffer: new MessageBuffer(this.bufferOptions), size: -1, mtime: 0, pending: null };
      this.entries.set(file, entry);
    }
    this.entries.delete(file); this.entries.set(file, entry);
    try {
      if (!entry.pending) entry.pending = this.update(entry, session).finally(() => { entry.pending = null; });
      await entry.pending;
      for (const [key, old] of this.entries) {
        if (this.entries.size <= this.maxFiles) break;
        if (key !== file && !old.pending) this.entries.delete(key);
      }
      return { ...entry.buffer.page(options), source: `${session.agent === 'codex' ? 'Codex' : 'Claude Code'} 로컬 로그` };
    } catch {
      this.entries.delete(file);
      return { available: false, messages: [], hasMore: false, latestInstruction: null, notice: '이 세션의 원본 로그를 읽을 수 없음; 파일이 이동, 삭제됐거나 접근 불가일 수 있음.' };
    }
  }

  async update(entry, session) {
    const stat = await fs.stat(session.file);
    if (stat.size < entry.size || (stat.size === entry.size && stat.mtimeMs !== entry.mtime)) {
      entry.tailer = new Tailer(); entry.buffer = new MessageBuffer(this.bufferOptions);
    }
    await entry.tailer.read(session.file, (rec) => {
      for (const message of publicMessages(session.agent, rec)) entry.buffer.append(message);
    }, (line) => !/"type":"reasoning"|"role":"developer"|"role":"system"|"type":"world_state"|"type":"compacted"/.test(line.slice(0, 300)));
    entry.size = stat.size; entry.mtime = stat.mtimeMs;
  }
}
