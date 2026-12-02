import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const LOG_DIR = path.join(os.homedir(), '.agent-town', 'dispatch');
const jobs = [];

/**
 * 작업 보내기：在已知프로젝트디렉터리里起월개无头 agent。
 * 디렉터리只能是小镇里见过的세션 cwd，防止网页被拿去在任意디렉터리跑명령。
 */
export function dispatch({ agent, cwd, prompt }, allowedCwds) {
  if (!['claude', 'codex'].includes(agent)) throw new Error('agent는 claude 또는 codex만 가능');
  if (!prompt || !String(prompt).trim()) throw new Error('작업 내용은 비울 수 없음');
  if (!allowedCwds.has(cwd) || !fs.existsSync(cwd)) throw new Error('타운에 있는 프로젝트 디렉터리로만 보낼 수 있음');
  fs.mkdirSync(LOG_DIR, { recursive: true });
  const id = `${Date.now().toString(36)}-${agent}`;
  const log = path.join(LOG_DIR, `${id}.log`);
  const fd = fs.openSync(log, 'a');
  const args = agent === 'claude' ? ['-p', prompt] : ['exec', '--skip-git-repo-check', prompt];
  const child = spawn(agent, args, { cwd, detached: true, stdio: ['ignore', fd, fd], env: process.env });
  const job = { id, agent, cwd, prompt: String(prompt).slice(0, 200), log, pid: child.pid, startedAt: Date.now(), exitCode: null, endedAt: 0 };
  child.on('error', (e) => { fs.appendFileSync(log, `\n[agent-town] 시작 실패: ${e.message}\n`); job.exitCode = -1; job.endedAt = Date.now(); });
  child.on('exit', (code) => { job.exitCode = code; job.endedAt = Date.now(); });
  child.unref();
  fs.closeSync(fd);
  jobs.unshift(job);
  jobs.splice(20);
  return job;
}

export const listJobs = () => jobs.map((j) => ({ ...j, tail: tail(j.log) }));

function tail(file) {
  try {
    const t = fs.readFileSync(file, 'utf8');
    return t.slice(-600);
  } catch { return ''; }
}
