// Listen along: ride to whatever another browser tab is playing (a streaming service, a radio
// station, a mix on a video site). The tab's sound is captured with the browser's own screen-share
// prompt ("share tab audio"), the tab itself is muted, and each song is recorded as it plays. The
// gap between songs ends one, and it joins the shuffle queue like a file from a folder.
//
// So the ride runs one song behind the tab: while song 2 records, you ride song 1, which the
// Gondryator has heard from start to finish. That is the price of knowing a song's whole shape
// (where the drop is, where the climax is) before it plays. The first song is the wait.
//
// Nothing is uploaded or kept: the recordings live in memory for the session only.

import type { Track } from '../ui/playlist';
import { TapeReel } from './reel';

/** Quieter than this (RMS, about -54 dB) counts as silence. */
const SILENCE = 0.002;
/**
 * A gap at least this long between two stretches of sound ends a song. Bands stop dead for a beat or
 * two as well, and few songs are over in a minute, so the younger the song, the longer the gap it takes.
 */
const gapFor = (sec: number) => sec < 60 ? 2.2 : sec < 120 ? 1.2 : 0.6;
/** ...if the song has run at least this long (shorter blips, like a jingle, run on into the next). */
const MIN_SONG = 25;
/** Gapless albums and DJ mixes never pause: cut them into rides of at most this long. */
const MAX_SONG = 12 * 60;
/** Longer than this without a gap, and the music tab is probably fading one song into the next. */
const LONG_SONG = 8 * 60;

/**
 * The sound is read straight off the shared tab (MediaStreamTrackProcessor), which keeps every sample and
 * holds on to them while the page is busy. The usual way, through the audio context, runs on a second clock
 * and now and then skips ten milliseconds to keep up, so the recorder below, on the browser's audio thread, is
 * only for browsers without the other. (tools/listen-tab.mjs hears the difference.)
 */
const BLOCK = 4096;
/** How far reading may fall behind while the page is busy, in pieces of about 10 ms. */
const SPARE = 3000;
type TrackReader = new (o: { track: MediaStreamTrack; maxBufferSize: number }) => { readable: ReadableStream<AudioData> };
const RECORDER = `registerProcessor('tab-recorder', class extends AudioWorkletProcessor {
  constructor() { super(); this.n = 0; this.L = new Float32Array(${BLOCK}); this.R = new Float32Array(${BLOCK}); }
  process(inputs) {
    const l = inputs[0][0], r = inputs[0][1] || l;
    if (l) { this.L.set(l, this.n); this.R.set(r, this.n); }
    this.n += l ? l.length : 128;
    if (this.n >= ${BLOCK}) {
      this.port.postMessage([this.L, this.R], [this.L.buffer, this.R.buffer]);
      this.L = new Float32Array(${BLOCK}); this.R = new Float32Array(${BLOCK}); this.n = 0;
    }
    return true;
  }
});`;

/** A song from the tab, on its reel. */
export interface TabSong extends Track { reel: TapeReel; n: number }

export const canListenAlong = () => typeof navigator.mediaDevices?.getDisplayMedia === 'function' && !/Android|iPhone|iPad/i.test(navigator.userAgent);

export class ListenAlong {
  readonly name = 'the tab you are listening along to';
  /** Finished songs still waiting for their ride, oldest first (a ridden one is let go, to free its memory). */
  private songs: TabSong[] = [];
  private recorded = 0;
  private played = 0;
  private reel: TapeReel;
  private rate: number;
  private reader: ReadableStreamDefaultReader<AudioData> | null = null;
  private silentRun = 0;
  private stopped = false;
  private proc: AudioNode | null = null;
  /** The sharing ended (the browser's "Stop sharing" button, or the tab closed). */
  onStop: (() => void) | null = null;
  /** The level meter: smoothed loudness and peak, 0..1, and how long since the last sound. */
  level = 0;
  peak = 0;
  private quietFor = 0;
  private lastLoudAt = 0;
  private clipped = 0;
  private startedAt = 0;
  private monitor: GainNode | null = null;

  private constructor(private ctx: AudioContext, private stream: MediaStream) { this.rate = ctx.sampleRate; this.reel = new TapeReel(this.rate); }

  /** Asks the browser for a tab's sound. Returns the listener, or why it could not start. */
  static async start(ctx: AudioContext): Promise<ListenAlong | string> {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({
        // A video track is required; keep it tiny. The audio is what we want, with the tab muted
        // so you only hear the ride's (delayed) copy.
        video: { frameRate: 1, width: 320, height: 180 },
        audio: { suppressLocalAudioPlayback: true, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
        systemAudio: 'include', selfBrowserSurface: 'exclude', preferCurrentTab: false,
      } as any);
    } catch { return 'Listening along was cancelled'; }
    if (!stream.getAudioTracks().length) {
      stream.getTracks().forEach(t => t.stop());
      return 'No sound came with that share: pick a tab and tick "Also share tab audio"';
    }
    const l = new ListenAlong(ctx, stream);
    await l.connect();
    return l;
  }

  private async connect() {
    const ctx = this.ctx;
    void ctx.resume();
    const src = ctx.createMediaStreamSource(new MediaStream(this.stream.getAudioTracks()));
    const Reader = (globalThis as { MediaStreamTrackProcessor?: TrackReader }).MediaStreamTrackProcessor;
    if (Reader) {
      try { this.reader = new Reader({ track: this.stream.getAudioTracks()[0], maxBufferSize: SPARE }).readable.getReader(); }
      catch (e) { console.warn('listen along: could not read the tab directly', e); }
    }
    if (this.reader) void this.read(this.reader, src); else await this.record(src);
    // While you wait, you hear the tab faintly and muffled, like music from someone else's
    // headphones: proof it is coming through, without giving the song away.
    const muffle = ctx.createBiquadFilter();
    muffle.type = 'lowpass'; muffle.frequency.value = 520; muffle.Q.value = 0.9;
    const mon = ctx.createGain();
    mon.gain.value = 0;
    src.connect(muffle); muffle.connect(mon); mon.connect(ctx.destination);
    this.monitor = mon;
    this.startedAt = this.lastLoudAt = ctx.currentTime;
    for (const t of this.stream.getTracks()) t.addEventListener('ended', () => this.stop());
  }

  /** Reads the tab's sound as it comes, gathered into blocks of about a tenth of a second. */
  private async read(from: ReadableStreamDefaultReader<AudioData>, src: AudioNode) {
    const L = new Float32Array(BLOCK), R = new Float32Array(BLOCK);
    let n = 0, heard = 0, seen = 0, idle = 0, at = performance.now();
    // A silent track may send nothing at all rather than silence, and then a song would never end: fill in
    // the quiet. (Only after a few looks with nothing new: after a busy spell the sound is there, just not read yet.)
    const fill = setInterval(() => {
      const now = performance.now(), sec = Math.min(2, (now - at) / 1000);
      at = now;
      idle = heard === seen ? idle + 1 : 0;
      seen = heard;
      if (idle < 3) return;
      if (n) { this.block(L.fill(0, n), R.fill(0, n)); n = 0; }
      const quiet = new Float32Array(BLOCK);
      for (let k = Math.round(sec * this.rate / BLOCK); k > 0; k--) this.block(quiet, quiet);
    }, 400);
    try {
      for (;;) {
        const { value: d, done } = await from.read();
        if (done || this.stopped) { d?.close(); return; }
        heard++;
        // (The tab has a sample rate of its own, often not the sound card's.)
        if (d.sampleRate !== this.rate) { this.rate = d.sampleRate; this.clear(); n = 0; }
        const l = new Float32Array(d.numberOfFrames), r = d.numberOfChannels > 1 ? new Float32Array(d.numberOfFrames) : l;
        d.copyTo(l, { planeIndex: 0, format: 'f32-planar' });
        if (r !== l) d.copyTo(r, { planeIndex: 1, format: 'f32-planar' });
        d.close();
        for (let i = 0; i < l.length;) {
          const k = Math.min(BLOCK - n, l.length - i);
          L.set(l.subarray(i, i + k), n); R.set(r.subarray(i, i + k), n);
          n += k; i += k;
          if (n === BLOCK) { this.block(L, R); n = 0; }
        }
      }
    } catch (e) {
      clearInterval(fill);
      if (this.stopped) return;
      console.warn('listen along: reading the tab stopped, recording it instead', e);
      void from.cancel().catch(() => { /* already over */ });
      this.reader = null;
      this.rate = this.ctx.sampleRate;
      this.clear();
      await this.record(src);
    } finally { clearInterval(fill); }
  }

  /** The other way: record it through the audio context. */
  private async record(src: AudioNode) {
    const proc = await this.recorder(), mute = this.ctx.createGain();
    mute.gain.value = 0;
    src.connect(proc);
    proc.connect(mute);
    mute.connect(this.ctx.destination); // a processor only runs when it leads somewhere
    this.proc = proc;
  }

  private async recorder(): Promise<AudioNode> {
    try {
      const url = URL.createObjectURL(new Blob([RECORDER], { type: 'text/javascript' }));
      try { await this.ctx.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
      const node = new AudioWorkletNode(this.ctx, 'tab-recorder', { channelCount: 2, channelCountMode: 'explicit' });
      node.port.onmessage = e => this.block(e.data[0], e.data[1]);
      return node;
    } catch (e) {
      // No worklets here (a strict sandbox): the old way, on this thread.
      console.warn('listen along: recording on the page\'s own thread', e);
      const node = this.ctx.createScriptProcessor(BLOCK, 2, 2);
      node.onaudioprocess = e => this.block(e.inputBuffer.getChannelData(0), e.inputBuffer.getChannelData(1));
      return node;
    }
  }

  private block(L: Float32Array, R: Float32Array) {
    if (this.stopped) return;
    let sum = 0;
    for (let i = 0; i < L.length; i += 4) sum += L[i] * L[i] + R[i] * R[i];
    const rms = Math.sqrt(sum / (L.length / 2));
    const loud = rms > SILENCE;
    const blockSec = L.length / this.rate;
    // The meter (scaled so ordinary music sits around the middle) and the signal checks.
    let pk = 0;
    for (let i = 0; i < L.length; i += 2) pk = Math.max(pk, Math.abs(L[i]), Math.abs(R[i]));
    const lv = Math.min(1, Math.sqrt(rms) * 1.6);
    this.level = lv > this.level ? lv : this.level * 0.8 + lv * 0.2;
    this.peak = Math.max(pk, this.peak * 0.97);
    if (loud) this.lastLoudAt = this.ctx.currentTime;
    this.quietFor = loud && rms < 0.015 ? this.quietFor + blockSec : loud ? 0 : this.quietFor;
    this.clipped = pk >= 0.999 ? this.clipped + 1 : Math.max(0, this.clipped - 0.05);
    if (!loud && this.reel.samples === 0) return; // silence before a song: nothing to keep
    this.reel.add(L, R);
    this.silentRun = loud ? 0 : this.silentRun + blockSec;
    const sec = this.reel.sec, sung = sec - this.silentRun;
    if ((this.silentRun >= gapFor(sung) && sung >= MIN_SONG) || sec >= MAX_SONG) this.finish();
    // A long silence after something too short to be a song (an ad's tail, a click): drop it.
    else if (this.silentRun >= 4) this.clear();
  }

  /** Turns the muffled monitor on (while you wait) or off (while a ride plays the real thing). */
  setMonitor(on: boolean) {
    this.monitor?.gain.setTargetAtTime(on ? 0.35 : 0, this.ctx.currentTime, 0.4);
  }

  /** What is wrong with the signal, if anything, in words for the user. */
  get problem(): string | null {
    if (this.stopped) return 'Sharing stopped';
    const silent = this.ctx.currentTime - this.lastLoudAt;
    if (silent > 6) return this.ctx.currentTime - this.startedAt < 20 && this.recorded === 0 && this.reel.samples === 0
      ? 'No sound from the tab yet. Is it playing? Share it again with "Also share tab audio" ticked if it stays silent.'
      : 'No sound from the tab. Is the music paused?';
    if (this.quietFor > 5) return 'Very quiet: turn the volume up in the music tab (its own slider, not the computer\'s)';
    if (this.clipped > 8) return 'Too loud: it is distorting. Turn the music tab\'s volume down a little';
    if (this.recordingSec > LONG_SONG) return 'No gap between songs for a long while. If your music player crossfades, turn that off, so each song gets its own ride';
    return null;
  }

  /** Seconds of the song recording now. */
  get recordingSec() { return Math.max(0, this.reel.sec - this.silentRun); }
  /** Songs recorded so far. */
  get size() { return this.recorded; }
  /** Finished songs waiting for their ride. */
  get waiting() { return this.songs.length; }
  /** Everything still to be ridden, oldest first, ending with the song recording now: what there is to read ahead. */
  get reels(): TapeReel[] { return [...this.songs.map(s => s.reel), this.reel]; }
  /** Which song is playing (1-based). */
  get index() { return this.played; }
  get live() { return !this.stopped; }

  next(): TabSong | null { const s = this.songs.shift() ?? null; if (s) this.played = s.n; return s; }
  peek(): TabSong | null { return this.songs[0] ?? null; }

  private finish() {
    const rate = this.rate;
    // Keep a little of the silence at the end, so the song does not stop dead.
    const keep = Math.max(0, this.reel.samples - Math.max(0, Math.round((this.silentRun - 0.3) * rate)));
    if (keep / rate >= MIN_SONG) {
      const n = ++this.recorded;
      this.reel.finish(keep);
      this.songs.push({ name: `Listen along · song ${n}`, n, reel: this.reel, get: () => Promise.reject(new Error('a recording, not a file')) });
    }
    this.clear();
  }

  private clear() { this.reel = new TapeReel(this.rate); this.silentRun = 0; }

  stop() {
    if (this.stopped) return;
    if (this.reel.sec >= MIN_SONG) this.finish();
    this.stopped = true;
    this.proc?.disconnect();
    void this.reader?.cancel().catch(() => { /* already over */ });
    this.monitor?.disconnect();
    this.stream.getTracks().forEach(t => t.stop());
    this.onStop?.();
  }
}
