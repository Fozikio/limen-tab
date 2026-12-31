import { emit, on } from './bus';
import { $, h, icon } from './dom';
import { refreshIcon, sharpIcon, wantIcon } from './icons';
import { canOpenWindows, faviconUrl, getTopSites, isDefaultFavicon, openTabs, openWindow } from './platform';
import { getState, uid, update } from './store';
import { suggest, type Suggestion } from './suggest';
import type { FolderTile, IconSpec, LinkTile, Page, State, Tile } from './types';
import { hasLayers, openModal, showMenu, toast, type MenuItem, type Modal } from './ui';
import { clamp, clip, debounce, hostOf, hueOf, isTyping, looksLikeUrl, safeUrl, siteName, tileName, urlKey } from './util';
import { addWallpapers } from './wallpaper';

type Zone = 'before' | 'after' | 'into';

interface Loc {
  list: Tile[];
  index: number;
  page: number;
  folder: FolderTile | null;
}

let current = 0;
let dragId: string | null = null;
let lastWheel = 0;
let folderView: { id: string; body: HTMLElement; title: HTMLInputElement; modal: Modal } | null = null;

// With no mouse to hover, the Add tile is always on show and takes a place in the row.
const HOVERLESS = matchMedia('(hover: none)').matches;

const COLORS = ['#e5484d', '#f76b15', '#f5a623', '#30a46c', '#12a594', '#3e8ef7', '#6e56cf', '#d6409f', '#687076', '#1c2024'];

// ---------- data ----------

function locate(s: State, id: string): Loc | null {
  for (let p = 0; p < s.pages.length; p++) {
    const tiles = s.pages[p].tiles;
    for (let i = 0; i < tiles.length; i++) {
      const t = tiles[i];
      if (t.id === id) return { list: tiles, index: i, page: p, folder: null };
      if (t.kind === 'folder') {
        const j = t.children.findIndex((c) => c.id === id);
        if (j >= 0) return { list: t.children, index: j, page: p, folder: t };
      }
    }
  }
  return null;
}

function take(s: State, id: string): Tile | null {
  const loc = locate(s, id);
  return loc ? loc.list.splice(loc.index, 1)[0] : null;
}

function change(fn: (s: State) => void): void {
  update((s) => {
    fn(s);
    for (const p of s.pages) p.tiles = p.tiles.filter((t) => t.kind !== 'folder' || t.children.length > 0);
    if (!s.pages.length) s.pages.push({ id: uid(), tiles: [] });
  });
  renderGrid();
}

/** Makes a change that a toast can undo. */
function changeWithUndo(message: string, fn: (s: State) => void): void {
  const before = JSON.stringify(getState().pages);
  change(fn);
  toast(message, { label: 'Undo', run: () => change((s) => (s.pages = JSON.parse(before) as Page[])) });
}

function moveTile(srcId: string, targetId: string, zone: Zone): void {
  change((s) => {
    const from = locate(s, srcId);
    const to = locate(s, targetId);
    if (!from || !to) return;
    const src = from.list[from.index];
    if (to.folder && src.kind !== 'link') return;
    from.list.splice(from.index, 1);
    const t = locate(s, targetId);
    if (!t) return;
    const target = t.list[t.index];
    if (zone === 'into' && src.kind === 'link' && !t.folder) {
      if (target.kind === 'folder') target.children.push(src);
      else t.list[t.index] = { id: uid(), kind: 'folder', title: 'Folder', children: [target, src] };
    } else {
      t.list.splice(t.index + (zone === 'after' ? 1 : 0), 0, src);
    }
  });
}

function moveToPage(id: string, page: number): void {
  change((s) => {
    while (s.pages.length <= page) s.pages.push({ id: uid(), tiles: [] });
    const t = take(s, id);
    if (t) s.pages[page].tiles.push(t);
  });
}

/** Where a page already sits on the grid: its page number and the tile to point at (its folder, if it is in one). */
function findLink(url: string): { page: number; tileId: string } | null {
  const key = urlKey(url);
  const pages = getState().pages;
  for (let p = 0; p < pages.length; p++) {
    for (const t of pages[p].tiles) {
      for (const l of t.kind === 'folder' ? t.children : [t]) {
        if (urlKey(l.url) === key) return { page: p, tileId: t.id };
      }
    }
  }
  return null;
}

/** Turns to the page a tile is on and pulses it, so the eye lands on it. */
function pointAt(page: number, tileId: string): void {
  setPage(page);
  const el = document.querySelector<HTMLElement>(`#grid .tile[data-id="${tileId}"]`);
  if (!el) return;
  el.classList.remove('flash');
  void el.offsetWidth;
  el.classList.add('flash');
  el.scrollIntoView({ block: 'nearest' });
}

/** Adds a shortcut to the page on show. Returns false, and points at the old one, when it is already on the grid. */
export function addLink(title: string, url: string, icon: IconSpec = { mode: 'auto' }): boolean {
  const have = findLink(url);
  if (have) {
    pointAt(have.page, have.tileId);
    toast('That is already on your grid.');
    return false;
  }
  const id = uid();
  change((s) => s.pages[current].tiles.push({ id, kind: 'link', title, url, icon }));
  pointAt(current, id);
  return true;
}

/** Adds a folder of shortcuts to the page on show. Returns how many of the links could be shortcuts. */
export function addFolder(title: string, links: Array<{ title: string; url: string }>): number {
  const children: LinkTile[] = [];
  for (const l of links) {
    const url = safeUrl(l.url);
    if (url) children.push({ id: uid(), kind: 'link', title: l.title || hostOf(url), url, icon: { mode: 'auto' } });
  }
  if (children.length) change((s) => s.pages[current].tiles.push({ id: uid(), kind: 'folder', title, children }));
  return children.length;
}

// ---------- icons ----------

/** The site icon's own colour, used to tint its tile. null for grey icons. */
function tintOf(img: HTMLImageElement): string | null {
  try {
    const size = 16;
    const ctx = h('canvas', { width: size, height: size }).getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, size, size);
    const px = ctx.getImageData(0, 0, size, size).data;
    let r = 0;
    let g = 0;
    let b = 0;
    let weight = 0;
    for (let i = 0; i < px.length; i += 4) {
      const max = Math.max(px[i], px[i + 1], px[i + 2]);
      const min = Math.min(px[i], px[i + 1], px[i + 2]);
      // Weight by how colourful the pixel is, so white and black edges don't wash it out.
      const w = ((max - min) / 255) * (px[i + 3] / 255);
      r += px[i] * w;
      g += px[i + 1] * w;
      b += px[i + 2] * w;
      weight += w;
    }
    if (weight < 6) return null;
    return `rgba(${Math.round(r / weight)}, ${Math.round(g / weight)}, ${Math.round(b / weight)}, 0.4)`;
  } catch {
    return null;
  }
}

// Worked out once per icon and kept while the page is open, so redrawing the grid doesn't flicker.
const tints = new Map<string, string | null>();
const blanks = new Map<string, Promise<boolean>>();

function letterInto(box: HTMLElement, t: LinkTile, color?: string, text?: string): void {
  const shown = text || ((t.title || hostOf(t.url)).trim().charAt(0) || '?').toUpperCase();
  box.classList.remove('site', 'sharp');
  box.classList.add('letter');
  box.classList.toggle('long', clip(shown, 2) !== clip(shown, 1));
  // "none": the letter or emoji sits straight on the glass.
  box.classList.toggle('bare', color === 'none');
  box.style.background = color === 'none' ? '' : (color ?? `hsl(${hueOf(hostOf(t.url))} 45% 42%)`);
  box.replaceChildren(shown);
}

/** Tints a glass plate with its icon's own colour. */
function tintFrom(box: HTMLElement, img: HTMLImageElement, key: string): void {
  const g = getState().settings.grid;
  if (!g.tint || g.plate !== 'glass') return;
  const known = tints.get(key);
  if (known) box.style.background = known;
  else if (known === undefined) {
    img.addEventListener('load', () => {
      const tint = tintOf(img);
      tints.set(key, tint);
      if (tint && !box.classList.contains('letter')) box.style.background = tint;
    });
  }
}

function fillIcon(box: HTMLElement, t: LinkTile): void {
  if (t.icon.mode === 'image') {
    box.classList.add('image');
    box.append(h('img', { src: t.icon.data, alt: '', draggable: 'false' }));
    return;
  }
  if (t.icon.mode === 'letter') {
    letterInto(box, t, t.icon.color, t.icon.text);
    return;
  }
  if (getState().settings.grid.sharp) {
    const sharp = sharpIcon(t.url);
    if (sharp) {
      const img = h('img', { src: sharp.data, alt: '', draggable: 'false' });
      // A picture that fills its square is the tile; one with clear corners sits on the plate.
      if (sharp.bleed) box.classList.add('image');
      else {
        box.classList.add('site', 'sharp');
        tintFrom(box, img, 'sharp:' + hostOf(t.url));
      }
      box.append(img);
      return;
    }
    wantIcon(t.url);
  }
  const src = faviconUrl(t.url, 64);
  if (!src) {
    letterInto(box, t);
    return;
  }
  const img = h('img', { src, alt: '', draggable: 'false' });
  box.classList.add('site');
  tintFrom(box, img, src);
  box.append(img);
  let blank = blanks.get(src);
  if (!blank) {
    blank = isDefaultFavicon(src);
    blanks.set(src, blank);
  }
  void blank.then((yes) => {
    if (yes) letterInto(box, t);
  });
}

/** The small icon at the start of a list row: the fetched large icon if there is one, else the browser's. */
export function rowIcon(url: string): HTMLElement {
  const sharp = getState().settings.grid.sharp ? sharpIcon(url) : undefined;
  const src = sharp?.data ?? faviconUrl(url, 16);
  return src ? h('img', { src, alt: '' }) : h('span', { class: 'fav-dot' });
}

function iconEl(t: LinkTile): HTMLElement {
  const box = h('span', { class: 'tile-icon' });
  fillIcon(box, t);
  return box;
}

// ---------- rendering ----------

export function renderGrid(): void {
  const s = getState();
  current = clamp(current, 0, s.pages.length - 1);
  const root = document.documentElement.style;
  root.setProperty('--icon', s.settings.grid.iconSize + 'px');
  root.setProperty('--cols', String(s.settings.grid.columns));
  document.body.classList.toggle('no-labels', !s.settings.grid.labels);
  $('grid').replaceChildren(...s.pages.map(pageEl));
  renderDots();
  refreshFolder();
}

function pageEl(page: Page, index: number): HTMLElement {
  const add = h(
    'button',
    { type: 'button', class: 'tile add', title: 'Add a shortcut', onclick: () => tileForm(null) },
    h('span', { class: 'tile-icon' }, icon('plus', 24)),
    h('span', { class: 'tile-label' }, 'Add'),
  );
  const el = h(
    'section',
    { class: 'page' + (index === current ? ' active' : '') },
    // --fit: a page with fewer tiles than columns is centred as a group rather than left to hang on one side.
    h('div', { class: 'tiles', style: `--fit:${Math.max(1, page.tiles.length + (HOVERLESS ? 1 : 0))}` }, ...page.tiles.map((t) => tileEl(t, false)), add),
  );
  el.addEventListener('dragover', (e) => {
    if (dragId) e.preventDefault();
  });
  el.addEventListener('drop', (e) => {
    if (!dragId) return;
    e.preventDefault();
    const id = dragId;
    endDrag();
    moveToPage(id, index);
  });
  return el;
}

function tileEl(t: Tile, inFolder: boolean): HTMLElement {
  let el: HTMLElement;
  if (t.kind === 'link') {
    el = h(
      'a',
      {
        class: 'tile',
        'data-id': t.id,
        href: t.url,
        title: t.title === hostOf(t.url) ? t.title : `${t.title}\n${hostOf(t.url)}`,
        draggable: true,
        rel: 'noopener noreferrer',
        target: getState().settings.grid.newTab ? '_blank' : null,
      },
      iconEl(t),
      h('span', { class: 'tile-label' }, t.title),
    );
  } else {
    const minis = t.children.slice(0, 4).map((c) => {
      const m = h('span', { class: 'mini' });
      fillIcon(m, c);
      return m;
    });
    el = h(
      'button',
      { type: 'button', class: 'tile', 'data-id': t.id, title: t.title, draggable: true, onclick: () => openFolder(t.id) },
      h('span', { class: 'tile-icon folder' }, ...minis),
      h('span', { class: 'tile-label' }, t.title),
    );
  }
  el.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    e.stopPropagation();
    tileMenu(t, inFolder, e.clientX, e.clientY);
  });
  wireDrag(el, t, inFolder);
  return el;
}

function renderDots(): void {
  const pages = getState().pages;
  const nav = $('dots');
  nav.replaceChildren();
  // One page needs no marker: its dot stays out of sight until the pointer is over the row.
  nav.classList.toggle('single', pages.length === 1);
  pages.forEach((_, i) => {
    const dot = h('button', {
      type: 'button',
      class: 'dot' + (i === current ? ' active' : ''),
      title: `Page ${i + 1}`,
      'aria-label': `Page ${i + 1}`,
      onclick: () => setPage(i),
    });
    dot.addEventListener('dragenter', () => {
      if (dragId) setPage(i);
    });
    dot.addEventListener('dragover', (e) => {
      if (dragId) e.preventDefault();
    });
    dot.addEventListener('drop', (e) => {
      if (!dragId) return;
      e.preventDefault();
      const id = dragId;
      endDrag();
      moveToPage(id, i);
    });
    dot.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      showMenu(e.clientX, e.clientY, [{ label: `Delete page ${i + 1}`, danger: true, run: () => deletePage(i) }]);
    });
    nav.append(dot);
  });
  nav.append(h('button', { type: 'button', class: 'dot add', title: 'Add a page', 'aria-label': 'Add a page', onclick: addPage }, '+'));
}

function setPage(index: number): void {
  const pages = getState().pages;
  current = clamp(index, 0, pages.length - 1);
  [...$('grid').children].forEach((el, i) => {
    el.classList.toggle('enter', i === current && !el.classList.contains('active'));
    el.classList.toggle('active', i === current);
  });
  [...$('dots').querySelectorAll('.dot:not(.add)')].forEach((el, i) => el.classList.toggle('active', i === current));
}

function addPage(): void {
  current = getState().pages.length;
  change((s) => s.pages.push({ id: uid(), tiles: [] }));
}

function deletePage(index: number): void {
  const page = getState().pages[index];
  if (!page) return;
  const drop = (s: State): void => void s.pages.splice(index, 1);
  if (page.tiles.length) changeWithUndo(`Deleted page ${index + 1}`, drop);
  else change(drop);
}

// ---------- drag and drop ----------

function endDrag(): void {
  dragId = null;
  document.body.classList.remove('is-dragging');
  for (const el of document.querySelectorAll('.dragging, .drop-before, .drop-after, .drop-into')) {
    el.classList.remove('dragging', 'drop-before', 'drop-after', 'drop-into');
  }
}

function canDropInto(inFolder: boolean): boolean {
  if (inFolder || !dragId) return false;
  const loc = locate(getState(), dragId);
  return !!loc && loc.list[loc.index].kind === 'link';
}

function zoneAt(clientX: number, el: HTMLElement, allowInto: boolean): Zone {
  const r = el.getBoundingClientRect();
  const f = (clientX - r.left) / r.width;
  if (allowInto && f > 0.28 && f < 0.72) return 'into';
  return f < 0.5 ? 'before' : 'after';
}

function wireDrag(el: HTMLElement, t: Tile, inFolder: boolean): void {
  const clear = (): void => el.classList.remove('drop-before', 'drop-after', 'drop-into');
  el.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch' && e.isPrimary) startTouch(e, el, t, inFolder);
  });
  el.addEventListener('dragstart', (e) => {
    // Fingers use the touch dragging below; the browser's own drag would fight it.
    if (lastPointer === 'touch') {
      e.preventDefault();
      return;
    }
    dragId = t.id;
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', t.kind === 'link' ? t.url : t.title);
    }
    window.setTimeout(() => {
      if (dragId !== t.id) return;
      el.classList.add('dragging');
      document.body.classList.add('is-dragging');
    });
  });
  el.addEventListener('dragend', endDrag);
  el.addEventListener('dragover', (e) => {
    if (!dragId || dragId === t.id) return;
    e.preventDefault();
    e.stopPropagation();
    clear();
    el.classList.add('drop-' + zoneAt(e.clientX, el, canDropInto(inFolder)));
  });
  el.addEventListener('dragleave', clear);
  el.addEventListener('drop', (e) => {
    if (!dragId || dragId === t.id) return;
    e.preventDefault();
    e.stopPropagation();
    const zone = zoneAt(e.clientX, el, canDropInto(inFolder));
    const src = dragId;
    endDrag();
    moveTile(src, t.id, zone);
  });
}

// ---------- touch ----------
// On a phone: hold a tile to lift it, then drag to move it, or let go without moving for its menu.

type Drop = { kind: 'tile'; id: string; zone: Zone } | { kind: 'page'; index: number };

interface TouchDrag {
  tile: Tile;
  el: HTMLElement;
  inFolder: boolean;
  x0: number;
  y0: number;
  x: number;
  y: number;
  timer: number;
  edgeTimer: number;
  active: boolean;
  moved: boolean;
  ghost: HTMLElement | null;
  drop: Drop | null;
}

let touch: TouchDrag | null = null;
let lastPointer = 'mouse';
let swallowClickUntil = 0;

function placeGhost(t: TouchDrag): void {
  if (!t.ghost) return;
  const half = t.ghost.offsetWidth / 2;
  // Sit above the finger so the tile stays visible.
  t.ghost.style.transform = `translate(${t.x - half}px, ${t.y - half * 2 - 14}px) scale(1.12)`;
}

function cancelTouch(): void {
  const t = touch;
  if (!t) return;
  touch = null;
  window.clearTimeout(t.timer);
  window.clearTimeout(t.edgeTimer);
  t.ghost?.remove();
  if (t.active) endDrag();
}

function startTouch(e: PointerEvent, el: HTMLElement, tile: Tile, inFolder: boolean): void {
  cancelTouch();
  touch = {
    tile,
    el,
    inFolder,
    x0: e.clientX,
    y0: e.clientY,
    x: e.clientX,
    y: e.clientY,
    edgeTimer: 0,
    active: false,
    moved: false,
    ghost: null,
    drop: null,
    timer: window.setTimeout(() => {
      const t = touch;
      if (!t) return;
      t.active = true;
      dragId = t.tile.id;
      navigator.vibrate?.(10);
      t.el.classList.add('dragging');
      document.body.classList.add('is-dragging');
      const icon = t.el.querySelector('.tile-icon');
      if (icon) {
        t.ghost = icon.cloneNode(true) as HTMLElement;
        t.ghost.classList.add('drag-ghost');
        $('layers').append(t.ghost);
        placeGhost(t);
      }
    }, 380),
  };
}

function dropAt(x: number, y: number): Drop | null {
  const under = document.elementFromPoint(x, y) as HTMLElement | null;
  if (!under) return null;
  const tile = under.closest<HTMLElement>('.tile[data-id]');
  if (tile?.dataset.id) {
    if (tile.dataset.id === dragId) return null;
    const zone = zoneAt(x, tile, canDropInto(!!tile.closest('.folder-tiles')));
    tile.classList.add('drop-' + zone);
    return { kind: 'tile', id: tile.dataset.id, zone };
  }
  const dot = under.closest<HTMLElement>('.dot:not(.add)');
  if (dot) {
    const index = [...$('dots').querySelectorAll('.dot:not(.add)')].indexOf(dot);
    setPage(index);
    return { kind: 'page', index };
  }
  // Outside an open folder's box: take the shortcut out of the folder.
  if (under.classList.contains('overlay')) return { kind: 'page', index: current };
  if (folderView) return null;
  return under.closest('.page') ? { kind: 'page', index: current } : null;
}

function trackTouch(e: PointerEvent): void {
  const t = touch;
  if (!t || e.pointerType !== 'touch') return;
  t.x = e.clientX;
  t.y = e.clientY;
  const far = Math.hypot(t.x - t.x0, t.y - t.y0);
  if (!t.active) {
    // Moved before the hold finished: that is a scroll or a swipe, not a drag.
    if (far > 10) cancelTouch();
    return;
  }
  if (far > 8) t.moved = true;
  placeGhost(t);
  for (const el of document.querySelectorAll('.drop-before, .drop-after, .drop-into')) {
    el.classList.remove('drop-before', 'drop-after', 'drop-into');
  }
  t.drop = t.moved ? dropAt(t.x, t.y) : null;
  // Holding at a screen edge turns the page.
  const edge = t.x < 28 ? -1 : t.x > innerWidth - 28 ? 1 : 0;
  if (!edge || folderView) {
    window.clearTimeout(t.edgeTimer);
    t.edgeTimer = 0;
  } else if (!t.edgeTimer) {
    t.edgeTimer = window.setTimeout(() => {
      if (!touch) return;
      touch.edgeTimer = 0;
      setPage(current + edge);
    }, 650);
  }
}

function finishTouch(e: PointerEvent): void {
  const t = touch;
  if (!t || e.pointerType !== 'touch') return;
  const lifted = t.active;
  const drop = t.drop;
  cancelTouch();
  if (!lifted) return;
  // Letting go must not also count as a tap on the tile underneath.
  swallowClickUntil = Date.now() + 350;
  if (e.type !== 'pointerup') return;
  if (!t.moved) tileMenu(t.tile, t.inFolder, t.x, t.y);
  else if (drop?.kind === 'tile') moveTile(t.tile.id, drop.id, drop.zone);
  else if (drop?.kind === 'page') moveToPage(t.tile.id, drop.index);
}

function initTouch(): void {
  document.addEventListener('pointerdown', (e) => void (lastPointer = e.pointerType), true);
  document.addEventListener('pointermove', trackTouch);
  document.addEventListener('pointerup', finishTouch);
  document.addEventListener('pointercancel', finishTouch);
  // Stop the page scrolling under a lifted tile.
  document.addEventListener(
    'touchmove',
    (e) => {
      if (touch?.active) e.preventDefault();
    },
    { passive: false },
  );
  // A long press would also raise the browser's own menu; ours opens on release instead.
  document.addEventListener(
    'contextmenu',
    (e) => {
      if (lastPointer === 'touch' && (e.target as HTMLElement).closest?.('.tile')) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
    true,
  );
  document.addEventListener(
    'click',
    (e) => {
      if (Date.now() < swallowClickUntil) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
    true,
  );
  // Swipe sideways to change page.
  let swipe: { x: number; y: number; at: number } | null = null;
  $('grid').addEventListener('pointerdown', (e) => {
    swipe = e.pointerType === 'touch' ? { x: e.clientX, y: e.clientY, at: Date.now() } : null;
  });
  $('grid').addEventListener('pointerup', (e) => {
    const s = swipe;
    swipe = null;
    if (!s || e.pointerType !== 'touch' || dragId) return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (Math.abs(dx) > 56 && Math.abs(dx) > 1.6 * Math.abs(dy) && Date.now() - s.at < 700) {
      swallowClickUntil = Date.now() + 350;
      setPage(current - Math.sign(dx));
    }
  });
}

// ---------- folders ----------

function openFolder(id: string): void {
  folderView?.modal.close();
  const body = h('div', { class: 'tiles folder-tiles' });
  const title = h('input', {
    class: 'folder-title',
    'aria-label': 'Folder name',
    spellcheck: 'false',
    onchange: () => {
      update((s) => {
        const loc = locate(s, id);
        if (loc) loc.list[loc.index].title = title.value.trim() || 'Folder';
      });
      renderGrid();
    },
    onkeydown: (e: KeyboardEvent) => {
      if (e.key === 'Enter') title.blur();
    },
  });
  const hint = h('p', { class: 'folder-hint' }, 'Drag a shortcut outside this box to take it out of the folder.');
  const modal = openModal('', h('div', null, title, body, hint), {
    class: 'folder-modal',
    onClose: () => (folderView = null),
  });
  modal.overlay.addEventListener('dragover', (e) => {
    if (dragId && e.target === modal.overlay) e.preventDefault();
  });
  modal.overlay.addEventListener('drop', (e) => {
    if (!dragId || e.target !== modal.overlay) return;
    e.preventDefault();
    const src = dragId;
    endDrag();
    moveToPage(src, current);
  });
  folderView = { id, body, title, modal };
  refreshFolder();
  body.querySelector<HTMLElement>('.tile')?.focus({ preventScroll: true });
}

function refreshFolder(): void {
  if (!folderView) return;
  const loc = locate(getState(), folderView.id);
  const folder = loc ? loc.list[loc.index] : null;
  if (!folder || folder.kind !== 'folder') {
    folderView.modal.close();
    return;
  }
  if (document.activeElement !== folderView.title) folderView.title.value = folder.title;
  const id = folderView.id;
  folderView.body.replaceChildren(
    ...folder.children.map((c) => tileEl(c, true)),
    h(
      'button',
      { type: 'button', class: 'tile add', title: 'Add a shortcut to this folder', onclick: () => tileForm(null, id) },
      h('span', { class: 'tile-icon' }, icon('plus', 24)),
      h('span', { class: 'tile-label' }, 'Add'),
    ),
  );
}

// ---------- menus ----------

function pageItems(id: string): MenuItem[] {
  const s = getState();
  const here = locate(s, id);
  const items: MenuItem[] = [];
  s.pages.forEach((_, i) => {
    if (here && i === here.page && !here.folder) return;
    items.push({ label: `Move to page ${i + 1}`, run: () => moveToPage(id, i) });
  });
  items.push({ label: 'Move to a new page', run: () => moveToPage(id, s.pages.length) });
  return items;
}

function tileMenu(t: Tile, inFolder: boolean, x: number, y: number): void {
  const remove: MenuItem = {
    label: 'Delete',
    danger: true,
    run: () => changeWithUndo(`Deleted ${t.title}`, (s) => void take(s, t.id)),
  };
  if (t.kind === 'link') {
    showMenu(x, y, [
      { label: 'Open in new tab', run: () => window.open(t.url, '_blank', 'noopener') },
      { label: 'Open in new window', run: () => void openWindow(t.url) },
      ...(canOpenWindows
        ? [
            {
              label: 'Open in InPrivate window',
              run: () => void openWindow(t.url, true).catch(() => toast("This browser wouldn't open an InPrivate window.")),
            },
          ]
        : []),
      {
        label: 'Copy address',
        run: () =>
          void navigator.clipboard.writeText(t.url).then(
            () => toast('Address copied.'),
            () => toast("Couldn't copy the address."),
          ),
      },
      'sep',
      { label: 'Edit', run: () => tileForm(t) },
      ...(t.icon.mode === 'auto' && getState().settings.grid.sharp ? [{ label: 'Fetch the icon again', run: () => refreshIcon(t.url) }] : []),
      'sep',
      ...(inFolder ? [{ label: 'Take out of folder', run: () => moveToPage(t.id, current) }] : []),
      ...(inFolder ? [] : pageItems(t.id)),
      'sep',
      remove,
    ]);
  } else {
    showMenu(x, y, [
      { label: 'Open', run: () => openFolder(t.id) },
      { label: `Open all ${t.children.length} in tabs`, run: () => void openTabs(t.children.map((c) => c.url)) },
      {
        label: 'Rename',
        run: () => {
          openFolder(t.id);
          folderView?.title.select();
        },
      },
      {
        label: 'Ungroup',
        run: () =>
          change((s) => {
            const loc = locate(s, t.id);
            if (loc) loc.list.splice(loc.index, 1, ...t.children);
          }),
      },
      'sep',
      ...pageItems(t.id),
      'sep',
      remove,
    ]);
  }
}

// ---------- add / edit dialog ----------

async function fileToIcon(file: File): Promise<string> {
  const bmp = await createImageBitmap(file);
  const size = 128;
  const canvas = h('canvas', { width: size, height: size });
  const scale = Math.max(size / bmp.width, size / bmp.height);
  const w = bmp.width * scale;
  const ht = bmp.height * scale;
  canvas.getContext('2d')?.drawImage(bmp, (size - w) / 2, (size - ht) / 2, w, ht);
  return canvas.toDataURL('image/png');
}

function tileForm(existing: LinkTile | null, folderId?: string): void {
  let iconSpec: IconSpec = existing ? { ...existing.icon } : { mode: 'auto' };
  const url = h('input', { class: 'field', type: 'text', placeholder: 'example.com', value: existing?.url ?? '', spellcheck: 'false' });
  const title = h('input', { class: 'field', type: 'text', placeholder: 'Name (optional)', value: existing?.title ?? '' });
  const error = h('div', { class: 'form-error', role: 'alert' });
  const preview = h('div', { class: 'icon-preview' });
  const extra = h('div', { class: 'icon-extra' });
  const seg = h('div', { class: 'seg' });
  const file = h('input', { type: 'file', accept: 'image/*', hidden: true });

  const letter = (): { color: string; text?: string } => (iconSpec.mode === 'letter' ? iconSpec : { color: COLORS[5] });
  const glyph = h('input', {
    class: 'field glyph',
    type: 'text',
    placeholder: 'A or 🙂',
    'aria-label': 'Letter or emoji to show (optional)',
    value: letter().text ?? '',
    oninput: () => {
      iconSpec = { mode: 'letter', color: letter().color, text: clip(glyph.value, 2) || undefined };
      preview.replaceChildren(iconEl(draft()));
    },
  });
  const draft = (): LinkTile => ({
    id: 'draft',
    kind: 'link',
    title: title.value.trim() || (safeUrl(url.value) ? siteName(safeUrl(url.value) ?? '') : '?'),
    url: safeUrl(url.value) ?? 'https://x.invalid/',
    icon: iconSpec,
  });
  const draw = (): void => {
    // Nothing typed yet: an empty plate, not a made-up letter.
    preview.replaceChildren(!safeUrl(url.value) && iconSpec.mode === 'auto' ? h('span', { class: 'tile-icon blank' }, icon('image', 22)) : iconEl(draft()));
    for (const b of seg.children) b.classList.toggle('on', (b as HTMLElement).dataset.mode === iconSpec.mode);
    extra.replaceChildren();
    if (iconSpec.mode === 'letter') {
      const picked = iconSpec.color;
      const pick = (color: string): void => {
        iconSpec = { mode: 'letter', color, text: letter().text };
        draw();
      };
      extra.append(
        glyph,
        h(
          'div',
          { class: 'swatches' },
          ...COLORS.map((c) =>
            h('button', { type: 'button', class: 'swatch' + (c === picked ? ' on' : ''), style: `background:${c}`, 'aria-label': `Colour ${c}`, onclick: () => pick(c) }),
          ),
          h('button', { type: 'button', class: 'swatch none' + (picked === 'none' ? ' on' : ''), title: 'No colour', 'aria-label': 'No colour', onclick: () => pick('none') }),
          h('input', {
            type: 'color',
            class: 'swatch custom',
            title: 'Any colour',
            'aria-label': 'Any colour',
            value: /^#[0-9a-f]{6}$/i.test(picked) ? picked : COLORS[5],
            oninput: (e: Event) => {
              iconSpec = { mode: 'letter', color: (e.target as HTMLInputElement).value, text: letter().text };
              preview.replaceChildren(iconEl(draft()));
            },
          }),
        ),
      );
    } else if (iconSpec.mode === 'image') {
      extra.append(h('button', { type: 'button', class: 'btn', onclick: () => file.click() }, 'Choose another image'));
    }
  };
  const modes: Array<[IconSpec['mode'], string]> = [
    ['auto', 'Site icon'],
    ['letter', 'Text'],
    ['image', 'My image'],
  ];
  for (const [mode, label] of modes) {
    seg.append(
      h(
        'button',
        {
          type: 'button',
          'data-mode': mode,
          onclick: () => {
            if (mode === 'image') {
              file.click();
              return;
            }
            iconSpec = mode === 'letter' ? { mode, color: COLORS[5], text: clip(glyph.value, 2) || undefined } : { mode: 'auto' };
            draw();
          },
        },
        label,
      ),
    );
  }
  file.addEventListener('change', () => {
    const picked = file.files?.[0];
    if (!picked) return;
    void fileToIcon(picked).then(
      (data) => {
        iconSpec = { mode: 'image', data };
        draw();
      },
      () => (error.textContent = "That file isn't an image this browser can read."),
    );
  });
  // Offer pages this browser already knows, so adding one is a click, not typing.
  const ideas = h('div', { class: 'list ideas' });
  const onGrid = (): Set<string> => {
    const urls = new Set<string>();
    for (const p of getState().pages) for (const t of p.tiles) for (const l of t.kind === 'folder' ? t.children : [t]) urls.add(l.url);
    return urls;
  };
  const showIdeas = (found: Array<Pick<Suggestion, 'title' | 'url'>>): void => {
    ideas.replaceChildren(
      found.length ? h('span', { class: 'set-label' }, 'From this browser') : '',
      ...found.map((s) =>
        h(
          'button',
          {
            type: 'button',
            class: 'row',
            title: s.url,
            onclick: () => {
              url.value = s.url;
              title.value = tileName(s.title, s.url);
              ideas.replaceChildren();
              draw();
            },
          },
          rowIcon(s.url),
          h('span', { class: 'row-title' }, s.title || hostOf(s.url)),
          h('span', { class: 'row-meta' }, hostOf(s.url)),
        ),
      ),
    );
  };
  const refreshIdeas = (): void => {
    const q = url.value.trim();
    if (q) void suggest(q, 4, false).then((found) => url.value.trim() === q && showIdeas(found));
    else if (!existing) {
      const have = onGrid();
      void getTopSites().then((top) => showIdeas(top.filter((t) => !have.has(safeUrl(t.url) ?? '')).slice(0, 4)));
    } else ideas.replaceChildren();
  };
  url.addEventListener('input', draw);
  url.addEventListener('input', debounce(refreshIdeas, 120));
  title.addEventListener('input', draw);

  const form = h(
    'form',
    {
      class: 'form',
      onsubmit: (e: Event) => {
        e.preventDefault();
        const href = safeUrl(url.value);
        if (!href) {
          error.textContent = 'Enter a web address, like example.com.';
          url.focus();
          return;
        }
        const name = title.value.trim() || siteName(href);
        if (existing) {
          change((s) => {
            const loc = locate(s, existing.id);
            if (loc) loc.list[loc.index] = { ...existing, title: name, url: href, icon: iconSpec };
          });
        } else if (findLink(href)) {
          error.textContent = 'That address is already on your grid.';
          url.focus();
          return;
        } else {
          // Close first, so the keyboard goes back to the page before the new tile is pointed at.
          modal.close();
          if (folderId) {
            change((s) => {
              const loc = locate(s, folderId);
              const folder = loc?.list[loc.index];
              if (folder?.kind === 'folder') folder.children.push({ id: uid(), kind: 'link', title: name, url: href, icon: iconSpec });
            });
          } else addLink(name, href, iconSpec);
          return;
        }
        modal.close();
      },
    },
    h('label', null, h('span', null, 'Address'), url),
    ideas,
    h('label', null, h('span', null, 'Name'), title),
    h('div', null, h('span', { class: 'set-label' }, 'Icon'), seg),
    h('div', { class: 'icon-row' }, preview, extra),
    file,
    error,
    h(
      'div',
      { class: 'actions' },
      h('button', { type: 'button', class: 'btn', onclick: () => modal.close() }, 'Cancel'),
      h('button', { type: 'submit', class: 'btn primary' }, existing ? 'Save' : 'Add'),
    ),
  );
  const modal = openModal(existing ? 'Edit shortcut' : 'Add a shortcut', form);
  draw();
  if (!existing) refreshIdeas();
  url.focus();
}

// ---------- keyboard ----------

/** The tiles of the page on show (or of the open folder), in reading order. */
function tilesIn(box: Element | null): HTMLElement[] {
  return box ? [...box.querySelectorAll<HTMLElement>(':scope > .tile')] : [];
}

function activeTiles(): HTMLElement[] {
  return tilesIn(folderView ? folderView.body : ($('grid').children[current]?.querySelector('.tiles') ?? null));
}

/** Puts the keyboard on the first tile of the page on show. False when there is nothing to land on. */
export function focusFirstTile(): boolean {
  const first = activeTiles()[0];
  first?.focus({ preventScroll: true });
  return !!first;
}

/** Arrow keys walk the grid, Delete removes the tile under the keyboard. True when the key was used. */
function tileKey(e: KeyboardEvent, tile: HTMLElement): boolean {
  const tiles = tilesIn(tile.parentElement);
  const at = tiles.indexOf(tile);
  const inFolder = !!tile.closest('.folder-tiles');
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    const step = e.key === 'ArrowRight' ? 1 : -1;
    const next = tiles[at + step];
    if (next) next.focus();
    else if (!inFolder) {
      // Off the end of the row: carry on to the next page.
      const pages = getState().pages.length;
      if (current + step < 0 || current + step >= pages) return true;
      setPage(current + step);
      const there = activeTiles();
      there[step > 0 ? 0 : there.length - 1]?.focus();
    }
    return true;
  }
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    const here = tile.getBoundingClientRect();
    const down = e.key === 'ArrowDown';
    // The nearest tile in the next row that way, by where its left edge is.
    let best: HTMLElement | null = null;
    let bestScore = Infinity;
    for (const other of tiles) {
      const r = other.getBoundingClientRect();
      const dy = down ? r.top - here.top : here.top - r.top;
      if (dy < here.height / 2) continue;
      const score = dy * 4 + Math.abs(r.left - here.left);
      if (score < bestScore) {
        bestScore = score;
        best = other;
      }
    }
    if (best) best.focus();
    else if (!down && !inFolder) document.getElementById('search-input')?.focus();
    return true;
  }
  if (e.key === 'Delete' && tile.dataset.id) {
    const id = tile.dataset.id;
    const loc = locate(getState(), id);
    if (!loc) return true;
    changeWithUndo(`Deleted ${loc.list[loc.index].title}`, (s) => void take(s, id));
    const left = activeTiles();
    left[Math.min(at, left.length - 1)]?.focus({ preventScroll: true });
    return true;
  }
  return false;
}

// ---------- wiring ----------

function backgroundMenu(x: number, y: number): void {
  const pages = getState().pages;
  showMenu(x, y, [
    { label: 'Add a shortcut', run: () => tileForm(null) },
    { label: 'Add a page', run: addPage },
    ...(pages.length > 1 ? [{ label: 'Delete this page', danger: true, run: () => deletePage(current) }] : []),
  ]);
}

export function initGrid(): void {
  on('grid', renderGrid);
  initTouch();
  $('grid').addEventListener(
    'wheel',
    (e) => {
      const page = $('grid').children[current];
      if (!page || page.scrollHeight > page.clientHeight + 1 || getState().pages.length < 2) return;
      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (Math.abs(delta) < 12 || Date.now() - lastWheel < 450) return;
      lastWheel = Date.now();
      setPage(current + Math.sign(delta));
    },
    { passive: true },
  );
  $('app').addEventListener('contextmenu', (e) => {
    if ((e.target as HTMLElement).closest('.tile, input, textarea, button, a')) return;
    e.preventDefault();
    backgroundMenu(e.clientX, e.clientY);
  });
  // Things dragged in from outside: a link becomes a shortcut, a picture becomes the wallpaper.
  const fromOutside = (e: DragEvent): boolean =>
    !dragId && !isTyping(e.target) && !!e.dataTransfer && (e.dataTransfer.types.includes('Files') || e.dataTransfer.types.includes('text/uri-list'));
  $('app').addEventListener('dragover', (e) => {
    if (!fromOutside(e) || !e.dataTransfer) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  });
  $('app').addEventListener('drop', (e) => {
    if (!fromOutside(e) || !e.dataTransfer) return;
    e.preventDefault();
    const images = [...e.dataTransfer.files].filter((f) => f.type.startsWith('image/'));
    if (images.length) {
      void addWallpapers(images).then((failed) => {
        emit('wallpaper');
        toast(failed === images.length ? "That picture couldn't be read." : 'Wallpaper set.');
      });
      return;
    }
    const raw =
      e.dataTransfer
        .getData('text/uri-list')
        .split(/\r?\n/)
        .find((line) => line && !line.startsWith('#')) ?? '';
    const href = looksLikeUrl(raw) ? safeUrl(raw) : null;
    if (!href) return;
    const html = e.dataTransfer.getData('text/html');
    // The dragged snippet is read as text, never built into elements, so nothing in it can run.
    const inner = /<a\b[^>]*>([\s\S]*?)<\/a>/i.exec(html)?.[1].replace(/<[^>]*>/g, '') ?? '';
    const decode = h('textarea');
    decode.innerHTML = inner.replace(/</g, '&lt;');
    const name = decode.value.replace(/\s+/g, ' ').trim();
    const label = name && name !== raw ? tileName(name, href) : siteName(href);
    if (addLink(label, href)) toast(`Added ${label}`);
  });
  document.addEventListener('keydown', (e) => {
    if (isTyping(e.target) || e.ctrlKey || e.altKey || e.metaKey) return;
    const tile = (e.target as HTMLElement).closest?.<HTMLElement>('.tiles > .tile');
    if (tile && tileKey(e, tile)) {
      e.preventDefault();
      return;
    }
    if (hasLayers()) return;
    if (e.key === 'ArrowRight' || e.key === 'PageDown') setPage(current + 1);
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') setPage(current - 1);
  });
  renderGrid();
}
