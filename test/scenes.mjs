// The scene lab: the live backdrops on a bare page, with nothing of Limen Tab in front of them.
//
//   node test/scenes.mjs <out>                 writes <out>/index.html to open and watch (keys below)
//   node test/scenes.mjs <out> --frames        also saves frames of every scene at set moments
//     --size=1920x1080 --dpr=1                 the screen to pretend to be (a phone: --size=412x915 --dpr=2.625)
//     --times=40,41,42,44,48                   the moments, in the scene's own seconds
//     --only=rain,aurora                       just these scenes
//
// In the page: 1-8 picks a scene, space stops and starts it, d flips day and night.
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const args = process.argv.slice(2);
const out = path.resolve(args.find((a) => !a.startsWith('--')) ?? 'scene-lab');
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;
const [W, H] = opt('size', '1920x1080').split('x').map(Number);
const DPR = Number(opt('dpr', '1'));
const TIMES = opt('times', '40,41,42,44,48').split(',').map(Number);
const ONLY = opt('only', '').split(',').filter(Boolean);
const PORT = 9371;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

mkdirSync(out, { recursive: true });
await build({ entryPoints: ['src/scenes.ts'], bundle: true, format: 'iife', globalName: 'Lab', outfile: path.join(out, 'scenes.js'), logLevel: 'error' });
writeFileSync(
  path.join(out, 'index.html'),
  `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Scene lab</title>
<style>html, body { margin: 0; height: 100%; background: #000; overflow: hidden; }
#wp-scene { position: fixed; inset: 0; width: 100%; height: 100%; }
#tag { position: fixed; left: 12px; bottom: 10px; font: 12px system-ui; color: #fff8; }</style>
<canvas id="wp-scene"></canvas><div id="tag"></div>
<script src="scenes.js"></script>
<script>
  const ids = Lab.SCENE_IDS.concat('colour'); let at = 0, moving = true;
  const c = document.getElementById('wp-scene');
  window.show = (id, move = moving) => { at = Math.max(0, ids.indexOf(id)); Lab.showScene(ids[at], move); document.getElementById('tag').textContent = (at + 1) + '  ' + Lab.SCENES[ids[at]].name + '   ' + c.width + 'x' + c.height; };
  Lab.initScenes(); show(new URLSearchParams(location.search).get('scene') ?? ids[0]);
  addEventListener('keydown', (e) => {
    if (e.key === ' ') { moving = !moving; show(ids[at]); }
    else if (e.key === 'd') { c.dataset.day = c.dataset.day === '1' ? '0' : '1'; show(ids[at]); }
    else if (+e.key >= 1 && +e.key <= ids.length) show(ids[+e.key - 1]);
  });
  setInterval(() => show(ids[at]), 1000);
</script>`,
);
console.log('lab: ' + path.join(out, 'index.html'));
if (!args.includes('--frames')) process.exit(0);

const profile = path.join(out, 'profile');
rmSync(profile, { recursive: true, force: true });
const edge = spawn(
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  [`--user-data-dir=${profile}`, `--remote-debugging-port=${PORT}`, '--headless=new', '--no-first-run', '--disable-sync', '--disable-features=msImplicitSignin,msEdgeImplicitSignIn', `--window-size=${W},${H}`, 'about:blank'],
  { stdio: 'ignore' },
);
const base = `http://127.0.0.1:${PORT}`;
try {
  for (let i = 0; ; i++) {
    try {
      await (await fetch(base + '/json/version')).json();
      break;
    } catch {
      if (i > 40) throw new Error('Edge did not open its debugging port');
      await sleep(250);
    }
  }
  const target = await (await fetch(`${base}/json/new?${encodeURIComponent(pathToFileURL(path.join(out, 'index.html')).href)}`, { method: 'PUT' })).json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let n = 0;
  const waiting = new Map();
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    waiting.get(msg.id)?.(msg);
    waiting.delete(msg.id);
  };
  const send = (method, params = {}) => new Promise((resolve) => (waiting.set(++n, resolve), ws.send(JSON.stringify({ id: n, method, params }))));
  const run = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true })).result?.result?.value;
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: DPR, mobile: false });
  for (let i = 0; i < 40 && !(await run('typeof Lab === "object" && typeof show === "function"')); i++) await sleep(150);
  const ids = (await run('Lab.SCENE_IDS.concat("colour")')).filter((id) => !ONLY.length || ONLY.includes(id));
  const tag = `${W}x${H}@${DPR}`;
  for (const id of ids) {
    for (const t of TIMES) {
      const got = await run(`(() => { const c = document.getElementById('wp-scene'); c.dataset.clock = '${t}'; document.getElementById('tag').style.display = 'none'; moving = false; show('${id}', false); return c.dataset.error ?? (c.width + 'x' + c.height); })()`);
      await sleep(250);
      const r = await send('Page.captureScreenshot', { format: 'png' });
      writeFileSync(path.join(out, `${id}-${tag}-t${String(t).replace('.', '_')}.png`), Buffer.from(r.result.data, 'base64'));
      if (t === TIMES[0]) console.log(`${id}: canvas ${got}`);
    }
  }
} finally {
  edge.kill();
  await sleep(500);
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}
