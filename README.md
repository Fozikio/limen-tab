# Limen Tab

A new tab page with a live sky, for Microsoft Edge. Made by [idapixl](https://github.com/idapixl), part of
[Fozikio](https://fozikio.com/limen-tab/).

**[Get it from Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/nphffkjfejcjooiilglmgblbnabfcbce)** (free)

![Limen Tab at dusk: a clock, a search box and shortcuts over an orange sky](docs/dusk.png)

- The sky follows the hour. Turn the weather on and it clouds over, rains and snows with it.
- Seven more live backdrops, plain colours, or your own photos. Ten one-click styles.
- Shortcuts in pages and folders. Search with any engine. Weather, a to-do list and notes.
- Open tabs, bookmarks, history and closed tabs in a side panel, if you allow them.

## Privacy

Your shortcuts, notes, tasks and settings stay on your device. There is no account, no server and no tracking. It goes online for
things you turn on or start yourself: the weather forecast, sharper site icons, and your searches.
[The full policy](https://idapixl.github.io/limen-tab-privacy/).

## Build it

Needs Node 22.

```
npm install
npm run build
```

Then open `edge://extensions`, turn on Developer mode, choose **Load unpacked** and pick `dist`.

| | |
|---|---|
| `npm run test:e2e` | after a build, tests the extension in a throwaway Edge with every permission granted |
| `HOMETAB_BARE=1 npm run test:e2e` | the same as a fresh install, with nothing granted |
| `node test/scenes.mjs <folder>` | shows the live backdrops alone, for working on them |
| `npm run pack` | makes the zip a store takes |

## The code

TypeScript, no framework and no runtime dependencies, bundled with esbuild. Saved data uses `hometab:` keys, from the page's first
name. Changing them would lose people's shortcuts.

| File | What it does |
|---|---|
| `src/main.ts` | start-up and the top bar |
| `src/sky.ts` | the live sky, in one WebGL shader |
| `src/scenes.ts` | the other live backdrops, one shader each |
| `src/grid.ts` | shortcuts, pages, folders, drag and drop |
| `src/search.ts`, `src/suggest.ts` | the search box and its local suggestions |
| `src/drawers.ts` | the side panels and settings |
| `src/platform.ts` | nearly every browser call, with stand-ins for a plain page |
| `src/store.ts` | saved state, checks on it, and keeping tabs in step |
| `src/background.ts` | on Edge for Android, opens Limen Tab from the + button |

## This repository

The code is published here one release at a time, so each commit is a version. Bug reports and ideas are welcome as issues.

[MIT licence](LICENSE)
