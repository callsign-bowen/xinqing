import { sceneProfileEntries, type SceneProfileEntry } from './sceneProfileEntries';
import './forestCampSignMenu.css';

export function createForestCampSignMenu(host: HTMLElement, onSelect: (entry: SceneProfileEntry) => void, onChange: (open: boolean) => void) {
  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'forest-sign-trigger';
  trigger.textContent = '营地灯牌';
  trigger.hidden = true;
  trigger.setAttribute('aria-controls', 'forest-sign-menu');
  trigger.setAttribute('aria-expanded', 'false');
  const menu = document.createElement('div');
  menu.id = 'forest-sign-menu';
  menu.className = 'forest-sign-menu';
  menu.setAttribute('role', 'group');
  menu.setAttribute('aria-label', '营地灯牌入口');
  menu.hidden = true;
  const buttons = sceneProfileEntries.map(([entry, label, icon], index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.style.setProperty('--sign-delay', `${index * 78}ms`);
    button.innerHTML = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icon}"/></svg><span>${entry === 'about' ? '关于我' : label}</span>`;
    button.addEventListener('click', () => { close(); onSelect(entry); });
    menu.append(button);
    return button;
  });
  host.append(trigger, menu);
  let anchor: { x: number; y: number } | undefined;

  function layout() {
    if (!anchor) return;
    const { clientWidth: width, clientHeight: height } = host;
    if (width < 29 || !height) return;
    const x = anchor.x * width, y = anchor.y * height;
    const menuWidth = Math.min(302, width - 28);
    const left = Math.max(14, Math.min(width - menuWidth - 14, x - menuWidth / 2));
    const above = y >= 215;
    const top = above ? Math.max(62, y - 153) : Math.max(62, Math.min(height - 216, y + 23));
    trigger.style.left = `${x}px`;
    trigger.style.top = `${y}px`;
    menu.style.width = `${menuWidth}px`;
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
    menu.classList.toggle('forest-sign-menu-above', above);
    menu.style.setProperty('--sign-anchor', `${Math.max(8, Math.min(menuWidth - 8, x - left))}px`);
  }
  function close(focus = false) {
    if (menu.hidden) return;
    menu.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
    onChange(false);
    if (focus) trigger.focus({ preventScroll: true });
  }
  function toggle(keyboard = false) {
    if (!anchor) return;
    if (!menu.hidden) { close(keyboard); return; }
    menu.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    layout();
    onChange(true);
    if (keyboard) buttons[0].focus({ preventScroll: true });
  }
  trigger.addEventListener('click', event => toggle(event.detail === 0));
  menu.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(true); }
  });
  const observer = new ResizeObserver(layout);
  observer.observe(host);
  return {
    toggle, close,
    position(point: { x: number; y: number; visible: boolean }) {
      anchor = point.visible ? point : undefined;
      trigger.hidden = !anchor;
      if (anchor) layout(); else close();
    },
    dispose() { observer.disconnect(); close(); trigger.remove(); menu.remove(); },
  };
}
