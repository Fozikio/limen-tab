export type IconSpec = { mode: 'auto' } | { mode: 'letter'; color: string; text?: string } | { mode: 'image'; data: string };

export interface LinkTile {
  id: string;
  kind: 'link';
  title: string;
  url: string;
  icon: IconSpec;
}

export interface FolderTile {
  id: string;
  kind: 'folder';
  title: string;
  children: LinkTile[];
}

export type Tile = LinkTile | FolderTile;

export interface Page {
  id: string;
  tiles: Tile[];
}

export interface Todo {
  id: string;
  text: string;
  done: boolean;
}

export interface Place {
  name: string;
  lat: number;
  lon: number;
}

export type Rotate = 'never' | 'tab' | 'hour' | 'day';

export interface CustomEngine {
  id: string;
  name: string;
  /** `%s` is replaced by the query. */
  url: string;
  bang?: string;
}

export interface Settings {
  engine: string;
  /** Search engines the user added themselves. */
  customEngines: CustomEngine[];
  suggestions: boolean;
  /** Phones only: swap Edge's built-in + page for Limen Tab (see background.ts). */
  takeOverNewTab: boolean;
  /** Show the recent-tabs strip under the grid. */
  recentTabs: boolean;
  /** The strip is folded down to a small button. */
  recentMin: boolean;
  grid: {
    columns: number;
    iconSize: number;
    labels: boolean;
    newTab: boolean;
    tint: boolean;
    shape: 'rounded' | 'squircle' | 'circle' | 'square';
    /** What sits behind a site's icon. */
    plate: 'glass' | 'solid' | 'none';
    labelSize: number;
    /** Long names wrap onto a second line instead of being cut short. */
    wrap: boolean;
    gap: number;
    /** Fetch each site's own large icon (see icons.ts). */
    sharp: boolean;
  };
  look: { accent: string; searchBox: boolean; quiet: boolean };
  clock: { show: boolean; hour12: boolean; seconds: boolean; date: boolean; size: number; font: string; greeting: boolean; name: string };
  weather: { enabled: boolean; place: Place | null; unit: 'c' | 'f' };
  wallpaper: {
    source: 'gradient' | 'images' | 'live' | 'scene';
    /** Which live scene (scenes.ts), when the source is 'scene'. */
    scene: string;
    /** The colour backdrops move slowly instead of standing still. */
    drift: boolean;
    /** The live sky: 'auto' follows the real weather and clock; anything else pins it. */
    sky: { weather: string; time: string; motion: boolean };
    gradient: string;
    /** The colour behind the "custom" gradient. */
    color: string;
    rotate: Rotate;
    blur: number;
    dim: number;
    currentId: string | null;
    lastRotated: number;
  };
}

export interface State {
  version: 1;
  rev: string;
  pages: Page[];
  todos: Todo[];
  notes: string;
  settings: Settings;
}
