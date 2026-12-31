// The first thing a new person sees, and the note an existing one gets after an update.
import { h } from './dom';
import { backdropPicker, styleCards } from './drawers';
import { placePicker } from './place';
import { ALL_ACCESS, appVersion, askAccess, hasAccess, isAndroid } from './platform';
import { seedFromBrowser } from './seed';
import { getState } from './store';
import { openDrawer, openModal, toast } from './ui';

const SEEN_VERSION = 'hometab:version';

/** What changed lately, newest first. Shown from the "updated" note. */
const NEWS: string[] = [
  'Seven more live backdrops (aurora, above the clouds, deep space, bokeh, a grid horizon, paper and light, rain on glass), and the colour backdrops now drift.',
  'Ten styles to pick from, each with a backdrop of its own.',
  'The live sky is the backdrop a new page starts with, and it can follow the weather where you are: Settings, Wallpaper.',
  'Settings has room: a wide panel with its sections down the side, and the page moves over so you can watch a change land.',
  'The live sky is redrawn: a horizon, clouds with depth, the moon in its real phase, and the real cloud cover and wind.',
  'A name of its own: Home Tab is now Limen Tab, part of Fozikio, with a new logo.',
  'It no longer needs to read your browser until you allow it (Settings, Privacy).',
  'Sharper icons and icon shapes.',
  'The recent strip scrolls and shrinks to a button.',
  'A Keyboard section in Settings lists every shortcut.',
];

const step = (...parts: Array<HTMLElement | false | null>): HTMLElement => h('div', { class: 'welcome' }, ...parts);
const lead = (text: string): HTMLElement => h('p', { class: 'welcome-lead' }, text);
const small = (text: string): HTMLElement => h('p', { class: 'set-note' }, text);

/** Step one: a whole look. The page beside the panel changes as each is tried. */
function lookStep(host: HTMLElement): void {
  host.append(
    step(
      lead('A calm place to start from. Your shortcuts, notes and settings stay on this computer.'),
      h('p', { class: 'welcome-by' }, 'Part of Fozikio.'),
      h('h3', null, 'Pick a look'),
      styleCards(),
      small('Try them: the page beside this changes as you pick. Everything a look sets can be changed on its own later.'),
    ),
  );
}

/** Step two: the backdrop, and the place whose weather the live sky follows. */
function skyStep(host: HTMLElement): void {
  const draw = (): void => {
    const s = getState().settings;
    const place = s.weather.place;
    host.replaceChildren(
      step(
        h('h3', null, 'Pick a backdrop'),
        backdropPicker(draw),
        small('Live sky is drawn as you watch: the time of day, the moon in its real phase, and the weather. The + adds pictures of your own.'),
        h('h3', null, 'Where are you?'),
        place ? h('p', { class: 'welcome-ok' }, `Weather for ${place.name}`) : null,
        place ? h('details', { class: 'set-more' }, h('summary', null, 'Change the place'), placePicker(draw)) : placePicker(draw),
        small(
          'A place puts the weather at the top of the page, and the live sky follows it. It is sent to open-meteo.com for the forecast and nowhere else. Leave it and the sky stays clear, at your local time.',
        ),
      ),
    );
  };
  draw();
}

/** Step three: the browser's own lists, offered and never assumed; then a few things worth knowing. */
function browserStep(host: HTMLElement): void {
  const tip = (text: string): HTMLElement => h('li', null, text);
  const browser = h('div', { class: 'welcome-browser' });
  const drawBrowser = (allowed: boolean): void => {
    browser.replaceChildren(
      h('h3', null, 'Your browser'),
      small(
        allowed
          ? 'Limen Tab can show your open tabs, bookmarks and history. It reads them only to show them here.'
          : 'Limen Tab can show your open tabs, bookmarks and history here, and start you off with the sites you visit most. It reads them only to show them to you; nothing is sent anywhere. You can change this later in Settings.',
      ),
      // Native replaceChildren would print a `false`, so this is spread in or left out.
      ...(!allowed && isAndroid ? [h('p', { class: 'welcome-need' }, 'On a phone, the + button opens Limen Tab only after you allow this.')] : []),
      allowed
        ? h('p', { class: 'welcome-ok' }, 'Allowed')
        : h(
            'div',
            { class: 'btn-row' },
            h(
              'button',
              {
                type: 'button',
                class: 'btn',
                onclick: () =>
                  void askAccess(...ALL_ACCESS).then((ok) => {
                    if (!ok) return;
                    drawBrowser(true);
                    void seedFromBrowser();
                  }),
              },
              'Allow',
            ),
          ),
    );
  };
  void hasAccess(...ALL_ACCESS).then(drawBrowser);
  host.append(
    step(
      browser,
      h('h3', null, 'Good to know'),
      h(
        'ul',
        { class: 'welcome-tips' },
        tip('Right-click a shortcut, or the empty page, to change it.'),
        tip('Drag a link onto the page to add it. Drag a picture on to make it the wallpaper.'),
        tip('The sliders, top right, hold everything else.'),
      ),
    ),
  );
}

/** Three short steps in a panel at the side, so the page being set up is in view the whole time. */
export function showWelcome(): void {
  openDrawer(
    'right',
    [
      { id: 'look', label: 'Look', render: lookStep },
      { id: 'sky', label: 'Backdrop and weather', render: skyStep },
      { id: 'browser', label: 'Your browser', render: browserStep },
    ],
    'look',
    { title: 'Welcome to Limen Tab', key: 'welcome', steps: { done: 'Start' } },
  );
}

function showNews(): void {
  openModal("What's new", h('ul', { class: 'welcome-tips' }, ...NEWS.map((n) => h('li', null, n))), { class: 'welcome-modal' });
}

/** Call once at start-up: greets a new person, or tells a returning one that the page has been updated. */
export function greet(firstRun: boolean): void {
  const version = appVersion();
  let seen: string | null = null;
  try {
    seen = localStorage.getItem(SEEN_VERSION);
    localStorage.setItem(SEEN_VERSION, version);
  } catch {
    // No storage: skip the update note rather than show it on every tab.
    seen = version;
  }
  if (firstRun) showWelcome();
  else if (seen !== version) toast(`Limen Tab was updated to ${version}.`, { label: "What's new", run: showNews });
}
