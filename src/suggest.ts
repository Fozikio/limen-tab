// Suggestions come only from this computer: your shortcuts, bookmarks and
// history. Nothing typed is sent anywhere until you press Enter.
import { on } from './bus';
import { getBookmarks, getHistory, getOpenTabs, type BookmarkNode, type OpenTab } from './platform';
import { getState } from './store';
import { hostOf, safeUrl } from './util';

export interface Suggestion {
  title: string;
  url: string;
  kind: 'shortcut' | 'tab' | 'bookmark' | 'history';
  /** Set when this is a page already open in another tab. */
  tab?: OpenTab;
}

let bookmarks: Promise<Suggestion[]> | null = null;
on('access', () => (bookmarks = null));

function flat(nodes: BookmarkNode[], out: Suggestion[] = []): Suggestion[] {
  for (const n of nodes) {
    // Browser screens and script snippets saved as bookmarks are not pages to suggest.
    if (n.url && safeUrl(n.url)) out.push({ title: n.title || hostOf(n.url), url: n.url, kind: 'bookmark' });
    if (n.children) flat(n.children, out);
  }
  return out;
}

function shortcuts(): Suggestion[] {
  const out: Suggestion[] = [];
  for (const page of getState().pages) {
    for (const t of page.tiles) {
      for (const link of t.kind === 'folder' ? t.children : [t]) out.push({ title: link.title, url: link.url, kind: 'shortcut' });
    }
  }
  return out;
}

function score(s: Suggestion, words: string[]): number {
  const title = s.title.toLowerCase();
  const host = hostOf(s.url).toLowerCase();
  const url = s.url.toLowerCase();
  let total = 0;
  for (const w of words) {
    if (host.startsWith(w)) total += 4;
    else if (title.startsWith(w)) total += 3;
    else if (title.includes(' ' + w)) total += 2;
    else if (title.includes(w) || url.includes(w)) total += 1;
    else return 0;
  }
  return total + (s.kind === 'shortcut' ? 3 : s.kind === 'tab' ? 2.5 : s.kind === 'bookmark' ? 1.5 : 0);
}

const keyOf = (url: string): string => url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');

export async function suggest(query: string, limit: number, withShortcuts = true): Promise<Suggestion[]> {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  bookmarks ??= getBookmarks().then(
    (tree) => flat(tree),
    () => [],
  );
  const [marks, tabs, visits] = await Promise.all([
    bookmarks,
    getOpenTabs().then(
      (open) => open.map((t): Suggestion => ({ title: t.title, url: t.url, kind: 'tab', tab: t })),
      () => [],
    ),
    getHistory(query).then(
      (v) => v.slice(0, 25).map((x): Suggestion => ({ title: x.title, url: x.url, kind: 'history' })),
      () => [],
    ),
  ]);
  const seen = new Set<string>();
  return [...(withShortcuts ? shortcuts() : []), ...tabs, ...marks, ...visits]
    .map((s) => ({ s, n: score(s, words) }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n)
    .filter((x) => {
      const key = keyOf(x.s.url);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, limit)
    .map((x) => x.s);
}
