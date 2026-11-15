import { Store } from './store.js';

// 独立的内存演示，复用真实 Store；不读取日志，不执行工具或派单。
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
    this.store.agent('demo', { name: '演示 Agent', color: '#4aa3df' });
    this.store.live = true;
    this.store.listeners.add((ev) => { for (const fn of this.listeners) fn(ev); });
    this.sid = '';
    this.stage = '准备开始';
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
    step(0, '阅读项目文件', [
      { kind: 'turnStart', prompt: '【模拟】修复登录校验并检查测试结果' },
      { kind: 'message', role: 'user', text: '【模拟】请修复登录页的空密码校验，并运行测试检查结果。' },
      { kind: 'message', role: 'assistant', channel: 'commentary', text: '【模拟】我会先阅读登录逻辑，定位校验入口，再检查相关测试。' },
      { kind: 'toolStart', toolId: toolId('read'), tool: 'Read', cat: 'read', label: '读 login.js' },
    ]);
    step(3000, '修改登录代码', [
      { kind: 'toolEnd', toolId: toolId('read') },
      { kind: 'toolStart', toolId: toolId('edit'), tool: 'Edit', cat: 'edit', label: '改 login.js' },
    ]);
    step(6000, '运行测试命令', [
      { kind: 'message', role: 'assistant', channel: 'commentary', text: '【模拟】已修改校验逻辑，正在运行测试。' },
      { kind: 'toolEnd', toolId: toolId('edit') },
      { kind: 'toolStart', toolId: toolId('test'), tool: 'Bash', cat: 'bash', label: '执行 npm test' },
    ]);
    step(9000, '已确认等待：查看任务卡片中的建议', [{ kind: 'wait', reason: '【模拟】请确认测试环境；演示将自动继续' }]);
    step(13000, '发现工具错误：可点击红色提醒定位', [
      { kind: 'message', role: 'assistant', channel: 'commentary', text: '【模拟】测试发现空密码没有被拦截，我将补充这一分支后再次验证。' },
      { kind: 'resume' },
      { kind: 'toolEnd', toolId: toolId('test'), isError: true, errorText: '【模拟】登录断言失败：空密码没有被拦截' },
    ]);
    step(17000, '根据错误修正代码', [{ kind: 'toolStart', toolId: toolId('fix'), tool: 'Edit', cat: 'edit', label: '改 login.js：补充空密码校验' }]);
    step(20000, '再次运行测试', [
      { kind: 'toolEnd', toolId: toolId('fix') },
      { kind: 'toolStart', toolId: toolId('retest'), tool: 'Bash', cat: 'bash', label: '执行 npm test' },
    ]);
    step(24000, '演示结束：查看摘要并核对执行结果', [
      { kind: 'message', role: 'assistant', text: '【模拟】已补充空密码校验并再次运行测试。请核对实现与测试记录；本轮结束不等于业务目标自动达标。' },
      { kind: 'toolEnd', toolId: toolId('retest') }, { kind: 'turnEnd', reason: 'done' },
    ], true);
    return this.snapshot();
  }

  snapshot() {
    return { ...this.store.snapshot(), mode: 'demo', demo: { run: this.run, sid: this.sid, stage: this.stage, running: this.running } };
  }

  dispose() { this.reset(); }
}
