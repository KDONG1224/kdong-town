// kdong: Claude 사용 한도(현재 세션 5시간·주간). Claude Code 의 /usage 가 쓰는 주소를 서버의 로그인 토큰으로 대신 묻는다.
// 토큰은 ~/.claude/.credentials.json 에서 그때그때 읽기만 하고(봇들이 갱신해 둠) 밖으로 내보내지 않는다. 1분 캐시.
// ponytail: 공개 API 가 아니라 바뀌면 깨진다 — 그땐 화면에 '못 읽음'으로만 보이게 한다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CRED = path.join(os.homedir(), '.claude', '.credentials.json');
let cache = { at: 0, data: null };

const pick = (w) => (w ? { pct: Math.round(w.utilization_precise ?? w.utilization ?? 0), resetsAt: w.resets_at ? Date.parse(w.resets_at) : null } : null);

export async function usage() {
  if (Date.now() - cache.at < 60e3 && cache.data) return cache.data;
  let token;
  try { token = JSON.parse(fs.readFileSync(CRED, 'utf8')).claudeAiOauth?.accessToken; } catch {}
  if (!token) return { error: '로그인 정보를 못 읽음' };
  try {
    const r = await fetch('https://api.anthropic.com/api/oauth/usage', { headers: { Authorization: `Bearer ${token}`, 'anthropic-beta': 'oauth-2025-04-20', 'User-Agent': 'kdong-town' }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) { // 실패도 1분은 다시 묻지 않는다(429 를 키우지 않게). 직전 값이 있으면 그걸 보여 준다
      const err = { error: r.status === 401 ? '로그인 갱신 대기' : r.status === 429 ? '잠시 뒤 다시 확인' : `한도 조회 실패 ${r.status}` };
      cache = { at: Date.now(), data: cache.data && !cache.data.error ? cache.data : err };
      return cache.data;
    }
    const j = await r.json();
    const data = { session: pick(j.five_hour), week: pick(j.seven_day), opus: pick(j.seven_day_opus), sonnet: pick(j.seven_day_sonnet), at: Date.now() };
    cache = { at: Date.now(), data };
    return data;
  } catch (e) { return { error: '한도 조회 실패' }; }
}

/** 90% 넘는 순간 한 번 알림(초기화 주기마다 한 번) */
export function watchUsage(notify) {
  const told = new Set();
  const tick = async () => {
    const u = await usage();
    for (const [k, name] of [['session', '현재 세션'], ['week', '주간']]) {
      const w = u?.[k];
      if (!w || w.pct < 90) continue;
      const key = `${k}:${w.resetsAt}`;
      if (told.has(key)) continue;
      told.add(key);
      notify(`Claude ${name} 한도 ${w.pct}%`, '곧 봇들이 멈출 수 있어요. 급하지 않은 일은 미뤄 주세요');
    }
  };
  setInterval(tick, 5 * 60e3); tick();
}
