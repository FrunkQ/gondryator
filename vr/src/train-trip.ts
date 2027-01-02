// One trip on the train (train.ts) in the headset: built while you wait, away when the line is clear, and into the terminus.
// It has a three.js renderer of its own on the same graphics device, so nothing it sets reaches the Minterator's.
import * as THREE from 'three/webgpu';
import { buildTogether, tuneRenderer } from '../../src/render/three-tuning';
import { RUN_UP, TrainRide } from './train';
import { QUALITY, setQualityLevel } from '../../src/render/quality';
import type { Song } from './song';

/** How long the train stands in the terminus after it has stopped. */
const AT_END = 6, STOPPING = 9, LEAD = 0.02;

/** From all of it to the least that is still a railway: the share of each picture's width and height, and the detail (quality.ts). */
const STEPS: [number, number][] = [[1, 3], [0.9, 3], [0.85, 2], [0.77, 2], [0.7, 2], [0.64, 1], [0.58, 1], [0.52, 0]];

/** Finds how much can be drawn at the headset's own rate. (SteamVR halves the rate it asks for when we are late, so "on time"
 * by its clock can be a third of what the headset can show: this one goes by the best rate it has ever asked for.) */
export class Pace {
  at = 3; private best = 1; private n = 0; private sum = 0; private mine = 0; private good = 0; private patience = 6; private risen = false;
  /** Frames shown for so many of the headset's own: 2 when its full rate is out of reach whatever is left out, so as not to look poor for nothing. */
  private each = 1;
  constructor() { setQualityLevel(this.level); }
  get part() { return STEPS[this.at][0]; }
  get level() { return STEPS[this.at][1]; }
  /** `gap`: since the last frame, `mine`: of it the processor's part (s). Says so when it changes its mind. */
  frame(period: number, gap: number, mine: number): string | null {
    if (period > 0) this.best = Math.min(this.best, period);
    if (gap <= 0 || gap > 0.25) return null;
    this.n++; this.sum += gap; this.mine += mine;
    if (this.sum < 1.5) return null;
    const over = this.sum / this.n / this.best / this.each, busy = this.mine / this.n / this.best; this.n = this.sum = this.mine = 0;
    const was = this.at;
    if (over > 1.3 && this.each === 1 && this.at === STEPS.length - 1) { this.each = 2; this.at = 4; this.good = 0; this.risen = false; }
    else if (over > 1.08) {
      if (this.risen) this.patience = Math.min(40, this.patience * 2); // (that was too soon)
      this.at = Math.min(STEPS.length - 1, this.at + (over > 1.7 ? 2 : 1)); this.good = 0; this.risen = false;
    } else if (++this.good >= this.patience) { this.at = Math.max(0, this.at - 1); this.good = 0; this.risen = true; }
    if (this.at === was) return null;
    setQualityLevel(this.level);
    return `Train: picture ${Math.round(this.part * 100)}%, detail ${this.level} (${this.each > 1 ? 'settling for half the rate; ' : ''}frames took ${over.toFixed(2)} of their time, my part ${busy.toFixed(2)})`;
  }
}

export class TrainTrip {
  readonly pace: Pace; private detail = QUALITY.level;
  private ride: TrainRide | null = null; private eyes: { rt: THREE.RenderTarget; cam: THREE.PerspectiveCamera }[] = [];
  private renderer!: THREE.WebGPURenderer;
  private clock = -RUN_UP - 1; private going = false; private sounding = false; private most = 0;
  failed: unknown = null;

  constructor(device: any, both: any, private out: any, w: number, h: number, readonly song: Song, heard: Promise<unknown>, private say: (x: string) => void) {
    this.pace = new Pace();
    void (async () => {
      const canvas: any = { width: 16, height: 16, style: {}, addEventListener() {}, removeEventListener() {}, getContext: () => ({ configure() {}, getCurrentTexture: () => both }) };
      const r = this.renderer = new THREE.WebGPURenderer({ canvas, device, antialias: false } as any); await r.init(); tuneRenderer(r); buildTogether(r);
      this.eyes = [0, 1].map(() => { const rt = new THREE.RenderTarget(w, h, { type: THREE.HalfFloatType, samples: 4, depthBuffer: true }), cam = new THREE.PerspectiveCamera(); cam.coordinateSystem = THREE.WebGPUCoordinateSystem; r.initRenderTarget(rt); return { rt, cam }; });
      await heard;
      const ride = new TrainRide(r, this.eyes, w, h, song.score), { title, artist } = song.score.track;
      await ride.init(title, artist); this.ride = ride;
    })().catch(e => { this.failed = e; });
  }

  /** There is a station to look at (before that, show something else). */
  get standing() { return !!this.ride?.world.opened; }
  /** Out of the station, so its frames are worth timing. */
  get away() { return this.going; }
  /** Words for the wait. */
  get wait() { const n = this.ride?.left ?? 0; return this.ride ? `Building the railway, ${n} to go` : 'Laying the track'; }

  /** One frame. `ours`: the headset is showing us, so the train may run. Gives back whether the trip is over. */
  frame(f: any, dt: number, part: number, look: { yaw: number; pitch: number }, eyes: { yaw: number; pitch: number } | null, head: THREE.Vector3, faceInv: THREE.Matrix4, ours: boolean): boolean {
    if (this.failed) throw this.failed;
    const ride = this.ride, { song } = this; if (!ride) return false;
    if (!this.going) {
      const left = ride.left; this.most = Math.max(this.most, left);
      ride.sign(left ? `Building the line: ${left} to go` : 'Departing', left && this.most ? 1 - left / this.most : null);
      if (!left && ours) { this.going = true; this.say('The train is away'); }
    } else if (ours && this.clock < 0 && !this.sounding) {
      // (The run-up is on our own clock; the song joins it at nought.)
      this.clock += dt; if (this.clock >= -0.1) { song.play(0); this.sounding = true; }
    } else if (this.sounding && ours) this.clock = this.clock > song.seconds ? this.clock + dt : Math.max(this.clock, song.now() + LEAD);
    ride.update(this.clock, ours ? dt : 0, look, eyes, head);
    ride.draw(f, part, this.out, faceInv);
    return this.clock > song.seconds + STOPPING + AT_END;
  }
  hold() { if (this.sounding) this.song.hold(); }
  carryOn() { if (this.sounding) this.song.carryOn(); }

  /** Give back what the card holds for it. */
  close() { this.song.stop(); setQualityLevel(this.detail); try { this.ride?.close(); for (const e of this.eyes) e.rt.dispose(); } catch (e) { this.say(`Clearing the train away: ${e}`); } }
}
