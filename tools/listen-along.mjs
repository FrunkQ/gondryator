// Listen along, checked without a streaming service: a made-up "tab" plays songs of very different
// lengths with short gaps, and this reports what was recorded (is any sound missing?), when each ride
// left, how far behind the tab it was, and how much of the next song was ready by then.
//   npm run build, then node tools/listen-along.mjs [--songs 40,75,30,30,60] [--gap 1.2] [--pack minterator]
//     [--query "deep=force"] [--stall 700 (freeze the page this many ms every 4 s, as a shader build can)] [--hide 50,90 (the page is hidden between these seconds)] [--limit 900]
// Real time: it takes as long as the songs do, and a little more. Exits 1 if a song was lost, cut or out of order.
import { chromium } from 'playwright-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const root = arg('root', 'dist');
const songs = arg('songs', '40,75,30,30,60').split(',').map(Number), gap = Number(arg('gap', 1.2));
const hide = arg('hide', '').split(',').filter(Boolean).map(Number);
const limit = Number(arg('limit', 900));
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  const f = path.join(root, p);
  if (!fs.existsSync(f)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': types[path.extname(f)] ?? 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
}).listen(0);
const box = '/opt/pw-browsers/chromium';
const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? (fs.existsSync(box) ? box : undefined),
  args: ['--autoplay-policy=no-user-gesture-required', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
const errors = [];
page.on('pageerror', e => { errors.push(e.message); console.error('[pageerror]', (e.stack ?? e.message).slice(0, 500)); });
page.on('crash', () => { console.error('FAILED: the page crashed'); process.exit(1); });
page.on('console', m => { if (m.type() === 'warning' && /playlist|listen/i.test(m.text())) console.log('  [warn]', m.text().slice(0, 200)); });

// The pretend tab: every song a different key and tempo, all scheduled ahead on the audio thread, so a
// busy page cannot disturb what is "played", only what is recorded.
await page.addInitScript(({ songs, gap }) => {
  navigator.mediaDevices.getDisplayMedia = async () => {
    const ctx = new AudioContext(), out = ctx.createMediaStreamDestination(), sr = ctx.sampleRate;
    let at = ctx.currentTime + 6;
    window.tab = { ctx, songs: [] };
    songs.forEach((sec, n) => {
      const b = ctx.createBuffer(2, sec * sr, sr), beat = 60 / (100 + n * 9), root = 110 * 2 ** ((n * 5 % 12) / 12);
      for (let c = 0; c < 2; c++) {
        const d = b.getChannelData(c);
        for (let i = 0; i < d.length; i++) {
          const t = i / sr, u = t % beat, step = Math.floor(t / (beat / 2)), v = (t % (beat / 2));
          const f = root * 2 * 2 ** ([0, 3, 7, 10, 12, 7, 3, 5][step % 8] / 12);
          d[i] = 0.5 * Math.sin(2 * Math.PI * (50 * u + 4 * (1 - Math.exp(-u * 30)))) * Math.exp(-u * 9)
            + 0.18 * Math.sin(2 * Math.PI * root * t) + 0.16 * Math.sin(2 * Math.PI * f * t) * Math.exp(-v * 4);
        }
      }
      const s = ctx.createBufferSource();
      s.buffer = b; s.connect(out); s.start(at);
      window.tab.songs.push({ from: at, to: at + sec, audio: b.getChannelData(0) });
      at += sec + gap;
    });
    const track = document.createElement('canvas').captureStream(1).getVideoTracks()[0];
    return new MediaStream([track, ...out.stream.getAudioTracks()]);
  };
}, { songs, gap });

await page.goto(`http://localhost:${server.address().port}/?webgl&nostart&nodyno&pack=${arg('pack', 'minterator')}&${arg('query', 'nodeep')}`);
await page.waitForFunction(() => window.app?.world?.opened, null, { timeout: 180000 });
await page.evaluate(() => document.querySelector('#listen').click());
await page.waitForFunction(() => window.tab?.songs.length);
if (arg('stall', null)) await page.evaluate(ms => setInterval(() => { const t = performance.now(); while (performance.now() - t < ms); }, 4000), Number(arg('stall')));

/**
 * Seconds of a recording that do not match what the tab played (in the page): dropped, repeated or
 * shuffled sound. Each short stretch is looked for near where the last one was found; one that is
 * nowhere near is damage, and so is a long jump. (A slip of 10 ms or so is the browser handing the stream over.)
 */
function torn(n) {
  const a = window.app.player.buffer.getChannelData(0), b = window.tab.songs[n].audio, sr = window.app.player.buffer.sampleRate, len = 1536;
  const err = (i, l) => { let e = 0, p = 1e-9; for (let k = 0; k < len; k += 3) { const x = b[i + k] ?? 0, d = (a[i + k + l] ?? 0) - x; e += d * d; p += x * x; } return e / p; };
  const find = (i, near, w) => { let best = 0, low = 1e9; for (let l = near - w; l <= near + w; l++) { const e = err(i, l); if (e < low) { low = e; best = l; } } return [best, low]; };
  let lag = null, bad = 0, jumps = 0; const by = [];
  for (let i = sr; i + sr < Math.min(a.length, b.length); i += len) {
    let [l, e] = lag === null ? find(i, 0, 9000) : find(i, lag, 3);
    if (e > 0.02 && lag !== null) { [l, e] = find(i, lag, 9000); if (e < 0.02) { jumps++; by.push(l - lag); } }
    if (e > 0.02) bad++; else lag = l;
  }
  return { sec: bad * len / sr, jumps, by };
}

const rides = [];
let last = '', began = Date.now(), hidden = false;
while ((Date.now() - began) / 1000 < limit) {
  await page.waitForTimeout(200);
  const st = await page.evaluate(() => {
    const a = window.app, d = a.player.buffer?.duration ?? 0;
    return { now: window.tab.ctx.currentTime, phase: a.phase, playing: a.player.playing, title: a.trackInfo.title, dur: d, deep: a.deep?.status, final: a.score?.final };
  });
  const el = (Date.now() - began) / 1000;
  if (hide.length && !hidden && el > hide[0] && el < hide[1]) {
    hidden = true;
    console.log(`  ${el.toFixed(0)}s: page hidden`);
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { get: () => true, configurable: true });
      const raf = window.requestAnimationFrame, held = [];
      window.requestAnimationFrame = f => (held.push(f), held.length);
      window.unhide = () => { delete document.hidden; window.requestAnimationFrame = raf; held.forEach(f => raf(f)); document.dispatchEvent(new Event('visibilitychange')); };
      document.dispatchEvent(new Event('visibilitychange'));
    });
  } else if (hidden && el > hide[1]) { hidden = false; hide.length = 0; console.log(`  ${el.toFixed(0)}s: page shown`); await page.evaluate(() => window.unhide()); }
  const key = st.title;
  if (key && key !== last && (st.phase === 'title' || st.phase === 'run')) { last = key; rides.push({ title: key, boarded: st.now }); }
  const r = rides[rides.length - 1];
  if (r && st.phase === 'run' && st.playing && r.left === undefined) {
    const tab = await page.evaluate(() => window.tab.songs.map(x => ({ from: x.from, to: x.to })));
    r.torn = await page.evaluate(torn, rides.length - 1);
    Object.assign(r, { left: st.now, dur: st.dur, parsed: st.final, deep: st.deep });
    const n = rides.length - 1, want = songs[n], prevEnd = n ? rides[n - 1].left + rides[n - 1].dur : 0;
    r.missing = want - st.dur;
    // The soonest it could have left: once it was recorded, and once the ride before it was over.
    r.wait = st.now - Math.max(tab[n]?.to ?? 0, prevEnd);
    r.behind = st.now - (tab[n]?.from ?? 0);
    console.log(`ride ${n + 1}: ${st.dur.toFixed(1)}s of ${want}s recorded, left ${r.wait.toFixed(1)}s after it could have, ${r.behind.toFixed(0)}s behind the tab, ${r.torn.sec.toFixed(1)}s of it damaged, ${r.torn.jumps} jumps${r.torn.jumps ? ` (${r.torn.by.join(", ")} samples)` : ""}${st.deep ? ' · ' + st.deep : ''}`);
  }
  if (rides.length >= songs.length && r.left !== undefined && rides.length === songs.length) break;
}
await browser.close(); server.close();
const bad = rides.filter(r => r.left === undefined || Math.abs(r.missing) > 0.5 || r.torn.sec > 0.2 || r.torn.by.some(j => Math.abs(j) > 1000));
if (rides.length !== songs.length || bad.length || errors.length) { console.error(`FAILED: ${rides.length} of ${songs.length} rides, ${bad.length} with sound missing or added, ${errors.length} page errors`); process.exit(1); }
console.log('OK: every song came through whole and in order');
process.exit(0);
