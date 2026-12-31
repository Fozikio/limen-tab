// Edge on Android opens its own built-in page for the + button and ignores the
// manifest's new-tab override. This worker notices a tab landing on that page
// and sends it to Limen Tab instead. On desktop the built-in page never appears,
// so nothing here runs.

const NATIVE_NEW_TAB = 'chrome-native://newtab';
const HOME = chrome.runtime.getURL('index.html');

async function enabled(): Promise<boolean> {
  const saved = (await chrome.storage.local.get('state')) as { state?: { settings?: { takeOverNewTab?: boolean } } };
  return saved.state?.settings?.takeOverNewTab !== false;
}

// A new tab reports itself more than once; each is swapped only once.
const swapped = new Set<number>();

async function redirect(tab: chrome.tabs.Tab): Promise<void> {
  const url = tab.pendingUrl || tab.url || '';
  if (tab.id === undefined || tab.incognito || !url.startsWith(NATIVE_NEW_TAB)) return;
  if (swapped.has(tab.id)) return;
  swapped.add(tab.id);
  if (!(await enabled())) return;
  // Navigating Edge's built-in tab in place leaves it blank (the page loads but is never
  // drawn), so open Limen Tab in a fresh tab at the same spot and close the built-in one.
  // The raw extension address is used on purpose: asking for edge://newtab/ from here opens
  // Edge's built-in page again on Android, not the manifest's override.
  const created = await chrome.tabs.create({ url: HOME, index: tab.index, active: tab.active });
  // Never swap a tab this worker opened, whatever it turns out to show: that would loop.
  if (created.id !== undefined) swapped.add(created.id);
  await chrome.tabs.remove(tab.id);
}

// On a phone nothing shows Limen Tab after an install: the + button keeps Edge's own page until
// tabs may be seen, and that is asked for from Limen Tab's welcome. So open it once, right away.
// On a computer the next new tab is Limen Tab already.
chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason !== 'install') return;
  void chrome.runtime.getPlatformInfo().then((info) => {
    if (info.os === 'android') void chrome.tabs.create({ url: HOME });
  });
});

chrome.tabs.onCreated.addListener((tab) => void redirect(tab));

// The tab Edge opens by itself at start-up exists before this worker does, so no event
// fires for it. Once settled, the tabs API reports the built-in page as edge://newtab/
// (Limen Tab's own page reports its extension address), so that one is swapped here.
chrome.runtime.onStartup.addListener(() => {
  void chrome.tabs.query({ active: true }).then((tabs) => {
    for (const tab of tabs) {
      if ((tab.url ?? '').startsWith('edge://newtab')) void redirect({ ...tab, url: NATIVE_NEW_TAB, pendingUrl: undefined });
    }
  });
});
chrome.tabs.onUpdated.addListener((_id, change, tab) => {
  if (change.url) void redirect(tab);
});
