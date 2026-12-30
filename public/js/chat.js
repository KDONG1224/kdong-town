// kdong: 지휘 채팅 — 오른쪽 패널, 카톡처럼 내 말은 오른쪽 노란 말풍선, 봇 답은 왼쪽 흰 말풍선.
// 봇의 가장 최근 세션 대화(로컬 로그)를 읽어 보여 주고, 보내면 /api/command 로 그 봇 tmux 에 넣는다.
import { GROUPS, BOT_NAME, DEMO_ONLY } from './groups.js';
import { STATUS, esc, markSeen, unread, talkAt } from './util.js';

const PREFIX = '[KDONG Town 지시] ';
// 코드 색칠: 주석·문자열·숫자·키워드·함수 이름만. ponytail: 정규식 한 번 훑기라 문법 오류 코드는 대충 칠해진다 — 정확도가 필요하면 highlight.js
const W = (x) => new Set(x.split(' '));
const KW = {
  c: W('break case catch class const continue default do else export extends false finally for function if import in instanceof let new null of return static super switch this throw true try typeof undefined var void while yield async await boolean byte char double final float int long private protected public short interface implements package throws'),
  py: W('def elif else except finally for from global if import in is lambda None nonlocal not or and pass raise return True False try while with as yield break continue class del assert async await'),
  sql: W('select from where group by order having join left right inner outer on as and or not null is in between like limit offset distinct case when then else end union all insert update delete into values set desc asc with over partition'),
};
function hl(code, lang) {
  const hash = /^(py|python|sh|bash)$/i.test(lang), dash = /^(sql|mysql)$/i.test(lang), kw = hash ? KW.py : dash ? KW.sql : KW.c;
  const re = new RegExp(`(/\\*[\\s\\S]*?\\*/|//.*${hash ? '|#.*' : ''}${dash ? '|--.*' : ''})|("(?:\\\\.|[^"\\\\\\n])*"|'(?:\\\\.|[^'\\\\\\n])*'|\`(?:\\\\.|[^\`\\\\])*\`)|(\\b\\d+(?:\\.\\d+)?\\b)|([A-Za-z_$][\\w$]*)`, 'g');
  let out = '', last = 0;
  for (const m of code.matchAll(re)) {
    out += esc(code.slice(last, m.index)); last = m.index + m[0].length;
    const c = m[1] ? 'cm' : m[2] ? 'st' : m[3] ? 'nu' : kw.has(dash ? m[4].toLowerCase() : m[4]) ? 'kw' : /^\s*\(/.test(code.slice(last)) ? 'fn' : '';
    out += c ? `<span class="${c}">${esc(m[0])}</span>` : esc(m[0]);
  }
  return out + esc(code.slice(last));
}

/** ponytail: 봇 답에 쓰는 만큼만 마크다운(굵게·기울임·코드·링크·목록·제목·구분선·표). 먼저 이스케이프해서 안전하다
 * 줄은 div 로 — span 이면 복사해 붙일 때 줄바꿈이 사라졌다 */
function md(src) {
  const inline = (s) => s
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>')
    .replace(/(https?:\/\/[^\s<)]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
  const out = [];
  let list = null, table = null, code = null;
  const cells = (r) => r.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
  const flush = () => {
    if (list) { out.push(`<ul>${list.join('')}</ul>`); list = null; }
    if (table) {
      const [head, ...rows] = table.filter((r) => !/^\s*\|?[\s:|-]+\|?\s*$/.test(r) || !r.includes('-')); // 구분줄(|---|) 빼기
      const td = (r, t) => `<tr>${cells(r).map((c) => `<${t}>${inline(c)}</${t}>`).join('')}</tr>`;
      out.push(`<div class="tbl"><table><thead>${td(head, 'th')}</thead><tbody>${rows.map((r) => td(r, 'td')).join('')}</tbody></table></div>`);
      table = null;
    }
  };
  for (const line of String(src).split('\n')) {
    const raw = esc(line);
    // 코드 블록(```언어 … ```): 들여쓰기 그대로, 언어 이름과 복사 버튼
    const fence = raw.match(/^\s*```\s*([\w+#-]*)\s*$/);
    if (code) { if (fence) { out.push(`<div class="codeblk"><div class="codehd"><span>${code.lang}</span><button type="button" data-copy>복사</button></div><pre><code>${hl(code.lines.join('\n'), code.lang)}</code></pre></div>`); code = null; } else code.lines.push(line); continue; }
    if (fence) { flush(); code = { lang: esc(fence[1] || 'code'), lines: [] }; continue; }
    if (/^\s*\|.*\|\s*$/.test(raw)) { if (list) flush(); (table ||= []).push(raw); continue; }
    const li = raw.match(/^\s*(?:[-*•]|\d+\.)\s+(.*)$/);
    if (li) { if (table) flush(); (list ||= []).push(`<li>${inline(li[1])}</li>`); continue; }
    flush();
    if (/^\s*(---+|\*\*\*+)\s*$/.test(raw)) out.push('<hr>');
    else if (/^#{1,4}\s+/.test(raw)) out.push(`<div class="h">${inline(raw.replace(/^#{1,4}\s+/, ''))}</div>`);
    else out.push(raw.trim() ? `<div>${inline(raw)}</div>` : '<div class="gap"></div>');
  }
  flush();
  if (code) out.push(`<div class="codeblk"><pre><code>${hl(code.lines.join('\n'), code.lang)}</code></pre></div>`); // 닫는 ``` 없이 끝난 경우
  return out.join('');
}

/** 말풍선 본문: 글 + 첨부(봇의 [[files:..]] 표시, 내 지시의 "(첨부: ..)" 표시) */
function body(text, isBot) {
  let files = [];
  text = text.replace(/\n?\[\[files:([^\]]+)\]\]/g, (_, f) => { files.push(...f.split('|')); return ''; })
    .replace(/\s*\(첨부: ([^)]+)\)\s*$/, (_, f) => { files.push(...f.split(', ')); return ''; }).trim();
  const att = files.map((f) => {
    const url = `/api/file?p=${encodeURIComponent(f)}`, name = esc(f.split('/').pop());
    return /\.(png|jpe?g|gif|webp)$/i.test(f) ? `<a href="${url}" target="_blank" rel="noopener"><img src="${url}" alt="${name}" loading="lazy"></a>` : `<a class="file" href="${url}" target="_blank" rel="noopener">📄 ${name}</a>`;
  }).join('');
  return (text ? (isBot ? md(text) : `<p>${esc(text)}</p>`) : '') + (att ? `<div class="att">${att}</div>` : '');
}

/** kdong: 공개 데모 채팅 — 글자 없이 회색 막대 말풍선만(봇마다 같은 모양, 서버에 묻지 않음) */
function skeleton(p) {
  let h = [...p].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
  const r = () => (h = (Math.imul(h, 1103515245) + 12345) >>> 0) / 2 ** 32;
  const bars = (n) => Array.from({ length: n }, (_, i) => `<i style="width:${Math.round(i === n - 1 && n > 1 ? 35 + r() * 40 : 75 + r() * 25)}%"></i>`).join('');
  const out = [];
  for (let k = 0; k < 7; k++) {
    if (k % 2 === 0) out.push(`<div class="msg me"><div class="bub skel" style="width:${90 + Math.round(r() * 130)}px">${bars(1 + (r() < 0.3))}</div></div>`);
    else out.push(`<div class="msg bot"><div class="line"><div class="md skel" style="width:${200 + Math.round(r() * 120)}px">${bars(1 + Math.floor(r() * 4))}${k === 3 ? `<div class="skel-tbl">${bars(12)}</div>` : ''}</div></div></div>`);
  }
  return `<div class="rows">${out.join('')}</div>`;
}

const took = (ms) => !ms ? '' : ms < 1000 ? `${(ms / 1000).toFixed(1)}s` : ms < 60000 ? `${Math.round(ms / 1000)}s` : `${Math.floor(ms / 60000)}m ${Math.round((ms % 60000) / 1000)}s`;
const tag = (via) => (via ? `<span class="rib"><span class="src ${via === '디스코드' ? 'dc' : 'town'}">${via === '디스코드' ? 'DISCORD' : 'TOWN'}</span></span>` : ''); // 출처 태그(띠는 .rib 안에서만 잘라 말풍선 밖 × 가 안 잘리게)
const hhmm = (ts) => { const d = new Date(ts); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };

/** 로그의 사람 쪽 글을 말풍선으로: 타운 지시·디스코드 메시지만 남기고 시스템 알림류는 뺀다 */
function mine(text) {
  // 여러 줄 지시는 붙여넣기로 들어가서 Claude Code 가 <pasted_content id=..> 로 감싸 기록한다 — 껍질만 벗긴다
  const t = text.replace(/<pasted_content id="[^"]*">\n?([\s\S]*?)\n?<\/pasted_content id="[^"]*">/g, '$1').trim();
  const at = t.indexOf(PREFIX);
  if (at >= 0 && at < 80) return { via: '타운', text: t.slice(at + PREFIX.length) }; // 앞에 남은 입력 찌꺼기는 버린다
  const m = t.match(/^<channel ([^>]*)>([\s\S]*?)<\/channel>/);
  if (m) { const n = +(m[1].match(/attachment_count="(\d+)"/) || [])[1] || 0; return { via: '디스코드', text: m[2].trim(), note: n ? `📎 첨부 ${n}개` : '' }; }
  if (t.startsWith('<') || t.startsWith('[SYSTEM') || t.startsWith('This session is being continued')) return null;
  return { via: '', text: t };
}

export class Chat {
  constructor({ onSent }) {
    this.onSent = onSent;
    this.sessions = [];
    this.project = GROUPS.hq.bots[0];
    this.pending = [];
    const el = (this.el = document.createElement('aside'));
    el.className = 'chat-panel';
    el.hidden = true;
    el.innerHTML = `<header><button type="button" class="burger" data-nav aria-label="봇 목록 접기·펼치기" title="봇 목록 접기·펼치기"><svg class="i-close" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16M16 10l-2 2 2 2"/></svg><svg class="i-open" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16M14 10l2 2-2 2"/></svg></button><div class="head-title"><b class="who-name">지휘</b><span class="state"></span></div><button type="button" class="burger" data-max aria-label="채팅창 크게" title="꽉차게"><svg viewBox="0 0 24 24"><path d="M8 3H4a1 1 0 0 0-1 1v4M16 3h4a1 1 0 0 1 1 1v4M8 21H4a1 1 0 0 1-1-1v-4M16 21h4a1 1 0 0 0 1-1v-4"/></svg></button><button type="button" class="burger fold-btn" data-min aria-label="채팅 접기·펼치기" title="접기·펼치기"><i class="chev"></i></button><button type="button" class="burger" data-restart aria-label="이 봇 재시작" title="이 봇 재시작"><svg viewBox="0 0 24 24"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/></svg></button><button type="button" class="burger" data-x aria-label="닫기" title="닫기"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></header>
      <div class="chat-body"><nav class="chat-bots" aria-label="봇 목록"></nav><div class="chat-main">
      <div class="chat-log" aria-live="polite"></div>
      <div class="chat-files" hidden></div>
      <div class="chat-usage"></div><form class="chat-input"><label class="plus" title="사진·파일 첨부">+<input type="file" multiple hidden></label><textarea rows="1" maxlength="2000" placeholder="메시지 입력"></textarea><button class="send" type="submit">전송</button></form></div></div><i class="grip-r" aria-hidden="true"></i>`;
    document.body.appendChild(el);
    // kdong: 머리줄을 끌면 이동, 네 변·모서리를 끌면 크기 조절(PC만, 기기에 기억)
    const pc = () => !matchMedia('(max-width: 700px)').matches;
    const put = (b) => {
      const w = Math.max(320, Math.min(innerWidth, b.w)), h = Math.max(300, Math.min(innerHeight, b.h));
      Object.assign(el.style, { left: `${Math.max(0, Math.min(innerWidth - w, b.x))}px`, top: `${Math.max(0, Math.min(innerHeight - h, b.y))}px`, width: `${w}px`, height: `${h}px`, right: 'auto', bottom: 'auto' });
    };
    const box = () => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
    try { const b = JSON.parse(localStorage.getItem('kdong:chatBox')); if (b && pc()) put(b); } catch {}
    addEventListener('resize', () => { if (pc() && el.style.left && !el.classList.contains('max')) put(box()); });
    const edge = (e) => { const r = el.getBoundingClientRect(), k = 10; return { l: e.clientX < r.left + k, r: e.clientX > r.right - k, t: e.clientY < r.top + k, b: e.clientY > r.bottom - k }; };
    const CUR = { lt: 'nwse', rb: 'nwse', rt: 'nesw', lb: 'nesw', l: 'ew', r: 'ew', t: 'ns', b: 'ns' };
    const key = (d) => (d.l ? 'l' : d.r ? 'r' : '') + (d.t ? 't' : d.b ? 'b' : '');
    el.addEventListener('pointermove', (e) => { if (e.buttons || !pc() || el.classList.contains('max')) return; const c = CUR[key(edge(e))]; el.style.cursor = c ? `${c}-resize` : ''; el.classList.toggle('edge', !!c); });
    el.addEventListener('pointerdown', (e) => {
      if (!pc() || e.button !== 0 || el.classList.contains('max')) return;
      const d = edge(e), k = key(d);
      const drag = !k && e.target.closest('header') && !e.target.closest('button');
      if (!k && !drag) return;
      e.preventDefault(); el.setPointerCapture(e.pointerId);
      const s0 = box(), x0 = e.clientX, y0 = e.clientY;
      const move = (ev) => {
        const dx = ev.clientX - x0, dy = ev.clientY - y0, b = { ...s0 };
        if (drag) { b.x += dx; b.y += dy; }
        if (d.r) b.w += dx; if (d.b) b.h += dy;
        if (d.l) { b.w = Math.max(320, s0.w - dx); b.x = s0.x + s0.w - b.w; }
        if (d.t) { b.h = Math.max(300, s0.h - dy); b.y = s0.y + s0.h - b.h; }
        put(b);
      };
      const up = () => { el.removeEventListener('pointermove', move); try { localStorage.setItem('kdong:chatBox', JSON.stringify(box())); } catch {} };
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', up, { once: true });
    });
    this.log = el.querySelector('.chat-log');
    this.input = el.querySelector('textarea');
    if (DEMO_ONLY) { this.input.disabled = el.querySelector('.send').disabled = el.querySelector('.plus input').disabled = true; this.input.placeholder = '데모에서는 보낼 수 없어요'; } // kdong: 공개 데모는 보기만
    el.querySelector('[data-x]').onclick = () => this.close();
    // kdong: 무한 스크롤 — 맨 위 가까이 오면 이전 대화를 더 불러오고, 보던 자리는 그대로
    // 손으로 굴렸을 때만 더 불러온다(내용이 바뀌며 생기는 스크롤에 끌려 올라가던 버그)
    const touched = () => { this.handAt = Date.now(); };
    for (const ev of ['wheel', 'touchmove', 'pointerdown', 'keydown']) this.log.addEventListener(ev, touched, { passive: true });
    this.log.addEventListener('scroll', async () => {
      if (Date.now() - (this.handAt || 0) < 1500) this.stick = this.log.scrollHeight - this.log.scrollTop - this.log.clientHeight < 80; // 맨 아래 붙어 있나
      if (this.log.scrollTop > 80 || !this.hasMore || this.moreBusy || Date.now() - (this.handAt || 0) > 1500) return;
      this.moreBusy = true; this.log.classList.add('more');
      const h0 = this.log.scrollHeight, t0 = this.log.scrollTop;
      this.limit = (this.limit || 30) + 30;
      await this.load(false);
      this.log.scrollTop = this.log.scrollHeight - h0 + t0;
      this.log.classList.remove('more'); this.moreBusy = false;
    }, { passive: true });
    document.addEventListener('visibilitychange', () => this.seen());
    // kdong: 채팅 접기 — 머리줄만 남긴다(기기에 기억)
    const setMin = (on) => { el.classList.toggle('min', on); try { localStorage.setItem('kdong:chatMin', on ? '1' : '0'); } catch {} };
    try { if (localStorage.getItem('kdong:chatMin') === '1') el.classList.add('min'); } catch {}
    el.querySelector('[data-min]').onclick = () => setMin(!el.classList.contains('min'));
    // kdong: 채팅창 꽉차게 / 원래 크기 토글 (기기에 기억). 꽉차게면 창 크기 조절에도 안 줄어든다
    const maxBtn = el.querySelector('[data-max]');
    const setMax = (on) => { el.classList.toggle('max', on); maxBtn.title = on ? '원래 크기' : '꽉차게'; maxBtn.setAttribute('aria-label', on ? '채팅창 원래 크기' : '채팅창 크게'); try { localStorage.setItem('kdong:chatMax', on ? '1' : '0'); } catch {} };
    try { if (localStorage.getItem('kdong:chatMax') === '1') setMax(true); } catch {}
    maxBtn.onclick = () => setMax(!el.classList.contains('max'));
    addEventListener('kdong:seen', () => { for (const b of el.querySelectorAll('.chat-bots [data-bot]')) b.classList.toggle('new', unread(b.dataset.bot, this.sessions)); });
    // kdong: 봇 재시작(설정 바꾼 뒤 적용할 때). 하던 일이 끊기니 꼭 묻는다
    el.querySelector('[data-restart]').onclick = async () => {
      const p = this.project, name = BOT_NAME[p], busy = this.statusOf(p) === 'working';
      if (!confirm(`${name} 봇을 재시작할까요?${busy ? '\n지금 일하는 중이라 하던 일이 끊겨요.' : ''}${p === GROUPS.hq.bots[0] ? '\n지휘(원식이)도 잠깐 대화가 끊겨요.' : ''}`)) return;
      try { const r = await (await fetch('/api/admin/restart', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ project: p }) })).json(); alert(r.ok ? `${name} 재시작 중이에요. 10초쯤 걸려요.` : `실패: ${r.error}`); } catch (e) { alert(`실패: ${e.message}`); }
    };
    // 햄버거: 봇 목록 열고 닫기(기기에 기억)
    try { const v = localStorage.getItem('kdong:chatNav'); if (v === '0' || (v === null && matchMedia('(max-width: 700px)').matches)) el.classList.add('nav-closed'); } catch {} // kdong: 폰에선 봇 목록 접힌 채 시작
    el.querySelector('[data-nav]').onclick = () => { el.classList.toggle('nav-closed'); try { localStorage.setItem('kdong:chatNav', el.classList.contains('nav-closed') ? '0' : '1'); } catch {} };
    el.querySelector('.chat-bots').innerHTML = Object.values(GROUPS).map((G) => `<div class="grp">${esc(G.name)}</div>` + G.bots.map((b) => `<button type="button" data-bot="${b}"><i></i><span>${esc(BOT_NAME[b] || b)}</span></button>`).join('')).join('');
    // kdong: 디스코드처럼 켜짐(초록)·꺼짐(회색) 점. 30초마다
    const online = async () => {
      try { this.online = await (await fetch('/api/online')).json(); } catch { return; }
      for (const b of el.querySelectorAll('.chat-bots [data-bot]')) { const v = this.online[b.dataset.bot]; b.querySelector('i').className = v ? 'up' : v === false ? 'down' : ''; }
    };
    online(); setInterval(online, 30e3);
    el.querySelector('.chat-bots').addEventListener('click', (e) => { const b = e.target.closest('[data-bot]'); if (b) this.select(b.dataset.bot); });
    // 첨부: + 버튼, 붙여넣기, 끌어놓기
    this.files = [];
    this.filesEl = el.querySelector('.chat-files');
    el.querySelector('.plus input').addEventListener('change', (e) => { this.addFiles(e.target.files); e.target.value = ''; });
    this.input.addEventListener('paste', (e) => {
      const f = [...(e.clipboardData?.files || [])];
      if (f.length) { e.preventDefault(); this.addFiles(f); return; }
      // kdong: 디스코드처럼 — 붙여넣어 2000자를 넘기면 글 대신 .txt 첨부로
      const t = e.clipboardData?.getData('text/plain') || '';
      if (this.input.value.length + t.length > 2000) {
        e.preventDefault();
        const stamp = new Date().toTimeString().slice(0, 8).replace(/:/g, '');
        this.addFiles([new File([t], `붙여넣은글_${stamp}.txt`, { type: 'text/plain' })]);
      }
    });
    // kdong 12-14: 안쪽 요소를 지나며 나가면 dragleave 의 target 이 자식이라 점선이 남았다 → 들어온 횟수로 센다
    let depth = 0; const off = () => { depth = 0; el.classList.remove('drop'); };
    el.addEventListener('dragenter', (e) => { e.preventDefault(); depth++; el.classList.add('drop'); });
    el.addEventListener('dragover', (e) => e.preventDefault());
    el.addEventListener('dragleave', () => { if (--depth <= 0) off(); });
    for (const t of ['dragend', 'drop', 'pointermove']) addEventListener(t, (e) => { if (t !== 'pointermove' || !e.buttons) el.classList.contains('drop') && off(); });
    el.addEventListener('drop', (e) => { e.preventDefault(); off(); this.addFiles(e.dataTransfer?.files || []); });
    this.filesEl.addEventListener('click', (e) => { const x = e.target.closest('[data-rm]'); if (x) { this.files.splice(+x.dataset.rm, 1); this.drawFiles(); } });
    // 사진은 새 탭 대신 화면 위 뷰어로. 같은 말풍선의 사진끼리 ←/→ 로 넘긴다
    this.viewer = document.createElement('div');
    this.viewer.className = 'img-viewer';
    this.viewer.hidden = true;
    this.viewer.innerHTML = '<button class="nav prev" aria-label="이전">‹</button><img alt=""><button class="nav next" aria-label="다음">›</button><button class="x" aria-label="닫기">×</button><span class="cnt"></span>';
    document.body.appendChild(this.viewer);
    const vImg = this.viewer.querySelector('img');
    const showAt = (i) => { this.vi = (i + this.vlist.length) % this.vlist.length; vImg.src = this.vlist[this.vi]; this.viewer.querySelector('.cnt').textContent = this.vlist.length > 1 ? `${this.vi + 1} / ${this.vlist.length}` : ''; this.viewer.classList.toggle('single', this.vlist.length < 2); };
    const closeV = () => { this.viewer.hidden = true; vImg.removeAttribute('src'); };
    this.log.addEventListener('click', (e) => {
      const a = e.target.closest('.att a'); if (!a || !a.querySelector('img')) return;
      e.preventDefault();
      this.vlist = [...a.parentElement.querySelectorAll('a img')].map((im) => im.closest('a').href);
      this.viewer.hidden = false; showAt(this.vlist.indexOf(a.href));
    });
    this.viewer.addEventListener('click', (e) => {
      if (e.target.closest('.prev')) return showAt(this.vi - 1);
      if (e.target.closest('.next')) return showAt(this.vi + 1);
      if (e.target === vImg) return;
      closeV();
    });
    addEventListener('keydown', (e) => { if (this.viewer.hidden) return; if (e.key === 'Escape') closeV(); else if (e.key === 'ArrowLeft') showAt(this.vi - 1); else if (e.key === 'ArrowRight') showAt(this.vi + 1); });
    this.openActs = new Set();
    this.log.addEventListener('click', (e) => { // 코드 블록 복사
      const b = e.target.closest('[data-copy]'); if (!b) return;
      navigator.clipboard?.writeText(b.closest('.codeblk').querySelector('pre').textContent).then(() => { b.textContent = '복사됨'; setTimeout(() => (b.textContent = '복사'), 1500); }, () => {});
    });
    this.log.addEventListener('click', (e) => { const a = e.target.closest('[data-acts] > button'); if (!a) return; const k = a.parentElement.dataset.acts; this.openActs.has(k) ? this.openActs.delete(k) : this.openActs.add(k); this.load(false); });
    // kdong 12-19: 메시지 숨기기(PC는 올리면, 폰은 꾹 누르면 버튼). 대기 중 지시는 취소
    let press;
    this.log.addEventListener('pointerdown', (e) => { const m = e.target.closest('.msg'); clearTimeout(press); if (m && e.pointerType !== 'mouse') press = setTimeout(() => { for (const o of this.log.querySelectorAll('.msg.sel')) o.classList.remove('sel'); m.classList.add('sel'); navigator.vibrate?.(15); }, 500); });
    for (const t of ['pointerup', 'pointercancel', 'pointermove']) this.log.addEventListener(t, (e) => { if (t !== 'pointermove' || Math.abs(e.movementY) > 4) clearTimeout(press); });
    this.log.addEventListener('contextmenu', (e) => { if (e.target.closest('.msg') && matchMedia('(pointer: coarse)').matches) e.preventDefault(); });
    this.log.addEventListener('click', async (e) => {
      const h = e.target.closest('[data-hide]'), c = e.target.closest('[data-cancel]');
      if (!h && !c) { if (!e.target.closest('.msg.sel')) for (const o of this.log.querySelectorAll('.msg.sel')) o.classList.remove('sel'); return; }
      if (c) {
        const r = await (await fetch('/api/command/cancel', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ project: this.project, ts: +c.dataset.cancel }) })).json().catch(() => ({}));
        if (!r.ok) this.toast(r.error || '취소하지 못했어요'); return this.load(false);
      }
      const key = h.dataset.hide; this.hidden.add(key); this.load(false);
      const put = (hide) => fetch('/api/hidden', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key, hide }) }).then((r) => r.json()).catch(() => ({}));
      if (!(await put(true)).ok) { this.hidden.delete(key); this.load(false); return this.toast('숨기지 못했어요'); }
      this.toast('메시지를 숨겼어요', '되돌리기', async () => { if ((await put(false)).ok) { this.hidden.delete(key); this.load(false); } });
    });
    el.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); this.send(); });
    this.input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !matchMedia('(pointer: coarse)').matches) { e.preventDefault(); this.send(); } });
    this.input.addEventListener('input', () => { this.input.style.height = 'auto'; this.input.style.height = `${Math.min(120, this.input.scrollHeight)}px`; });
  }

  toast(msg, act, fn) {
    this.toastEl?.remove();
    const d = this.toastEl = document.createElement('div'); d.className = 'chat-toast'; d.setAttribute('role', 'status');
    d.innerHTML = `<span>${esc(msg)}</span>${act ? `<button type="button">${esc(act)}</button>` : ''}`;
    d.querySelector('button')?.addEventListener('click', () => { d.remove(); fn(); });
    this.el.appendChild(d); setTimeout(() => d.remove(), 6000);
  }

  get open_() { return !this.el.hidden; }
  /** kdong: 지금 보고 있는 봇은 읽은 걸로 */
  seen() { if (this.open_ && document.visibilityState === 'visible' && this.sessions.length) markSeen(this.project); }
  remember() { try { localStorage.setItem('kdong:chat', JSON.stringify({ open: this.open_, project: this.project })); } catch {} }
  open(project, restore = false) { this.el.hidden = false; if (!restore && this.el.classList.contains('min')) { this.el.classList.remove('min'); try { localStorage.setItem('kdong:chatMin', '0'); } catch {} } /* kdong: 알림·목록에서 열면 접힌 채팅도 펼친다 */ document.body.classList.add('chat-open'); this.select(project && BOT_NAME[project] ? project : this.project); if (!matchMedia('(pointer: coarse)').matches) this.input.focus(); } // kdong: 폰은 키보드가 화면을 덮어서 자동 포커스 안 함
  close() { this.el.hidden = true; document.body.classList.remove('chat-open'); clearInterval(this.timer); clearInterval(this.tick); this.remember(); }
  toggle() { this.open_ ? this.close() : this.open(); }

  /** SSE 로 온 것이 지금 방과 관계있으면 곧 다시 읽는다(여러 개가 몰려도 한 번만) */
  soon() { if (!this.open_ || this.soonT) return; this.soonT = setTimeout(() => { this.soonT = 0; this.load(false); }, 250); }
  onEvent(e) { if (e?.project === this.project) this.soon(); }
  onCommand(c) { if (c?.project === this.project) this.soon(); }

  setState(s) {
    const prev = this.latest(this.project);
    this.sessions = s.sessions || [];
    const cur = this.latest(this.project);
    if (cur && (!prev || cur.id !== prev.id || cur.lastActivity !== prev.lastActivity || cur.status !== prev.status)) this.soon();
    this.seen();
    // kdong: 사이드바 순서 — 지휘는 맨 위 고정, 나머지는 최근 활동순(세션 목록과 같게)
    const nav = this.el.querySelector('.chat-bots'), last = (p) => Math.max(0, ...this.sessions.filter((x) => x.project === p).map(talkAt));
    const btns = [...nav.querySelectorAll('[data-bot]')];
    const want = [...btns].sort((x, y) => (y.dataset.bot === GROUPS.hq.bots[0]) - (x.dataset.bot === GROUPS.hq.bots[0]) || last(y.dataset.bot) - last(x.dataset.bot));
    if (want.some((b, i) => b !== btns[i])) for (const b of want) nav.appendChild(b);
    for (const b of this.el.querySelectorAll('[data-bot]')) {
      const st = this.statusOf(b.dataset.bot);
      b.classList.toggle('new', unread(b.dataset.bot, this.sessions));
      b.title = `${this.online?.[b.dataset.bot] === false ? '꺼짐' : '켜짐'} · ${STATUS[st]?.text || ''}`;
    }
    if (this.open_) this.title();
  }
  statusOf(p) {
    const RANK = { waiting: 0, working: 1, stalled: 2, done: 3, idle: 4, sleep: 5 };
    return this.sessions.filter((x) => x.project === p).reduce((m, x) => ((RANK[x.status] ?? 9) < (RANK[m] ?? 9) ? x.status : m), 'sleep');
  }
  latest(p) { return this.sessions.filter((x) => x.project === p).sort((a, b) => b.lastActivity - a.lastActivity)[0]; }
  /** 헤더 = 지금 방의 봇 이름 + 상태 배지 */
  title() {
    const st = this.statusOf(this.project), c = STATUS[st]?.color || '#9aa0a6';
    this.el.querySelector('.who-name').textContent = BOT_NAME[this.project] || this.project;
    const b = this.el.querySelector('.head-title .state');
    b.textContent = STATUS[st]?.text || '';
    b.style.setProperty('--c', c);
  }

  select(p) {
    this.project = p;
    this.limit = 30; // kdong: 처음엔 최근 것만, 위로 올리면 30개씩 더
    this.stick = true;
    this.seen();
    this.pending = [];
    this.remember();
    for (const b of this.el.querySelectorAll('[data-bot]')) b.classList.toggle('on', b.dataset.bot === p);
    this.el.querySelector(`[data-bot="${p}"]`)?.scrollIntoView({ block: 'nearest' });
    this.title();
    this.log.innerHTML = '<div class="chat-empty">불러오는 중…</div>';
    this.load(true);
    clearInterval(this.timer);
    // 갱신은 SSE(봇 이벤트·상태·대기열)로 바로바로. 20초 폴링은 혹시 놓친 것 대비
    this.timer = setInterval(() => this.load(false), 20000);
    // 진행 표시의 경과 시간은 1초마다(화면 그 부분만)
    clearInterval(this.tick);
    this.tick = setInterval(() => {
      if (!this.typingEl || !this.typingS) return;
      const cur = this.latest(this.project) || this.typingS, ty = this.typing(cur);
      if (ty !== this.lastTyping) { this.typingEl.innerHTML = ty; this.lastTyping = ty; }
    }, 1000);
  }

  async load(scroll) {
    if (DEMO_ONLY) { if (scroll) this.log.innerHTML = skeleton(this.project); return; }
    const s = this.latest(this.project), p = this.project;
    if (!s) { if (this.sessions.length) this.log.innerHTML = '<div class="chat-empty">최근 대화가 없어요. 지시를 보내면 여기서 이어져요.</div>'; return; } // kdong: 상태를 아직 못 받았으면 '불러오는 중' 유지
    let r, ev = [];
    try { r = await (await fetch(`/api/session/${encodeURIComponent(s.id)}/messages?limit=${this.limit || 30}`)).json(); } catch { return; }
    const first = (r.messages || []).find((m) => m.ts)?.ts || Date.now() - 3600e3;
    try { ev = await (await fetch(`/api/events?sid=${encodeURIComponent(s.id)}&since=${first}&limit=400`)).json(); } catch {}
    if (!this.hidden) try { this.hidden = new Set(await (await fetch('/api/hidden')).json()); } catch { this.hidden = new Set(); } // kdong: 숨긴 메시지
    let held = [];
    try { held = await (await fetch(`/api/command/queue?project=${encodeURIComponent(p)}`)).json(); } catch {}
    if (p !== this.project) return;
    this.hasMore = !!r.hasMore && (this.limit || 30) < 300;
    // kdong 12-22: 이번 턴에 이미 답이 온 시각 — '작업 중'이 멈춘 건지 답하고 뒷일 하는 건지 구분하려고
    this.repliedTs = Math.max(0, ...(r.messages || []).filter((m) => m.role === 'assistant' && (m.text || '').trim()).map((m) => m.ts || 0));
    const near = this.stick !== false; // kdong: 형이 위로 올려 둔 게 아니면 늘 맨 아래
    const items = [];
    // 디스코드로 받은 일은 디스코드로 보낸 답만, 타운 지시는 터미널 답을 보여 준다(봇의 터미널 요약은 겹치니 뺀다)
    let lastVia = '';
    for (const m of r.messages || []) {
      if (m.role === 'user') { const x = mine(m.text || ''); if (x) { items.push({ me: true, ...x, ts: m.ts, key: m.key }); lastVia = x.via; } }
      else if (m.role === 'assistant' && (m.text || '').trim()) {
        if (m.kind === 'discord') items.push({ me: false, text: m.text.trim(), ts: m.ts, via: '디스코드', key: m.key });
        else if (lastVia !== '디스코드') items.push({ me: false, text: m.text.trim(), ts: m.ts, via: '', key: m.key, flag: m.kind === 'flag' });
      }
    }
    // 작업 기록: 끝난 도구 호출(오류 포함). 디스코드 답장 도구는 말풍선으로 이미 보이니 뺀다
    for (const e of Array.isArray(ev) ? ev : []) if (e.kind === 'toolEnd' && !/discord.*reply/i.test(e.tool || '')) items.push({ act: true, label: e.label || e.tool, detail: e.detail || '', errText: e.errorText || '', err: !!e.isError, sub: !!e.sub, ts: e.ts, dur: e.dur || 0 });
    items.sort((a, b) => (a.ts || 0) - (b.ts || 0));
    this.pending = this.pending.filter((q) => Date.now() - q.ts < 60000 && !items.some((it) => it.me && it.text.replace(/\s*\(첨부: [^)]+\)\s*$/, '').endsWith(q.text)));
    // 서버에 줄 서 있는 지시(새로고침해도 남는다). 같은 글의 '보내는 중'은 이걸로 대신한다
    const heldTexts = new Set((Array.isArray(held) ? held : []).map((q) => q.text));
    this.pending = this.pending.filter((q) => !heldTexts.has(q.text) && ![...heldTexts].some((t) => t.startsWith(q.text)));
    for (const q of Array.isArray(held) ? held : []) items.push({ text: q.text.replace(/\s*\(첨부: [^)]+\)\s*$/, ''), ts: q.ts, me: true, wait: true, held: true, via: '타운' });
    for (const q of this.pending) items.push({ ...q, me: true, wait: !q.sent });
    // 연달은 작업 기록은 한 줄로 접는다
    const rows = [];
    for (const it of items) {
      if (it.key && this.hidden.has(it.key)) continue;
      const last = rows.at(-1);
      if (it.act && last?.acts) last.acts.push(it); else rows.push(it.act ? { acts: [it], ts: it.ts } : it);
    }
    const parts = rows.map((it) => {
      if (it.acts) {
        const key = String(it.ts), open = this.openActs?.has(key), errs = it.acts.filter((a) => a.err).length, tail = it.acts.at(-1);
        const span = it.acts.length > 1 ? (tail.ts - (it.acts[0].ts - (it.acts[0].dur || 0))) : tail.dur; // 첫 도구 시작 ~ 마지막 끝
        const head = `${it.acts.length > 1 ? `작업 ${it.acts.length}개` : '작업'}${span ? ` · ${took(span)}` : ''} · ${esc(tail.label)}${errs ? ` · <em>실패 ${errs}</em>` : ''}`;
        return `<div class="acts${open ? ' open' : ''}" data-acts="${key}"><button type="button">${open ? '▾' : '▸'} ${head}</button>${open ? `<ol>${it.acts.map((a) => `<li class="${a.err ? 'err' : ''}" title="${esc([a.detail || a.label, a.errText].filter(Boolean).join('\n'))}">${a.sub ? '↳ ' : ''}${esc(a.label)} <span>${a.dur ? `${took(a.dur)} · ` : ''}${hhmm(a.ts)}</span></li>`).join('')}</ol>` : ''}</div>`;
      }
      const x = it.held ? `<button type="button" class="hide" data-cancel="${it.ts}" title="보내지 않고 취소" aria-label="취소">×</button>` : it.key ? `<button type="button" class="hide" data-hide="${esc(it.key)}" title="이 메시지 숨기기" aria-label="숨기기">×</button>` : '';
      if (it.me) return `<div class="msg me${it.via === '타운' ? ' town' : ''}${it.wait ? ' wait' : ''}"><span class="meta">${it.held ? '대기 중 · 봇이 일 끝나면 전달' : it.wait ? '보내는 중' : hhmm(it.ts)}</span><div class="bub">${x}${tag(it.via)}${it.note ? `<small>${esc(it.note)}</small>` : ''}${body(it.text, false)}</div></div>`;
      return `<div class="msg bot${it.flag ? ' flag' : ''}"><div class="who">${esc(BOT_NAME[p])}</div><div class="line"><div class="md">${x}${it.flag ? '' : tag(it.via || '타운')}${body(it.text, true)}</div><span class="meta">${hhmm(it.ts)}</span></div></div>`;
    });
    // 3초마다 통째로 다시 그리면 마우스를 올려 둔 줄이 새 요소로 바뀌어 툴팁이 안 뜬다.
    // 줄마다 비교해서 내용이 바뀐 줄만 갈아 끼운다(봇이 일하는 동안에도 지난 줄은 그대로 남는다)
    if (!this.rowsEl || !this.log.contains(this.rowsEl)) { this.log.innerHTML = '<div class="rows"></div><div class="typing-slot"></div>'; this.rowsEl = this.log.firstChild; this.typingEl = this.log.lastChild; this.ro?.observe(this.rowsEl); }
    if (!parts.length) parts.push('<div class="chat-empty">아직 대화가 없어요.</div>');
    const kids = this.rowsEl.children;
    parts.forEach((h, i) => {
      const cur = kids[i];
      if (cur && cur.dataset.h === h) return;
      const t = document.createElement('template'); t.innerHTML = h;
      const el = t.content.firstElementChild; el.dataset.h = h;
      cur ? cur.replaceWith(el) : this.rowsEl.appendChild(el);
    });
    while (kids.length > parts.length) kids[kids.length - 1].remove();
    this.typingS = s;
    const ty = this.typing(s);
    if (ty !== this.lastTyping) { this.typingEl.innerHTML = ty; this.lastTyping = ty; }
    if (scroll) this.stick = true;
    if (scroll || near) this.log.scrollTop = this.log.scrollHeight;
    // 그림이 늦게 뜨거나, 접혀 있다 펼쳐지는 등 높이가 바뀌어도 맨 아래 유지
    if (!this.ro) { this.ro = new ResizeObserver(() => { if (this.stick !== false && !this.moreBusy) this.log.scrollTop = this.log.scrollHeight; }); this.ro.observe(this.rowsEl); this.ro.observe(this.log); }
  }

  /** 맨 아래 진행 표시: 지금 하는 일과 경과 시간 */
  typing(s) {
    // kdong 12-22: 지금 보는 세션 상태만 본다. 예전엔 그 봇의 모든 세션 중 가장 바쁜 걸 써서, 옛 세션이 '작업 중'이면 이 대화가 끝나도 표시가 안 꺼졌다
    const st = s?.status || this.statusOf(this.project);
    if (st === 'working') {
      const cur = s.current?.label ? ` · ${esc(s.current.label)}` : '', subs = s.subagents?.length ? ` · 도우미 ${s.subagents.length}` : '';
      const sec = s.turnStartedAt ? Math.round((Date.now() - s.turnStartedAt) / 1000) : 0;
      // kdong: 이번 턴에 이미 답이 왔는데도 계속 일하면 '답 보냄 · 이어서 작업 중'으로 — 멈춘/에러로 오해 안 하게
      const replied = this.repliedTs && s.turnStartedAt && this.repliedTs >= s.turnStartedAt;
      const verb = replied ? '답 보냄 · 이어서 작업 중' : '작업 중';
      return `<div class="typing"><i></i><i></i><i></i><span>${esc(BOT_NAME[this.project])} ${verb}${cur}${subs}${sec ? ` · ${took(sec * 1000)}` : ''}</span></div>`;
    }
    if (st === 'waiting') return '<div class="typing wait"><span>● 답을 기다리는 중</span></div>';
    return '';
  }

  addFiles(list) {
    if (DEMO_ONLY) return;
    for (const f of list) if (f.size <= 25 << 20) this.files.push(f);
    this.drawFiles();
  }
  drawFiles() {
    this.filesEl.hidden = !this.files.length;
    this.filesEl.innerHTML = this.files.map((f, i) => `<span class="chip">${f.type.startsWith('image/') ? `<img src="${URL.createObjectURL(f)}" alt="">` : '📄'}<b>${esc(f.name)}</b><button type="button" data-rm="${i}" aria-label="빼기">×</button></span>`).join('');
  }

  async send() {
    if (DEMO_ONLY) return;
    let text = this.input.value.trim();
    const files = this.files.splice(0);
    if (!text && !files.length) return;
    const project = this.project;
    this.input.value = ''; this.input.style.height = 'auto'; this.drawFiles();
    const note = files.length ? `📎 ${files.map((f) => f.name).join(', ')}` : '';
    const q = { text: text || '(첨부)', note, via: '타운', ts: Date.now() };
    this.pending.push(q);
    this.load(true);
    const fail = (m) => { this.pending = this.pending.filter((q) => q.text !== (text || '(첨부)')); const d = document.createElement('div'); d.className = 'chat-empty err'; d.textContent = m; this.log.appendChild(d); setTimeout(() => d.remove(), 6000); };
    try {
      const paths = [];
      for (const f of files) {
        const u = await (await fetch('/api/upload', { method: 'POST', headers: { 'x-name': encodeURIComponent(f.name), 'content-type': f.type || 'application/octet-stream' }, body: f })).json();
        if (!u.ok) return fail(u.error || '첨부를 올리지 못했어요');
        paths.push(u.path);
      }
      const full = `${text || '첨부한 파일 확인해줘.'}${paths.length ? ` (첨부: ${paths.join(', ')})` : ''}`;
      q.text = full.replace(/\s*\(첨부: [^)]+\)\s*$/, '') || '(첨부)';
      const r = await (await fetch('/api/command', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ project, text: full }) })).json();
      if (!r.ok) return fail(r.error || '보내지 못했어요');
      // kdong: 서버가 봇 입력창에 넣었으면 바로 '보냄'으로. 봇 기록에 뜰 때까지 '보내는 중'으로 두지 않는다
      if (!r.queued) { q.sent = true; this.load(false); }
      // kdong: 줄 선 지시는 말풍선의 '대기 중'으로 보인다. 따로 안내 줄을 붙이면 rows 밖이라 안 지워져 쌓였다
      this.onSent?.(project);
    } catch (e) { fail(e.message); }
  }
}
