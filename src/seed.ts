// What a brand-new grid starts with.
import { emit } from './bus';
import { getTopSites } from './platform';
import { getState, uid, update } from './store';
import type { LinkTile } from './types';
import { safeUrl, tileName } from './util';

const STARTERS: Array<[string, string]> = [
  ['Wikipedia', 'https://www.wikipedia.org/'],
  ['YouTube', 'https://www.youtube.com/'],
  ['GitHub', 'https://github.com/'],
  ['Maps', 'https://www.openstreetmap.org/'],
];

function tiles(picks: Array<[string, string]>): LinkTile[] {
  const out: LinkTile[] = [];
  for (const [title, raw] of picks) {
    const url = safeUrl(raw);
    if (url) out.push({ id: uid(), kind: 'link', title, url, icon: { mode: 'auto' } });
  }
  return out;
}

async function topPicks(): Promise<Array<[string, string]>> {
  return (await getTopSites()).slice(0, 12).map((t): [string, string] => [tileName(t.title, t.url), t.url]);
}

/** First run. The browser's most visited sites if Limen Tab may read them (it may not, on a fresh install), else a few starters. */
export async function seed(): Promise<void> {
  const top = await topPicks();
  update((s) => s.pages[0].tiles.push(...tiles(top.length ? top : STARTERS)));
}

/**
 * Once the person has allowed it: swap the starters for the sites they actually visit.
 * Only if the grid is still exactly the starters, so nothing they arranged is touched.
 */
export async function seedFromBrowser(): Promise<boolean> {
  const pages = getState().pages;
  const starters = new Set(STARTERS.map(([, url]) => url));
  const untouched = pages.length === 1 && pages[0].tiles.length === STARTERS.length && pages[0].tiles.every((t) => t.kind === 'link' && starters.has(t.url));
  if (!untouched) return false;
  const top = await topPicks();
  if (!top.length) return false;
  update((s) => (s.pages[0].tiles = tiles(top)));
  emit('grid');
  return true;
}
