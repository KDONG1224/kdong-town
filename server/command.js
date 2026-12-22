// kdong: 타운 → 봇 지시. 봇은 tmux 세션(<프로젝트 이름에서 -agent 뺀 것>)에서 도는 Claude Code 라
// 입력창에 글을 넣고 Enter 를 친다. 봇이 일하는 중이면 Claude Code 가 다음 차례로 줄 세운다.
// 권한: Tailscale serve 가 붙여 주는 로그인 헤더가 KDONG 계정일 때만(로컬 직접 접속·남의 tailnet 기기는 거절).
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import { BOT_NAME } from './groups.js';

const run = promisify(execFile);
const OWNER = process.env.TOWN_OWNER || '';
const MAX = 2000;

const queue = new Map(); // 봇(tmux) → 아직 못 넣은 지시들
let onQueue = () => {};
export const setOnQueue = (fn) => { onQueue = fn; }; // kdong: 대기열이 바뀌면 SSE 로 알림
let ticking = null;
// kdong: 대기열은 파일에도 적어 둔다 — 타운 서버를 재시작해도 못 넣은 지시가 남게
const QFILE = new URL('../.queue.json', import.meta.url);
const save = () => { try { fs.writeFileSync(QFILE, JSON.stringify([...queue].filter(([, l]) => l.length))); } catch {} };
try { for (const [k, l] of JSON.parse(fs.readFileSync(QFILE, 'utf8'))) queue.set(k, l); } catch {}
/** 서버 켤 때 남은 대기열 이어서 넣기 */
export function resumeQueue(isBusy) { if ([...queue.values()].some((l) => l.length)) ticking ||= setInterval(() => flush(isBusy), 2000); }

async function promptText(sess) {
  // -e 로 색 정보까지 받아서, 흐리게(ESC[2m) 그려진 글은 뺀다. Claude Code 가 입력창에 흐리게 띄우는 '추천 문장'은
  // 실제 입력이 아니라서 지울 수도 없고 지울 필요도 없다(예전엔 이걸 남은 글로 오해했다)
  // kdong 12-14: 줄 끝까지 흐린 채로 끝나면(닫는 코드 없음) 못 걸러 대기열이 영영 멈췄다 → 줄 끝($)도 끝으로 본다
  const pane = (await run('tmux', ['capture-pane', '-ept', sess])).stdout.split('\n');
  const line = pane.filter((l) => l.replace(/\x1b\[[0-9;]*m/g, '').startsWith('❯')).pop() || '';
  const typed = line.replace(/\x1b\[2m[\s\S]*?(?=\x1b\[(?:0|22)?m|$)/g, '').replace(/\x1b\[[0-9;]*m/g, '');
  return typed.replace(/^❯\s?/, '').trim();
}

async function type(sess, text) {
  // -l 로 글자 그대로 넣고 Enter 는 따로. 붙여넣기 감지로 Enter 가 줄바꿈이 되는 걸 피하려 잠깐 쉰다
  await run('tmux', ['send-keys', '-t', sess, '-l', '[KDONG Town 지시] ']);
  // kdong: 본문은 bracketed paste 로 넣어야 줄바꿈이 Enter(전송)로 안 먹힌다
  await new Promise((res, rej) => {
    const p = execFile('tmux', ['load-buffer', '-b', 'town', '-'], (e) => (e ? rej(e) : res()));
    p.stdin.end(text);
  });
  await run('tmux', ['paste-buffer', '-p', '-d', '-b', 'town', '-t', sess]);
  await new Promise((r) => setTimeout(r, 400));
  await run('tmux', ['send-keys', '-t', sess, 'Enter']);
}

/** 봇이 쉬고 입력창이 비었을 때만 넣는다. 일하는 중이면 줄 세워 두고 2초마다 확인 */
async function flush(isBusy) {
  for (const [sess, list] of queue) {
    try {
      if (!list.length) { queue.delete(sess); continue; }
      if (isBusy(list[0].project)) continue;
      const left = await promptText(sess);
      if (left.includes('[KDONG Town 지시]')) continue; // 앞 지시가 아직 입력창에 있다
      if (left) for (let i = 0; i < 3; i++) await run('tmux', ['send-keys', '-t', sess, 'C-e', 'C-u']); // 쓰다 만 찌꺼기
      const q = list.shift(); save();
      await type(sess, q.text);
      onQueue(q.project);
    } catch { queue.delete(sess); save(); }
  }
  if (![...queue.values()].some((l) => l.length)) { clearInterval(ticking); ticking = null; }
}

export async function sendCommand(req, body, isBusy = () => false) {
  const who = req.headers['tailscale-user-login'];
  if (!OWNER || who !== OWNER) return { status: 403, error: '지휘는 KDONG 계정의 Tailscale 접속에서만 됩니다' };
  const project = String(body.project || '');
  if (!BOT_NAME[project]) return { status: 400, error: '모르는 봇' };
  const text = String(body.text || '').replace(/\r\n?/g, '\n').replace(/[\x00-\x09\x0b-\x1f\x7f]/g, '').trim();
  if (!text) return { status: 400, error: '내용이 비었어요' };
  if (text.length > MAX) return { status: 400, error: `${MAX}자까지` };
  const sess = project.replace(/-agent$/, '');
  try { await run('tmux', ['has-session', '-t', sess]); } catch (e) { return { status: 500, error: `tmux ${sess} 없음` }; }
  (queue.get(sess) || queue.set(sess, []).get(sess)).push({ project, text, ts: Date.now() }); save();
  onQueue(project);
  const waiting = queue.get(sess).length > 1 || isBusy(project);
  await flush(isBusy);
  if (queue.get(sess)?.length) ticking ||= setInterval(() => flush(isBusy), 2000);
  return { status: 200, ok: true, project, sess, queued: waiting && !!queue.get(sess)?.length };
}

/** kdong 12-22: 봇이 하던 일을 Town에서 중단 — tmux 세션에 Claude Code 중단키(ESC). 안전 필터에 걸린 지시 끊기용.
 *  ponytail: 폴링 지연 탓에 드물게 '그 지시'가 아니라 바로 다음 지시를 끊을 수 있다(최선 노력 중단). 끊겨도 다시 시키면 됨. */
export async function interrupt(project) {
  const sess = String(project || '').replace(/-agent$/, '');
  if (!sess) return { ok: false };
  try {
    await run('tmux', ['has-session', '-t', sess]);
    await run('tmux', ['send-keys', '-t', sess, 'Escape']);
    return { ok: true, sess };
  } catch (e) { return { ok: false, error: String(e.message || e) }; }
}

/** kdong: 줄 서 있는 지시 목록(새로고침해도 채팅에 '대기 중'으로 보이게) */
export function queued(project) {
  const sess = String(project || '').replace(/-agent$/, '');
  return (queue.get(sess) || []).map((q) => ({ text: q.text, ts: q.ts }));
}

/** kdong 12-19: 아직 봇에 안 넣은(대기 중) 지시 취소 — 이건 진짜 지운다 */
export function cancelCommand(body) {
  const sess = String(body.project || '').replace(/-agent$/, ''), list = queue.get(sess) || [];
  const i = list.findIndex((q) => q.ts === +body.ts);
  if (i < 0) return { status: 404, error: '이미 봇에게 들어갔어요' };
  list.splice(i, 1); save(); onQueue(list[0]?.project || body.project);
  return { status: 200, ok: true };
}
