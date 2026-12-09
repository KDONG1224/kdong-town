// kdong: shadcn/ui Tooltip(Radix) 모양을 그대로 따른 공통 툴팁. 타운은 React 가 아니라 컴포넌트 대신 같은 생김새·동작을 재현했다.
// title 이 붙은 요소에 마우스를 0.3초 올리면 위쪽(자리 없으면 아래)에 뜬다. 브라우저 기본 툴팁은 끈다.
const tip = document.createElement('div');
tip.className = 'ui-tooltip';
tip.setAttribute('role', 'tooltip');
tip.innerHTML = '<span class="txt"></span><i class="arrow"></i>';
document.body.appendChild(tip);
let timer = 0, target = null;

let mx = 0, my = 0;
addEventListener('mousemove', (e) => { mx = e.clientX; my = e.clientY; if (tip.dataset.state === 'open') place(); }, { passive: true });

/** 마우스 바로 위(자리 없으면 아래)에 띄우고, 마우스를 따라 움직인다 */
function place() {
  const t = tip.getBoundingClientRect(), gap = 14;
  const side = my - t.height - gap > 4 ? 'top' : 'bottom';
  const x = Math.max(8, Math.min(innerWidth - t.width - 8, mx - t.width / 2));
  const y = side === 'top' ? my - t.height - gap : my + gap + 8;
  tip.dataset.side = side;
  tip.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  tip.querySelector('.arrow').style.left = `${Math.round(Math.max(10, Math.min(t.width - 10, mx - x)))}px`;
}
function show(el) {
  const text = el.dataset.tip;
  if (!text) return;
  tip.querySelector('.txt').textContent = text;
  tip.dataset.state = 'open';
  place();
}
function hide() { clearTimeout(timer); timer = 0; target = null; tip.dataset.state = 'closed'; }

/** 말줄임(…)으로 잘린 글이면 전체 글을 툴팁 내용으로 */
function ellipsisTip(start) {
  for (let el = start; el && el !== document.body; el = el.parentElement) {
    if (el.scrollWidth <= el.clientWidth + 1 || getComputedStyle(el).textOverflow !== 'ellipsis') continue;
    if (!el.dataset.tip || el.dataset.autoTip) { el.dataset.tip = el.innerText.trim(); el.dataset.autoTip = '1'; }
    return;
  }
}

document.addEventListener('mouseover', (e) => {
  ellipsisTip(e.target);
  const el = e.target.closest?.('[title], [data-tip]');
  if (!el) return;
  if (el.hasAttribute('title')) { const t = el.getAttribute('title'); if (t) el.dataset.tip = t; el.removeAttribute('title'); }
  if (el === target) return;
  hide();
  target = el;
  timer = setTimeout(() => target === el && el.isConnected && show(el), 300);
}, { passive: true });
document.addEventListener('mouseout', (e) => { if (target && !target.contains(e.relatedTarget)) hide(); }, { passive: true });
for (const ev of ['scroll', 'pointerdown', 'keydown', 'blur']) addEventListener(ev, hide, { passive: true, capture: true });
