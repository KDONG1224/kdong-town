// kdong: 타운 → 봇 지시. 봇은 tmux 세션(<프로젝트 이름에서 -agent 뺀 것>)에서 도는 Claude Code 라
// 입력창에 글을 넣고 Enter 를 친다. 봇이 일하는 중이면 Claude Code 가 다음 차례로 줄 세운다.
// 권한: Tailscale serve 가 붙여 주는 로그인 헤더가 KDONG 계정일 때만(로컬 직접 접속·남의 tailnet 기기는 거절).
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { BOT_NAME } from './groups.js';

const run = promisify(execFile);
const OWNER = process.env.TOWN_OWNER || 'gkfl8807@gmail.com';
const MAX = 2000;

export async function sendCommand(req, body) {
  const who = req.headers['tailscale-user-login'];
  if (who !== OWNER) return { status: 403, error: '지휘는 KDONG 계정의 Tailscale 접속에서만 됩니다' };
  const project = String(body.project || '');
  if (!BOT_NAME[project]) return { status: 400, error: '모르는 봇' };
  let text = String(body.text || '').replace(/[\r\n]+/g, ' ').replace(/[\x00-\x1f\x7f]/g, '').trim();
  if (!text) return { status: 400, error: '내용이 비었어요' };
  if (text.length > MAX) return { status: 400, error: `${MAX}자까지` };
  const sess = project.replace(/-agent$/, '');
  let leftover = '';
  try {
    await run('tmux', ['has-session', '-t', sess]);
    // 입력창에 쓰다 만 글이 있으면 지시 앞에 붙어 버린다 → 먼저 비운다(Ctrl+U). 비운 글은 응답으로 알려 준다
    const pane = (await run('tmux', ['capture-pane', '-pt', sess])).stdout.split('\n');
    const promptLine = pane.filter((l) => l.startsWith('❯')).pop() || '';
    leftover = promptLine.replace(/^❯\s?/, '').trim();
    if (leftover) for (let i = 0; i < 3; i++) await run('tmux', ['send-keys', '-t', sess, 'C-e', 'C-u']);
    // ponytail: -l 로 글자 그대로 넣고 Enter 는 따로. 붙여넣기 감지로 Enter 가 줄바꿈이 되는 걸 피하려 잠깐 쉰다
    await run('tmux', ['send-keys', '-t', sess, '-l', `[KDONG Town 지시] ${text}`]);
    await new Promise((r) => setTimeout(r, 400));
    await run('tmux', ['send-keys', '-t', sess, 'Enter']);
  } catch (e) {
    return { status: 500, error: `tmux ${sess} 에 보내지 못함: ${e.message.split('\n')[0]}` };
  }
  return { status: 200, ok: true, project, sess, cleared: leftover || undefined };
}
