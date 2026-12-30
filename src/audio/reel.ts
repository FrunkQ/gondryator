// A reel: a song that can be read ahead of its ride, whether it is a whole file or still being recorded.
// Deep listen (analysis/deep.ts) reads it window by window and leaves the notes on it, so by the time the
// song's turn comes there is little or nothing left to do at the station.

import type { DeepNote } from '../analysis/deep.worker';

export interface Reel {
  readonly rate: number;
  /** Seconds of sound on it so far, and whether that is all there will be. */
  readonly sec: number;
  readonly done: boolean;
  /** The stretch from a to b seconds, mixed down to mono, at `rate`. */
  mono(a: number, b: number): Float32Array;
  /** What deep listen has read so far: the notes of each window, by the second it starts at. */
  readonly notes: Map<number, DeepNote[]>;
}

/** A finished song. */
export class SongReel implements Reel {
  readonly done = true;
  readonly notes = new Map<number, DeepNote[]>();
  constructor(private audio: AudioBuffer) {}
  get rate() { return this.audio.sampleRate; }
  get sec() { return this.audio.duration; }
  mono(a: number, b: number) {
    const i = Math.max(0, Math.round(a * this.rate)), n = Math.max(0, Math.min(this.audio.length, Math.round(b * this.rate)) - i);
    const out = new Float32Array(n), c = this.audio.numberOfChannels;
    for (let ch = 0; ch < c; ch++) { const d = this.audio.getChannelData(ch); for (let k = 0; k < n; k++) out[k] += d[i + k] / c; }
    return out;
  }
}

/** A song being recorded, in blocks of 16-bit stereo (half the memory, and nobody can hear the difference). */
export class TapeReel implements Reel {
  readonly notes = new Map<number, DeepNote[]>();
  done = false;
  private left: Int16Array[] = [];
  private right: Int16Array[] = [];
  private starts: number[] = [];
  samples = 0;
  constructor(readonly rate: number) {}
  get sec() { return this.samples / this.rate; }

  add(L: Float32Array, R: Float32Array) {
    this.starts.push(this.samples);
    this.left.push(pcm16(L));
    this.right.push(pcm16(R));
    this.samples += L.length;
  }

  /** The recording is over: keep the first `n` samples. */
  finish(n: number) { this.samples = Math.min(n, this.samples); this.done = true; }

  /** Let go of the sound (the ride has its own copy now), keeping the notes. */
  release() { this.left = []; this.right = []; this.starts = []; }

  mono(a: number, b: number) {
    const from = Math.max(0, Math.round(a * this.rate)), n = Math.max(0, Math.min(this.samples, Math.round(b * this.rate)) - from);
    const out = new Float32Array(n);
    let lo = 0, hi = this.starts.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (this.starts[m] <= from) lo = m; else hi = m - 1; }
    for (let k = 0; k < n && lo < this.left.length; lo++) {
      const L = this.left[lo], R = this.right[lo];
      for (let i = from + k - this.starts[lo]; i < L.length && k < n; i++, k++) out[k] = (L[i] + R[i]) / 65534;
    }
    return out;
  }

  /** The whole recording, ready to play. Copied a few seconds at a time, so a ride under way never feels it. */
  async audio(): Promise<AudioBuffer> {
    const buf = new AudioBuffer({ length: Math.max(1, this.samples), numberOfChannels: 2, sampleRate: this.rate });
    const out = [buf.getChannelData(0), buf.getChannelData(1)];
    for (let b = 0; b < this.left.length; b++) {
      const at = this.starts[b], n = Math.min(this.left[b].length, this.samples - at);
      for (let c = 0; c < 2; c++) { const from = (c ? this.right : this.left)[b], to = out[c]; for (let i = 0; i < n; i++) to[at + i] = from[i] / 32767; }
      if (b % 64 === 63) await new Promise(r => setTimeout(r));
    }
    return buf;
  }
}

function pcm16(x: Float32Array): Int16Array {
  const out = new Int16Array(x.length);
  for (let i = 0; i < x.length; i++) out[i] = Math.max(-1, Math.min(1, x[i])) * 32767;
  return out;
}
