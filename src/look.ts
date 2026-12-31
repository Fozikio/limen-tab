// The page-wide look: accent colour, icon shape and plate, sizes, clock style.
// Everything here is a CSS variable or a body attribute; styles.css does the rest.
import { on } from './bus';
import { getState } from './store';
import type { Settings } from './types';

export const ACCENTS = ['#8ab4ff', '#7ee0c3', '#b6e35a', '#ffd166', '#ff9e7a', '#ff8fb8', '#c7a6ff', '#ffffff'];

export const CLOCK_FONTS: Record<string, { name: string; family: string; weight: number }> = {
  sans: { name: 'Bold', family: '"Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif', weight: 600 },
  thin: { name: 'Thin', family: '"Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif', weight: 200 },
  serif: { name: 'Serif', family: 'Georgia, "Times New Roman", serif', weight: 400 },
  mono: { name: 'Mono', family: '"Cascadia Mono", Consolas, ui-monospace, monospace', weight: 400 },
  round: { name: 'Rounded', family: '"Arial Rounded MT Bold", "Segoe UI", ui-rounded, sans-serif', weight: 700 },
};

export interface Style {
  name: string;
  shape: Settings['grid']['shape'];
  plate: Settings['grid']['plate'];
  tint: boolean;
  accent: string;
  font: string;
  /** The backdrop that goes with it: the live sky, or a backdrop built around one colour. */
  backdrop: 'live' | { scene: string } | { gradient: string };
  blur: number;
  dim: number;
}

/** One-click looks: each sets the icon shape and plate, the accent and the clock together. */
export const STYLES: Style[] = [
  { name: 'Glass', shape: 'rounded', plate: 'glass', tint: true, accent: '#8ab4ff', font: 'sans', backdrop: 'live', blur: 0, dim: 15 },
  { name: 'Minimal', shape: 'rounded', plate: 'none', tint: false, accent: '#ffffff', font: 'thin', backdrop: 'live', blur: 16, dim: 22 },
  { name: 'Bubbles', shape: 'circle', plate: 'solid', tint: false, accent: '#7ee0c3', font: 'round', backdrop: { scene: 'bokeh' }, blur: 0, dim: 8 },
  { name: 'Paper', shape: 'square', plate: 'solid', tint: false, accent: '#ffd166', font: 'serif', backdrop: { scene: 'paper' }, blur: 0, dim: 10 },
  { name: 'Terminal', shape: 'square', plate: 'glass', tint: false, accent: '#b6e35a', font: 'mono', backdrop: { scene: 'grid' }, blur: 0, dim: 0 },
  { name: 'Dusk', shape: 'squircle', plate: 'glass', tint: true, accent: '#ff8fb8', font: 'sans', backdrop: { gradient: 'dusk' }, blur: 0, dim: 10 },
  { name: 'Aurora', shape: 'squircle', plate: 'glass', tint: false, accent: '#7ee0c3', font: 'thin', backdrop: { scene: 'aurora' }, blur: 0, dim: 5 },
  { name: 'Cosmos', shape: 'circle', plate: 'none', tint: false, accent: '#c7a6ff', font: 'thin', backdrop: { scene: 'space' }, blur: 0, dim: 0 },
  { name: 'Cloudline', shape: 'rounded', plate: 'solid', tint: false, accent: '#8ab4ff', font: 'round', backdrop: { scene: 'clouds' }, blur: 0, dim: 12 },
  { name: 'Rainy', shape: 'rounded', plate: 'glass', tint: true, accent: '#ff9e7a', font: 'sans', backdrop: { scene: 'rain' }, blur: 0, dim: 5 },
];

/** Whether the settings are exactly this style, backdrop and all. */
export function isStyle(s: Settings, style: Style): boolean {
  const w = s.wallpaper;
  const b = style.backdrop;
  const backdrop = b === 'live' ? w.source === 'live' : 'scene' in b ? w.source === 'scene' && w.scene === b.scene : w.source === 'gradient' && w.gradient === b.gradient;
  return s.grid.shape === style.shape && s.grid.plate === style.plate && s.look.accent === style.accent && s.clock.font === style.font && backdrop && w.blur === style.blur && w.dim === style.dim;
}

export function applyStyle(s: Settings, style: Style): void {
  s.grid.shape = style.shape;
  s.grid.plate = style.plate;
  s.grid.tint = style.tint;
  s.look.accent = style.accent;
  s.clock.font = style.font;
  const b = style.backdrop;
  if (b === 'live') s.wallpaper.source = 'live';
  else if ('scene' in b) {
    s.wallpaper.source = 'scene';
    s.wallpaper.scene = b.scene;
  } else {
    s.wallpaper.source = 'gradient';
    s.wallpaper.gradient = b.gradient;
  }
  s.wallpaper.blur = style.blur;
  s.wallpaper.dim = style.dim;
}

/** Dark text on a light accent, light text on a dark one. */
function inkOn(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return '#10131c';
  const n = parseInt(m[1], 16);
  const lum = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.55 ? '#10131c' : '#ffffff';
}

export function applyLook(): void {
  const s = getState().settings;
  const root = document.documentElement.style;
  const accent = /^#[0-9a-f]{6}$/i.test(s.look.accent) ? s.look.accent : ACCENTS[0];
  root.setProperty('--accent', accent);
  root.setProperty('--on-accent', inkOn(accent));
  root.setProperty('--user-gap', s.grid.gap + 'px');
  root.setProperty('--label-size', s.grid.labelSize + 'px');
  const font = CLOCK_FONTS[s.clock.font] ?? CLOCK_FONTS.sans;
  root.setProperty('--clock-scale', String(s.clock.size / 100));
  root.setProperty('--clock-font', font.family);
  root.setProperty('--clock-weight', String(font.weight));
  document.body.dataset.shape = s.grid.shape;
  document.body.dataset.plate = s.grid.plate;
  document.body.classList.toggle('no-search', !s.look.searchBox);
  document.body.classList.toggle('quiet', s.look.quiet);
  document.body.classList.toggle('wrap-names', s.grid.wrap);
}

export function initLook(): void {
  on('look', applyLook);
  on('grid', applyLook);
  on('clock', applyLook);
  applyLook();
}
