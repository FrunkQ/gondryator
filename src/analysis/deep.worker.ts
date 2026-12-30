// "Deep listen": Spotify's Basic Pitch (a small neural network, Apache-2.0) transcribes the
// pitched instruments into notes, much more precisely than the fast parser's hand-made tracker.
// It runs in its own worker after the fast parse has finished, window by window, and sends back
// notes for each window so the score can be upgraded while the song plays.
// Input: mono audio at 22050 Hz (Basic Pitch's rate). Output: notes with time, length, MIDI pitch
// and amplitude. Nothing leaves the machine; the model ships with the app (public/models).

import * as tf from '@tensorflow/tfjs';
import { addPitchBendsToNoteEvents, noteFramesToTime, outputToNotesPoly } from '@spotify/basic-pitch';

export interface DeepNote { t: number; d: number; p: number; a: number; bend: number }
export interface DeepStart { type: 'start'; job: number; pcm: Float32Array; modelUrl: string; windows: [number, number][]; minSpeed: number }

// TensorFlow.js 3 checks `!window` while waiting on the GPU, which throws in a worker (there is
// no window at all). A window that exists but is undefined makes it fall back to setTimeout.
if (!('window' in self)) (self as any).window = undefined;

// Anything that fails inside TensorFlow's own promises still reaches the page as an error.
self.addEventListener('unhandledrejection', (e: PromiseRejectionEvent) => {
  (self as any).postMessage({ type: 'error', message: String(e.reason?.message ?? e.reason) });
});

const post = (m: any) => (self as any).postMessage(m);
const SR = 22050;
/** Held between windows while comfortably ahead of the music (the main thread decides; see DeepListen.pace). */
let hold = false;
/** The ride has pulled away: read one slice at a time, so the frames get the graphics card in between. */
let riding = false;
/** The song being read. A new song, or none, and the old one stops at its next batch. */
let job = 0;
const PRE = 1, POST = 2;

// Basic Pitch reads two-second slices that overlap by 30 frames. Its own helper runs them one by one,
// waiting for each; a graphics card would rather have a whole batch (four at once).
const HOP = 256, SLICE = SR * 2 - HOP, OVERLAP = 30 * HOP, STEP = SLICE - OVERLAP, FPS = Math.floor(SR / HOP);
// (More than five at once needs a bigger texture than most drivers allow, and then the answers are silently empty.)
const BATCH = 4;

let ready: Promise<{ model: tf.GraphModel; speed: number }> | null = null;
/**
 * Load the model and build its GPU programs (they depend on the batch size, so for both sizes),
 * then time a batch. Done while the rider is still choosing a song, and kept for every song after it.
 */
function prepare(modelUrl: string) {
  return ready ??= (async () => {
    // The GPU if this worker can have one, else plain JavaScript (slower than real time, but it
    // still finishes in the background and the result is cached for next time).
    let backend = 'cpu';
    try { if (await tf.setBackend('webgl')) backend = 'webgl'; } catch { /* no WebGL in this worker */ }
    if (backend !== 'webgl') await tf.setBackend('cpu');
    await tf.ready();
    post({ type: 'backend', name: tf.getBackend() });
    const model = await tf.loadGraphModel(modelUrl);
    const size = backend === 'webgl' ? BATCH : 1;
    if (backend === 'webgl') await buildPrograms(model);
    const noise = new Float32Array(STEP * (size - 1) + SLICE).map(() => Math.random() * 0.1 - 0.05);
    await listen(model, noise, size);
    const t0 = performance.now();
    await listen(model, noise, size);
    return { model, speed: noise.length / SR / Math.max(0.001, (performance.now() - t0) / 1000) };
  })().catch(e => { ready = null; throw e; });
}

/** Hand the driver all the GPU programs at once, to build side by side: one after another takes ten seconds. */
async function buildPrograms(model: tf.GraphModel) {
  const gl = tf.backend() as any;
  if (!gl.checkCompileCompletionAsync) return;
  try {
    tf.env().set('ENGINE_COMPILE_ONLY', true);
    for (const b of [BATCH, 1]) (tf.tidy(() => model.execute(tf.zeros([b, SLICE, 1]), OUT)) as tf.Tensor[]).forEach(x => x.dispose());
  } finally { tf.env().set('ENGINE_COMPILE_ONLY', false); }
  await gl.checkCompileCompletionAsync();
  gl.getUniformLocations();
}

const OUT = ['Identity_1', 'Identity_2', 'Identity'];
type Rows = number[][];
/** The network's three pictures of a stretch of sound (note frames, onsets, contours), a row per frame. */
async function listen(model: tf.GraphModel, pcm: Float32Array, batch: number): Promise<[Rows, Rows, Rows]> {
  const lead = OVERLAP / 2, slices = Math.max(1, Math.ceil((pcm.length + lead) / STEP)), want = Math.floor(pcm.length * FPS / SR);
  const out: [Rows, Rows, Rows] = [[], [], []];
  for (let k = 0; k < slices; k += batch) {
    // (Always the same shape: a shorter last batch would mean building new GPU programs.)
    const input = new Float32Array(batch * SLICE);
    for (let b = 0; b < batch && k + b < slices; b++) {
      const from = (k + b) * STEP - lead;
      input.set(pcm.subarray(Math.max(0, from), Math.max(0, Math.min(pcm.length, from + SLICE))), b * SLICE + Math.max(0, -from));
    }
    const results = tf.tidy(() => model.execute(tf.tensor3d(input, [batch, SLICE, 1]), OUT) as tf.Tensor3D[]);
    const data = await Promise.all(results.map(r => r.data()));
    results.forEach((r, q) => {
      const [, frames, bins] = r.shape, d = data[q] as Float32Array;
      for (let b = 0; b < batch; b++) for (let f = 15; f < frames - 15 && out[q].length < want; f++) {
        const o = (b * frames + f) * bins;
        out[q].push(Array.from(d.subarray(o, o + bins)));
      }
      r.dispose();
    });
  }
  return out;
}

/** Read one window: `pcm` starts at `off` seconds into the song, and covers a to b with a little to spare. */
async function read(model: tf.GraphModel, pcm: Float32Array, off: number, a: number, b: number, batch: number): Promise<DeepNote[]> {
  if (pcm.length < SR / 2) return [];
  const [frames, onsets, contours] = await listen(model, pcm, batch);
  const raw = noteFramesToTime(addPitchBendsToNoteEvents(contours, outputToNotesPoly(frames, onsets, 0.5, 0.3, 5, true, null, null, true)));
  const notes: DeepNote[] = [];
  for (const n of raw) {
    const t = n.startTimeSeconds + off;
    if (t < a || t >= b) continue; // the pre- and post-roll belong to the neighbouring windows
    const bends = n.pitchBends ?? [];
    notes.push({ t, d: n.durationSeconds, p: n.pitchMidi, a: n.amplitude, bend: bends.length ? (Math.max(...bends) - Math.min(...bends)) / 3 : 0 });
  }
  return notes;
}

// Windows of songs still to come (readAhead in deep.ts). They wait for the song being ridden, and are read when
// it is done, or while it rests well ahead of the music.
interface Ahead { id: number; pcm: Float32Array; off: number; a: number; b: number; gentle: boolean; minSpeed: number; modelUrl: string }
const ahead: Ahead[] = [];
/** The job reading the song being ridden, 0 when there is none. */
let busy = 0, reading = false;
async function readAhead() {
  if (reading) return;
  reading = true;
  while (ahead.length && (!busy || hold)) {
    const m = ahead.shift()!;
    try {
      const { model, speed } = await prepare(m.modelUrl);
      const notes = speed < m.minSpeed ? null : await read(model, m.pcm, m.off, m.a, m.b, tf.getBackend() !== 'webgl' || m.gentle ? 1 : BATCH);
      post({ type: 'ahead', job: -1, id: m.id, notes, speed });
    } catch (e) { post({ type: 'ahead', job: -1, id: m.id, notes: null, speed: 0, message: (e as Error).message ?? String(e) }); }
  }
  reading = false;
}

self.onmessage = async (ev: MessageEvent<DeepStart>) => {
  const m = ev.data as any;
  if (m.type === 'ahead') { ahead.push(m); void readAhead(); return; }
  if (m.type === 'pace') { hold = m.hold; riding = m.riding; return; }
  if (m.type === 'cancel') { job++; busy = 0; hold = false; void readAhead(); return; }
  if (m.type === 'warm') { try { await prepare(m.modelUrl); } catch { /* the real start will say why */ } return; }
  if (m.type !== 'start') return;
  const mine = busy = ++job, id = m.job;
  hold = false;
  riding = !!m.riding; // (or it would keep the last song's gentle pace, even at the station)
  try {
    const { model, speed } = await prepare(m.modelUrl);
    if (mine !== job) return;
    post({ type: 'bench', job: id, speed, backend: tf.getBackend() });
    if (speed < m.minSpeed) return;
    const t0 = performance.now(), gpu = tf.getBackend() === 'webgl';
    for (const [a, b] of m.windows) {
      while (hold && mine === job) { void readAhead(); await new Promise(r => setTimeout(r, 250)); }
      const from = Math.max(0, Math.round((a - PRE) * SR)), to = Math.min(m.pcm.length, Math.round((b + POST) * SR));
      const notes = await read(model, m.pcm.subarray(from, to), from / SR, a, b, !gpu || riding ? 1 : BATCH);
      if (mine !== job) return;
      post({ type: 'window', job: id, a, b, notes, wallSec: (performance.now() - t0) / 1000 });
    }
    post({ type: 'done', job: id, wallSec: (performance.now() - t0) / 1000 });
  } catch (e) {
    if (mine === job) post({ type: 'error', job: id, message: (e as Error).message ?? String(e) });
  } finally {
    if (busy === mine) busy = 0;
    void readAhead();
  }
};
