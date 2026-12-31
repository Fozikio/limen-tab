import { onStorageChanged, storageGet, storageSet } from './platform';
import type { CustomEngine, IconSpec, LinkTile, Page, Place, Settings, State, Tile, Todo } from './types';
import { clamp, clip, safeUrl } from './util';

const KEY = 'state';
let state: State;
let timer: number | undefined;
let dirty = false;

export function uid(): string {
  return crypto.randomUUID();
}

export function defaultSettings(): Settings {
  return {
    engine: 'default',
    customEngines: [],
    suggestions: true,
    takeOverNewTab: true,
    recentTabs: true,
    recentMin: false,
    grid: { columns: 6, iconSize: 64, labels: true, newTab: false, tint: true, shape: 'rounded', plate: 'glass', labelSize: 12.5, wrap: false, gap: 10, sharp: false },
    look: { accent: '#8ab4ff', searchBox: true, quiet: false },
    clock: { show: true, hour12: true, seconds: false, date: true, size: 100, font: 'sans', greeting: false, name: '' },
    weather: { enabled: false, place: null, unit: navigator.language.endsWith('US') ? 'f' : 'c' },
    wallpaper: { source: 'live', scene: 'aurora', drift: true, sky: { weather: 'auto', time: 'auto', motion: true }, gradient: 'dusk', color: '#2b3a67', rotate: 'never', blur: 0, dim: 15, currentId: null, lastRotated: 0 },
  };
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function str(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}

/**
 * A saved settings group laid over its defaults, one field at a time: a field that is missing or of
 * the wrong kind keeps its default. Fields that are themselves groups (or may be empty) are left at
 * their defaults here and filled in by the caller.
 */
function part<T extends object>(base: T, raw: unknown): T {
  const out = { ...base };
  if (!isObj(raw)) return out;
  for (const key of Object.keys(base) as Array<keyof T & string>) {
    const fallback = base[key];
    const got = raw[key];
    if (fallback === null || typeof fallback === 'object') continue;
    if (typeof got === typeof fallback && (typeof got !== 'number' || Number.isFinite(got))) out[key] = got as T[keyof T & string];
  }
  return out;
}

function oneOf<T extends string>(v: T, allowed: readonly T[], fallback: T): T {
  return allowed.includes(v) ? v : fallback;
}

function normPlace(raw: unknown): Place | null {
  if (!isObj(raw) || typeof raw.lat !== 'number' || typeof raw.lon !== 'number') return null;
  if (!Number.isFinite(raw.lat) || !Number.isFinite(raw.lon) || Math.abs(raw.lat) > 90 || Math.abs(raw.lon) > 180) return null;
  return { name: str(raw.name).slice(0, 120) || 'Somewhere', lat: raw.lat, lon: raw.lon };
}

/** Rebuilds valid Settings from anything. The ranges are the ones the sliders in Settings allow. */
function normSettings(raw: unknown): Settings {
  const d = defaultSettings();
  const s = isObj(raw) ? raw : {};
  const grid = part(d.grid, s.grid);
  grid.columns = clamp(Math.round(grid.columns), 3, 12);
  grid.iconSize = clamp(grid.iconSize, 44, 96);
  grid.labelSize = clamp(grid.labelSize, 10, 16);
  grid.gap = clamp(grid.gap, 0, 28);
  grid.shape = oneOf(grid.shape, ['rounded', 'squircle', 'circle', 'square'], d.grid.shape);
  grid.plate = oneOf(grid.plate, ['glass', 'solid', 'none'], d.grid.plate);
  const clock = part(d.clock, s.clock);
  clock.size = clamp(clock.size, 60, 160);
  clock.name = clock.name.slice(0, 24);
  const savedWeather = isObj(s.weather) ? s.weather : {};
  const weather = part(d.weather, savedWeather);
  weather.unit = oneOf(weather.unit, ['c', 'f'], d.weather.unit);
  weather.place = normPlace(savedWeather.place);
  const savedWallpaper = isObj(s.wallpaper) ? s.wallpaper : {};
  const wallpaper = part(d.wallpaper, savedWallpaper);
  wallpaper.source = oneOf(wallpaper.source, ['gradient', 'images', 'live', 'scene'], d.wallpaper.source);
  wallpaper.rotate = oneOf(wallpaper.rotate, ['never', 'tab', 'hour', 'day'], d.wallpaper.rotate);
  wallpaper.blur = clamp(wallpaper.blur, 0, 30);
  wallpaper.dim = clamp(wallpaper.dim, 0, 70);
  wallpaper.sky = part(d.wallpaper.sky, savedWallpaper.sky);
  wallpaper.currentId = typeof savedWallpaper.currentId === 'string' ? savedWallpaper.currentId : null;
  return {
    engine: str(s.engine, d.engine),
    customEngines: normEngines(s.customEngines),
    suggestions: typeof s.suggestions === 'boolean' ? s.suggestions : d.suggestions,
    takeOverNewTab: typeof s.takeOverNewTab === 'boolean' ? s.takeOverNewTab : d.takeOverNewTab,
    recentTabs: typeof s.recentTabs === 'boolean' ? s.recentTabs : d.recentTabs,
    recentMin: s.recentMin === true,
    grid,
    look: part(d.look, s.look),
    clock,
    weather,
    wallpaper,
  };
}

function normIcon(raw: unknown): IconSpec {
  if (isObj(raw)) {
    if (raw.mode === 'letter' && typeof raw.color === 'string') {
      const text = typeof raw.text === 'string' ? clip(raw.text, 2) : '';
      return text ? { mode: 'letter', color: raw.color, text } : { mode: 'letter', color: raw.color };
    }
    if (raw.mode === 'image' && typeof raw.data === 'string' && raw.data.startsWith('data:image/')) {
      return { mode: 'image', data: raw.data };
    }
  }
  return { mode: 'auto' };
}

function normEngines(raw: unknown): CustomEngine[] {
  const out: CustomEngine[] = [];
  for (const e of Array.isArray(raw) ? raw : []) {
    if (!isObj(e)) continue;
    const name = str(e.name).trim().slice(0, 30);
    const url = str(e.url).trim();
    if (!name || !/^https?:\/\/\S+$/i.test(url) || !url.includes('%s')) continue;
    const bang = str(e.bang).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8);
    out.push(bang ? { id: str(e.id) || uid(), name, url, bang } : { id: str(e.id) || uid(), name, url });
  }
  return out.slice(0, 20);
}

function normLink(raw: unknown): LinkTile | null {
  if (!isObj(raw)) return null;
  const url = safeUrl(str(raw.url));
  if (!url) return null;
  return { id: str(raw.id) || uid(), kind: 'link', title: str(raw.title) || url, url, icon: normIcon(raw.icon) };
}

function normTile(raw: unknown): Tile | null {
  if (isObj(raw) && raw.kind === 'folder') {
    const children = (Array.isArray(raw.children) ? raw.children : []).map(normLink).filter((t) => t !== null);
    return children.length ? { id: str(raw.id) || uid(), kind: 'folder', title: str(raw.title, 'Folder'), children } : null;
  }
  return normLink(raw);
}

/** Rebuilds a valid State from anything: saved data, an imported backup, or nothing. */
export function normalize(raw: unknown): State {
  const src = isObj(raw) ? raw : {};
  const pages: Page[] = (Array.isArray(src.pages) ? src.pages : [])
    .filter(isObj)
    .map((p) => ({
      id: str(p.id) || uid(),
      tiles: (Array.isArray(p.tiles) ? p.tiles : []).map(normTile).filter((t) => t !== null),
    }));
  const todos: Todo[] = (Array.isArray(src.todos) ? src.todos : [])
    .filter(isObj)
    .map((t) => ({ id: str(t.id) || uid(), text: str(t.text), done: t.done === true }))
    .filter((t) => t.text);
  return {
    version: 1,
    rev: str(src.rev),
    pages: pages.length ? pages : [{ id: uid(), tiles: [] }],
    todos,
    notes: str(src.notes),
    settings: normSettings(src.settings),
  };
}

/** Loads saved state. Resolves true on the very first run (nothing saved yet). */
export async function loadState(onExternal: () => void): Promise<boolean> {
  const raw = await storageGet(KEY);
  state = normalize(raw);
  onStorageChanged(KEY, (value) => {
    // Another new-tab page saved; take its copy so this one can't overwrite it.
    if (isObj(value) && value.rev !== state.rev) {
      state = normalize(value);
      onExternal();
    }
  });
  const flush = (): void => {
    if (dirty) void save();
  };
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', flush);
  return raw === undefined;
}

export function getState(): State {
  return state;
}

async function save(): Promise<void> {
  window.clearTimeout(timer);
  dirty = false;
  state.rev = uid();
  await storageSet(KEY, state);
}

export function update(change: (s: State) => void): void {
  change(state);
  dirty = true;
  window.clearTimeout(timer);
  timer = window.setTimeout(() => void save(), 150);
}

export function replaceState(raw: unknown): void {
  state = normalize(raw);
  void save();
}
