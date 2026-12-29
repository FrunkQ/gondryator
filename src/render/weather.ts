// @ts-nocheck -- TSL node typings are too strict for swizzles and number arguments.
// Weather that listens. A quiet stretch of the song may bring rain: the clouds join up over the four bars before
// it, the first drops land on the glass with the hi-hats, and it starts to pour on the section's first beat. It
// stops dead on the first beat of the next, louder one, and the sun comes out on wet ground, which is the best
// light there is. Everything here is worked out from the song time alone, so a seek lands in the right weather.

import * as THREE from 'three/webgpu';
import { Fn, uniform, uniformArray, positionLocal, vec2, vec3, vec4, float, floor, fract, hash, smoothstep, fwidth, abs, dot, normalize, positionWorld, cameraPosition } from 'three/tsl';
import type { Pack } from '../packs/types';
import { gridAt, type Score } from '../score/types';
import type { Crossed } from './crossing';
import type { Break } from '../score/breaks';
import { QUALITY } from './quality';
import { airColour } from './sky';
import { U as SU } from './shaders';

/** Drops the hi-hats have put on the glass: where (window x and y, m), when, how big. */
const DROPS = 24;
export const HATS = uniformArray(Array.from({ length: DROPS }, () => new THREE.Vector4(0, 0, -99, 0)));
export const HAT_COUNT = DROPS;

interface Spell { a: number; b: number; bar: number; /** When the sun comes out. */ out: number }
const smooth = (x: number) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };

export class Weather {
  readonly group = new THREE.Group();
  private score: Score | null = null;
  private spells: Spell[] = [];
  private key = '';
  private ptr = -1; private next = 0; private last = -1e9;
  private fall = uniform(0);
  private pour = uniform(0);
  private sheets: THREE.Mesh[];

  constructor(private pack: Pack, private water: () => Crossed[], private bore: () => Break | null = () => null) {
    this.sheets = [[3.4, 0.6], [8.5, 1.3]].map(([z, k], i) => this.sheet(z, k, i));
    this.group.add(...this.sheets);
    this.group.visible = false;
  }

  setScore(score: Score | null) { this.score = score; this.spells = []; this.key = ''; this.ptr = -1; this.last = -1e9; }

  /** Which stretches are wet: at most one in three, never the first, never next to the water, and always with a brighter part after it. */
  private plan(s: number) {
    const sc = this.score;
    if (!sc) return;
    const S = sc.sections, W = this.water(), key = `${S.length}/${sc.final}/${W.length}/${this.bore()?.b}`;
    if (key === this.key) return;
    this.key = key;
    // (Until the train pulls away nothing is settled.)
    const kept = s < 0.5 ? [] : this.spells.filter(p => p.a - 4 * p.bar < s + 2), out: Spell[] = [...kept];
    let since = 9;
    for (let i = 0; i < S.length; i++, since++) {
      if (kept.some(p => Math.abs(p.a - S[i].t) < 0.1)) { since = 0; continue; }
      const n = S[i + 1];
      if (!n || i === 0 || since < 3 || !['verse', 'breakdown', 'bridge'].includes(S[i].label)) continue;
      const bar = (gridAt(sc, S[i].t)?.beatSec ?? 0.5) * 4, len = n.t - S[i].t;
      if (len < 5 * bar || S[i].t - 4 * bar < s || n.label === 'outro' || n.energy <= S[i].energy) continue;
      if (W.some(c => c.a < n.t + 4 && c.b > S[i].t - 6)) continue;
      // (A tunnel at the end of it: the rain stops while you are in the dark, and you come out into the sun.)
      const T = this.bore(), under = T && Math.abs(T.b - n.t) < 0.3;
      out.push({ a: S[i].t, b: under ? T!.a + 0.6 : n.t, bar: under ? Math.min(bar, (T!.b - T!.a - 0.8) / 1.5) : bar, out: n.t }); since = 0;
    }
    this.spells = out.sort((p, q) => p.a - q.a);
  }

  /** The weather at song time s: cloud, falling rain, wet ground, drops on the glass, and the burst of sun afterwards. */
  at(s: number) {
    const w = { cloud: 0, rain: 0, wet: 0, glass: 0, burst: 0, sky: false };
    for (const { a, b, bar, out } of this.spells) {
      if (s < a - 14 && s < a - 4 * bar || s > b + 60) continue;
      w.cloud = Math.max(w.cloud, smooth((s - a + 4 * bar) / (4.5 * bar)) * (1 - smooth((s - b + 0.3) / (1.5 * bar))));
      w.rain = Math.max(w.rain, s < a - 0.03 ? 0 : (0.35 + 0.65 * smooth((s - a) / (2 * bar))) * (1 - smooth((s - b + 0.25) / 0.3)));
      w.wet = Math.max(w.wet, smooth((s - a) / (3 * bar)) * Math.exp(-Math.max(0, s - b) / 7));
      w.glass = Math.max(w.glass, s < a - bar ? 0 : 0.012 + 0.6 * smooth((s - a) / (3 * bar)) * (1 - smooth((s - b) / 6)));
      if (s > out - 0.1) w.burst = Math.max(w.burst, smooth((s - out + 0.1) / 0.3) * Math.exp(-(s - out) / (3 * bar)));
      if (s > a - 14 && s < b - 6) w.sky = true;
    }
    return w;
  }

  /** Change the light for the weather. Returns true while it is anything but plain. */
  daylight(s: number, day: { sky: THREE.Color; horizon: THREE.Color; sun: THREE.Color; inten: number; fog: number }) {
    const w = this.at(s), c = w.cloud;
    if (c < 0.002 && w.burst < 0.01 && w.wet < 0.01) return false;
    const lum = day.horizon.r * 0.3 + day.horizon.g * 0.5 + day.horizon.b * 0.2, grey = new THREE.Color(0.68, 0.73, 0.78).multiplyScalar(lum * 1.05);
    day.sky.lerp(grey, 0.7 * c); day.horizon.lerp(grey, 0.8 * c);
    day.inten *= (1 - 0.86 * c) * (1 + 0.4 * w.burst);
    day.fog = day.fog * (1 + 1.1 * c) + 0.0011 * w.rain;
    return true;
  }

  update(s: number, yaw: number) {
    // (The clock has jumped: a seek, or the train pulling away after a wait it ran through. Plan again from here, as crossing.ts does.)
    if (Math.abs(s - this.last) > 2) this.key = '';
    this.plan(s);
    const w = this.at(s), dt = Math.min(0.1, Math.max(0, s - this.last)), sc = this.score;
    SU.wet.value = w.wet;
    this.pour.value = w.rain;
    this.fall.value = (this.fall.value + dt * Math.hypot(SU.speed.value, 8)) % 3000;
    this.group.visible = w.rain > 0.01 && QUALITY.level >= 1;
    this.sheets[1].visible = QUALITY.level >= 2;
    // Each hat puts a drop on the pane, at its moment, somewhere in view.
    if (sc && (Math.abs(s - this.last) > 1 || this.ptr < 0)) { let lo = 0, hi = sc.events.length; while (lo < hi) { const m = (lo + hi) >> 1; if (sc.events[m].t <= s) lo = m + 1; else hi = m; } this.ptr = lo; for (const v of HATS.array) v.z = -99; }
    this.last = s;
    if (sc) for (; this.ptr < sc.events.length && sc.events[this.ptr].t <= s; this.ptr++) {
      const e = sc.events[this.ptr];
      if ((e.kind !== 'hat' && e.kind !== 'snare') || w.glass <= 0 || s > (this.spells.find(p => s < p.b)?.b ?? -1)) continue;
      for (let i = 0; i < (e.kind === 'snare' ? 3 : 1); i++) {
        const h = (k: number) => Math.abs(Math.sin((e.t + i * 3.7) * 91.7 * k) * 4375.8) % 1, W = this.pack.window;
        HATS.array[this.next++ % DROPS].set(-Math.tan(-yaw + (h(1) - 0.5) * 1.1) * W.distance, this.pack.rig.eyeHeight + W.bottom + W.height * (0.2 + 0.7 * h(2.3)), e.t, (0.006 + 0.007 * h(3.1)) * (0.7 + 0.5 * e.vel));
      }
    }
  }

  /** Is the painted sky an overcast one now? (Painted well ahead, and let clear as the rain ends.) */
  overcast(s: number) { return this.at(s).sky; }

  /** Rain in the air: streaks on a sheet beside the train, leaning back with its speed. */
  private sheet(z: number, scale: number, seed: number) {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false });
    const all = Fn(() => {
      const p = positionLocal.xy;
      const sum = float(0).toVar();
      for (const [k, L, o, lean] of [[9 / scale, 3.2 * scale, 0, -8.6], [15 / scale, 2.3 * scale, 31, -7]]) {
        const dir = normalize(vec2(SU.speed.negate(), lean)), along = dot(p, dir), across = dot(p, vec2(dir.y.negate(), dir.x));
        const lane = across.mul(k), id = floor(lane), h = hash(id.add(o + 200 + seed * 77)), u = along.sub(this.fall.mul(h.mul(0.25).add(0.9))).div(L).add(h.mul(17)), c = hash(floor(u).mul(13).add(id.mul(7)).add(o + 900));
        const x = abs(fract(lane).sub(0.5).add(c.sub(0.5).mul(0.6))).div(k), px = fwidth(across).max(0.0005), wide = px.max(0.003 * scale);
        const f = fract(u), end = fract(c.mul(37)).mul(0.22).add(0.09), body = smoothstep(0.0, end.mul(0.4), f).mul(smoothstep(end, end.mul(0.5), f)).mul(fract(c.mul(91)).mul(0.7).add(0.5));
        sum.addAssign(smoothstep(wide.mul(1.3), wide.mul(0.2), x).mul(body).mul(smoothstep(this.pour.mul(0.8), this.pour.mul(0.8).sub(0.1), c)).mul(float(0.003 * scale).div(wide).min(1)));
      }
      const v = normalize(positionWorld.sub(cameraPosition));
      return vec4(airColour(vec3(v.x, 0, v.z)).mul(1.12).add(0.02), sum.min(1).mul(0.24));
    })();
    m.colorNode = all.rgb; m.opacityNode = all.a;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(z * 9, z * 4).translate(0, 2, -z), m);
    mesh.renderOrder = 7 - seed; mesh.frustumCulled = false;
    return mesh;
  }
}
