// @ts-nocheck -- TSL node typings are too strict for swizzles and number arguments.
// The settings: whole places that the show moves between during a song, so that it never looks like one room for long.
//
//   the disco       towers of lights, strings of lamps, and the shiny floor for ever (fill.ts has these)
//   the causeway    six-sided stone columns in a bowl all round you, heaved up by the song, under three moons
//   the garden      flowers taller than you, each opening on its own note, in a field of small lights
//   the tumble      no ground but your own piece of floor: solid things all round that are thrown across from place to
//                   place, each landing on a kick (we know when it comes, so they are thrown in time to be there)
//   the works       clockwork as big as houses, every wheel moving on one tooth to the beat
//   the plain       nothing but dark ground as far as you can see, and what stands at the end of it: the sky has the room
//   the far city    the same ground, and a city on the horizon whose windows are the song
//   the void        the floor goes, tile by tile, and there is nothing under you but stars: near ones and far ones, three
//                   small galaxies, and constellations drawn line by line by the notes. They keep still, so you do too
//
// You never move: what makes up a place flies apart as the next flies together, every piece its own way.
// (A whole view that streamed one way would feel like travelling: see calm.ts.)
import * as THREE from 'three/webgpu';
import {
  Fn, attribute, uniform, varying, varyingProperty, positionGeometry, normalGeometry, normalWorld, positionWorld, cameraPosition,
  vec2, vec3, vec4, float, mix, max, min, abs, exp, pow, dot, sin, cos, atan, floor, fract, length, normalize, smoothstep, step, clamp, reflect,
} from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Score } from '../../src/score/types';
import { U } from '../../src/render/shaders';
import { FORMS } from '../../src/render/solid-forms';
import { FLOOR, addsLight } from './room';
import type { Stage } from './shape';
import { AROUND, deal, skin } from './skins';

const TAU = Math.PI * 2;
const chance = (k: number) => { const x = Math.sin(k * 12.9898 + 4.1) * 43758.5453; return x - Math.floor(x); };

/** What the floor is like in each: the size of a tile (m), how far it goes, how bright. And what stands on it. */
const ROUND: Record<string, { tile: number; reach: number; bright: number; wild: number }> = {
  plasma: { tile: 1.5, reach: 0, bright: 0.7, wild: 0.35 }, truchet: { tile: 1.5, reach: 7, bright: 0.8, wild: 0.6 }, 'hex pulse': { tile: 1.5, reach: 8, bright: 0.7, wild: 0.95 },
  'stained glass': { tile: 1.5, reach: 0, bright: 0.45, wild: 0.35 }, 'fractal kaleidoscope': { tile: 1.5, reach: 0, bright: 0.6, wild: 0.5 }, 'LED wall': { tile: 1.5, reach: 900, bright: 0.5, wild: 0.75 },
  circuits: { tile: 1.5, reach: 0, bright: 1, wild: 0.6 },
  meadow: { tile: 1.5, reach: 0, bright: 1, wild: 0.2 },
  desert: { tile: 1.5, reach: 0, bright: 1, wild: 0.65 },
  reef: { tile: 1.5, reach: 0, bright: 1, wild: 0.3 },
  'neon city': { tile: 1.5, reach: 0, bright: 1, wild: 0.7 }, 'hill town': { tile: 1.5, reach: 0, bright: 1, wild: 0.25 }, 'city above': { tile: 1.5, reach: 0, bright: 1, wild: 0.55 },
};
const RANGE = 'bass mountains', GALAXY = 'galaxy';
/** Which stage each of the show's round backgrounds is, if not 'inside', and what stands behind it. */
const STANDS: Record<string, { stage: Stage; backs?: string[] }> = {
  'LED wall': { stage: 'floor' }, circuits: { stage: 'circuit', backs: [GALAXY] }, reef: { stage: 'sea' },
  meadow: { stage: 'horizon', backs: [RANGE] }, desert: { stage: 'horizon', backs: [GALAXY, ''] },
  'neon city': { stage: 'city', backs: ['fireworks', ''] }, 'hill town': { stage: 'city', backs: [GALAXY] }, 'city above': { stage: 'city' },
};
export const PLACES: { name: string; parts: readonly string[]; tile: number; reach: number; bright: number; wild: number; /** What it is to stand there (shape.ts). */ stage: Stage; /** Kept for the finale. */ only?: 'finale'; /** Full of plain solid shapes. */ solid?: boolean; /** The ground may be a pool or wet pavement (shape.ts says when). */ floors?: boolean; round?: boolean; /** What may stand far behind it (skies.ts), one at a time; '' is nothing. */ backs?: readonly string[]; /** Chosen sooner than the rest. */ often?: number }[] = [
  { name: 'the disco', floors: true, parts: ['towers', 'lamps'], tile: 1.5, reach: 900, bright: 1, wild: 0.7, stage: 'floor', backs: [RANGE, GALAXY, ''] },
  { name: 'the causeway', parts: ['causeway', 'moons'], tile: 1.5, reach: 9, bright: 1, wild: 0.5, stage: 'horizon', backs: [GALAXY, RANGE] },
  { name: 'the tumble', parts: ['tumble', 'moons'], tile: 1.5, reach: 7, bright: 1, wild: 0.9, stage: 'inside', solid: true, backs: [GALAXY, RANGE] },
  { name: 'the plain', parts: [], tile: 3, reach: 900, bright: 0.22, wild: 0.12, stage: 'horizon', backs: [RANGE] },
  { name: 'the far city', parts: ['city'], tile: 3, reach: 900, bright: 0.3, wild: 0.35, stage: 'city', backs: [GALAXY, ''] },
  { name: 'the works', floors: true, parts: ['works'], tile: 3, reach: 900, bright: 0.8, wild: 0.8, stage: 'floor', backs: [RANGE, ''] },
  { name: 'the void', parts: ['void', 'moons'], tile: 1.5, reach: 0, bright: 1, wild: 0.45, stage: 'space', backs: [GALAXY] },
  { name: 'the deep', parts: ['deep'], tile: 1.5, reach: 0, bright: 1, wild: 0.1, stage: 'space', backs: ['great galaxy+stars below', 'planets+stars below', 'galaxy+stars below'] },
  { name: 'the finale', parts: ['towers', 'lamps'], tile: 1.5, reach: 900, bright: 1.15, wild: 1, stage: 'floor', only: 'finale', backs: [`${RANGE}+fireworks`] },
  // (For after the last note: endings.ts puts something on it.)
  { name: 'the empty floor', parts: [], tile: 1.5, reach: 900, bright: 0.25, wild: 0, stage: 'floor', only: 'finale', backs: [''] },
  { name: 'still water', parts: [], tile: 1.5, reach: 900, bright: 0.25, wild: 0, stage: 'horizon', only: 'finale', backs: [''] },
  // And the show's own backgrounds, to stand inside (src/render/solid-forms.ts): with a piece of floor to stand on, and the thing itself all round, below you too.
  ...FORMS.filter(f => f.where === 'round').map(f => ({ name: `the ${f.name}`, parts: [f.name], round: true, stage: 'inside' as Stage, ...STANDS[f.name], ...ROUND[f.name] })),
  // (The kaleidoscope again, with solid things thrown about inside it.)
  { name: 'the kaleidoscope with the tumble in it', parts: ['fractal kaleidoscope', 'tumble'], round: true, ...ROUND['fractal kaleidoscope'], wild: 0.8, stage: 'inside', solid: true, often: 0.25 },
];

/** What they share with fill.ts. */
export interface Song_ { band: (i: any) => any; paint: (h: any) => any; hue: any; light: any; on: Record<string, any>; air: any; BANDS: number }

/** Where a piece is while its place comes together or flies apart: `h` is its own number, `on` 0 to 1. */
export const flown = (h: any, on: any) => { const u = on.oneMinus(), a = h.mul(91.7); return vec3(sin(a), sin(h.mul(57.3)).mul(0.5).add(0.62), cos(a)).mul(u.mul(u).mul(38)); };
export const grown = (on: any) => smoothstep(0, 0.4, on);
const spin = (p: any, a: any, b: any) => { const c = cos(a), s = sin(a), q = vec3(p.x, p.y.mul(c).sub(p.z.mul(s)), p.y.mul(s).add(p.z.mul(c))), d = cos(b), e = sin(b); return vec3(q.x.mul(d).add(q.z.mul(e)), q.y, q.z.mul(d).sub(q.x.mul(e))); };
const copies = (g: THREE.BufferGeometry, data: Record<string, number[]>) => {
  const x = new THREE.InstancedBufferGeometry(); x.index = g.index; for (const k of Object.keys(g.attributes)) x.setAttribute(k, g.attributes[k]);
  for (const k in data) { x.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(data[k]), 4)); x.instanceCount = data[k].length / 4; }
  return x;
};
const LAMP = vec3(0.35, 0.82, 0.45);

export class Places {
  /** Kicks so far, and how bright the last still is; the beat's number, moving on with a click; the song's time. */
  private kick = uniform(new THREE.Vector2()); private cog = uniform(0); private now = uniform(0);
  private from!: THREE.InstancedBufferAttribute; private to!: THREE.InstancedBufferAttribute;
  private ptr = 0; private last = -1e9; private thrown = 0; private beat = 0;
  constructor(private S: Song_) {}

  make(): Record<string, THREE.Mesh[]> { return { causeway: [this.causeway()], garden: [this.garden()], tumble: this.tumble(), works: [this.works()], void: [this.stars(), this.lines()], city: [this.city()], deep: [] }; }

  update(s: number, score: Score, frontier: number, kicks: number, bright: number, throwing: boolean) {
    const ev = score.events, beats = score.beats; this.now.value = s; this.kick.value.set(kicks, bright);
    if (s < this.last - 0.05 || s > this.last + 1) { this.ptr = 0; while (this.ptr < ev.length && ev[this.ptr].t < s) this.ptr++; this.beat = 0; const A = this.from.array, B = this.to.array; for (let i = 0; i < B.length; i += 4) { A[i + 3] = B[i + 3] = -99; } this.from.needsUpdate = this.to.needsUpdate = true; }
    this.last = s;
    while (this.beat < beats.length && beats[this.beat].t <= s) this.beat++;
    const since = this.beat ? s - beats[this.beat - 1].t : 0, k = Math.min(1, since / 0.16); this.cog.value = this.beat + k * k * (3 - 2 * k) + 0.06 * Math.sin(Math.min(since, 0.5) * 38) * Math.exp(-since * 9) * (k >= 1 ? 1 : 0);
    // Thrown 0.75 s before the kick it lands on.
    for (; this.ptr < ev.length && ev[this.ptr].t <= s + 0.75 && ev[this.ptr].t < frontier; this.ptr++) if (ev[this.ptr].kind === 'kick' && throwing) this.toss(s, ev[this.ptr].t);
  }
  private toss(s: number, land: number) {
    const A = this.from, B = this.to, n = B.count, r = Math.random;
    for (let j = 0; j < n / 6; j++) {
      const i = (this.thrown++ * 7) % n; if (B.getW(i) > s) continue; // (still in the air)
      const x = B.getX(i), y = B.getY(i), z = B.getZ(i), a = Math.atan2(x, -z) + (r() < 0.5 ? -1 : 1) * (0.25 + r() * 0.6), d = 7 * Math.pow(5, r());
      A.setXYZW(i, x, y, z, s); B.setXYZW(i, Math.sin(a) * d, FLOOR + 1 + r() * (3 + d * 0.75), -Math.cos(a) * d, land);
    }
    A.needsUpdate = B.needsUpdate = true;
  }

  // ------------------------------------------------------------------ the causeway
  private causeway() {
    const { band, paint, hue, light, on, air, BANDS } = this.S, A: number[] = [], B: number[] = [], W = 1.55, far = 66;
    for (let j = -50; j <= 50; j++) for (let i = -50; i <= 50; i++) {
      const x = (i + (j & 1) * 0.5) * W * 1.732, z = j * W * 1.5, d = Math.hypot(x, z); if (d < 9.5 || d > far) continue;
      // Neighbours go up and down together, a few to a clump, so it is land and not noise.
      const c = Math.floor((x + Math.sin(z * 0.13) * 4) / 8) * 31 + Math.floor((z + Math.sin(x * 0.11) * 4) / 8) * 17, k = chance(i * 7.1 + j * 3.3), up = Math.max(0, d - 17);
      A.push(x, z, 0.25 + k * 0.5 + up * 0.24 * (0.3 + chance(c + 3) * 1.3) + up * k * 0.06, 0.6 + up * 0.16); B.push(((c % BANDS) + BANDS) % BANDS, k + 2 * Math.floor(chance(c + 9) * 6), (i + j) & 1, d);
    }
    const g = copies(new THREE.CylinderGeometry(W * 0.96, W * 0.96, 1, 6, 1).translate(0, 0.5, 0), { aA: A, aB: B }), m = new THREE.MeshBasicNodeMaterial(), a = attribute('aA', 'vec4'), b = attribute('aB', 'vec4');
    const lv = varyingProperty('float', 'vLvl'), high = varyingProperty('float', 'vHigh'), own = varying(b, 'vOwn');
    m.positionNode = Fn(() => {
      const l = band(b.x).x, flip = fract(b.z.add(this.kick.x).mul(0.5)).mul(2), h = a.z.add(l.mul(a.w)).add(flip.mul(this.kick.y).mul(0.25)), u = on.causeway, leap = air.x.mul(air.x.oneMinus()).mul(4).mul(fract(b.y.mul(7.3)).mul(a.w.mul(1.6)).add(0.3)), p = positionGeometry; lv.assign(l.mul(0.8).add(flip.mul(this.kick.y).mul(0.55))); high.assign(h.mul(p.y.sub(1)));
      return vec3(p.x.mul(grown(u)).add(a.x), p.y.mul(h).mul(u).add(leap).add(FLOOR), p.z.mul(grown(u)).add(a.y)).add(flown(b.y, u).mul(vec3(0.3, 0.5, 0.3)));
    })();
    const top = step(0.5, normalWorld.y), r = length(positionGeometry.xz).div(W), col = paint(hue.add(own.y.mul(0.055))), lit = dot(normalWorld, LAMP).mul(0.5).add(0.5), rim = smoothstep(0.72, 0.86, r);
    const face = col.mul(lit.mul(0.1).add(0.02)).add(paint(hue.add(own.y.mul(0.055)).add(0.12)).mul(exp(high.mul(1.7))).mul(lv.mul(lv).mul(0.9).add(0.03)).mul(lit.mul(0.7).add(0.3))), lid = col.mul(lv.mul(lv).mul(0.9).add(0.05)).add(col.mul(rim.mul(lv.mul(1.3).add(0.12))));
    m.colorNode = mix(face, lid, top).mul(exp(own.w.mul(-0.008))).mul(light).mul(grown(on.causeway));
    return new THREE.Mesh(g, m);
  }

  // ------------------------------------------------------------------ the garden
  private garden() {
    const { band, paint, hue, light, on, BANDS } = this.S, mark = (g: THREE.BufferGeometry, part: number, turn = 0) => { g = g.index ? g.toNonIndexed() : g; g.deleteAttribute('uv'); const n = g.attributes.position.count, a = new Float32Array(n * 2); for (let i = 0; i < n; i++) { a[i * 2] = part; a[i * 2 + 1] = turn; } g.setAttribute('aPart', new THREE.BufferAttribute(a, 2)); return g; };
    // Parts: 0 the stalk (y 0 to 1), 1 the petals (x across, y along, each at its own turn), 2 the heart, 3 the leaves.
    const petal = () => { const g = new THREE.PlaneGeometry(1, 1, 2, 5).translate(0, 0.5, 0), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setX(i, p.getX(i) * (Math.sin(Math.PI * Math.pow(y, 0.75)) * 0.62 + 0.06)); } return g; };
    const g0 = mergeGeometries([mark(new THREE.CylinderGeometry(0.5, 1, 1, 6, 9, true).translate(0, 0.5, 0), 0), ...Array.from({ length: 12 }, (_, i) => mark(petal(), 1, (i / 6) * TAU + (i > 5 ? 0.52 : 0))), mark(new THREE.IcosahedronGeometry(0.24, 1), 2), ...[0.6, 3.6].map(t => mark(petal(), 3, t))]);
    const A: number[] = [], B: number[] = [];
    for (let i = 0; i < 150; i++) { const a = i * 2.39996, d = 5.5 + 50 * Math.pow((i + 0.5) / 150, 0.8) + chance(i) * 2; A.push(Math.sin(a) * d, -Math.cos(a) * d, (1.3 + d * 0.21) * (0.6 + chance(i + 4) * 0.8), (0.5 + d * 0.042) * (0.7 + chance(i + 7) * 0.7)); B.push((i * 7) % BANDS, chance(i + 11), chance(i + 13), a); }
    const g = copies(g0, { aA: A, aB: B }), m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }), a = attribute('aA', 'vec4'), b = attribute('aB', 'vec4'), part = attribute('aPart', 'vec2'), n = varyingProperty('vec3', 'vNor'), lv = varyingProperty('float', 'vLvl');
    m.positionNode = Fn(() => {
      const p = positionGeometry, l = band(b.x).x, t = U.showTime, is = (k: number) => step(abs(part.x.sub(k)), 0.5), u = on.garden, tall = a.z.mul(u), big = a.w.mul(grown(u)); lv.assign(l);
      // The stalk leans and sways: everything on it goes with it.
      const bend = (y: any) => { const k = y.mul(y), w = sin(t.mul(b.y.mul(0.5).add(0.5)).add(b.z.mul(TAU))).mul(0.09).add(0.16); return vec3(sin(b.w.mul(5)).mul(k).mul(w), y, cos(b.w.mul(5)).mul(k).mul(w)).mul(vec3(tall, tall, tall)); };
      const turn = part.y.add(b.z.mul(6)), out = vec3(sin(turn), 0, cos(turn)), side = vec3(cos(turn), 0, sin(turn).negate()), inner = step(3.67, part.y.add(3.14).mod(TAU).add(step(6.4, part.y))), up = vec3(0, 1, 0);
      const th = mix(float(0.3), float(1.45), l).sub(p.y.mul(0.5)).add(p.y.mul(l).mul(0.75)).sub(step(6.4, part.y).mul(0.3)), reach = p.y.mul(1.25);
      const open = out.mul(sin(th).mul(reach)).add(up.mul(cos(th).mul(reach))).add(side.mul(p.x.mul(b.y.mul(0.5).add(0.75)))), petal = bend(float(1)).add(open.mul(big));
      const stalk = bend(p.y).add(vec3(p.x, 0, p.z).mul(a.w.mul(0.09))), heart = bend(float(1)).add(p.mul(big).mul(l.mul(0.7).add(0.9))).add(up.mul(big.mul(0.14)));
      const la = p.y.mul(1.2).add(0.5), leaf = bend(float(0.3)).add(out.mul(sin(la).mul(p.y)).add(up.mul(cos(la).mul(p.y))).mul(tall.mul(0.3))).add(side.mul(p.x).mul(tall.mul(0.14)));
      n.assign(out.mul(cos(th).negate()).add(up.mul(sin(th))).mul(is(1)).add(normalGeometry.mul(is(0).add(is(2)))).add(up.mul(is(3))));
      return stalk.mul(is(0)).add(petal.mul(is(1))).add(heart.mul(is(2))).add(leaf.mul(is(3))).add(vec3(a.x, FLOOR, a.y));
    })();
    const k = varying(part.x, 'vKind'), y = varying(positionGeometry.y, 'vAlong'), x = varying(positionGeometry.x, 'vAcross'), own = varying(b.y, 'vOwn'), d = varying(length(a.xy), 'vFar'), is = (q: number) => step(abs(k.sub(q)), 0.5), lit = abs(dot(normalize(n), LAMP)).mul(0.6).add(0.4);
    const c1 = paint(hue.add(own.mul(0.6))), c2 = paint(hue.add(own.mul(0.6)).add(0.22)), vein = exp(abs(x).mul(-26)).mul(0.6).add(0.55);
    const petals = mix(c2, c1, y).mul(lit).mul(vein).mul(lv.mul(1.5).add(0.2)).add(c1.mul(smoothstep(0.8, 1, y)).mul(lv)), stem = paint(hue.add(0.3)).mul(lit).mul(0.1).add(c2.mul(exp(abs(fract(y.mul(2).sub(U.beatPhase)).sub(0.5)).mul(-16))).mul(0.35).mul(is(0)));
    m.colorNode = petals.mul(is(1)).add(stem.mul(is(0).add(is(3).mul(1.5)))).add(mix(c2, vec3(1, 0.95, 0.8), 0.6).mul(lv.mul(1.6).add(0.3)).mul(is(2))).mul(exp(d.mul(-0.011))).mul(light);
    return new THREE.Mesh(g, m);
  }

  // ------------------------------------------------------------------ the tumble
  private tumble() {
    const { band, paint, hue, light, on, BANDS } = this.S, N = 104, F: number[] = [], T: number[] = [], B: number[] = [];
    for (let i = 0; i < N; i++) { const a = i * 2.39996, d = 7 * Math.pow(5, chance(i + 2)), y = FLOOR + 1 + chance(i + 5) * (3 + d * 0.75); F.push(Math.sin(a) * d, y, -Math.cos(a) * d, -99); T.push(Math.sin(a) * d, y, -Math.cos(a) * d, -99); B.push((i * 11) % BANDS, chance(i + 1), chance(i + 9), i); }
    const shapes = [new THREE.BoxGeometry(1.3, 1.3, 1.3), new THREE.IcosahedronGeometry(0.95, 0), new THREE.TorusGeometry(0.75, 0.3, 10, 24), new THREE.CylinderGeometry(0.1, 0.9, 1.5, 4)];
    this.from = new THREE.InstancedBufferAttribute(new Float32Array(F), 4); this.to = new THREE.InstancedBufferAttribute(new Float32Array(T), 4); for (const x of [this.from, this.to]) x.setUsage(THREE.DynamicDrawUsage);
    // (One list of places for all four shapes: each shape draws every fourth.)
    return shapes.map((s, q) => {
      const g = copies(s, { aB: B }); g.setAttribute('aSkin', new THREE.InstancedBufferAttribute(new Float32Array(Array.from({ length: N }, (_, i) => deal(Math.floor(i / 4) * 5 + q * 3))), 1)); g.setAttribute('aFrom', this.from); g.setAttribute('aTo', this.to);
      const m = new THREE.MeshBasicNodeMaterial(), a = attribute('aFrom', 'vec4'), z = attribute('aTo', 'vec4'), b = attribute('aB', 'vec4'), n = varyingProperty('vec3', 'vNor'), glow = varyingProperty('float', 'vGlow'), kind = varying(attribute('aSkin', 'float'), 'vSkin'), where = varying(positionGeometry, 'vWhere'), round = varyingProperty('vec3', 'vRound');
      m.positionNode = Fn(() => {
        const u = clamp(this.now.sub(a.w).div(z.w.sub(a.w).max(0.1)), 0, 1).toVar(), k = u.mul(mix(float(1), u, 0.35)), hit = exp(max(this.now.sub(z.w), 0).mul(-4)).mul(step(1, u)).mul(step(0, z.w)), l = band(b.x).x, d = length(z.xyz);
        const at = mix(a.xyz, z.xyz, k).add(vec3(0, u.mul(u.oneMinus()).mul(d.mul(0.55).add(4)), 0)), t = this.now.mul(b.y.mul(0.5).add(0.15)), way = (v: any) => spin(v, t.add(u.mul(TAU)).add(b.z.mul(9)), t.mul(0.7).add(u.mul(TAU)).add(b.y.mul(9)));
        const mine = step(abs(fract(b.w.sub(q).div(4)).sub(0)), 0.01), size = d.mul(0.035).add(0.35).mul(b.z.mul(0.9).add(0.6)).mul(hit.mul(0.45).add(l.mul(0.25)).add(1)).mul(grown(on.tumble)).mul(mine);
        glow.assign(hit.mul(1.5).add(l.mul(0.6))); n.assign(way(normalGeometry)); round.assign(way(positionGeometry)); return way(positionGeometry).mul(size).add(at).add(flown(b.y, on.tumble));
      })();
      const own = varying(b.y, 'vOwn');
      m.colorNode = skin(kind, n, where, paint(hue.add(own.mul(0.6))).mul(glow.mul(0.9).add(0.75)), normalize(round)).mul(light);
      const x = new THREE.Mesh(g, m); AROUND.worn.push(x); return x;
    });
  }

  // ------------------------------------------------------------------ the works
  private works() {
    const { band, paint, hue, light, on, BANDS } = this.S, TEETH = 16, outline = new THREE.Shape();
    for (let i = 0; i < TEETH; i++) for (const [o, r] of [[-0.3, 0.84], [-0.17, 1], [0.17, 1], [0.3, 0.84]]) { const a = ((i + o) / TEETH) * TAU; i || o > -0.3 ? outline.lineTo(Math.sin(a) * r, Math.cos(a) * r) : outline.moveTo(Math.sin(a) * r, Math.cos(a) * r); }
    for (let i = 0; i < 5; i++) { const h = new THREE.Path(), a0 = ((i + 0.12) / 5) * TAU, a1 = ((i + 0.88) / 5) * TAU; for (let j = 0; j <= 6; j++) { const a = a0 + ((a1 - a0) * j) / 6; j ? h.lineTo(Math.sin(a) * 0.66, Math.cos(a) * 0.66) : h.moveTo(Math.sin(a) * 0.66, Math.cos(a) * 0.66); } for (let j = 6; j >= 0; j--) { const a = a0 + ((a1 - a0) * (0.15 + (0.7 * j) / 6)); h.lineTo(Math.sin(a) * 0.26, Math.cos(a) * 0.26); } h.closePath(); outline.holes.push(h); }
    const wheel = new THREE.ExtrudeGeometry(outline, { depth: 0.16, bevelEnabled: false }).translate(0, 0, -0.08), A: number[] = [], B: number[] = [];
    // Trains of wheels, each driving the next: a big one, then smaller and bigger by turns, up and over and down again.
    for (let t = 0, i = 0; t < 7; t++) {
      const a0 = (t / 7) * TAU + 0.3, d = 27 + (t % 3) * 12; let x = 0, y = 0, r = 0, way = 1;
      for (let j = 0; j < 6; j++, i++) {
        const q = d * (0.1 + chance(i + 3) * 0.13), lean = [0.5, -0.5, 0.9, -0.2, 0.3, -0.8][j] + (chance(i) - 0.5) * 0.4;
        if (j) { x += Math.cos(lean) * (r + q) * 0.93; y += Math.sin(lean) * (r + q) * 0.93; way = -way; } else y = q * 0.7; r = q;
        const a = a0 + (x - d * 0.35) / d; A.push(Math.sin(a) * d, FLOOR + Math.max(y, q * 0.5), -Math.cos(a) * d, q); B.push((i * 7) % BANDS, chance(i + 21), way, a);
      }
    }
    const g = copies(wheel, { aA: A, aB: B }), m = new THREE.MeshBasicNodeMaterial(), a = attribute('aA', 'vec4'), b = attribute('aB', 'vec4'), n = varyingProperty('vec3', 'vNor'), v = varyingProperty('vec4', 'vInfo');
    m.positionNode = Fn(() => {
      const u = on.works, turn = this.cog.div(TEETH).mul(TAU).mul(b.z).add(b.y.mul(6)).add(u.oneMinus().mul(5)), c = cos(turn), s = sin(turn), roll = (q: any) => vec3(q.x.mul(c).add(q.y.mul(s)), q.y.mul(c).sub(q.x.mul(s)), q.z), C = cos(b.w), D = sin(b.w), face = (q: any) => vec3(q.x.mul(C).sub(q.z.mul(D)), q.y, q.x.mul(D).add(q.z.mul(C)));
      const p = roll(positionGeometry); n.assign(face(roll(normalGeometry))); v.assign(vec4(positionGeometry.xy, b.y, band(b.x).x));
      return face(p.mul(a.w).mul(grown(u))).add(a.xyz).add(flown(b.y, u));
    })();
    const r = length(v.xy), ang = atan(v.x, v.y).div(TAU).add(0.5), N3 = normalize(n), eye = normalize(cameraPosition.sub(positionWorld)), lit = dot(N3, LAMP).mul(0.5).add(0.5), col = paint(hue.add(v.z.mul(0.45)));
    // A ring of lamps on each, one to a tooth, lit round as far as its band is loud; and metal that catches the light.
    const j = floor(ang.mul(TEETH)).add(0.5), cell = vec2(fract(ang.mul(TEETH)).sub(0.5).mul(TAU / TEETH).mul(0.75), r.sub(0.75)), bulb = smoothstep(0.065, 0.04, length(cell)), lamp = smoothstep(j.div(TEETH).sub(0.03), j.div(TEETH).add(0.03), v.w);
    const brushed = sin(r.mul(190)).mul(0.06).add(1), metal = mix(vec3(0.5), col, 0.65).mul(lit.mul(lit).mul(0.3).add(0.035)).mul(brushed).add(pow(abs(dot(N3, normalize(eye.add(LAMP)))), 24).mul(0.3)).add(AROUND.light(reflect(eye.negate(), normalize(N3.add(vec3(sin(v.x.mul(9)), sin(v.y.mul(9)), 0).mul(0.12))))).mul(mix(vec3(0.6), col, 0.5)).mul(0.8)), edge = smoothstep(0.82, 0.86, r).mul(0.16).add(smoothstep(0.24, 0.2, r).mul(0.25));
    m.colorNode = metal.add(col.mul(edge).mul(this.kick.y.mul(2).add(0.5))).mul(bulb.oneMinus()).add(mix(col, vec3(1), lamp.mul(0.25)).mul(bulb).mul(lamp.mul(1.5).add(0.1))).mul(light);
    const x = new THREE.Mesh(g, m); AROUND.worn.push(x); return x;
  }

  // ------------------------------------------------------------------ the far city
  /** On the horizon, all round: each building is one band of the song, its windows lit from the ground up as far as that is loud. */
  private city() {
    const { band, paint, hue, light, on, BANDS } = this.S, A: number[] = [], B: number[] = [];
    for (let i = 0; i < 210; i++) {
      // (In three rows, the far ones taller, and gathered here and there as towns are, with open country between.)
      const row = i % 3, a = (i / 210) * TAU + chance(i) * 0.02, town = 0.5 + 0.5 * Math.sin(a * 3 + 0.8) * Math.sin(a * 2 - 0.5), d = 210 + row * 75 + chance(i + 3) * 30, w = (8 + chance(i + 5) * 9) * (1 + row * 0.25), h = (9 + 52 * town * town * (0.35 + chance(i + 7) * 0.9)) * (0.7 + row * 0.35);
      A.push(Math.sin(a) * d, -Math.cos(a) * d, w, h); B.push((i * 7) % BANDS, chance(i + 11), a, d);
    }
    const g = copies(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), { aA: A, aB: B }), m = new THREE.MeshBasicNodeMaterial(), a = attribute('aA', 'vec4'), b = attribute('aB', 'vec4');
    m.positionNode = Fn(() => { const c = cos(b.z), s = sin(b.z), p = positionGeometry.mul(vec3(a.z, a.w, a.z)); return vec3(p.x.mul(c).sub(p.z.mul(s)).add(a.x), p.y.mul(smoothstep(b.y.mul(0.5), b.y.mul(0.5).add(0.5), on.city)).add(FLOOR), p.x.mul(s).add(p.z.mul(c)).add(a.y)); })();
    const size = varying(a.zw, 'vSize'), own = varying(b.y, 'vOwn'), lv = varying(band(b.x), 'vBand'), p = varying(positionGeometry, 'vAt'), side = step(0.499, abs(p.z)), x = mix(p.z, p.x, side).add(0.5).mul(size.x).div(2.1), y = p.y.mul(size.y).div(2.7), f = vec2(fract(x), fract(y)), cell = vec2(floor(x), floor(y));
    const k = fract(sin(dot(cell, vec2(12.9898, 78.233)).add(own.mul(91))).mul(43758.5453)), pane = smoothstep(0.5, 0.36, abs(f.x.sub(0.5))).mul(smoothstep(0.5, 0.32, abs(f.y.sub(0.5)))), up = smoothstep(p.y.sub(0.05), p.y.add(0.03), lv.x), cap = smoothstep(0.03, 0.01, abs(lv.y.sub(p.y)));
    const col = paint(hue.add(own.mul(0.3)).add(p.y.mul(0.25))), roof = step(0.999, p.y).oneMinus();
    m.colorNode = col.mul(0.018).add(mix(col, vec3(1, 0.9, 0.7), 0.25).mul(pane).mul(up.mul(1.25).mul(step(0.16, k)).add(step(0.86, k).mul(0.3)))).add(col.mul(cap).mul(1.1)).mul(roof.mul(0.97).add(0.03)).mul(light).mul(smoothstep(0, 0.6, on.city));
    return new THREE.Mesh(g, m);
  }

  // ------------------------------------------------------------------ the void
  private stars() {
    const { band, paint, hue, light, on, BANDS } = this.S, A: number[] = [], B: number[] = [], put = (x: number, y: number, z: number, size: number, h: number) => { const i = A.length / 4; A.push(x, y, z, size); B.push((i * 7) % BANDS, chance(i), h, chance(i + 0.5)); };
    for (let i = 0; i < 2200; i++) { const y = 1 - (2 * (i + 0.5)) / 2200, a = i * 2.39996 + chance(i) * 0.8, r = Math.sqrt(1 - y * y), d = 14 * Math.pow(18, Math.pow(chance(i + 3), 0.7)); put(Math.cos(a) * r * d, y * d, Math.sin(a) * r * d, d * (0.0016 + 0.005 * Math.pow(chance(i + 8), 6)) + 0.012, chance(i + 6) * 0.5); }
    // Three galaxies, tipped this way and that: two arms each, and a bright heart.
    for (const [a, e, d, big, tip, h] of [[0.5, 0.35, 120, 34, 1.1, 0.1], [2.7, -0.4, 90, 30, 0.5, 0.45], [4.4, 0.1, 150, 38, 1.35, 0.7]]) {
      const at = new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)).multiplyScalar(d), turn = new THREE.Euler(tip, a, tip * 0.4), p = new THREE.Vector3();
      for (let i = 0; i < 620; i++) { const r = Math.pow(chance(i + 2 + d), 1.4), w = (i % 2) * Math.PI + r * 5.5 + (chance(i + 4) - 0.5) * (0.9 - r * 0.4), f = (chance(i + 5) - 0.5) * 0.12 * (1.2 - r); p.set(Math.cos(w) * r, f, Math.sin(w) * r).multiplyScalar(big).applyEuler(turn).add(at); put(p.x, p.y, p.z, d * (0.0014 + 0.0035 * Math.pow(1 - r, 4)), h + r * 0.35); }
    }
    const g = copies(new THREE.PlaneGeometry(2, 2), { aA: A, aB: B }), m = new THREE.MeshBasicNodeMaterial(), a = attribute('aA', 'vec4'), b = attribute('aB', 'vec4'), lv = varying(band(b.x).x, 'vLvl'), own = varying(b, 'vOwn'), flat = varying(positionGeometry.xy, 'vFlat'); addsLight(m);
    m.positionNode = Fn(() => { const d = normalize(a.xyz), x = normalize(vec3(d.z.negate(), 0.001, d.x)), y = x.cross(d), k = a.w.mul(band(b.x).x.mul(0.8).add(1)).mul(grown(on.void)).mul(2.2); return a.xyz.add(x.mul(positionGeometry.x).add(y.mul(positionGeometry.y)).mul(k)).add(flown(b.y, on.void).mul(0.6)); })();
    const r = length(flat), dotty = exp(r.mul(r).mul(-7)).add(exp(abs(flat.x.mul(flat.y)).mul(-90)).mul(r.oneMinus().max(0)).mul(0.25)), twinkle = sin(U.showTime.mul(own.w.mul(3).add(1)).add(own.y.mul(40))).mul(0.2).add(0.8);
    m.colorNode = mix(vec3(0.9, 0.95, 1), paint(hue.add(own.z)), 0.6).mul(dotty.mul(smoothstep(1, 0.7, r))).mul(lv.mul(1.6).add(0.55)).mul(twinkle).mul(light);
    return new THREE.Mesh(g, m);
  }
  /** Constellations: each line is drawn by its note, from one star to the next. */
  private lines() {
    const { band, paint, hue, light, on, BANDS } = this.S, F: number[] = [], T: number[] = [], B: number[] = [], p = new THREE.Vector3(), q = new THREE.Vector3();
    for (let c = 0, n = 0; c < 20; c++) {
      let y = Math.asin(0.95 - (1.9 * (c + 0.5)) / 20), a = c * 2.39996; const d = 24 + chance(c + 3) * 70, k = 5 + Math.floor(chance(c) * 4);
      for (let i = 0; i <= k; i++, n++) { p.set(Math.sin(a) * Math.cos(y), Math.sin(y), -Math.cos(a) * Math.cos(y)).multiplyScalar(d * (0.85 + chance(n + 7) * 0.3)); if (i) { F.push(q.x, q.y, q.z, c); T.push(p.x, p.y, p.z, d); B.push((c * 5 + i * 2) % BANDS, chance(n), c / 20, 0); } q.copy(p); const w = chance(n + 9) * TAU, s = 0.09 + chance(n + 11) * 0.11; a += (Math.cos(w) * s) / Math.max(0.3, Math.cos(y)); y = Math.max(-1.4, Math.min(1.4, y + Math.sin(w) * s)); }
    }
    const g = copies(new THREE.PlaneGeometry(2, 1, 1, 1).translate(0, 0.5, 0), { aFrom: F, aTo: T, aB: B }), m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }), a = attribute('aFrom', 'vec4'), z = attribute('aTo', 'vec4'), b = attribute('aB', 'vec4'), lv = varying(band(b.x).x, 'vLvl'), own = varying(b, 'vOwn'), x = varying(positionGeometry.x, 'vAcross'), y = varying(positionGeometry.y, 'vAlong'); addsLight(m);
    m.positionNode = Fn(() => { const way = z.xyz.sub(a.xyz), side = normalize(way.cross(a.xyz)); return mix(a.xyz, z.xyz, positionGeometry.y).add(side.mul(positionGeometry.x).mul(z.w.mul(0.0035))).add(flown(b.z, on.void).mul(0.4)); })();
    const drawn = smoothstep(y.sub(0.1), y.add(0.02), lv.mul(1.4)), line = exp(x.mul(x).mul(-6)), ends = exp(min(y, y.oneMinus()).mul(-22));
    m.colorNode = paint(hue.add(own.z.mul(0.7))).mul(line).mul(drawn.mul(1.3).add(0.05).add(ends.mul(0.8))).mul(grown(on.void)).mul(light);
    return new THREE.Mesh(g, m);
  }
}
