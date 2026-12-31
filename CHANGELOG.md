# Changelog

Newest first. Versions are the extension's manifest version. Before 1.0.0 everything was pre-release.

## 1.0.0 (2026-12-31)
- **The first stable release.** The page works as it did in 0.17.1.
- **The code is open**, under the MIT licence: https://github.com/Fozikio/limen-tab
- The short description in the store says what stays on your computer (shortcuts and notes). It said "everything", but
  the weather, sharper icons and your searches do go online once you use them.
- Built with a newer esbuild (0.25), which closes an advisory in the build tool. Nothing of it is in the extension.

## 0.17.1 (2026-11-30)
- **On a phone, Limen Tab opens by itself right after it is installed**, so the welcome is the first thing seen.
  Before, nothing showed it: the + button kept Edge's own page until open tabs were allowed.
- **The live scenes are rebuilt.** Aurora hangs over a lake with firs on the far shore and its own reflection.
  Above the clouds is lit from the sun's side, so the cloud has form. Rain on glass has out-of-focus street lights,
  drops of every size that each hold the view upside down, and a faint mist. Paper and light is sun through a
  six-pane window with leaves moving in it. Bokeh has depth: near lights soft, far ones crisp. Grid horizon has a
  far range and a light that runs out along the floor, and its far corners no longer shimmer. Deep space has dark
  lanes and a few near stars.
- **Stars are round and scattered.** They were single pixels, and repeated in a visible grid.
- **Rain in the live sky is drawn as solid streaks.** They were thinner than a pixel of the picture, so a leaning
  streak showed as a row of dashes.
- **Sharper backdrops**: the live scenes are drawn up to 1920 across (was 1440), and both they and the sky count the
  screen's own pixels, so a phone is no longer drawn at a third of its size and stretched.
- A screen that only gives thirty frames a second (a phone saving power) is no longer taken for a slow one and given a smaller picture.
- The welcome's last step says, on a phone, that the + button needs Allow; Settings → Page says the same under the switch.

## 0.17.0 (2026-11-30)
- **Seven more live backdrops**, each a small shader drawn slowly behind the page: Aurora, Above the clouds (which
  follows the time of day), Deep space, Bokeh, Grid horizon, Paper and light, Rain on glass.
- **The colour backdrops drift**: the six colour ones and "Your colour" move slowly unless "Let the colours drift" is
  turned off in Settings → Wallpaper.
- The backdrop picker is in three groups: Live, Colour, Your pictures.
- **Ten styles**: Bubbles, Paper and Terminal get a scene of their own (bokeh, paper, the grid), and Dusk, Aurora,
  Cosmos, Cloudline and Rainy are new.
- A live scene stands still when Move is off or the system asks for less motion, and draws fewer pixels on a device it slows down.

## 0.16.0 (2026-11-30)
- **The live sky is the backdrop a new page starts with.**
- **The welcome is three short steps in a panel at the side** (Look, Backdrop and weather, Your browser), with the page
  in view beside it so each pick shows at once. The second step offers every backdrop, not a choice of two.
- **A place for the weather can be picked where it is needed**: in the welcome, in Settings → Wallpaper under the live
  sky, and in Settings → Weather. "Use my location" asks the browser where you are (it asks you first) and rounds the
  answer to about a kilometre; a city can still be typed. Picking a place turns the weather on.
- **Styles are whole looks**: each also sets the backdrop and how much it is blurred and darkened. Glass, Minimal and
  Bubbles keep the live sky; Paper and Terminal bring a backdrop in their own colour. The cards are drawn on their backdrop.

## 0.15.0 (2026-11-30)
- **Settings is a panel of its own, wider, with its sections down the side**: Look, Icons, Wallpaper, Clock, Weather,
  Search, Page, Privacy, Keyboard, Backup. One section shows at a time in place of eleven folding ones in a single
  long scroll, and it reopens on the section last used. On a narrow window or a phone the sections are a row across the top.
- While Settings is open the page moves over and re-centres in the room left, so a change shows as it is made. (A grid
  with many columns wraps to fewer while the panel is open.)
- Settings that belong together are boxed together, and an explanation sits under the setting it explains. What is on
  the page (search box, recent pages, corner buttons) is one section, Page; Look is the styles and the accent colour.
- To-do and Notes keep the narrow panel, now without a Settings tab.
- Turning Show names off hides the two settings that only matter with names on, at once.

## 0.14.2 (2026-11-28)
- The live sky takes more from the place, once one is set: the sun's real compass bearing as well as its height, and
  which way the picture faces. South of the equator it looks north, so the sun crosses right to left, the wind's
  direction turns round and the moon's lit side swaps. The place is used for this even while the weather is hidden.
- On an upright phone the horizon sits lower, clouds are smaller so more than one fits across, and the sun and moon
  are drawn smaller. Turning the phone or resizing the window redraws the sky, including a still one.
- On a device the sky slows down, it draws fewer pixels by itself until the screen keeps up.

## 0.14.1 (2026-11-28)
- Lightning lights one part of the cloud deck, softly and less often. Watching the sky move in Edge showed the old
  flash jumping the whole screen's brightness by about a quarter in a single frame.

## 0.14.0 (2026-11-28)
- **Live sky, redrawn to look like the sky outside.** A low hazy horizon the sun rises from and sets behind; air that is
  deep overhead and pale at the horizon; dawn and dusk that burn orange under the sun and turn rose away from it;
  clouds seen in perspective, lit on the side facing the sun; the moon in its real phase; more stars and a band of the galaxy.
- The automatic sky uses what the forecast measured, not only its one word: the real cloud cover, how hard it is
  raining or snowing, and the wind's speed and direction for the drift of the clouds.
- The sky redraws twenty times a second instead of thirty unless rain or snow is falling.

## 0.13.1 (2026-11-28)
- A bookmark that is a browser screen or a script can no longer be added as a shortcut (it used to vanish on the next tab).
- A damaged backup can no longer stop the page starting: settings of the wrong kind fall back to their defaults.
- Turning Sharper icons off gives the site-access permission back. Browser access can be taken back when only part of it was allowed.
- `npm run pack` leaves the manifest `key` out of the store zip. `npm run test:e2e` fails when a check fails.

## 0.13.0 (2026-11-28)
- Renamed to **Limen Tab** (limen: Latin for threshold), part of Fozikio.
- A logo that is a mark rather than a picture: a page with a tab on its corner, which is also the letter L.

## 0.12.0 (2026-11-28)
- Renamed from Home Tab to Atrium, with a first icon. Both replaced in 0.13.

## 0.11.0 (2026-11-28)
- A fresh install is granted nothing from the browser. Bookmarks, history, closed tabs, open tabs and top sites
  are asked for from the welcome, a panel, the Recent pill or Settings, and can be given back.

## 0.10.0 (2026-11-28)
- First-run welcome; a "what's new" note after an update.
- Styles shown as small pictures of themselves.
- `npm run pack`, a store listing draft, a privacy policy draft and store screenshots.
- Fixes from a UI audit: the add dialog's preview, icons in list rows, the Add tile inside a folder.

## 0.9.0 (2026-11-28)
- The recent strip scrolls through the full list and shrinks to a small button.
- Settings sections fold away and remember it; a Keyboard section.
- Optional greeting; tile names can take two lines.

## 0.8.0 (2026-11-28)
- **Live sky**: a backdrop drawn by one WebGL shader that follows the sun's real position and the weather.

## 0.7.0 – 0.7.1 (2026-11-28)
- Weather chip opens the next five days. Sums in the search box. To-do tasks edited in place.
- A site that refuses icon requests is retried once, then daily.

## 0.6.0 – 0.6.1 (2026-11-28)
- One-click styles, search engines of your own, a backdrop in your own colour, adding shortcuts inside a folder.
- Fixed sharper icons being refused as cross-site right after access was granted.

## 0.5.0 (2026-11-28)
- **Sharper icons** (opt-in): each shortcut's own large icon, fetched without cookies.
- Icon shapes and plates, text and emoji icons, accent colour, clock size and style.

## 0.4.0 (2026-11-28)
- The whole page works from the keyboard. More tile actions. No duplicate shortcuts. Shorter tile names.

## 0.3.0 (2026-11-27)
- "Jump back in" and recently closed strip; switch to an open tab from search.
- Takes over the + button on Edge for Android.

## 0.2.0 (2026-11-27)
- Runs on Edge for Android, with touch dragging and a phone layout.

## 0.1.0 (2026-11-27)
- First build: icon grid with pages and folders, search, wallpapers, clock, weather, to-do, notes, and a panel for
  bookmarks, history and closed tabs.
