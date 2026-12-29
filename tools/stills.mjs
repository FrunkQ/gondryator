// Exact stills, fast, even on a machine with no GPU: fast-forwards the show at thumbnail size, stops
// its clock at each chosen moment, then draws that one frame at full size and takes the picture.
//   npm run build && node tools/stills.mjs --at 20,33,50.5 [--pack star-guitar] [--query "viz=45"]
//     [--look yaw,pitch] [--w 1920 --h 1080] [--out shots] [--file song.mp3] [--run 1.2] [--webgpu]
// --run: how many seconds of show to play before each still (trails, eased looks and flying things
// need a run-up). --burst n: n stills, one show frame apart, for checking motion. --ui keeps the HUD.
// --gpu: use this machine's graphics card instead of software rendering, in the installed Chrome (or
// CHROME=path). On a laptop with two it asks for the fast one; --gpu low takes the other. It prints which
// card drew the pictures and stops if that is a software renderer. (--headed shows the browser.)
// WebGL2 goes through Vulkan there: Direct3D's shader compiler froze the page for over a minute.
// --jobs n: that many pages at once, sharing out the moments (2 or 3 is quicker on a real card).
// Exit code 1 if the page logged an error.
import { chromium } from 'playwright-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const has = k => args.includes('--' + k);
const root = arg('root', 'dist'), out = arg('out', 'shots'), file = arg('file', null);
const W = Number(arg('w', 1920)), H = Number(arg('h', 1080));
const at = arg('at', '20').split(',').map(Number);
const run = Number(arg('run', 1.2)), burst = Number(arg('burst', 1));
const q = ['virtual', 'quick', 'nodyno', 'nodeep', has('webgpu') ? '' : 'webgl', file ? '' : 'demo', arg('pack', '') && 'pack=' + arg('pack'), arg('query', '')].filter(Boolean).join('&');
fs.mkdirSync(out, { recursive: true });
if (!fs.existsSync(path.join(root, 'index.html'))) { console.error(`No build in ${root}/: run npm run build first.`); process.exit(2); }

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  const f = path.join(root, p);
  if (!fs.existsSync(f)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': types[path.extname(f)] ?? 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
}).listen(0);

const gpu = has('gpu'), low = arg('gpu') === 'low';
const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  channel: gpu && !process.env.CHROME ? 'chrome' : undefined,
  headless: !has('headed'),
  args: ['--autoplay-policy=no-user-gesture-required', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu',
    ...(!gpu ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--use-webgpu-adapter=swiftshader']
      : low ? ['--force_low_power_gpu', '--use-webgpu-power-preference=default-low-power']
        : ['--force_high_performance_gpu', '--use-webgpu-power-preference=default-high-performance']),
    ...(gpu && !has('webgpu') ? ['--use-angle=vulkan'] : [])],
});
const small = { width: Math.round(W / 6), height: Math.round(H / 6) };
const errors = [];
const t0 = Date.now(), secs = () => ((Date.now() - t0) / 1000).toFixed(0) + 's';
const look = arg('look', null)?.split(',').map(Number);

/** Which graphics card this page really draws with. */
const card = page => page.evaluate(async webgpu => {
  if (webgpu) {
    const i = (await navigator.gpu?.requestAdapter())?.info;
    return i ? `WebGPU: ${[i.vendor, i.architecture, i.description].filter(Boolean).join(' ')}` : 'WebGPU: none';
  }
  const g = document.createElement('canvas').getContext('webgl2'), e = g?.getExtension('WEBGL_debug_renderer_info');
  return 'WebGL2: ' + (g ? g.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : g.RENDERER) : 'none');
}, has('webgpu'));

/** One page rides through its share of the moments: [time, number in the list]. */
async function ride(mine, first) {
  const page = await browser.newPage({ viewport: small });
  page.setDefaultTimeout(900000);
  page.on('console', m => { const l = m.text(); if (m.type() === 'error' && !l.includes('404') && !/^(INFO|W\d{4}|I\d{4})[: ]/.test(l)) { errors.push(l); console.error('[error]', l.slice(0, 1500)); } });
  page.on('pageerror', e => { errors.push(e.message); console.error('[pageerror]', e.message.slice(0, 600)); });
  await page.goto(`http://localhost:${server.address().port}/?${q}`);
  if (first) {
    const c = await card(page);
    console.log(c);
    if (gpu && /swiftshader|software|basic render|llvmpipe|none$/i.test(c)) { console.error('Not a graphics card. Try --headed, or CHROME=path to a full Chrome.'); process.exit(2); }
  }
  if (file) await page.setInputFiles('#file', file);
  await page.waitForFunction(() => window.__gondry?.phase === 'run' && window.app.score?.final, null, { polling: 100 });
  if (first) console.log(`riding after ${secs()} on ${await page.evaluate(() => window.__gondry.backend + ' (' + window.__gondry.sections.map(x => x.label + '@' + x.t.toFixed(1)).join(' ') + ')')}`);
  // --eval: a line of script to run in the page first (to switch something off and see what it did).
  if (arg('eval', null)) await page.evaluate(arg('eval'));
  // The clock only moves while __go is above zero (frames of 1/30 s).
  await page.evaluate(() => {
    const p = window.app.player, tick = p.tick.bind(p);
    window.__go = 0; window.__frames = 0;
    p.tick = dt => { window.__frames++; if (window.__go > 0) { window.__go--; tick(dt); } };
  });
  const frames = n => page.evaluate(k => { window.__f0 = window.__frames + k; }, n).then(() => page.waitForFunction(() => window.__frames >= window.__f0, null, { polling: 30 }));
  if (!has('ui')) await page.addStyleTag({ content: 'body > *:not(canvas) { visibility: hidden !important; } canvas { visibility: visible !important; }' });
  for (const [t, n] of mine) {
    await page.setViewportSize(small);
    await page.evaluate(([t, look]) => {
      window.app.seek(t);
      if (look) { const l = window.app.look; l.targetYaw = look[0] * Math.PI / 180; l.targetPitch = (look[1] ?? 0) * Math.PI / 180; l.yaw = l.targetYaw; l.pitch = l.targetPitch; }
    }, [Math.max(0, t - run), look]);
    await page.evaluate(k => { window.__go = k; }, Math.round(run * 30));
    await page.waitForFunction(() => window.__go === 0, null, { polling: 30 });
    await page.setViewportSize({ width: W, height: H });
    for (let b = 0; b < burst; b++) {
      if (b) await page.evaluate(() => { window.__go = 1; });
      await frames(3);
      const name = `${out}/${String(n * burst + b + 1).padStart(2, '0')}-${t}s${burst > 1 ? '-' + b : ''}.png`;
      await page.screenshot({ path: name, timeout: 900000 });
      console.log(name, secs(), await page.evaluate(() => JSON.stringify({ s: +window.__gondry.s.toFixed(2), yaw: window.__gondry.yaw, objects: window.__gondry.objects, viz: window.__gondry.viz })));
    }
  }
  await page.close();
}
const jobs = Math.min(at.length, Number(arg('jobs', 1)));
await Promise.all(Array.from({ length: jobs }, (_, j) => ride(at.map((t, i) => [t, i]).filter(([, i]) => i % jobs === j), j === 0)));
await browser.close();
server.close();
process.exit(errors.length ? 1 : 0);
