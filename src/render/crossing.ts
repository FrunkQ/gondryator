// @ts-nocheck -- TSL node typings are too strict for swizzles and number arguments.
// The Crossing: what the ride does when the floor drops out of the song. The land ends, on the bar line
// where the drums leave, and the line runs on over still water. The sun goes down as you cross, night
// falls, each melody note is a lantern on the lake; and on the very hit where the drums come back, the
// far shore arrives and the sun breaks over the hills.
//
// Everything here can be known early because the breaks are found ahead of time (score/breaks.ts). A
// shore is a slanted line, further on the deeper it lies, so that it comes into view at the leading edge
// of the window at every depth at once, exactly on its beat, as the scenery does.

import * as THREE from 'three/webgpu';
import {
  Fn, If, Loop, uniform, uniformArray, vec2, vec3, vec4, float, int, mix, max, abs, exp, pow, dot, sin, cos, length, normalize, reflect,
  smoothstep, step, clamp, select, positionWorld, cameraPosition, mx_noise_float, Discard, fract, floor,
} from 'three/tsl';
import { findBreaks, type Break } from '../score/breaks';
import { BORE, findBore, underHill, type Bore, type Tunnel } from './tunnel';
import { QUALITY } from './quality';
import type { Score } from '../score/types';
import type { CameraRig } from './rig';
import { hazeRun, AIR, airColour } from './sky';
import { U } from './shaders';
import { hillHeights } from './horizon';

/** Metres out from the line: where the embankment meets the water, and the far bank. */
export const BANK = 8.6, FAR_BANK = 312;
/** Height of the water: over the fields' level, so that the ground needs no hole in it. */
const LEVEL = 0.14;
/** The shores of the water now in sight: (near end x, far end x, metres further on per metre of depth). */
export const SHORE = uniform(new THREE.Vector3(1e9, 1e9, 0));
/** A river (river.ts): how far out its far bank is, and how wide the two arms are that join it to the hills. */
export const FAR_SIDE = 54, MOUTH = 34;
/** 1 while the water in sight is a river, not a lake. */
const RIVER = uniform(0);
/** Metres inside the water's edge at `along` (x less the shore's slant), `d` metres out: under 0 on land. */
const inside = (along: any, d: any) => along.sub(SHORE.x).min(SHORE.y.sub(along)).min(max(float(FAR_SIDE).sub(d), float(MOUTH).sub(along.sub(SHORE.x).min(SHORE.y.sub(along)))).add(RIVER.oneMinus().mul(1e4)));
/** 1 where nothing grows: under water, on the quays and their ramps, and in the footings of the sea wall. */
export const paved = Fn(([p]) => {
  const d = p.z.negate(), x = p.x.sub(d.mul(SHORE.z));
  const quay = step(5.6, d).mul(step(d, 240)).mul(step(SHORE.x.sub(26), x)).mul(step(x, SHORE.y.add(26)));
  // (And none under the hill a tunnel goes through.)
  return mix(quay, step(5.6, d).mul(step(-1.5, inside(x, d))), RIVER).max(step(BORE.x.sub(1), p.x).mul(step(p.x, BORE.y.add(1))).mul(step(1, d)).mul(step(d, 60)));
});

/** A lamp the water mirrors. */
export interface Lamp { x: number; y: number; z: number; r: number; g: number; b: number }
const LAMPS = 24;

/** The light at one moment, as a pack's `light` keys give it. */
export interface Daylight { sky: THREE.Color; horizon: THREE.Color; sun: THREE.Color; inten: number; elev: number; az: number; fog: number; stars: number }
const key = (sky: string, horizon: string, sun: string, inten: number, elev: number, az: number, fog: number, stars = 0): Daylight =>
  ({ sky: new THREE.Color(sky), horizon: new THREE.Color(horizon), sun: new THREE.Color(sun), inten, elev, az, fog, stars });
const DUSK = key('#40568f', '#f2935a', '#ff8a45', 2.6, 3.5, -46, 0.0016);
const AFTERGLOW = key('#1b2a60', '#a8566a', '#ff6a50', 0.4, -2.5, -42, 0.0012, 0.2);
const NIGHT = key('#070d24', '#18264e', '#8ea8e6', 0.2, -9, -38, 0.0009, 1);
const FIRST_LIGHT = key('#101d48', '#54406c', '#ff8a78', 0.2, -4.5, -32, 0.0011, 0.6);
const BRINK = key('#294480', '#d98a68', '#ff9560', 0.5, -0.5, -27, 0.0013, 0.06);
const SUNRISE = key('#3f70b8', '#f0ae78', '#ffa24e', 3.6, 6, -27, 0.0011);
const MORNING = key('#447ac2', '#e6c09a', '#ffc98e', 4.0, 11, -34, 0.0012);

/** The water is an event: the two longest breaks of a song, not the thin stretches near its start. */
function pick(all: Break[], sc: Score): Break[] {
  return all.filter(b => b.a > 0.12 * sc.track.durationSec).sort((p, q) => (q.b - q.a) - (p.b - p.a)).slice(0, 2);
}

/** Something afloat: its middle, half its length, how high it stands, and its colour. */
export interface Hull { x: number; z: number; half: number; top: number; r: number; g: number; b: number }
const HULLS = 12;

/** Where a river may run: a part of the song with its drums in, eight bars or longer, clear of any lake. At most two. */
function banks(sc: Score, lakes: Break[], bore: Break | null): Break[] {
  const S = sc.sections, downs = sc.beats.filter(b => b.downbeat).map(b => b.t), out: (Break & { rank: number })[] = [];
  S.forEach((sec, i) => {
    const end = S[i + 1]?.t ?? (sc.final ? sc.track.durationSec : Infinity);
    if (sec.label === 'breakdown' || sec.label === 'intro' || sec.label === 'outro' || end > sc.frontierSec) return;
    // (A tunnel in the way: the river turns off a bar before it, or joins the line two bars after.)
    const cut = !!bore && bore.a < end + bore.bar && bore.b > sec.t - bore.bar;
    const D = downs.filter(t => t > sec.t - 0.1 && t < end + 0.1 && !(cut && t > bore!.a - 0.9 * bore!.bar && t < bore!.b + 1.9 * bore!.bar));
    if (cut && bore!.a > sec.t) while (D.length && D[D.length - 1] > bore!.b) D.pop();
    const n = Math.min(24, D.length - 1);
    if (n < (cut ? 5 : 7)) return;
    const a = D[0], b = D[n], bar = (b - a) / n;
    if (b > sc.track.durationSec - 14) return; // (the last station is no place for one)
    if (lakes.some(l => a < l.b + 14 && b > l.a - 9)) return;
    // (A quieter part suits it best, and its return: the loudest parts have the town to themselves.)
    out.push({ a, b, bar, rank: (sec.label === 'verse' ? 0 : 1) + sec.energy * 0.5 });
  });
  const got: Break[] = [];
  for (const r of out.sort((p, q) => p.rank - q.rank || p.a - q.a)) if (got.length < 2 && !got.some(g => r.a < g.b + 40 && r.b > g.a - 40)) got.push({ a: r.a, b: r.b, bar: r.bar });
  return got;
}

export interface Crossed extends Break { xa: number; xb: number }

export class Crossing {
  readonly water: THREE.Mesh;
  list: Crossed[] = [];
  /** The rivers beside the line, on a ride that has them, and the one now in sight. */
  rivers: Crossed[] = [];
  /** The hill the line goes through on the way to the song's big moment (tunnel.ts), if this ride has one. */
  bore: Bore | null = null;
  tunnel: Tunnel | null = null;
  river: Crossed | null = null;
  private bridges = uniformArray(Array.from({ length: 2 }, () => new THREE.Vector4(1e9, 0, 0, 0)));
  /** Metres further on per metre of depth: the leading edge of the resting view. */
  slope = 1;
  /** Told when the list has changed, to clear what stood where there is now water. */
  onChange: (() => void) | null = null;
  private lamps = uniformArray(Array.from({ length: LAMPS }, () => new THREE.Vector4(0, -1, 0, 0)));
  private lampCol = uniformArray(Array.from({ length: LAMPS }, () => new THREE.Vector4()));
  private lit = uniform(0, 'int');
  private hulls = uniformArray(Array.from({ length: HULLS }, () => new THREE.Vector4()));
  private hullCol = uniformArray(Array.from({ length: HULLS }, () => new THREE.Vector4()));
  private afloat = uniform(0, 'int');
  private score: Score | null = null;
  private seen = '';
  private lastS = -1e9;

  constructor(private rig: CameraRig, skyIn: (d: any) => any, private hasRiver = false) {
    const g = new THREE.PlaneGeometry(1500, FAR_BANK - BANK, 1, 1).rotateX(-Math.PI / 2).translate(0, LEVEL, -(BANK + FAR_BANK) / 2);
    this.water = new THREE.Mesh(g, this.material(skyIn));
    this.water.frustumCulled = false;
    this.water.visible = false;
    this.water.renderOrder = -4;
  }

  setScore(score: Score | null) { this.score = score; this.seen = ''; this.list = []; this.rivers = []; this.river = null; this.bore = null; this.lastS = -1e9; }

  /** The crossing being made at time t, if any. */
  at(t: number): Crossed | null { for (const c of this.list) if (t >= c.a - 0.03 && t < c.b - 0.03) return c; return null; }
  /** The river beside the line at time t, if any. */
  riverAt(t: number): Crossed | null { for (const c of this.rivers) if (t >= c.a - 0.03 && t < c.b - 0.03) return c; return null; }
  /** The nearest bridges, for the water to mirror: where, and which kind. */
  setBridges(list: { x: number; kind: number }[]) { for (let i = 0; i < 2; i++) this.bridges.array[i].set(list[i]?.x ?? 1e9, list[i]?.kind ?? 0, 0, 0); }
  /** Is this spot (x along the line, d metres out) in the water? `pad` metres of beach either side. */
  wet(x: number, d: number, pad = 0) {
    if (d < BANK || d > FAR_BANK) return false;
    const u = x - d * this.slope;
    for (const c of this.list) if (u > c.xa - pad && u < c.xb + pad) return true;
    if (underHill(this.bore, x, d, pad)) return true;
    for (const c of this.rivers) if (u > c.xa - pad && u < c.xb + pad && (d < FAR_SIDE + pad || u < c.xa + MOUTH + pad || u > c.xb - MOUTH - pad)) return true;
    return false;
  }

  update(s: number, trainX: number) {
    const sc = this.score;
    // The clock has jumped: a seek, or the train pulling away (it runs at the station too, and what was planned after a
    // long wait there had left out all that seemed too near by then). Nothing in sight is worth keeping: plan again.
    if (Math.abs(s - this.lastS) > 2) this.seen = '';
    if (sc) {
      const now = `${sc.track.hash} ${sc.frontierSec} ${sc.final} ${sc.sections.length} ${sc.events.length}`;
      if (now !== this.seen) {
        this.seen = now;
        // Never under the rider's feet: what is in sight stays as it is, and nothing new appears there.
        const fresh = this.lastS < -1e8 || Math.abs(s - this.lastS) > 2, near = s + 14;
        const kept = fresh ? [] : this.list.filter(c => c.a < near && c.b > s - 12);
        const yaw = THREE.MathUtils.degToRad(this.rig.spec.startYaw ?? 0);
        this.slope = Math.tan(THREE.MathUtils.clamp(yaw + (this.rig.hitAngle?.(yaw) ?? 0), -1.35, 1.35));
        const found = pick(findBreaks(sc), sc).filter(b => (fresh || b.a >= near) && !kept.some(c => b.a < c.b + 12 && b.b > c.a - 12))
          .map(b => ({ ...b, xa: this.rig.travel(b.a), xb: this.rig.travel(b.b) }));
        const was = JSON.stringify([this.list, this.rivers, this.bore]);
        this.list = [...kept, ...found].sort((p, q) => p.a - q.a);
        if (this.tunnel && (fresh || s < 1 || !this.bore || this.bore.a > near + 4)) {
          const b = findBore(sc, this.list);
          this.bore = b && (fresh || s < 1 || b.a > near + 4) ? this.tunnel.place(b) : null;
        }
        if (this.hasRiver) {
          // (Until the train pulls away nothing is settled: the spawner sets down again whatever it had placed there.)
          const open = fresh || s < 1, stay = open ? [] : this.rivers.filter(c => c.a < near && c.b > s - 12);
          this.rivers = [...stay, ...banks(sc, this.list, this.bore).filter(b => (open || b.a >= near) && !stay.some(c => b.a < c.b + 40 && b.b > c.a - 40)).map(b => ({ ...b, xa: this.rig.travel(b.a), xb: this.rig.travel(b.b) }))].sort((p, q) => p.a - q.a);
        }
        if (JSON.stringify([this.list, this.rivers, this.bore]) !== was) this.onChange?.();
      }
    }
    this.lastS = s;
    // (One at a time in sight: the next to end.)
    const lake = this.list.find(q => q.xb + 420 * Math.max(0, this.slope) > trainX - 400 && q.xa < trainX + 900);
    // (A river goes as soon as it is out of the window behind, and a lake that is already in the window comes first.)
    const river = this.rivers.find(q => q.xb + 200 * Math.max(0, this.slope) > trainX - 60 && q.xa < trainX + 500);
    this.river = river && !(lake && lake.xa < trainX + 160 && lake.xb > trainX - 160) ? river : null;
    const c = this.river ?? lake;
    RIVER.value = this.river ? 1 : 0;
    this.water.visible = !!c;
    this.water.position.x = trainX;
    if (c) SHORE.value.set(c.xa, c.xb, this.slope); else SHORE.value.set(1e9, 1e9, 0);
  }

  /** What floats, for the water to mirror as plain blocks of its colour. */
  setHulls(list: Hull[]) {
    // (The nearest few, drawn from the far side in so that the nearer cover them.)
    const n = Math.min(QUALITY.level < 1 ? 6 : HULLS, list.length), at = list.slice(0, n).sort((a, b) => a.z - b.z);
    at.forEach((h, i) => { this.hulls.array[i].set(h.x, -h.z, h.half, h.top); this.hullCol.array[i].set(h.r, h.g, h.b, 0); });
    this.afloat.value = n;
  }

  setLamps(list: Lamp[]) {
    const n = Math.min(LAMPS, list.length);
    for (let i = 0; i < n; i++) { const l = list[i]; this.lamps.array[i].set(l.x, l.y, l.z, 0); this.lampCol.array[i].set(l.r, l.g, l.b, 0); }
    this.lit.value = n;
  }

  /** The light of day at time s, given what it would be with no crossing (`base` is changed in place). */
  daylight(s: number, base: Daylight): Daylight {
    const c = this.list.find(q => s > q.a - 4 * q.bar && s < q.b + 8 * q.bar);
    if (!c) return base;
    const L = c.b - c.a, still = { ...base, sky: base.sky.clone(), horizon: base.horizon.clone(), sun: base.sun.clone() };
    const keys: [number, Daylight][] = [[c.a - 4 * c.bar, still], [c.a + 0.04 * L, DUSK], [c.a + 0.24 * L, AFTERGLOW], [c.a + 0.45 * L, NIGHT], [c.a + 0.68 * L, NIGHT],
      [c.a + 0.86 * L, FIRST_LIGHT], [c.b - 0.12, BRINK], [c.b + 0.04, SUNRISE], [c.b + 2.5 * c.bar, MORNING], [c.b + 8 * c.bar, still]];
    let i = 0;
    while (i + 2 < keys.length && keys[i + 1][0] <= s) i++;
    const [ta, A] = keys[i], [tb, B] = keys[i + 1];
    let k = THREE.MathUtils.clamp((s - ta) / (tb - ta), 0, 1);
    k = k * k * (3 - 2 * k);
    const m = (x: number, y: number) => x + (y - x) * k;
    base.sky.lerpColors(A.sky, B.sky, k); base.horizon.lerpColors(A.horizon, B.horizon, k); base.sun.lerpColors(A.sun, B.sun, k);
    base.inten = m(A.inten, B.inten); base.elev = m(A.elev, B.elev); base.az = m(A.az, B.az); base.fog = m(A.fog, B.fog); base.stars = m(A.stars, B.stars);
    return base;
  }

  private material(skyIn: (d: any) => any) {
    const m = new THREE.MeshBasicNodeMaterial({ fog: false });
    const lamps = this.lamps, cols = this.lampCol, lit = this.lit;
    m.colorNode = Fn(() => {
      const p = positionWorld, d = p.z.negate(), along = p.x.sub(d.mul(SHORE.z)).toVar();
      const rough = mx_noise_float(p.xz.mul(0.35)).mul(0.9).add(mx_noise_float(p.xz.mul(1.7)).mul(0.25)).mul(RIVER).mul(step(d, FAR_SIDE - 1).oneMinus().max(smoothstep(6, 3, along.sub(SHORE.x).min(SHORE.y.sub(along)))));
      const inland = inside(along, d).add(0.3).add(rough).toVar();
      Discard(inland.lessThan(0)); // (the edge is tucked under the stone of the quay)
      const V = p.sub(cameraPosition).toVar(), D = length(V).toVar();
      V.divAssign(D);
      // Long slow swells and small ripples, dying away with distance (where they are finer than a pixel).
      const t = U.showTime, q = p.xz;
      const a = mx_noise_float(vec3(q.mul(vec2(0.16, 0.34)), t.mul(0.35))), b = mx_noise_float(vec3(q.mul(vec2(0.16, 0.34)).add(9), t.mul(0.35)));
      const e = mx_noise_float(vec3(q.mul(vec2(0.9, 2.1)), t.mul(0.9))), f = mx_noise_float(vec3(q.mul(vec2(0.9, 2.1)).add(5), t.mul(0.9)));
      const fine = exp(D.mul(-0.022)), calm = mx_noise_float(q.mul(vec2(0.012, 0.035))).mul(0.5).add(0.6).clamp(0.12, 1).mul(RIVER.mul(0.62).oneMinus());
      const N = normalize(vec3(a.mul(0.022).add(e.mul(0.03).mul(fine)), 1, b.mul(0.034).add(f.mul(0.05).mul(fine))).mul(vec3(calm, 1, calm)));
      const R = reflect(V, N).toVar();
      R.y.assign(abs(R.y).max(0.004));
      const F = pow(float(1).sub(dot(V.negate(), N)).clamp(0, 1), 5).mul(0.94).add(0.035);
      // What the water sees: sky, or the hills over the far bank.
      const c = skyIn(R).toVar();
      hillHeights.forEach(([depth, height]) => {
        const run = float(depth).sub(d).div(R.z.negate().max(0.01)), top = height(p.x.add(R.x.mul(run)));
        const T = exp(run.mul(AIR.haze).negate());
        const hill = mix(airColour(R), vec3(0.055, 0.075, 0.03).mul(AIR.above.mul(0.9).add(AIR.sun.mul(0.12))), T);
        c.assign(mix(hill, c, smoothstep(-1.5, 1.5, R.y.mul(run).sub(top))));
      });
      // The quay behind, upside down: a wall along a line of constant `along`, met by the mirrored ray.
      const rate = R.x.add(R.z.mul(SHORE.z)), run = along.sub(SHORE.x).div(rate.negate().max(1e-4)), y0 = R.y.mul(run).add(LEVEL), d0 = d.sub(R.z.mul(run));
      const onWall = step(rate, -1e-4).mul(smoothstep(0.08, -0.08, y0.sub(1.5))).mul(step(BANK - 1, d0)).mul(step(d0, 240)).mul(RIVER.oneMinus());
      const course = smoothstep(0.02, 0.05, abs(fract(y0.div(0.35)).sub(0.5))).mul(0.25).add(0.75);
      const wall = mix(vec3(0.02, 0.026, 0.015), vec3(0.27, 0.24, 0.19), smoothstep(0.35, 0.8, y0)).mul(course).mul(AIR.above.mul(0.8).add(AIR.sun.mul(0.1)));
      c.assign(mix(c, mix(airColour(R), wall, exp(run.mul(AIR.haze).negate())), onWall));
      // Beside a river: the embankment on the far side, and the bridges with their arches, which close into circles.
      If(RIVER.greaterThan(0.5), () => {
        const stone = AIR.above.mul(0.8).add(AIR.sun.mul(0.12)), out1 = float(FAR_SIDE).sub(d).div(R.z.negate().max(1e-3)), y1 = R.y.mul(out1).add(LEVEL), u1 = p.x.add(R.x.mul(out1)).sub(SHORE.z.mul(FAR_SIDE));
        const bank = step(d, FAR_SIDE).mul(smoothstep(0.1, -0.1, y1.sub(1.25))).mul(step(SHORE.x.add(MOUTH), u1)).mul(step(u1, SHORE.y.sub(MOUTH))).mul(step(0, R.z.negate()));
        c.assign(mix(c, mix(vec3(0.03, 0.035, 0.02), vec3(0.24, 0.21, 0.17), smoothstep(0.3, 0.7, y1)).mul(stone), bank));
        const hyp = SHORE.z.mul(SHORE.z).add(1).sqrt();
        Loop({ start: int(0), end: int(2), type: 'int' }, ({ i }) => {
          const B = this.bridges.element(i), go = B.x.sub(along).div(rate), y2 = R.y.mul(go).add(LEVEL), s2 = d.sub(R.z.mul(go)).mul(hyp), k = B.y;
          const soft = (x: any) => smoothstep(0.12, -0.12, x), q = fract(s2.sub(9.8).div(11.9)).sub(0.5).mul(11.9), over = step(9.8, s2).mul(step(s2, 57.4));
          const arch = soft(length(vec2(q, y2.sub(0.7).max(0))).sub(5.35)).mul(over), deck = soft(abs(y2.sub(8)).sub(0.55));
          const rise = float(1).sub(s2.sub(33.6).div(23.6).pow2()), ribs = soft(abs(y2.sub(8.6).sub(rise.mul(10))).sub(0.4)).mul(over);
          const cross = soft(abs(abs(fract(s2.div(5.94)).sub(0.5)).mul(2).sub(y2.sub(7.6).div(3.6))).sub(0.09)).max(soft(abs(y2.sub(11.2)).sub(0.25))).mul(soft(abs(y2.sub(9.4)).sub(1.95))).mul(over);
          const pier = soft(abs(s2.sub(33.6)).sub(1.1)).mul(soft(y2.sub(8)));
          const shape = select(k.lessThan(0.5), soft(y2.sub(9.4)).mul(arch.oneMinus()), select(k.lessThan(1.5), deck.max(ribs), select(k.lessThan(2.5), deck.max(cross).max(pier), soft(abs(y2.sub(8)).sub(0.3)))));
          const paint = select(k.lessThan(0.5), vec3(0.36, 0.31, 0.24), select(k.lessThan(1.5), vec3(0.6, 0.6, 0.56), select(k.lessThan(2.5), vec3(0.25, 0.09, 0.05), vec3(0.1, 0.18, 0.13))));
          const T = exp(go.max(0).mul(AIR.haze).negate());
          c.assign(mix(c, mix(airColour(R), paint.mul(AIR.above.mul(0.42).add(AIR.sun.mul(0.012))), T), shape.mul(step(0.01, go)).mul(step(go, 260)).mul(step(7.5, s2)).mul(step(s2, 62))));
        });
      });
      // (A hull frays the further down its reflection you look, and rain pits the water until there is hardly any.)
      const torn = mx_noise_float(vec3(p.x.mul(0.9), p.z.mul(2.6), t.mul(0.8))), still = U.rain.min(1).mul(0.75).oneMinus();
      Loop({ start: int(0), end: this.afloat, type: 'int' }, ({ i }) => {
        const H = this.hulls.element(i), go = H.y.sub(d).div(R.z.negate().max(1e-3)), off = abs(p.x.add(R.x.mul(go)).sub(H.x)).sub(H.z), high = R.y.mul(go).max(0), up = high.add(LEVEL).sub(H.w), fray = high.mul(0.28).add(0.1).min(0.9);
        c.assign(mix(c, this.hullCol.element(i).xyz.mul(AIR.above.mul(0.6).add(AIR.sun.mul(0.05))), smoothstep(fray, fray.negate(), off.add(torn.mul(fray))).mul(smoothstep(fray, fray.negate(), up.add(torn.mul(fray)))).mul(high.div(H.w.sub(LEVEL).max(0.5)).min(1).mul(0.45).oneMinus()).mul(still).mul(step(0, H.y.sub(d))).mul(step(0, R.z.negate()))));
      });
      const mu = dot(R, AIR.sunDir);
      c.addAssign(AIR.sun.mul(exp(mu.sub(1).mul(2600)).mul(5).add(exp(mu.sub(1).mul(160)).mul(0.25))).mul(smoothstep(-0.03, 0.02, AIR.sunDir.y)));
      const deep = mix(vec3(0.012, 0.03, 0.034), vec3(0.028, 0.04, 0.026), RIVER).mul(AIR.above.add(AIR.sun.mul(0.12)).mul(1.6));
      const out = mix(deep, c, F).toVar();
      // Each lantern draws its own streak: no wider than its flame, long towards you, broken up by the ripples.
      const glim = vec3(0).toVar(), flat = length(R.xz).max(0.01), tall = R.y.div(flat);
      Loop({ start: int(0), end: lit, type: 'int' }, ({ i }) => {
        const to = lamps.element(i).xyz.sub(p), run = length(to.xz).max(0.5);
        const side = R.x.mul(to.z).sub(R.z.mul(to.x)).div(flat.mul(run)), rise = tall.sub(to.y.div(run));
        const facing = step(0, R.x.mul(to.x).add(R.z.mul(to.z)));
        const wide = float(0.4).div(run).clamp(0.006, 0.05), long = float(0.05).add(float(0.5).div(run));
        const off = vec2(side.div(wide), rise.div(long));
        glim.addAssign(cols.element(i).xyz.mul(exp(dot(off, off).negate())).mul(facing));
      });
      glim.mulAssign(F.mul(0.6).add(0.25).mul(0.75));
      out.addAssign(glim.div(max(max(glim.r, glim.g), glim.b).mul(0.7).add(1)));
      // Dark wet stone at the foot of the quay, and a thin broken glint lapping along it.
      const foot = inland.sub(0.3), lap = foot.sub(0.16).add(sin(t.mul(0.9).add(p.z.mul(0.7))).mul(0.05));
      out.mulAssign(smoothstep(0.55, 0, foot).mul(0.55).oneMinus());
      out.addAssign(AIR.above.mul(0.35).mul(smoothstep(0.06, 0, abs(lap))).mul(smoothstep(0.0, 0.3, mx_noise_float(vec3(q.mul(2.3), t)))));
      const T = exp(hazeRun(D).mul(AIR.haze).negate());
      return vec4(mix(airColour(V), out, T), 1);
    })();
    return m;
  }
}
