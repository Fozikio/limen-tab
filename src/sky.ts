// The live sky: a backdrop drawn by the graphics card that follows the real sky. The colours come
// from where the sun is right now (dawn, day, dusk, night, with stars and a moon in its real phase),
// and the weather adds clouds, fog, rain, snow and lightning. It is one shader on a single
// rectangle, with no library behind it, so a new tab still opens at once.
import { on } from './bus';
import { $ } from './dom';
import { getState } from './store';
import type { Place } from './types';

export interface SkyMix {
  cloud: number;
  rain: number;
  snow: number;
  fog: number;
  storm: number;
}

export const SKIES: Record<string, { name: string; mix: SkyMix }> = {
  clear: { name: 'Clear', mix: { cloud: 0.06, rain: 0, snow: 0, fog: 0, storm: 0 } },
  partly: { name: 'Partly cloudy', mix: { cloud: 0.42, rain: 0, snow: 0, fog: 0, storm: 0 } },
  cloudy: { name: 'Cloudy', mix: { cloud: 0.88, rain: 0, snow: 0, fog: 0.08, storm: 0 } },
  fog: { name: 'Fog', mix: { cloud: 0.5, rain: 0, snow: 0, fog: 0.95, storm: 0 } },
  drizzle: { name: 'Light rain', mix: { cloud: 0.78, rain: 0.35, snow: 0, fog: 0.15, storm: 0 } },
  rain: { name: 'Rain', mix: { cloud: 0.92, rain: 0.8, snow: 0, fog: 0.2, storm: 0 } },
  snow: { name: 'Snow', mix: { cloud: 0.85, rain: 0, snow: 0.8, fog: 0.25, storm: 0 } },
  storm: { name: 'Thunderstorm', mix: { cloud: 1, rain: 1, snow: 0, fog: 0.15, storm: 1 } },
};

export const SKY_TIMES: Record<string, string> = { dawn: 'Dawn', day: 'Midday', dusk: 'Dusk', night: 'Night' };

/** What the forecast measured, beyond its one word for the weather. Any part may be missing. */
export interface SkyDetail {
  /** How much of the sky is covered, 0 to 1. */
  cloud?: number;
  /** Wind speed in metres a second, and the compass bearing it blows from. */
  wind?: number;
  windFrom?: number;
  /** Rain or snow falling, in millimetres an hour. */
  rain?: number;
}

const known = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const unit = (v: number): number => Math.min(1, Math.max(0, v));

/** One of the named skies, adjusted by what was measured: how much cloud there really is, how hard it is raining. */
function mixFor(kind: string, d: SkyDetail | null): SkyMix {
  const m = { ...SKIES[kind].mix };
  if (!d) return m;
  const wet = m.rain > 0 || m.snow > 0 || m.storm > 0;
  if (known(d.cloud) && kind !== 'fog') {
    const real = 0.04 + 0.92 * unit(d.cloud);
    // Rain needs a cloud to fall from, whatever the cover figure says.
    m.cloud = wet ? Math.max(m.cloud * 0.85, real) : real;
  }
  if (known(d.rain) && d.rain > 0) {
    if (m.rain > 0 && m.storm === 0) m.rain = unit(0.3 + d.rain / 5);
    if (m.snow > 0) m.snow = unit(0.35 + d.rain / 2.5);
  }
  return m;
}

/**
 * How fast and which way the clouds drift. The picture looks towards the equator, where the sun is.
 * North of it that is south, with east on the left: a west wind carries clouds right to left and a
 * south wind brings them up from the horizon. South of the equator the view is north and both turn
 * round. With no measurement, a light westerly.
 */
function windFor(d: SkyDetail | null, south: boolean): [number, number] {
  const speed = d && known(d.wind) ? Math.min(14, Math.max(0, d.wind)) : 3;
  const from = ((d && known(d.windFrom) ? d.windFrom : 270) * Math.PI) / 180;
  const pace = (0.006 + speed * 0.0027) * (south ? -1 : 1);
  return [-Math.sin(from) * pace, -Math.cos(from) * pace * 0.5];
}

/** Which sky a weather report's wording calls for. */
function skyFor(label: string): string {
  const l = label.toLowerCase();
  if (l.includes('thunder')) return 'storm';
  if (l.includes('snow') || l.includes('sleet')) return 'snow';
  if (l.includes('drizzle') || l.includes('light rain')) return 'drizzle';
  if (l.includes('rain') || l.includes('shower')) return 'rain';
  if (l.includes('fog')) return 'fog';
  if (l.includes('partly')) return 'partly';
  if (l.includes('cloud')) return 'cloudy';
  return 'clear';
}

// ---------- where the sun is ----------

interface Sun {
  /** Sine of the sun's height: 1 overhead, 0 on the horizon, negative at night. */
  height: number;
  /** Where the sun (or, at night, the moon) sits on screen, 0..1 from the bottom-left. */
  x: number;
  y: number;
}

/**
 * How far up the screen the horizon lies. An upright phone is a tall strip of sky, where the same
 * share of the height would be a thick band of land, so there it sits lower.
 */
let horizon = 0.1;
let tall = false;

/** The sun (or moon) for a time of day pinned in Settings. `y` for dawn and dusk is measured from the horizon. */
const FIXED: Record<string, Sun> = {
  dawn: { height: 0.03, x: 0.22, y: 0.035 },
  day: { height: 0.85, x: 0.64, y: 0.82 },
  dusk: { height: 0.03, x: 0.78, y: 0.035 },
  night: { height: -0.6, x: 0.72, y: 0.76 },
};

function pinnedSun(time: string, south: boolean): Sun | null {
  const f = FIXED[time];
  if (!f) return null;
  let { x, y } = f;
  if (f.height > -0.08 && f.height < 0.2) y += horizon;
  // On an upright phone the search box lies where the night's moon would be: it goes up beside the clock.
  else if (time === 'night' && tall) [x, y] = [0.82, 0.87];
  return { height: f.height, x: south ? 1 - x : x, y };
}

/** The sun's height from the date, the clock and the place. With no place, mid-latitudes of this time zone. */
function sunAt(now: Date, place: Place | null): Sun {
  const rad = Math.PI / 180;
  const lat = (place?.lat ?? 40) * rad;
  const lon = place?.lon ?? -(now.getTimezoneOffset() / 60) * 15;
  const start = Date.UTC(now.getUTCFullYear(), 0, 0);
  const dayOfYear = Math.floor((now.getTime() - start) / 86_400_000);
  const tilt = -23.44 * rad * Math.cos(((2 * Math.PI) / 365) * (dayOfYear + 10));
  const solarHours = now.getUTCHours() + now.getUTCMinutes() / 60 + lon / 15;
  const angle = (solarHours - 12) * 15 * rad;
  const height = Math.sin(lat) * Math.sin(tilt) + Math.cos(lat) * Math.cos(tilt) * Math.cos(angle);
  // The sun's compass bearing (clockwise from north), then how far it is to one side of the way the
  // picture faces: towards the equator. North of it the sun crosses left to right, south of it right to left.
  const bearing = Math.atan2(Math.sin(angle), Math.cos(angle) * Math.sin(lat) - Math.tan(tilt) * Math.cos(lat)) + Math.PI;
  const south = lat < 0;
  const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
  const aside = Math.min(1, Math.max(-1, wrap(south ? bearing : bearing - Math.PI) / (Math.PI / 2)));
  if (height > -0.08) return { height, x: 0.5 + aside * 0.42, y: horizon + 0.01 + height * 0.8 };
  // By night the moon takes the opposite half of the turn.
  return { height, x: 0.5 + Math.sin(angle + Math.PI) * 0.42 * (south ? -1 : 1), y: 0.2 - height * 0.62 };
}

/** How far the moon is through its month: 0 new, 0.25 first quarter, 0.5 full, 0.75 last quarter. */
function moonPhase(now: Date): number {
  const month = 29.530588853;
  // A new moon on 6 January 2000, 18:14 UTC.
  const days = (now.getTime() - Date.UTC(2000, 0, 6, 18, 14)) / 86_400_000;
  return (((days % month) + month) % month) / month;
}

// ---------- colours shared by the shader and the still fallback ----------

type Rgb = [number, number, number];
const NIGHT: [Rgb, Rgb] = [
  [0.01, 0.016, 0.05],
  [0.05, 0.07, 0.15],
];
const DAY: [Rgb, Rgb] = [
  [0.1, 0.3, 0.72],
  [0.62, 0.8, 0.95],
];
const DUSK: [Rgb, Rgb] = [
  [0.09, 0.12, 0.34],
  [0.98, 0.54, 0.3],
];
const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const lerp = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** A plain gradient of the same sky, for the first instant of a new tab and for machines without WebGL. */
function stillSky(sun: Sun, mix: SkyMix): string {
  const day = smooth(-0.12, 0.22, sun.height);
  const twilight = 1 - smooth(0, 0.42, Math.abs(sun.height));
  let top = lerp(lerp(NIGHT[0], DAY[0], day), DUSK[0], twilight * 0.85);
  let bottom = lerp(lerp(NIGHT[1], DAY[1], day), DUSK[1], twilight);
  const over = Math.min(0.9, mix.cloud * 0.75 + mix.fog * 0.4 + mix.rain * 0.2);
  const grey = (c: Rgb): Rgb => {
    const l = (c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11) * (0.85 - 0.25 * mix.rain);
    return lerp(c, [l * 0.92, l * 0.96, l * 1.05], over);
  };
  top = grey(top);
  bottom = grey(bottom);
  const css = (c: Rgb): string => `rgb(${c.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255)).join(' ')})`;
  return `linear-gradient(${css(top)}, ${css(bottom)})`;
}

// ---------- the shader ----------

const VERT = 'attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }';

const FRAG = `
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform float uSun;
uniform vec2 uOrb;
uniform float uPhase;
uniform vec2 uDrift;
uniform float uCloud, uRain, uSnow, uFog, uStorm;

// How far up the screen the horizon lies.
uniform float uHz;
#define HZ uHz

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
// Each layer of detail is turned a little, so the grid the noise is built on never shows.
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * noise(p); p = mat2(1.62, 1.18, -1.18, 1.62) * p + vec2(17.0, 9.0); a *= 0.5; }
  return v;
}
float fbm3(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 3; i++) { v += a * noise(p); p = mat2(1.62, 1.18, -1.18, 1.62) * p + vec2(17.0, 9.0); a *= 0.5; }
  return v;
}

// Where a point of the screen falls on a flat layer of cloud seen from below: overhead it is close
// and large, towards the horizon it runs away and crowds together.
vec2 deck(vec2 p, float aspect) {
  float h = max(p.y - HZ, 0.0) / (1.0 - HZ);
  float k = 1.0 / (h * 1.15 + 0.22);
  return vec2((p.x - 0.5 * aspect) * k, k * 1.6) * 1.45 * (1.0 + 0.75 * clamp(1.0 - aspect, 0.0, 1.0));
}

void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  float aspect = uRes.x / uRes.y;
  vec2 p = vec2(uv.x * aspect, uv.y);
  // 0 on the horizon, 1 at the top of the screen
  float h = max(uv.y - HZ, 0.0) / (1.0 - HZ);
  float day = smoothstep(-0.12, 0.22, uSun);
  float twilight = 1.0 - smoothstep(0.0, 0.42, abs(uSun));
  float dark = 1.0 - smoothstep(-0.3, -0.04, uSun);
  float sunUp = smoothstep(-0.1, -0.02, uSun);
  vec2 orbAt = vec2(uOrb.x * aspect, uOrb.y);
  vec2 away = p - orbAt;
  float d = length(away);
  // how nearly this column of sky is above the sun
  float side = exp(-abs(uv.x - uOrb.x) * 2.4);
  // on a narrow upright screen the sun and moon are drawn smaller, to keep their size against the width
  float orbSize = 0.7 + 0.3 * clamp((aspect - 0.45) / 0.55, 0.0, 1.0);

  // the air itself: deep overhead, paling fast towards the horizon, as real sky does
  vec3 zen = mix(vec3(0.010, 0.016, 0.050), vec3(0.10, 0.30, 0.72), day);
  vec3 hor = mix(vec3(0.050, 0.070, 0.150), vec3(0.62, 0.80, 0.95), day);
  // at dawn and dusk the top goes to a cold blue, the horizon burns orange under the sun and rose away from it
  zen = mix(zen, vec3(0.09, 0.12, 0.34), twilight * 0.85);
  hor = mix(hor, mix(vec3(0.90, 0.50, 0.47), vec3(1.0, 0.55, 0.20), side), twilight);
  vec3 col = mix(hor, zen, 1.0 - exp(-h * 2.6));
  col += twilight * vec3(0.26, 0.09, 0.20) * exp(-pow((h - 0.30) / 0.2, 2.0)) * 0.55;

  // bad weather takes the colour out of it
  float over = clamp(uCloud * 0.75 + uFog * 0.4 + uRain * 0.2, 0.0, 0.9);
  float gloom = 0.85 - 0.25 * uRain - 0.1 * uStorm;
  float lum = dot(col, vec3(0.3, 0.59, 0.11));
  col = mix(col, vec3(lum) * vec3(0.92, 0.96, 1.05) * gloom, over);
  vec3 farAir = mix(hor, vec3(dot(hor, vec3(0.3, 0.59, 0.11))) * vec3(0.92, 0.96, 1.05) * gloom, over);

  // stars: a few bright ones, many faint, warm and cold, thicker along the band of the galaxy
  float night = dark * (1.0 - over) * smoothstep(0.0, 0.3, h);
  float across = (p.y - 0.58) - (p.x - 0.5 * aspect) * 0.42;
  float band = exp(-across * across * 9.0);
  float galaxy = band * smoothstep(0.3, 0.75, fbm(p * 2.6 + 7.0));
  col += night * galaxy * vec3(0.12, 0.13, 0.20);
  for (int i = 0; i < 2; i++) {
    float fi = float(i);
    vec2 g = p * (64.0 + fi * 62.0);
    vec2 cell = floor(g);
    float seed = hash(cell + fi * 19.0);
    float mag = pow(hash(cell + 11.0), 7.0);
    vec2 off = fract(g) - 0.5 - (vec2(hash(cell + 3.1), hash(cell + 7.7)) - 0.5) * 0.76;
    float twinkle = 0.78 + 0.22 * sin(uTime * (0.8 + seed * 2.2) + seed * 40.0);
    float star = step(0.93 - band * 0.07, seed) * smoothstep(0.075 + mag * 0.07, 0.0, length(off)) * (0.42 + 2.3 * mag) * twinkle;
    col += star * night * mix(vec3(1.0, 0.86, 0.72), vec3(0.74, 0.84, 1.0), hash(cell + 5.0));
  }

  // the light of the sun, or of however much moon there is tonight
  float open = 1.0 - clamp(uCloud * 0.9 + uFog * 0.6, 0.0, 1.0);
  float seen = 0.25 + 0.75 * open;
  float moonLit = 0.5 - 0.5 * cos(uPhase * 6.2831853);
  vec3 sunCol = mix(vec3(1.0, 0.50, 0.22), vec3(1.0, 0.95, 0.84), smoothstep(0.0, 0.45, uSun));
  vec3 orb = mix(vec3(0.60, 0.68, 0.90) * (0.15 + 0.5 * moonLit), sunCol, sunUp);
  float glow = exp(-d * 3.2) * 0.30 + exp(-d * 11.0) * 0.40 + exp(-d * 38.0) * 0.75;
  // a low sun spills along the horizon
  float spill = exp(-abs(uv.y - uOrb.y) * 8.0) * exp(-abs(p.x - orbAt.x) * 1.5) * twilight * 0.45;
  col += orb * (glow + spill * sunUp) * seen;

  // the sun's disc: small, hot, white when high and amber when low
  vec3 sunFace = mix(vec3(1.0, 0.90, 0.62), vec3(1.0, 1.0, 0.98), smoothstep(0.0, 0.4, uSun));
  col = mix(col, sunFace, smoothstep(0.03 * orbSize, 0.014 * orbSize, d) * sunUp * open * open);

  // the moon: a lit ball, so its phase is the real shadow, with its grey seas
  vec2 m = away / (0.034 * orbSize);
  float rr = dot(m, m);
  vec3 ball = vec3(m, sqrt(max(1.0 - rr, 0.0)));
  float turn = uPhase * 6.2831853;
  float lit = smoothstep(-0.04, 0.14, dot(ball, vec3(sin(turn), 0.0, -cos(turn))));
  float seas = smoothstep(0.38, 0.68, fbm3(m * 1.6 + 3.0));
  vec3 moonFace = vec3(0.92, 0.93, 0.98) * (1.0 - 0.3 * seas) * (0.05 + 0.95 * lit) * (0.72 + 0.28 * ball.z);
  col = mix(col, max(moonFace, col), smoothstep(1.0, 0.9, sqrt(rr)) * (1.0 - sunUp) * open);

  // clouds: one deck seen in perspective, lit from the side the sun is on
  vec2 wind = uDrift;
  vec2 q = deck(p, aspect) + wind;
  vec3 cLit = mix(vec3(0.19, 0.22, 0.33) * (0.55 + 0.7 * moonLit), vec3(1.0, 0.985, 0.96), day);
  vec3 cShade = mix(vec3(0.050, 0.060, 0.105), vec3(0.50, 0.59, 0.74), day);
  cLit = mix(cLit, mix(vec3(0.95, 0.62, 0.52), vec3(1.0, 0.60, 0.33), side), twilight * 0.85);
  cShade = mix(cShade, vec3(0.25, 0.21, 0.37), twilight * 0.8);
  float heavy = clamp(0.5 * uRain + 0.2 * uStorm + 0.3 * smoothstep(0.7, 1.0, uCloud), 0.0, 1.0);
  // a heavy deck at night still shows: cloud holds what little light there is
  cShade += vec3(0.026, 0.031, 0.05) * heavy * (1.0 - day);
  cLit = mix(cLit, cShade * 1.3, heavy);
  cShade *= 1.0 - 0.3 * heavy;

  // high thin streaks, when there is sky left to see them against
  float wisp = smoothstep(0.52, 0.9, fbm3(vec2(q.x * 0.55 + 9.0, q.y * 2.2) + wind * 0.5));
  col = mix(col, cLit, wisp * 0.3 * smoothstep(0.03, 0.3, uCloud) * (1.0 - uCloud) * smoothstep(0.15, 0.55, h));

  float edge = mix(0.70, 0.30, uCloud);
  float n0 = fbm(q);
  float body = smoothstep(edge, edge + 0.22, n0);
  // the same cloud a step nearer the light: thicker there means this spot is in its shadow
  vec2 toLight = away / max(d, 0.001);
  float n1 = fbm(deck(p - toLight * 0.045, aspect) + wind);
  float facing = clamp(0.55 + (n0 - n1) * 5.5, 0.0, 1.0);
  float core = smoothstep(edge + 0.1, edge + 0.5, n0);
  vec3 cloudCol = mix(cShade, cLit, facing * (1.0 - 0.5 * core));
  // thin edges near the sun or moon catch its light
  cloudCol += orb * exp(-d * 4.0) * (1.0 - body) * 0.85;

  // lightning: now and then the whole cloud deck lights from inside
  // (one part of the deck, a different part each time, and never the whole screen at full white)
  float beat = uTime * 0.2;
  float strike = step(0.55, hash(vec2(floor(beat), 9.0))) * uStorm;
  float since = fract(beat);
  float flash = strike * (exp(-since * 16.0) + 0.6 * exp(-abs(since - 0.07) * 70.0));
  vec2 struck = vec2(hash(vec2(floor(beat), 3.0)) * aspect, 0.4 + 0.45 * hash(vec2(floor(beat), 5.0)));
  float reach = exp(-length(p - struck) * 2.4);
  cloudCol += flash * (0.07 + 0.6 * reach) * (0.5 + 0.5 * noise(q * 0.8 + floor(beat)));
  col += flash * 0.03;
  // far clouds melt into the air between
  cloudCol = mix(cloudCol, farAir, exp(-h * 6.0) * 0.8);
  col = mix(col, cloudCol, body * min(1.0, uCloud * 6.0) * 0.96);

  // the far edge of the world: haze above it, and a dim land below that the sun can sink behind
  col = mix(col, farAir, exp(-h * 16.0) * 0.45);
  vec3 land = mix(farAir, zen, 0.35) * (0.52 + 0.2 * uv.y / HZ);
  col = mix(col, land, smoothstep(HZ + 0.003, HZ - 0.012, uv.y) * 0.85);

  // fog: bands that lie low and thin out upwards
  float bank = fbm(vec2(p.x * 1.2 + uTime * 0.02, p.y * 3.0 - uTime * 0.008));
  float fog = uFog * smoothstep(1.05, 0.0, uv.y - bank * 0.5);
  vec3 mist = mix(vec3(0.13, 0.15, 0.2), vec3(0.8, 0.83, 0.86), day);
  mist = mix(mist, vec3(0.86, 0.66, 0.56), twilight * 0.45);
  col = mix(col, mist, clamp(fog, 0.0, 0.9));

  // rain: three depths of fine streaks leaning with the wind, under a dimming veil
  float veil = fbm3(vec2(p.x * 2.4 + p.y * 0.5, p.y * 0.5 + uTime * 0.25));
  col *= 1.0 - uRain * 0.22 * veil;
  float rain = 0.0;
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    float density = 34.0 + fi * 26.0;
    vec2 r = vec2((p.x + p.y * 0.16) * density, p.y * density * 0.06 + uTime * (2.3 + fi * 0.9));
    vec2 id = floor(r);
    vec2 f = fract(r);
    float pick = hash(id + fi * 17.0);
    // A streak is never thinner than a pixel and a half of the picture: thinner, a leaning line lands on
    // some pixels and misses others, and shows as a row of dashes. What it gains in width it loses in strength.
    float thin = 0.045;
    float wide = max(thin, 1.6 * density / uRes.y);
    float line = smoothstep(wide, 0.0, abs(f.x - 0.2 - 0.6 * hash(id + 2.3))) * smoothstep(0.0, 0.3, f.y) * smoothstep(1.0, 0.5, f.y);
    rain += line * (thin / wide) * step(1.0 - uRain * 0.8, pick) / (1.0 + fi * 0.5);
  }
  col += rain * mix(vec3(0.3, 0.36, 0.5), vec3(0.75, 0.82, 0.92), day) * 0.16;

  // snow: five depths of flakes that sway as they fall
  float snow = 0.0;
  for (int i = 0; i < 5; i++) {
    float fi = float(i);
    float density = 9.0 + fi * 8.0;
    vec2 s = p * density;
    s.y += uTime * (0.22 + fi * 0.11) * density * 0.16;
    s.x += sin(uTime * 0.35 + fi * 1.7 + s.y * 0.55) * 0.35;
    vec2 id = floor(s);
    vec2 f = fract(s) - 0.5 - (vec2(hash(id + 1.3), hash(id + 5.9)) - 0.5) * 0.6;
    float size = 0.028 + 0.04 * hash(id + 8.8);
    snow += smoothstep(size, size * 0.2, length(f)) * step(1.0 - uSnow * 0.8, hash(id + fi * 31.0)) / (1.0 + fi * 0.35);
  }
  col += snow * mix(vec3(0.5, 0.56, 0.7), vec3(1.0), day) * 0.7;

  // a breath of grain so the wide gradients don't band
  col += (hash(gl_FragCoord.xy + fract(uTime)) - 0.5) / 255.0;
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

// ---------- running it ----------

interface Gl {
  gl: WebGLRenderingContext;
  at: Record<string, WebGLUniformLocation | null>;
}

let ctx: Gl | null | undefined;
let frame = 0;
let running = false;
let wanted = false;
let last = 0;
let clock = 0;
let sun: Sun = { ...FIXED.day };
let phase = 0.5;
let target: SkyMix = SKIES.clear.mix;
let now: SkyMix | null = null;
let report: string | null = null;
let detail: SkyDetail | null = null;
let wind: [number, number] = windFor(null, false);
let drift: [number, number] = [0, 0];
// Fewer pixels are drawn on a device that can't keep up (see loop).
let quality = 1;
let slow = 0;
let lastTick = 0;
/** The shortest gap between two frames seen so far: the screen's own beat, which is not this page being slow. */
let beat = 1000;
let minuteTimer: number | undefined;

function setup(canvas: HTMLCanvasElement): Gl | null {
  const gl = canvas.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power' });
  if (!gl) return null;
  const compile = (type: number, src: string): WebGLShader | null => {
    const s = gl.createShader(type);
    if (!s) return null;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (gl.getShaderParameter(s, gl.COMPILE_STATUS)) return s;
    canvas.dataset.error = gl.getShaderInfoLog(s) ?? 'shader failed';
    return null;
  };
  const vs = compile(gl.VERTEX_SHADER, VERT);
  const fs = compile(gl.FRAGMENT_SHADER, FRAG);
  const prog = gl.createProgram();
  if (!vs || !fs || !prog) return null;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    canvas.dataset.error = gl.getProgramInfoLog(prog) ?? 'link failed';
    return null;
  }
  gl.useProgram(prog);
  // One big triangle covers the screen.
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const p = gl.getAttribLocation(prog, 'p');
  gl.enableVertexAttribArray(p);
  gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
  const at: Gl['at'] = {};
  for (const name of ['uRes', 'uTime', 'uSun', 'uOrb', 'uHz', 'uPhase', 'uDrift', 'uCloud', 'uRain', 'uSnow', 'uFog', 'uStorm']) at[name] = gl.getUniformLocation(prog, name);
  return { gl, at };
}

function draw(dt: number): void {
  const canvas = $('wp-sky') as HTMLCanvasElement;
  if (!ctx) return;
  const { gl, at } = ctx;
  // Soft shapes don't need every pixel: drawing fewer keeps laptops cool.
  // Counted in the screen's own pixels, so a phone (about three to each of the page's) is not drawn at a third the size.
  const scale = Math.min(window.devicePixelRatio || 1, 1280 / Math.max(canvas.clientWidth, canvas.clientHeight, 1)) * quality;
  const w = Math.max(2, Math.round(canvas.clientWidth * scale));
  const ht = Math.max(2, Math.round(canvas.clientHeight * scale));
  if (canvas.width !== w || canvas.height !== ht) {
    canvas.width = w;
    canvas.height = ht;
    gl.viewport(0, 0, w, ht);
  }
  // Weather eases in rather than snapping.
  const k = now ? 1 - Math.exp(-dt * 2) : 1;
  const from = now ?? target;
  now = {
    cloud: from.cloud + (target.cloud - from.cloud) * k,
    rain: from.rain + (target.rain - from.rain) * k,
    snow: from.snow + (target.snow - from.snow) * k,
    fog: from.fog + (target.fog - from.fog) * k,
    storm: from.storm + (target.storm - from.storm) * k,
  };
  gl.uniform2f(at.uRes, w, ht);
  gl.uniform1f(at.uTime, clock);
  gl.uniform1f(at.uSun, sun.height);
  gl.uniform2f(at.uOrb, sun.x, sun.y);
  gl.uniform1f(at.uHz, horizon);
  gl.uniform1f(at.uPhase, phase);
  gl.uniform2f(at.uDrift, drift[0], drift[1]);
  gl.uniform1f(at.uCloud, now.cloud);
  gl.uniform1f(at.uRain, now.rain);
  gl.uniform1f(at.uSnow, now.snow);
  gl.uniform1f(at.uFog, now.fog);
  gl.uniform1f(at.uStorm, now.storm);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

function loop(t: number): void {
  if (!running) return;
  frame = requestAnimationFrame(loop);
  // A phone or an old laptop that the sky slows down gets a smaller picture, stretched: when the
  // screen has run under about forty frames a second for a while, a fifth fewer pixels each way.
  const gap = t - lastTick;
  lastTick = t;
  // (Measured against the screen's own beat: one that only ever gives thirty frames a second is not slow.)
  if (gap > 4 && gap < beat) beat = gap;
  const late = Math.max(25, beat * 1.5);
  if (gap > late && gap < 200) slow++;
  else if (gap <= late) slow = Math.max(0, slow - 0.25);
  if (slow > 45 && quality > 0.45) {
    quality *= 0.8;
    slow = 0;
    ($('wp-sky') as HTMLCanvasElement).dataset.quality = quality.toFixed(2);
  }
  // Falling rain and snow want about thirty pictures a second; drifting cloud and turning stars
  // look the same at twenty, for two thirds of the work.
  const falling = !!now && now.rain + now.snow + now.storm > 0.02;
  if (t - last < (falling ? 30 : 48)) return;
  const dt = Math.min(0.1, (t - last) / 1000);
  last = t;
  clock += dt;
  drift = [drift[0] + wind[0] * dt, drift[1] + wind[1] * dt];
  draw(dt);
}

function stop(): void {
  running = false;
  cancelAnimationFrame(frame);
}

/** Reads the settings, the clock and the weather, and sets the sky to match. */
function refresh(): void {
  const w = getState().settings.wallpaper;
  const weather = getState().settings.weather;
  const canvas = $('wp-sky') as HTMLCanvasElement;
  if (!wanted) return;
  const today = new Date();
  // The place, once one is set, decides the sun's path and which way the picture faces, whether or
  // not the weather is being shown. The forecast is only read while the weather is on.
  const place = weather.place;
  const south = (place?.lat ?? 1) < 0;
  tall = canvas.clientHeight > canvas.clientWidth * 1.2;
  horizon = tall ? 0.065 : 0.1;
  sun = pinnedSun(w.sky.time, south) ?? sunAt(today, place);
  // Seen from south of the equator the moon is the other way up, so its lit side swaps over.
  phase = south ? 1 - moonPhase(today) : moonPhase(today);
  const chosen = SKIES[w.sky.weather] ? w.sky.weather : report && weather.enabled ? skyFor(report) : 'clear';
  // A sky pinned in Settings is the plain named one; the automatic one takes the forecast's measurements too.
  const measured = SKIES[w.sky.weather] || !weather.enabled ? null : detail;
  target = mixFor(chosen, measured);
  wind = windFor(measured, south);
  const still = stillSky(sun, target);
  $('wp-base').style.background = still;
  try {
    localStorage.setItem('hometab:first-paint', still);
  } catch {
    // No storage: a new tab just starts dark for an instant.
  }
  if (ctx === undefined) ctx = setup(canvas);
  canvas.classList.toggle('on', !!ctx);
  canvas.dataset.sky = `${w.sky.weather}/${w.sky.time}`;
  // What it actually settled on, readable from outside (the test checks the automatic path with this).
  canvas.dataset.showing = `${chosen}@${sun.height.toFixed(2)}`;
  if (!ctx) return;
  const move = w.sky.motion && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (move && !running) {
    running = true;
    last = performance.now();
    frame = requestAnimationFrame(loop);
  } else if (!move) {
    stop();
    // A still picture: settle the weather at once and draw it a moment into its drift.
    now = null;
    clock = 40;
    drift = [wind[0] * 40, wind[1] * 40];
    draw(0);
  }
}

/** Turns the live sky on or off. Called whenever the wallpaper settings are applied. */
export function showSky(yes: boolean): void {
  wanted = yes;
  window.clearInterval(minuteTimer);
  if (!yes) {
    stop();
    document.getElementById('wp-sky')?.classList.remove('on');
    return;
  }
  // The sun moves: look again every minute.
  minuteTimer = window.setInterval(refresh, 60_000);
  refresh();
}

/** The weather widget reports what it shows, in its own words ("Light rain") with what was measured, or null when it has nothing. */
export function reportWeather(label: string | null, measured: SkyDetail | null = null): void {
  report = label;
  detail = label ? measured : null;
  refresh();
}

export function initSky(): void {
  on('weather', refresh);
  // A turned phone or a resized window changes where the horizon and the sun belong, and a still
  // sky (motion off) is drawn only once, so it is worked out and drawn again.
  let shape = '';
  new ResizeObserver(() => {
    const canvas = $('wp-sky');
    const next = `${canvas.clientWidth}x${canvas.clientHeight}`;
    if (next === shape) return;
    shape = next;
    if (!wanted) return;
    refresh();
    if (ctx && running) draw(0);
  }).observe($('wp-sky'));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refresh();
  });
}
