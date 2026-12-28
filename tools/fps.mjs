// Real frame rates: plays the demo song in real time at full size on this machine's graphics card and
// times the frames at chosen moments, with the frame-rate limit off and the quality governor held still
// (so the numbers say what a frame costs, and 60 fps means under 16.7 ms).
//   npm run build && node tools/fps.mjs [--pack star-guitar,minterator] [--at 5,30,43,55] [--secs 4]
//     [--gpu low] [--webgl] [--w 1920 --h 1080] [--query "..."] [--look yaw,pitch] [--root dist] [--json out.json]
// Run it with nothing else using the card. A slow frame (over 25 ms) is counted separately: those are
// the hitches a rider sees. --governed leaves the governor on and shows where it settles.
import { chromium } from 'playwright-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const has = k => args.includes('--' + k);
const root = arg('root', 'dist'), W = Number(arg('w', 1920)), H = Number(arg('h', 1080)), secs = Number(arg('secs', 4));
const at = arg('at', '5,30,43,55').split(',').map(Number);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  const f = path.join(root, p);
  if (!fs.existsSync(f)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': types[path.extname(f)] ?? 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
}).listen(0);

const low = arg('gpu') === 'low';
const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  channel: process.env.CHROME ? undefined : 'chrome',
  headless: !has('headed'),
  args: ['--autoplay-policy=no-user-gesture-required', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu', '--mute-audio',
    ...(has('capped') ? [] : ['--disable-gpu-vsync', '--disable-frame-rate-limit']),
    ...(low ? ['--force_low_power_gpu', '--use-webgpu-power-preference=default-low-power'] : ['--force_high_performance_gpu', '--use-webgpu-power-preference=default-high-performance']),
    ...(has('webgl') ? ['--use-angle=vulkan'] : [])],
});
const all = [];
for (const pack of arg('pack', 'star-guitar,minterator').split(',')) {
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  page.setDefaultTimeout(240000);
  page.on('pageerror', e => console.error('[pageerror]', e.message.slice(0, 400)));
  const t0 = Date.now();
  await page.goto(`http://localhost:${server.address().port}/?${['demo', 'quick', 'nodyno', 'nodeep', 'pack=' + pack, has('webgl') ? 'webgl' : '', arg('query', '')].filter(Boolean).join('&')}`);
  await page.waitForFunction(() => window.__gondry?.phase === 'run' && window.app.score?.final, null, { polling: 200 });
  const card = await page.evaluate(async () => {
    const b = window.app.world.renderer.backend;
    const i = b.device?.adapterInfo ?? (b.device && (await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }))?.info);
    if (i) return `WebGPU: ${[i.vendor, i.architecture, i.description].filter(Boolean).join(' ')}`;
    const g = b.gl, e = g?.getExtension('WEBGL_debug_renderer_info');
    return 'WebGL2: ' + g?.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : g.RENDERER);
  });
  console.log(`\n${pack} · ${card} · ready in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  if (!has('governed')) await page.evaluate(() => { const w = window.app.world; w.adaptQuality = () => {}; });
  if (has('warmed')) await page.waitForFunction(() => window.app.world.warmPending === 0, null, { timeout: 60000, polling: 200 }).catch(() => console.log('  (shaders still building)'));
  for (const t of at) {
    const r = await page.evaluate(async ([t, secs, look]) => {
      if (look) { const l = window.app.look; l.targetYaw = l.yaw = look[0] * Math.PI / 180; l.targetPitch = l.pitch = (look[1] ?? 0) * Math.PI / 180; }
      const raf = () => new Promise(r => requestAnimationFrame(r));
      window.app.seek(t);
      const w0 = performance.now();
      while (performance.now() - w0 < 1500) await raf(); // the scene settles
      const d = [];
      let last = await raf();
      const start = last;
      while (last - start < secs * 1000) { const n = await raf(); d.push(n - last); last = n; }
      d.sort((a, b) => a - b);
      const q = f => d[Math.min(d.length - 1, Math.floor(d.length * f))];
      const w = window.app.world;
      return { t, ms: +(d.reduce((a, b) => a + b, 0) / d.length).toFixed(2), median: +q(0.5).toFixed(2), p95: +q(0.95).toFixed(2), worst: +q(1).toFixed(1), slow: d.filter(x => x > 25).length, frames: d.length, s: +window.__gondry.s.toFixed(1), px: +w.pixelRatio.toFixed(2), objects: window.__gondry.objects };
    }, [t, secs, arg('look', null)?.split(',').map(Number)]);
    all.push({ pack, card, ...r });
    console.log(`  ${String(t).padStart(5)} s  ${(1000 / r.ms).toFixed(0).padStart(4)} fps  mean ${r.ms} ms  p95 ${r.p95}  worst ${r.worst}  slow ${r.slow}/${r.frames}  pixels x${r.px}  ${r.objects ?? 0} objects`);
  }
  await page.close();
}
if (arg('json', null)) fs.writeFileSync(arg('json'), JSON.stringify(all, null, 1));
await browser.close();
server.close();
process.exit(0);
