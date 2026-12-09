import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

test('派单正向回归：模拟 CLI 启动、参数、结束码及 jobs 日志，不启动真实 Agent', async () => {
  const home = await mkdtemp(path.join(os.tmpdir(), 'agent-town-dispatch-'));
  try {
    const script = `
      import cp from 'node:child_process';
      import { syncBuiltinESMExports } from 'node:module';
      import { EventEmitter } from 'node:events';
      import assert from 'node:assert/strict';
      import fs from 'node:fs';
      let called, child;
      cp.spawn = (...args) => { called = args; child = new EventEmitter(); child.pid = 12345; child.unref = () => {}; return child; };
      syncBuiltinESMExports();
      const { dispatch, listJobs } = await import(${JSON.stringify(new URL('../server/dispatch.js', import.meta.url).href)});
      const cwd = process.env.USERPROFILE;
      for (const agent of ['claude', 'codex']) {
        const job = dispatch({ agent, cwd, prompt: '模拟派单；不会执行命令' }, new Set([cwd]));
        assert.equal(called[0], agent);
        assert.deepEqual(called[1], agent === 'claude' ? ['-p', '模拟派单；不会执行命令'] : ['exec', '--skip-git-repo-check', '模拟派单；不会执行命令']);
        assert.equal(called[2].cwd, cwd); assert.equal(called[2].shell, undefined);
        fs.appendFileSync(job.log, '模拟执行日志'); child.emit('exit', 0);
        assert.equal(listJobs()[0].exitCode, 0); assert.match(listJobs()[0].tail, /模拟执行日志/);
      }
      console.log('mock CLI passed');
    `;
    const result = await promisify(execFile)(process.execPath, ['--input-type=module', '-e', script], { env: { ...process.env, HOME: home, USERPROFILE: home }, windowsHide: true });
    assert.match(result.stdout, /mock CLI passed/);
  } finally { await rm(home, { recursive: true, force: true }); }
});
