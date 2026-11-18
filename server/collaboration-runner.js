import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function findAgentCommand(agent) {
  if (!['codex', 'claude'].includes(agent)) return null;
  const directories = [...(process.env.PATH || '').split(path.delimiter), path.join(os.homedir(), '.local', 'bin')];
  for (const entry of directories) {
    const directory = entry.replace(/^"|"$/g, '');
    if (!path.isAbsolute(directory)) continue;
    for (const extension of process.platform === 'win32' ? ['.exe', '.cmd', ''] : ['']) {
      const file = path.join(directory, agent + extension);
      try { if (!fs.statSync(file).isFile()) continue; } catch { continue; }
      if (extension !== '.cmd') return { file, prefix: [] };
      const script = path.join(directory, 'node_modules', agent === 'codex' ? '@openai/codex/bin/codex.js' : '@anthropic-ai/claude-code/cli.js');
      if (fs.existsSync(script)) return { file: process.execPath, prefix: [script] };
    }
  }
  return null;
}

export function agentCapabilities() {
  return Object.fromEntries(['codex', 'claude'].map((agent) => [agent, { installed: !!findAgentCommand(agent), mode: 'managed-cli' }]));
}

export function runCollaborationAgent({ agent, cwd, prompt, signal }, { spawnProcess = spawn, resolveCommand = findAgentCommand, timeoutMs = 180000 } = {}) {
  if (signal?.aborted) return Promise.reject(new Error('任务已取消。'));
  const command = resolveCommand(agent);
  if (!command) return Promise.reject(new Error(`本机未找到 ${agent} CLI，请安装并登录后再发送。`));
  const args = agent === 'codex'
    ? ['exec', '--json', '--skip-git-repo-check', '--sandbox', 'read-only', '--ephemeral',
      '-c', 'approval_policy="never"', '-c', 'mcp_servers={}', '--disable', 'hooks', '--disable', 'plugins', '-']
    : ['-p', '--output-format', 'json', '--no-session-persistence', '--safe-mode', '--restricted',
      '--tools', 'Read,Glob,Grep', '--disallowedTools', 'mcp__*'];
  return new Promise((resolve, reject) => {
    let output = '', errors = '', settled = false, timer;
    const child = spawnProcess(command.file, [...command.prefix, ...args], { cwd, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], shell: false });
    const finish = (error, result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
      if (error) reject(error); else resolve(result);
    };
    const cancel = () => { child.kill(); finish(new Error('任务已取消。')); };
    timer = setTimeout(() => {
      child.kill();
      finish(new Error(`协作任务超过 ${Math.ceil(timeoutMs / 1000)} 秒，请检查 Agent 登录和网络连接后重试。`));
    }, timeoutMs);
    signal?.addEventListener('abort', cancel, { once: true });
    child.once('error', (error) => finish(new Error(`无法启动 ${agent}：${error.message}`)));
    child.stdin.on('error', () => {});
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (data) => {
      output += data;
      if (output.length > 2 * 1024 * 1024) { child.kill(); finish(new Error('CLI 输出超过本次协作的读取上限。')); }
    });
    child.stderr.on('data', (data) => { errors = (errors + data).slice(-2000); });
    child.once('close', (code) => {
      let answer = '', failed = false, detail = '';
      for (const line of output.split(/\r?\n/)) {
        try {
          const record = JSON.parse(line);
          if (agent === 'codex' && record.type === 'item.completed' && record.item?.type === 'agent_message') answer = record.item.text || '';
          if (agent === 'codex' && record.type === 'turn.failed') {
            failed = true;
            detail = record.error?.message || '';
          }
          if (agent === 'claude' && record.type === 'result') {
            answer = typeof record.result === 'string' ? record.result : '';
            failed = !!record.is_error;
            if (failed) detail = answer;
          }
        } catch {}
      }
      if (code !== 0 || failed || !answer.trim()) {
        const reason = String(detail || errors).replace(/\u001b\[[0-9;]*m/g, '').slice(-600).trim();
        return finish(new Error(`${agent} 未返回有效回复（退出码 ${code}）。${reason ? '\n' + reason : ''}`));
      }
      finish(null, { text: answer.slice(0, 16000), truncated: answer.length > 16000 });
    });
    if (signal?.aborted) cancel(); else child.stdin.end(prompt);
  });
}
