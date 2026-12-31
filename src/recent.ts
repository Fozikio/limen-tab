// The strip under the grid: pages to jump back into, or tabs you just closed.
import { on } from './bus';
import { $, h, icon } from './dom';
import { openLibrary } from './drawers';
import { askAccess, closeTab, faviconUrl, hasAccess, getClosed, getHistory, getOpenTabs, restoreClosed, switchToTab, type OpenTab } from './platform';
import { getState, update } from './store';
import { ago, hostOf } from './util';

// The list scrolls, so it can be long; this only keeps a huge history from slowing the page.
const MOST = 80;
let mode: 'recent' | 'closed' = 'recent';
let ticket = 0;

interface Recent {
  title: string;
  url: string;
  /** Set when the page is open in another tab right now. */
  tab?: OpenTab;
  time: number;
}

const keyOf = (url: string): string => url.replace(/^https?:\/\/(www\.)?/, '').replace(/[/#?]+$/, '');

/**
 * Open tabs first, then recently visited pages. History fills the list out because a phone
 * only reports the tabs it has loaded since the browser started, not every tab in the switcher.
 */
async function recentPages(): Promise<Recent[]> {
  const [tabs, visits] = await Promise.all([getOpenTabs().catch(() => []), getHistory('').catch(() => [])]);
  const seen = new Set<string>();
  const out: Recent[] = [];
  const add = (r: Recent): void => {
    const key = keyOf(r.url);
    if (seen.has(key)) return;
    seen.add(key);
    out.push(r);
  };
  // The browser's own new-tab page is not somewhere to jump back to.
  const real = (url: string): boolean => !/^https?:\/\/ntp\.msn\.com\//.test(url);
  for (const t of tabs) if (real(t.url)) add({ title: t.title, url: t.url, tab: t, time: t.lastAccessed });
  for (const v of visits) if (real(v.url)) add({ title: v.title, url: v.url, time: v.time });
  return out;
}

function favicon(url: string): HTMLElement {
  const src = url ? faviconUrl(url, 16) : null;
  return src ? h('img', { src, alt: '' }) : h('span', { class: 'fav-dot' });
}

function recentRow(r: Recent): HTMLElement {
  const body = [favicon(r.url), h('span', { class: 'row-title' }, r.title || hostOf(r.url)), h('span', { class: 'row-meta' }, r.tab ? 'Open tab' : ago(r.time))];
  const tab = r.tab;
  if (!tab) return h('a', { class: 'row', role: 'listitem', href: r.url, title: r.url, rel: 'noopener noreferrer' }, ...body);
  return h(
    'div',
    { class: 'row', role: 'listitem' },
    h('button', { type: 'button', class: 'row-main', title: r.url, onclick: () => void switchToTab(tab) }, ...body),
    h(
      'button',
      { type: 'button', class: 'row-add', title: 'Close this tab', 'aria-label': `Close ${r.title}`, onclick: () => void closeTab(tab.id).then(render) },
      icon('x', 14),
    ),
  );
}

async function render(): Promise<void> {
  const host = $('recent');
  if (!getState().settings.recentTabs) {
    host.replaceChildren();
    return;
  }
  const fold = (min: boolean): void => {
    update((s) => (s.settings.recentMin = min));
    void render();
  };
  const pill = (title: string, run: () => void): HTMLElement =>
    h('button', { type: 'button', class: 'recent-mini glass', title, 'aria-label': title, 'aria-expanded': 'false', onclick: run }, icon('history', 16), 'Recent');
  const asked = ++ticket;
  const allowed = (await Promise.all([hasAccess('tabs'), hasAccess('history'), hasAccess('sessions')])).some(Boolean);
  if (asked !== ticket) return;
  if (!allowed) {
    // Not allowed to read the browser's lists yet: the pill is the invitation, and nothing is read until it is clicked.
    host.replaceChildren(
      pill('Show your open tabs and recent pages here (the browser will ask you first)', () => {
        void askAccess('tabs', 'history', 'sessions').then((ok) => ok && fold(false));
      }),
    );
    return;
  }
  if (getState().settings.recentMin) {
    ticket++;
    host.replaceChildren(pill('Show recent pages', () => fold(false)));
    return;
  }
  const mine = ++ticket;
  const [recent, closed] = await Promise.all([recentPages(), getClosed().catch(() => [])]);
  if (mine !== ticket) return;
  if (!recent.length && !closed.length) {
    host.replaceChildren();
    return;
  }
  if (mode === 'recent' && !recent.length) mode = 'closed';
  if (mode === 'closed' && !closed.length) mode = 'recent';
  const tab = (value: typeof mode, label: string, count: number): HTMLElement =>
    h(
      'button',
      {
        type: 'button',
        class: mode === value ? 'on' : '',
        disabled: count === 0,
        onclick: () => {
          mode = value;
          void render();
        },
      },
      label,
    );
  const list = h('div', { class: 'list', role: 'list' });
  if (mode === 'recent') list.append(...recent.slice(0, MOST).map(recentRow));
  else {
    for (const c of closed) {
      list.append(
        h(
          'button',
          { type: 'button', class: 'row', role: 'listitem', title: c.url || c.title, onclick: () => void restoreClosed(c.sessionId, true) },
          favicon(c.url),
          h('span', { class: 'row-title' }, c.title),
          c.url && h('span', { class: 'row-meta' }, hostOf(c.url)),
        ),
      );
    }
  }
  host.replaceChildren(
    h(
      'section',
      { class: 'recent glass', 'aria-label': 'Recent pages' },
      h(
        'div',
        { class: 'recent-head' },
        h('div', { class: 'seg' }, tab('recent', 'Jump back in', recent.length), tab('closed', 'Recently closed', closed.length)),
        h('button', { type: 'button', class: 'more', onclick: () => openLibrary(mode === 'recent' ? 'history' : 'closed') }, 'See all'),
        h('button', { type: 'button', class: 'more fold', title: 'Shrink to a button', 'aria-label': 'Shrink recent pages to a button', onclick: () => fold(true) }, icon('minimize', 16)),
      ),
      list,
    ),
  );
}

export function initRecent(): void {
  on('recent', () => void render());
  // Coming back to this tab: the list of other tabs has probably changed.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void render();
  });
  void render();
}
