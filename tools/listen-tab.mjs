// Listen along's recorder (src/audio/listen.ts) with the browser's real tab sharing: one tab plays a made-up
// song, another records it through Chromium's own "share this tab", and the recording is compared with what
// was played, stretch by stretch. (tools/listen-along.mjs checks the handover of songs with a pretend tab.)
//   xvfb-run -a node tools/listen-tab.mjs [--sec 60] [--rate 48000 (the page's own rate)] [--stall 700 (freeze the page this many ms every 4 s)]
// Chromium keeps shared sound in step with its own clock by resampling it very slightly, so the copy drifts
// by a few samples; a longer slip, or a stretch found nowhere near, is torn sound. Exits 1 if the recorder adds any.
// The fallback recorder (for browsers that can't read a tab directly) takes the same sound at the same time, to compare:
// damage in both at the same moment is the machine being too busy to play or share the sound, not the recorder.
// Run it on its own, for the same reason.
import { createServer } from 'vite';
import { chromium } from 'playwright-core';
import fs from 'node:fs';

const args = process.argv.slice(2), arg = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const sec = Number(arg('sec', 60)), stall = Number(arg('stall', 0));
const blank = { name: 'blank', configureServer(s) { s.middlewares.use((q, r, next) => /^\/(player|recorder)$/.test(q.url) ? (r.setHeader('content-type', 'text/html'), r.end(`<title>${q.url.slice(1).toUpperCase()}</title><button>go</button>`)) : next()); } };
const vite = await createServer({ plugins: [blank], server: { port: 0, hmr: false, watch: null }, logLevel: 'error' });
await vite.listen();
const at = `http://localhost:${vite.httpServer.address().port}`;
const box = '/opt/pw-browsers/chromium';
const browser = await chromium.launch({
  headless: false, executablePath: process.env.CHROME ?? (fs.existsSync(box) ? box : undefined),
  args: ['--autoplay-policy=no-user-gesture-required', '--auto-select-tab-capture-source-by-title=PLAYER'],
});
const ctx = await browser.newContext();
// The same song in both tabs: a wandering tune with no repeats, all below 1200 Hz so a tiny drift hardly shows.
await ctx.addInitScript(() => {
  window.song = (sec, sr) => {
    const x = new Float32Array(Math.round(sec * sr));
    let r = 7; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
    for (let v = 0; v < 3; v++) for (let t = 0; t < sec;) {
      const d = 0.15 + rnd() * 0.5, f = 90 * 2 ** (rnd() * 3.6), n = Math.floor(d * sr), o = Math.floor(t * sr);
      for (let i = 0; i < n && o + i < x.length; i++) x[o + i] += 0.2 * Math.sin(2 * Math.PI * f * i / sr) * Math.min(1, i / 300, (n - i) / 300);
      t += d;
    }
    return x;
  };
});
const player = await ctx.newPage(); await player.goto(`${at}/player`);
const page = await ctx.newPage(); page.on('pageerror', e => console.error('[pageerror]', e.message)); page.on('console', m => m.type() === 'warning' && console.log('  [warn]', m.text()));
await page.goto(`${at}/recorder`);
await page.evaluate(rate => { document.querySelector('button').onclick = async () => {
  const { ListenAlong } = await import('/src/audio/listen.ts');
  window.ac = new AudioContext(rate ? { sampleRate: rate } : {});
  const share = navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
  let stream;
  navigator.mediaDevices.getDisplayMedia = async o => stream = await share(o);
  const l = await ListenAlong.start(window.ac);
  if (typeof l !== 'string') {
    navigator.mediaDevices.getDisplayMedia = async () => stream.clone();
    const direct = window.MediaStreamTrackProcessor;
    window.MediaStreamTrackProcessor = undefined;
    window.old = await ListenAlong.start(window.ac);
    window.MediaStreamTrackProcessor = direct;
  }
  window.l = l;
}; }, Number(arg('rate', 0)));
await page.click('button');
await page.waitForFunction(() => window.l);
const why = await page.evaluate(() => typeof window.l === 'string' ? window.l : null);
if (why) { console.error('could not share:', why); process.exit(2); }
if (stall) await page.evaluate(ms => setInterval(() => { const t = performance.now(); while (performance.now() - t < ms); }, 4000), stall);
await player.evaluate(sec => {
  const c = new AudioContext(), b = c.createBuffer(1, Math.round(sec * c.sampleRate), c.sampleRate), s = c.createBufferSource();
  b.copyToChannel(window.song(sec, c.sampleRate), 0); s.buffer = b; s.connect(c.destination); s.start(c.currentTime + 1);
}, sec);
await player.bringToFront(); // (so the recorder is hidden, as it is in use)
await page.waitForFunction(() => window.l.waiting > 0 && window.old.waiting > 0, null, { timeout: (sec + 25) * 1000, polling: 500 });
const compare = which => page.evaluate(async ({ sec, which }) => {
  const audio = await window[which].peek().reel.audio(), a = audio.getChannelData(0), sr = audio.sampleRate, b = window.song(sec, sr), len = 2400;
  const err = (i, l) => { let e = 0, p = 1e-9; for (let k = 0; k < len; k += 5) { const x = b[i + k] ?? 0, d = (a[i + k + l] ?? 0) - x; e += d * d; p += x * x; } return e / p; };
  const find = (i, near, w) => { let best = 0, low = 1e9; for (let l = near - w; l <= near + w; l++) { const e = err(i, l); if (e < low) { low = e; best = l; } } return [best, low]; };
  let lag = null, bad = 0; const jumps = [];
  for (let i = sr; i + sr < b.length; i += len) {
    let [l, e] = lag === null ? find(i, 0, 9000) : find(i, lag, 12);
    if (e > 0.03 && lag !== null) { [l, e] = find(i, lag, 5000); if (e < 0.03) jumps.push({ by: l - lag, at: +(i / sr).toFixed(1) }); }
    if (e > 0.03) bad++; else lag = l;
  }
  return { recorded: audio.duration, rate: sr, torn: +(bad * len / sr).toFixed(2), jumps };
}, { sec, which });
const r = await compare('l'), old = await compare('old');
console.log('direct:  ', JSON.stringify(r));
console.log('fallback:', JSON.stringify(old));
await browser.close(); await vite.close();
const own = r.jumps.filter(j => !old.jumps.some(k => Math.abs(k.at - j.at) < 0.5));
const ok = !own.length && r.torn <= old.torn + 0.06 && Math.abs(r.recorded - sec) < 0.7;
console.log(ok ? 'OK: the recorder adds no damage of its own' : 'FAILED: torn sound');
process.exit(ok ? 0 : 1);
