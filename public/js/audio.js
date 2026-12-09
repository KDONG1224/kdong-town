// 원래创本地合成音：无媒体下载，音乐与提示音走独立음량通道。
const CHORDS = [[60, 64, 67, 71], [57, 60, 64, 67], [53, 57, 60, 64], [55, 59, 62, 67], [60, 64, 67, 72], [57, 60, 64, 69], [53, 57, 60, 65], [55, 59, 62, 67]];
const PATTERN = [0, 1, 2, 3, 2, 1, 3, 2];
const level = (value, fallback) => Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : fallback;
const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);

export class TownAudio {
  constructor({ createContext = () => new (window.AudioContext || window.webkitAudioContext)(), setTimer = (fn, ms) => setInterval(fn, ms), clearTimer = (id) => clearInterval(id), now = () => performance.now() } = {}) {
    this.createContext = createContext; this.setTimer = setTimer; this.clearTimer = clearTimer; this.now = now;
    this.settings = { music: false, sound: false, musicVolume: 0.18, soundVolume: 0.5 };
    this.ctx = null; this.timer = null; this.hidden = false; this.unavailable = false;
    this.musicNodes = new Set(); this.lastPlayed = new Map();
  }

  configure(settings) {
    this.settings = { music: !!settings.music, sound: !!settings.sound,
      musicVolume: level(settings.musicVolume, 0.18), soundVolume: level(settings.soundVolume, 0.5) };
    if (this.ctx) this.effects.gain.setTargetAtTime(this.settings.soundVolume, this.ctx.currentTime, 0.03);
    this.syncMusic();
  }

  async unlock() {
    try {
      if (!this.ctx) {
        this.ctx = this.createContext();
        this.music = this.ctx.createGain(); this.effects = this.ctx.createGain();
        this.music.gain.value = 0; this.effects.gain.value = this.settings.soundVolume;
        this.music.connect(this.ctx.destination); this.effects.connect(this.ctx.destination);
        this.ctx.onstatechange = () => this.syncMusic();
      }
      if (this.ctx.state === 'suspended') await this.ctx.resume();
      this.unavailable = false;
      this.failureReason = '';
      this.syncMusic();
      return this.ctx.state === 'running';
    } catch (error) {
      this.failureReason = error.message;
      this.unavailable = true;
      this.onChange?.();
      return false;
    }
  }

  get musicState() {
    if (!this.settings.music) return '끄기';
    if (this.unavailable) return '사용 불가';
    if (!this.ctx || this.ctx.state !== 'running') return '클릭 대기';
    return this.hidden ? '백그라운드 일시정지' : '재생 중';
  }

  setHidden(hidden) { this.hidden = hidden; this.syncMusic(); }

  syncMusic() {
    const playing = this.settings.music && !this.hidden && this.ctx?.state === 'running';
    if (playing) {
      this.music.gain.setTargetAtTime(this.settings.musicVolume, this.ctx.currentTime, 0.08);
      if (this.timer == null) {
        this.step = 0; this.nextNote = this.ctx.currentTime + 0.04;
        this.schedule();
        this.timer = this.setTimer(() => this.schedule(), 100);
      }
    } else {
      if (this.timer != null) this.clearTimer(this.timer);
      this.timer = null;
      if (this.ctx) {
        const now = this.ctx.currentTime;
        this.music.gain.setTargetAtTime(0, now, 0.03);
        for (const oscillator of this.musicNodes) { try { oscillator.stop(now + 0.12); } catch {} }
        this.musicNodes.clear();
      }
    }
    this.onChange?.();
  }

  schedule() {
    const now = this.ctx.currentTime;
    // 후台节流或电脑잠듦후跳过错过的节拍，不集中补播。
    if (this.nextNote < now) this.nextNote = now + 0.04;
    while (this.nextNote < now + 0.4) {
      const chord = CHORDS[Math.floor(this.step / 8) % CHORDS.length];
      this.tone(hz(chord[PATTERN[this.step % 8]]), this.nextNote, 1.35, 'triangle', 0.16, this.music, this.musicNodes);
      if (this.step % 8 === 0) this.tone(hz(chord[0] - 12), this.nextNote, 2.7, 'sine', 0.2, this.music, this.musicNodes);
      this.step++; this.nextNote += 60 / 72 / 2;
    }
  }

  tone(frequency, at, duration, type, volume, bus, nodes) {
    const oscillator = this.ctx.createOscillator(), envelope = this.ctx.createGain();
    oscillator.type = type; oscillator.frequency.setValueAtTime(frequency, at);
    envelope.gain.setValueAtTime(0, at);
    envelope.gain.linearRampToValueAtTime(volume, at + 0.02);
    envelope.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    oscillator.connect(envelope); envelope.connect(bus);
    nodes?.add(oscillator);
    oscillator.onended = () => { oscillator.disconnect(); envelope.disconnect(); nodes?.delete(oscillator); };
    oscillator.start(at); oscillator.stop(at + duration + 0.03);
  }

  play(name, { preview = false } = {}) {
    if ((!this.settings.sound && !preview) || this.ctx?.state !== 'running' || this.settings.soundVolume === 0) return false;
    const now = this.now();
    if (now - (this.lastPlayed.get(name) ?? -Infinity) < 1200) return false;
    const notes = {
      done: [[659.25, 0, 0.35, 'sine', 0.24], [830.61, 0.14, 0.4, 'sine', 0.22], [987.77, 0.28, 0.65, 'sine', 0.22]],
      wait: [[520, 0, 0.18, 'triangle', 0.24], [520, 0.24, 0.18, 'triangle', 0.24]],
      error: [[180, 0, 0.3, 'triangle', 0.16], [140, 0.1, 0.35, 'triangle', 0.16]],
      pop: [[880, 0, 0.08, 'sine', 0.06]],
    }[name];
    if (!notes) return false;
    this.lastPlayed.set(name, now);
    for (const [frequency, offset, duration, type, volume] of notes) this.tone(frequency, this.ctx.currentTime + offset + 0.01, duration, type, volume, this.effects);
    return true;
  }
}

export const townAudio = new TownAudio();
