import fs from 'node:fs/promises';
import { Tailer } from './tail.js';

let version = 0;
const textOf = (content) => typeof content === 'string' ? content : Array.isArray(content)
  ? content.filter((b) => b && ['text', 'input_text', 'output_text'].includes(b.type) && typeof b.text === 'string').map((b) => b.text).join('\n') : '';
const timestamp = (value) => { const n = typeof value === 'number' ? value : Date.parse(value); return Number.isFinite(n) ? n : null; };

/** 只提取用户正文、助手公开回复/进展；不读取 reasoning / thinking / 系统指令 / 工具输出。 */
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
  if (agent === 'claude') {
    if (!['user', 'assistant'].includes(rec.type) || rec.isMeta || rec.isCompactSummary || rec.isSidechain || rec.message?.role === 'system' || rec.message?.role === 'developer') return [];
    return [{ role: rec.type, text: textOf(rec.message?.content), ts, source: 'claude', sourceId: rec.uuid }];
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
    // Codex 的公开消息可能同时出现在 event_msg 和 response_item；只合并跨格式镜像。
    if (last && last.role === raw.role && last.source !== raw.source && last.text === text && last.ts != null && raw.ts != null && Math.abs(last.ts - raw.ts) < 3000) return;
    if (sourceKey) {
      this.seen.add(sourceKey);
      if (this.seen.size > 2000) this.seen.delete(this.seen.values().next().value);
    }
    const stored = text.slice(0, this.maxMessageChars).replace(/[\uD800-\uDBFF]$/, '');
    this.messages.push({ id: ++this.seq, role: raw.role, text: stored, ts: timestamp(raw.ts), kind: raw.kind === 'commentary' ? 'commentary' : 'message', truncated: stored.length < text.length, source: raw.source });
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
      notice: this.dropped ? `为控制本机内存，仅保留最近 ${this.messages.length} 条可读取消息，较早 ${this.dropped} 条未展示。` : '' };
  }
}

/** 按需、增量读取已登记会话的日志，不接受浏览器传入的文件路径。 */
export class ConversationReader {
  constructor({ maxFiles = 6, ...bufferOptions } = {}) { this.entries = new Map(); this.maxFiles = maxFiles; this.bufferOptions = bufferOptions; }

  async read(session, options = {}) {
    if (!session.file || !['codex', 'claude'].includes(session.agent)) return session.messages?.page(options) || { available: false, messages: [], hasMore: false, latestInstruction: null, notice: '当前会话没有可读取的对话正文，工具时间线不会被当作聊天记录。' };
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
      return { ...entry.buffer.page(options), source: `${session.agent === 'codex' ? 'Codex' : 'Claude Code'} 本机日志` };
    } catch {
      this.entries.delete(file);
      return { available: false, messages: [], hasMore: false, latestInstruction: null, notice: '暂时无法读取该会话的源日志；文件可能已移动、清理或不可访问。' };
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
