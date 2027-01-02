// @ts-nocheck -- TSL node typings are too strict for swizzles and number arguments.
// What stands all round you, so that no way you turn is empty: a busy place that plays the song, with the big ideas in it.
// There are six such places and the show moves between them (places.ts has the other five). These are the disco's, and
// the floor and the moons, which others borrow.
//
//   towers    forty-eight VU meters, near and far: each is one band of the song (the bass, the tune from low to high,
//             kick, snare, hats), lit block by block, with the block at its last peak left burning for a moment
//   lamps     strings of coloured bulbs over your head
//   tiles     a shiny disco floor that plays the drums: the kick lights one set of tiles and the snare another, in a new
//             pattern every few bars, the hats sparkle, the notes have tiles of their own, and it glows where you look
//   moons     three worlds on the horizon, the rings of each a meter of its own
//
// On a big moment, or a new phrase, the towers burst: every block is thrown up, tumbles, and is back in its place on the beat, a bar later.
// For comfort (see calm.ts): you stay where you are, and so does the floor.
import * as THREE from 'three/webgpu';
import {
  Fn, attribute, uniform, uniformArray, varying, varyingProperty, positionGeometry, normalGeometry, positionWorld, normalWorld, cameraPosition, cameraViewMatrix, cameraProjectionMatrix,
  vec2, vec3, vec4, float, int, mix, max, min, abs, exp, pow, dot, sin, cos, floor, fract, length, normalize, smoothstep, step, select, fwidth,
} from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { sampleEnvelope, type Score } from '../../src/score/types';
import { U } from '../../src/render/shaders';
import { FORMS, Forms, type Scene3 } from '../../src/render/solid-forms';
import { PLACES, Places, flown, grown } from './places';
import { soft } from '../../src/render/noise';
import { FLOOR } from './room';
import { AROUND } from './skins';

const TAU = Math.PI * 2, BANDS = 24, BLOCKS = 18, TOWERS = 48;
/** Bands: 0-5 the bass, 6-19 the tune from low to high, 20 kick, 21 snare, 22-23 hats. */
const KICK = 20, SNARE = 21, HATS = 22;
const chance = (k: number) => { const x = Math.sin(k * 12.9898 + 4.1) * 43758.5453; return x - Math.floor(x); };
const WET = ['pool', 'wet pavement'];
const PARTS = ['towers', 'lamps', 'tiles', 'moons', 'causeway', 'garden', 'tumble', 'works', 'void', 'city', 'deep', ...FORMS.filter(f => f.where === 'round').map(f => f.name)];
type Part = string;

export class Fill {
  readonly group = new THREE.Group();
  /** How loud each band is now (x), and its last peak (y). */
  private bands = uniformArray(Array.from({ length: BANDS }, () => new THREE.Vector4()));
  private on: Record<Part, any> = Object.fromEntries(PARTS.map(p => [p, uniform(0)])) as any;
  private want: Record<Part, number> = { ...Object.fromEntries(PARTS.map(p => [p, 0])), towers: 1, lamps: 1, tiles: 1 };
  private meshes: Record<Part, THREE.Mesh[]> = Object.fromEntries(PARTS.map(p => [p, []])) as any;
  private hue = uniform(0.6); private light = uniform(1);
  private hit = new Float32Array(BANDS); private ends = new Float32Array(BANDS).fill(-1); private peakAt = new Float32Array(BANDS);
  /** Kick and snare: how many so far (x), how bright still (y); hats: the same; and the pattern (w of the first). */
  private kick = uniform(new THREE.Vector4()); private snare = uniform(new THREE.Vector4()); private hat = uniform(new THREE.Vector4());
  /** Where you have been looking: a direction, and how much is left of it. */
  private gaze = uniformArray(Array.from({ length: 6 }, () => new THREE.Vector4(0, 1, 0, 0))); private gazeAt = 0; private gazeN = 0;
  private ptr = 0; private last = -1e9;
  /** Which place this is, since when, and the floor it has. */
  private place_ = 0; private since = -99; private phrase = -1; private size = uniform(1.5); private reach = uniform(900); private bright = uniform(1);
  /** 1: the ground is not tiles but still water (anywhere but the disco). */ private lake = uniform(0); get water() { return this.lake.value; }
  /** The towers' blocks in the air: how far through (0 to 1), for the vertex shaders. */
  private air = uniform(new THREE.Vector2()); private up = { from: -99, to: -98 };
  private places: Places;
  /** The show's backgrounds as solid things: some are places here, the rest go in the sky (skies.ts). */
  readonly forms: Forms; readonly scene3: Scene3;
  /** How much of the view one of those places has taken up, 0 to 1. */
  get round() { let k = 0; for (const f of FORMS) if (f.where === 'round') k = Math.max(k, this.on[f.name].value); return k; }
  /** How much of it there is, 0 to 1. */
  detail = 1; /** The most there may be of it (the detail you chose). */ most = 1; private flash = uniform(1); private flash2 = uniform(1);
  /** The floor, in place of plain dark glass. */
  readonly ground: THREE.Mesh;
  /** Is there another floor than the tiles? (floors.ts; it is named with what stands behind, since it goes all the way out there.) */
  get wet() { return WET.some(w => this.back.split('+').includes(w)); }
  /** How much of the floor is there: in one place it goes, a tile at a time, and comes back. */
  get floor() { return 1 - this.gone.value; }
  private gone = uniform(0);

  constructor() {
    for (const up of [1, -1]) { this.put('towers', this.towers(up)); }
    this.put('lamps', this.lamps()); this.put('lamps', this.wires());
    for (let i = 0; i < 3; i++) for (const m of this.moon(i)) this.put('moons', m);
    this.ground = this.tiles(); this.put('tiles', this.ground);
    this.places = new Places({ band: this.band, paint: this.paint, hue: this.hue, light: this.light, on: this.on, air: this.air, BANDS }); const made = this.places.make(); for (const p in made) for (const m of made[p]) this.put(p as Part, m);
    this.scene3 = { band: this.band, paint: this.paint, hue: this.hue, light: this.light, t: U.showTime, floor: FLOOR }; this.forms = new Forms(this.scene3); if (process.env.COAT) this.forms.onlyCoat = Number(process.env.COAT); if (process.env.DAY) this.forms.onlyDay = Number(process.env.DAY);
    for (const f of FORMS) if (f.where === 'round') for (const m of this.forms.make(f, this.on[f.name])) this.put(f.name, m);
  }
  get name() { return PLACES[this.place_].name; }
  get place() { return this.place_; }
  /** Hold to one place (for trying it out). */
  only: number | null = null;
  private put(p: Part, m: THREE.Mesh) { m.frustumCulled = false; this.meshes[p].push(m); this.group.add(m); }
  get all() { return this.group.children; }

  /** Go to this place (an index into PLACES), with this far behind it. shape.ts says where and when. */
  go(place: number, back: string, s: number) { if (this.only === null) { if (place !== this.place_) this.since = s; this.place_ = place; } this.back = this.onlyBack !== null ? this.onlyBack : this.only === null ? back : PLACES[this.only].backs?.[0] ?? ''; }
  /** What stands far behind this place (skies.ts): one, or two with a + between. */
  back = ''; /** Hold this one (BACK=galaxy). */ onlyBack: string | null = process.env.BACK ?? null;
  /** The song's level now, 0 to 1 (shape.ts): towers stand up as it climbs. */
  level = 1; private grow = uniform(1);

  /** For the length of `draw`, stand in this place instead, all of it there (crack.ts looks through a hole at the next one). */
  ahead(place: number, back: string, draw: () => void) {
    const P = PLACES[place], U = [this.size, this.lake, this.reach, this.bright, this.flash2, this.gone], was = U.map(u => u.value), on = PARTS.map(p => this.on[p].value), seen = this.group.children.map(m => m.visible);
    this.stand_(P, back); draw(); U.forEach((u, i) => { u.value = was[i]; }); PARTS.forEach((p, i) => { this.on[p].value = on[i]; }); this.group.children.forEach((m, i) => { m.visible = seen[i]; });
  }
  /** Be there at once, with nothing flying in (behind breaking glass). */
  snap() { this.stand_(PLACES[this.place_], this.back); }
  private stand_(P: (typeof PLACES)[number], back: string) {
    const wet = WET.some(w => back.split('+').includes(w)); this.size.value = P.tile; this.lake.value = P.stage === 'floor' ? 0 : 1; this.gone.value = P.reach && !wet ? 0 : 1; if (P.reach) this.reach.value = Math.min(P.reach, 130); this.bright.value = P.bright; this.flash2.value = 1;
    for (const p of PARTS) { const k = p === 'tiles' || (P.parts as readonly string[]).includes(p) ? 1 : 0; this.on[p].value = k; for (const m of this.meshes[p]) m.visible = p === 'tiles' ? this.gone.value < 1 : k > 0; }
  }

  private rgb = (h: any) => cos(vec3(0, 0.33, 0.67).add(h).mul(TAU)).mul(0.5).add(0.5);
  private paint = (h: any) => pow(this.rgb(h), vec3(1.5)).mul(0.95).add(0.03);
  private band = (i: any) => this.bands.element(int(i));

  update(s: number, dt: number, score: Score, frontier: number, hue: number, light: number, warming: boolean, at: { yaw: number; pitch: number }, lifts: { t: number; size: number }[]) {
    const ev = score.events, hit = this.hit;
    if (s < this.last - 0.05 || s > this.last + 1) { this.ptr = 0; while (this.ptr < ev.length && ev[this.ptr].t < s - 0.02) this.ptr++; hit.fill(0); this.ends.fill(-1); }
    this.last = s;
    const K = this.kick.value, S = this.snare.value, Hh = this.hat.value; K.y *= Math.exp(-dt / 0.3); S.y *= Math.exp(-dt / 0.26); Hh.y *= Math.exp(-dt / 0.1);
    if (s < this.since) this.since = s; if (this.only !== null) this.place_ = this.only;
    let leap = false, f = this.phrase; const P = score.phrases; if (f >= P.length || (f >= 0 && P[f].t > s)) f = -1; while (f + 1 < P.length && P[f + 1].t <= s) f++;
    if (f !== this.phrase) { const first = this.phrase < 0; this.phrase = f; if (!first && frontier > 0 && s - this.since > 5 && this.level > 0.5) leap = true; }
    const here = PLACES[this.place_], F = this.flash2; for (const p of PARTS) this.want[p] = p === 'tiles' || (here.parts as readonly string[]).includes(p) ? 1 : 0;
    // (Another size of tile, or another kind of ground, comes in while it is dark.)
    const lake = here.stage === 'floor' ? 0 : 1;
    if (this.size.value !== here.tile || this.lake.value !== lake) { F.value = Math.max(0, F.value - dt / 0.2); if (!F.value) { this.size.value = here.tile; this.lake.value = lake; } } else F.value = Math.min(1, F.value + dt / 0.25);
    // (Wet pavement, or a pool, in place of the tiles: they go one at a time, and it is there underneath.)
    const wet = this.wet; this.gone.value = Math.max(0, Math.min(1, this.gone.value + (here.reach && !wet ? -dt / 0.9 : dt / 1.8)));
    if (here.reach && !wet) this.reach.value += (Math.min(here.reach, 130) - this.reach.value) * (1 - Math.exp(-dt / 0.25)); this.bright.value += (here.bright - this.bright.value) * (1 - Math.exp(-dt / 0.3));
    // Something big, or a new phrase in the same place: up they go, to land four beats later.
    leap ||= lifts.some(l => l.size > 0.3 && l.t <= s && l.t > s - 0.1); if (leap && this.up.to < s) { const next = score.beats.filter(b => b.t > s + 0.2).slice(0, 4).pop(); this.up = { from: s, to: Math.min(s + 3, next?.t ?? s + 2) }; }
    const u = (s - this.up.from) / (this.up.to - this.up.from); this.air.value.set(u > 0 && u < 1 ? u : 0, 1);
    // The floor keeps a little of every place you have looked at.
    const G = this.gaze.array; for (const g of G) g.w *= Math.exp(-dt / 0.7); if (s - this.gazeAt > 0.16 || s < this.gazeAt) { this.gazeAt = s; this.gazeN = (this.gazeN + 1) % G.length; G[this.gazeN].w = 0; }
    const g = G[this.gazeN], c = Math.cos(at.pitch); g.set(Math.sin(at.yaw) * c, Math.sin(at.pitch), -Math.cos(at.yaw) * c, Math.min(1, g.w + dt * 9));
    for (let i = 0; i < BANDS; i++) hit[i] *= Math.exp(-dt / (s < this.ends[i] ? 1.6 : i >= HATS ? 0.11 : i >= KICK ? 0.2 : 0.28));
    for (; this.ptr < ev.length && ev[this.ptr].t <= s && ev[this.ptr].t < frontier; this.ptr++) {
      const e = ev[this.ptr], v = 0.45 + e.vel * 0.55;
      let b = e.kind === 'kick' ? KICK : e.kind === 'snare' ? SNARE : e.kind === 'hat' ? HATS + (this.ptr % 2) : e.pitch === null ? -1
        : e.stem === 'bass' ? Math.max(0, Math.min(5, Math.round((e.pitch - 28) / 4))) : 6 + Math.max(0, Math.min(13, Math.round((e.pitch - 48) / 3)));
      if (b === KICK) { K.x++; K.y = v; if (K.x % 16 === 0) K.w = (K.w + 1) % 5; } else if (b === SNARE) { S.x++; S.y = v; } else if (b >= HATS) { Hh.x = (Hh.x + 1) % 997; Hh.y = v; }
      if (b < 0) continue;
      hit[b] = Math.max(hit[b], v); this.ends[b] = Math.max(this.ends[b], e.t + Math.min(e.dur, 3));
      if (b < KICK) for (const q of [b - 1, b + 1]) if (q >= (b < 6 ? 0 : 6) && q < (b < 6 ? 6 : KICK)) hit[q] = Math.max(hit[q], v * 0.5);
    }
    // Under the hits, how loud that instrument is altogether, so a held chord or a wash of noise still fills its meters.
    const E = score.envelopes, loud = { bass: sampleEnvelope(E.bass, s), other: sampleEnvelope(E.other, s), drums: sampleEnvelope(E.drums, s) };
    for (let i = 0; i < BANDS; i++) {
      const v = this.bands.array[i], base = i < 6 ? loud.bass : i < KICK ? loud.other : loud.drums, sway = 0.5 + 0.5 * Math.sin(s * (1.7 + chance(i) * 2.6) + i * 2.1);
      const to = Math.min(1, hit[i] * 0.85 + (base || 0) * (0.12 + 0.3 * sway));
      v.x += (to - v.x) * (1 - Math.exp(-dt / (to > v.x ? 0.018 : 0.09)));
      if (v.x >= v.y) { v.y = v.x; this.peakAt[i] = s; } else if (s - this.peakAt[i] > 0.45 || s < this.peakAt[i]) v.y = Math.max(v.x, v.y - dt * 0.7);
    }
    this.hue.value += (hue - this.hue.value) * (1 - Math.exp(-dt / 0.6)); this.light.value = light;
    AROUND.kick.value = K.y; this.forms.shells.yaw = at.yaw; this.forms.update(s, dt, score, frontier); this.places.update(s, score, frontier, K.x, K.y, this.want.tumble > 0);
    const D = this.detail, from: Partial<Record<Part, number>> = { lamps: 0.2, moons: 0.4 }; this.flash.value += (0.35 + 0.65 * D - this.flash.value) * (1 - Math.exp(-dt / 0.5));
    for (const m of this.meshes.towers) m.geometry.instanceCount = BLOCKS * Math.round(TOWERS * (0.35 + 0.65 * this.most));
    this.grow.value += (Math.min(1, 0.12 + this.level * 1.15) - this.grow.value) * (1 - Math.exp(-dt / 0.5)); if (warming) this.grow.value = 1;
    for (const p of PARTS) {
      const u = this.on[p], to = D >= (from[p] ?? 0) ? this.want[p] : 0; u.value += (to - u.value) * (1 - Math.exp(-dt / (to ? 0.28 : 0.2))); if (!to && u.value < 0.01) u.value = 0;
      for (const m of this.meshes[p]) m.visible = warming || (p === 'tiles' && this.gone.value < 1) || u.value > 0;
    }
  }

  /** One mesh drawn many times, each copy with its own numbers. */
  private copies(g: THREE.BufferGeometry, data: Record<string, number[]>, size = 4) {
    const x = new THREE.InstancedBufferGeometry(); x.index = g.index; for (const k of Object.keys(g.attributes)) x.setAttribute(k, g.attributes[k]);
    for (const k in data) { x.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(data[k]), size)); x.instanceCount = data[k].length / size; }
    return x;
  }
  /** What is under the floor is a reflection: upside down, and dimmer the taller the thing. */
  private stand(m: any, p: any, up: number) { m.side = up > 0 ? THREE.FrontSide : THREE.BackSide; return up > 0 ? p : vec3(p.x, float(FLOOR * 2).sub(p.y), p.z); }

  // ------------------------------------------------------------------ towers
  private towers(up: number) {
    const A: number[] = [], B: number[] = [];
    for (let n = 0; n < TOWERS; n++) {
      const i = (n * 19) % TOWERS; // (so that the first few are all the way round as well)
      // Near ones and far ones by turns, all the way round; neighbours belong to different instruments.
      const k = chance(i * 3.7), near = i % 2 === 0, a = ((i + (k - 0.5) * 0.5) / TOWERS) * TAU, d = near ? 27 + chance(i + 50) * 24 : 62 * Math.pow(5.2, ((i * 7) % 23) / 22);
      const w = 1.3 + d * 0.021 + k * 1.2, tall = 7 + d * 0.21 + chance(i + 9) * (near ? 7 : 14);
      for (let j = 0; j < BLOCKS; j++) { A.push(Math.sin(a) * d, -Math.cos(a) * d, w, tall); B.push((i * 7) % BANDS, j, n + k * 0.99, a + k); } // (its turn to stand up, and a number of its own)
    }
    const g = this.copies(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), { aA: A, aB: B }), m = new THREE.MeshBasicNodeMaterial();
    const a = attribute('aA', 'vec4'), b = attribute('aB', 'vec4'), n = varyingProperty('vec3', 'vNor'), v = varyingProperty('vec3', 'vInfo');
    m.positionNode = Fn(() => {
      const c = cos(b.w), sn = sin(b.w), turn = (p: any) => vec3(p.x.mul(c).add(p.z.mul(sn)), p.y, p.z.mul(c).sub(p.x.mul(sn)));
      const lv = this.band(b.x), j = b.y.add(0.5).div(BLOCKS), lit = smoothstep(j.sub(0.03), j.add(0.03), lv.x), cap = smoothstep(0.045, 0.02, abs(lv.y.sub(j)));
      n.assign(turn(normalGeometry)); v.assign(vec3(max(lit, cap.mul(1.0)), j, cap.mul(lit.oneMinus())));
      const q = positionGeometry, wide = a.z.mul(lit.mul(0.16).add(0.84)), h = a.w.div(BLOCKS), on = this.on.towers.mul(smoothstep(floor(b.z).div(TOWERS), floor(b.z).div(TOWERS).add(0.06), this.grow.mul(1.06))), own = fract(sin(b.y.mul(12.99).add(b.w.mul(78.2))).mul(43758.5)), air = this.air.x, arc = air.mul(air.oneMinus()).mul(4);
      // (In the air each turns over once or twice, a little to one side, and comes down where it was.)
      const t = air.mul(TAU).mul(floor(own.mul(2)).add(1)), y = q.y.sub(0.5).mul(0.74).mul(h), y2 = y.mul(cos(t)).sub(q.z.mul(wide).mul(sin(t))), z2 = y.mul(sin(t)).add(q.z.mul(wide).mul(cos(t))), p = turn(vec3(q.x.mul(wide), 0, z2));
      const off = flown(own, on).add(vec3(sin(own.mul(40)).mul(a.w.mul(0.3)), own.mul(0.9).add(0.35).mul(a.w), cos(own.mul(40)).mul(a.w.mul(0.3))).mul(arc)), g = grown(on);
      return this.stand(m, vec3(p.x.mul(g).add(a.x), y2.mul(g).add(b.y.add(0.37).mul(h)).add(FLOOR), p.z.mul(g).add(a.y)).add(off), up);
    })();
    const far = varying(length(a.xy), 'vFar'), own = varying(fract(b.z), 'vOwn'), face = dot(normalize(n), vec3(0.35, 0.5, 0.6)).mul(0.3).add(0.7);
    const edge = max(abs(positionGeometry.x), max(abs(positionGeometry.z), abs(positionGeometry.y.sub(0.5)))), col = this.paint(this.hue.add(own.mul(0.22)).add(v.y.mul(0.34)));
    m.colorNode = mix(col.mul(0.05).add(0.006), mix(col.mul(v.y.mul(0.9).add(0.75)), vec3(1.3, 1.25, 1.15), v.z.mul(0.7)), v.x).mul(face).mul(exp(far.mul(-0.0022))).mul(this.light);
    return new THREE.Mesh(g, m);
  }

  // ------------------------------------------------------------------ lamps
  /** Strings hung across from one side of the crowd to the other, over your head. */
  private strings = Array.from({ length: 9 }, (_, i) => {
    const a = (i / 9) * TAU + 0.2, b = a + Math.PI * (0.55 + chance(i + 3) * 0.7), R = 25, h = 9 + chance(i + 6) * 4;
    return { from: new THREE.Vector3(Math.sin(a) * R, FLOOR + h, -Math.cos(a) * R), to: new THREE.Vector3(Math.sin(b) * R, FLOOR + 9 + chance(i + 16) * 4, -Math.cos(b) * R), sag: 3 + chance(i + 26) * 1.5 };
  });
  private along(s: any, u: number) { const p = s.from.clone().lerp(s.to, u); p.y -= s.sag * 4 * u * (1 - u); return p; }
  private lamps() {
    const A: number[] = [], B: number[] = []; let i = 0;
    for (const s of this.strings) { const n = Math.round(s.from.distanceTo(s.to) / 1.35); for (let j = 1; j < n; j++, i++) { const p = this.along(s, j / n); A.push(p.x, p.y - 0.14, p.z, 0.1 + p.length() * 0.005); B.push((i * 7) % BANDS, chance(i), 0, 0); } }
    const g = this.copies(new THREE.SphereGeometry(1, 8, 6).scale(1, 1.25, 1), { aA: A, aB: B }), m = new THREE.MeshBasicNodeMaterial(), a = attribute('aA', 'vec4'), b = attribute('aB', 'vec4');
    const lv = varying(this.band(b.x).x, 'vLvl'), own = varying(b.y, 'vOwn');
    m.positionNode = positionGeometry.mul(a.w).mul(this.band(b.x).x.mul(0.5).add(1)).mul(this.on.lamps).add(a.xyz);
    m.colorNode = this.paint(this.hue.add(floor(own.mul(4)).mul(0.17))).mul(lv.mul(2.6).add(0.22)).add(lv.mul(lv).mul(0.4)).mul(this.light);
    return new THREE.Mesh(g, m);
  }
  private wires() {
    const g = mergeGeometries(this.strings.map(s => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 13 }, (_, j) => this.along(s, j / 12))), 30, 0.018, 4))), m = new THREE.MeshBasicNodeMaterial();
    m.colorNode = vec3(0.035, 0.035, 0.05).mul(this.on.lamps);
    return new THREE.Mesh(g, m);
  }

  // ------------------------------------------------------------------ moons
  private moon(i: number) {
    const a = 0.75 + (i * TAU) / 3 + chance(i + 2) * 0.5, big = [44, 27, 34][i], el = [0.3, 0.52, 0.24][i], d = 360, at = new THREE.Vector3(Math.sin(a) * Math.cos(el), Math.sin(el), -Math.cos(a) * Math.cos(el)).multiplyScalar(d);
    const m = new THREE.MeshBasicNodeMaterial(), N = normalWorld, t = U.showTime, tilt = [0.35, -0.5, 0.2][i], lat = N.y.add(N.x.mul(tilt)), sun = normalize(vec3(-Math.cos(a) * 0.9, 0.5, -Math.sin(a) * 0.9).add(vec3(...at.clone().negate().normalize().toArray()).mul(0.55)));
    // Bands of cloud that slide past each other, without the whole world turning.
    const wave = sin(lat.mul(19).add(sin(N.x.mul(6).add(N.z.mul(5)).add(t.mul(0.12))).mul(0.55)).add(sin(N.z.mul(13).sub(t.mul(0.17))).mul(0.25))), lit = smoothstep(-0.15, 0.9, dot(N, sun)), rim = pow(dot(N, vec3(...at.clone().negate().normalize().toArray())).oneMinus().clamp(0, 1), 3);
    const loud = this.band([1, 9, 15][i]).x, col = mix(this.paint(this.hue.add(0.08 + i * 0.13)), this.paint(this.hue.add(0.3 + i * 0.13)), wave.mul(0.5).add(0.5));
    m.colorNode = col.mul(lit.mul(0.4).add(0.012)).add(this.paint(this.hue.add(0.2)).mul(rim).mul(lit.add(0.1)).mul(loud.add(0.4))).mul(this.on.moons).mul(this.light);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(big, 48, 32), m); ball.position.copy(at);
    // Eight rings, lit from the inside out.
    const r = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false }); r.blending = THREE.CustomBlending; r.blendSrc = THREE.SrcAlphaFactor; r.blendDst = THREE.OneFactor; r.blendSrcAlpha = THREE.ZeroFactor; r.blendDstAlpha = THREE.OneFactor; r.forceSinglePass = true;
    const q = length(positionGeometry.xy).div(big), x = q.sub(1.35).div(0.95).mul(8), j = floor(x), f = fract(x), aa = fwidth(x), line = smoothstep(0, aa, f.sub(0.12)).mul(smoothstep(0, aa, float(0.88).sub(f))), v = this.band([2, 11, 17][i]).x;
    r.colorNode = this.paint(this.hue.add(j.mul(0.035)).add(i * 0.13)).mul(line).mul(smoothstep(j.sub(0.4), j.add(0.4), v.mul(8)).mul(0.95).add(0.07)).mul(this.on.moons).mul(this.light);
    const ring = new THREE.Mesh(new THREE.RingGeometry(big * 1.35, big * 2.3, 96, 1), r); ring.position.copy(at); ring.rotation.set(-1.25 + i * 0.12, tilt, 0.3 - i * 0.4);
    return [ball, ring];
  }

  // ------------------------------------------------------------------ tiles
  private tiles() {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false }), p = positionWorld.xz, d = length(p), SIZE = this.size, q = p.div(SIZE), cell = floor(q), f = abs(fract(q).sub(0.5)).mul(2);
    const k = fract(sin(dot(cell, vec2(12.9898, 78.233))).mul(43758.5453)), k2 = fract(k.mul(57.31)), aa = length(vec2(fwidth(q.x), fwidth(q.y))).mul(2), lv = this.band(floor(k.mul(BANDS).min(BANDS - 1))).x;
    // (Far off, the tiles are smaller than the headset's dots: there they melt into an even glow.)
    const left = smoothstep(k2.mul(0.7), k2.mul(0.7).add(0.3), this.gone).oneMinus(), e = max(f.x, f.y).div(left.max(0.001)), inside = smoothstep(float(0.93), float(0.93).sub(aa).sub(0.05), e), blur = smoothstep(0.5, 1.6, aa), seam = smoothstep(aa.add(0.05), 0, abs(e.sub(0.97)));
    const rand = (c: any, n: any) => fract(sin(dot(c, vec2(12.9898, 78.233)).add(n.mul(37.719))).mul(43758.5453)), par = (x: any) => fract(x.mul(0.5)).mul(2);
    // Whose turn it is. Every pattern is lit and dark in place (one that marched along would feel like the floor moving), and
    // no tile lights on two kicks running, so however fast the drums, each flashes at half their rate.
    const turnOf = (n: any, pattern: any) => {
      const near = abs(fract(cell.add(4).div(9)).mul(9).sub(4)), ring = max(near.x, near.y), big = floor(cell.div(3));
      return select(pattern.lessThan(0.5), par(cell.x.add(cell.y).add(n)),                 // a chequerboard
        select(pattern.lessThan(1.5), par(ring.add(n)),                                    // squares inside squares, in many places
          select(pattern.lessThan(2.5), step(0.5, rand(cell, floor(n.mul(0.5)))).mul(par(n)).add(step(rand(cell, floor(n.mul(0.5))), 0.5).mul(par(n.add(1)))), // at random
            select(pattern.lessThan(3.5), par(big.x.add(big.y).add(n)),                    // big blocks
              par(floor(near.x.add(near.y)).add(n))))));                                   // diamonds
    };
    const K = this.kick, S = this.snare, T = this.hat, rim = e.mul(0.45).add(0.55), lit = inside.mul(rim);
    const kick = turnOf(K.x, K.w).mul(K.y), snare = turnOf(S.x.add(1), fract(K.w.add(2).div(5)).mul(5).add(0.01)).mul(S.y).mul(step(0.35, k)), hat = step(0.94, rand(cell, T.x)).mul(T.y), note = lv.mul(lv).mul(step(0.7, k2));
    // Where you look: the tiles there warm up, and cool again behind you.
    let spot: any = float(0); const mid = cell.add(0.5).mul(SIZE);
    for (let i = 0; i < 6; i++) { const g = this.gaze.element(int(i)), down = max(g.y.negate(), 0.03), hit = cameraPosition.xz.add(g.xz.mul(cameraPosition.y.sub(FLOOR).div(down))); spot = max(spot, smoothstep(2.6, 0.4, length(mid.sub(hit))).mul(g.w).mul(smoothstep(0.05, 0.1, g.y.negate()))); }
    const ck = this.paint(this.hue.add(k2.mul(0.16))), cs = this.paint(this.hue.add(0.42).add(k2.mul(0.12))), cn = this.paint(this.hue.add(k2.mul(0.9)));
    const tiles = ck.mul(kick.mul(1.25)).add(cs.mul(snare.mul(1.15))).add(vec3(0.9, 0.95, 1).mul(hat.mul(1.1))).add(cn.mul(note.mul(0.9).add(0.045))).add(mix(cn, vec3(1), 0.45).mul(spot.mul(1.1)));
    const even = ck.mul(K.y.mul(0.35)).add(cs.mul(S.y.mul(0.3))).mul(0.55);
    // Anywhere but the disco: still, dark water. Small glints that come and go where they are, brighter with the tune, and a rim where it ends.
    const t = U.showTime, calm = smoothstep(0.9, 0.2, aa), wave = sin(p.x.mul(1.3).add(sin(p.y.mul(0.9).add(t.mul(0.31))).mul(1.8))).mul(sin(p.y.mul(1.7).add(sin(p.x.mul(0.8).sub(t.mul(0.27))).mul(1.9)))), ripple = smoothstep(0.5, 0.95, soft(p.mul(vec2(0.27, 0.71)).add(vec2(sin(t.mul(0.13)), cos(t.mul(0.11))).mul(0.06))).b), glint = pow(wave.max(0), 7).mul(ripple).mul(1.7).mul(calm).mul(this.band(9).x.mul(0.5).add(this.band(14).x.mul(0.4)).add(0.1)), brim = smoothstep(this.reach.sub(0.12), this.reach.sub(0.05), d).mul(step(this.reach, 120));
    const water = this.paint(this.hue.add(0.08)).mul(glint.mul(0.8).add(brim.mul(0.5)).add(K.y.mul(0.035)).add(0.012)).mul(exp(d.mul(-0.03)));
    const floor_ = mix(tiles.mul(lit), even, blur).add(this.paint(this.hue).mul(seam).mul(blur.oneMinus()).mul(0.06)).mul(exp(d.mul(-0.022))).mul(this.bright);
    m.colorNode = mix(floor_, water, this.lake).mul(this.flash).mul(this.flash2).mul(this.on.tiles).mul(this.light);
    // (You see more of the sky and of the mirrored things at a low angle, as on any wet floor.)
    const low = normalize(cameraPosition.sub(positionWorld)).y.abs(); // (In some places it is only a piece of floor: whole tiles, out as far as `reach`.)
    const far = length(cell.add(0.5).mul(SIZE)); m.opacityNode = mix(float(0.66), float(0.9), smoothstep(0.05, 0.6, low)).mul(select(this.lake.greaterThan(0.5), max(step(d, this.reach), step(120, this.reach)).mul(this.gone.oneMinus()), max(step(far, this.reach), step(120, this.reach))).mul(mix(step(max(f.x, f.y), left.mul(1.001)), left, blur)));
    const g = new THREE.Mesh(new THREE.CircleGeometry(900, 64).rotateX(-Math.PI / 2), m); g.position.y = FLOOR; g.renderOrder = -6;
    return g;
  }
}
