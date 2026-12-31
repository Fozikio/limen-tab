// Everything that touches the browser's extension APIs lives here. Opened as a
// plain web page (the dev preview) each call falls back to something harmless.

import { emit } from './bus';

export const isExtension = typeof chrome !== 'undefined' && !!chrome.runtime?.id;

/** Edge on a phone: its + button opens Edge's own page until Limen Tab may see open tabs (`background.ts`). */
export const isAndroid = /Android/.test(navigator.userAgent);

// Reading the browser's own lists is asked for only when the person wants it, not at install.
export type Access = 'bookmarks' | 'history' | 'sessions' | 'tabs' | 'topSites';
export const ALL_ACCESS: Access[] = ['bookmarks', 'history', 'sessions', 'tabs', 'topSites'];

/** True when every one of these has been allowed. */
export async function hasAccess(...names: Access[]): Promise<boolean> {
  if (!isExtension) return true;
  try {
    return await chrome.permissions.contains({ permissions: names });
  } catch {
    return false;
  }
}

/** Shows the browser's own question. Must be called from a click. */
export async function askAccess(...names: Access[]): Promise<boolean> {
  if (!isExtension) return true;
  try {
    const ok = await chrome.permissions.request({ permissions: names });
    if (ok) emit('access', 'recent');
    return ok;
  } catch {
    return false;
  }
}

/** Gives every one of them back. */
export async function dropAccess(): Promise<void> {
  if (!isExtension) return;
  await chrome.permissions.remove({ permissions: ALL_ACCESS }).catch(() => false);
  emit('access', 'recent');
}

export interface BookmarkNode {
  id: string;
  title: string;
  url?: string;
  children?: BookmarkNode[];
}

export interface Visit {
  title: string;
  url: string;
  time: number;
}

export interface ClosedTab {
  title: string;
  url: string;
  sessionId: string;
}

export async function storageGet(key: string): Promise<unknown> {
  if (isExtension) return (await chrome.storage.local.get(key))[key];
  const raw = localStorage.getItem('hometab:' + key);
  return raw ? (JSON.parse(raw) as unknown) : undefined;
}

export async function storageSet(key: string, value: unknown): Promise<void> {
  if (isExtension) await chrome.storage.local.set({ [key]: value });
  else localStorage.setItem('hometab:' + key, JSON.stringify(value));
}

export function onStorageChanged(key: string, fn: (value: unknown) => void): void {
  if (isExtension) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes[key]) fn(changes[key].newValue);
    });
  } else {
    window.addEventListener('storage', (e) => {
      if (e.key === 'hometab:' + key && e.newValue) fn(JSON.parse(e.newValue));
    });
  }
}

/** The browser's own cached favicon for a page. No network request is made. */
export function faviconUrl(pageUrl: string, size: number): string | null {
  if (!isExtension) return null;
  return `${chrome.runtime.getURL('/_favicon/')}?pageUrl=${encodeURIComponent(pageUrl)}&size=${size}`;
}

async function bytesOf(url: string): Promise<Uint8Array | null> {
  try {
    return new Uint8Array(await (await fetch(url)).arrayBuffer());
  } catch {
    return null;
  }
}

let placeholder: Promise<Uint8Array | null> | null = null;

/** True when the browser has no icon for the page and handed back its grey globe. */
export async function isDefaultFavicon(src: string): Promise<boolean> {
  const blank = faviconUrl('https://no-such-site.invalid/', 64);
  if (!blank) return false;
  placeholder ??= bytesOf(blank);
  const [a, b] = await Promise.all([placeholder, bytesOf(src)]);
  return !!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]);
}

export async function getBookmarks(): Promise<BookmarkNode[]> {
  if (isExtension) return (await hasAccess('bookmarks')) ? chrome.bookmarks.getTree() : [];
  return [
    {
      id: '0',
      title: '',
      children: [
        {
          id: '1',
          title: 'Favorites bar',
          children: [
            { id: '2', title: 'Example', url: 'https://example.com/' },
            { id: '3', title: 'Reading', children: [{ id: '4', title: 'Wikipedia', url: 'https://wikipedia.org/' }] },
          ],
        },
      ],
    },
  ];
}

export async function getHistory(text: string): Promise<Visit[]> {
  if (!isExtension) return [{ title: 'Example (preview only)', url: 'https://example.com/', time: Date.now() - 3_600_000 }];
  if (!(await hasAccess('history'))) return [];
  const items = await chrome.history.search({ text, maxResults: 150, startTime: Date.now() - 30 * 86_400_000 });
  return items
    .filter((i) => /^https?:/.test(i.url ?? ''))
    .map((i) => ({ title: i.title || i.url || '', url: i.url ?? '', time: i.lastVisitTime ?? 0 }));
}

export async function getClosed(): Promise<ClosedTab[]> {
  if (!isExtension) return [];
  if (!(await hasAccess('sessions'))) return [];
  const sessions = await chrome.sessions.getRecentlyClosed({ maxResults: 25 });
  const out: ClosedTab[] = [];
  for (const s of sessions) {
    // New-tab pages and browser screens are noise here, and Limen Tab's own swap closes one each time.
    if (s.tab && !/^https?:/.test(s.tab.url ?? '')) continue;
    if (s.tab?.sessionId) out.push({ title: s.tab.title || s.tab.url || 'Tab', url: s.tab.url ?? '', sessionId: s.tab.sessionId });
    else if (s.window?.sessionId) {
      out.push({ title: `Window (${s.window.tabs?.length ?? 0} tabs)`, url: '', sessionId: s.window.sessionId });
    }
  }
  return out;
}

/** Closes this new-tab page: used after sending the user somewhere else, so it isn't left behind. */
async function closeSelf(): Promise<void> {
  if (!isExtension) return;
  const self = await chrome.tabs.getCurrent();
  if (self?.id !== undefined) await chrome.tabs.remove(self.id);
}

export async function restoreClosed(sessionId: string, thenCloseSelf = false): Promise<void> {
  if (!isExtension || !(await hasAccess('sessions'))) return;
  await chrome.sessions.restore(sessionId);
  if (thenCloseSelf) await closeSelf();
}

export interface OpenTab {
  id: number;
  windowId: number;
  title: string;
  url: string;
  lastAccessed: number;
}

/** Every other web page open in the browser, most recently used first. */
export async function getOpenTabs(): Promise<OpenTab[]> {
  if (!isExtension) {
    return [
      { id: 1, windowId: 1, title: 'Example Domain (preview only)', url: 'https://example.com/', lastAccessed: 2 },
      { id: 2, windowId: 1, title: 'Wikipedia (preview only)', url: 'https://www.wikipedia.org/', lastAccessed: 1 },
    ];
  }
  if (!(await hasAccess('tabs'))) return [];
  const [tabs, self] = await Promise.all([chrome.tabs.query({}), chrome.tabs.getCurrent()]);
  return tabs
    .filter((t) => t.id !== undefined && t.id !== self?.id && !t.incognito && /^https?:/.test(t.url ?? ''))
    .map((t) => ({
      id: t.id ?? -1,
      windowId: t.windowId,
      title: t.title || t.url || '',
      url: t.url ?? '',
      lastAccessed: (t as { lastAccessed?: number }).lastAccessed ?? 0,
    }))
    .sort((a, b) => b.lastAccessed - a.lastAccessed);
}

export async function switchToTab(tab: Pick<OpenTab, 'id' | 'windowId'>): Promise<void> {
  if (!isExtension) return;
  await chrome.tabs.update(tab.id, { active: true });
  try {
    await chrome.windows.update(tab.windowId, { focused: true });
  } catch {
    // Phones have a single window and no windows API to focus it.
  }
  await closeSelf();
}

export async function closeTab(id: number): Promise<void> {
  if (isExtension) await chrome.tabs.remove(id);
}

export async function getTopSites(): Promise<Array<{ title: string; url: string }>> {
  if (!isExtension) return [];
  try {
    if (!(await hasAccess('topSites'))) return [];
    return await chrome.topSites.get();
  } catch {
    return [];
  }
}

/** Searches with whatever engine the browser itself is set to. */
export async function searchDefault(text: string, newTab: boolean): Promise<void> {
  if (isExtension) await chrome.search.query({ text, disposition: newTab ? 'NEW_TAB' : 'CURRENT_TAB' });
  else window.open('https://duckduckgo.com/?q=' + encodeURIComponent(text), newTab ? '_blank' : '_self', 'noopener');
}

/** Asks the browser for leave to fetch from the sites on the grid (for their icons). The user answers. */
export async function askSiteAccess(): Promise<boolean> {
  if (!isExtension) return true;
  try {
    return await chrome.permissions.request({ origins: ['http://*/*', 'https://*/*'] });
  } catch {
    return false;
  }
}

/** Gives the leave to fetch from sites back, once sharper icons are switched off. */
export async function dropSiteAccess(): Promise<void> {
  if (!isExtension) return;
  await chrome.permissions.remove({ origins: ['http://*/*', 'https://*/*'] }).catch(() => false);
}

export function appVersion(): string {
  return isExtension ? chrome.runtime.getManifest().version : 'preview';
}

export const canOpenWindows = isExtension && typeof chrome.windows?.create === 'function';

/** Opens a page in a window of its own; `incognito` asks for an InPrivate one. */
export async function openWindow(url: string, incognito = false): Promise<void> {
  if (canOpenWindows) await chrome.windows.create({ url, incognito });
  else window.open(url, '_blank', 'noopener');
}

/** Opens several pages as background tabs, leaving this one in front. */
export async function openTabs(urls: string[]): Promise<void> {
  for (const url of urls) {
    if (isExtension) await chrome.tabs.create({ url, active: false });
    else window.open(url, '_blank', 'noopener');
  }
}
