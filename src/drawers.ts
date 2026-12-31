import { ALL, emit, type Topic } from './bus';
import { h, icon } from './dom';
import { addFolder, addLink } from './grid';
import { clearIcons } from './icons';
import { ACCENTS, applyStyle, CLOCK_FONTS, isStyle, STYLES } from './look';
import { placePicker } from './place';
import { ALL_ACCESS, askAccess, askSiteAccess, closeTab, dropAccess, dropSiteAccess, faviconUrl, hasAccess, isAndroid, type Access, getBookmarks, getClosed, getHistory, getOpenTabs, restoreClosed, switchToTab, type BookmarkNode, type OpenTab } from './platform';
import { SCENE_IDS, SCENES } from './scenes';
import { engines } from './search';
import { SKIES, SKY_TIMES } from './sky';
import { defaultSettings, getState, replaceState, uid, update } from './store';
import type { Rotate, Settings, State, Todo } from './types';
import { lastTab, openDrawer, toast } from './ui';
import { ago, debounce, safeUrl, tileName } from './util';
import { addWallpapers, customGradient, deleteWallpaper, GRADIENTS, listWallpapers } from './wallpaper';
import { showWelcome } from './welcome';

const empty = (text: string): HTMLElement => h('div', { class: 'empty' }, text);

// ---------- left: bookmarks, history, closed tabs ----------

/** `pageTitle`: the title is a web page's own (often a sentence), so a tile made from it gets a shorter name. */
function linkRow(title: string, url: string, meta?: string, pageTitle = false): HTMLElement {
  const fav = faviconUrl(url, 16);
  return h(
    'a',
    { class: 'row', href: url, title: url, rel: 'noopener noreferrer' },
    fav ? h('img', { src: fav, alt: '' }) : h('span', { class: 'fav-dot' }),
    h('span', { class: 'row-title' }, title || url),
    meta && h('span', { class: 'row-meta' }, meta),
    h(
      'button',
      {
        type: 'button',
        class: 'row-add',
        title: 'Add to the grid',
        'aria-label': `Add ${title || url} to the grid`,
        onclick: (e: Event) => {
          e.preventDefault();
          e.stopPropagation();
          // A bookmark can point at a browser screen or be a snippet of script; neither can be a shortcut.
          const href = safeUrl(url);
          if (!href) {
            toast("That address can't be a shortcut.");
            return;
          }
          const name = pageTitle ? tileName(title, href) : title || tileName('', href);
          if (addLink(name, href)) toast(`Added ${name}`);
        },
      },
      icon('plus', 15),
    ),
  );
}

function bookmarkNode(n: BookmarkNode, open: boolean): HTMLElement {
  if (n.url) return linkRow(n.title, n.url);
  return h(
    'details',
    { class: 'bm-folder', open },
    h(
      'summary',
      null,
      icon('folder', 16),
      h('span', { class: 'row-title' }, n.title || 'Folder'),
      h(
        'button',
        {
          type: 'button',
          class: 'row-add',
          title: 'Add this folder to the grid',
          'aria-label': `Add the folder ${n.title} to the grid`,
          onclick: (e: Event) => {
            e.preventDefault();
            e.stopPropagation();
            const links = flatten(n.children ?? []).map((c) => ({ title: c.title, url: c.url ?? '' }));
            if (!links.length) {
              toast('That folder has no bookmarks in it.');
              return;
            }
            const added = addFolder(n.title || 'Folder', links);
            toast(added ? `Added ${n.title || 'folder'} (${added})` : 'Nothing in that folder can be a shortcut.');
          },
        },
        icon('plus', 15),
      ),
    ),
    ...(n.children ?? []).map((c) => bookmarkNode(c, false)),
  );
}

function flatten(nodes: BookmarkNode[], out: BookmarkNode[] = []): BookmarkNode[] {
  for (const n of nodes) {
    if (n.url) out.push(n);
    if (n.children) flatten(n.children, out);
  }
  return out;
}

function bookmarksTab(host: HTMLElement): void {
  let tree: BookmarkNode[] = [];
  const list = h('div', { class: 'list' });
  const filter = h('input', { class: 'field', type: 'search', placeholder: 'Filter bookmarks', 'aria-label': 'Filter bookmarks' });
  const draw = (): void => {
    const q = filter.value.trim().toLowerCase();
    list.replaceChildren();
    if (q) {
      const hits = flatten(tree).filter((n) => (n.title + ' ' + n.url).toLowerCase().includes(q));
      for (const n of hits.slice(0, 200)) list.append(linkRow(n.title, n.url ?? ''));
    } else {
      for (const root of tree) for (const n of root.children ?? []) list.append(bookmarkNode(n, true));
    }
    if (!list.childElementCount) list.append(empty(q ? 'Nothing matches.' : 'No bookmarks yet.'));
  };
  filter.addEventListener('input', draw);
  host.append(filter, list);
  void getBookmarks().then(
    (t) => {
      tree = t;
      draw();
    },
    () => list.replaceChildren(empty("Couldn't read bookmarks.")),
  );
}

function historyTab(host: HTMLElement): void {
  const list = h('div', { class: 'list' });
  const filter = h('input', { class: 'field', type: 'search', placeholder: 'Search the last 30 days', 'aria-label': 'Search history' });
  const load = (): void => {
    void getHistory(filter.value.trim()).then(
      (items) => {
        list.replaceChildren(...items.map((v) => linkRow(v.title, v.url, ago(v.time), true)));
        if (!items.length) list.append(empty('Nothing found.'));
      },
      () => list.replaceChildren(empty("Couldn't read history.")),
    );
  };
  filter.addEventListener('input', debounce(load, 200));
  host.append(filter, list);
  load();
}

function tabsTab(host: HTMLElement): void {
  let tabs: OpenTab[] = [];
  const list = h('div', { class: 'list' });
  const filter = h('input', { class: 'field', type: 'search', placeholder: 'Filter open tabs', 'aria-label': 'Filter open tabs' });
  const draw = (): void => {
    const q = filter.value.trim().toLowerCase();
    const shown = q ? tabs.filter((t) => (t.title + ' ' + t.url).toLowerCase().includes(q)) : tabs;
    list.replaceChildren(
      ...shown.map((t) => {
        const fav = faviconUrl(t.url, 16);
        return h(
          'div',
          { class: 'row' },
          h(
            'button',
            { type: 'button', class: 'row-main', title: t.url, onclick: () => void switchToTab(t) },
            fav ? h('img', { src: fav, alt: '' }) : h('span', { class: 'fav-dot' }),
            h('span', { class: 'row-title' }, t.title),
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'row-add',
              title: 'Close this tab',
              'aria-label': `Close ${t.title}`,
              onclick: () =>
                void closeTab(t.id).then(() => {
                  tabs = tabs.filter((x) => x.id !== t.id);
                  draw();
                  emit('recent');
                }),
            },
            icon('x', 14),
          ),
        );
      }),
    );
    if (!shown.length) list.append(empty(q ? 'Nothing matches.' : 'No other tabs are open.'));
  };
  filter.addEventListener('input', draw);
  host.append(filter, list);
  void getOpenTabs().then(
    (t) => {
      tabs = t;
      draw();
    },
    () => list.replaceChildren(empty("Couldn't read open tabs.")),
  );
}

function closedTab(host: HTMLElement): void {
  const list = h('div', { class: 'list' });
  host.append(list);
  void getClosed().then(
    (items) => {
      for (const c of items) {
        const fav = c.url ? faviconUrl(c.url, 16) : null;
        list.append(
          h(
            'button',
            { type: 'button', class: 'row', title: c.url || c.title, onclick: () => void restoreClosed(c.sessionId) },
            fav ? h('img', { src: fav, alt: '' }) : h('span', { class: 'fav-dot' }),
            h('span', { class: 'row-title' }, c.title),
          ),
        );
      }
      if (!items.length) list.append(empty('No recently closed tabs.'));
    },
    () => list.replaceChildren(empty("Couldn't read closed tabs.")),
  );
}

/** Opens on the tab asked for, else the one last used. */
/** A panel that reads one of the browser's lists: until that is allowed, it explains and offers to ask. */
function gated(access: Access, what: string, render: (host: HTMLElement) => void): (host: HTMLElement) => void {
  return (host) => {
    const stamp = (host.dataset.stamp = String(Math.random()));
    void hasAccess(access).then((ok) => {
      // The person may have moved to another tab of the panel while this was being checked.
      if (host.dataset.stamp !== stamp) return;
      if (ok) {
        render(host);
        return;
      }
      host.append(
        h(
          'div',
          { class: 'empty gate' },
          h('p', null, `Limen Tab hasn't been allowed to see your ${what}.`),
          h('p', { class: 'set-note' }, 'It reads them only to show them to you here. Nothing is copied or sent anywhere.'),
          h(
            'button',
            {
              type: 'button',
              class: 'btn primary',
              onclick: () =>
                void askAccess(access).then((yes) => {
                  if (!yes || host.dataset.stamp !== stamp) return;
                  host.replaceChildren();
                  render(host);
                }),
            },
            'Allow',
          ),
        ),
      );
    });
  };
}

export function openLibrary(tab?: 'tabs' | 'bookmarks' | 'history' | 'closed'): void {
  openDrawer(
    'left',
    [
      { id: 'tabs', label: 'Tabs', render: gated('tabs', 'open tabs', tabsTab) },
      { id: 'bookmarks', label: 'Bookmarks', render: gated('bookmarks', 'bookmarks', bookmarksTab) },
      { id: 'history', label: 'History', render: gated('history', 'history', historyTab) },
      { id: 'closed', label: 'Closed', render: gated('sessions', 'recently closed tabs', closedTab) },
    ],
    tab ?? lastTab('left') ?? 'bookmarks',
  );
}

// ---------- right: to-do, notes, settings ----------

function todoTab(host: HTMLElement): void {
  const list = h('div', { class: 'list' });
  const input = h('input', { class: 'field', type: 'text', placeholder: 'Add a task', 'aria-label': 'New task' });
  const change = (fn: (s: State) => void): void => {
    update(fn);
    emit('todos');
    draw();
  };
  /** Swaps a task's text for a box to retype it in. Enter or clicking away saves; Escape gives up; empty deletes. */
  const edit = (t: Todo, text: HTMLElement): void => {
    const box = h('input', { class: 'field todo-edit', type: 'text', value: t.text, 'aria-label': 'Edit task' });
    let over = false;
    const finish = (save: boolean): void => {
      if (over) return;
      over = true;
      const next = box.value.trim();
      if (!save || next === t.text) {
        draw();
        return;
      }
      change((s) => {
        if (!next) s.todos = s.todos.filter((x) => x.id !== t.id);
        else {
          const item = s.todos.find((x) => x.id === t.id);
          if (item) item.text = next;
        }
      });
    };
    box.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        finish(true);
      } else if (e.key === 'Escape') {
        // Only the edit ends, not the whole panel.
        e.preventDefault();
        e.stopPropagation();
        finish(false);
      }
    });
    box.addEventListener('blur', () => finish(true));
    text.replaceWith(box);
    box.focus();
    box.select();
  };
  const todoRow = (t: Todo): HTMLElement => {
    const text = h('button', { type: 'button', class: 'todo-text', title: 'Click to edit', onclick: () => edit(t, text) }, t.text);
    return h(
      'div',
      { class: 'todo' + (t.done ? ' done' : '') },
      h('input', {
        type: 'checkbox',
        checked: t.done,
        'aria-label': `Done: ${t.text}`,
        onchange: () =>
          change((s) => {
            const item = s.todos.find((x) => x.id === t.id);
            if (item) item.done = !item.done;
          }),
      }),
      text,
      h('button', { type: 'button', class: 'todo-del', 'aria-label': `Delete ${t.text}`, onclick: () => change((s) => (s.todos = s.todos.filter((x) => x.id !== t.id))) }, icon('x', 14)),
    );
  };
  const draw = (): void => {
    const todos = getState().todos;
    // Open tasks first; finished ones sink below, each group in the order it was written.
    list.replaceChildren(...[...todos.filter((t) => !t.done), ...todos.filter((t) => t.done)].map(todoRow));
    if (!todos.length) list.append(empty('Nothing to do.'));
    else if (todos.some((t) => t.done)) {
      list.append(
        h(
          'div',
          { class: 'btn-row' },
          h('button', { type: 'button', class: 'btn', onclick: () => change((s) => (s.todos = s.todos.filter((x) => !x.done))) }, 'Clear finished'),
        ),
      );
    }
  };
  host.append(
    h(
      'form',
      {
        class: 'todo-add',
        onsubmit: (e: Event) => {
          e.preventDefault();
          const text = input.value.trim();
          if (!text) return;
          input.value = '';
          change((s) => s.todos.push({ id: uid(), text, done: false }));
        },
      },
      input,
      h('button', { type: 'submit', class: 'btn primary' }, 'Add'),
    ),
    list,
  );
  draw();
  input.focus();
}

function notesTab(host: HTMLElement): void {
  const area = h('textarea', {
    class: 'field notes',
    placeholder: 'Notes. Saved on this computer as you type.',
    'aria-label': 'Notes',
    value: getState().notes,
    oninput: () => update((s) => (s.notes = area.value)),
  });
  host.append(area);
  area.focus();
}

export function openTools(tab: 'todo' | 'notes'): void {
  openDrawer(
    'right',
    [
      { id: 'todo', label: 'To-do', render: todoTab },
      { id: 'notes', label: 'Notes', render: notesTab },
    ],
    tab,
  );
}

// ---------- settings ----------

type Part = HTMLElement | false | null | undefined;

/** One setting on a line: its name, an optional line of explanation under it, and its control at the right. */
function row(label: string, control: HTMLElement, hint?: string): HTMLElement {
  return h('label', { class: 'set-row' }, h('span', { class: 'set-text' }, h('span', { class: 'set-name' }, label), hint && h('small', { class: 'set-hint' }, hint)), control);
}

function toggle(value: boolean, set: (v: boolean) => void): HTMLElement {
  const el = h('input', { type: 'checkbox', class: 'switch', checked: value, onchange: () => set(el.checked) });
  return el;
}

function select<T extends string>(options: Array<[T, string]>, value: T, set: (v: T) => void): HTMLElement {
  const el = h(
    'select',
    { class: 'field', onchange: () => set(el.value as T) },
    ...options.map(([v, label]) => h('option', { value: v, selected: v === value }, label)),
  );
  return el;
}

function range(min: number, max: number, step: number, value: number, set: (v: number) => void, unit = ''): HTMLElement {
  const shown = h('output', null, value + unit);
  const el = h('input', {
    type: 'range',
    min: String(min),
    max: String(max),
    step: String(step),
    oninput: () => {
      shown.textContent = el.value + unit;
      set(Number(el.value));
    },
  });
  el.value = String(value);
  return h('span', { class: 'range' }, el, shown);
}

/** A setting whose control sits under its label rather than beside it. */
function block(label: string, control: HTMLElement): HTMLElement {
  return h('div', { class: 'set-block' }, h('span', { class: 'set-label' }, label), control);
}

/** Settings that belong together, boxed as one. */
function card(...rows: Part[]): HTMLElement {
  return h('div', { class: 'set-card' }, ...rows);
}

const head = (text: string): HTMLElement => h('h3', { class: 'set-head' }, text);
const note = (text: string): HTMLElement => h('p', { class: 'set-note' }, text);

/** A row of buttons, one of which is on. */
export function choice<T extends string>(options: Array<[T, string]>, value: T, set: (v: T) => void): HTMLElement {
  const el = h('div', { class: 'seg', role: 'group' });
  for (const [v, label] of options) {
    el.append(
      h(
        'button',
        {
          type: 'button',
          class: v === value ? 'on' : '',
          'data-value': v,
          'aria-pressed': String(v === value),
          onclick: () => {
            for (const b of el.children) {
              b.classList.toggle('on', (b as HTMLElement).dataset.value === v);
              b.setAttribute('aria-pressed', String((b as HTMLElement).dataset.value === v));
            }
            set(v);
          },
        },
        label,
      ),
    );
  }
  return el;
}

/** The one-click looks as small pictures of themselves: a clock in its typeface, three icons in its shape and plate, on its backdrop. */
export function styleCards(after?: () => void): HTMLElement {
  const s = getState().settings;
  const box = h('div', { class: 'style-cards' });
  box.append(
    ...STYLES.map((style) => {
      const font = CLOCK_FONTS[style.font] ?? CLOCK_FONTS.sans;
      const current = isStyle(s, style);
      const b = style.backdrop;
      const backdrop = b === 'live' ? 'linear-gradient(#2a5fb8, #f0a070)' : 'scene' in b ? SCENES[b.scene].still : GRADIENTS[b.gradient];
      const card = h(
        'button',
        {
          type: 'button',
          class: 'style-card' + (current ? ' on' : ''),
          'aria-pressed': String(current),
          'data-shape': style.shape,
          'data-plate': style.plate,
          style: `--card-accent:${style.accent};--card-font:${font.family};--card-weight:${font.weight};--card-bg:${backdrop}`,
          onclick: () => {
            update((x) => applyStyle(x.settings, style));
            emit('grid', 'clock', 'look', 'wallpaper');
            for (const other of box.children) {
              other.classList.toggle('on', other === card);
              other.setAttribute('aria-pressed', String(other === card));
            }
            after?.();
          },
        },
        h('span', { class: 'sc-clock' }, '9:41'),
        h('span', { class: 'sc-icons' }, h('i'), h('i'), h('i')),
        h('span', { class: 'sc-name' }, style.name),
      );
      return card;
    }),
  );
  return box;
}

/** What a section of Settings is handed to draw itself with. */
interface Ctx {
  s: Settings;
  /** Changes a setting and refreshes the parts of the page that show it. */
  set: (fn: (s: Settings) => void, ...topics: Topic[]) => void;
  /** Draws the section again, for a change that adds or removes rows. */
  redraw: () => void;
}

const setSetting: Ctx['set'] = (fn, ...topics) => {
  update((s) => fn(s.settings));
  emit(...topics);
};

/** A section of Settings: built from the settings as they are now, and built again whenever it asks. */
function section(build: (c: Ctx) => Part[]): (host: HTMLElement) => void {
  return (host) => {
    const stamp = (host.dataset.stamp = String(Math.random()));
    const draw = (): void => {
      // A late answer (a permission, a search) may come back after another section took the panel.
      if (host.dataset.stamp !== stamp) return;
      const top = host.scrollTop;
      host.replaceChildren(...build({ s: getState().settings, set: setSetting, redraw: draw }).filter((p): p is HTMLElement => !!p));
      host.scrollTop = top;
    };
    draw();
  };
}

/** The place the weather is for: shown with a way to change it, or asked for when there is none yet. */
function placeCard(s: Settings, redraw: () => void): HTMLElement {
  const picker = placePicker(redraw);
  if (!s.weather.place) return card(h('div', { class: 'set-block' }, picker));
  return card(row('Place', h('span', { class: 'row-meta' }, s.weather.place.name)), h('div', { class: 'set-block' }, h('details', { class: 'set-more' }, h('summary', null, 'Change the place'), picker)));
}

const lookSection = section(({ s, set, redraw }) => {
  const accents = h('div', { class: 'swatches' });
  const pickAccent = (c: string): void => {
    set((x) => (x.look.accent = c), 'look');
    for (const b of accents.querySelectorAll('button')) b.classList.toggle('on', b.dataset.value === c);
  };
  for (const c of ACCENTS) {
    accents.append(
      h('button', { type: 'button', class: 'swatch' + (c === s.look.accent ? ' on' : ''), style: `background:${c}`, 'data-value': c, 'aria-label': `Accent ${c}`, onclick: () => pickAccent(c) }),
    );
  }
  accents.append(
    h('input', {
      type: 'color',
      class: 'swatch custom',
      title: 'Any colour',
      'aria-label': 'Any accent colour',
      value: /^#[0-9a-f]{6}$/i.test(s.look.accent) ? s.look.accent : ACCENTS[0],
      oninput: (e: Event) => pickAccent((e.target as HTMLInputElement).value),
    }),
  );
  return [
    head('Style'),
    styleCards(redraw),
    note('Each is a whole look: the backdrop, the icon shape and what sits behind icons, the accent colour and the clock. Change any of them on their own after.'),
    head('Accent colour'),
    card(accents),
  ];
});

const iconsSection = section(({ s, set, redraw }) => [
  card(
    block(
      'Shape',
      choice<Settings['grid']['shape']>(
        [
          ['rounded', 'Rounded'],
          ['squircle', 'Squircle'],
          ['circle', 'Circle'],
          ['square', 'Square'],
        ],
        s.grid.shape,
        (v) => set((x) => (x.grid.shape = v), 'grid'),
      ),
    ),
    block(
      'Behind the icon',
      choice<Settings['grid']['plate']>(
        [
          ['glass', 'Glass'],
          ['solid', 'White'],
          ['none', 'Nothing'],
        ],
        s.grid.plate,
        (v) => {
          set((x) => (x.grid.plate = v), 'grid');
          redraw();
        },
      ),
    ),
    s.grid.plate === 'glass' && row("Tint the glass with the site's colour", toggle(s.grid.tint, (v) => set((x) => (x.grid.tint = v), 'grid'))),
  ),
  head('Size'),
  card(
    row('Icon size', range(44, 96, 4, s.grid.iconSize, (v) => set((x) => (x.grid.iconSize = v), 'grid'), 'px')),
    row('Spacing', range(0, 28, 2, s.grid.gap, (v) => set((x) => (x.grid.gap = v), 'grid'), 'px')),
    row('Columns', range(3, 12, 1, s.grid.columns, (v) => set((x) => (x.grid.columns = v), 'grid'))),
  ),
  head('Names'),
  card(
    row(
      'Show names',
      toggle(s.grid.labels, (v) => {
        set((x) => (x.grid.labels = v), 'grid');
        redraw();
      }),
    ),
    s.grid.labels && row('Let long names take two lines', toggle(s.grid.wrap, (v) => set((x) => (x.grid.wrap = v), 'grid'))),
    s.grid.labels && row('Name size', range(10, 16, 0.5, s.grid.labelSize, (v) => set((x) => (x.grid.labelSize = v), 'grid'), 'px')),
  ),
  head('Quality'),
  card(
    row(
      'Sharper icons',
      toggle(s.grid.sharp, (v) => {
        if (!v) {
          set((x) => (x.grid.sharp = false), 'grid');
          clearIcons();
          // Nothing else uses the leave to fetch from sites, so it goes back with the setting.
          void dropSiteAccess();
          return;
        }
        // The browser shows its own permission question here; only a yes turns this on.
        void askSiteAccess().then((ok) => {
          if (!ok) {
            toast('Without that permission the icons stay as they are.');
            redraw();
            return;
          }
          update((x) => (x.settings.grid.sharp = true));
          clearIcons();
          // A page that was open before the yes can't use the new permission, so it starts afresh
          // (found 2026-11-28: its requests were refused as cross-site until the next new tab).
          window.setTimeout(() => location.reload(), 250);
        });
      }),
      "The browser only keeps a small copy of each site's icon. With this on, Limen Tab asks each shortcut's own site for its large one and saves it here. The browser will ask you to allow that first. Nothing about you is sent: no cookies, just a request for the front page and the icon.",
    ),
  ),
]);

/** Every backdrop there is to pick from: the live sky, the colour ones, one in your own colour, and your own pictures. */
export function backdropPicker(redraw: () => void): HTMLElement {
  const s = getState().settings;
  const set = setSetting;
  const thumbs = h('div', { class: 'thumbs' });
  const file = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true });
  file.addEventListener('change', () => {
    const files = [...(file.files ?? [])];
    if (!files.length) return;
    void addWallpapers(files).then((failed) => {
      if (failed) toast(`${failed} file${failed > 1 ? 's' : ''} couldn't be read as an image.`);
      emit('wallpaper');
      redraw();
    });
  });
  const label = (text: string): HTMLElement => h('div', { class: 'thumb-head' }, text);
  thumbs.append(
    label('Live'),
    h(
      'button',
      {
        type: 'button',
        class: 'thumb live' + (s.wallpaper.source === 'live' ? ' on' : ''),
        title: 'A sky that follows the time of day and the weather',
        onclick: () => {
          set((x) => (x.wallpaper.source = 'live'), 'wallpaper');
          redraw();
        },
      },
      'Live sky',
    ),
  );
  for (const id of SCENE_IDS) {
    thumbs.append(
      h(
        'button',
        {
          type: 'button',
          class: 'thumb scene' + (s.wallpaper.source === 'scene' && s.wallpaper.scene === id ? ' on' : ''),
          style: `background:${SCENES[id].still}`,
          'data-scene': id,
          onclick: () => {
            set((x) => {
              x.wallpaper.source = 'scene';
              x.wallpaper.scene = id;
            }, 'wallpaper');
            redraw();
          },
        },
        SCENES[id].name,
      ),
    );
  }
  thumbs.append(label('Colour'));
  for (const [name, css] of Object.entries(GRADIENTS)) {
    thumbs.append(
      h('button', {
        type: 'button',
        class: 'thumb' + (s.wallpaper.source === 'gradient' && s.wallpaper.gradient === name ? ' on' : ''),
        style: `background:${css}`,
        title: name,
        'aria-label': `${name} gradient`,
        onclick: () => {
          set((x) => {
            x.wallpaper.source = 'gradient';
            x.wallpaper.gradient = name;
          }, 'wallpaper');
          redraw();
        },
      }),
    );
  }
  const colour = h('input', {
    type: 'color',
    value: s.wallpaper.color,
    'aria-label': 'A backdrop in your own colour',
    oninput: () => {
      set((x) => {
        x.wallpaper.source = 'gradient';
        x.wallpaper.gradient = 'custom';
        x.wallpaper.color = colour.value;
      }, 'wallpaper');
      for (const t of thumbs.children) t.classList.toggle('on', t === ownColour);
      ownColour.style.background = customGradient(colour.value);
    },
  });
  const ownColour = h(
    'label',
    {
      class: 'thumb custom' + (s.wallpaper.source === 'gradient' && s.wallpaper.gradient === 'custom' ? ' on' : ''),
      style: `background:${customGradient(s.wallpaper.color)}`,
      title: 'A backdrop in your own colour',
    },
    colour,
    'Your colour',
  );
  thumbs.append(ownColour, label('Your pictures'));
  void listWallpapers().then((all) => {
    for (const w of all) {
      const url = URL.createObjectURL(w.blob);
      thumbs.append(
        h(
          'button',
          {
            type: 'button',
            class: 'thumb' + (s.wallpaper.source === 'images' && s.wallpaper.currentId === w.id ? ' on' : ''),
            style: `background-image:url("${url}")`,
            title: w.name,
            'aria-label': `Wallpaper ${w.name}`,
            onclick: () => {
              set((x) => {
                x.wallpaper.source = 'images';
                x.wallpaper.currentId = w.id;
              }, 'wallpaper');
              redraw();
            },
          },
          h(
            'span',
            {
              class: 'thumb-del',
              role: 'button',
              tabindex: '0',
              title: 'Remove this image',
              onclick: (e: Event) => {
                e.stopPropagation();
                void deleteWallpaper(w.id).then(() => {
                  emit('wallpaper');
                  redraw();
                });
              },
            },
            icon('x', 13),
          ),
        ),
      );
    }
    thumbs.append(
      h('button', { type: 'button', class: 'thumb upload', title: 'Add your own images', 'aria-label': 'Add your own images', onclick: () => file.click() }, icon('plus', 22)),
    );
  });
  return h('div', { class: 'backdrops' }, thumbs, file);
}

const wallpaperSection = section(({ s, set, redraw }) => {
  const live = s.wallpaper.source === 'live';
  return [
    backdropPicker(redraw),
    live && head('Live sky'),
    live &&
      card(
        row(
          'Sky',
          select(
            [['auto', 'Follow the weather'], ...Object.entries(SKIES).map(([id, k]): [string, string] => [id, k.name])],
            s.wallpaper.sky.weather,
            (v) => set((x) => (x.wallpaper.sky.weather = v), 'wallpaper'),
          ),
        ),
        row(
          'Time of day',
          select(
            [['auto', 'Follow the clock'], ...Object.entries(SKY_TIMES)],
            s.wallpaper.sky.time,
            (v) => set((x) => (x.wallpaper.sky.time = v), 'wallpaper'),
          ),
        ),
        row('Move (clouds drift, rain falls)', toggle(s.wallpaper.sky.motion, (v) => set((x) => (x.wallpaper.sky.motion = v), 'wallpaper'))),
      ),
    live && head('Weather for the sky'),
    live && placeCard(s, redraw),
    live &&
      note(
        s.weather.enabled && s.weather.place
          ? `Following the weather in ${s.weather.place.name}: its cloud, rain and wind. The sun's path and the way the sky faces are worked out for that place.`
          : s.weather.place
            ? `The sun's path and the way the sky faces are worked out for ${s.weather.place.name}. Turn on the weather and the sky will follow that too.`
            : 'Pick a place and the sky follows its weather. Until then it is a clear sky at your local time. The place is sent to open-meteo.com for the forecast, and nowhere else.',
      ),
    s.wallpaper.source === 'scene' && card(row('Move', toggle(s.wallpaper.sky.motion, (v) => set((x) => (x.wallpaper.sky.motion = v), 'wallpaper')), 'Off, it is a still picture.')),
    s.wallpaper.source === 'gradient' && card(row('Let the colours drift', toggle(s.wallpaper.drift, (v) => set((x) => (x.wallpaper.drift = v), 'wallpaper')), 'The colours move slowly, like light through water.')),
    head('Picture'),
    card(
      row(
        'Change image',
        select<Rotate>(
          [
            ['never', 'Never'],
            ['tab', 'Every new tab'],
            ['hour', 'Every hour'],
            ['day', 'Every day'],
          ],
          s.wallpaper.rotate,
          (v) => set((x) => (x.wallpaper.rotate = v)),
        ),
      ),
      row('Blur', range(0, 30, 1, s.wallpaper.blur, (v) => set((x) => (x.wallpaper.blur = v), 'wallpaper'), 'px')),
      row('Darken', range(0, 70, 1, s.wallpaper.dim, (v) => set((x) => (x.wallpaper.dim = v), 'wallpaper'), '%')),
    ),
  ];
});

const clockSection = section(({ s, set, redraw }) => {
  const nameBox = h('input', {
    class: 'field name-box',
    type: 'text',
    value: s.clock.name,
    maxlength: '24',
    'aria-label': 'Name to greet',
    oninput: () => set((x) => (x.clock.name = nameBox.value), 'clock'),
  });
  return [
    card(
      row('Show the time', toggle(s.clock.show, (v) => set((x) => (x.clock.show = v), 'clock'))),
      row('Show the date', toggle(s.clock.date, (v) => set((x) => (x.clock.date = v), 'clock'))),
      row('12-hour clock', toggle(s.clock.hour12, (v) => set((x) => (x.clock.hour12 = v), 'clock'))),
      row('Show seconds', toggle(s.clock.seconds, (v) => set((x) => (x.clock.seconds = v), 'clock'))),
    ),
    card(
      row('Size', range(60, 160, 5, s.clock.size, (v) => set((x) => (x.clock.size = v), 'clock'), '%')),
      row(
        'Style',
        select(
          Object.entries(CLOCK_FONTS).map(([id, f]): [string, string] => [id, f.name]),
          s.clock.font,
          (v) => set((x) => (x.clock.font = v), 'clock'),
        ),
      ),
    ),
    card(
      row(
        'Greet me',
        toggle(s.clock.greeting, (v) => {
          set((x) => (x.clock.greeting = v), 'clock');
          redraw();
        }),
      ),
      s.clock.greeting && row('Name (optional)', nameBox),
    ),
  ];
});

const weatherSection = section(({ s, set, redraw }) => {
  const on = s.weather.enabled;
  return [
    card(
      row(
        'Show the weather',
        toggle(on, (v) => {
          set((x) => (x.weather.enabled = v), 'weather');
          redraw();
        }),
      ),
      on &&
        row(
          'Units',
          select<'c' | 'f'>(
            [
              ['c', 'Celsius'],
              ['f', 'Fahrenheit'],
            ],
            s.weather.unit,
            (v) => set((x) => (x.weather.unit = v), 'weather'),
          ),
        ),
    ),
    on && placeCard(s, redraw),
    note('The forecast comes from open-meteo.com (or api.met.no when that is unreachable), which is sent the place you pick. Apart from sharper icons, if you turn those on, it is the only thing on this page that uses the internet.'),
  ];
});

const searchSection = section(({ s, set, redraw }) => {
  const engineList = h(
    'div',
    { class: 'list' },
    ...s.customEngines.map((e) =>
      h(
        'div',
        { class: 'row engine-row', title: e.url },
        h('span', { class: 'row-title' }, e.name),
        e.bang && h('span', { class: 'row-meta' }, '!' + e.bang),
        h(
          'button',
          {
            type: 'button',
            class: 'row-add',
            title: 'Remove this search engine',
            'aria-label': `Remove ${e.name}`,
            onclick: () => {
              set((x) => {
                x.customEngines = x.customEngines.filter((c) => c.id !== e.id);
                if (x.engine === e.id) x.engine = 'default';
              }, 'search');
              redraw();
            },
          },
          icon('x', 14),
        ),
      ),
    ),
  );
  const eName = h('input', { class: 'field', type: 'text', placeholder: 'Name', 'aria-label': 'Search engine name', maxlength: '30' });
  const eUrl = h('input', { class: 'field', type: 'text', placeholder: 'https://example.com/search?q=%s', 'aria-label': 'Search address, with %s where the words go', spellcheck: 'false' });
  const eBang = h('input', { class: 'field', type: 'text', placeholder: 'Shortcut, like ex (optional)', 'aria-label': 'Shortcut word (optional)', maxlength: '8', spellcheck: 'false' });
  const eError = h('div', { class: 'form-error', role: 'alert' });
  const engineForm = h(
    'form',
    {
      class: 'engine-form',
      onsubmit: (e: Event) => {
        e.preventDefault();
        const name = eName.value.trim();
        const url = eUrl.value.trim();
        const bang = eBang.value.toLowerCase().replace(/[^a-z0-9]/g, '');
        if (!name) eError.textContent = 'Give it a name.';
        else if (!/^https?:\/\/\S+$/i.test(url) || !url.includes('%s')) eError.textContent = 'The address must start with https:// and have %s where the search words go.';
        else if (bang && engines().some((x) => x.bang === bang)) eError.textContent = `!${bang} is already taken.`;
        else {
          set((x) => x.customEngines.push(bang ? { id: uid(), name, url, bang } : { id: uid(), name, url }), 'search');
          redraw();
        }
      },
    },
    eName,
    eUrl,
    eBang,
    eError,
    h('div', { class: 'btn-row' }, h('button', { type: 'submit', class: 'btn' }, 'Add')),
    note('Search on the site once, copy the address of the results page, and put %s where your words were.'),
  );
  return [
    card(
      row(
        'Search with',
        select(
          engines().map((e): [string, string] => [e.id, e.name]),
          s.engine,
          (v) => set((x) => (x.engine = v), 'search'),
        ),
        'Start with !g, !d, !b, !br, !yt, !w or !gh to use another engine once.',
      ),
      row(
        'Suggest as I type',
        toggle(s.suggestions, (v) => set((x) => (x.suggestions = v), 'search')),
        'From your shortcuts, bookmarks and history on this computer; nothing you type is sent anywhere until you press Enter.',
      ),
    ),
    head('Your own search engines'),
    card(s.customEngines.length > 0 && engineList, h('div', { class: 'set-block' }, engineForm)),
  ];
});

const pageSection = section(({ s, set }) => [
  head('On the page'),
  card(
    row('Show the search box', toggle(s.look.searchBox, (v) => set((x) => (x.look.searchBox = v), 'look'))),
    row('Show recent pages under the grid', toggle(s.recentTabs, (v) => set((x) => (x.recentTabs = v), 'recent'))),
    row('Hide the corner buttons until the mouse is near', toggle(s.look.quiet, (v) => set((x) => (x.look.quiet = v), 'look'))),
  ),
  head('Shortcuts'),
  card(
    row('Open shortcuts in a new tab', toggle(s.grid.newTab, (v) => set((x) => (x.grid.newTab = v), 'grid'))),
    // Only a phone's + button needs taking over; on a computer the browser already opens Limen Tab.
    isAndroid &&
      row(
        'Use Limen Tab for the + button',
        toggle(s.takeOverNewTab, (v) => {
          set((x) => (x.takeOverNewTab = v));
          // Spotting the + page needs leave to see what tabs are opening.
          if (v) void askAccess('tabs');
        }),
        'Works once Limen Tab is allowed to see your open tabs (Privacy).',
      ),
  ),
]);

/** What Limen Tab may read from the browser. */
const privacySection = section(({ redraw }) => {
  const accessBox = h('div', { class: 'set-card access' });
  void Promise.all(ALL_ACCESS.map((a) => hasAccess(a))).then((each) => {
    const all = each.every(Boolean);
    // Some but not all: allowed from one panel's own button. Both ways on are offered.
    const some = each.some(Boolean);
    accessBox.replaceChildren(
      note(
        all
          ? 'Limen Tab can show your open tabs, bookmarks, history, recently closed tabs and most visited sites. It reads them only to show them here.'
          : 'Limen Tab can show your open tabs, bookmarks, history and recently closed tabs, and suggest them as you search. It needs your say-so first, and reads them only to show them here.',
      ),
      h(
        'div',
        { class: 'btn-row' },
        !all && h('button', { type: 'button', class: 'btn primary', onclick: () => void askAccess(...ALL_ACCESS).then(redraw) }, some ? 'Allow the rest' : 'Allow'),
        some && h('button', { type: 'button', class: 'btn', onclick: () => void dropAccess().then(redraw) }, 'Stop reading my browser'),
      ),
    );
  });
  return [head('Browser access'), accessBox];
});

const keysSection = section(() => [
  card(
    h(
      'dl',
      { class: 'keys' },
      ...(
        [
          ['Type anywhere', 'Search'],
          ['↓ from the empty search box', 'Onto the grid'],
          ['← ↑ → ↓', 'Walk the tiles; carry on to the next page'],
          ['Enter', 'Open the tile'],
          ['Delete', 'Remove the tile (with Undo)'],
          ['← → or Page Up / Down', 'Change page'],
          ['Alt+Enter in search', 'Open in a new tab'],
          ['!yt cats', 'Search one site once (!g !d !b !w !gh…)'],
          ['12*(3+4)', 'Work out a sum'],
          ['Escape', 'Close a menu, dialog or panel; clear the search box'],
        ] as Array<[string, string]>
      ).flatMap(([keys, what]) => [h('dt', null, keys), h('dd', null, what)]),
    ),
  ),
]);

const backupSection = section(({ redraw }) => {
  const importFile = h('input', { type: 'file', accept: 'application/json,.json', hidden: true });
  importFile.addEventListener('change', () => {
    const picked = importFile.files?.[0];
    if (!picked) return;
    void picked.text().then((text) => {
      try {
        const data = JSON.parse(text) as unknown;
        if (typeof data !== 'object' || data === null || !('pages' in data)) throw new Error('not a backup');
        replaceState(data);
        emit(...ALL);
        redraw();
        toast('Backup restored.');
      } catch {
        toast("That file isn't a Limen Tab backup.");
      }
    });
  });
  const exportBackup = (): void => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(getState(), null, 2)], { type: 'application/json' }));
    h('a', { href: url, download: `limen-tab-backup-${new Date().toISOString().slice(0, 10)}.json` }).click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return [
    head('Backup'),
    card(
      h(
        'div',
        { class: 'set-block' },
        note('A backup holds shortcuts, notes, tasks and settings. Wallpaper images are not included.'),
        h(
          'div',
          { class: 'btn-row' },
          h('button', { type: 'button', class: 'btn', onclick: exportBackup }, 'Save a backup'),
          h('button', { type: 'button', class: 'btn', onclick: () => importFile.click() }, 'Restore a backup'),
        ),
      ),
    ),
    importFile,
    head('Start over'),
    card(
      h(
        'div',
        { class: 'set-block' },
        h(
          'div',
          { class: 'btn-row' },
          h('button', { type: 'button', class: 'btn', onclick: () => showWelcome() }, 'Show the welcome again'),
          h(
            'button',
            {
              type: 'button',
              class: 'btn danger',
              onclick: () => {
                if (!confirm('Reset all settings to their defaults? Your shortcuts, notes and tasks are kept.')) return;
                update((x) => (x.settings = defaultSettings()));
                emit(...ALL);
                redraw();
              },
            },
            'Reset settings',
          ),
        ),
      ),
    ),
  ];
});

const SECTIONS = [
  { id: 'look', label: 'Look', icon: 'drop', render: lookSection },
  { id: 'icons', label: 'Icons', icon: 'grid', render: iconsSection },
  { id: 'wallpaper', label: 'Wallpaper', icon: 'image', render: wallpaperSection },
  { id: 'clock', label: 'Clock', icon: 'history', render: clockSection },
  { id: 'weather', label: 'Weather', icon: 'cloud', render: weatherSection },
  { id: 'search', label: 'Search', icon: 'search', render: searchSection },
  { id: 'page', label: 'Page', icon: 'page', render: pageSection },
  { id: 'privacy', label: 'Privacy', icon: 'lock', render: privacySection },
  { id: 'keys', label: 'Keyboard', icon: 'keyboard', render: keysSection },
  { id: 'backup', label: 'Backup', icon: 'save', render: backupSection },
] as const;

export type SettingsSection = (typeof SECTIONS)[number]['id'];

/** Opens on the section asked for, else the one last looked at. */
export function openSettings(at?: SettingsSection): void {
  openDrawer('right', [...SECTIONS], at ?? lastTab('settings') ?? 'look', { title: 'Settings', key: 'settings' });
}
