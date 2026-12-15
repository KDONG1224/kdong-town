// 提醒：独立音效通道 + 系统알림 + 标签页标题角标
import { townAudio } from './audio.js';

export class AlertCooldown {
  constructor(ms = 60000) { this.ms = ms; this.sent = new Map(); }
  allow(sid, kind, now = Date.now()) {
    for (const [key, at] of this.sent) if (now - at >= this.ms) this.sent.delete(key);
    const key = `${sid}:${kind}`;
    if (this.sent.has(key)) return false;
    this.sent.set(key, now);
    // 有界缓存，避免长时间挂着累积세션键。
    if (this.sent.size > 500) this.sent.delete(this.sent.keys().next().value);
    return true;
  }
}

export function completedTurn(session, previous) {
  return !!previous && session.lastTurnEndAt > (previous.lastTurnEndAt || 0);
}

export const alerts = {
  sound: false,
  notify: false,
  cooldown: new AlertCooldown(),

  send(message, { toast, open }) {
    const { kind, sid, title, body, guess } = message;
    // 确认等待可立即升级대기 추정，수种알림渠道共用去重结果。
    if (!this.cooldown.allow(sid, message.dedupeKey || (kind === 'wait' ? `wait:${guess ? 'suspected' : 'confirmed'}` : kind))) return false;
    toast(message);
    // 推测等待只显示轻提示，不响铃或发送系统알림。
    if (!(kind === 'wait' && guess)) {
      this.play(kind === 'stalled' ? 'wait' : kind);
      this.push(title, body, message.at ? `${kind}:${sid}:${message.at}` : `${kind}:${sid}`, sid, (id) => open(id, message.target));
    }
    return true;
  },

  /** 탐색器要求音频必须在사용자点击후启用 */
  unlock() {
    return townAudio.unlock();
  },

  play(name) {
    if (!this.sound) return false;
    return townAudio.play(name);
  },

  async requestNotify() {
    if (!('Notification' in window)) return false;
    if (Notification.permission === 'granted') return true;
    return (await Notification.requestPermission()) === 'granted';
  },

  push(title, body, tag, sid, open) {
    if (!this.notify || !('Notification' in window) || Notification.permission !== 'granted') return;
    try { if (localStorage.getItem('kdong:pushOn') === '1') return; } catch {} // kdong: 푸시가 같은 알림을 이미 보낸다
    try {
      const n = new Notification(title, { body, tag, silent: true });
      n.onclick = () => { window.focus(); if (sid) open?.(sid); n.close(); };
    } catch {}
  },

  badge(waiting) {
    document.title = waiting ? `(${waiting}) 처리 대기 · KDONG Town` : 'KDONG Town';
  },
};
