// kdong: 봇마다 연결된 MCP 서버·플러그인 보기. 설정 파일(이름만)과 실제로 떠 있는 자식 프로세스를 맞춰 본다.
// 연결 확인을 위해 서버를 새로 띄우지는 않는다(디스코드 봇이 같은 토큰으로 두 번 붙는 일 방지).
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { promisify } from 'node:util';
import { BOT_NAME } from './groups.js';

const run = promisify(execFile);
const HOME = os.homedir();
const json = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const on = (o) => Object.entries(o || {}).filter(([, v]) => v).map(([k]) => k);

export async function mcpStatus() {
  const cj = json(path.join(HOME, '.claude.json')) || {};
  const gPlugins = on(json(path.join(HOME, '.claude', 'settings.json'))?.enabledPlugins);
  // 프로세스 표 한 번 읽고 tmux 세션별 자손을 모은다
  const ps = (await run('ps', ['-e', '-o', 'pid=,ppid=,args='], { maxBuffer: 8 << 20 })).stdout.split('\n')
    .map((l) => l.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/)).filter(Boolean).map((m) => ({ pid: +m[1], ppid: +m[2], args: m[3] }));
  const kidsOf = (root) => { const out = [], q = [root]; while (q.length) { const p = q.shift(); for (const x of ps) if (x.ppid === p) { out.push(x.args); q.push(x.pid); } } return out; };
  let panes = {};
  try { panes = Object.fromEntries((await run('tmux', ['list-panes', '-a', '-F', '#{session_name} #{pane_pid}'])).stdout.trim().split('\n').map((l) => l.split(' ')).map(([s, p]) => [s, +p])); } catch {}

  return Object.entries(BOT_NAME).map(([project, name]) => {
    const dir = path.join(HOME, 'projects', project), sess = project.replace(/-agent$/, '');
    const proj = cj.projects?.[dir] || {};
    const servers = { ...(cj.mcpServers || {}), ...(proj.mcpServers || {}), ...(json(path.join(dir, '.mcp.json'))?.mcpServers || {}) };
    const disabled = new Set(proj.disabledMcpServers || []);
    const alive = sess in panes, kids = alive ? kidsOf(panes[sess]) : [];
    const mcp = Object.entries(servers).map(([n, c]) => {
      const remote = c.type === 'http' || c.type === 'sse' || !!c.url;
      const key = [...(c.args || [])].reverse().find((a) => !a.startsWith('-')) || path.basename(c.command || '');
      return { name: n, remote, disabled: disabled.has(n), running: remote ? null : kids.some((a) => (key && a.includes(key)) || a.includes(n)) };
    });
    const plugins = [...new Set([...gPlugins, ...on(json(path.join(dir, '.claude', 'settings.json'))?.enabledPlugins), ...on(json(path.join(dir, '.claude', 'settings.local.json'))?.enabledPlugins)])]
      .map((id) => { const n = id.split('@')[0]; return { name: n, running: kids.some((a) => a.includes('/plugins/cache/') && a.includes(`/${n}/`)) }; });
    return { project, name, alive, mcp, plugins };
  });
}
