// Live backdrops other than the sky: each is one small WebGL shader, drawn slowly behind the page.
// 'colour' is the colour backdrops set drifting, in whatever three colours it is handed.
import { $ } from './dom';

type Rgb = [number, number, number];
/** Three colours and the dark they sit on. */
export type Palette = [Rgb, Rgb, Rgb, Rgb];

export function rgb(hex: string): Rgb {
  const n = parseInt(/^#?([0-9a-f]{6})$/i.exec(hex)?.[1] ?? '2b3a67', 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

const VERT = 'attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }';

// uv: 0..1 with y up. p: centred, y from -0.5 to 0.5, x to scale.
const HEAD = `
precision highp float;
uniform vec2 uRes; uniform float uTime; uniform float uDay; uniform vec3 uA, uB, uC, uBg;
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y); }
float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + 17.0; a *= 0.5; } return v; }
// Round stars scattered off any grid, a few bright and most faint, each at least a pixel across and twinkling in its own time.
float stars(vec2 q, float dens) { float v = 0.0;
  for (int i = 0; i < 3; i++) { float fi = float(i); float n = dens * (1.0 + fi * 0.8);
    vec2 g = q * n + fi * 31.7; vec2 id = floor(g); vec2 f = fract(g) - 0.5; float h = hash(id + fi * 17.0);
    vec2 off = (vec2(hash(id + 1.3), hash(id + 7.7)) - 0.5) * 0.8;
    float big = fract(h * 13.0); float r = (0.7 + 1.5 * big * big * big) * n / uRes.y;
    v += step(0.8, h) * smoothstep(r * 1.7, r * 0.2, length(f - off)) * (0.18 + 0.82 * big * big * big) * (0.72 + 0.28 * sin(uTime * (0.5 + h * 2.2) + h * 60.0)); }
  return v; }
#define UV vec2 uv = gl_FragCoord.xy / uRes; vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
#define OUT(c) gl_FragColor = vec4((c) + (hash(gl_FragCoord.xy + fract(uTime) * 61.0) - 0.5) / 128.0, 1.0);
`;

const COLOUR = `void main() { UV
  float t = uTime * 0.035;
  vec2 q = p + 0.4 * (vec2(fbm(p * 1.1 + vec2(t, 0.0)), fbm(p * 1.1 + vec2(5.2, t))) - 0.5);
  vec2 a = vec2(-0.62 + 0.26 * sin(t * 1.3), 0.34 + 0.12 * cos(t * 1.1));
  vec2 b = vec2(0.64 + 0.2 * cos(t * 0.9), 0.24 + 0.16 * sin(t * 1.4));
  vec2 c = vec2(0.05 + 0.34 * sin(t * 0.7), -0.56 + 0.1 * cos(t));
  vec3 col = uBg;
  col = mix(col, uA, smoothstep(0.95, 0.0, length(q - a)) * 0.9);
  col = mix(col, uB, smoothstep(0.85, 0.0, length(q - b)) * 0.85);
  col = mix(col, uC, smoothstep(0.9, 0.0, length(q - c)) * 0.85);
  OUT(col) }`;

// Three curtains over a lake. Each hangs from a wandering lower hem, bright there and fading upward into
// violet, combed into rays that slide along it. Below the far shore's trees the water holds it all again, smeared.
const AURORA = `
vec3 curtains(vec2 p, float t, out float lit) { vec3 glow = vec3(0.0); lit = 0.0;
  for (int i = 0; i < 3; i++) { float fi = float(i);
    float x = p.x * 1.3 + fi * 1.7;
    float hem = 0.0 + 0.11 * fi + 0.09 * sin(x * 1.3 + t * 0.11 + fi * 2.0) + 0.04 * sin(x * 3.1 - t * 0.08) + 0.012 * sin(x * 9.0 + t * 0.21);
    float d = p.y - hem;
    float rays = 0.45 + 0.4 * noise(vec2(x * 9.0 + sin(t * 0.06 + fi) * 2.0, t * 0.09 + fi * 7.0)) + 0.25 * noise(vec2(x * 31.0 - t * 0.12, fi * 3.0 + t * 0.05));
    float h = 0.22 + 0.15 * noise(vec2(x * 1.5, t * 0.05 + fi));
    float sheet = smoothstep(-0.006, 0.012, d) * exp(-max(d, 0.0) / h * 2.6) * rays;
    float hemGlow = smoothstep(-0.012, 0.0, d) * exp(-max(d, 0.0) * 34.0) * (0.5 + 0.5 * rays);
    float pulse = 0.8 + 0.2 * sin(t * 0.23 + fi * 2.1 + x * 0.7);
    vec3 tint = mix(vec3(0.16, 0.95, 0.5), vec3(0.55, 0.28, 0.95), smoothstep(0.0, h * 0.95, d));
    glow += (tint * sheet * 0.5 + vec3(0.55, 1.0, 0.72) * hemGlow * 0.22) * pulse; lit += sheet; }
  return glow; }
void main() { UV
  float t = uTime; float shore = -0.25;
  // far shore: low hills with a ragged line of firs along the top
  float hill = shore + 0.035 + 0.022 * sin(p.x * 2.3 + 0.6) + 0.012 * sin(p.x * 6.1 + 2.0);
  float firs = hill + 0.016 * pow(abs(fract(p.x * 38.0 + noise(vec2(p.x * 9.0, 2.0)) * 2.0) - 0.5) * 2.0, 1.6) * (0.4 + noise(vec2(p.x * 21.0, 5.0)));
  vec3 col;
  if (p.y > shore) {
    col = mix(vec3(0.03, 0.075, 0.14), vec3(0.012, 0.022, 0.07), uv.y);
    float lit; vec3 glow = curtains(p, t, lit);
    col += stars(p, 46.0) * 0.8 * (1.0 - min(1.0, lit * 1.6)) * smoothstep(shore, 0.1, p.y);
    col += glow;
    col = mix(col, vec3(0.008, 0.013, 0.022), smoothstep(firs + 0.002, firs - 0.002, p.y));
  } else {
    // the lake: the sky turned over, pulled long by the ripples and dimmed
    float depth = shore - p.y;
    float ripple = (noise(vec2(p.x * 9.0, depth * 260.0 - t * 0.35)) - 0.5) * 0.03 * (0.3 + depth * 5.0) + (noise(vec2(p.x * 30.0 + t * 0.1, depth * 700.0)) - 0.5) * 0.008;
    vec2 q = vec2(p.x + ripple * 0.6, shore + depth * 1.5 + ripple * 2.0);
    float lit; vec3 glow = curtains(q, t, lit);
    col = mix(vec3(0.02, 0.05, 0.09), vec3(0.008, 0.016, 0.035), smoothstep(0.0, 0.25, depth)) + glow * (0.8 - depth * 1.3);
    float firs2 = hill + (firs - hill) * 0.6;
    col = mix(col, vec3(0.006, 0.01, 0.018), smoothstep(firs2 + 0.004, firs2 - 0.004, q.y) * 0.9);
    col += vec3(0.3, 0.6, 0.5) * smoothstep(0.004, 0.0, depth) * 0.06; }
  OUT(col) }`;

// Flying over a sea of cloud toward a low sun. The cloud is lit from the sun's side, so each swell has a bright
// face and a blue shadow, and the sea thins to haze at the horizon.
const CLOUDS = `void main() { UV
  float hz = 0.44; vec3 col;
  vec3 warm = mix(vec3(0.5, 0.36, 0.5), vec3(0.97, 0.8, 0.62), uDay);
  vec2 sp = vec2(0.26, hz - 0.5 + 0.045);
  if (uv.y > hz) { float k = (uv.y - hz) / (1.0 - hz);
    col = mix(warm, mix(vec3(0.16, 0.2, 0.38), vec3(0.42, 0.62, 0.86), uDay), smoothstep(0.0, 0.35, k));
    col = mix(col, mix(vec3(0.02, 0.03, 0.09), vec3(0.1, 0.24, 0.54), uDay), smoothstep(0.25, 1.0, k));
    col += stars(p, 44.0) * (1.0 - uDay) * smoothstep(0.05, 0.6, k);
    // thin high cloud, far off, catching the low light
    float wisp = smoothstep(0.5, 0.85, fbm(vec2(p.x * 2.2 + uTime * 0.006, k * 16.0))) * smoothstep(0.5, 0.05, k) * smoothstep(0.0, 0.06, k);
    col = mix(col, warm * 1.05, wisp * 0.35);
  } else { float d = hz - uv.y; float z = 0.12 / (d + 0.012);
    vec2 w = vec2(p.x * z * 1.6, z) + vec2(uTime * 0.02, uTime * 0.012);
    float n = fbm(w * 1.3) + fbm(w * 3.1 + 4.0 + uTime * 0.006) * 0.25 + (fbm(w * 8.0 + 9.0) - 0.5) * 0.26;
    // the same cloud a step toward the sun: where it is thicker there, this spot is in shadow
    vec2 toSun = normalize(vec2(sp.x - p.x, 0.6));
    vec2 w2 = w + toSun * 0.16; float n2 = fbm(w2 * 1.3) + fbm(w2 * 3.1 + 4.0 + uTime * 0.006) * 0.25 + (fbm(w2 * 8.0 + 9.0) - 0.5) * 0.26;
    float shade = clamp((n - n2) * 2.4 + 0.5, 0.0, 1.0);
    float body = smoothstep(0.3, 0.78, n);
    vec3 dark = mix(vec3(0.1, 0.12, 0.24), vec3(0.42, 0.5, 0.7), uDay);
    vec3 bright = mix(vec3(0.44, 0.46, 0.62), vec3(0.96, 0.93, 0.9), uDay);
    col = mix(dark, bright, (0.2 + 0.8 * body) * (0.15 + 0.85 * shade));
    col += warm * shade * body * exp(-length(vec2(p.x - sp.x, d * 3.0)) * 3.0) * 0.16;
    col = mix(col, warm, exp(-d * 9.0)); }
  float sd = length(p - sp);
  col += mix(vec3(0.5, 0.5, 0.7), vec3(1.0, 0.85, 0.6), uDay) * (exp(-sd * 7.0) * 0.3 + exp(-sd * 28.0) * 0.3 + smoothstep(0.03, 0.026, sd) * step(hz, uv.y) * 0.6);
  OUT(col) }`;

const SPACE = `void main() { UV
  vec2 r = mat2(0.88, -0.48, 0.48, 0.88) * p;
  float band = exp(-pow(r.y * 3.2 + (fbm(r * 2.0 + uTime * 0.008) - 0.5) * 1.3, 2.0));
  float dust = fbm(r * 3.0 + vec2(uTime * 0.006, 0.0));
  vec3 col = vec3(0.012, 0.014, 0.03);
  col += band * mix(vec3(0.17, 0.1, 0.3), vec3(0.07, 0.16, 0.32), dust) * (0.45 + dust);
  col += band * vec3(0.3, 0.1, 0.18) * smoothstep(0.5, 0.8, fbm(r * 5.0 + 3.0)) * 0.55;
  // dark lanes through the bright of it
  col *= 1.0 - band * 0.55 * smoothstep(0.52, 0.74, fbm(r * vec2(4.0, 9.0) + 11.0 + uTime * 0.004));
  for (int i = 0; i < 3; i++) { float fi = float(i); float n = 70.0 + fi * 55.0;
    vec2 g = p * n + vec2(uTime * (0.03 + 0.015 * fi), fi * 9.0);
    vec2 id = floor(g); vec2 f = fract(g) - 0.5; float h = hash(id + fi * 17.0);
    vec2 off = (vec2(hash(id + 1.3), hash(id + 7.7)) - 0.5) * 0.7;
    float tw = 0.6 + 0.4 * sin(uTime * (0.8 + h * 2.0) + h * 50.0);
    float rad = max(0.11, 1.5 * n / uRes.y);
    col += step(0.84 - band * 0.12, h) * smoothstep(rad, 0.0, length(f - off)) * tw * (0.35 + h * 0.65) * mix(vec3(0.8, 0.86, 1.0), vec3(1.0, 0.9, 0.8), hash(id + 3.0)); }
  // a handful of near stars, each with a soft halo
  vec2 g = p * 5.0 + vec2(uTime * 0.004, 3.0); vec2 id = floor(g); vec2 f = fract(g) - 0.5; float h = hash(id + 91.0);
  float dd = length(f - (vec2(hash(id + 4.1), hash(id + 8.6)) - 0.5) * 0.7);
  col += step(0.7, h) * (exp(-dd * 70.0) * 0.9 + exp(-dd * 14.0) * 0.07) * (0.7 + 0.3 * sin(uTime * 0.7 + h * 40.0)) * mix(vec3(0.75, 0.85, 1.0), vec3(1.0, 0.88, 0.75), hash(id + 2.0));
  OUT(col) }`;

// Lights out of focus at five depths: the near ones large and soft-edged, the far ones small and crisp with a bright rim.
const BOKEH = `void main() { UV
  vec3 col = mix(vec3(0.03, 0.075, 0.13), vec3(0.07, 0.24, 0.28), uv.y);
  col += vec3(0.06, 0.16, 0.14) * fbm(p * 1.4 + uTime * 0.01) * 0.7;
  // one warm light far off, low and to the side, that the rest seem to gather round
  col += vec3(1.0, 0.75, 0.5) * exp(-length(p - vec2(0.55, -0.2)) * 2.4) * 0.1;
  for (int i = 0; i < 5; i++) { float fi = float(i); float sc = 1.3 + fi * 0.75;
    vec2 g = p * sc + vec2(fi * 3.7, fi * 1.3 - uTime * (0.012 + 0.005 * fi) * sc);
    vec2 id = floor(g); vec2 f = fract(g) - 0.5; float h = hash(id + fi * 31.0);
    vec2 off = (vec2(hash(id + 2.1), hash(id + 9.4)) - 0.5) * 0.4 + vec2(0.035 * sin(uTime * 0.17 + h * 30.0), 0.02 * cos(uTime * 0.13 + h * 17.0));
    float r = 0.1 + 0.18 * hash(id + 5.5); float d = length(f - off);
    float soft = mix(0.5, 0.06, fi / 4.0) * (0.5 + hash(id + 6.6));
    float disc = smoothstep(r, r * (1.0 - soft), d);
    float rim = smoothstep(r * (1.0 - soft * 1.6) - 0.02, r * (1.0 - soft * 0.5), d) * disc * (1.0 - soft);
    // a lens never lights its disc evenly: a little brighter to one side
    float lean = 0.8 + 0.4 * dot(normalize(f - off + 0.0001), vec2(0.6, 0.8)) * smoothstep(0.0, r, d);
    vec3 tint = h < 0.66 ? vec3(0.45, 0.88, 0.76) : h < 0.84 ? vec3(0.5, 0.68, 1.0) : h < 0.95 ? vec3(1.0, 0.84, 0.62) : vec3(1.0, 0.6, 0.66);
    col += step(0.52, h) * tint * (disc * 0.2 * lean + rim * 0.16) * (0.6 + 0.4 * sin(uTime * 0.27 + h * 40.0)) * (0.75 - 0.07 * fi); }
  col *= 1.0 - 0.3 * dot(p, p);
  OUT(col) }`;

const GRID = `void main() { UV
  float hz = 0.43; vec3 gcol = vec3(0.35, 0.95, 0.55);
  vec3 col = mix(vec3(0.02, 0.05, 0.04), vec3(0.008, 0.016, 0.02), smoothstep(hz, 1.0, uv.y));
  col += stars(p, 40.0) * 0.5 * smoothstep(hz + 0.06, 0.9, uv.y);
  col += gcol * exp(-abs(uv.y - hz) * 10.0) * 0.17 * (1.0 - min(1.0, abs(p.x) * 0.55));
  // a far range drawn as a single bright line, dark below it
  float ridge = hz - 0.5 + 0.012 + 0.07 * pow(noise(vec2(p.x * 2.2 + 3.0, 1.0)), 2.0) + 0.035 * abs(fract(p.x * 3.1 + noise(vec2(p.x * 5.0, 7.0))) - 0.5) + 0.012 * abs(fract(p.x * 11.0) - 0.5);
  if (uv.y >= hz) { col = mix(col, vec3(0.006, 0.014, 0.012), smoothstep(ridge + 0.002, ridge - 0.002, p.y));
    col += gcol * smoothstep(0.0035, 0.0008, abs(p.y - ridge)) * 0.38 + gcol * exp(-abs(p.y - ridge) * 90.0) * 0.07; }
  if (uv.y < hz) { float d = hz - uv.y; float z = 0.1 / d;
    vec2 w = vec2(p.x * z * 16.0, z * 8.0 + uTime * 0.3);
    vec2 gr = 0.5 - abs(fract(w) - 0.5);
    // How much of the grid one pixel covers, each way. Across counts the lean of the lines out at the sides as
    // well as their spacing: left out, the far corners shimmered.
    vec2 wd = vec2(z * 16.0 + abs(p.x) * 1.6 / (d * d), 0.8 / (d * d)) / uRes.y * 1.3 + 0.014;
    vec2 ln = (1.0 - smoothstep(vec2(0.0), wd, gr)) * clamp(1.0 - wd * 1.8, 0.0, 1.0);
    float lines = max(ln.x, ln.y);
    // a slow brightness runs out along the floor toward the horizon
    float sweep = 0.75 + 0.5 * pow(0.5 + 0.5 * sin(w.y * 0.35 - uTime * 0.9), 6.0);
    col += gcol * lines * exp(-z * 0.22) * 0.55 * sweep;
    // where the lines are too fine to draw, their light is still there
    col += gcol * (1.0 - clamp(1.0 - max(wd.x, wd.y) * 1.8, 0.0, 1.0)) * exp(-z * 0.22) * 0.05; }
  OUT(col) }`;

// Sun through a window onto paper: two tall panes with their glazing bars, soft at the edges, and the shadow of leaves moving in it.
const PAPER = `void main() { UV
  vec3 col = mix(vec3(0.27, 0.2, 0.14), vec3(0.64, 0.52, 0.37), smoothstep(1.35, 0.0, length(p - vec2(-0.5, 0.35))));
  float drift = 0.1 * sin(uTime * 0.02);
  vec2 q = vec2(p.x + p.y * 0.55 - 0.36 - drift, p.y - p.x * 0.12 + 0.02);
  vec2 a = vec2(q.x / 0.66, q.y / 0.98) + 0.5;
  float e = 0.06;
  float inside = smoothstep(0.0, e, a.x) * smoothstep(1.0, 1.0 - e, a.x) * smoothstep(0.0, e * 0.7, a.y) * smoothstep(1.0, 1.0 - e * 0.7, a.y);
  float bars = smoothstep(0.012, 0.012 + e * 0.6, abs(a.x - 0.5)) * smoothstep(0.008, 0.008 + e * 0.4, abs(fract(a.y * 3.0 + 0.5) - 0.5) / 3.0);
  float leaves = smoothstep(0.38, 0.56, fbm(p * 3.4 + vec2(uTime * 0.035, uTime * 0.014) + 0.3 * sin(uTime * 0.11 + p.yx * 3.0)));
  float light = inside * bars * (0.2 + 0.8 * leaves);
  col += vec3(1.0, 0.9, 0.72) * light * 0.24;
  float k = 800.0 / uRes.y;
  col *= 0.965 + 0.07 * fbm(gl_FragCoord.xy * k * vec2(0.06, 0.2));
  col *= 0.985 + 0.03 * noise(gl_FragCoord.xy * k * 0.9);
  col += (hash(floor(gl_FragCoord.xy * k)) - 0.5) * 0.022;
  gl_FragColor = vec4(col, 1.0); }`;

// A window at night. The street's lights are out of focus behind it; drops on the glass each hold a small
// upside-down picture of them; now and then one grows heavy and runs.
const RAIN = `
vec3 lights(vec2 p) {
  vec3 c = mix(vec3(0.024, 0.034, 0.066), vec3(0.045, 0.062, 0.11), p.y + 0.5);
  float band = smoothstep(0.5, 0.05, abs(p.y + 0.05));
  for (int i = 0; i < 3; i++) { float fi = float(i);
    vec2 g = p * (2.3 + fi * 1.7) + fi * 11.3; vec2 id = floor(g); vec2 f = fract(g) - 0.5; float h = hash(id + fi * 7.0);
    vec2 off = (vec2(hash(id + 1.7), hash(id + 8.3)) - 0.5) * 0.55;
    float r = 0.16 + 0.14 * hash(id + 3.9); float d = length(f - off);
    vec3 tint = h < 0.3 ? vec3(1.0, 0.62, 0.3) : h < 0.52 ? vec3(1.0, 0.35, 0.38) : h < 0.78 ? vec3(0.35, 0.6, 1.0) : vec3(1.0, 0.85, 0.6);
    float disc = smoothstep(r, r * 0.72, d) * (0.75 + 0.25 * smoothstep(r * 0.5, r, d));
    c += tint * (disc * 0.34 + exp(-d * d / (r * r) * 1.6) * 0.2) * band * step(0.42, hash(id + 4.4)) * (0.8 + 0.2 * sin(uTime * 0.5 + h * 20.0)); }
  return c; }
void main() { UV
  vec2 refr = vec2(0.0); float m = 0.0; float spec = 0.0; float edge = 0.0;
  // drops that sit, swell and go: a few large, many small
  for (int i = 0; i < 3; i++) { float fi = float(i);
    float sc = 7.0 + fi * 9.0; vec2 g = p * sc + fi * 5.1; vec2 id = floor(g); vec2 f = fract(g) - 0.5; float h = hash(id + fi * 3.0);
    vec2 off = (vec2(hash(id + 3.1), hash(id + 6.2)) - 0.5) * 0.6;
    float life = fract(uTime * (0.025 + 0.02 * hash(id + 9.9)) + h * 9.0);
    float size = hash(id + 5.7);
    float r = (0.07 + 0.2 * size * size) * smoothstep(0.0, 0.12, life) * smoothstep(1.0, 0.8, life);
    vec2 dv = f - off; dv.y *= 0.9; float dl = length(dv);
    float k = smoothstep(r, r * 0.8, dl) * step(0.5, h);
    // through a drop the view is turned over and drawn in from all round
    refr += dv / sc * k * 9.0; m = max(m, k);
    edge += k * smoothstep(r * 0.55, r, dl);
    spec += k * smoothstep(r * 0.3, 0.0, length(dv - vec2(-r * 0.36, r * 0.4))); }
  // a mist of the smallest, which only catch a little light
  vec2 gm = p * 70.0; vec2 im = floor(gm); float hm = hash(im + 41.0);
  float mist = step(0.86, hm) * 0.4 * smoothstep(0.2, 0.05, length(fract(gm) - 0.5 - (vec2(hash(im + 1.1), hash(im + 2.2)) - 0.5) * 0.6));
  // drops that run, each leaving a thread behind it
  vec2 g = p * vec2(7.0, 1.3); float col_ = floor(g.x); float hx = hash(vec2(col_, 3.0));
  float y = g.y + uTime * (0.07 + hx * 0.2) + hx * 10.0; float cy = floor(y); float fy = fract(y); float h2 = hash(vec2(col_, cy));
  float fx = fract(g.x) - 0.5 - (h2 - 0.5) * 0.5 - 0.05 * sin(p.y * 17.0 + h2 * 6.0) - 0.02 * sin(p.y * 53.0 + h2 * 9.0);
  vec2 dp = vec2(fx / 7.0, (fy - 0.2) / 1.3); float rr = 0.013 + 0.01 * h2;
  float head = smoothstep(rr, rr * 0.75, length(dp * vec2(1.0, 0.72))) * step(0.6, h2);
  float tw = 0.0035 + 0.003 * h2;
  float trail = smoothstep(tw, tw * 0.4, abs(dp.x)) * smoothstep(0.2, 0.24, fy) * smoothstep(1.0, 0.4, fy) * step(0.6, h2);
  refr += dp * head * 9.0 + vec2(dp.x * 5.0, 0.0) * trail; m = max(m, max(head, trail * 0.7));
  edge += head * smoothstep(rr * 0.5, rr, length(dp * vec2(1.0, 0.72)));
  vec3 behind = lights(p);
  vec3 through = lights(p - refr);
  // the glass itself is fogged a little; a drop, and the thread a running one leaves, are clear
  vec3 col = mix(mix(behind, vec3(0.06, 0.08, 0.12), 0.1), through * 1.5 + 0.02, m);
  col *= 1.0 - 0.28 * min(1.0, edge);
  col += mist * (behind * 0.5 + 0.02);
  col += spec * 0.3 + head * smoothstep(0.006, 0.0, length(dp - vec2(-0.005, 0.007))) * 0.5;
  OUT(col) }`;

export interface Scene {
  name: string;
  /** A plain-CSS likeness: the picker's thumbnail, and what a new tab shows for its first instant. */
  still: string;
  frag: string;
  /** How much of the screen's pixels to draw: soft scenes need few. */
  scale: number;
  /** Milliseconds between frames. */
  pace: number;
}

export const SCENES: Record<string, Scene> = {
  colour: { name: 'Living colour', still: '#1a1d38', frag: COLOUR, scale: 0.5, pace: 48 },
  aurora: {
    name: 'Aurora',
    still: 'radial-gradient(90% 55% at 40% 45%, rgba(60, 220, 150, 0.35), transparent 70%), radial-gradient(70% 40% at 65% 25%, rgba(120, 90, 230, 0.25), transparent 70%), linear-gradient(#050a18, #0b1a2c 75%, #04060c 76%)',
    frag: AURORA,
    scale: 1,
    pace: 48,
  },
  clouds: { name: 'Above the clouds', still: 'linear-gradient(#1c3f86, #6f9bd6 46%, #f3c9a4 56%, #e6e8f2 70%, #aeb8d4)', frag: CLOUDS, scale: 0.8, pace: 48 },
  space: { name: 'Deep space', still: 'linear-gradient(120deg, transparent 30%, rgba(70, 50, 130, 0.5) 50%, transparent 70%), #04050b', frag: SPACE, scale: 1, pace: 48 },
  bokeh: {
    name: 'Bokeh',
    still: 'radial-gradient(22% 34% at 30% 60%, rgba(126, 224, 195, 0.3) 60%, transparent 62%), radial-gradient(16% 26% at 68% 36%, rgba(140, 180, 255, 0.28) 60%, transparent 62%), radial-gradient(12% 20% at 80% 72%, rgba(255, 220, 170, 0.22) 60%, transparent 62%), linear-gradient(#123a44, #0a1a26)',
    frag: BOKEH,
    scale: 0.8,
    pace: 48,
  },
  grid: { name: 'Grid horizon', still: 'linear-gradient(#04080a, #0a1a14 54%, #1d5a3a 57%, #0c2418 60%, #06100b)', frag: GRID, scale: 1, pace: 32 },
  paper: { name: 'Paper and light', still: 'linear-gradient(115deg, transparent 52%, rgba(255, 236, 200, 0.14) 53% 62%, transparent 63%), radial-gradient(120% 100% at 25% 20%, #c9a878, transparent 70%), #6d533a', frag: PAPER, scale: 1, pace: 64 },
  rain: {
    name: 'Rain on glass',
    still: 'radial-gradient(18% 26% at 28% 55%, rgba(255, 176, 96, 0.4), transparent 70%), radial-gradient(18% 26% at 68% 48%, rgba(96, 176, 255, 0.34), transparent 70%), radial-gradient(14% 20% at 50% 62%, rgba(255, 106, 112, 0.3), transparent 70%), linear-gradient(#101826, #0a0e16)',
    frag: RAIN,
    scale: 1,
    pace: 32,
  },
};

/** The scenes a person picks by name ('colour' is reached through the colour backdrops instead). */
export const SCENE_IDS = Object.keys(SCENES).filter((id) => id !== 'colour');

interface Program {
  prog: WebGLProgram;
  at: Record<string, WebGLUniformLocation | null>;
}

let gl: WebGLRenderingContext | null | undefined;
const programs = new Map<string, Program | null>();
let showing: string | null = null;
let palette: Palette | null = null;
let running = false;
let frame = 0;
let last = 0;
let clock = 0;
let quality = 1;
let slow = 0;
let lastTick = 0;
/** The shortest gap between two frames seen so far: the screen's own beat, which is not this page being slow. */
let beat = 1000;
/** The most pixels drawn along the longer side. */
const LONG_SIDE = 1920;

const canvas = (): HTMLCanvasElement => $('wp-scene') as HTMLCanvasElement;

function program(id: string): Program | null {
  const cached = programs.get(id);
  if (cached !== undefined) return cached;
  const c = canvas();
  if (gl === undefined) {
    gl = c.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power' });
    if (gl) {
      // One big triangle covers the screen.
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    }
  }
  const g = gl;
  let made: Program | null = null;
  if (g) {
    const compile = (type: number, src: string): WebGLShader | null => {
      const s = g.createShader(type);
      if (!s) return null;
      g.shaderSource(s, src);
      g.compileShader(s);
      if (g.getShaderParameter(s, g.COMPILE_STATUS)) return s;
      c.dataset.error = `${id}: ${g.getShaderInfoLog(s) ?? 'shader failed'}`;
      return null;
    };
    const vs = compile(g.VERTEX_SHADER, VERT);
    const fs = compile(g.FRAGMENT_SHADER, HEAD + SCENES[id].frag);
    const prog = g.createProgram();
    if (vs && fs && prog) {
      g.attachShader(prog, vs);
      g.attachShader(prog, fs);
      g.bindAttribLocation(prog, 0, 'p');
      g.linkProgram(prog);
      if (g.getProgramParameter(prog, g.LINK_STATUS)) {
        const at: Program['at'] = {};
        for (const name of ['uRes', 'uTime', 'uDay', 'uA', 'uB', 'uC', 'uBg']) at[name] = g.getUniformLocation(prog, name);
        made = { prog, at };
      } else c.dataset.error = `${id}: ${g.getProgramInfoLog(prog) ?? 'link failed'}`;
    }
  }
  programs.set(id, made);
  return made;
}

/** How far into the day it is, for the scenes with a sky: 0 at night, 1 through the middle of the day. */
function daylight(): number {
  const asked = canvas().dataset.day;
  if (asked) return Number(asked);
  const now = new Date();
  const h = now.getHours() + now.getMinutes() / 60;
  return Math.max(0, Math.min(1, Math.sin(((h - 6) / 12) * Math.PI) * 2 + 0.3));
}

function draw(): void {
  const id = showing;
  const made = id ? program(id) : null;
  if (!gl || !id || !made) return;
  const c = canvas();
  const scene = SCENES[id];
  // Drawn in the screen's own pixels, not the page's: a phone has about three to each of the page's, and a
  // picture a third the size, stretched, shows its squares. The long side stops at LONG_SIDE all the same.
  const dpr = window.devicePixelRatio || 1;
  const scale = Math.min(dpr, LONG_SIDE / Math.max(c.clientWidth, c.clientHeight, 1)) * scene.scale * quality;
  const w = Math.max(2, Math.round(c.clientWidth * scale));
  const h = Math.max(2, Math.round(c.clientHeight * scale));
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
  gl.viewport(0, 0, w, h);
  gl.useProgram(made.prog);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.uniform2f(made.at.uRes, w, h);
  // The scene lab (test/scenes.mjs) asks for an exact moment, to lay frames side by side.
  gl.uniform1f(made.at.uTime, c.dataset.clock ? Number(c.dataset.clock) : clock);
  gl.uniform1f(made.at.uDay, daylight());
  const pal = palette ?? [rgb('#4f63e6'), rgb('#a05ad0'), rgb('#f0875a'), rgb('#1a1d38')];
  gl.uniform3f(made.at.uA, ...pal[0]);
  gl.uniform3f(made.at.uB, ...pal[1]);
  gl.uniform3f(made.at.uC, ...pal[2]);
  gl.uniform3f(made.at.uBg, ...pal[3]);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

function loop(t: number): void {
  if (!running || !showing) return;
  frame = requestAnimationFrame(loop);
  // A device this slows down gets a smaller picture, stretched (the same rule as the sky's).
  const gap = t - lastTick;
  lastTick = t;
  // Slow is a frame that took half as long again as this screen's beat. A screen that only ever gives
  // thirty frames a second (a phone saving power) is not slow by that measure, where a fixed limit said it was.
  if (gap > 4 && gap < beat) beat = gap;
  const late = Math.max(25, beat * 1.5);
  if (gap > late && gap < 200) slow++;
  else if (gap <= late) slow = Math.max(0, slow - 0.25);
  if (slow > 45 && quality > 0.45) {
    quality *= 0.8;
    slow = 0;
    canvas().dataset.quality = quality.toFixed(2);
  }
  if (t - last < SCENES[showing].pace) return;
  clock += Math.min(0.1, (t - last) / 1000);
  last = t;
  draw();
}

/**
 * Shows a scene, or none. `colours` are for 'colour'. With `move` off (or the system asking for less
 * motion) one still frame is drawn.
 */
export function showScene(id: string | null, move = true, colours: Palette | null = null): void {
  const c = canvas();
  const known = id && SCENES[id] ? id : null;
  palette = colours;
  if (!known || !program(known)) {
    showing = null;
    running = false;
    cancelAnimationFrame(frame);
    c.classList.remove('on');
    delete c.dataset.scene;
    return;
  }
  if (showing !== known && clock === 0) clock = 40;
  showing = known;
  c.dataset.scene = known;
  c.classList.add('on');
  const moving = move && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (moving && !running) {
    running = true;
    last = performance.now();
    frame = requestAnimationFrame(loop);
  } else if (!moving) {
    running = false;
    cancelAnimationFrame(frame);
  }
  draw();
}

export function initScenes(): void {
  new ResizeObserver(() => {
    if (showing) draw();
  }).observe(canvas());
}
