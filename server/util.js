import os from 'node:os';
import path from 'node:path';

// 월律按本机时区
const dateFmt = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' });
const minuteFmt = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });

/** 本机时区的业务일期 YYYY-MM-DD */
export const localDate = (ts) => dateFmt.format(new Date(ts));
/** 本机时区 HH:MM，用于统计활성분 */
export const localMinute = (ts) => minuteFmt.format(new Date(ts));

// kdong: 봇이 하위 폴더(~/projects/wedding-agent/monitor 등)로 cd 해도 그 봇으로 친다 — ~/projects/<이름>/… 이면 <이름>
const PROJECTS = path.join(os.homedir(), 'projects') + path.sep;
export const projectName = (cwd) => (!cwd ? '알 수 없는 프로젝트' : cwd.startsWith(PROJECTS) ? cwd.slice(PROJECTS.length).split(path.sep)[0] : path.basename(cwd) || cwd);

export const clip = (s, n = 80) => {
  if (s == null) return '';
  s = String(s).replace(/\uFFFD/g, '').replace(/\s+/g, ' ').trim();
  const chars = Array.from(s);
  return chars.length > n ? chars.slice(0, n - 1).join('') + '…' : s;
};

const base = (p) => (p ? path.basename(String(p)) : '');

/** 도구분类：决定소포색상 */
export function toolCategory(name = '') {
  const n = name.toLowerCase();
  if (/^(read|grep|glob|ls|notebookread|view_image|read_file|list_dir|search_files|find)$/.test(n) || n.includes('read_') || n.endsWith('__read')) return 'read';
  if (/^(edit|write|multiedit|notebookedit|apply_patch|str_replace|create_file)$/.test(n) || n.includes('apply_patch')) return 'edit';
  if (/^(bash|exec|exec_command|shell|local_shell|write_stdin|monitor|unified_exec|run)$/.test(n) || n.includes('shell') || n.includes('terminal')) return 'bash';
  if (/web|browser|fetch|search|chrome|navigate|http/.test(n)) return 'web';
  if (/^(task|agent|workflow|spawn_agent|sendmessage|send_input|wait)$/.test(n) || n.includes('subagent')) return 'task';
  return 'other';
}

/** 도구动作的中文短描述（参考 pixel-agents formatToolStatus，MIT） */
export function toolLabel(name = '', input = {}) {
  if (typeof input === 'string') {
    try { input = JSON.parse(input); } catch { input = { raw: input }; }
  }
  input = input || {};
  const n = name;
  switch (n) {
    case 'Read': return `읽기 ${base(input.file_path)}`;
    case 'Edit': case 'MultiEdit': return `수정 ${base(input.file_path)}`;
    case 'Write': return `쓰기 ${base(input.file_path)}`;
    case 'NotebookEdit': return `수정 ${base(input.notebook_path)}`;
    case 'Grep': return `검색 “${clip(input.pattern, 24)}”`;
    case 'Glob': return `검색 ${clip(input.pattern, 24)}`;
    case 'Bash': return `실행 ${clip(input.description || input.command, 36)}`;
    case 'WebFetch': return `탐색 ${clip(safeHost(input.url), 30)}`;
    case 'WebSearch': return `웹 검색 “${clip(input.query, 24)}”`;
    case 'Task': case 'Agent': return `서브에이전트 실행 ${clip(input.description || input.subagent_type, 24)}`;
    case 'AskUserQuestion': return input.questions?.[0]?.question ? `질문: ${clip(input.questions[0].question, 30)}` : '질문 있음';
    case 'ExitPlanMode': return '계획 확인 대기';
    case 'request_user_input': return input.prompt || input.question ? `입력 대기: ${clip(input.prompt || input.question, 28)}` : '입력 대기';
    case 'TodoWrite': return '할 일 갱신';
    case 'Skill': return `스킬 ${clip(input.skill, 24)}`;
  }
  // Codex
  if (n === 'exec_command' || n === 'shell' || n === 'local_shell') {
    const cmd = Array.isArray(input.command) ? input.command.join(' ') : input.cmd || input.command;
    return `실행 ${clip(cmd, 36)}`;
  }
  if (n === 'exec') return `스크립트 실행 ${clip(input.title || input.raw, 30)}`;
  if (n === 'apply_patch') {
    const m = String(input.raw || input.input || '').match(/\*\*\* (?:Update|Add|Delete) File: (.+)/);
    return `수정 ${m ? base(m[1]) : '파일'}`;
  }
  if (input.title) return clip(input.title, 36);
  const short = n.replace(/^mcp__[^_]+(__)?/, '').replace(/^.*__/, '');
  return `호출 ${clip(short || n, 28)}`;
}

function safeHost(u) {
  try { return new URL(u).host; } catch { return u; }
}

/** 需要你回应的도구：월旦挂起就算“처리 대기” */
export const ASK_TOOLS = new Set(['AskUserQuestion', 'ExitPlanMode', 'request_user_input']);
/** 长时间挂起也不当作“승인 대기”的도구 */
export const LONG_TOOLS = new Set(['Bash', 'Task', 'Agent', 'Workflow', 'WebFetch', 'WebSearch', 'Monitor', 'exec', 'exec_command', 'shell', 'wait', 'Skill']);

/** kdong: 채팅 툴팁용 전체 설명(잘리지 않은 경로·명령). 너무 길면 400자 */
export function toolDetail(name, input) {
  if (typeof input === 'string') { try { input = JSON.parse(input); } catch { input = { raw: input }; } }
  input = input || {};
  const cut = (s) => String(s || '').slice(0, 400);
  switch (name) {
    case 'Bash': return cut([input.description, input.command && `$ ${input.command}`].filter(Boolean).join('\n'));
    case 'Read': case 'Edit': case 'MultiEdit': case 'Write': return cut(input.file_path);
    case 'NotebookEdit': return cut(input.notebook_path);
    case 'Grep': case 'Glob': return cut([input.pattern, input.path].filter(Boolean).join('  ·  '));
    case 'WebFetch': return cut(input.url);
    case 'WebSearch': return cut(input.query);
    case 'Task': case 'Agent': return cut(input.description || input.subagent_type);
    case 'Skill': return cut(input.skill);
  }
  return '';
}
