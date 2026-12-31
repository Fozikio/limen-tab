import { $, h, icon } from './dom';

// Open menus, dialogs and drawers, newest last. Escape closes the newest.
const stack: Array<() => void> = [];

function pushLayer(close: () => void): void {
  stack.push(close);
}

function dropLayer(close: () => void): void {
  const i = stack.lastIndexOf(close);
  if (i >= 0) stack.splice(i, 1);
}

export function hasLayers(): boolean {
  return stack.length > 0;
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && stack.length) {
    e.preventDefault();
    stack[stack.length - 1]();
  }
});

/** What had the keyboard's attention before a layer opened, so it can go back there afterwards. */
function opener(): () => void {
  const el = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
  return () => {
    // Only when nothing else took focus in the meantime (a menu item may have opened a dialog).
    if (el?.isConnected && (document.activeElement === document.body || !document.activeElement)) el.focus({ preventScroll: true });
  };
}

/** Keeps Tab inside a dialog or drawer instead of wandering onto the page behind it. */
function trapTab(el: HTMLElement): void {
  el.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    const stops = [...el.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([hidden]):not([disabled]), select, textarea, summary, [tabindex="0"]')].filter(
      (x) => x.offsetParent !== null,
    );
    if (!stops.length) return;
    const first = stops[0];
    const last = stops[stops.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  });
}

export type MenuItem = { label: string; run: () => void; danger?: boolean; checked?: boolean } | 'sep';

let closeMenu: (() => void) | null = null;

export function showMenu(x: number, y: number, items: MenuItem[]): void {
  closeMenu?.();
  const refocus = opener();
  const el = h('div', { class: 'menu glass', role: 'menu' });
  el.addEventListener('keydown', (e) => {
    const buttons = [...el.querySelectorAll('button')];
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    let next = -1;
    if (e.key === 'ArrowDown') next = (at + 1) % buttons.length;
    else if (e.key === 'ArrowUp') next = (at - 1 + buttons.length) % buttons.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = buttons.length - 1;
    else if (e.key === 'Tab') e.preventDefault();
    if (next < 0) return;
    e.preventDefault();
    e.stopPropagation();
    buttons[next]?.focus();
  });
  const hasChecks = items.some((i) => i !== 'sep' && i.checked !== undefined);
  for (const item of items) {
    if (item === 'sep') {
      el.append(h('hr'));
      continue;
    }
    el.append(
      h(
        'button',
        {
          type: 'button',
          role: 'menuitem',
          class: item.danger ? 'danger' : '',
          onclick: () => {
            close();
            item.run();
          },
        },
        hasChecks && h('span', { class: 'tick' }, item.checked ? '✓' : ''),
        item.label,
      ),
    );
  }
  const outside = (e: Event): void => {
    if (!el.contains(e.target as Node)) close();
  };
  const close = (): void => {
    el.remove();
    dropLayer(close);
    document.removeEventListener('pointerdown', outside, true);
    window.removeEventListener('blur', close);
    closeMenu = null;
    refocus();
  };
  $('layers').append(el);
  const r = el.getBoundingClientRect();
  el.style.left = Math.max(8, Math.min(x, innerWidth - r.width - 8)) + 'px';
  el.style.top = Math.max(8, Math.min(y, innerHeight - r.height - 8)) + 'px';
  pushLayer(close);
  closeMenu = close;
  document.addEventListener('pointerdown', outside, true);
  window.addEventListener('blur', close);
  el.querySelector('button')?.focus({ preventScroll: true });
}

/** A small panel hung under a button, closed by a click elsewhere or Escape. */
export function showPopover(anchor: HTMLElement, body: HTMLElement, label: string): () => void {
  closeMenu?.();
  const refocus = opener();
  const el = h('div', { class: 'popover glass', role: 'dialog', 'aria-label': label }, body);
  const outside = (e: Event): void => {
    if (!el.contains(e.target as Node)) close();
  };
  const close = (): void => {
    el.remove();
    dropLayer(close);
    document.removeEventListener('pointerdown', outside, true);
    if (closeMenu === close) closeMenu = null;
    refocus();
  };
  $('layers').append(el);
  const a = anchor.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  el.style.left = Math.max(8, Math.min(a.right - r.width, innerWidth - r.width - 8)) + 'px';
  el.style.top = Math.max(8, Math.min(a.bottom + 6, innerHeight - r.height - 8)) + 'px';
  pushLayer(close);
  closeMenu = close;
  document.addEventListener('pointerdown', outside, true);
  return close;
}

export interface Modal {
  close: () => void;
  overlay: HTMLElement;
}

export function openModal(title: string, body: HTMLElement, opts: { class?: string; onClose?: () => void } = {}): Modal {
  const refocus = opener();
  const close = (): void => {
    overlay.remove();
    dropLayer(close);
    opts.onClose?.();
    refocus();
  };
  const panel = h('div', { class: `modal glass ${opts.class ?? ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title || 'Folder' });
  trapTab(panel);
  if (title) {
    panel.append(
      h(
        'div',
        { class: 'modal-head' },
        h('h2', null, title),
        h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Close', onclick: close }, icon('x')),
      ),
    );
  }
  panel.append(body);
  const overlay = h('div', { class: 'overlay' }, panel);
  overlay.addEventListener('pointerdown', (e) => {
    if (e.target === overlay) close();
  });
  $('layers').append(overlay);
  pushLayer(close);
  return { close, overlay };
}

let toastTimer: number | undefined;

export function toast(message: string, action?: { label: string; run: () => void }): void {
  document.querySelector('.toast')?.remove();
  window.clearTimeout(toastTimer);
  const el = h('div', { class: 'toast glass', role: 'status' }, h('span', null, message));
  if (action) {
    el.append(
      h(
        'button',
        {
          type: 'button',
          onclick: () => {
            el.remove();
            action.run();
          },
        },
        action.label,
      ),
    );
  }
  $('layers').append(el);
  toastTimer = window.setTimeout(() => el.remove(), action ? 7000 : 2500);
}

export interface DrawerTab {
  id: string;
  label: string;
  /** Drawn beside the label when the tabs are a rail down the side. */
  icon?: string;
  render: (host: HTMLElement) => void;
}

/**
 * `title` makes the wide kind of drawer: a heading, its tabs as a rail down the side, and the page
 * moved over so it stays in view. `key` is the name its last tab is remembered under (else the side).
 */
export interface DrawerOptions {
  title?: string;
  key?: string;
  /** The tabs are steps taken in order, with Back and Next along the bottom; `done` names the last button. */
  steps?: { done: string };
}

type Side = 'left' | 'right';
const drawers: Partial<Record<Side, () => void>> = {};

const LAST_TAB = 'hometab:drawer-tab:';

/** The tab last looked at in a drawer, so it reopens where it was left. */
export function lastTab(key: string): string | null {
  try {
    return localStorage.getItem(LAST_TAB + key);
  } catch {
    return null;
  }
}

export function openDrawer(side: Side, tabs: DrawerTab[], active: string, opts: DrawerOptions = {}): void {
  drawers[side]?.();
  const refocus = opener();
  const wide = opts.title !== undefined;
  const body = h('div', { class: 'drawer-body', role: 'tabpanel' });
  const tabBar = h('div', { class: wide ? 'tabs rail' : 'tabs', role: 'tablist', 'aria-orientation': wide ? 'vertical' : 'horizontal' });
  const show = (id: string): void => {
    const tab = tabs.find((t) => t.id === id) ?? tabs[0];
    try {
      localStorage.setItem(LAST_TAB + (opts.key ?? side), tab.id);
    } catch {
      // Private window without storage: it just opens on the default tab next time.
    }
    for (const b of tabBar.children) {
      const on = (b as HTMLElement).dataset.id === tab.id;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', String(on));
      // On a narrow screen the rail is a row that scrolls sideways; the chosen one is kept in sight.
      if (on && wide) b.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    body.replaceChildren();
    body.scrollTop = 0;
    if (opts.steps) drawFoot();
    tab.render(body);
  };
  for (const t of tabs) {
    tabBar.append(
      h('button', { type: 'button', role: 'tab', 'data-id': t.id, onclick: () => show(t.id) }, wide && t.icon ? icon(t.icon, 17) : null, wide ? h('span', null, t.label) : t.label),
    );
  }
  // Arrow keys walk the tabs, as they do in any tab list.
  tabBar.addEventListener('keydown', (e) => {
    const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0;
    const buttons = [...tabBar.children] as HTMLElement[];
    const at = buttons.indexOf(document.activeElement as HTMLElement);
    if (!step || at < 0) return;
    e.preventDefault();
    const next = buttons[(at + step + buttons.length) % buttons.length];
    next.focus();
    next.click();
  });
  const close = (): void => {
    scrim.remove();
    el.remove();
    dropLayer(close);
    delete drawers[side];
    if (wide) document.body.classList.remove('aside-' + side);
    refocus();
  };
  // Steps: where we are, and the way back and on.
  const count = h('span', { class: 'step-count' });
  const back = h('button', { type: 'button', class: 'btn', onclick: () => show(tabs[Math.max(0, stepAt() - 1)].id) }, 'Back');
  const next = h('button', { type: 'button', class: 'btn primary', onclick: () => (stepAt() >= tabs.length - 1 ? close() : show(tabs[stepAt() + 1].id)) });
  const stepAt = (): number => Math.max(0, [...tabBar.children].findIndex((b) => b.classList.contains('on')));
  const foot = h('div', { class: 'drawer-foot' }, count, back, next);
  const drawFoot = (): void => {
    const at = stepAt();
    count.textContent = `${at + 1} of ${tabs.length}: ${tabs[at].label}`;
    back.hidden = at === 0;
    next.textContent = at >= tabs.length - 1 ? (opts.steps?.done ?? 'Done') : 'Next';
  };
  const scrim = h('div', { class: 'scrim', onpointerdown: () => close() });
  const shut = h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Close', onclick: close }, icon('x'));
  const el = wide
    ? h(
        'aside',
        { class: `drawer glass wide ${side}${opts.steps ? ' steps' : ''}`, 'aria-label': opts.title },
        h('div', { class: 'drawer-head' }, h('h2', { class: 'drawer-title' }, opts.title), shut),
        opts.steps ? h('div', { class: 'drawer-main' }, body) : h('div', { class: 'drawer-main' }, tabBar, body),
        opts.steps ? foot : null,
      )
    : h('aside', { class: `drawer glass ${side}` }, h('div', { class: 'drawer-head' }, tabBar, shut), body);
  trapTab(el);
  $('layers').append(scrim, el);
  pushLayer(close);
  drawers[side] = close;
  // The page steps aside (styles.css) so what is being changed can be watched changing.
  if (wide) document.body.classList.add('aside-' + side);
  show(active);
}
