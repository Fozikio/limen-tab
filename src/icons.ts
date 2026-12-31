// Sharper icons. The browser's own saved icon for a site is usually 16 or 32 pixels, which is soft
// at tile size. With the setting on, Limen Tab asks each shortcut's own site for its large icon
// (the one phones use for a home-screen shortcut) and keeps a small copy here.
import { emit } from './bus';
import { onStorageChanged, storageGet, storageSet } from './platform';
import { getState, uid } from './store';
import { debounce } from './util';

export interface SharpIcon {
  data: string;
  /** The picture fills its square edge to edge, so it is shown as the whole tile rather than on a plate. */
  bleed: boolean;
}

interface Saved {
  /** Bumped when old "try again later" notes should be thrown away. */
  v: number;
  rev: string;
  icons: Record<string, SharpIcon>;
  /** Sites that gave nothing usable, and when to try them again. */
  retry: Record<string, number>;
  /** How many times in a row a site could not be reached at all. */
  fails: Record<string, number>;
}

const KEY = 'icons';
const VERSION = 2;
const SIDE = 144;
const TIMEOUT = 7000;
const DAY = 86_400_000;

let saved: Saved = { v: VERSION, rev: '', icons: {}, retry: {}, fails: {} };
const busy = new Set<string>();
const queue: string[] = [];
let running = 0;

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function norm(raw: unknown): Saved {
  const out: Saved = { v: VERSION, rev: '', icons: {}, retry: {}, fails: {} };
  if (!isObj(raw)) return out;
  out.rev = typeof raw.rev === 'string' ? raw.rev : '';
  if (isObj(raw.icons)) {
    for (const [host, v] of Object.entries(raw.icons)) {
      if (isObj(v) && typeof v.data === 'string' && v.data.startsWith('data:image/')) out.icons[host] = { data: v.data, bleed: v.bleed === true };
    }
  }
  if (raw.v === VERSION && isObj(raw.retry)) for (const [host, v] of Object.entries(raw.retry)) if (typeof v === 'number') out.retry[host] = v;
  if (raw.v === VERSION && isObj(raw.fails)) for (const [host, v] of Object.entries(raw.fails)) if (typeof v === 'number') out.fails[host] = v;
  return out;
}

function hostKey(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.host : null;
  } catch {
    return null;
  }
}

const redraw = debounce(() => emit('grid'), 250);

const persist = debounce(() => {
  // Keep only what is still on the grid.
  const live = new Set<string>();
  for (const p of getState().pages) {
    for (const t of p.tiles) for (const l of t.kind === 'folder' ? t.children : [t]) live.add(hostKey(l.url) ?? '');
  }
  for (const host of Object.keys(saved.icons)) if (!live.has(host)) delete saved.icons[host];
  for (const host of Object.keys(saved.retry)) if (!live.has(host)) delete saved.retry[host];
  for (const host of Object.keys(saved.fails)) if (!live.has(host)) delete saved.fails[host];
  saved.rev = uid();
  void storageSet(KEY, saved);
}, 400);

export async function initIcons(): Promise<void> {
  saved = norm(await storageGet(KEY).catch(() => undefined));
  onStorageChanged(KEY, (value) => {
    // Another new-tab page fetched some: use its copy.
    const next = norm(value);
    if (next.rev === saved.rev) return;
    saved = next;
    redraw();
  });
}

/** The saved large icon for a page's site, if there is one. */
export function sharpIcon(url: string): SharpIcon | undefined {
  const key = hostKey(url);
  return key ? saved.icons[key] : undefined;
}

// ---------- fetching ----------

interface Candidate {
  href: string;
  size: number;
}

async function get(url: string): Promise<Response> {
  // No cookies: the site sees an anonymous request for its front page and icon, nothing about you.
  return fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(TIMEOUT) });
}

/** Draws a fetched picture onto a small square and reports whether it fills it. */
async function toIcon(blob: Blob): Promise<(SharpIcon & { width: number }) | null> {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    // A drawing with no size of its own (some SVGs) can be made any size.
    const w = img.naturalWidth || SIDE;
    const ht = img.naturalHeight || SIDE;
    const side = Math.min(SIDE, Math.max(w, ht));
    const canvas = document.createElement('canvas');
    canvas.width = side;
    canvas.height = side;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    const k = side / Math.max(w, ht);
    ctx.drawImage(img, (side - w * k) / 2, (side - ht * k) / 2, w * k, ht * k);
    const solid = (x: number, y: number): boolean => ctx.getImageData(x, y, 1, 1).data[3] > 245;
    const far = side - 2;
    const bleed = Math.abs(w - ht) / Math.max(w, ht) < 0.05 && solid(1, 1) && solid(far, 1) && solid(1, far) && solid(far, far);
    return { data: canvas.toDataURL('image/webp', 0.92), bleed, width: Math.max(w, ht) };
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** One attribute's value out of a tag's source text. */
function attr(tag: string, name: string): string | null {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag);
  const value = m ? (m[1] ?? m[2] ?? m[3]) : null;
  return value === null ? null : value.replace(/&amp;/g, '&').trim();
}

function sizeOf(sizes: string | null | undefined, fallback: number): number {
  const all = [...(sizes ?? '').matchAll(/(\d+)x\d+/g)].map((m) => Number(m[1]));
  return all.length ? Math.max(...all) : fallback;
}

/** `null`: the site has no icon big enough. `'later'`: it could not be reached at all. */
async function fetchIcon(pageUrl: string): Promise<SharpIcon | null | 'later'> {
  const origin = new URL(pageUrl).origin;
  const found: Candidate[] = [];
  let base = pageUrl;
  let reached = false;
  const add = (href: string | null | undefined, size: number): void => {
    if (!href) return;
    try {
      const abs = new URL(href, base);
      if (abs.protocol === 'http:' || abs.protocol === 'https:') found.push({ href: abs.href, size });
    } catch {
      // Not an address: skip it.
    }
  };
  try {
    const res = await get(pageUrl);
    reached = true;
    if (res.ok && (res.headers.get('content-type') ?? '').includes('html')) {
      base = res.url || pageUrl;
      // The page is read as text and never built into a document, so nothing in it can run or load.
      const html = (await res.text()).slice(0, 500_000);
      const baseTag = attr(/<base\b[^>]*>/i.exec(html)?.[0] ?? '', 'href');
      if (baseTag) base = new URL(baseTag, base).href;
      let manifest: string | null = null;
      for (const tag of html.match(/<link\b[^>]*>/gi) ?? []) {
        const rel = (attr(tag, 'rel') ?? '').toLowerCase().split(/\s+/);
        const href = attr(tag, 'href');
        if (!href) continue;
        const svg = (attr(tag, 'type') ?? '').includes('svg') || /\.svg(\?|$)/i.test(href);
        if (rel.some((r) => r.startsWith('apple-touch-icon'))) add(href, sizeOf(attr(tag, 'sizes'), 180));
        else if (rel.includes('icon')) add(href, sizeOf(attr(tag, 'sizes'), svg ? 256 : 32));
        else if (rel.includes('manifest')) manifest = href;
      }
      if (manifest) {
        try {
          const at = new URL(manifest, base).href;
          const data = (await (await get(at)).json()) as { icons?: Array<{ src?: string; sizes?: string; purpose?: string }> };
          for (const i of data.icons ?? []) {
            const purpose = i.purpose ?? 'any';
            if (purpose.includes('monochrome') || !i.src) continue;
            // An icon meant only for masking has wide empty margins: a last resort.
            const size = sizeOf(i.sizes, 96) * (purpose.includes('any') ? 1 : 0.4);
            try {
              found.push({ href: new URL(i.src, at).href, size });
            } catch {
              // Skip it.
            }
          }
        } catch {
          // No readable manifest: the page's own links may still do.
        }
      }
    }
  } catch {
    // The page itself wouldn't load; the usual places below are still worth a try.
  }
  found.push({ href: origin + '/apple-touch-icon.png', size: 100 }, { href: origin + '/favicon.ico', size: 20 });
  // Closest to what a tile needs first; anything too small to beat the browser's own copy last.
  const score = (c: Candidate): number => (c.size >= 96 ? 1000 - Math.abs(c.size - 192) / 4 : c.size);
  const seen = new Set<string>();
  const order = found.sort((a, b) => score(b) - score(a)).filter((c) => !seen.has(c.href) && seen.add(c.href));
  for (const c of order.slice(0, 5)) {
    try {
      const res = await get(c.href);
      reached = true;
      if (!res.ok) continue;
      const blob = await res.blob();
      if (blob.size > 3_000_000 || blob.type.includes('html')) continue;
      const icon = await toIcon(blob);
      if (icon && icon.width >= 48) return { data: icon.data, bleed: icon.bleed };
    } catch {
      // Try the next one.
    }
  }
  return reached ? null : 'later';
}

function pump(): void {
  while (running < 2 && queue.length) {
    const url = queue.shift();
    const key = url ? hostKey(url) : null;
    if (!url || !key) continue;
    running++;
    void fetchIcon(url)
      .catch((): 'later' => 'later')
      .then((icon) => {
        if (icon && icon !== 'later') {
          saved.icons[key] = icon;
          delete saved.retry[key];
          delete saved.fails[key];
          redraw();
        } else if (icon === 'later') {
          // Unreachable: one quick second try, then once a day. Some sites refuse every time
          // (seen 2026-11-28: youtube.com in a profile with YouTube extensions), and each
          // refusal is logged by the browser as an error against Limen Tab.
          const fails = (saved.fails[key] = (saved.fails[key] ?? 0) + 1);
          saved.retry[key] = Date.now() + (fails < 2 ? 10 * 60_000 : DAY);
        } else saved.retry[key] = Date.now() + 7 * DAY;
        busy.delete(key);
        running--;
        persist();
        pump();
      });
  }
}

/** Queues a fetch for a page's site icon, unless it is already here, on its way, or was tried lately. */
export function wantIcon(url: string): void {
  const key = hostKey(url);
  if (!key || saved.icons[key] || busy.has(key) || !navigator.onLine) return;
  if ((saved.retry[key] ?? 0) > Date.now()) return;
  busy.add(key);
  queue.push(url);
  pump();
}

/** Throws away the saved icon for a page's site and fetches it afresh. */
export function refreshIcon(url: string): void {
  const key = hostKey(url);
  if (!key) return;
  delete saved.icons[key];
  delete saved.retry[key];
  delete saved.fails[key];
  redraw();
  wantIcon(url);
}

export function clearIcons(): void {
  saved = { v: VERSION, rev: uid(), icons: {}, retry: {}, fails: {} };
  queue.length = 0;
  void storageSet(KEY, saved);
}
