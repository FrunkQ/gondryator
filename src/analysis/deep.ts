// Deep listen, the main-thread half: runs Basic Pitch (deep.worker.ts) over the song after the
// fast parse and swaps its notes in for the fast parser's melody and bass notes.
//
// The swap has to be safe while the song plays. Renderers walk score.events with pointers, so
// a window of notes is only spliced into the live score when it starts well ahead of the
// playhead (MARGIN seconds: further than anything is scheduled ahead). Windows the music has
// already reached are kept aside, and when the whole song is done a fully upgraded copy is saved
// to the cache, so the next ride on this song is deep from the first note.
//
// What becomes what (the score keeps the shape the renderers expect):
//   notes below E3 (MIDI 52)      bass: the lowest note of each chord
//   everything above              the melody: the top note of each chord
//   held notes (1.2 s and over)   also one pad per chord: its lowest note above the bass

import type { Score, ScoreEvent } from '../score/types';
import type { DeepNote } from './deep.worker';
import type { Reel } from '../audio/reel';

const WINDOW = 20;
const MARGIN = 20;
/** Once riding, deep listen rests while it is this many seconds ahead of the music. */
const HOLD = 35;
const BASS_TOP = 52;
const PAD_DUR = 1.2;
/** Deep listen only runs if the system check transcribes at least this many times faster than real time. */
const MIN_SPEED = 1.5;

/**
 * A first, free look at the machine before downloading anything: phones and small machines skip
 * deep listen. Returns the reason to skip, or null to go ahead with the timed check.
 */
export function deepPrecheck(): string | null {
  const nav = navigator as any;
  if (nav.userAgentData?.mobile || /Android|iPhone|iPad/i.test(navigator.userAgent)) return 'a phone or tablet';
  if ((navigator.hardwareConcurrency ?? 8) < 4) return 'fewer than four processor cores';
  if (nav.deviceMemory !== undefined && nav.deviceMemory < 4) return 'less than 4 GB of memory';
  return null;
}

/**
 * One worker for every song: loading the model and building its GPU programs is most of the wait, so it
 * is done once, ahead of time if there is a chance to (`warmDeep`), and the worker is kept.
 */
let shared: Worker | null = null, jobs = 0;
const modelUrl = () => new URL('models/basic-pitch/model.json', document.baseURI).href;
const worker = () => shared ??= new Worker(new URL('./deep.worker.ts', import.meta.url), { type: 'module' });
/** Get the transcriber ready while the rider is still choosing a song. */
export function warmDeep() {
  if (deepPrecheck()) return;
  try { worker().postMessage({ type: 'warm', modelUrl: modelUrl() }); } catch { /* it will say so when it is needed */ }
}

/** Seconds each side of a window that are read with it, so no note is cut in half (as in the worker). */
const PRE = 1, POST = 2;
let asked = 0;
/** Windows being read ahead now, to be told if the worker goes away. */
const answers = new Map<number, (m: { notes: DeepNote[] | null; speed: number }) => void>();

/** The first window of a reel that is all there and not read yet, or null when there is nothing to do for now. */
export function unread(reel: Reel): number | null {
  for (let a = 0; a < reel.sec; a += WINDOW) {
    if (!reel.done && a + WINDOW + POST > reel.sec) return null;
    if (!reel.notes.has(a)) return a;
  }
  return null;
}

/**
 * Read one window of a song that is still to come, and leave its notes on the reel. `gentle` while a ride
 * is under way: a slice at a time, so the frames come first. Resolves to how fast the machine reads
 * (times real time), or 0 if it could not.
 */
export async function readAhead(reel: Reel, a: number, gentle: boolean, minSpeed = MIN_SPEED): Promise<number> {
  const b = Math.min(reel.sec, a + WINDOW), off = Math.max(0, a - PRE);
  const x = reel.mono(off, b + POST);
  if (x.length < reel.rate / 2) { reel.notes.set(a, []); return Infinity; }
  const buf = new AudioBuffer({ length: x.length, numberOfChannels: 1, sampleRate: reel.rate });
  buf.copyToChannel(x as Float32Array<ArrayBuffer>, 0);
  const pcm = await resample(buf, 22050);
  const id = ++asked, w = worker();
  const hear = (ev: MessageEvent) => { if (ev.data.type === 'ahead') answers.get(ev.data.id)?.(ev.data); else if (ev.data.type === 'error' && ev.data.job === undefined) lost(); };
  const lost = () => answers.get(id)?.({ notes: null, speed: 0 });
  w.addEventListener('message', hear);
  w.addEventListener('error', lost);
  const m = await new Promise<{ notes: DeepNote[] | null; speed: number }>(resolve => {
    answers.set(id, resolve);
    w.postMessage({ type: 'ahead', id, pcm, off, a, b, gentle, minSpeed, modelUrl: modelUrl() }, [pcm.buffer]);
  });
  answers.delete(id);
  w.removeEventListener('message', hear);
  w.removeEventListener('error', lost);
  if (m.notes) reel.notes.set(a, m.notes);
  return m.notes ? m.speed : 0;
}

export class DeepListen {
  private job = ++jobs;
  /** Windows read before the fast parse was finished: their notes need its beats, so they wait for it. */
  private early: any[] | null = [];
  get waiting() { return !!this.early; }
  /** The fast parse is done: from here on, notes go into the score as they arrive. */
  parsed() {
    const waiting = this.early ?? [];
    this.early = null;
    for (const m of waiting) this.onMessage(m);
  }

  /** Called after notes from `a` on were spliced into the live score (so the rides re-read them). */
  onSplice?: (a: number) => void;
  backend = '';
  /** 'checking' while the timed system check runs, then 'running', 'done', or 'skipped'. */
  state: 'checking' | 'running' | 'done' | 'skipped' = 'checking';
  /** How many times faster than real time the system check ran. */
  speed = 0;
  /** Called whenever the state or progress changes (for the little note in the bar). */
  onChange: () => void = () => {};
  progress = 0;
  done = false;
  failed = '';
  notes = 0;
  private worker: Worker | null = null;
  private windows = new Map<number, ScoreEvent[]>();
  private total = 0;
  private serial = 0;
  /** Skip the speed check (?deep=force, for tests on slow machines). */
  force = false;
  /**
   * Whether the ride has pulled away. Before that nothing is scheduled, so every window can be
   * spliced in, and deep listen gets the GPU to itself; once riding, it eases off whenever it is
   * comfortably ahead of the music, so the frames come first, and runs flat out if the music
   * catches up.
   */
  riding = false;
  /** Seconds of song transcribed ahead of the playhead without a gap. */
  lead = 0;
  private held = false;
  private rode = false;
  private pacer = 0;

  /**
   * Keep just ahead: once riding, hold the worker between windows while it is more than HOLD
   * seconds ahead of the music, and let it run flat out when the music closes in. Checked every
   * second, so it ramps up and down with plenty of room to spare.
   */
  private pace() {
    const t = Math.max(0, this.now());
    let k = Math.floor(t / WINDOW);
    while (this.windows.has(k * WINDOW)) k++;
    this.lead = Math.min(this.audio.duration, k * WINDOW) - t;
    // (Ahead all the way to the end: what is left only improves the cached copy, so it waits for the ride to finish.)
    const hold = this.riding && (this.lead > HOLD || k * WINDOW >= this.audio.duration);
    if (hold !== this.held || this.riding !== this.rode) { this.held = hold; this.rode = this.riding; this.worker?.postMessage({ type: 'pace', hold, riding: this.riding }); }
  }

  constructor(
    private audio: AudioBuffer,
    private score: Score,
    private now: () => number,
    private onFinished: (upgraded: Score) => void,
    /** Windows already read, while the song waited its turn (readAhead), and how fast that went. */
    private known: Map<number, DeepNote[]> = new Map(),
    speed = 0,
  ) { this.speed = speed; }

  async start() {
    const dur = this.audio.duration;
    // From the first window comfortably ahead of the playhead to the end, then back round from
    // the start (those only make the cached copy better).
    const n = Math.ceil(dur / WINDOW);
    // (At the station, from the very first note: nothing has been scheduled yet.)
    const first = this.riding ? Math.min(n, Math.ceil((this.now() + MARGIN) / WINDOW)) : 0;
    const order = [...Array(n - first).keys()].map(i => first + i).concat([...Array(first).keys()]);
    const windows = order.map(i => [i * WINDOW, Math.min(dur, (i + 1) * WINDOW)] as [number, number]);
    this.total = windows.length;
    const left = windows.filter(([a]) => !this.known.has(a));
    if (left.length < windows.length) {
      this.state = 'running';
      for (const [a, b] of windows) if (this.known.has(a)) this.onMessage({ type: 'window', a, b, notes: this.known.get(a) });
    }
    if (!left.length) { this.onMessage({ type: 'done' }); return; }
    const pcm = await resample(this.audio, 22050);
    if (this.stopped) return;
    const w = this.worker = worker();
    w.onmessage = (ev: MessageEvent) => { if (ev.data.job === undefined || ev.data.job === this.job) this.onMessage(ev.data); };
    w.onerror = e => { this.giveUp(e.message || 'worker failed'); };
    // An error deep inside TensorFlow's own promises never reaches onerror, so the check also
    // gives up if it has not finished within a minute and a half.
    setTimeout(() => { if (this.state === 'checking' && this.worker === w) this.giveUp('the system check did not finish'); }, 90_000);
    this.pacer = window.setInterval(() => this.pace(), 1000);
    w.postMessage({ type: 'start', job: this.job, pcm, modelUrl: modelUrl(), windows: left, riding: this.riding, minSpeed: this.force ? 0 : MIN_SPEED }, [pcm.buffer]);
  }

  private stopped = false;
  stop() {
    this.stopped = true;
    if (this.worker) { this.worker.onmessage = this.worker.onerror = null; this.worker.postMessage({ type: 'cancel' }); }
    this.worker = null;
    clearInterval(this.pacer);
  }

  /** The stretches of the song transcribed so far (for the debug overlay's song strip). */
  get spans(): [number, number][] { return [...this.windows.keys()].map(a => [a, Math.min(this.audio.duration, a + WINDOW)] as [number, number]); }

  private giveUp(why: string) {
    this.failed = why;
    this.state = 'skipped';
    this.stop();
    shared?.terminate(); shared = null; // (something is wrong with it: the next song gets a new one)
    for (const f of answers.values()) f({ notes: null, speed: 0 });
    this.onChange();
  }

  get status() {
    if (this.failed) return `deep listen failed: ${this.failed}`;
    if (this.state === 'skipped') return `deep listen skipped (${this.speed.toFixed(1)}× real time on ${this.backend})`;
    if (this.state === 'checking') return 'deep listen: checking this machine';
    return `deep listen ${this.done ? 'done' : Math.round(this.progress * 100) + '%'}${this.backend ? ' · ' + this.backend : ''} · ${this.notes} notes`;
  }

  private onMessage(m: any) {
    if (m.type === 'backend') this.backend = m.name;
    else if (m.type === 'bench') {
      this.speed = m.speed;
      this.backend = m.backend;
      this.state = m.speed >= (this.force ? 0 : MIN_SPEED) ? 'running' : 'skipped';
      if (this.state === 'skipped') this.stop();
      this.onChange();
    }
    else if (m.type === 'error') this.giveUp(m.message);
    else if (this.early && (m.type === 'window' || m.type === 'done')) { this.early.push(m); if (m.type === 'window') { this.progress = this.early.length / this.total; this.onChange(); } }
    else if (m.type === 'window') {
      const evs = this.toEvents(m.notes as DeepNote[]);
      this.notes += evs.length;
      this.windows.set(m.a, evs);
      this.progress = this.windows.size / this.total;
      this.onChange();
      // Live upgrade, only where nothing has been scheduled yet.
      if (!this.riding || m.a >= this.now() + MARGIN) { splice(this.score, m.a, m.b, evs); this.onSplice?.(m.a); }
      this.pace();
    } else if (m.type === 'done') {
      this.done = true;
      this.state = 'done';
      this.stop();
      this.onChange();
      const copy: Score = structuredClone(this.score);
      for (const [a, evs] of this.windows) splice(copy, a, a + WINDOW, evs.map(e => ({ ...e })));
      copy.analysis.engine = this.score.analysis.engine.replace(/ \+ basic-pitch.*$/, '') + ' + basic-pitch 1.0.1';
      this.onFinished(copy);
    }
  }

  /** Basic Pitch's notes, shaped like the fast parser's: bass, a melody line, and pads. */
  private toEvents(notes: DeepNote[]): ScoreEvent[] {
    const ok = notes.filter(n => n.d >= 0.06 && n.a >= 0.25).sort((x, y) => x.t - y.t);
    const out: ScoreEvent[] = [];
    // Chords: notes starting within 40 ms of each other.
    for (let i = 0; i < ok.length;) {
      let j = i + 1;
      while (j < ok.length && ok[j].t - ok[i].t < 0.04) j++;
      const chord = ok.slice(i, j);
      i = j;
      const bass = chord.filter(n => n.p < BASS_TOP).sort((x, y) => x.p - y.p)[0];
      const upper = chord.filter(n => n.p >= BASS_TOP).sort((x, y) => y.p - x.p);
      if (bass) out.push(this.ev(bass, 'bass'));
      if (upper.length) {
        out.push(this.ev(upper[0], 'other'));
        const pad = upper.slice(1).reverse().find(n => n.d >= PAD_DUR);
        if (pad) out.push(this.ev(pad, 'other'));
      }
    }
    // Bar positions, from the beat grid.
    const beats = this.score.beats;
    for (const e of out) {
      let lo = 0, hi = beats.length - 1;
      if (hi < 1 || e.t < beats[0].t) continue;
      while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (beats[mid].t <= e.t) lo = mid; else hi = mid - 1; }
      const b = beats[lo], nb = beats[lo + 1];
      const frac = nb ? (e.t - b.t) / (nb.t - b.t) : 0;
      e.bar = b.bar;
      e.step = (b.beat - 1) * 4 + Math.min(3, Math.floor(frac * 4));
    }
    return out;
  }

  private ev(n: DeepNote, stem: 'bass' | 'other'): ScoreEvent {
    return { id: `bp${this.serial++}`, t: n.t, dur: n.d, stem, kind: 'note', pitch: n.p, vel: Math.min(1, Math.max(0.1, n.a * 1.2)) };
  }
}

/** Replace the melody and bass notes in [a, b) with new ones, keeping the events sorted. */
function splice(score: Score, a: number, b: number, evs: ScoreEvent[]) {
  const ev = score.events;
  const find = (t: number) => { let lo = 0, hi = ev.length; while (lo < hi) { const m = (lo + hi) >> 1; if (ev[m].t < t) lo = m + 1; else hi = m; } return lo; };
  const lo = find(a), hi = find(b);
  const kept = ev.slice(lo, hi).filter(e => !(e.kind === 'note' && (e.stem === 'bass' || e.stem === 'other')));
  const merged = kept.concat(evs).sort((x, y) => x.t - y.t);
  ev.splice(lo, hi - lo, ...merged);
}

/** The song as mono audio at another sample rate, through the browser's own resampler. */
async function resample(buf: AudioBuffer, rate: number): Promise<Float32Array> {
  const ctx = new OfflineAudioContext(1, Math.ceil(buf.duration * rate), rate);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.connect(ctx.destination);
  src.start();
  const out = await ctx.startRendering();
  return out.getChannelData(0);
}
