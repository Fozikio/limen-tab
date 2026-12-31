const ALLOWED = new Set(['http:', 'https:', 'file:', 'ftp:']);
const NOT_TLDS = new Set(['js', 'ts', 'py', 'md', 'json', 'css', 'html', 'txt', 'exe', 'png', 'jpg', 'zip', 'pdf']);

/** Turns what someone typed into a safe absolute URL, or null. */
export function safeUrl(input: string): string | null {
  let text = input.trim();
  if (!text) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) {
    text = (/^(localhost|\d+\.\d+\.\d+\.\d+)(:|\/|$)/i.test(text) ? 'http://' : 'https://') + text;
  }
  try {
    const url = new URL(text);
    return ALLOWED.has(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

export function looksLikeUrl(text: string): boolean {
  const q = text.trim();
  if (!q || /\s/.test(q)) return false;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(q)) return true;
  if (/^(localhost|\d+\.\d+\.\d+\.\d+)(:\d+)?([/?#].*)?$/i.test(q)) return true;
  const m = /^[\w-]+(\.[\w-]+)*\.([a-z]{2,})(:\d+)?([/?#].*)?$/i.exec(q);
  return !!m && !NOT_TLDS.has(m[2].toLowerCase());
}

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

/** The first `n` characters as a reader counts them, so an emoji is one, not several. */
export function clip(text: string, n: number): string {
  const parts = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text.trim())];
  return parts
    .slice(0, n)
    .map((p) => p.segment)
    .join('');
}

export function hueOf(text: string): number {
  let n = 0;
  for (let i = 0; i < text.length; i++) n = (n * 31 + text.charCodeAt(i)) >>> 0;
  return n % 360;
}

export function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

export function debounce<A extends unknown[]>(fn: (...args: A) => void, ms: number): (...args: A) => void {
  let t: number | undefined;
  return (...args: A) => {
    window.clearTimeout(t);
    t = window.setTimeout(() => fn(...args), ms);
  };
}

export function ago(ms: number): string {
  const min = Math.round((Date.now() - ms) / 60000);
  if (min < 1) return 'now';
  if (min < 60) return `${min}m`;
  if (min < 1440) return `${Math.round(min / 60)}h`;
  return `${Math.round(min / 1440)}d`;
}

export function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
}

const GENERIC = new Set(['co', 'com', 'org', 'net', 'ac', 'gov', 'edu']);

/** A site's plain name from its address: "news.ycombinator.com" becomes "Ycombinator". */
export function siteName(url: string): string {
  const host = hostOf(url);
  const parts = host.split('.');
  if (parts.length < 2 || /^[\d.:[\]]+$/.test(host)) return host;
  // "bbc.co.uk": the name is one step further left.
  const at = parts.length >= 3 && GENERIC.has(parts[parts.length - 2]) ? parts.length - 3 : parts.length - 2;
  const name = parts[at];
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** A page's title is often a whole sentence; a tile wants something short. */
export function tileName(title: string, url: string): string {
  const t = title.trim();
  return t && t.length <= 22 ? t : siteName(url);
}

/** Two addresses with the same key are the same page as far as a shortcut is concerned. */
export function urlKey(url: string): string {
  return url.replace(/^https?:\/\/(www\.)?/, '').replace(/[/#?]+$/, '').toLowerCase();
}

/**
 * Works out a typed sum such as "12*(3+4)" or "200 * 15%". Returns null for anything that is not
 * plainly arithmetic, so ordinary searches are left alone. Nothing is evaluated as code.
 */
export function calc(text: string): number | null {
  const src = text.replace(/\s+/g, '').replace(/[x×]/gi, '*').replace(/÷/g, '/').replace(/,/g, '');
  if (!/^[\d.+\-*/()%^]+$/.test(src) || !/\d[+\-*/^%]|\)[+\-*/^]/.test(src)) return null;
  let i = 0;
  const primary = (): number => {
    if (src[i] === '(') {
      i++;
      const v = sum();
      if (src[i] !== ')') throw new Error('unclosed');
      i++;
      return v;
    }
    const m = /^\d*\.?\d+/.exec(src.slice(i));
    if (!m) throw new Error('number expected');
    i += m[0].length;
    return Number(m[0]);
  };
  const postfix = (): number => {
    let v = primary();
    while (src[i] === '%') {
      i++;
      v /= 100;
    }
    return v;
  };
  const unary = (): number => (src[i] === '-' ? (i++, -unary()) : src[i] === '+' ? (i++, unary()) : power());
  const power = (): number => {
    const base = postfix();
    if (src[i] !== '^') return base;
    i++;
    return base ** unary();
  };
  const product = (): number => {
    let v = unary();
    while (src[i] === '*' || src[i] === '/') v = src[i++] === '*' ? v * unary() : v / unary();
    return v;
  };
  const sum = (): number => {
    let v = product();
    while (src[i] === '+' || src[i] === '-') v = src[i++] === '+' ? v + product() : v - product();
    return v;
  };
  try {
    const v = sum();
    return i === src.length && Number.isFinite(v) ? Number(v.toPrecision(12)) : null;
  } catch {
    return null;
  }
}
