// A song: read, listened to ahead, and played, with a clock steady enough to draw by.
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { Worker } from 'node:worker_threads';
import { AudioContext, OfflineAudioContext } from 'node-web-audio-api';
import { applyDelta, emptyScore, type Score } from '../../src/score/types';
import { readTags } from '../../src/audio/tags';
import { makeDemoTrack } from '../../src/audio/demo';

export class Song {
  score!: Score;
  heard!: Promise<void>;
  /** One sound card for every song. */
  private static card: AudioContext | null = null;
  private src: any = null;
  private began = 0;
  private est = 0;
  private wall = 0;
  private held: number | null = null;

  private constructor(private buffer: any) {}
  get seconds() { return this.buffer.duration as number; }

  static async open(file?: string): Promise<Song> {
    const raw = file ? readFileSync(file) : null;
    const bytes: ArrayBuffer = raw ? raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer : makeDemoTrack();
    let tags = { title: file ? basename(file).replace(/\.\w+$/, '') : 'Demo song', artist: file ? '' : 'The Gondryator' };
    if (file) try { const t = readTags(bytes, basename(file)); tags = { title: t.title || tags.title, artist: t.artist }; } catch { /* the file's name will do */ }
    const buffer = await new OfflineAudioContext(2, 1, 44100).decodeAudioData(bytes);
    const song = new Song(buffer), n = buffer.length, pcm = new Float32Array(new SharedArrayBuffer(n * 4));
    for (let c = 0; c < buffer.numberOfChannels; c++) { const x = buffer.getChannelData(c), k = 1 / buffer.numberOfChannels; for (let i = 0; i < n; i++) pcm[i] += x[i] * k; }
    song.score = emptyScore({ ...tags, hash: `${tags.title}|${tags.artist}|${Math.round(buffer.duration)}` } as any, buffer.duration);
    song.heard = new Promise((yes, no) => {
      const w = new Worker(new URL('./listen.mjs', import.meta.url), { workerData: { pcm, rate: buffer.sampleRate } });
      w.on('message', d => { applyDelta(song.score, d); if (d.final) yes(); });
      w.on('error', no); w.on('exit', () => yes());
    });
    song.heard.catch(() => {});
    return song;
  }

  /** Open the sound card: it takes most of a second, so do it before anyone is watching. */
  static ready() { return Song.card ??= new AudioContext({ latencyHint: 'interactive' } as any); }
  play(from = 0) {
    this.stop();
    const c = Song.ready(), s = this.src = c.createBufferSource();
    s.buffer = this.buffer; s.connect(c.destination);
    this.began = c.currentTime + 0.1 - from;
    s.start(c.currentTime + 0.1, from);
    this.est = from - 0.1; this.wall = performance.now();
  }
  stop() { try { this.src?.stop(); } catch { /* it had ended */ } this.src = null; }
  /** Stop here for a while; `carryOn` goes on from the same place. */
  hold() { this.held = Math.max(0, this.now()); this.stop(); }
  carryOn() { const at = this.held ?? 0; this.held = null; this.play(at); }
  static async close() { await Song.card?.close().catch(() => {}); }

  /** Where the song is, as heard. The sound card's clock moves in steps: this one glides after it. */
  now() {
    if (this.held !== null) return this.held;
    const t = performance.now(), dt = (t - this.wall) / 1000, c = Song.ready();
    this.wall = t;
    const real = c.currentTime - this.began - ((c as any).outputLatency || 0);
    this.est += dt;
    const off = real - this.est;
    this.est += Math.abs(off) > 0.12 ? off : off * Math.min(1, dt * 2);
    return this.est;
  }
}
