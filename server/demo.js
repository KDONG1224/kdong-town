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
