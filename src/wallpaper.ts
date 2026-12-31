import { on } from './bus';
import { $, h } from './dom';
import { rgb, SCENES, showScene, type Palette } from './scenes';
import { showSky } from './sky';
import { getState, uid, update } from './store';

export interface Wallpaper {
  id: string;
  name: string;
  blob: Blob;
  added: number;
}

export const GRADIENTS: Record<string, string> = {
  dusk: 'radial-gradient(120% 90% at 12% 8%, #4f63e6 0%, transparent 55%), radial-gradient(100% 80% at 92% 18%, #a05ad0 0%, transparent 52%), radial-gradient(120% 100% at 50% 112%, #f0875a 0%, transparent 58%), #1a1d38',
  ocean: 'radial-gradient(110% 90% at 85% 5%, #2bb6c4 0%, transparent 55%), radial-gradient(120% 100% at 8% 95%, #1f5fd0 0%, transparent 60%), #0d2140',
  forest: 'radial-gradient(110% 90% at 15% 10%, #4f9a5b 0%, transparent 55%), radial-gradient(120% 100% at 90% 100%, #1f6b63 0%, transparent 60%), #10251d',
  ember: 'radial-gradient(110% 90% at 80% 10%, #e0633a 0%, transparent 52%), radial-gradient(120% 100% at 10% 100%, #8a2f4a 0%, transparent 60%), #21131a',
  aurora: 'radial-gradient(90% 70% at 25% 20%, #2fbf8f 0%, transparent 55%), radial-gradient(90% 80% at 80% 35%, #6a5ae0 0%, transparent 55%), #0c1422',
  slate: 'radial-gradient(120% 100% at 50% 0%, #56607a 0%, transparent 65%), #1b1f2a',
};

/** Each colour backdrop's three colours and the dark under them, for when it drifts (scenes.ts). */
const PALETTES: Record<string, [string, string, string, string]> = {
  dusk: ['#4f63e6', '#a05ad0', '#f0875a', '#1a1d38'],
  ocean: ['#2bb6c4', '#1f5fd0', '#2a86c8', '#0d2140'],
  forest: ['#4f9a5b', '#1f6b63', '#3a8a4a', '#10251d'],
  ember: ['#e0633a', '#8a2f4a', '#c0503c', '#21131a'],
  aurora: ['#2fbf8f', '#6a5ae0', '#2a8a9a', '#0c1422'],
  slate: ['#56607a', '#3a4258', '#6a7088', '#1b1f2a'],
};

function paletteFor(gradient: string, color: string): Palette {
  const named = PALETTES[gradient];
  if (named && gradient !== 'custom') return [rgb(named[0]), rgb(named[1]), rgb(named[2]), rgb(named[3])];
  // One colour of the person's own: a lighter and a darker one beside it, on a dark version of itself.
  const c = rgb(color);
  // Brighter by multiplying, so a dark colour keeps its hue instead of going grey.
  const by = (k: number, lift = 0): [number, number, number] => [Math.min(1, c[0] * k + lift), Math.min(1, c[1] * k + lift), Math.min(1, c[2] * k + lift)];
  return [by(1.7, 0.05), by(0.55), by(1.3, 0.02), by(0.7)];
}

/** A backdrop built around one colour of the user's choosing. */
export function customGradient(color: string): string {
  const c = /^#[0-9a-f]{6}$/i.test(color) ? color : '#2b3a67';
  return `radial-gradient(120% 90% at 14% 8%, color-mix(in oklab, ${c}, white 26%) 0%, transparent 55%), radial-gradient(120% 100% at 88% 100%, color-mix(in oklab, ${c}, black 45%) 0%, transparent 60%), color-mix(in oklab, ${c}, black 18%)`;
}

const STORE = 'wallpapers';
const FIRST_PAINT = 'hometab:first-paint';

/** Paints last time's backdrop before anything has loaded, so a new tab never flashes. */
export function paintFirst(): void {
  try {
    const css = localStorage.getItem(FIRST_PAINT);
    if (css) $('wp-base').style.background = css;
  } catch {
    // No saved backdrop: the page starts dark and fades in.
  }
}

async function rememberFirstPaint(blob: Blob | null, gradient: string): Promise<void> {
  let css = gradient;
  if (blob) {
    // A tiny copy of the picture: enough to fill the screen for the moment the real one takes to load.
    const bmp = await createImageBitmap(blob, { resizeWidth: 160 });
    const canvas = h('canvas', { width: bmp.width, height: bmp.height });
    canvas.getContext('2d')?.drawImage(bmp, 0, 0);
    css = `center / cover no-repeat url("${canvas.toDataURL('image/jpeg', 0.7)}")`;
  }
  localStorage.setItem(FIRST_PAINT, css);
}
let shownId: string | null = null;
let shownUrl: string | null = null;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('hometab', 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = run(db.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

export async function listWallpapers(): Promise<Wallpaper[]> {
  const all = await tx<Wallpaper[]>('readonly', (s) => s.getAll());
  return all.sort((a, b) => a.added - b.added);
}

/** Photos straight off a camera are huge; store a screen-sized copy instead. */
async function shrink(file: File): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 3840 / Math.max(bmp.width, bmp.height));
  if (k === 1 && file.size < 3_000_000) return file;
  const canvas = new OffscreenCanvas(Math.round(bmp.width * k), Math.round(bmp.height * k));
  canvas.getContext('2d')?.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  return canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 });
}

/** Stores the images and returns how many could not be read. */
export async function addWallpapers(files: File[]): Promise<number> {
  let failed = 0;
  let last: string | null = null;
  for (const file of files) {
    try {
      const item: Wallpaper = { id: uid(), name: file.name, blob: await shrink(file), added: Date.now() };
      await tx('readwrite', (s) => s.put(item));
      last = item.id;
    } catch {
      failed++;
    }
  }
  if (last) {
    const id = last;
    update((s) => {
      s.settings.wallpaper.source = 'images';
      s.settings.wallpaper.currentId = id;
    });
  }
  return failed;
}

export async function deleteWallpaper(id: string): Promise<void> {
  await tx('readwrite', (s) => s.delete(id));
}

export async function applyWallpaper(step = false): Promise<void> {
  const w = getState().settings.wallpaper;
  const root = document.documentElement.style;
  root.setProperty('--wp-blur', w.blur + 'px');
  root.setProperty('--wp-dim', String(w.dim / 100));
  const gradient = w.gradient === 'custom' ? customGradient(w.color) : (GRADIENTS[w.gradient] ?? GRADIENTS.dusk);
  const img = $('wp-img');
  showSky(w.source === 'live');
  const scene = w.source === 'scene' ? (SCENES[w.scene] && w.scene !== 'colour' ? w.scene : 'aurora') : w.source === 'gradient' && w.drift ? 'colour' : null;
  showScene(scene, w.sky.motion, scene === 'colour' ? paletteFor(w.gradient, w.color) : null);
  if (w.source === 'scene' && scene) {
    // Under the scene, and for the next tab's first instant: a plain likeness of it.
    $('wp-base').style.background = SCENES[scene].still;
    img.classList.remove('on');
    shownId = null;
    void rememberFirstPaint(null, SCENES[scene].still).catch(() => undefined);
    return;
  }
  if (w.source === 'live') {
    // The sky paints itself, and remembers its own colours for the next tab's first instant.
    img.classList.remove('on');
    shownId = null;
    return;
  }
  const all = w.source === 'images' ? await listWallpapers().catch(() => []) : [];
  if (!all.length) {
    $('wp-base').style.background = gradient;
    img.classList.remove('on');
    shownId = null;
    void rememberFirstPaint(null, gradient).catch(() => undefined);
    return;
  }
  let index = all.findIndex((x) => x.id === w.currentId);
  if (index < 0) index = 0;
  else if (step) index = (index + 1) % all.length;
  const pick = all[index];
  if (pick.id !== w.currentId || step) {
    update((s) => {
      s.settings.wallpaper.currentId = pick.id;
      s.settings.wallpaper.lastRotated = Date.now();
    });
  }
  if (pick.id !== shownId) {
    if (shownUrl) URL.revokeObjectURL(shownUrl);
    shownUrl = URL.createObjectURL(pick.blob);
    shownId = pick.id;
    img.style.backgroundImage = `url("${shownUrl}")`;
    // When the picture changes on every tab, last time's copy would be the wrong one to flash.
    void rememberFirstPaint(w.rotate === 'tab' ? null : pick.blob, gradient).catch(() => undefined);
  }
  img.classList.add('on');
}

export function initWallpaper(): void {
  on('wallpaper', () => void applyWallpaper());
  const w = getState().settings.wallpaper;
  const age = Date.now() - w.lastRotated;
  const due = w.rotate === 'tab' || (w.rotate === 'hour' && age > 3_600_000) || (w.rotate === 'day' && age > 86_400_000);
  void applyWallpaper(due);
}
