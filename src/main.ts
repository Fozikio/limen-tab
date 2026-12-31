import { ALL, emit, on } from './bus';
import { $, h, icon } from './dom';
import { openLibrary, openSettings, openTools } from './drawers';
import { initGrid } from './grid';
import { initIcons } from './icons';
import { initLook } from './look';
import { initRecent } from './recent';
import { focusSearch, initSearch } from './search';
import { initScenes } from './scenes';
import { seed } from './seed';
import { initSky } from './sky';
import { getState, loadState } from './store';
import { hasLayers } from './ui';
import { isTyping } from './util';
import { initWallpaper, paintFirst } from './wallpaper';
import { greet } from './welcome';
import { initWidgets } from './widgets';


function renderTopbar(): void {
  const open = getState().todos.filter((t) => !t.done).length;
  const button = (name: string, label: string, run: () => void, badge = 0): HTMLElement =>
    h(
      'button',
      { type: 'button', class: 'icon-btn', title: label, 'aria-label': label, onclick: run },
      icon(name, 19),
      badge > 0 && h('span', { class: 'badge' }, badge),
    );
  $('top-left').replaceChildren(button('bookmark', 'Tabs, bookmarks and history', () => openLibrary()));
  const weather = document.getElementById('weather') ?? h('div', { id: 'weather' });
  $('top-right').replaceChildren(
    weather,
    button('check', open ? `To-do (${open} open)` : 'To-do', () => openTools('todo'), open),
    button('note', 'Notes', () => openTools('notes')),
    button('sliders', 'Settings', () => openSettings()),
  );
}

async function boot(): Promise<void> {
  const [firstRun] = await Promise.all([loadState(() => emit(...ALL)), initIcons()]);
  if (firstRun) await seed();
  on('todos', renderTopbar);
  renderTopbar();
  // Each part starts on its own: if one cannot, the rest of the page (and Settings) still comes up.
  for (const start of [initLook, initSky, initScenes, initWallpaper, initSearch, initWidgets, initGrid, initRecent, () => greet(firstRun)]) {
    try {
      start();
    } catch (err) {
      console.error(err);
    }
  }
  document.addEventListener('keydown', (e) => {
    // Start typing anywhere and it lands in the search box.
    if (hasLayers() || isTyping(e.target) || e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.key.length === 1 && e.key !== ' ') focusSearch();
  });
}

paintFirst();
void boot();
