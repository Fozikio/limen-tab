// End-to-end check of Limen Tab in a throwaway Edge profile. Local pages only; makes no bookmarks.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Run after a build: npm run test:e2e. Screenshots land in the folder given second, else the temp folder.
const [dist = path.resolve('dist'), outDir = path.join(os.tmpdir(), 'hometab-e2e')] = process.argv.slice(2);
const ID = 'anaeekecinkdlbkkjklcnkbapfncipij';
const PORT = 9361;
const WEB = 9362;
const profile = path.join(outDir, 'hometab-profile');
rmSync(profile, { recursive: true, force: true });
mkdirSync(profile, { recursive: true });
// A person grants site access by answering the browser's question, which a test can't do. So the
// test runs a copy of the build that has that same access from the start.
const ext = path.join(outDir, 'hometab-ext');
rmSync(ext, { recursive: true, force: true });
cpSync(dist, ext, { recursive: true });
const manifest = JSON.parse(readFileSync(path.join(ext, 'manifest.json'), 'utf8'));
// HOMETAB_BARE=1 leaves the build exactly as a new person gets it (nothing allowed yet) and runs
// only the checks for that state.
const BARE = !!process.env.HOMETAB_BARE;
if (!BARE) {
  manifest.host_permissions = manifest.optional_host_permissions;
  delete manifest.optional_host_permissions;
  manifest.permissions = [...manifest.permissions, ...manifest.optional_permissions];
  delete manifest.optional_permissions;
}
writeFileSync(path.join(ext, 'manifest.json'), JSON.stringify(manifest, null, 2));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const server = createServer((req, res) => {
  // No cross-site headers, like most real sites: the icon fetch only works through the site-access permission.
  if (req.url.endsWith('.svg')) {
    res.setHeader('content-type', 'image/svg+xml');
    // clear.svg: a disc on nothing (sits on a plate). bleed.svg: a filled square (becomes the whole tile).
    return res.end(
      req.url.includes('bleed')
        ? '<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180"><rect width="180" height="180" fill="#1f8a5b"/><circle cx="90" cy="90" r="46" fill="#fff"/></svg>'
        : '<svg xmlns="http://www.w3.org/2000/svg" width="192" height="192"><circle cx="96" cy="96" r="80" fill="#e5484d"/></svg>',
    );
  }
  const name = req.url.replace(/[^a-z]/gi, '') || 'home';
  res.setHeader('content-type', 'text/html');
  const icon = name === 'alpha' ? '<link rel="icon" type="image/svg+xml" href="/clear.svg">' : name === 'beta' ? '<link rel="apple-touch-icon" sizes="180x180" href="/bleed.svg">' : '';
  res.end(`<!doctype html><title>${name} page</title>${icon}<h1>${name}</h1>`);
}).listen(WEB);

const edge = spawn(
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  [
    `--user-data-dir=${profile}`,
    `--remote-debugging-port=${PORT}`,
    '--headless=new',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-sync',
    '--window-size=1280,900',
    '--disable-features=DisableLoadExtensionCommandLineSwitch,msImplicitSignin,msEdgeImplicitSignIn',
    `--load-extension=${ext}`,
    'about:blank',
  ],
  { stdio: 'ignore' },
);

const base = `http://127.0.0.1:${PORT}`;
const report = {};
const checks = [];
const check = (name, ok, detail) => checks.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== undefined ? '  -- ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''}`);

async function up() {
  for (let i = 0; i < 40; i++) {
    try {
      return await (await fetch(base + '/json/version')).json();
    } catch {
      await sleep(250);
    }
  }
  throw new Error('Edge did not open its debugging port');
}
const openTab = async (url) => (await fetch(`${base}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' })).json();
function connect(target) {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  let n = 0;
  const waiting = new Map();
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      const id = ++n;
      waiting.set(id, resolve);
      ws.send(JSON.stringify({ id, method, params }));
    });
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && waiting.has(msg.id)) {
      waiting.get(msg.id)(msg);
      waiting.delete(msg.id);
    } else if (msg.method === 'Runtime.exceptionThrown') (report.pageErrors ??= []).push((msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text).slice(0, 400));
  };
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.result?.exceptionDetails) return { error: r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails.text };
    return r.result?.result?.value;
  };
  const shot = async (name) => {
    const r = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(path.join(outDir, name), Buffer.from(r.result.data, 'base64'));
  };
  return new Promise((resolve) => (ws.onopen = () => resolve({ send, evaluate, shot })));
}

function signedIn() {
  const prefs = path.join(profile, 'Default', 'Preferences');
  if (!existsSync(prefs)) return false;
  try {
    return (JSON.parse(readFileSync(prefs, 'utf8')).account_info ?? []).length > 0;
  } catch {
    return false;
  }
}

const HELPERS = `
  window.__key = (k, t = document.activeElement) => t.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  window.__esc = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  // Opens Settings (if it is shut) on one of its sections.
  window.__settings = (id) => { if (!document.querySelector('.drawer.wide')) document.querySelector('[aria-label=Settings]').click(); document.querySelector('.drawer .tabs [data-id=' + id + ']').click(); return document.querySelector('.drawer'); };
  window.__row = (label) => [...document.querySelectorAll('.drawer .set-row')].find(r => r.querySelector('.set-name').textContent === label);
  window.__tiles = () => [...document.querySelectorAll('#grid .page.active .tile[data-id]')];
  window.__add = async (address, name) => {
    document.querySelector('#grid .page.active .tile.add').click();
    const [u, t] = document.querySelectorAll('.modal input.field');
    u.value = address; u.dispatchEvent(new Event('input', { bubbles: true }));
    if (name) t.value = name;
    document.querySelector('.modal form').requestSubmit();
    await new Promise((r) => setTimeout(r, 80));
    const err = document.querySelector('.modal .form-error')?.textContent ?? '';
    if (document.querySelector('.modal')) __esc();
    return err;
  };
  window.__menu = (el) => {
    const r = el.getBoundingClientRect();
    el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 20, clientY: r.top + 20 }));
    return [...document.querySelectorAll('.menu button')];
  };
  true`;

try {
  report.browser = (await up()).Browser;
  // Wait for Edge to have the extension running (its background worker shows up as a target),
  // rather than a fixed pause: opening the page before that gives an empty error page.
  for (let i = 0; i < 60; i++) {
    const targets = await (await fetch(base + '/json/list')).json().catch(() => []);
    if (targets.some((t) => t.url.startsWith(`chrome-extension://${ID}/`))) break;
    await sleep(250);
  }
  await sleep(2500);
  if (signedIn()) throw new Error('ABORT: the throwaway profile got signed in to an account; test not run');

  const page = await connect(await openTab(`chrome-extension://${ID}/index.html`));
  await page.send('Runtime.enable');
  await page.send('Page.enable');
  const until = async (expr, limit = 8000) => {
    const t = Date.now();
    while (Date.now() - t < limit) {
      if ((await page.evaluate(expr)) === true) return Date.now() - t;
      await sleep(100);
    }
    return -1;
  };
  const loaded = (await until(`document.querySelectorAll('#grid .tile').length > 0`)) >= 0;
  if (!loaded) {
    report.notLoaded = await page.evaluate(`(async () => ({ href: location.href, title: document.title, body: document.body?.innerText.slice(0, 200), hasChrome: typeof chrome !== 'undefined' && !!chrome.runtime?.id, state: typeof chrome !== 'undefined' && chrome.storage ? Object.keys(await chrome.storage.local.get(null)) : null }))()`);
    await page.shot('hometab-not-loaded.png');
  }
  check('page loads with a grid', loaded);
  await page.evaluate(HELPERS);
  if (BARE) {
    const bare = await page.evaluate(`(async () => {
      const wait = (ms) => new Promise(r => setTimeout(r, ms));
      const out = {};
      out.granted = (await chrome.permissions.getAll()).permissions.sort();
      const w = document.querySelector('.drawer.steps');
      const next = () => w.querySelector('.drawer-foot .btn.primary');
      out.live = (await chrome.storage.local.get('state')).state.settings.wallpaper.source;
      next().click(); next().click();
      await wait(300);
      out.welcomeAsks = !!w && [...w.querySelectorAll('.welcome-browser .btn')].some(b => b.textContent === 'Allow') && next().textContent === 'Start';
      next().click();
      out.tiles = __tiles().map(t => t.querySelector('.tile-label').textContent);
      await wait(600);
      out.recent = { pill: !!document.querySelector('#recent .recent-mini'), strip: !!document.querySelector('#recent .recent'), title: document.querySelector('#recent .recent-mini')?.title ?? '' };
      document.querySelector('[aria-label="Tabs, bookmarks and history"]').click();
      out.panels = {};
      for (const id of ['tabs', 'bookmarks', 'history', 'closed']) {
        document.querySelector('.drawer .tabs [data-id=' + id + ']').click();
        await wait(250);
        out.panels[id] = !!document.querySelector('.drawer .gate .btn') && !document.querySelector('.drawer .list');
      }
      __esc();
      const i = document.getElementById('search-input');
      i.focus(); i.value = 'wiki'; i.dispatchEvent(new Event('input', { bubbles: true }));
      await wait(500);
      out.suggest = [...document.querySelectorAll('.suggest .row')].map(r => r.querySelector('.row-meta').textContent);
      i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); i.blur();
      document.querySelector('#grid .page.active .tile.add').click();
      await wait(300);
      out.addDialogOk = !!document.querySelector('.modal form');
      __esc();
      document.querySelector('[aria-label=Settings]').click();
      await wait(300);
      document.querySelector('.drawer .tabs [data-id=privacy]').click();
      await new Promise(r => setTimeout(r, 300));
      out.settingsOffers = document.querySelector('.drawer .set-head').textContent === 'Browser access' && [...document.querySelectorAll('.drawer .set-card .btn')].some(b => b.textContent === 'Allow');
      __esc();
      return out;
    })()`);
    report.bare = bare;
    check('a fresh install has been allowed nothing from the browser', !bare.granted.some((p) => ['bookmarks', 'history', 'sessions', 'tabs', 'topSites'].includes(p)), bare.granted);
    check('the welcome offers to connect the browser, and the grid starts with a few sites', bare.welcomeAsks && bare.tiles.length === 4 && bare.live === 'live', bare.tiles);
    check('the recent strip is only an invitation', bare.recent.pill && !bare.recent.strip && /ask/.test(bare.recent.title), bare.recent);
    check('each library panel explains and offers Allow instead of a list', Object.values(bare.panels).every(Boolean), bare.panels);
    check('search still suggests your own shortcuts', bare.suggest.length === 1 && /Shortcut/.test(bare.suggest[0]), bare.suggest);
    check('adding a shortcut and Settings work, and Settings offers access', bare.addDialogOk && bare.settingsOffers);
    await sleep(300);
    await page.shot('hometab-bare.png');
    check('no page errors', !(report.pageErrors ?? []).length, report.pageErrors);
    throw new Error('BARE_DONE');
  }
  // a new person is welcomed in three steps at the side, can pick a look, a backdrop and a place there, and the welcome does not come back
  const welcome = await page.evaluate(`(async () => {
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    const m = document.querySelector('.drawer.steps');
    const card = (name) => [...m.querySelectorAll('.style-card')].find(c => c.querySelector('.sc-name').textContent === name);
    const saved = async () => (await wait(350), (await chrome.storage.local.get('state')).state.settings);
    const out = { shown: !!m, aside: document.body.classList.contains('aside-right'), cards: m?.querySelectorAll('.style-card').length, starts: (await saved()).wallpaper.source };
    card('Paper').click();
    out.shape = document.body.dataset.shape;
    out.paper = (await saved()).wallpaper.source + ':' + document.getElementById('wp-base').style.background.slice(0, 15);
    card('Glass').click();
    out.glass = (await saved()).wallpaper.source + ':' + card('Glass').classList.contains('on');
    out.count = m.querySelector('.step-count').textContent;
    return out;
  })()`);
  await sleep(400);
  await page.shot('hometab-welcome.png');
  // Step two: every backdrop, and the place. The browser's "may this page know where you are?" is answered for the test.
  await page.send('Browser.grantPermissions', { permissions: ['geolocation'] });
  await page.send('Emulation.setGeolocationOverride', { latitude: 51.5074, longitude: -0.1278, accuracy: 50 });
  const step2 = await page.evaluate(`(async () => {
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    const m = document.querySelector('.drawer.steps');
    m.querySelector('.drawer-foot .btn.primary').click();
    await wait(300);
    const out = { thumbs: m.querySelectorAll('.thumb').length, liveOn: m.querySelector('.thumb.live').classList.contains('on'), picker: !!m.querySelector('.place-picker .place-here') };
    // A saved reading for where the test "is", so no weather service is called.
    const unit = (await chrome.storage.local.get('state')).state.settings.weather.unit;
    localStorage.setItem('hometab:weather', JSON.stringify({ key: '51.51,-0.13,' + unit, at: Date.now(), temp: 11, icon: 'cloud', label: 'Cloudy', hi: 12, lo: 3, days: [] }));
    m.querySelector('.place-here').click();
    await wait(900);
    const w = (await chrome.storage.local.get('state')).state.settings.weather;
    out.place = w.place; out.on = w.enabled; out.chip = document.querySelector('#weather .chip')?.textContent; out.said = m.querySelector('.welcome-ok')?.textContent;
    return out;
  })()`);
  check("the welcome's second step offers every backdrop and sets the weather from where you are", step2.thumbs >= 8 && step2.liveOn && step2.picker && step2.on === true && step2.place?.lat === 51.51 && step2.place?.lon === -0.13 && /11/.test(step2.chip ?? '') && /My location/.test(step2.said ?? ''), step2);
  await page.shot('hometab-welcome-2.png');
  await page.evaluate(`document.querySelector('.drawer.steps .drawer-foot .btn.primary').click()`);
  await sleep(300);
  await page.shot('hometab-welcome-3.png');
  await page.evaluate(`[...document.querySelectorAll('.drawer.steps .drawer-foot .btn')].find(b => b.textContent === 'Start').click()`);
  check(
    'a first run starts on the live sky, is welcomed at the side, and a look sets the backdrop too',
    welcome.shown && welcome.aside && welcome.starts === 'live' && welcome.cards === 10 && welcome.shape === 'square' && /^scene:/.test(welcome.paper) && welcome.glass === 'live:true' && /^1 of 3/.test(welcome.count) &&
      (await page.evaluate(`!document.querySelector('.drawer.steps') && localStorage.getItem('hometab:version')`)) !== null,
    welcome,
  );
  const start = await page.evaluate(`__tiles().map(t => t.querySelector('.tile-label').textContent)`);
  report.starters = start;

  // names and duplicates
  const A = `http://127.0.0.1:${WEB}/alpha`;
  const B = `http://localhost:${WEB}/beta`;
  check('adding a local page works', (await page.evaluate(`__add(${JSON.stringify(A)}, 'Alpha')`)) === '');
  check('the new tile is pointed at', (await page.evaluate(`__tiles().at(-1).classList.contains('flash')`)) === true);
  check('same address again is refused', /already/.test(await page.evaluate(`__add(${JSON.stringify(A + '/')}, 'Again')`)));
  await page.evaluate(`__add(${JSON.stringify(B)})`);
  const labels = await page.evaluate(`__tiles().map(t => t.querySelector('.tile-label').textContent)`);
  check('one Alpha tile, and a name made from the address', labels.filter((l) => l === 'Alpha').length === 1 && labels.at(-1) === 'localhost', labels.slice(-3));
  check('a long page title becomes the site name', (await page.evaluate(`__add('news.bbc.co.uk/sport')`)) === '' && (await page.evaluate(`__tiles().at(-1).querySelector('.tile-label').textContent`)) === 'Bbc');

  // icons: a page with no icon settles on a letter and stays one through a redraw
  check('a site with no icon gets a letter', (await until(`__tiles().find(t => t.title.startsWith('Alpha')).querySelector('.tile-icon').classList.contains('letter')`)) >= 0);
  await page.evaluate(`__tiles().at(-1).focus(); __key('Delete'); true`);
  await sleep(60);
  check('Delete removes the tile under the keyboard, with Undo', /Deleted Bbc/.test(await page.evaluate(`document.querySelector('.toast')?.textContent ?? ''`)));
  check('letter icon is still there straight after the redraw', (await page.evaluate(`(async () => { await new Promise(r => setTimeout(r, 0)); return __tiles().find(t => t.title.startsWith('Alpha')).querySelector('.tile-icon').classList.contains('letter'); })()`)) === true);

  // keyboard
  const walk = await page.evaluate(`(() => { const out = {}; document.getElementById('search-input').focus(); __key('ArrowDown'); out.first = document.activeElement === __tiles()[0]; __key('ArrowRight'); out.second = document.activeElement === __tiles()[1]; __key('ArrowUp'); out.up = document.activeElement.id; return out; })()`);
  check('arrow keys walk from search onto the grid and back', walk.first && walk.second && walk.up === 'search-input', walk);

  // menu
  const menu = await page.evaluate(`(() => { const t = __tiles().find(t => t.title.startsWith('Alpha')); t.focus(); const b = __menu(t); const labels = b.map(x => x.textContent); __key('End', document.querySelector('.menu')); const end = document.activeElement.textContent; __esc(); return { labels, end, back: document.activeElement === t }; })()`);
  check('tile menu has the new actions', ['Open in new window', 'Open in InPrivate window', 'Copy address'].every((l) => menu.labels.includes(l)), menu.labels);
  check('menu takes arrow keys and hands the keyboard back', menu.end === 'Delete' && menu.back);

  const windowsBefore = await page.evaluate(`chrome.windows.getAll().then(w => w.length)`);
  await page.evaluate(`(() => { const t = __tiles().find(t => t.title.startsWith('Alpha')); __menu(t).find(b => b.textContent === 'Open in new window').click(); })()`);
  await sleep(1200);
  check('Open in new window opens a window', (await page.evaluate(`chrome.windows.getAll().then(w => w.length)`)) === windowsBefore + 1);
  await page.evaluate(`(() => { const t = __tiles().find(t => t.title.startsWith('Alpha')); __menu(t).find(b => b.textContent === 'Open in InPrivate window').click(); })()`);
  await sleep(1500);
  report.privateToast = await page.evaluate(`document.querySelector('.toast')?.textContent ?? ''`);
  const targets = await (await fetch(base + '/json/list')).json();
  report.alphaTargets = targets.filter((t) => t.url.includes('/alpha')).length;
  check('Open in InPrivate window opens the page a second time, with no error', report.alphaTargets === 2 && !/wouldn't/.test(report.privateToast), { targets: report.alphaTargets, toast: report.privateToast });

  // sharper icons: each site's own large icon is fetched, saved, and shown the right way
  const setGrid = (patch) =>
    page.evaluate(`(async () => { const s = (await chrome.storage.local.get('state')).state; Object.assign(s.settings.grid, ${JSON.stringify(patch)}); s.rev = 'test-' + Math.random(); await chrome.storage.local.set({ state: s }); })()`);
  const iconOf = (title) => `__tiles().find(t => t.title.startsWith('${title}')).querySelector('.tile-icon')`;
  await setGrid({ sharp: true });
  check('a site icon with clear corners is fetched and set on the plate', (await until(`${iconOf('Alpha')}.classList.contains('sharp')`, 12000)) >= 0);
  check('a site icon that fills its square becomes the whole tile', (await until(`${iconOf('localhost')}.classList.contains('image')`, 12000)) >= 0);
  await until(`chrome.storage.local.get('icons').then(r => Object.keys(r.icons?.icons ?? {}).length === 2)`);
  const kept = await page.evaluate(`chrome.storage.local.get('icons').then(r => Object.entries(r.icons?.icons ?? {}).map(([h, i]) => h + ':' + i.bleed + ':' + i.data.slice(0, 15)))`);
  check('both are saved for next time', kept.length === 2 && kept.every((k) => k.includes('data:image/')), kept);
  await sleep(300);
  await page.shot('hometab-icons-glass.png');
  await setGrid({ plate: 'solid', shape: 'circle' });
  await until(`document.body.dataset.plate === 'solid'`);
  const solid = await page.evaluate(`(() => { const c = getComputedStyle(${iconOf('Alpha')}); return { bg: c.backgroundColor, radius: c.borderRadius }; })()`);
  check('white plate and circle shape apply', solid.bg === 'rgb(244, 245, 247)' && solid.radius === '50%', solid);
  await page.shot('hometab-icons-white-circle.png');
  await setGrid({ plate: 'none', shape: 'squircle' });
  await until(`document.body.dataset.plate === 'none'`);
  const none = await page.evaluate(`(() => { const c = getComputedStyle(${iconOf('Alpha')}); return { bg: c.backgroundColor, corner: c.cornerShape }; })()`);
  check('no plate and squircle shape apply', none.bg === 'rgba(0, 0, 0, 0)' && /superellipse|squircle/.test(none.corner ?? ''), none);
  await page.shot('hometab-icons-none-squircle.png');
  // Optional, off by default: HOMETAB_REAL_SITES=1 also tries a few public sites, to see what they hand back.
  if (process.env.HOMETAB_REAL_SITES) {
    await setGrid({ plate: 'glass', shape: 'rounded' });
    const sites = ['youtube.com', 'github.com', 'wikipedia.org', 'reddit.com', 'amazon.com', 'news.ycombinator.com'];
    for (const site of sites) await page.evaluate(`__add('${site}')`);
    await until(`chrome.storage.local.get('icons').then(r => Object.keys(r.icons?.icons ?? {}).length + Object.keys(r.icons?.retry ?? {}).length >= ${sites.length + 2})`, 40000);
    report.realSites = await page.evaluate(`chrome.storage.local.get('icons').then(r => ({ got: Object.entries(r.icons.icons).map(([h, i]) => h + (i.bleed ? ' (fills tile)' : ' (on plate)')), none: Object.keys(r.icons.retry) }))`);
    await sleep(800);
    await page.shot('hometab-real-sites.png');
    await page.evaluate(`(async () => { const s = (await chrome.storage.local.get('state')).state; s.pages[0].tiles = s.pages[0].tiles.filter(t => t.kind !== 'link' || /9362|office/i.test(t.url + t.title)); s.rev = 'trim'; await chrome.storage.local.set({ state: s }); })()`);
    await sleep(500);
  }
  await setGrid({ sharp: false, plate: 'glass', shape: 'rounded' });
  check('turning it off goes back to the browser\'s own icon', (await until(`!${iconOf('localhost')}.classList.contains('image')`)) >= 0);

  // a text icon: emoji on bare glass, kept through save and reload of state
  const emoji = await page.evaluate(`(async () => {
    const t = __tiles().find(t => t.title.startsWith('Alpha'));
    __menu(t).find(b => b.textContent === 'Edit').click();
    [...document.querySelectorAll('.modal .seg button')].find(b => b.textContent === 'Text').click();
    const g = document.querySelector('.glyph'); g.value = '\u{1F9EA}xyz'; g.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('.swatch.none').click();
    document.querySelector('.modal form').requestSubmit();
    await new Promise(r => setTimeout(r, 400));
    const box = __tiles().find(t => t.title.startsWith('Alpha')).querySelector('.tile-icon');
    const stored = (await chrome.storage.local.get('state')).state.pages[0].tiles.find(t => t.title === 'Alpha').icon;
    return { shown: box.textContent, cls: box.className, stored };
  })()`);
  check('a tile can show an emoji or two letters instead of an icon', emoji.shown === '\u{1F9EA}x' && emoji.cls.includes('bare') && emoji.stored.text === '\u{1F9EA}x' && emoji.stored.color === 'none', emoji);

  // folder: open all
  const tabsBefore = await page.evaluate(`chrome.tabs.query({}).then(t => t.length)`);
  await page.evaluate(`(async () => {
    const s = (await chrome.storage.local.get('state')).state;
    const links = s.pages[0].tiles.filter(t => t.kind === 'link' && /9362/.test(t.url));
    s.pages[0].tiles = s.pages[0].tiles.filter(t => !links.includes(t));
    s.pages[0].tiles.push({ id: 'f1', kind: 'folder', title: 'Local', children: links });
    s.rev = 'test';
    await chrome.storage.local.set({ state: s });
  })()`);
  check('a folder shows after an outside change', (await until(`!!document.querySelector('#grid .tile[data-id=f1]')`)) >= 0);
  const folderMenu = await page.evaluate(`(() => { const b = __menu(document.querySelector('#grid .tile[data-id=f1]')); const labels = b.map(x => x.textContent); b.find(x => /^Open all/.test(x.textContent)).click(); return labels; })()`);
  await sleep(1500);
  const tabsAfter = await page.evaluate(`chrome.tabs.query({}).then(t => t.length)`);
  check('Open all opens each page in the folder', folderMenu.includes('Open all 2 in tabs') && tabsAfter === tabsBefore + 2, { folderMenu, tabsBefore, tabsAfter });
  check('this page stays in front', (await page.evaluate(`document.visibilityState`)) === 'visible');

  // folder keyboard
  const folder = await page.evaluate(`(() => { const f = document.querySelector('#grid .tile[data-id=f1]'); f.focus(); f.click(); const first = document.activeElement.closest('.folder-tiles') !== null; __key('ArrowRight'); const second = document.activeElement === document.querySelectorAll('.folder-tiles .tile')[1]; __esc(); return { first, second, back: document.activeElement?.dataset?.id }; })()`);
  check('an opened folder takes the keyboard and gives it back', folder.first && folder.second && folder.back === 'f1', folder);

  // adding from inside a folder puts the shortcut in that folder
  const inFolder = await page.evaluate(`(async () => {
    document.querySelector('#grid .tile[data-id=f1]').click();
    document.querySelector('.folder-tiles .tile.add').click();
    const u = [...document.querySelectorAll('.modal')].at(-1).querySelector('input.field');
    u.value = 'http://127.0.0.1:${WEB}/gamma'; u.dispatchEvent(new Event('input', { bubbles: true }));
    [...document.querySelectorAll('.modal form')].at(-1).requestSubmit();
    await new Promise(r => setTimeout(r, 300));
    const shown = document.querySelectorAll('.folder-tiles .tile[data-id]').length;
    const stored = (await chrome.storage.local.get('state')).state.pages[0].tiles.find(t => t.id === 'f1').children.length;
    __esc();
    return { shown, stored };
  })()`);
  check('a shortcut added inside a folder lands in it', inFolder.shown === 3 && inFolder.stored === 3, inFolder);

  // a page with fewer tiles than columns sits in the middle
  const centre = await page.evaluate(`(() => { const t = __tiles(); const a = t[0].getBoundingClientRect(); const b = t.at(-1).getBoundingClientRect(); return { n: t.length, off: Math.round((a.left + b.right) / 2 - innerWidth / 2) }; })()`);
  check('a short row is centred', centre.n < 6 && Math.abs(centre.off) <= 2, centre);

  // to-do: edit in place, finished tasks sink
  const todo = await page.evaluate(`(async () => {
    document.querySelector('[aria-label^="To-do"]').click();
    const d = () => document.querySelector('.drawer');
    const add = (t) => { d().querySelector('.todo-add input').value = t; d().querySelector('.todo-add').requestSubmit(); };
    add('first'); add('second'); add('third');
    d().querySelectorAll('.todo input[type=checkbox]')[0].click();
    const order = [...d().querySelectorAll('.todo-text')].map(x => x.textContent);
    d().querySelectorAll('.todo-text')[0].click();
    const box = d().querySelector('.todo-edit');
    box.value = 'second, reworded';
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    const after = [...d().querySelectorAll('.todo-text')].map(x => x.textContent);
    d().querySelectorAll('.todo-text')[1].click();
    d().querySelector('.todo-edit').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    const stillOpen = !!d();
    const badge = document.querySelector('[aria-label^="To-do"] .badge')?.textContent;
    __esc();
    return { order, after, stillOpen, badge };
  })()`);
  check('tasks can be reworded in place, and finished ones sink', todo.order.join() === 'second,third,first' && todo.after[0] === 'second, reworded' && todo.stillOpen && todo.badge === '2', todo);

  // a typed sum shows its answer; ordinary words and addresses do not
  const sums = await page.evaluate(`(() => {
    const i = document.getElementById('search-input');
    const a = () => { i.dispatchEvent(new Event('input', { bubbles: true })); const b = document.querySelector('.answer'); return b.hidden ? null : b.dataset.value; };
    const out = {};
    for (const q of ['12*(3+4)', '200 * 15%', '2^10', '10/4', 'cats', 'example.com/a-1', '7']) { i.value = q; out[q] = a(); }
    i.value = ''; a();
    return out;
  })()`);
  check('the search box works out sums', sums['12*(3+4)'] === '84' && sums['200 * 15%'] === '30' && sums['2^10'] === '1024' && sums['10/4'] === '2.5' && sums.cats === null && sums['example.com/a-1'] === null && sums['7'] === null, sums);

  // weather: the chip opens the days ahead (from a saved reading, so no weather service is called)
  const forecast = await page.evaluate(`(async () => {
    const days = [0, 1, 2, 3, 4].map(i => ({ date: new Date(Date.now() + i * 864e5).toISOString().slice(0, 10), hi: 10 + i, lo: 2 + i, icon: i % 2 ? 'rain' : 'sun', label: 'x' }));
    localStorage.setItem('hometab:weather', JSON.stringify({ key: '1,2,c', at: Date.now(), temp: 9.4, icon: 'cloud', label: 'Cloudy', hi: 12, lo: 3, days }));
    const s = (await chrome.storage.local.get('state')).state;
    s.settings.weather = { enabled: true, place: { name: 'Testville', lat: 1, lon: 2 }, unit: 'c' };
    s.rev = 'weather';
    await chrome.storage.local.set({ state: s });
    await new Promise(r => setTimeout(r, 400));
    const chip = document.querySelector('#weather .chip');
    chip.click();
    const p = document.querySelector('.popover');
    const out = { chip: chip.textContent, days: p?.querySelectorAll('.forecast-day').length, first: p?.querySelector('.forecast-day')?.textContent, place: p?.querySelector('.forecast-place')?.textContent };
    return out;
  })()`);
  check('the weather chip opens the days ahead', /9°/.test(forecast.chip) && forecast.days === 5 && /^Today/.test(forecast.first ?? '') && /Testville/.test(forecast.place ?? ''), forecast);
  await sleep(300);
  await page.shot('hometab-forecast.png');
  await page.evaluate(`__esc()`);

  // settings
  const settings = await page.evaluate(`(async () => { const out = { android: __settings('page').textContent.includes('+ button'), }; const d = __settings('icons'); const row = __row('Columns'); await new Promise(r => setTimeout(r, 400)); const grid = document.querySelector('#grid .page.active .tiles').getBoundingClientRect(); out.clear = Math.round(d.getBoundingClientRect().left - grid.right); out.rail = d.querySelectorAll('.tabs.rail [role=tab]').length; out.readout = row.querySelector('output').textContent; const r = row.querySelector('input'); r.value = '8'; r.dispatchEvent(new Event('input', { bubbles: true })); out.after = row.querySelector('output').textContent; out.cols = getComputedStyle(document.documentElement).getPropertyValue('--cols'); r.value = '6'; r.dispatchEvent(new Event('input', { bubbles: true })); return out; })()`);
  check('sliders show their value; the phone-only switch is hidden on a computer', settings.android === false && settings.readout === '6' && settings.after === '8' && settings.cols.trim() === '8', settings);
  check('Settings is a wide panel with a rail, and the page steps aside for it', settings.rail === 10 && settings.clear >= 0, settings);
  await sleep(300);
  await page.shot('hometab-settings.png');
  // A picture of every section, and of the panel on a narrow screen, to look over after a change to Settings.
  for (const id of ['look', 'wallpaper', 'clock', 'weather', 'search', 'page', 'privacy', 'keys', 'backup']) {
    await page.evaluate(`__settings('${id}')`);
    await sleep(250);
    await page.shot(`hometab-settings-${id}.png`);
  }
  await page.send('Emulation.setDeviceMetricsOverride', { width: 400, height: 800, deviceScaleFactor: 1, mobile: true });
  await page.evaluate(`__settings('icons')`);
  await sleep(300);
  await page.shot('hometab-settings-narrow.png');
  const narrow = await page.evaluate(`(() => { const d = document.querySelector('.drawer'); const rail = d.querySelector('.tabs.rail'); return { across: getComputedStyle(rail).flexDirection, fits: d.querySelector('.drawer-body').scrollWidth <= d.querySelector('.drawer-body').clientWidth, on: Math.round(rail.querySelector('.on').getBoundingClientRect().left) }; })()`);
  check('on a narrow screen the rail lies across the top and nothing spills sideways', narrow.across === 'row' && narrow.fits && narrow.on >= 0, narrow);
  await page.send('Emulation.clearDeviceMetricsOverride');
  await sleep(300);
  const look = await page.evaluate(`(() => {
    const font = (v) => { const style = [...__settings('clock').querySelectorAll('select')].find(s => [...s.options].some(o => o.textContent === 'Serif')); style.value = v; style.dispatchEvent(new Event('change', { bubbles: true })); };
    __settings('look').querySelectorAll('.swatches button')[3].click();
    font('serif');
    const root = getComputedStyle(document.documentElement);
    const out = { accent: root.getPropertyValue('--accent').trim(), ink: root.getPropertyValue('--on-accent').trim(), font: getComputedStyle(document.querySelector('#clock .time')).fontFamily };
    font('sans');
    __settings('look').querySelectorAll('.swatches button')[0].click();
    return out;
  })()`);
  check('accent colour and clock style apply', look.accent === '#ffd166' && look.ink === '#10131c' && /Georgia/.test(look.font), look);
  const styled = await page.evaluate(`(async () => {
    const btn = (t) => [...document.querySelectorAll('.drawer .style-card')].find(b => b.querySelector('.sc-name').textContent === t);
    btn('Bubbles').click();
    const out = { shape: document.body.dataset.shape, plate: document.body.dataset.plate, accent: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() };
    btn('Glass').click();
    out.back = document.body.dataset.shape + '/' + document.body.dataset.plate;
    return out;
  })()`);
  check('a quick style sets shape, plate and accent together', styled.shape === 'circle' && styled.plate === 'solid' && styled.accent === '#7ee0c3' && styled.back === 'rounded/glass', styled);

  const engine = await page.evaluate(`(async () => {
    const d = () => document.querySelector('.drawer');
    __settings('search');
    const f = d().querySelector('.engine-form');
    const [name, url, bang] = f.querySelectorAll('input');
    name.value = 'Local'; url.value = 'no-percent'; f.requestSubmit();
    const refused = f.querySelector('.form-error').textContent;
    url.value = 'http://127.0.0.1:${WEB}/find?q=%s'; bang.value = 'lo'; f.requestSubmit();
    await new Promise(r => setTimeout(r, 100));
    const listed = d().querySelector('.engine-row')?.textContent;
    const sel = [...d().querySelectorAll('select')].find(s => [...s.options].some(o => o.textContent === 'Bing'));
    const offered = [...sel.options].some(o => o.textContent === 'Local');
    document.querySelector('.engine').click();
    const menu = [...document.querySelectorAll('.menu button')].map(b => b.textContent.trim()).at(-1);
    __esc();
    return { refused, listed, offered, menu };
  })()`);
  check('a search engine of your own can be added, and a bad address is refused', /%s/.test(engine.refused) && /Local/.test(engine.listed ?? '') && engine.offered && /Local/.test(engine.menu) && /!lo/.test(engine.menu), engine);

  const backdrop = await page.evaluate(`(async () => {
    const c = __settings('wallpaper').querySelector('.thumb.custom input');
    c.value = '#335577'; c.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise(r => setTimeout(r, 200));
    return { css: document.getElementById('wp-base').style.background.slice(0, 40), on: document.querySelector('.drawer .thumb.custom').classList.contains('on'), stored: (await new Promise(r => setTimeout(r, 300)), (await chrome.storage.local.get('state')).state.settings.wallpaper.color) };
  })()`);
  check('a backdrop in your own colour applies', /radial-gradient/.test(backdrop.css) && backdrop.on && backdrop.stored === '#335577', backdrop);
  await sleep(300);
  await page.shot('hometab-own-colour.png');
  await page.evaluate(`__esc()`);

  // every live scene compiles and draws, and a colour backdrop drifts unless told not to; a picture of each is saved
  const wall = (patch) =>
    page.evaluate(`(async () => { const s = (await chrome.storage.local.get('state')).state; Object.assign(s.settings.wallpaper, ${JSON.stringify(patch)}); s.settings.wallpaper.sky.motion = true; s.rev = 'wall-' + Math.random(); await chrome.storage.local.set({ state: s }); await new Promise(r => setTimeout(r, 900)); const c = document.getElementById('wp-scene'); return { scene: c.dataset.scene ?? null, on: c.classList.contains('on'), error: c.dataset.error ?? null, size: c.width * c.height }; })()`);
  const scenes = {};
  for (const id of ['aurora', 'clouds', 'space', 'bokeh', 'grid', 'paper', 'rain']) {
    scenes[id] = await wall({ source: 'scene', scene: id, blur: 0, dim: 5 });
    await page.shot(`scene-${id}.png`);
  }
  await page.evaluate(`document.getElementById('wp-scene').dataset.day = '1'`);
  await wall({ source: 'scene', scene: 'clouds' });
  await page.shot('scene-clouds-day.png');
  await page.evaluate(`delete document.getElementById('wp-scene').dataset.day`);
  scenes.colour = await wall({ source: 'gradient', gradient: 'dusk', drift: true, dim: 10 });
  await page.shot('scene-colour-dusk.png');
  scenes.own = await wall({ source: 'gradient', gradient: 'custom', color: '#10241a', drift: true });
  await page.shot('scene-colour-own.png');
  scenes.still = await wall({ source: 'gradient', gradient: 'dusk', drift: false });
  check(
    'each live scene compiles and draws; colour backdrops drift, and stand still when told to',
    ['aurora', 'clouds', 'space', 'bokeh', 'grid', 'paper', 'rain'].every((id) => scenes[id].scene === id && scenes[id].on && !scenes[id].error && scenes[id].size > 10000) && scenes.colour.scene === 'colour' && scenes.own.scene === 'colour' && !scenes.own.error && scenes.still.scene === null && !scenes.still.on,
    scenes,
  );
  await wall({ source: 'live', dim: 15 });

  // library drawer remembers its tab
  const lib = await page.evaluate(`(() => { const b = document.querySelector('[aria-label="Tabs, bookmarks and history"]'); b.click(); document.querySelector('.drawer .tabs [data-id=tabs]').click(); __esc(); b.click(); const on = document.querySelector('.drawer .tabs .on').textContent; __esc(); return on; })()`);
  check('the library reopens on the tab last used', lib === 'Tabs', lib);
  await sleep(300);
  await page.shot('hometab-main.png');
  // the same page as the browser's own new tab: it must be able to fetch from sites too
  try {
    const ntp = await connect(await openTab('edge://newtab/'));
    await sleep(1500);
    report.newTab = await ntp.evaluate(`(async () => ({ origin: location.origin, tiles: document.querySelectorAll('#grid .tile').length, fetch: await fetch('http://127.0.0.1:${WEB}/alpha', { credentials: 'omit' }).then(r => r.ok, e => String(e)) }))()`);
    check('opened as the new tab page, it can still fetch from a site', report.newTab?.fetch === true && /^chrome-extension:/.test(report.newTab?.origin ?? ''), report.newTab);
  } catch (err) {
    check('opened as the new tab page, it can still fetch from a site', false, String(err));
  }
  // the live sky: the shader compiles and draws; pinned skies and times apply
  const setSky = (sky) =>
    page.evaluate(`(async () => { const s = (await chrome.storage.local.get('state')).state; s.settings.wallpaper.source = 'live'; s.settings.wallpaper.sky = ${JSON.stringify(sky)}; s.rev = 'sky-' + Math.random(); await chrome.storage.local.set({ state: s }); })()`);
  await setSky({ weather: 'rain', time: 'day', motion: true });
  const skyOn = (await until(`document.getElementById('wp-sky').classList.contains('on') && document.getElementById('wp-sky').dataset.sky === 'rain/day'`)) >= 0;
  const sky = await page.evaluate(`(() => { const c = document.getElementById('wp-sky'); return { error: c.dataset.error ?? null, size: c.width + 'x' + c.height, still: document.getElementById('wp-base').style.background.slice(0, 22) }; })()`);
  check('the live sky starts and its shader compiles', skyOn && sky.error === null && /linear-gradient/.test(sky.still), sky);
  // Optional: HOMETAB_SKY_SHOTS=1 saves a picture of each sky for a person to look at.
  if (process.env.HOMETAB_SKY_SHOTS) {
    for (const [weather, time] of [['clear', 'day'], ['partly', 'dusk'], ['cloudy', 'day'], ['rain', 'day'], ['storm', 'night'], ['snow', 'night'], ['fog', 'dawn'], ['clear', 'night'], ['clear', 'dawn'], ['snow', 'day']]) {
      await setSky({ weather, time, motion: true });
      await until(`document.getElementById('wp-sky').dataset.sky === '${weather}/${time}'`);
      await sleep(3500);
      await page.shot(`sky-${weather}-${time}.png`);
    }
  }
  // the automatic path: the sky takes its weather from the widget's report and its light from the real sun
  const auto = await page.evaluate(`(async () => {
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    const sky = () => document.getElementById('wp-sky').dataset.showing;
    const now = new Date();
    // Where on Earth it is solar noon right now, and the far side where it is midnight.
    const noonLon = (12 - (now.getUTCHours() + now.getUTCMinutes() / 60)) * 15;
    const wrap = (lon) => ((lon + 540) % 360) - 180;
    const put = async (label, lon, enabled = true) => {
      const key = '0,' + lon + ',c';
      localStorage.setItem('hometab:weather', JSON.stringify({ key, at: Date.now(), temp: 5, icon: 'cloud', label, hi: 6, lo: 1 }));
      const s = (await chrome.storage.local.get('state')).state;
      s.settings.wallpaper.source = 'live';
      s.settings.wallpaper.sky = { weather: 'auto', time: 'auto', motion: false };
      s.settings.weather = { enabled, place: { name: 'Test', lat: 0, lon }, unit: 'c' };
      s.rev = 'auto-' + Math.random();
      await chrome.storage.local.set({ state: s });
      await wait(500);
      return sky();
    };
    const out = {};
    out.snowNoon = await put('Snow showers', wrap(noonLon));
    out.stormNoon = await put('Thunderstorm', wrap(noonLon));
    out.drizzleMidnight = await put('Light rain', wrap(noonLon + 180));
    out.fogDusk = await put('Fog', wrap(noonLon + 90));
    out.partly = await put('Partly cloudy', wrap(noonLon));
    out.weatherOff = await put('Thunderstorm', wrap(noonLon), false);
    return out;
  })()`);
  const part = (v) => [String(v).split('@')[0], Number(String(v).split('@')[1])];
  check(
    'left on automatic, the sky follows the weather report',
    part(auto.snowNoon)[0] === 'snow' && part(auto.stormNoon)[0] === 'storm' && part(auto.drizzleMidnight)[0] === 'drizzle' && part(auto.fogDusk)[0] === 'fog' && part(auto.partly)[0] === 'partly' && part(auto.weatherOff)[0] === 'clear',
    auto,
  );
  check(
    'and its light follows the real sun: high at local noon, far below at midnight, on the horizon a quarter-turn away',
    part(auto.snowNoon)[1] > 0.85 && part(auto.drizzleMidnight)[1] < -0.85 && Math.abs(part(auto.fogDusk)[1]) < 0.1,
    auto,
  );
  await setSky({ weather: 'auto', time: 'auto', motion: false });
  await sleep(300);

  // settings reopen on the section last used; greeting; two-line names
  const tidy = await page.evaluate(`(async () => {
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    const toggle = (label) => __row(label).querySelector('input');
    const out = { sections: [...__settings('clock').querySelectorAll('.tabs [role=tab]')].map(b => b.textContent).join() };
    toggle('Greet me').click();
    await wait(100);
    const name = document.querySelector('.drawer .name-box');
    name.value = 'Tester'; name.dispatchEvent(new Event('input', { bubbles: true }));
    out.greet = document.querySelector('#clock .greet')?.textContent;
    __settings('icons');
    toggle('Let long names take two lines').click();
    out.wrap = getComputedStyle(document.querySelector('#grid .tile-label')).whiteSpace;
    toggle('Show names').click();
    out.namesOff = !__row('Name size');
    toggle('Show names').click();
    toggle('Let long names take two lines').click();
    out.keys = __settings('keys').querySelectorAll('dt').length;
    out.aside = document.body.classList.contains('aside-right');
    __esc();
    out.back = !document.body.classList.contains('aside-right');
    document.querySelector('[aria-label=Settings]').click();
    out.reopened = document.querySelector('.drawer .tabs .on').dataset.id;
    __settings('clock');
    toggle('Greet me').click();
    __settings('look');
    __esc();
    document.querySelector('[aria-label=Notes]').click();
    out.tools = [...document.querySelectorAll('.drawer .tabs [role=tab]')].map(b => b.textContent).join();
    __esc();
    return out;
  })()`);
  check(
    'Settings reopens on the section last used; greeting and two-line names work; rows that depend on a switch come and go',
    tidy.sections === 'Look,Icons,Wallpaper,Clock,Weather,Search,Page,Privacy,Keyboard,Backup' && /^Good (night|morning|afternoon|evening), Tester$/.test(tidy.greet ?? '') && tidy.wrap === 'normal' && tidy.namesOff && tidy.keys >= 8 && tidy.aside && tidy.back && tidy.reopened === 'keys' && tidy.tools === 'To-do,Notes',
    tidy,
  );

  // the recent strip folds down to a small button and back, and scrolls when it is long
  const strip = await page.evaluate(`(async () => {
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    await wait(300);
    const list = document.querySelector('#recent .recent .list');
    const out = { before: !!list, scrolls: !!list && getComputedStyle(list).overflowY === 'auto' && parseFloat(getComputedStyle(list).maxHeight) > 100 };
    document.querySelector('#recent .more.fold').click();
    await wait(300);
    out.mini = !!document.querySelector('#recent .recent-mini') && !document.querySelector('#recent .recent');
    out.stored = (await (await wait(300), chrome.storage.local.get('state'))).state.settings.recentMin;
    document.querySelector('#recent .recent-mini').click();
    await wait(400);
    out.back = !!document.querySelector('#recent .recent');
    return out;
  })()`);
  check('the recent strip scrolls, shrinks to a button and comes back', strip.before && strip.scrolls && strip.mini && strip.stored === true && strip.back, strip);
  // Optional: HOMETAB_STORE_SHOTS=1 dresses the page as a person might have it (real, well-known
  // sites, their icons fetched live) and saves 1280x800 pictures of each main surface.
  if (process.env.HOMETAB_STORE_SHOTS) {
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
    const link = (title, url) => ({ id: 'd-' + title, kind: 'link', title, url, icon: { mode: 'auto' } });
    const tiles = [
      link('YouTube', 'https://www.youtube.com/'), link('GitHub', 'https://github.com/'), link('Wikipedia', 'https://www.wikipedia.org/'),
      link('Reddit', 'https://www.reddit.com/'), link('Spotify', 'https://open.spotify.com/'), link('Maps', 'https://www.openstreetmap.org/'),
      link('Proton Mail', 'https://mail.proton.me/'), link('Figma', 'https://www.figma.com/'), link('Notion', 'https://www.notion.so/'),
      link('Twitch', 'https://www.twitch.tv/'), link('Hacker News', 'https://news.ycombinator.com/'),
      { id: 'd-folder', kind: 'folder', title: 'Reading', children: [link('BBC', 'https://www.bbc.com/'), link('The Verge', 'https://www.theverge.com/'), link('Ars Technica', 'https://arstechnica.com/'), link('NPR', 'https://www.npr.org/')] },
    ];
    const dress = (patch) =>
      page.evaluate(`(async () => {
        const s = (await chrome.storage.local.get('state')).state;
        const p = ${JSON.stringify(patch)};
        if (p.tiles) s.pages = [{ id: 'p1', tiles: p.tiles }, { id: 'p2', tiles: [] }];
        if (p.todos) s.todos = p.todos;
        if (p.notes) s.notes = p.notes;
        Object.assign(s.settings.grid, p.grid ?? {});
        Object.assign(s.settings.look, p.look ?? {});
        Object.assign(s.settings.clock, p.clock ?? {});
        Object.assign(s.settings.wallpaper, p.wallpaper ?? {});
        s.settings.recentMin = p.recentMin ?? s.settings.recentMin;
        s.rev = 'dress-' + Math.random();
        await chrome.storage.local.set({ state: s });
      })()`);
    await dress({
      tiles,
      todos: [{ id: 't1', text: 'Book the dentist', done: false }, { id: 't2', text: 'Reply to Sam about Friday', done: false }, { id: 't3', text: 'Renew passport', done: true }],
      notes: 'Ideas for the weekend\n- farmers market\n- fix the bike',
      grid: { sharp: true, shape: 'rounded', plate: 'glass', tint: true, wrap: false },
      look: { accent: '#8ab4ff', quiet: false },
      clock: { font: 'sans', size: 100, greeting: false, seconds: false },
      wallpaper: { source: 'live', sky: { weather: 'partly', time: 'dusk', motion: true } },
      recentMin: true,
    });
    await until(`chrome.storage.local.get('icons').then(r => Object.keys(r.icons?.icons ?? {}).length + Object.keys(r.icons?.retry ?? {}).length >= 14)`, 45000);
    report.storeIcons = await page.evaluate(`chrome.storage.local.get('icons').then(r => ({ got: Object.keys(r.icons.icons).length, none: Object.keys(r.icons.retry) }))`);
    await sleep(4000);
    await page.shot('store-1-dusk.png');
    await page.evaluate(`document.querySelector('#grid .tile[data-id=d-folder]').click()`);
    await sleep(700);
    await page.shot('store-2-folder.png');
    await page.evaluate(`__esc(); __settings('look'); true`);
    await sleep(900);
    await page.shot('store-3-settings.png');
    await page.evaluate(`__settings('wallpaper'); true`);
    await sleep(900);
    await page.shot('store-6-backdrops.png');
    await page.evaluate(`__esc(); document.querySelector('[aria-label="Tabs, bookmarks and history"]').click(); document.querySelector('.drawer .tabs [data-id=history]').click()`);
    await sleep(900);
    await page.shot('store-4-library.png');
    await page.evaluate(`__esc(); document.querySelector('[aria-label^="To-do"]').click()`);
    await sleep(700);
    await page.shot('store-5-todo.png');
    await page.evaluate(`__esc(); const i = document.getElementById('search-input'); i.focus(); i.value = 'wiki'; i.dispatchEvent(new Event('input', { bubbles: true })); true`);
    await sleep(900);
    await page.shot('store-8-search.png');
    await page.evaluate(`(() => { const i = document.getElementById('search-input'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); i.blur(); })()`);
    await dress({ wallpaper: { source: 'live', sky: { weather: 'clear', time: 'day', motion: true } }, grid: { shape: 'circle', plate: 'solid' }, clock: { font: 'round' }, look: { accent: '#7ee0c3' }, recentMin: false });
    await sleep(4500);
    await page.shot('store-9-day-bubbles.png');
    await dress({ wallpaper: { source: 'live', sky: { weather: 'snow', time: 'night', motion: true } }, grid: { shape: 'rounded', plate: 'none' }, clock: { font: 'thin' }, look: { accent: '#ffffff' }, recentMin: true });
    await sleep(4500);
    await page.shot('store-10-night-minimal.png');
    await dress({ wallpaper: { source: 'scene', scene: 'aurora', dim: 5, blur: 0 }, grid: { shape: 'squircle', plate: 'glass', tint: false }, clock: { font: 'thin' }, look: { accent: '#7ee0c3' }, recentMin: true });
    await sleep(3000);
    await page.shot('store-7-aurora.png');
    await page.send('Emulation.clearDeviceMetricsOverride');
  }
  // an update is announced once, with what changed
  const news = await page.evaluate(`(async () => {
    localStorage.setItem('hometab:version', '0.0.1');
    const f = document.createElement('iframe'); f.src = location.href; f.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0;z-index:99';
    document.body.append(f);
    await new Promise(r => f.addEventListener('load', r));
    await new Promise(r => setTimeout(r, 1200));
    const d = f.contentDocument;
    const out = { toast: d.querySelector('.toast')?.textContent ?? '', welcome: !!d.querySelector('.drawer.steps') };
    d.querySelector('.toast button')?.click();
    out.items = d.querySelectorAll('.welcome-modal li').length;
    f.remove();
    return out;
  })()`);
  check("after an update, a note offers what's new (and no welcome)", /updated to/.test(news.toast) && !news.welcome && news.items >= 1, news);
  // a damaged backup or saved state still starts: settings of the wrong kind fall back to their defaults
  const damaged = await page.evaluate(`(async () => {
    const { state } = await chrome.storage.local.get('state');
    state.rev = 'damaged';
    state.settings.wallpaper = { source: 'live', sky: null, blur: 'lots' };
    state.settings.grid = { columns: 'many', iconSize: 9999, shape: 'star' };
    state.settings.weather = { enabled: true, place: 'London' };
    await chrome.storage.local.set({ state });
    const f = document.createElement('iframe'); f.src = location.href; f.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0;z-index:99';
    document.body.append(f);
    await new Promise(r => f.addEventListener('load', r));
    await new Promise(r => setTimeout(r, 1200));
    const d = f.contentDocument;
    const root = d.documentElement.style;
    const out = { tiles: d.querySelectorAll('#grid .tile[data-id]').length, cols: root.getPropertyValue('--cols'), icon: root.getPropertyValue('--icon'), shape: d.body.dataset.shape, search: !!d.getElementById('search-input') };
    f.remove();
    return out;
  })()`);
  check('damaged settings fall back to defaults and the page still starts', damaged.tiles > 0 && damaged.cols === '6' && damaged.icon === '96px' && damaged.shape === 'rounded' && damaged.search, damaged);
  check('no page errors', !(report.pageErrors ?? []).length, report.pageErrors);
  check('profile stayed signed out', !signedIn());
} catch (err) {
  if (err?.message !== 'BARE_DONE') report.failed = String(err?.stack ?? err);
} finally {
  edge.kill();
  server.close();
  await sleep(1000);
  try {
    rmSync(profile, { recursive: true, force: true });
    rmSync(ext, { recursive: true, force: true });
  } catch {
    report.cleanup = 'profile folder still locked; left in scratchpad';
  }
}
console.log(checks.join('\n'));
console.log(JSON.stringify(report, null, 1));
// A failed check or a crash must fail the command, not only print a line among fifty passes.
if (report.failed || checks.some((c) => c.startsWith('FAIL'))) process.exitCode = 1;
