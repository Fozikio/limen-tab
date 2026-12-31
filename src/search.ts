import { emit, on } from './bus';
import { $, h, icon } from './dom';
import { focusFirstTile, rowIcon } from './grid';
import { searchDefault, switchToTab } from './platform';
import { getState, update } from './store';
import { suggest, type Suggestion } from './suggest';
import { showMenu, toast } from './ui';
import { calc, hostOf, looksLikeUrl, safeUrl } from './util';

export interface Engine {
  id: string;
  name: string;
  /** `%s` is replaced by the query. null means "ask the browser". */
  url: string | null;
  /** Typing `!bang words` uses this engine for one search. */
  bang?: string;
}

export const ENGINES: Engine[] = [
  { id: 'default', name: 'Browser default', url: null },
  { id: 'google', name: 'Google', url: 'https://www.google.com/search?q=%s', bang: 'g' },
  { id: 'ddg', name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=%s', bang: 'd' },
  { id: 'bing', name: 'Bing', url: 'https://www.bing.com/search?q=%s', bang: 'b' },
  { id: 'brave', name: 'Brave', url: 'https://search.brave.com/search?q=%s', bang: 'br' },
  { id: 'youtube', name: 'YouTube', url: 'https://www.youtube.com/results?search_query=%s', bang: 'yt' },
  { id: 'wikipedia', name: 'Wikipedia', url: 'https://en.wikipedia.org/w/index.php?search=%s', bang: 'w' },
  { id: 'github', name: 'GitHub', url: 'https://github.com/search?q=%s', bang: 'gh' },
];

/** The built-in engines, then any the user added. */
export function engines(): Engine[] {
  return [...ENGINES, ...getState().settings.customEngines];
}

const KIND_LABEL: Record<Suggestion['kind'], string> = { shortcut: 'Shortcut', tab: 'Switch to tab', bookmark: 'Bookmark', history: 'History' };

function open(url: string, newTab: boolean): void {
  if (newTab) window.open(url, '_blank', 'noopener');
  else location.assign(url);
}

function go(text: string, chosen: Engine, newTab: boolean): void {
  let q = text.trim();
  if (!q) return;
  let engine = chosen;
  const bang = /^!(\w+)\s+(.+)$/.exec(q);
  const banged = bang && engines().find((e) => e.bang === bang[1].toLowerCase());
  if (bang && banged) {
    engine = banged;
    q = bang[2];
  }
  const direct = !banged && looksLikeUrl(q) ? safeUrl(q) : null;
  if (direct) open(direct, newTab);
  else if (engine.url) open(engine.url.replace('%s', encodeURIComponent(q)), newTab);
  else void searchDefault(q, newTab);
}

function renderSearch(): void {
  const settings = getState().settings;
  const engine = engines().find((e) => e.id === settings.engine) ?? ENGINES[0];
  let items: Suggestion[] = [];
  let selected = -1;
  let ticket = 0;

  const list = h('div', { class: 'suggest glass', role: 'listbox', hidden: true });
  // Keep focus in the box while a suggestion is being clicked.
  list.addEventListener('pointerdown', (e) => e.preventDefault());
  const hide = (): void => {
    ticket++;
    items = [];
    selected = -1;
    list.hidden = true;
    list.replaceChildren();
  };
  const mark = (): void => {
    [...list.children].forEach((el, i) => {
      el.classList.toggle('sel', i === selected);
      el.setAttribute('aria-selected', String(i === selected));
    });
  };
  // A typed sum shows its answer in the box; clicking it copies the number.
  const answer = h('button', {
    type: 'button',
    class: 'answer',
    hidden: true,
    title: 'Copy the answer',
    onclick: () =>
      void navigator.clipboard.writeText(answer.dataset.value ?? '').then(
        () => toast('Answer copied.'),
        () => toast("Couldn't copy the answer."),
      ),
  });
  const refresh = (): void => {
    const q = input.value.trim();
    const worked = looksLikeUrl(q) ? null : calc(q);
    answer.hidden = worked === null;
    if (worked !== null) {
      answer.dataset.value = String(worked);
      answer.textContent = '= ' + worked.toLocaleString(undefined, { maximumFractionDigits: 10 });
    }
    if (!getState().settings.suggestions || !q || q.startsWith('!')) {
      hide();
      return;
    }
    const mine = ++ticket;
    void suggest(q, 6).then((found) => {
      if (mine !== ticket) return;
      items = found;
      selected = -1;
      list.replaceChildren(
        ...found.map((s) => {
          return h(
            'a',
            {
              class: 'row',
              href: s.url,
              role: 'option',
              rel: 'noopener noreferrer',
              title: s.url,
              onclick: (e: Event) => {
                // Already open somewhere: go to that tab instead of loading it again.
                if (!s.tab) return;
                e.preventDefault();
                void switchToTab(s.tab);
              },
            },
            rowIcon(s.url),
            h('span', { class: 'row-title' }, s.title || hostOf(s.url)),
            h('span', { class: 'row-meta' }, `${hostOf(s.url)} · ${KIND_LABEL[s.kind]}`),
          );
        }),
      );
      list.hidden = found.length === 0;
    });
  };

  const input = h('input', {
    id: 'search-input',
    type: 'text',
    autocomplete: 'off',
    spellcheck: 'false',
    'aria-label': 'Search or enter an address',
    placeholder: engine.url ? `Search ${engine.name} or type an address` : 'Search or type an address',
    oninput: refresh,
    onblur: hide,
    onkeydown: (e: KeyboardEvent) => {
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && items.length) {
        e.preventDefault();
        const step = e.key === 'ArrowDown' ? 1 : -1;
        // -1 is "nothing picked": Enter then searches for what was typed.
        selected = ((selected + 1 + step + items.length + 1) % (items.length + 1)) - 1;
        mark();
      } else if (e.key === 'ArrowDown' && !input.value) {
        // Nothing typed: Down walks out of the box onto the grid.
        if (focusFirstTile()) e.preventDefault();
      } else if (e.key === 'Escape' && !list.hidden) {
        e.preventDefault();
        e.stopPropagation();
        hide();
      } else if (e.key === 'Escape' && input.value) {
        e.preventDefault();
        input.value = '';
        refresh();
      } else if (e.key === 'Enter') {
        const newTab = e.altKey || e.ctrlKey;
        const pick = items[selected];
        if (pick) {
          e.preventDefault();
          if (pick.tab && !newTab) void switchToTab(pick.tab);
          else open(pick.url, newTab);
        } else if (newTab) {
          e.preventDefault();
          go(input.value, engine, true);
        }
      }
    },
  });
  const pick = h(
    'button',
    {
      type: 'button',
      class: 'engine',
      title: 'Choose a search engine',
      onclick: () => {
        const r = pick.getBoundingClientRect();
        showMenu(
          r.left,
          r.bottom + 6,
          engines().map((e) => ({
            label: e.bang ? `${e.name}  ·  !${e.bang}` : e.name,
            checked: e.id === engine.id,
            run: () => {
              update((s) => (s.settings.engine = e.id));
              emit('search');
              focusSearch();
            },
          })),
        );
      },
    },
    engine.url ? engine.name : 'Search',
    icon('chevron', 14),
  );
  $('search').replaceChildren(
    h(
      'form',
      {
        class: 'search glass',
        role: 'search',
        onsubmit: (e: Event) => {
          e.preventDefault();
          go(input.value, engine, false);
        },
      },
      pick,
      input,
      answer,
      h('button', { type: 'submit', class: 'icon-btn', 'aria-label': 'Search' }, icon('search')),
    ),
    list,
  );
}

export function focusSearch(): void {
  document.getElementById('search-input')?.focus();
}

export function initSearch(): void {
  on('search', renderSearch);
  renderSearch();
}
