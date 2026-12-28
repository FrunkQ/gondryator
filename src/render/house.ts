// @ts-nocheck -- TSL node typings are too strict for swizzles and number arguments.
// The haunted house: what the ghost train does when the drums drop out of the song. On the bar line where
// they leave, the car smashes through a pair of doors into a great hall. In there the notes are what
// lives in the house (pack.house): coffins fly open on whatever kicks are left, ancestors stare down on
// the snares, spirits hang at the pitch of the melody. On the very hit that brings the drums back, the far
// doors burst and you are out in the night again.
//
// Found ahead of time like the train's lake (crossing.ts), and never changed once it is near.

import * as THREE from 'three/webgpu';
import { Fn, vec2, vec3, float, mix, abs, exp, fract, floor, length, smoothstep, step, sin, mod, positionWorld, cameraPosition, normalWorldGeometry } from 'three/tsl';
import { findBreaks, type Break } from '../score/breaks';
import type { Score } from '../score/types';
import type { Pack, CrossingLayer } from '../packs/types';
import type { CameraRig } from './rig';
import { Pools, type PooledObject } from './pool';
import { DOOR, HALL } from './models-house';
import { NIGHT, nightAir } from './nightsky';
import { soft, relief } from './noise';
import { SHORE } from './crossing';
import { U } from './shaders';

interface Stay extends Break { xa: number; xb: number }
/** From the middle of the car to its nose, m: that is what hits the doors. */
const NOSE = 1.4, FLOOR = 0.12;

export class House {
  readonly group = new THREE.Group();
  readonly hall: THREE.Mesh;
  readonly pools = new Pools(48);
  list: Stay[] = [];
  /** 0..1: how far under its roof the rider is. */
  inside = 0;
  /** Called when a house has been found, to clear what stands there. */
  readonly onChange: (() => void)[] = [];
  private slope: number;
  private score: Score | null = null;
  private seen = '';
  private lastS = -1e9;
  private fronts: PooledObject[] = [];
  private doors: PooledObject[] = [];
  /** The furniture, and the coffins that spring up on every other beat. */
  private fittings: { o: PooledObject; t: number }[] = [];
  private dressed: Stay | null = null;

  constructor(private pack: Pack, private rig: CameraRig) {
    const yaw = THREE.MathUtils.degToRad(rig.spec.startYaw ?? 0);
    this.slope = Math.tan(yaw + (rig.hitAngle?.(yaw) ?? 0));
    this.hall = new THREE.Mesh(hallGeometry(), hallMaterial());
    this.hall.frustumCulled = false;
    this.hall.visible = false;
    this.pools.warm(['house-front', 'house-door', 'coffin', 'candelabra', 'armour', 'ancestor-0', 'ancestor-1', 'ancestor-2', 'chandelier']);
    this.group.add(this.hall, this.pools.group);
    for (let i = 0; i < 2; i++) this.fronts.push(this.pools.acquire('house-front')!);
    for (let i = 0; i < 4; i++) this.doors.push(this.pools.acquire('house-door')!);
    this.pools.group.visible = false;
    // The track runs level through the house, low enough for its doors.
    if ('level' in rig) (rig as any).level = (s: number, h: number) => {
      for (const c of this.list) {
        const k = Math.min(THREE.MathUtils.smoothstep(s, c.a - 2.4, c.a - 0.5), 1 - THREE.MathUtils.smoothstep(s, c.b + 0.5, c.b + 2.6));
        if (k > 0) h += (1.15 - h) * k;
      }
      return h;
    };
  }

  setScore(score: Score | null) { this.score = score; this.seen = ''; this.list = []; this.lastS = -1e9; }

  /** Is this spot (x along the line, d metres to the side) in the house, or in its way? */
  holds(x: number, d: number, pad = 0) { return this.list.some(c => x > c.xa - 5 - pad && x < c.xb + 5 + pad) && Math.abs(d) < 25 + pad; }

  /** What a note of this layer is, if it lands in the hall. */
  layerFor(id: string, t: number): CrossingLayer | undefined {
    const L = this.pack.house?.[id];
    if (!L) return undefined;
    const x = this.rig.travel(t) + L.depth * this.slope;
    return this.list.some(c => x > c.xa + 2.5 && x < c.xb - 2.5) ? L : undefined;
  }

  update(s: number, trainX: number) {
    const sc = this.score;
    if (sc) {
      const now = `${sc.track.hash} ${sc.frontierSec} ${sc.final} ${sc.sections.length} ${sc.events.length}`;
      if (now !== this.seen) {
        this.seen = now;
        const fresh = this.lastS < -1e8 || Math.abs(s - this.lastS) > 2, near = s + 14;
        const kept = fresh ? [] : this.list.filter(c => c.a < near && c.b > s - 12);
        // (The two longest breaks: it is an event.)
        const found = findBreaks(sc).filter(b => b.a > 0.12 * sc.track.durationSec).sort((p, q) => (q.b - q.a) - (p.b - p.a)).slice(0, 2)
          .filter(b => (fresh || b.a >= near) && !kept.some(c => b.a < c.b + 12 && b.b > c.a - 12))
          .map(b => ({ ...b, xa: this.rig.travel(b.a) + NOSE, xb: this.rig.travel(b.b) + NOSE }));
        const was = JSON.stringify(this.list);
        this.list = [...kept, ...found].sort((p, q) => p.a - q.a);
        if (JSON.stringify(this.list) !== was) for (const f of this.onChange) f();
      }
    }
    this.lastS = s;
    const c = this.list.find(q => q.xb > trainX - 160 && q.xa < trainX + 520);
    this.hall.visible = this.pools.group.visible = !!c;
    this.inside = c ? Math.min(THREE.MathUtils.smoothstep(trainX, c.xa - 3, c.xa + 5), 1 - THREE.MathUtils.smoothstep(trainX, c.xb - 5, c.xb + 1)) : 0;
    NIGHT.inside.value = this.inside;
    if (!c) { SHORE.value.set(1e9, 1e9, 0); return; }
    // (Nothing grows indoors: the meadow keeps off the same strip as it does for a quay.)
    SHORE.value.set(c.xa + 26, c.xb - 26, 0);
    this.hall.position.x = c.xa;
    this.hall.scale.x = c.xb - c.xa;
    this.fronts.forEach((o, i) => { o.x = i ? c.xb : c.xa; o.y = o.z = 0; o.rotY = i ? Math.PI : 0; this.pools.write(o); });
    this.doors.forEach((o, i) => {
      const out = i >> 1, right = i & 1, t = s - (out ? c.b : c.a);
      // Hit by the nose, they fly open, bounce off the wall and shudder to rest.
      const k = t <= 0 ? 0 : 1 - Math.exp(-t * 13) * Math.cos(t * 9), th = 1.75 * k;
      o.x = (out ? c.xb : c.xa) + (out ? -0.1 : 0.1); o.y = FLOOR; o.z = right ? DOOR.half : -DOOR.half;
      o.rotY = right ? Math.PI - th : th;
      this.pools.write(o);
    });
    if (this.dressed !== c) { this.dressed = c; this.furnish(c); }
    for (const f of this.fittings) if (f.t > -1e8) {
      // Sprung up out of the floor: a dash that ends, with a wobble, on the beat.
      const k = THREE.MathUtils.smoothstep(s, f.t - 0.22, f.t), w = s > f.t ? Math.exp(-(s - f.t) * 5) * Math.sin((s - f.t) * 16) : 0;
      f.o.y = FLOOR - (1 - k) * 5; f.o.sy = 1.6 * (1 + w * 0.09);
      this.pools.write(f.o);
    }
    this.pools.flush();
  }

  private furnish(c: Stay) {
    for (const f of this.fittings) this.pools.release(f.o);
    this.fittings.length = 0;
    const put = (model: string, x: number, y: number, d: number, k: number, t = -1e9) => {
      if (x < c.xa + 2.5 || x > c.xb - 2.5) return;
      const o = this.pools.acquire(model);
      if (!o) return;
      o.x = x; o.y = y; o.z = d; o.sx = o.sy = o.sz = k; o.rotY = d > 0 ? Math.PI : 0;
      this.pools.write(o);
      this.fittings.push({ o, t });
    };
    // A bay is ten metres (hallMaterial): armour at the pilasters, somebody's portrait under each window.
    let n = Math.round(c.xa) % 3;
    for (let b = Math.ceil(c.xa / 10); b * 10 < c.xb; b++) for (const side of [-1, 1]) {
      put('armour', b * 10, FLOOR, side * 14, 1.1);
      put(`ancestor-${(b * 2 + n + (side > 0 ? 1 : 0)) % 3}`, b * 10 + 5, 4.2, side * 14.95, 1);
      if (b % 2 === (side > 0 ? 1 : 0)) put('candelabra', b * 10 + 2.4, FLOOR, side * 12.6, 1.5);
      else if (side < 0) put('chandelier', b * 10 + 5, HALL.high + 1.2, side * 6.5, 1.3);
    }
    for (const b of this.score?.beats ?? []) if ((b.downbeat || b.beat === 3) && b.t > c.a + 0.3 && b.t < c.b - 0.3)
      for (const side of [-1, 1]) put('coffin', this.rig.travel(b.t) + 9.6 * this.slope, FLOOR, side * 9.6, 1.6, b.t);
  }
}

/** Floor, walls and roof, one metre long (stretched to the length of the break). */
function hallGeometry() {
  const { half: Z, high: H } = HALL, g = new THREE.BufferGeometry(), P: number[] = [], N: number[] = [];
  const quad = (a: number[], b: number[], n: number[]) => { // (y, z) of its two long edges
    for (const [x, e] of [[0, a], [1, a], [1, b], [0, a], [1, b], [0, b]] as const) { P.push(x, e[0], e[1]); N.push(...n); }
  };
  quad([FLOOR, -Z], [FLOOR, Z], [0, 1, 0]);
  quad([0, -Z], [H, -Z], [0, 0, 1]);
  quad([0, Z], [H, Z], [0, 0, -1]);
  quad([H, -Z], [H + 5, 0], [0, -0.95, 0.31]);
  quad([H, Z], [H + 5, 0], [0, -0.95, -0.31]);
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  return g;
}

/** Everything the hall is made of, worked out from where you look: marble, panelling, damask, tall windows. */
function hallMaterial() {
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0, side: THREE.DoubleSide });
  const p = positionWorld, n = normalWorldGeometry, D = length(p.sub(cameraPosition));
  const isFloor = step(0.8, n.y.abs()).mul(step(p.y, 1)), isRoof = step(HALL.high - 0.01, p.y), isWall = isFloor.add(isRoof).min(1).oneMinus();
  const grime = soft(p.xz.add(p.y).mul(0.06)), fine = soft(vec2(p.x, p.y.add(p.z)).mul(0.34));
  // Marble squares, worn, with a long carpet under the track.
  const tile = p.xz.div(1.6), chk = mod(floor(tile.x).add(floor(tile.y)), 2), seam = smoothstep(0.485, 0.5, abs(fract(tile).sub(0.5)).x.max(abs(fract(tile).sub(0.5)).y));
  const marble = mix(vec3(0.03, 0.026, 0.032), vec3(0.34, 0.31, 0.27), chk).mul(smoothstep(0.95, 0.55, fine.b).mul(0.4).add(0.6)).mul(grime.r.mul(0.6).add(0.55)).mul(seam.oneMinus());
  const cz = abs(p.z), carpet = step(cz, 2.6), hem = smoothstep(0.05, 0.02, abs(cz.sub(2.3)));
  const rug = mix(vec3(0.2, 0.012, 0.02), vec3(0.5, 0.32, 0.08), hem.add(smoothstep(0.1, 0.05, abs(length(fract(vec2(p.x.div(2), cz.div(2))).sub(0.5)).sub(0.3))).mul(0.5)).min(1)).mul(fine.a.mul(0.5).add(0.6));
  // Bays of ten metres: a pilaster, then wall, with a tall window in the middle of each, high up.
  const bay = fract(p.x.div(10)).sub(0.5).mul(10), pil = smoothstep(4.42, 4.46, abs(bay));
  const wx = bay, wy = p.y.sub(9.2), arch = length(vec2(wx, wy.sub(4).max(0).mul(0.8))).sub(1.5), win = smoothstep(0.03, -0.03, arch).mul(step(0, wy)).mul(isWall), rimW = smoothstep(0.32, 0.28, arch).mul(step(-0.3, wy)).mul(isWall).mul(win.oneMinus());
  const lead = smoothstep(0.05, 0.03, abs(fract(wx.mul(0.8).add(wy.mul(0.8))).sub(0.5))).max(smoothstep(0.05, 0.03, abs(fract(wx.mul(0.8).sub(wy.mul(0.8))).sub(0.5)))).max(smoothstep(0.06, 0.04, abs(wx)));
  // Damask: a tall ogee pattern with a flower in it, two shades of the same green.
  const du = vec2(p.x.mul(0.8), p.y.mul(0.5)), row = floor(du.y), dc = fract(vec2(du.x.add(row.mul(0.5)), du.y)).sub(0.5), da = dc.y.atan(dc.x);
  const petal = smoothstep(0.03, -0.03, length(dc.mul(vec2(1.2, 0.9))).sub(abs(sin(da.mul(3))).mul(0.17).add(0.13))), ogee = smoothstep(0.05, 0.02, abs(abs(dc.x).add(dc.y.abs().mul(0.9)).sub(0.47)));
  const figure = petal.max(ogee), torn = smoothstep(0.7, 0.78, grime.g.add(fine.g.mul(0.12)));
  const paper = mix(mix(vec3(0.028, 0.055, 0.045), vec3(0.075, 0.12, 0.08), figure), vec3(0.16, 0.13, 0.1).mul(fine.r.add(0.4)), torn).mul(smoothstep(1.0, 0.45, grime.r).mul(0.6).add(0.5));
  // Panelling below, with a rail along the top of it.
  const pw = abs(fract(p.x.div(1.67)).sub(0.5)).mul(1.67), panel = smoothstep(0.6, 0.63, pw).max(smoothstep(1.15, 1.18, abs(p.y.sub(1.75))));
  const oak = mix(vec3(0.05, 0.025, 0.014), vec3(0.13, 0.066, 0.034), soft(vec2(p.x.mul(0.7), p.y.mul(0.05))).r).mul(panel.mul(0.45).add(0.6)), low = step(p.y, 3.3), rail = smoothstep(0.14, 0.1, abs(p.y.sub(3.35)));
  const stone = vec3(0.16, 0.145, 0.15).mul(fine.r.mul(0.6).add(0.5));
  let wall = mix(mix(paper, oak, low), vec3(0.17, 0.09, 0.045), rail);
  wall = mix(wall, stone, pil.max(rimW));
  wall = mix(wall, vec3(0.01), win);
  const beam = smoothstep(4.1, 4.2, abs(bay)).max(smoothstep(0.36, 0.33, abs(fract(p.z.div(4)).sub(0.5)).mul(4)));
  const roof = mix(vec3(0.018, 0.012, 0.012), vec3(0.075, 0.042, 0.026), beam).mul(fine.r.mul(0.6).add(0.6));
  m.colorNode = mix(mix(wall, roof, isRoof), mix(marble, rug, carpet), isFloor);
  m.roughnessNode = mix(mix(float(0.75), float(0.5), low.mul(isWall)), mix(grime.g.mul(0.3).add(0.12), float(0.95), carpet), isFloor);
  m.normalNode = relief(isWall.mul(panel.mul(low).mul(0.5).add(pil).add(rimW).add(figure.mul(0.05))).add(beam.mul(isRoof)).mul(exp(D.mul(-0.03))).mul(0.06));
  // Moonlight and lightning in the windows; it falls across the floor below them. Candle glow lies along the walls,
  // and the pattern in the paper wakes on the beat, as fairground paint does under black light.
  const sky = nightAir(vec3(0.2, 0.25, 0).add(vec3(0, 0, n.z.negate()))).mul(1.8).add(vec3(0.5, 0.56, 0.8).mul(NIGHT.flash));
  const panes = sky.mul(win).mul(lead.oneMinus()).mul(fine.r.mul(0.7).add(0.5));
  const fall = abs(p.z).sub(9.5), patch = smoothstep(1.7, 1.2, abs(bay.add(fall.mul(0.3)))).mul(smoothstep(3.6, 2.6, abs(fall))).mul(smoothstep(0.08, 0.14, abs(fract(fall.mul(0.42)).sub(0.5)))).mul(isFloor);
  const shaft = vec3(0.05, 0.07, 0.11).add(vec3(0.5, 0.55, 0.8).mul(NIGHT.flash)).mul(patch).mul(chk.mul(0.6).add(0.3));
  const candle = vec3(1.0, 0.42, 0.13).mul(exp(p.y.sub(2.2).abs().mul(-0.42))).mul(U.showTime.mul(2.3).add(p.x.mul(0.3)).sin().mul(0.08).add(0.92));
  const uv = mix(vec3(0.02, 0.5, 0.28), vec3(0.42, 0.06, 0.6), smoothstep(-0.4, 0.4, sin(p.x.mul(0.09)))).mul(figure).mul(torn.oneMinus()).mul(isWall).mul(low.oneMinus()).mul(pil.max(win).max(rimW).oneMinus()).mul(U.kick.mul(0.75).add(0.17));
  m.emissiveNode = panes.add(shaft).add(m.colorNode.mul(candle).mul(isRoof.oneMinus()).mul(mix(float(1.5), float(0.42), isFloor))).add(uv);
  return m;
}
