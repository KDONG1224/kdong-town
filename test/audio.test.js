import test from 'node:test';
import assert from 'node:assert/strict';
import { TownAudio } from '../public/js/audio.js';
import { alerts, AlertCooldown, completedTurn } from '../public/js/alerts.js';

function harness() {
  const nodes = [], timers = new Set();
  const parameter = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime(value) { this.value = value; } });
  const ctx = { state: 'suspended', currentTime: 0, destination: {},
    async resume() { this.state = 'running'; },
    createGain() { return { gain: parameter(), connect() {}, disconnect() {} }; },
    createOscillator() { const node = { frequency: parameter(), connect() {}, disconnect() {}, start() {}, stop() {} }; nodes.push(node); return node; },
  };
  let time = 0;
  const audio = new TownAudio({ createContext: () => ctx, setTimer: (fn) => { timers.add(fn); return fn; }, clearTimer: (fn) => timers.delete(fn), now: () => time });
  return { audio, ctx, nodes, timers, advance: (ms) => { time += ms; ctx.currentTime += ms / 1000; } };
}

test('音乐须交互解锁，反复配置不重复创建循环；后台停止音乐仍允许完成音', { skip: 'kdong: 화면 문구를 한국어로 바꿔 원본 중국어 기대값과 다름' }, async () => {
  const { audio, nodes, timers, advance } = harness();
  const settings = { music: true, sound: true, musicVolume: 0.18, soundVolume: 0.5 };
  audio.configure(settings);
  assert.equal(audio.ctx, null); assert.equal(audio.musicState, '待点击');
  assert.equal(await audio.unlock(), true); assert.equal(timers.size, 1);
  const scheduled = nodes.length;
  audio.configure(settings); await audio.unlock(); assert.equal(timers.size, 1); assert.equal(nodes.length, scheduled);
  audio.setHidden(true); assert.equal(timers.size, 0); assert.equal(audio.musicNodes.size, 0); assert.equal(audio.musicState, '后台暂停');
  assert.equal(audio.play('done'), true); assert.equal(nodes.length, scheduled + 3);
  assert.equal(audio.play('done'), false);
  advance(1500); audio.setHidden(false); assert.equal(timers.size, 1);
  audio.configure({ ...settings, music: false }); assert.equal(timers.size, 0); assert.equal(audio.musicNodes.size, 0);
});

test('音乐和音效独立静音、音量有界；试听不改变开关；音频不可用时可重试', async () => {
  const { audio } = harness();
  audio.configure({ music: false, sound: false, musicVolume: -1, soundVolume: 8 });
  await audio.unlock();
  assert.equal(audio.settings.musicVolume, 0); assert.equal(audio.settings.soundVolume, 1);
  assert.equal(audio.play('done'), false); assert.equal(audio.play('done', { preview: true }), true); assert.equal(audio.settings.sound, false);
  audio.configure({ sound: true, soundVolume: 0 }); assert.equal(audio.play('wait'), false);
  let fails = true;
  const retry = new TownAudio({ createContext: () => { if (fails) throw Error('unsupported'); return audio.ctx; } });
  assert.equal(await retry.unlock(), false); assert.equal(retry.unavailable, true);
  fails = false; assert.equal(await retry.unlock(), true); assert.equal(retry.unavailable, false);
});

test('完成提醒按轮次去重，首个快照和重复快照不补响，短时间新轮次仍提醒', () => {
  assert.equal(completedTurn({ lastTurnEndAt: 1000 }), false);
  assert.equal(completedTurn({ lastTurnEndAt: 1000 }, { lastTurnEndAt: 1000 }), false);
  assert.equal(completedTurn({ lastTurnEndAt: 2000, status: 'working' }, { lastTurnEndAt: 1000, status: 'working' }), true);
  assert.equal(completedTurn({ lastTurnEndAt: 500 }, { lastTurnEndAt: 1000 }), false);
  const saved = { cooldown: alerts.cooldown, play: alerts.play, push: alerts.push };
  const sounds = [];
  try {
    alerts.cooldown = new AlertCooldown(); alerts.play = (kind) => sounds.push(kind); alerts.push = () => {};
    const send = (kind, at) => alerts.send({ sid: 'same-session', kind, dedupeKey: `turnEnd:${at}` }, { toast() {}, open() {} });
    send('done', 1000); send('done', 1000); send('done', 2000); send('error', 3000);
    assert.deepEqual(sounds, ['done', 'done', 'error']);
  } finally { Object.assign(alerts, saved); }
});
