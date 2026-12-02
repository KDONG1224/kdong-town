// 仅保存최근월턴的观测值；不依赖 24 시간이벤트环，也不使用세션累计统计。
import { clip } from './util.js';

export class TurnRecord {
  constructor(ts, prompt, explicitStart = false) {
    this.key = Symbol('turn');
    this.startedAt = explicitStart ? ts : null;
    this.observedAt = ts;
    this.prompt = clip(prompt, 140);
    this.endedAt = null;
    this.reason = '';
    this.calls = new Map();
    this.tools = new Map();
    this.toolCalls = 0;
    this.toolErrors = 0;
    this.runtimeErrors = 0;
    this.recentTools = [];
    this.lastAction = null;
    this.incomplete = !explicitStart;
  }

  record(ev, ts, pending) {
    if (ts < this.observedAt || (this.endedAt && ts > this.endedAt)) return;
    if (pending?.turnKey && pending.turnKey !== this.key) return;
    if (ev.kind === 'toolStart') {
      const call = this.calls.get(ev.toolId) || {};
      if (call.started) return;
      call.started = true;
      this.calls.set(ev.toolId, call);
      const tool = ev.tool || '도구';
      this.toolCalls++;
      this.tools.set(tool, (this.tools.get(tool) || 0) + 1);
      const action = { tool, cat: ev.cat, label: clip(ev.label, 60), ts, sub: !!ev.sub };
      this.lastAction = action;
      this.recentTools.push(action);
      if (this.recentTools.length > 6) this.recentTools.shift();
    } else if (ev.kind === 'toolEnd') {
      const call = this.calls.get(ev.toolId) || {};
      if (call.ended) return;
      call.ended = true;
      this.calls.set(ev.toolId, call);
      if (!call.started) this.incomplete = true;
      if (ev.isError) this.toolErrors++;
    } else if (ev.kind === 'error') {
      this.runtimeErrors++;
    } else if (ev.kind === 'turnEnd' || ev.kind === 'sessionEnd') {
      if (this.endedAt) return;
      this.endedAt = ts;
      this.reason = ev.kind === 'sessionEnd' ? 'sessionEnd' : ev.reason || 'done';
    }
  }

  summary(status, now) {
    const pending = [...this.calls.values()].filter((c) => c.started && !c.ended).length;
    const complete = !this.incomplete && (!this.endedAt || pending === 0);
    const durationMs = this.startedAt && this.endedAt >= this.startedAt ? this.endedAt - this.startedAt : null;
    return {
      prompt: this.prompt, startedAt: this.startedAt, endedAt: this.endedAt, durationMs,
      endReason: this.reason, outcome: this.endedAt ? this.reason === 'done' ? 'ended' : this.reason === 'interrupted' ? 'interrupted' : this.reason === 'sessionEnd' ? 'exited' : 'error' : status.status === 'stalled' ? 'unconfirmed' : 'running',
      interrupted: this.reason === 'interrupted' ? true : this.reason === 'done' ? false : null,
      toolCalls: this.toolCalls, toolErrors: this.toolErrors, runtimeErrors: this.runtimeErrors,
      tools: [...this.tools].map(([tool, count]) => ({ tool, count })).sort((a, b) => b.count - a.count),
      recentTools: this.recentTools, lastAction: this.lastAction, pendingTools: pending,
      coverage: complete ? 'observed' : 'partial',
      confirmation: status.status === 'waiting' ? status.guess ? 'suspected' : 'required' : this.endedAt ? 'review' : 'unknown',
      observedAt: this.observedAt, asOf: now,
    };
  }
}
