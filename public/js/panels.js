// 매개浮层独立折叠；内容节点保留，실시간更新与滚动位置不受影响。
const KEY = 'agent-town:collapsed-panels';
export class PanelControls {
  constructor({ onLayout } = {}) {
    this.onLayout = onLayout;
    this.panels = new Map();
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch {}
    for (const root of document.querySelectorAll('[data-panel]')) {
      const content = root.querySelector('.panel-content');
      const button = document.createElement('button');
      button.className = 'panel-toggle';
      button.type = 'button';
      button.setAttribute('aria-controls', content.id);
      const icon = document.createElement('span'), caption = document.createElement('span');
      icon.setAttribute('aria-hidden', 'true');
      caption.className = 'panel-toggle-caption';
      caption.textContent = root.dataset.panel;
      button.append(icon, caption);
      root.append(button);
      this.panels.set(root.id, { root, content, button, icon });
      button.addEventListener('click', (event) => {
        event.stopPropagation();
        this.set(root.id, !root.classList.contains('is-collapsed'));
      });
      this.set(root.id, saved[root.id] ?? (root.id === 'left' && matchMedia('(max-width: 900px)').matches), false); // kdong: 폰에선 세션 바 접힌 채 시작
    }
    document.addEventListener('panel-expand', (event) => this.set(event.detail, false));
  }

  set(id, collapsed, persist = true) {
    const panel = this.panels.get(id);
    if (!panel) return;
    const { root, content, button, icon } = panel;
    root.classList.toggle('is-collapsed', collapsed);
    content.inert = collapsed;
    button.setAttribute('aria-expanded', String(!collapsed));
    button.setAttribute('aria-label', `${collapsed ? '펼치기' : '접기'}${root.dataset.panel}`);
    button.title = `${collapsed ? '펼치기' : '접기'}${root.dataset.panel}`;
    icon.className = 'chev'; // kdong: −/＋ 대신 셰브런(CSS)
    if (collapsed && content.contains(document.activeElement)) button.focus({ preventScroll: true });
    if (id === 'drawer') document.body.classList.toggle('drawer-collapsed', collapsed);
    if (persist) {
      const saved = Object.fromEntries([...this.panels].map(([key, p]) => [key, p.root.classList.contains('is-collapsed')]));
      try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch {}
      this.onLayout?.();
    }
  }
}
