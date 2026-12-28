// @ts-nocheck -- TSL node typings are too strict for swizzles and number arguments.
// The tunnel: once a song, the line runs into a hill two bars before a big moment and comes out of the far
// side on it. In the dark every drum hit is a lamp on the wall and the tune is a string of signal lights;
// then daylight, a little too bright for an instant, as an eye would find it.
//
// Found ahead of time like the lake and the river (crossing.ts asks for it, and keeps the river clear).

import * as THREE from 'three/webgpu';
import { Fn, Loop, Discard, float, int, vec3, mix, abs, exp, fract, dot, length, max, min, smoothstep, step, uniform, uniformArray, attribute, positionWorld, normalGeometry, mx_noise_float } from 'three/tsl';
import type { Score } from '../score/types';
import type { Break } from '../score/breaks';
import type { Lamp } from './crossing';
import { Pools, type PooledObject } from './pool';
import type { CameraRig } from './rig';
import { AIR } from './sky';
import { HILL_FOOT, hillAt } from './models-tunnel';

/** In at `a`, out on `b`; the mouths stand at xa and xb. */
export interface Bore extends Break { xa: number; xb: number }
/** How far out the wall is, m. */
export const WALL = 6.2;
const GLOWS = 14;
/** Where the hill lies along the line, for the grass (crossing.ts). */
export const BORE = uniform(new THREE.Vector2(1e9, 1e9));
/** 0..1: how dark it is in here (the carriage reads it too). */
export const CAVE = uniform(0);

/** The one moment worth a tunnel: the biggest drop or lift that is clear of the water, with a run-up before it. */
export function findBore(sc: Score, lakes: Break[]): Break | null {
  const downs = sc.beats.filter(b => b.downbeat).map(b => b.t);
  let best: (Break & { rank: number }) | null = null;
  const last = sc.sections[sc.sections.length - 1], stop = Math.min(sc.track.durationSec - 20, last?.label === 'outro' && sc.final ? last.t - 1 : Infinity);
  // (Of two as big, the later: a song saves its best.)
  const offer = (t: number, size: number) => {
    const rank = size + 0.25 * t / sc.track.durationSec;
    let i = downs.findIndex(d => Math.abs(d - t) < 0.2);
    if (i < 4 || t < 16 || t > stop || t + 6 > sc.frontierSec) return;
    const bar = (downs[i] - downs[i - 4]) / 4, n = Math.max(1, Math.round(3.6 / bar)), a = downs[i - n];
    if (a === undefined || lakes.some(l => a < l.b + 14 && downs[i] > l.a - 8)) return;
    if (!best || rank > best.rank + 1e-6) best = { a, b: downs[i], bar, rank };
  };
  sc.sections.forEach((s, i) => { const p = sc.sections[i - 1]; if (p && s.label !== 'breakdown' && s.label !== 'outro' && s.energy > p.energy) offer(s.t, s.energy - p.energy + (s.label === 'drop' ? 0.3 : 0)); });
  for (const m of sc.moments ?? []) if (m.kind === 'drop' || m.kind === 'lift') offer(m.t, m.size + (m.kind === 'drop' ? 0.5 : 0));
  return best;
}

export class Tunnel {
  readonly group = new THREE.Group();
  readonly lining: THREE.Mesh;
  readonly pools = new Pools(24);
  private placed: PooledObject[] = [];
  private lamps = uniformArray(Array.from({ length: GLOWS }, () => new THREE.Vector4()));
  private cols = uniformArray(Array.from({ length: GLOWS }, () => new THREE.Vector4()));
  private lit = uniform(0, 'int');
  private train = uniform(0);
  private built: Bore | null = null;
  /** 0..1 how dark, and how much too bright the daylight is just after. */
  dark = 0; glare = 0;

  constructor(private rig: CameraRig) {
    this.lining = new THREE.Mesh(boreGeometry(), this.material());
    this.lining.frustumCulled = false; this.lining.visible = false;
    this.pools.warm(['tunnel-mouth', 'hill-end', 'hill-end-far', 'hill-bay', 'tree-clump', 'bush']);
    this.group.add(this.lining, this.pools.group);
  }

  private build(b: Bore) {
    for (const o of this.placed) this.pools.release(o);
    this.placed = []; this.built = b;
    const put = (m: string, x: number, d: number, y = 0, sx = 1, s = 1, turn = 0) => {
      const o = this.pools.acquire(m); if (!o) return;
      o.x = x; o.z = -d; o.y = y; o.sx = sx * s; o.sy = o.sz = s; o.rotY = turn; this.pools.write(o); this.placed.push(o);
    };
    put('tunnel-mouth', b.xa, 0); put('tunnel-mouth', b.xb, 0);
    put('hill-end', b.xa, 0); put('hill-end-far', b.xb, 0);
    const n = Math.max(1, Math.round((b.xb - b.xa) / 24)), w = (b.xb - b.xa) / n;
    for (let i = 0; i < n; i++) put('hill-bay', b.xa + i * w, 0, 0, w / 24);
    // Trees on its shoulders, thickest on top.
    for (let i = 0; i < 20; i++) {
      const h = (k: number) => Math.abs(Math.sin((i + 1) * 12.9898 * k + b.xa) * 43758.5) % 1, x = b.xa - 16 + h(1) * (b.xb - b.xa + 32), d = 13 + h(2.7) * 50;
      put(i % 3 ? 'tree-clump' : 'bush', x, d, hillAt(x - b.xa, d, b.xb - b.xa) - 0.4, 1, 0.75 + h(3.3) * 0.5, h(5) * 6);
    }
    this.pools.flush();
  }

  update(s: number, trainX: number, b: Bore | null, lights: Lamp[]) {
    const near = !!b && trainX > b.xa - 420 && trainX < b.xb + 160;
    this.group.visible = this.lining.visible = near;
    BORE.value.set(near ? b.xa : 1e9, near ? b.xb : 1e9);
    this.dark = this.glare = 0;
    if (near) {
      if (this.built !== b) this.build(b);
      this.lining.position.x = b.xa; this.lining.scale.x = b.xb - b.xa;
      this.train.value = trainX;
      // The mouths cross the window in about half a second, half way at the moment itself.
      const at = trainX + this.mid * WALL, of = (x: number) => Math.min(1, Math.max(0, x / 9 + 0.5));
      this.dark = of(at - b.xa) * of(b.xb - at + 1.5);
      this.glare = s > b.b - 0.12 ? Math.min(1, (s - b.b + 0.12) / 0.12) * Math.exp(-Math.max(0, s - b.b) / 0.45) : 0;
      const n = Math.min(GLOWS, lights.length);
      for (let i = 0; i < n; i++) { const l = lights[i]; this.lamps.array[i].set(l.x, l.y, l.z, 0); this.cols.array[i].set(l.r, l.g, l.b, 0); }
      this.lit.value = n;
    }
    CAVE.value = this.dark;
  }
  /** The middle of the view: how far along for each metre out. */
  private get mid() { return Math.tan(THREE.MathUtils.degToRad(-(this.rig.spec.startYaw ?? 0))); }
  /** Where the mouths of a bore stand. */
  place(b: Break): Bore { return { ...b, xa: this.rig.travel(b.a) + this.mid * WALL, xb: this.rig.travel(b.b) + this.mid * WALL }; }

  private material() {
    const m = new THREE.MeshBasicNodeMaterial({ fog: false, side: THREE.DoubleSide });
    m.colorNode = Fn(() => {
      const p = positionWorld, N = normalGeometry, a = attribute('arc', 'float');
      // Brick rings with a stone band at each, soot thickest overhead, damp running down, cables along the wall.
      const floor0 = step(a, -0.001), ring = abs(fract(p.x.div(6)).sub(0.5)), row = abs(fract(a.div(0.34)).sub(0.5));
      const stain = mx_noise_float(vec3(p.x.mul(0.5), a.mul(0.16), 3)).mul(0.5).add(0.5), fine = mx_noise_float(vec3(p.x.mul(3), a.mul(3), 1)).mul(0.5).add(0.5);
      const brick = mix(vec3(0.2, 0.12, 0.085), vec3(0.3, 0.2, 0.15), fine).mul(smoothstep(0.5, 0.44, row).mul(0.25).add(0.75)).toVar();
      brick.assign(mix(brick, vec3(0.36, 0.33, 0.28), smoothstep(0.445, 0.46, ring)));
      brick.mulAssign(smoothstep(3, 7, a).mul(-0.72).add(1)); brick.mulAssign(smoothstep(0.55, 0.85, stain).mul(-0.5).add(1));
      const cable = min(abs(a.sub(1.9)), min(abs(a.sub(2.05)), abs(a.sub(2.32)))).toVar();
      brick.assign(mix(brick, vec3(0.035), smoothstep(0.05, 0.03, cable)));
      const alb = mix(brick, vec3(0.1, 0.09, 0.08).mul(fine.mul(0.8).add(0.5)), floor0);
      // Light: the lamps, the day at either end, and the carriage's own windows sliding along with you.
      const L = vec3(0.007, 0.008, 0.011).toVar();
      Loop({ start: int(0), end: this.lit, type: 'int' }, ({ i }) => {
        const to = this.lamps.element(i).xyz.sub(p), r2 = dot(to, to);
        L.addAssign(this.cols.element(i).xyz.mul(dot(N, to).max(0).mul(0.8).div(r2.sqrt().add(0.05)).add(0.12)).div(r2.add(0.2)));
      });
      const day = exp(p.x.sub(BORE.x).max(0).div(-7)).add(exp(BORE.y.sub(p.x).max(0).div(-9)));
      L.addAssign(AIR.above.add(AIR.sun.mul(0.05)).mul(day).mul(0.55));
      const pane = smoothstep(1.35, 0.95, abs(fract(p.x.sub(this.train).div(2.36).add(0.5)).sub(0.5)).mul(2.36));
      L.addAssign(vec3(1, 0.72, 0.42).mul(pane.mul(0.7).add(0.3)).mul(smoothstep(0.9, 1.9, p.y).mul(smoothstep(4.4, 3, p.y))).mul(floor0.oneMinus()).mul(0.11).mul(CAVE));
      return alb.mul(L);
    })();
    return m;
  }
}

/** The bore's inside, 1 m long along x to be stretched: floor, wall, and an arch over both tracks. `arc`: metres up the wall, under 0 on the floor. */
function boreGeometry() {
  const P: [number, number][] = [[0.6, 0.02], [WALL, 0.02]], cx = 2.0, r = WALL - cx, y0 = 3.1;
  P.push([WALL, 0.02], [WALL, y0]);
  for (let i = 1; i <= 14; i++) { const a = (i / 14) * 2.5; P.push([cx + Math.cos(a) * r, y0 + Math.sin(a) * r]); }
  const pos: number[] = [], nor: number[] = [], arc: number[] = [], idx: number[] = [];
  let len = -0.02;
  P.forEach(([d, y], i) => {
    if (i > 2) len += Math.hypot(d - P[i - 1][0], y - P[i - 1][1]);
    const n = i < 2 ? [0, 1, 0] : i <= 3 ? [0, 0, 1] : [0, -(y - y0) / r, (d - cx) / r];
    for (const x of [0, 1]) { pos.push(x, y, -d); nor.push(...n); arc.push(i < 2 ? -1 : Math.max(0, len)); }
    if (i && i !== 2) { const k = i * 2; idx.push(k - 2, k - 1, k, k - 1, k + 1, k); }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('arc', new THREE.Float32BufferAttribute(arc, 1));
  g.setIndex(idx);
  return g;
}

/** Is this spot under the hill (or right at its foot)? */
export const underHill = (b: Bore | null, x: number, d: number, pad = 0) => !!b && d > WALL - 0.6 && d < 92 + pad && x > b.xa - (d > 11 ? HILL_FOOT : 1) - pad && x < b.xb + (d > 11 ? HILL_FOOT : 1) + pad;
