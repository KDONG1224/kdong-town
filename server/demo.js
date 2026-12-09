import { Store } from './store.js';

// 独立的内存演示，复用真实 Store；不읽기일志，不실행도구或작업 보내기。
export class Demo {
  constructor({ schedule = setTimeout, cancel = clearTimeout, now = Date.now } = {}) {
    this.schedule = schedule;
    this.cancel = cancel;
    this.now = now;
    this.timers = [];
    this.listeners = new Set();
    this.run = 0;
    this.reset();
  }

  reset() {
    for (const timer of this.timers) this.cancel(timer);
    this.timers = [];
    this.store = new Store();
    this.store.agent('demo', { name: '데모 Agent', color: '#4aa3df' });
    this.store.live = true;
    this.store.listeners.add((ev) => { for (const fn of this.listeners) fn(ev); });
    this.sid = '';
    this.stage = '시작 준비';
    this.running = false;
  }

  start() {
    this.reset();
    const run = ++this.run;
    this.sid = `demo-${this.now().toString(36)}-${run}`;
    this.running = true;
    const sid = this.sid;
    const toolId = (name) => `${sid}-${name}`;
    const emit = (events) => {
      for (const ev of events) this.store.apply({ agent: 'demo', sid, cwd: '/demo/login-app', ts: this.now(), ...ev });
    };
    const step = (ms, stage, events, done = false) => {
      const execute = () => {
        if (this.run !== run) return;
        this.stage = stage;
        emit(events);
        if (done) this.running = false;
      };
      if (!ms) execute(); else this.timers.push(this.schedule(execute, ms));
    };
    step(0, '프로젝트 파일 읽기', [
      { kind: 'turnStart', prompt: '[모의] 로그인 검증 수정 후 테스트 결과 점검' },
      { kind: 'message', role: 'user', text: '[모의] 로그인 페이지의 빈 비밀번호 검증을 수정하고 테스트를 실행해 결과를 점검해 주세요.' },
      { kind: 'message', role: 'assistant', channel: 'commentary', text: '[모의] 먼저 로그인 로직을 읽고 검증 진입점을 찾은 뒤 관련 테스트를 점검하겠습니다.' },
      { kind: 'toolStart', toolId: toolId('read'), tool: 'Read', cat: 'read', label: '읽기 login.js' },
    ]);
    step(3000, '로그인 코드 수정', [
      { kind: 'toolEnd', toolId: toolId('read') },
      { kind: 'toolStart', toolId: toolId('edit'), tool: 'Edit', cat: 'edit', label: '수정 login.js' },
    ]);
    step(6000, '테스트 명령 실행', [
      { kind: 'message', role: 'assistant', channel: 'commentary', text: '[모의] 검증 로직 수정함, 테스트 실행 중.' },
      { kind: 'toolEnd', toolId: toolId('edit') },
      { kind: 'toolStart', toolId: toolId('test'), tool: 'Bash', cat: 'bash', label: '실행 npm test' },
    ]);
    step(9000, '대기 확인됨: 작업 카드의 권장 사항 확인', [{ kind: 'wait', reason: '[모의] 테스트 환경 확인; 데모가 자동으로 계속됨' }]);
    step(13000, '도구 오류 발견: 빨간 알림을 눌러 위치 확인', [
      { kind: 'message', role: 'assistant', channel: 'commentary', text: '[모의] 테스트에서 빈 비밀번호가 차단되지 않음을 발견했으니 이 분기를 보강한 뒤 다시 검증하겠습니다.' },
      { kind: 'resume' },
      { kind: 'toolEnd', toolId: toolId('test'), isError: true, errorText: '[모의] 로그인 assertion 실패: 빈 비밀번호가 차단되지 않음' },
    ]);
    step(17000, '오류에 맞춰 코드 수정', [{ kind: 'toolStart', toolId: toolId('fix'), tool: 'Edit', cat: 'edit', label: 'login.js 수정: 빈 비밀번호 검증 추가' }]);
    step(20000, '테스트 재실행', [
      { kind: 'toolEnd', toolId: toolId('fix') },
      { kind: 'toolStart', toolId: toolId('retest'), tool: 'Bash', cat: 'bash', label: '실행 npm test' },
    ]);
    step(24000, '데모 종료: 요약 확인 후 실행 결과 점검', [
      { kind: 'message', role: 'assistant', text: '[모의] 빈 비밀번호 검증을 추가하고 테스트를 다시 실행했습니다. 구현과 테스트 기록을 확인하세요; 이번 턴 종료가 업무 목표 달성을 뜻하지는 않음.' },
      { kind: 'toolEnd', toolId: toolId('retest') }, { kind: 'turnEnd', reason: 'done' },
    ], true);
    return this.snapshot();
  }

  snapshot() {
    return { ...this.store.snapshot(), mode: 'demo', demo: { run: this.run, sid: this.sid, stage: this.stage, running: this.running } };
  }

  dispose() { this.reset(); }
}

// kdong: 공개 데모 서버(server/demo-only.js) 전용 — 가짜 봇들이 알아서 일을 받고·도구 쓰고·끝내는 마을.
// 서버에 하나만 돌고 보는 사람 모두 같은 장면. 실제 로그·명령과는 아무 연결 없음
const PROMPTS = ['이번 주 업계 뉴스 요약해줘', '회의록 정리해서 할 일만 뽑아줘', 'PR 리뷰하고 위험한 곳 짚어줘', '영문 안내문 한국어로 번역해줘',
  '설문 데이터 중복 정리해줘', '다음 주 일정 겹치는 거 찾아줘', '랜딩 페이지 색 조합 세 가지 제안해줘', '경쟁 서비스 가격표 비교해줘',
  '테스트 실패 원인 찾아줘', 'API 문서 초안 써줘', '설문 응답 주제별로 묶어줘', '발표 자료 목차 잡아줘', '주간 보고서 초안 만들어줘', '버그 리포트 중복 묶어줘'];
const STEPS = [['WebSearch', 'web', '검색 중'], ['Read', 'read', '파일 읽는 중'], ['Bash', 'bash', '코드 실행 중'], ['Edit', 'edit', '문서 고치는 중'],
  ['Grep', 'read', '자료 찾는 중'], ['Write', 'edit', '결과 정리하는 중'], ['WebFetch', 'web', '페이지 읽는 중']];

/** bots: [[구역 id, 봇 id], ...]. 반환값은 멈추는 함수(테스트용) */
export function simulate(store, bots, rand = Math.random) {
  const pick = (a) => a[Math.floor(rand() * a.length)];
  const between = (a, b) => a + rand() * (b - a);
  const bot = new Map(bots.map(([agent, project]) => [project, { agent, busy: false, readyAt: Date.now() + between(0, 20e3), n: 0 }]));
  const run = (project) => {
    const b = bot.get(project);
    b.busy = true;
    const sid = `${project}-${++b.n}`;
    // ponytail: 봇마다 직전 세션 하나만 남겨 메모리가 안 는다(이벤트 링은 Store 가 30000개로 자른다)
    for (const id of store.sessions.keys()) if (id.startsWith(`${project}-`) && id !== `${project}-${b.n - 1}`) store.sessions.delete(id);
    const emit = (ev, ts = Date.now()) => store.apply({ agent: b.agent, sid, cwd: `/demo/${project}`, ts, ...ev });
    const later = (ms, fn) => setTimeout(fn, ms);
    const stalled = rand() < 0.1; // 가끔 '오래 멈춤' — 11분 전에 시작한 척하고 첫 도구에서 한참 멈춰 있다
    const t0 = stalled ? Date.now() - 11 * 60e3 : undefined;
    emit({ kind: 'meta', permissionMode: 'bypassPermissions', model: 'demo' });
    emit({ kind: 'turnStart', prompt: pick(PROMPTS) }, t0);
    const n = 2 + Math.floor(rand() * 4), dur = between(20e3, 60e3) / n;
    for (let i = 0, at = 0; i < n; i++, at += dur) {
      const [tool, cat, label] = pick(STEPS), toolId = `${sid}-${i}`;
      later(at, () => emit({ kind: 'toolStart', toolId, tool, cat, label }, i ? undefined : t0));
      if (rand() < 0.15) { // 가끔 확인 대기
        later(at + dur * 0.3, () => emit({ kind: 'wait', reason: '[모의] 확인 기다리는 중' }));
        later(at + dur * 0.8, () => emit({ kind: 'resume' }));
      }
      later(at + dur, () => emit({ kind: 'toolEnd', toolId }));
    }
    later(n * dur + 500, () => {
      emit({ kind: 'tokens', input: Math.round(between(2e3, 20e3)), output: Math.round(between(500, 4e3)) });
      emit({ kind: 'turnEnd', reason: 'done' });
      b.busy = false; b.readyAt = Date.now() + between(10e3, 40e3);
    });
  };
  // 2초마다: 일하는 봇이 2개 미만이면 하나 더, 4개 미만이면 가끔 하나 더
  const tick = setInterval(() => {
    const all = [...bot.values()], busy = all.filter((b) => b.busy).length;
    const ready = [...bot].filter(([, b]) => !b.busy && b.readyAt <= Date.now());
    if (ready.length && busy < 4 && (busy < 2 || rand() < 0.25)) run(pick(ready)[0]);
  }, 2000);
  const prune = setInterval(() => store.prune(), 3600e3);
  return () => { clearInterval(tick); clearInterval(prune); };
}
