// kdong: Claude 사용 한도 표시 — 위 가운데 알약(누르면 자세히) + 채팅 입력창 위 한 줄(현재 세션)
const $ = (id) => document.getElementById(id);
const left = (t) => {
  const m = Math.max(0, Math.round((t - Date.now()) / 60000));
  return m >= 60 ? `${Math.floor(m / 60)}시간 ${m % 60}분 뒤` : `${m}분 뒤`;
};
const when = (t) => { const d = new Date(t); return `${'일월화수목금토'[d.getDay()]} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };
const lv = (p) => (p >= 95 ? 'bad' : p >= 80 ? 'warn' : '');
const bar = (name, w, reset) => (!w ? '' : `<div class="u-row ${lv(w.pct)}"><div class="u-top"><b>${name}</b><span>${w.pct}%</span></div><div class="u-bar"><i style="width:${Math.min(100, w.pct)}%"></i></div><small>${reset(w.resetsAt)} 초기화</small></div>`);

export function startUsage() {
  const pill = $('usage');
  pill.addEventListener('click', () => pill.classList.toggle('open'));
  const draw = (u) => {
    if (!u || u.error || !u.session) { pill.hidden = !u?.error; pill.innerHTML = `<div class="u-pill">${u?.error || ''}</div>`; for (const el of document.querySelectorAll('.chat-usage')) el.textContent = ''; return; }
    pill.hidden = false;
    const worst = Math.max(u.session.pct, u.week?.pct || 0);
    pill.className = `usage ${lv(worst)}${pill.classList.contains('open') ? ' open' : ''}`;
    pill.innerHTML = `<button type="button" class="u-pill" aria-label="Claude 사용 한도">세션 ${u.session.pct}% · 주간 ${u.week?.pct ?? '-'}%</button>
      <div class="u-more">${bar('현재 세션 (5시간)', u.session, (t) => (t ? left(t) : ''))}${bar('주간', u.week, (t) => (t ? when(t) : ''))}${bar('주간 · Opus', u.opus, (t) => (t ? when(t) : ''))}${bar('주간 · Sonnet', u.sonnet, (t) => (t ? when(t) : ''))}</div>`;
    for (const el of document.querySelectorAll('.chat-usage')) { el.className = `chat-usage ${lv(u.session.pct)}`; el.textContent = `현재 세션 ${u.session.pct}% 사용${u.session.resetsAt ? ` · ${left(u.session.resetsAt)} 초기화` : ''}`; }
  };
  let last = null;
  const load = async () => { try { last = await (await fetch('/api/usage')).json(); } catch { last = null; } draw(last); };
  load(); setInterval(load, 60e3); setInterval(() => last && draw(last), 30e3); // 남은 시간 글자는 30초마다
}
