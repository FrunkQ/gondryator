// @ts-nocheck -- TSL node typings are too strict for swizzles and number arguments.
// The Minterator's backgrounds, in three dimensions.
//
// On a flat screen a background is a painting on the sky (the elements in shaders.ts). Each thing here is one of those same
// elements built out of real shapes, in metres, standing round someone at the origin. FORMS is the list of both: which
// element it is, and how to build it solid. Nothing here knows about headsets: it is ordinary three.js, for any camera.
//
//   all round you (a place to be in)
//     plasma         a grid of beads that swell and shrink where the plasma is thick
//     truchet        a maze of bent pipes; on the beat, blocks of it turn a quarter and join up another way
//     hex pulse      you are inside a honeycomb, and each kick sends ripples through its wall from several places
//     stained glass  panes hung at four distances, from across a street to across a valley, so their colours mix, each lit by its own note
//     kaleidoscope   crystals in forty-eight mirrors, and you in the middle
//     LED wall       cubes of lights with a new pattern every bar, and the Kefrens bars as leaning towers
//     circuits       you stand on a circuit board as big as a town, and every note runs away along its own tracks (this one has no flat form)
//     meadow         a night meadow: flowers that open on their own notes, trees the bass runs up into the leaves of, ponds, mushrooms, butterflies, fireflies (no flat form)
//     desert         rock columns and arches, all cut through the same layers: each layer beats with its own band, each seam shines on its own note (no flat form)
//     reef           under the sea: sunlit in the full parts of the song, black in the quiet ones, when the jellyfish shine (no flat form)
//     neon city      a wet square among towers, with signs in no known alphabet, traffic in the air and a train that goes round
//     hill town      old houses stacked up the slopes round a square, lamps in their windows, and bell towers
//     city above     stepped towers all round, and a second city hanging over your head (the three cities have no flat form)
//   in the sky or on the horizon (round whatever place it is)
//     caustics       the surface of the water, over your head, with light coming down through it
//     fire           flames with depth, as tall as the bass
//     nebula         clouds you can see between
//     galaxy         six wheels of stars, all round, each tilted and turning its own way
//     great galaxy   one so near that it fills half the sky (no flat form)
//     stars below    the rest of the night sky, for when there is no ground (no flat form)
//     planets        a striped planet, whose rings are a level meter, and its moons (no flat form)
//     bass mountains a range that stands up with the bass, and far behind it peaks that light up like level meters
//     aurora         curtains hung across the sky
//     lightning      forked bolts that come down among the mountains on the snares, and light them up
//
// And they borrow from each other (COATS): a form may come back wearing another effect as its surface, such as mountains of
// lava, a honeycomb with the plasma running over it, or crystals that are windows onto the stars.
//
// To be comfortable all round you, nothing drifts one way, turns or swells as a whole: patterns boil where they are (waves
// that stand still), and what does turn is small, or far away with an edge to it.
import * as THREE from 'three/webgpu';
import {
  Fn, If, Discard, atan, attribute, uniform, uniformArray, varying, varyingProperty, positionGeometry, normalGeometry, positionWorld, cameraPosition, cameraWorldMatrix, instanceIndex,
  vec2, vec3, vec4, float, int, uint, mix, max, min, abs, exp, pow, dot, cross, sin, cos, floor, fract, length, normalize, smoothstep, sign, step, select, clamp, fwidth, hash,
} from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { soft, softSharp } from './noise';
import { fireworks, Shells } from './fireworks';
import { sectionAt, type Score } from '../score/types';

const TAU = Math.PI * 2, LAMP = vec3(0.35, 0.82, 0.45);
const chance = (k: number) => { const x = Math.sin(k * 12.9898 + 4.1) * 43758.5453; return x - Math.floor(x); };

/** What these are told about the music and the scene. All but the numbers are nodes. */
export interface Scene3 {
  /** How loud each band is now (x) and its last peak (y): 0-5 the bass, 6-19 the tune from low to high, 20 kick, 21 snare, 22-23 hats. */ band: (i: any) => any;
  /** A colour of the scene's, 0 to 1 round its wheel. */ paint: (h: any) => any;
  hue: any; light: any;
  /** A clock that never jumps (seconds). */ t: any;
  /** Where the floor is (m, below 0). */ floor: number;
}
export interface Form {
  /** Its name and number in ELEMENTS (visualiser.ts), which is its flat form; -1 if it has none. */ name: string; element: number;
  /** `round`: a place to be in. `sky`: goes round other things. */ where: 'round' | 'sky';
  /** What part of a song it suits: 0 the calmest, 1 full on. (For a place to be in, places.ts says.) */ wild?: number;
  make: (F: Forms, S: Scene3, on: any) => THREE.Mesh[];
}

/** Where a piece is while it all comes together or flies apart: `h` is its own number, `on` 0 to 1. */
const flown = (h: any, on: any) => { const u = on.oneMinus(), a = h.mul(91.7); return vec3(sin(a), sin(h.mul(57.3)).mul(0.5).add(0.3), cos(a)).mul(u.mul(u).mul(30)); };
const grown = (on: any) => smoothstep(0, 0.5, on);
/** One shape drawn many times, each copy with its own numbers (four to a name). */
export const copies = (g: THREE.BufferGeometry, data: Record<string, number[]>) => {
  const x = new THREE.InstancedBufferGeometry(); x.index = g.index; for (const k of Object.keys(g.attributes)) x.setAttribute(k, g.attributes[k]);
  for (const k in data) { x.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(data[k]), 4)); x.instanceCount = data[k].length / 4; }
  return x;
};
/** Light laid over what is behind it. (Its alpha stays 0: in a headset alpha is what hides the sky.) */
export const glowing = () => {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide }); m.forceSinglePass = true;
  m.blending = THREE.CustomBlending; m.blendEquation = THREE.AddEquation; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneFactor; m.blendSrcAlpha = THREE.ZeroFactor; m.blendDstAlpha = THREE.OneFactor;
  return m;
};
/** Light, and how much of what is behind it hides (its fragment gives light already multiplied). */
const veiled = () => {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide }); m.forceSinglePass = true;
  m.blending = THREE.CustomBlending; m.blendEquation = THREE.AddEquation; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor; m.blendSrcAlpha = THREE.OneFactor; m.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
  return m;
};
const solid = (side = THREE.FrontSide) => new THREE.MeshBasicNodeMaterial({ fog: false, side });
/** A surface under one high lamp: `col` its colour, `lv` how brightly it shines by itself. */
const shade = (n: any, col: any, lv: any) => {
  const v = normalize(cameraPosition.sub(positionWorld)), lit = dot(n, LAMP).mul(0.5).add(0.5), rim = pow(abs(dot(n, v)).oneMinus().clamp(0, 1), 3);
  return col.mul(lit.mul(lit).mul(0.42).add(0.03).add(lv)).add(col.add(0.15).mul(rim).mul(lv.mul(0.7).add(0.22))).add(pow(max(dot(n, normalize(v.add(LAMP))), 0), 42).mul(0.55));
};
const turnBy = (p: any, q: any) => p.add(cross(q.xyz, cross(q.xyz, p).add(p.mul(q.w))).mul(2));
const turnAbout = (p: any, axis: any, a: any) => { const c = cos(a); return p.mul(c).add(cross(axis, p).mul(sin(a))).add(axis.mul(dot(axis, p)).mul(c.oneMinus())); };
const far = (d: any, k = 0.011) => exp(d.mul(-k));

const RIPPLES = 8, STRIKES = 9, LINES = 24;
/** What a form's surface can be made of: its own look, or another effect's. */
export const COATS = ['its own', 'plasma', 'lava', 'stars', 'sparks', 'water light', 'aurora'] as const;
const WEARS: Record<string, number[]> = {
  plasma: [0, 2, 3, 5], truchet: [0, 1, 4, 3], 'hex pulse': [0, 1, 5, 2, 4], 'stained glass': [0, 5, 1, 6], 'fractal kaleidoscope': [0, 3, 1, 4, 6], 'bass mountains': [0, 2, 5, 4, 1], desert: [0, 2, 1, 5, 4, 6, 3],
};
export class Forms {
  /** Where the last bolts of lightning came down: which way round (radians), how far (m), its own number, how long ago (s). */
  strikes = uniformArray(Array.from({ length: STRIKES }, () => new THREE.Vector4(0, 250, 0, 99)));
  /** The last notes on each of 24 lines: how long ago the newest was (s), how hard, and the same for the one before. Lines 0-2 the kick, 3-4 the snare, 5-6 the hats, 7-11 the bass from low to high, 12-23 the tune by the name of the note. */
  runs = uniformArray(Array.from({ length: LINES }, () => new THREE.Vector4(99, 0, 99, 0)));
  private ran = 0;
  private struck = 0; private snares = 0; private lastStrike = -9;
  /** What each wears now. It changes its clothes only while nobody can see it. */
  private worn = new Map<string, { on: any; coat: any; at: number; out: boolean }>();
  /** Hold to one (for trying it out). */ onlyCoat: number | null = null;
  /** The beat's number, moving on quickly and then resting; the bar's number. */
  cog = uniform(0); bar = uniform(0);
  /** Where the last kicks landed on the wall round you (a direction), and how long ago. */
  ripples = uniformArray(Array.from({ length: RIPPLES }, () => new THREE.Vector4(0, 1, 0, 99)));
  private stormOn: any = null;
  private beat = 0; private ptr = 0; private next = 0; private last = -1e9;

  constructor(private S: Scene3) {}
  /** The colour of a surface: `own`, or what it wears. `p`: a place on it, where 1 is about the size of one feature. */
  coat(name: string, own: any, p: any, seed: any = float(0)) {
    const S = this.S, kind = this.worn.get(name)!.coat, t = S.t;
    return Fn(() => {
      const out = vec3(own).toVar(), q = vec3(p).toVar(), flat = q.xy.add(q.zx.mul(vec2(0.71, -0.53))).toVar(), h = S.hue.add(seed);
      If(kind.greaterThan(0.5), () => {
        If(kind.lessThan(1.5), () => {
          const f = sin(q.x.mul(1.7).add(sin(t.mul(0.5)).mul(2))).add(sin(q.y.mul(2.1).add(sin(t.mul(0.37)).mul(2.4)))).add(sin(q.z.add(q.x).mul(1.3).add(sin(t.mul(0.43)).mul(2)))).add(sin(length(q.sub(vec3(sin(t.mul(0.3)), cos(t.mul(0.26)), 0))).mul(2.3)));
          out.assign(S.paint(h.add(f.mul(0.16))));
        }).ElseIf(kind.lessThan(2.5), () => {
          const c = soft(flat.mul(0.11).add(seed)), crack = pow(c.b, 5), glow = S.band(20).x.mul(0.8).add(S.band(2).x.mul(0.5)).add(0.45);
          out.assign(vec3(0.07, 0.06, 0.075).mul(c.a.add(0.5)).add(vec3(3.2, 0.62, 0.1).mul(crack).mul(glow)).add(vec3(2.4, 1.8, 0.7).mul(pow(crack, 4)).mul(glow)));
        }).ElseIf(kind.lessThan(3.5), () => {
          // (By direction alone, so that they are as far off as real ones.)
          const d = normalize(positionWorld.sub(cameraPosition)), star = (k: number, big: number) => { const g = d.mul(k), i = floor(g), a = fract(sin(dot(i, vec3(12.99, 78.23, 37.72))).mul(43758.5)), o = vec3(a, fract(a.mul(57.3)), fract(a.mul(91.7))).mul(0.6).add(0.2); return smoothstep(big, big * 0.3, length(fract(g).sub(o))).mul(step(0.5, a)).mul(a.mul(2.2)); };
          const c = soft(d.xy.mul(0.9).add(d.zx.mul(0.6)));
          out.assign(vec3(star(38, 0.17)).mul(3).add(vec3(0.7, 0.85, 1).mul(star(19, 0.12)).mul(5)).add(S.paint(h.add(c.r.mul(0.4))).mul(c.g.mul(c.r)).mul(1.5)));
        }).ElseIf(kind.lessThan(4.5), () => {
          // Lightning that crawls: the thin line where two clouds are as thick as each other. It jumps on the snare.
          const c = soft(flat.mul(0.13).add(seed).add(vec2(sin(t.mul(0.21)), cos(t.mul(0.17))).mul(0.06))), e = soft(flat.mul(0.19).sub(vec2(cos(t.mul(0.19)), sin(t.mul(0.23))).mul(0.05)).add(0.4)), arc = exp(abs(c.r.sub(e.g)).mul(-34)), hit = S.band(21).x.mul(1.3).add(0.3);
          out.assign(vec3(0.02, 0.025, 0.05).add(mix(S.paint(h), vec3(0.75, 0.85, 1), 0.55).mul(arc).mul(hit).mul(4)).add(S.paint(h).mul(exp(abs(c.r.sub(e.g)).mul(-8))).mul(hit).mul(0.7)));
        }).ElseIf(kind.lessThan(5.5), () => {
          const net = (k: number) => { let f: any = float(0); for (let i = 0; i < 3; i++) f = f.add(sin(flat.x.mul(Math.cos(i * 2.1 + k) * 2.3).add(flat.y.mul(Math.sin(i * 2.1 + k) * 2.3)).add(sin(t.mul(0.5 + i * 0.13).add(i * 2 + k)).mul(0.9)).add(sin(q.z.mul(1.1).add(i))))); return abs(f).div(3).oneMinus(); }, a = net(1), b = net(2.3);
          out.assign(S.paint(h.add(0.5)).mul(0.13).add(S.paint(h.add(0.42)).add(0.25).mul(pow(a, 7).mul(0.5).add(pow(b, 7).mul(0.4)).add(pow(a.mul(b), 5).mul(1.3)))));
        }).Else(() => {
          const c = soft(vec2(q.x.add(q.z.mul(0.8)).mul(0.16).add(seed), sin(t.mul(0.07)).mul(0.25))), y = q.y.mul(0.35);
          out.assign(S.paint(h.add(y.mul(0.35)).add(c.g.mul(0.2))).mul(pow(c.r, 2).mul(1.9).add(0.08)));
        });
      });
      return out;
    })();
  }
  /** How much light the bolts throw on something that way round from you (in a vertex shader: `x`, `z` its place). */
  flare(x: any, z: any) { const d = normalize(vec2(x, z)); let f: any = float(0); for (let i = 0; i < STRIKES; i++) { const k = this.strikes.element(int(i)); f = f.add(exp(dot(d, vec2(sin(k.x), cos(k.x).negate())).sub(1).mul(26)).mul(exp(max(k.w, 0).mul(-5)))); } return f.min(1.5); }
  /** How brightly the last notes on a line (see `runs`) still ring. */
  rings(line: any, fade = 1.1) { const n = this.runs.element(int(line)), one = (a: any, v: any) => smoothstep(0, 0.07, a).mul(exp(a.mul(-fade))).mul(v); return one(n.x, n.y).add(one(n.z, n.w).mul(0.6)).min(1.3); }
  /** The last notes on a line running along something: how brightly they light it `along` metres from its root. `go`: metres a second. */
  climbs(along: any, line: any, go: number, tail: number) { const n = this.runs.element(int(line)), one = (a: any, v: any) => { const x = along.sub(a.mul(go)); return step(x, 0).mul(exp(x.mul(tail))).mul(v).mul(exp(a.mul(-0.5))); }; return one(n.x, n.y).add(one(n.z, n.w)); }
  /** Day or night: 1 in the song's fullest parts, 0 in its quietest. It takes some seconds to change. */
  day = uniform(0.5); /** Hold it (for trying it out). */ onlyDay: number | null = null;
  /** Each kick as a ring of light going out over the ground, from one of three places. */
  spread(x: any, z: any) { let f: any = float(0); [[-6, -13], [13, -5], [-5, 12]].forEach(([a, b], i) => { const n = this.runs.element(int(i)), d = length(vec2(x.sub(a), z.sub(b))), one = (age: any, v: any) => { const e = d.sub(age.mul(15)); return exp(e.mul(e).mul(-0.35)).mul(exp(age.mul(-1.5))).mul(v); }; f = f.add(one(n.x, n.y)).add(one(n.z, n.w)); }); return f.min(1.4); }
  /** The number of the coat it has on. */ wears(name: string) { return this.worn.get(name)!.coat; }
  /** Whether bolts are falling. */ storm = uniform(0);
  /** The fireworks that are up (fireworks.ts). */ shells = new Shells(); private showOn: any = null;

  make(f: Form, on: any) { if (WEARS[f.name]) this.worn.set(f.name, { on, coat: uniform(0), at: Math.floor(Math.random() * 5), out: true }); if (f.name === 'lightning') this.stormOn = on; if (f.name === 'fireworks') this.showOn = on; const made = f.make(this, this.S, on); for (const m of made) m.frustumCulled = false; return made; }

  update(s: number, dt: number, score: Score, frontier: number) {
    const B = score.beats, ev = score.events, R = this.ripples.array;
    if (s < this.last - 0.05 || s > this.last + 1) { this.beat = this.ptr = 0; for (const n of this.runs.array) n.set(99, 0, 99, 0); while (this.ptr < ev.length && ev[this.ptr].t < s) this.ptr++; for (const r of R) r.w = 99; }
    this.last = s;
    while (this.beat < B.length && B[this.beat].t <= s) this.beat++;
    const since = this.beat ? s - B[this.beat - 1].t : 0, k = Math.min(1, since / 0.22); this.cog.value = this.beat + k * k * (3 - 2 * k); this.bar.value = Math.floor(Math.max(0, this.beat - 1) / 4);
    for (const [name, w] of this.worn) { if (w.on.value > 0) w.out = false; else if (!w.out) { w.out = true; w.at++; } w.coat.value = this.onlyCoat ?? WEARS[name][w.at % WEARS[name].length]; }
    // (Where a bolt can light up the land, so can a firework, as long as there are no bolts.)
    const bolts = this.stormOn?.value ?? 0, show = this.showOn?.value ?? 0; this.storm.value = Math.max(bolts, show * 0.55);
    // (It looks two seconds ahead, so that the light is well on its way when the part begins.)
    // How full a part is goes by its place among the others (most of a song is often about as loud), and a breakdown is always dark.
    const P = score.sections, now = sectionAt(score, s + 2).section, less = now ? P.reduce((n, x, i) => n + (x.energy < now.energy - 0.005 ? (P[i + 1]?.t ?? score.track.durationSec) - x.t : 0), 0) / Math.max(1, score.track.durationSec) : 0.5, full = Math.max(0, Math.min(1, (less - 0.1) / 0.6)), want = this.onlyDay ?? (now?.label === 'breakdown' ? 0 : full * full * (3 - 2 * full)); this.day.value += (want - this.day.value) * (Math.abs(dt) > 1 || s < 0 ? 1 : 1 - Math.exp(-dt / 2.2));
    const K = this.strikes.array; for (const k of K) k.w += dt;
    this.shells.update(s, dt, score, frontier, this.S.floor, (a, size, ago) => { if (bolts < 0.01 && show > 0) K[this.struck++ % STRIKES].set(a, 250, 0, ago + 0.25 / Math.max(0.4, size)); });
    // A bolt takes a twentieth of a second to come down, so it starts that much before its snare. Three at a time, a third of the way round from each other, and never in a hurry.
    if (s < this.lastStrike) this.lastStrike = -9; if (this.snares > ev.length || (this.snares && ev[this.snares - 1].t > s + 1)) this.snares = 0;
    for (; this.snares < ev.length && bolts > 0 && ev[this.snares].t <= s + 0.05 && ev[this.snares].t < frontier; this.snares++) {
      const e = ev[this.snares]; if (e.kind !== 'snare' || e.t < s - 0.1 || e.t - this.lastStrike < 0.42) continue; this.lastStrike = e.t; const a = Math.random() * TAU;
      for (let i = 0; i < 3; i++) K[this.struck++ % STRIKES].set(a + (i + Math.random() * 0.6) * (TAU / 3), 235 + Math.random() * 75, Math.random() * 50, s + 0.05 - e.t);
    }
    for (const r of R) r.w += dt; for (const n of this.runs.array) { n.x += dt; n.z += dt; }
    for (; this.ptr < ev.length && ev[this.ptr].t <= s && ev[this.ptr].t < frontier; this.ptr++) {
      const e = ev[this.ptr], line = e.kind === 'kick' ? this.ran++ % 3 : e.kind === 'snare' ? 3 + (this.ran++ % 2) : e.kind === 'hat' ? 5 + (this.ran++ % 2) : e.pitch === null ? -1 : e.stem === 'bass' ? 7 + Math.max(0, Math.min(4, Math.round((e.pitch - 28) / 5))) : 12 + (Math.round(e.pitch) % 12);
      if (line >= 0) { const n = this.runs.array[line]; n.set(s - e.t, 0.5 + e.vel * 0.5, n.x, n.y); }
      if (e.kind === 'kick') for (let i = 0; i < 2; i++) {
      // (Two to a kick, on opposite sides: it never spreads from one point for the whole view.)
      const q = this.next++, y = chance(q * 3.1) * 1.3 - 0.35, a = q * 2.4 + chance(q) * 0.9 + i * 1.2, r = Math.sqrt(Math.max(0, 1 - y * y)); R[q % RIPPLES].set(Math.sin(a) * r, y, -Math.cos(a) * r, s - ev[this.ptr].t);
    }
    }
  }
}

// ------------------------------------------------------------------ plasma
const plasma: Form['make'] = (F, S, on) => {
  const A: number[] = [], STEP = 3.4, R = 35;
  for (let x = -10; x <= 10; x++) for (let y = -9; y <= 10; y++) for (let z = -10; z <= 10; z++) { const p = [x * STEP, y * STEP + 0.6, z * STEP], d = Math.hypot(...p); if (d > 7.5 && d < R) A.push(...p, chance(x * 7.1 + y * 31.7 + z * 3.3)); }
  const m = solid(), a = attribute('aA', 'vec4'), v = varyingProperty('float', 'vV'), lv = varyingProperty('float', 'vL'), n = varying(normalGeometry, 'vN');
  m.positionNode = Fn(() => {
    // Waves that stand where they are and only rise and sink: added up, a plasma that boils in place.
    const c = a.xyz, t = S.t; let f = float(0);
    [[0.17, 0.05, 0.02, 0.43], [-0.04, 0.21, 0.07, 0.37], [0.03, -0.06, 0.19, 0.31], [0.11, 0.1, -0.13, 0.53], [-0.15, 0.08, 0.12, 0.47], [0.09, -0.17, -0.08, 0.29]].forEach(([x, y, z, w], i) => { f = f.add(sin(dot(c, vec3(x, y, z)).add(i * 1.9)).mul(sin(t.mul(w).add(i * 2.3)).mul(0.75).add(0.35))); });
    const k = f.mul(0.24).add(0.5).clamp(0, 0.999).toVar(), l = S.band(floor(k.mul(13)).add(6)).x; v.assign(k); lv.assign(l);
    const big = smoothstep(0.42, 0.85, k).mul(0.5).add(0.035).mul(l.mul(0.3).add(S.band(20).x.mul(0.12)).add(0.85));
    return positionGeometry.mul(big.mul(STEP).mul(length(c).div(24).add(0.12).min(1))).mul(grown(on)).add(c).add(flown(a.w, on));
  })();
  const d = varying(length(a.xyz), 'vD');
  m.colorNode = shade(normalize(n), F.coat('plasma', S.paint(S.hue.add(v.mul(0.75))), normalize(n).mul(1.6).add(varying(a.w, 'vO').mul(20)), v.mul(0.3)), lv.mul(lv).mul(0.9).add(smoothstep(0.45, 0.9, v).mul(0.22)).add(0.05)).mul(far(d, 0.018)).mul(S.light);
  return [new THREE.Mesh(copies(new THREE.IcosahedronGeometry(1, 2), { aA: A }), m)];
};

// ------------------------------------------------------------------ truchet
const truchet: Form['make'] = (F, S, on) => {
  // In each cube three quarter-hoops join the middles of its six faces. Turn the cube a quarter and they still meet next door's.
  const C = 5, h = C / 2, arc = () => new THREE.TorusGeometry(h, 0.3, 7, 9, Math.PI / 2).rotateZ(Math.PI).translate(h, h, 0), M = (x: number[], y: number[], z: number[]) => new THREE.Matrix4().makeBasis(new THREE.Vector3(...x), new THREE.Vector3(...y), new THREE.Vector3(...z));
  // (And a collar on each face, which covers the joins and the loose ends.)
  const collar = (x: number, y: number, z: number) => new THREE.IcosahedronGeometry(0.42, 1).translate(x, y, z).setIndex(Array.from({ length: 240 }, (_, i) => i));
  const tile = mergeGeometries([...[h, -h].flatMap(k => [collar(k, 0, 0), collar(0, k, 0), collar(0, 0, k)]), arc(), arc().applyMatrix4(M([0, -1, 0], [0, 0, 1], [-1, 0, 0])), arc().applyMatrix4(M([0, 0, -1], [-1, 0, 0], [0, 1, 0]))]);
  const A: number[] = [], Q: number[] = [], T: number[] = [], q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), e = new THREE.Euler(); let i = 0;
  for (let x = -7; x <= 7; x++) for (let y = -4; y <= 7; y++) for (let z = -7; z <= 7; z++, i++) {
    const p = [x * C, y * C + 1, z * C], d = Math.hypot(...p); if (d < 11 || d > 37) continue;
    // (In tangles with clear air between them.)
    if (Math.sin(x * 0.83 + 1) * Math.sin(y * 0.94 + z * 0.3) + Math.sin(z * 0.77 + y * 0.45 + 2) * 0.8 < -0.15) continue;
    const r = (k: number) => Math.floor(chance(i * 1.3 + k) * 4) * (Math.PI / 2), ax = Math.floor(chance(i + 40) * 3);
    q.setFromEuler(e.set(r(1), 0, 0)).multiply(q2.setFromEuler(e.set(0, r(2), 0))).multiply(q2.setFromEuler(e.set(0, 0, r(3))));
    A.push(...p, chance(i + 9)); Q.push(q.x, q.y, q.z, q.w); T.push(ax === 0 ? 1 : 0, ax === 1 ? 1 : 0, ax === 2 ? 1 : 0, Math.floor(chance(i + 17) * 8));
  }
  const m = solid(), a = attribute('aA', 'vec4'), b = attribute('aQ', 'vec4'), ax = attribute('aT', 'vec4'), n = varyingProperty('vec3', 'vN');
  m.positionNode = Fn(() => {
    // Each has a beat in every eight that is its own.
    const x = F.cog.add(ax.w).div(8), turn = floor(x).add(fract(x).mul(8).min(1)).mul(Math.PI / 2), go = (p: any) => turnAbout(turnBy(p, b), ax.xyz, turn.mod(TAU));
    n.assign(go(normalGeometry)); return go(positionGeometry).mul(grown(on)).add(a.xyz).add(flown(a.w, on));
  })();
  const own = varying(a.w, 'vO'), lv = varying(S.band(floor(a.w.mul(20))).x, 'vL'), d = varying(length(a.xyz), 'vD'), along = varying(attribute('uv', 'vec2').x, 'vU');
  // A bead of light runs along each pipe and back.
  const where = sin(S.t.mul(own.mul(1.3).add(0.8)).add(own.mul(40))).mul(0.7).add(0.5), bead = exp(abs(along.sub(where)).mul(-11));
  const col = F.coat('truchet', S.paint(S.hue.add(sin(positionWorld.x.mul(0.11)).mul(0.2)).add(sin(positionWorld.y.mul(0.13).add(positionWorld.z.mul(0.09))).mul(0.25))), positionWorld.mul(0.8));
  m.colorNode = shade(normalize(n), col, lv.mul(lv).mul(0.55).add(bead.mul(lv.mul(1.5).add(0.2)))).mul(far(d, 0.02)).mul(S.light);
  return [new THREE.Mesh(copies(tile, { aA: A, aQ: Q, aT: T }), m)];
};

// ------------------------------------------------------------------ hex pulse
const honeycomb: Form['make'] = (F, S, on) => {
  const ico = new THREE.IcosahedronGeometry(1, 9).attributes.position, seen = new Map<string, THREE.Vector3>(); for (let i = 0; i < ico.count; i++) { const p = new THREE.Vector3().fromBufferAttribute(ico, i); seen.set(p.toArray().map(x => Math.round(x * 500)).join(), p); }
  const P = [...seen.values()], A: number[] = [], T: number[] = [], B: number[] = [];
  P.forEach((p, i) => {
    const near = P.map(q => ({ q, d: q.distanceTo(p) })).sort((u, v) => u.d - v.d).slice(1, 7), ang = near.slice(0, 5).reduce((u, v) => u + v.d, 0) / 5, t = near[0].q.clone().addScaledVector(p, -near[0].q.dot(p)).normalize();
    // (Now close, now far: a cave, not a ball. And some left out, to see the sky through.)
    const r = 27 + 9 * Math.sin(p.x * 3.1 + 1) * Math.sin(p.z * 2.7) + 6 * Math.sin(p.y * 5 + p.x * 2) + chance(i) * 3; if (chance(i * 5.3) < 0.13) return;
    A.push(p.x, p.y, p.z, ang); T.push(t.x, t.y, t.z, chance(i + 3)); B.push(r, Math.floor(chance(i + 8) * 20), chance(i + 12), 0);
  });
  const m = solid(), a = attribute('aA', 'vec4'), t = attribute('aT', 'vec4'), b = attribute('aB', 'vec4'), n = varyingProperty('vec3', 'vN'), lit = varyingProperty('float', 'vW');
  m.positionNode = Fn(() => {
    const g = float(0).toVar(); for (let i = 0; i < RIPPLES; i++) { const r = F.ripples.element(int(i)), away = length(a.xyz.sub(r.xyz)).sub(r.w.mul(0.95)); g.addAssign(exp(away.mul(away).mul(-42)).mul(exp(r.w.mul(-1.7)))); }
    lit.assign(g); const l = S.band(b.y).x, k = positionGeometry.y.add(0.5), r = b.x.sub(g.mul(3.4)).sub(l.mul(l).mul(2.2)).add(k.mul(9)), X = t.xyz, Z = cross(X, a.xyz), side = a.w.mul(0.577 * 0.93).mul(grown(on));
    n.assign(X.mul(normalGeometry.x).add(a.xyz.mul(normalGeometry.y)).add(Z.mul(normalGeometry.z)));
    return a.xyz.add(X.mul(positionGeometry.x).add(Z.mul(positionGeometry.z)).mul(side)).mul(r).add(flown(t.w, on));
  })();
  const lv = varying(S.band(b.y).x, 'vL'), own = varying(t.w, 'vO'), d = varying(b.x, 'vD'), q = abs(positionGeometry.xz), e = max(q.x, q.x.mul(0.5).add(q.y.mul(0.866))).div(0.866).clamp(0, 1), face = step(normalGeometry.y, -0.5), deep = positionGeometry.y.add(0.5).clamp(0, 1); // (clamped: along a thin edge the card guesses past the end)
  const col = F.coat('hex pulse', S.paint(S.hue.add(own.mul(0.12)).add(d.mul(0.012))), positionWorld.mul(0.26)), hot = S.paint(S.hue.add(0.45).add(own.mul(0.1)));
  const rim = smoothstep(0.8, 0.9, e), lid = smoothstep(0.78, 0.7, e), inner = col.mul(lv.mul(lv).mul(0.9).add(0.09)).mul(e.mul(-0.5).add(1)).mul(lid).add(hot.mul(rim).mul(lit.mul(1.5).add(0.1)));
  // (The sides glow deep in the cracks, where a ripple has pushed a cell forward.)
  const wall = mix(hot, col, deep).mul(exp(deep.mul(-3))).mul(lit.mul(0.22).add(lv.mul(0.1)).add(0.03));
  m.colorNode = mix(wall, inner.add(shade(normalize(n), col, float(0)).mul(0.45)), face).mul(far(d, 0.014)).mul(S.light);
  return [new THREE.Mesh(copies(new THREE.CylinderGeometry(1, 1, 1, 6, 1), { aA: A, aT: T, aB: B }), m)];
};

// ------------------------------------------------------------------ stained glass
const glass: Form['make'] = (F, S, on) => {
  const pos: number[] = [], C: number[] = [], E: number[] = [], U: number[] = [];
  // Far panes first, so that each is laid over what is behind it. (All are about as big as each other, so the far ones look small: that is how you tell how far they are.)
  for (const [layer, r0, r1, N, keep] of [[0, 190, 260, 950, 0.85], [1, 95, 130, 460, 0.42], [2, 48, 66, 230, 0.2], [3, 26, 34, 130, 0.09]]) {
    const P = Array.from({ length: N }, (_, i) => { const y = 1 - (2 * (i + 0.5)) / N, a = i * 2.39996 + layer, r = Math.sqrt(1 - y * y), j = (k: number) => (chance(i * 3 + k + layer * 50) - 0.5) * 0.22; return new THREE.Vector3(Math.cos(a) * r + j(1), y + j(2), Math.sin(a) * r + j(3)).normalize(); });
    P.forEach((p, i) => {
      const own = chance(i + 77 * layer + 5); if (own > keep || (layer > 1 && p.y < -0.1)) return;
      const X = new THREE.Vector3(0, 1, 0).cross(p).normalize(), Y = p.clone().cross(X), d = r0 + (r1 - r0) * chance(i + 31 * layer);
      // The part of the sky nearer to this point than to any other, as a polygon on its own flat pane.
      let poly = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(q => q.map(x => x * 0.7));
      for (const q of P) { if (q === p || q.dot(p) < 0.2) continue; const w = p.clone().sub(q), k = w.dot(p), kx = w.dot(X), ky = w.dot(Y), side = (u: number[]) => k + u[0] * kx + u[1] * ky, out: number[][] = [];
        poly.forEach((u, j) => { const v = poly[(j + 1) % poly.length], a = side(u), b = side(v); if (a >= 0) out.push(u); if (a * b < 0) { const f = a / (a - b); out.push([u[0] + (v[0] - u[0]) * f, u[1] + (v[1] - u[1]) * f]); } }); poly = out; }
      if (poly.length < 3) return;
      const mid = poly.reduce((u, v) => [u[0] + v[0] / poly.length, u[1] + v[1] / poly.length], [0, 0]), c = p.clone().addScaledVector(X, mid[0]).addScaledVector(Y, mid[1]).multiplyScalar(d), band = Math.floor(chance(i * 2.3 + layer) * 20);
      const put = (u: number[], edge: number) => { const x = (u[0] - mid[0]) * 0.97, y = (u[1] - mid[1]) * 0.97, v = X.clone().multiplyScalar(x * d).addScaledVector(Y, y * d); pos.push(v.x, v.y, v.z); C.push(c.x, c.y, c.z, own); E.push(edge, band, chance(i * 7.7 + layer), d); U.push(x, y); };
      poly.forEach((u, j) => { const v = poly[(j + 1) % poly.length]; put(mid, 1); put(u, 0); put(v, 0); });
    });
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aC', new THREE.Float32BufferAttribute(C, 4)); g.setAttribute('aE', new THREE.Float32BufferAttribute(E, 4)); g.setAttribute('aU', new THREE.Float32BufferAttribute(U, 2));
  const m = veiled(), c = attribute('aC', 'vec4'), e = attribute('aE', 'vec4'), n = varyingProperty('vec3', 'vN');
  m.positionNode = Fn(() => {
    // Each hangs a little askew and sways by itself, like a thing on a thread.
    const own = e.z, axis = normalize(vec3(sin(own.mul(40)), 1.2, cos(own.mul(40)))), a = sin(S.t.mul(own.mul(0.35).add(0.25)).add(own.mul(30))).mul(0.16).add(own.sub(0.5).mul(0.3));
    n.assign(turnAbout(normalize(c.xyz).negate(), axis, a)); return turnAbout(positionGeometry, axis, a).mul(grown(on)).add(c.xyz).add(flown(own, on));
  })();
  const v = varying(e, 'vE'), q = varying(attribute('aU', 'vec2'), 'vU'), lv = varying(S.band(e.y).x, 'vL');
  m.fragmentNode = Fn(() => {
    const N = normalize(n), eye = normalize(cameraPosition.sub(positionWorld)), aa = fwidth(v.x), lead = smoothstep(float(0.075).add(aa), 0.06, v.x), grain = soft(q.mul(1.9).add(v.z)), streak = grain.r.mul(0.7).add(grain.b.mul(0.5));
    const col = F.coat('stained glass', S.paint(S.hue.add(v.z.mul(0.9)).add(grain.g.mul(0.09))), vec3(q.mul(9), v.z.mul(30)), v.z.mul(0.9)), hot = lv.mul(lv), lamp = exp(length(q.sub(vec2(v.z.sub(0.5).mul(0.2), 0.04))).mul(-5));
    const shine = pow(abs(dot(N, normalize(eye.add(LAMP)))), 60).mul(0.5).add(pow(abs(dot(N, eye)).oneMinus(), 3).mul(0.3)), pane = col.mul(streak.mul(hot.mul(1.6).add(0.3)).add(lamp.mul(hot).mul(1.3)).add(lamp.mul(0.12)).add(S.band(22).x.mul(step(0.75, v.z)).mul(0.5))).add(shine.mul(0.35));
    const leads = col.mul(0.06).add(shine.mul(0.5)), k = S.light.mul(far(v.w, 0.0034)).mul(grown(on)), hide = mix(float(0.42), float(1), lead).mul(grown(on));
    return vec4(mix(pane, leads, lead).mul(k), hide);
  })();
  const x = new THREE.Mesh(g, m); x.renderOrder = -2; return [x];
};

// ------------------------------------------------------------------ kaleidoscope
const mirrors: Form['make'] = (F, S, on) => {
  // The forty-eight ways of turning a cube over on to itself: every sign, and every order of x, y and z.
  const ways: number[][] = []; for (const [i, j, k] of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]) for (let s = 0; s < 8; s++) { const M = new Array(9).fill(0); M[i] = s & 1 ? -1 : 1; M[3 + j] = s & 2 ? -1 : 1; M[6 + k] = s & 4 ? -1 : 1; ways.push(M); }
  const shapes: [THREE.BufferGeometry, number][] = [[new THREE.OctahedronGeometry(1, 0).scale(0.34, 1.5, 0.34), 16], [new THREE.TorusGeometry(0.7, 0.13, 6, 6), 9], [new THREE.TetrahedronGeometry(0.85, 0), 14], [new THREE.CylinderGeometry(0.06, 0.06, 2.6, 5), 6]];
  let n0 = 0;
  return shapes.map(([shape, N], kind) => {
    const A: number[] = [], B: number[] = [], X: number[] = [], Y: number[] = [], Z: number[] = [];
    for (let i = 0; i < N; i++, n0++) {
      // One wedge's worth, x over y over z; the mirrors do the rest.
      const p = [chance(n0 * 1.7), chance(n0 * 2.9 + 1), chance(n0 * 3.7 + 2)].sort((u, v) => v - u), l = Math.hypot(...p), d = 9.5 * Math.pow(4.6, chance(n0 + 60));
      for (const M of ways) { A.push((p[0] / l) * d, (p[1] / l) * d, (p[2] / l) * d, d); B.push(chance(n0 + 11), chance(n0 + 23), Math.floor(chance(n0 + 31) * 20), chance(X.length * 0.37)); X.push(...M.slice(0, 3), 0); Y.push(...M.slice(3, 6), 0); Z.push(...M.slice(6, 9), 0); }
    }
    const m = solid(THREE.DoubleSide), a = attribute('aA', 'vec4'), b = attribute('aB', 'vec4'), n = varyingProperty('vec3', 'vN');
    m.positionNode = Fn(() => {
      const t = S.t, w = b.x.mul(TAU), l = S.band(b.z).x, axis = normalize(vec3(sin(w), cos(w.mul(3)), cos(w))), turn = t.mul(b.y.mul(0.5).add(0.2)).add(w), over = (p: any) => { const q = turnAbout(p, axis, turn); return vec3(dot(attribute('aX', 'vec4').xyz, q), dot(attribute('aY', 'vec4').xyz, q), dot(attribute('aZ', 'vec4').xyz, q)); };
      const c = a.xyz.add(vec3(sin(t.mul(0.23).add(w)), sin(t.mul(0.19).add(w.mul(2))), sin(t.mul(0.27).add(w.mul(3)))).mul(a.w.mul(0.13))), size = pow(a.w, 0.9).mul(0.105).mul(b.y.mul(0.8).add(0.6)).mul(l.mul(0.55).add(0.9));
      const at = vec3(dot(attribute('aX', 'vec4').xyz, c), dot(attribute('aY', 'vec4').xyz, c), dot(attribute('aZ', 'vec4').xyz, c));
      n.assign(over(normalGeometry)); return over(positionGeometry).mul(size).mul(grown(on)).add(at).add(flown(b.w, on));
    })();
    const own = varying(b.x, 'vO'), lv = varying(S.band(b.z).x, 'vL'), d = varying(a.w, 'vD'), N3 = normalize(n), eye = normalize(cameraPosition.sub(positionWorld));
    // (Cut glass: its colour goes by the angle you see each face at.)
    const col = F.coat('fractal kaleidoscope', S.paint(S.hue.add(own.mul(0.35)).add(abs(dot(N3, eye)).mul(0.4))), positionGeometry.mul(2.2).add(own.mul(9)), own.mul(0.35));
    m.colorNode = shade(N3, col, lv.mul(lv).mul(0.9).add(0.07)).mul(far(d, 0.013)).mul(S.light);
    return new THREE.Mesh(copies(shape, { aA: A, aB: B, aX: X, aY: Y, aZ: Z }), m);
  });
};

// ------------------------------------------------------------------ LED wall, and the Kefrens bars
const lights: Form['make'] = (F, S, on) => {
  const N = 10, A: number[] = [], P: number[] = [], B: number[] = [], CUBES = [[0.55, 17, 4.2, 0.9], [-0.75, 25, 6.5, 2], [1.75, 20, 5, 1.2], [-2, 18, 4.4, 4], [2.9, 27, 7, 1.5], [0.02, 46, 9.5, 8]];
  CUBES.forEach(([yaw, d, half, lift], c) => { for (let i = 0; i < N * N * N; i++) { const q = [i % N, Math.floor(i / N) % N, Math.floor(i / N / N)].map(x => (2 * x + 1) / N - 1); A.push(...q, c); P.push(Math.sin(yaw) * d, S.floor + half + lift, -Math.cos(yaw) * d, half); B.push(chance(i * 1.1 + c), yaw, 0, 0); } });
  const m = solid(), a = attribute('aA', 'vec4'), p = attribute('aP', 'vec4'), b = attribute('aB', 'vec4'), v = varyingProperty('float', 'vV'), h = varyingProperty('float', 'vH');
  m.positionNode = Fn(() => {
    const q = a.xyz, t = S.t, r = length(q), which = F.bar.add(a.w.mul(2)).mod(6), near = (x: any, k: number) => smoothstep(k, k * 0.4, abs(x)), pat = float(0).toVar(), tone = float(0).toVar(), beat = fract(F.cog.mul(0.5)).mul(2), kick = S.band(20).x, sn = S.band(21).x;
    const col = floor(q.x.mul(0.5).add(0.5).mul(5)).mul(4).add(floor(q.z.mul(0.5).add(0.5).mul(3.99))), s2 = sin(t.mul(1.1)).mul(0.5), ang = q.y.mul(3.2).add(t.mul(1.3));
    pat.assign(select(which.lessThan(0.5), near(r.sub(kick.mul(0.95).add(0.25)), 0.26),                                                              // a ball that the kick blows up
      select(which.lessThan(1.5), smoothstep(0.08, -0.08, q.y.sub(S.band(col).x.mul(2.1).sub(1.02))),                                                 // twenty towers, one to a band
        select(which.lessThan(2.5), near(q.y.sub(sin(q.x.mul(3).add(s2.mul(4))).mul(cos(q.z.mul(3).sub(s2.mul(3)))).mul(0.62)), 0.22),              // a rolling sheet
          select(which.lessThan(3.5), step(0.5, fract(floor(q.x.add(1).mul(2)).add(floor(q.y.add(1).mul(2))).add(floor(q.z.add(1).mul(2))).add(floor(F.cog)).mul(0.5))).mul(kick.mul(0.7).add(0.3)), // blocks by turns
            select(which.lessThan(4.5), max(near(length(q.xz.sub(vec2(cos(ang), sin(ang)).mul(0.62))), 0.34), near(length(q.xz.add(vec2(cos(ang), sin(ang)).mul(0.62))), 0.34)),              // two strands round each other
              step(0.82, hash(instanceIndex.add(uint(floor(F.cog)).mul(uint(977))))).mul(sn.mul(0.6).add(0.4))))))));                                    // sparks, a new set every beat
    v.assign(pat.clamp(0, 1)); h.assign(q.y.mul(0.16).add(r.mul(0.14)).add(a.w.mul(0.13)).add(which.mul(0.21)));
    const turn = b.y.add(sin(t.mul(0.13).add(a.w)).mul(0.5)), o = q.mul(p.w), w = vec3(o.x.mul(cos(turn)).sub(o.z.mul(sin(turn))), o.y, o.x.mul(sin(turn)).add(o.z.mul(cos(turn))));
    return positionGeometry.mul(p.w.mul(v.mul(0.045).add(0.016))).mul(grown(on)).add(w).add(p.xyz).add(flown(b.x, on));
  })();
  m.colorNode = S.paint(S.hue.add(h)).mul(v.mul(v).mul(0.95).add(0.07)).add(v.mul(v).mul(0.12)).mul(S.light);
  const cubes = new THREE.Mesh(copies(new THREE.OctahedronGeometry(1, 1), { aA: A, aP: P, aB: B }), m);

  // One shaded bar drawn again and again, each a little to one side of the last: on the Amiga down the screen, here up into the air.
  const BARS = 110, K: number[] = [], L: number[] = [];
  [[-0.2, 21, 13], [1.15, 30, 20], [-1.35, 17, 11], [2.35, 19, 12], [-2.6, 34, 24], [0.85, 44, 30], [-0.45, 38, 27], [1.8, 36, 22]].forEach(([yaw, d, tall], c) => { for (let i = 0; i < BARS; i++) { K.push(Math.sin(yaw) * d, -Math.cos(yaw) * d, tall, yaw); L.push(i / BARS, c, chance(c * 9.7 + 2), chance(i + c * 200)); } });
  const k = solid(), ka = attribute('aA', 'vec4'), kb = attribute('aB', 'vec4');
  k.positionNode = Fn(() => {
    const y = kb.x, t = S.t, c = cos(ka.w), s = sin(ka.w), wide = ka.z.mul(0.15), lean = S.band(kb.y.add(8)).x.mul(0.5).add(0.7), at = vec2(sin(y.mul(5.1).add(t.mul(0.9)).add(kb.z.mul(9))).mul(0.16).add(sin(y.mul(11).sub(t.mul(1.3))).mul(0.06)), cos(y.mul(4.3).sub(t.mul(0.7)).add(kb.z.mul(5))).mul(0.16)).mul(ka.z).mul(lean).mul(y.mul(0.8).add(0.2));
    const q = positionGeometry.mul(vec3(wide, ka.z.mul(1.02 / BARS), wide.mul(0.4))).mul(grown(on)), w = q.add(vec3(at.x, 0, at.y)), turn = (x: any) => vec3(x.x.mul(c).sub(x.z.mul(s)), x.y, x.x.mul(s).add(x.z.mul(c)));
    return turn(w).add(vec3(ka.x, y.mul(ka.z).add(S.floor + 0.1), ka.y)).add(flown(kb.w, on));
  })();
  const across = varying(positionGeometry.x, 'vX'), y = varying(kb.x, 'vY'), which = varying(kb.y, 'vC'), lv = varying(S.band(floor(kb.x.mul(13)).add(6)).x, 'vL'), tube = cos(across.mul(Math.PI / 2)), col = S.paint(S.hue.add(which.mul(0.2)).add(across.mul(0.13)));
  k.colorNode = col.mul(tube.mul(lv.mul(0.9).add(0.32)).add(0.05)).add(pow(tube, 14).mul(lv.mul(0.5).add(0.22))).mul(smoothstep(1, 0.9, y)).mul(S.light);
  return [cubes, new THREE.Mesh(copies(new THREE.BoxGeometry(2, 1, 2, 6, 1, 1), { aA: K, aB: L }), k)];
};

// ------------------------------------------------------------------ circuits
const circuits: Form['make'] = (F, S, on) => {
  const Y = S.floor, rnd = (() => { let k = 7; return () => chance(k++ * 1.37); })(), full = new Set<string>(), key = (x: number, z: number) => `${Math.floor(x / 0.9)},${Math.floor(z / 0.9)}`, box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  // Chips first, each on its own ground; then the tracks, which keep clear of them and of each other.
  const chips: { x: number; z: number; w: number; d: number; h: number; line: number }[] = [];
  for (let i = 0; i < 900 && chips.length < 46; i++) {
    const a = rnd() * TAU, q = 8 + 105 * Math.pow(rnd(), 1.3), big = 2.2 + q * 0.055, x = Math.sin(a) * q, z = -Math.cos(a) * q, w = big * (1 + rnd()), d = big * (1 + rnd()), h = 0.7 + q * 0.02 + (rnd() < 0.3 ? q * 0.09 : 0);
    if (Math.hypot(x, z) - Math.max(w, d) * 0.7 < 5 || chips.some(c => Math.abs(c.x - x) < (c.w + w) / 2 + 3 && Math.abs(c.z - z) < (c.d + d) / 2 + 3)) continue;
    chips.push({ x, z, w, d, h, line: chips.length % LINES }); for (let u = -w / 2 - 0.5; u <= w / 2 + 0.5; u += 0.8) for (let v = -d / 2 - 0.5; v <= d / 2 + 0.5; v += 0.8) full.add(key(x + u, z + v));
  }
  const P: number[] = [], K: number[] = [], N: number[] = [], pads: number[] = [], padK: number[] = [], DIR = Array.from({ length: 8 }, (_, i) => [Math.round(Math.sin(i * TAU / 8)), -Math.round(Math.cos(i * TAU / 8))].map((c, _, v) => c / Math.hypot(v[0], v[1])));
  for (let n = 0, buses = 0; n < 16000 && buses < 420; n++) {
    // A bundle of tracks side by side: out of a chip or from anywhere, straight, a bend of 45 degrees, straight again.
    const c = n < 3000 ? chips[n % chips.length] : null, a = rnd() * TAU, q = 2.2 + 114 * Math.pow(rnd(), 1.5); let way = Math.floor(rnd() * (c ? 4 : 8)) * (c ? 2 : 1);
    let x = c ? c.x + DIR[way][0] * (c.w / 2 + 0.6) + DIR[way][1] * (rnd() - 0.5) * c.w * 0.5 : Math.sin(a) * q, z = c ? c.z + DIR[way][1] * (c.d / 2 + 0.6) + DIR[way][0] * (rnd() - 0.5) * c.d * 0.5 : -Math.cos(a) * q;
    const many = 1 + Math.floor(rnd() * 6), gap = 0.34 + Math.hypot(x, z) * 0.011, pts = [[x, z]], ways: number[] = [], legs = n < 6000 ? 2 + Math.floor(rnd() * 4) : 1 + Math.floor(rnd() * 2);
    for (let i = 0; i < legs; i++) { const l = (3 + rnd() * 11) * (0.7 + Math.hypot(x, z) * 0.018); x += DIR[way][0] * l; z += DIR[way][1] * l; pts.push([x, z]); ways.push(way); way = (way + (rnd() < 0.5 ? 1 : 7)) % 8; }
    const half = (many * gap) / 2 + 0.3, cells = new Set<string>(); let ok = true;
    pts.slice(1).forEach((b, i) => { const p = pts[i], l = Math.hypot(b[0] - p[0], b[1] - p[1]), D = DIR[ways[i]]; for (let u = 0; u <= l && ok; u += 0.7) for (let v = -half; v <= half; v += 0.7) { const X = p[0] + D[0] * u - D[1] * v, Z = p[1] + D[1] * u + D[0] * v, k = key(X, Z); if (full.has(k) || Math.hypot(X, Z) < 1.6 || Math.hypot(X, Z) > 150) { ok = false; break; } cells.add(k); } });
    if (!ok) continue; buses++; for (const k of cells) full.add(k);
    const base = Math.floor(rnd() * LINES);
    for (let t = 0; t < many; t++) {
      const o = (t - (many - 1) / 2) * gap, line = (base + t) % LINES, side = pts.map((p, i) => { const A = DIR[ways[Math.max(0, i - 1)]], B = DIR[ways[Math.min(ways.length - 1, i)]], m = [-(A[1] + B[1]), A[0] + B[0]], l = Math.hypot(m[0], m[1]), cosine = (m[0] * -A[1] + m[1] * A[0]) / l; return { p, m: [m[0] / l / cosine, m[1] / l / cosine] }; });
      let along = 0; const at = (i: number, e: number) => { const { p, m } = side[i], w = 0.055 + Math.hypot(p[0], p[1]) * 0.0021; return [p[0] + m[0] * (o + e * w), p[1] + m[1] * (o + e * w)]; };
      const total = pts.slice(1).reduce((u, b, i) => u + Math.hypot(b[0] - pts[i][0], b[1] - pts[i][1]), 0);
      for (let i = 0; i < pts.length - 1; i++) { const l = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]); for (const [j, e] of [[0, -1], [0, 1], [1, 1], [0, -1], [1, 1], [1, -1]]) { const v = at(i + j, e); P.push(v[0], Y + 0.02, v[1]); K.push(along + j * l, line, total, chance(n * 3.3)); } along += l; }
      for (const [i, far_] of [[0, 0], [pts.length - 1, total]]) { const v = at(i, 0); pads.push(v[0], Y + 0.03, v[1], 0.13 + Math.hypot(v[0], v[1]) * 0.0042); padK.push(far_, line, total, 0); }
    }
  }
  const go = 24, LEFT = (along: any, line: any) => { const n = F.runs.element(int(line)), one = (age: any, v: any) => { const x = along.sub(age.mul(go)); return step(x, 0).mul(exp(x.mul(0.085))).mul(v).mul(exp(age.mul(-0.45))); }; return one(n.x, n.y).add(one(n.z, n.w)); };
  const tint = (line: any) => S.paint(S.hue.add(select(line.lessThan(6.5), float(0.5), select(line.lessThan(11.5), float(0.12), float(0.25)))).add(line.mul(0.021)));
  // The board: dark lacquer, with the fine copper under it just showing. (It goes and comes a square at a time.)
  const b = solid(), w = positionWorld, d = length(w.xz), q = w.xz.div(1.8), cell = floor(q), h = hash(cell.x.mul(157).add(cell.y.mul(311)).add(90000)), f = fract(q), aa = fwidth(q.x).add(fwidth(q.y)), line = (x: any) => smoothstep(aa.add(0.02), 0.01, abs(x.sub(0.5))), under = mix(line(f.x), line(f.y), step(0.5, h)).mul(smoothstep(0.7, 0.1, aa)), eye = normalize(cameraPosition.sub(w)), sheen = pow(eye.y.max(0).oneMinus(), 5);
  b.colorNode = Fn(() => { Discard(on.lessThan(h.mul(0.8).add(0.02))); const c = S.paint(S.hue.add(0.42)); return c.mul(0.02).add(vec3(0.004, 0.008, 0.008)).add(c.mul(under).mul(0.03)).add(S.paint(S.hue.add(0.2)).mul(sheen).mul(0.05)).add(S.paint(S.hue.add(0.5)).mul(S.band(20).x).mul(exp(d.mul(-0.09))).mul(0.03)).mul(S.light); })();
  const board = new THREE.Mesh(new THREE.CircleGeometry(430, 64).rotateX(-Math.PI / 2).translate(0, Y, 0), b);
  // The tracks.
  const tg = new THREE.BufferGeometry(); tg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); tg.setAttribute('aK', new THREE.Float32BufferAttribute(K, 4));
  const t = solid(THREE.DoubleSide), k = attribute('aK', 'vec4'), v = varying(k, 'vK'), lineOf = floor(v.y.add(0.5)), run = LEFT(v.x, lineOf), dist = length(positionWorld.xz), c = tint(lineOf);
  t.polygonOffset = true; t.polygonOffsetFactor = -2; t.polygonOffsetUnits = -2;
  t.colorNode = Fn(() => { Discard(on.lessThan(v.w.mul(0.6).add(0.3))); return c.mul(run.mul(2.6).add(0.2)).add(run.mul(run).mul(0.5)).mul(exp(dist.mul(-0.007))).mul(S.light); })();
  // A ring of solder at each end, which lights as the note leaves and again as it gets there.
  const o = solid(THREE.DoubleSide), oa = attribute('aA', 'vec4'), ob = attribute('aB', 'vec4'), oline = varying(ob.y, 'vL'), hit = varying(LEFT(ob.x, ob.y), 'vH'), od = varying(length(oa.xz), 'vD');
  o.polygonOffset = true; o.polygonOffsetFactor = -3; o.polygonOffsetUnits = -3;
  o.positionNode = positionGeometry.mul(oa.w).mul(hit.mul(0.35).add(1)).mul(grown(on)).add(oa.xyz); o.colorNode = tint(floor(oline.add(0.5))).mul(hit.mul(2.6).add(0.32)).add(hit.mul(0.5)).mul(exp(od.mul(-0.007))).mul(S.light);
  // Chips, and their legs.
  const A: number[] = [], B: number[] = [], LA: number[] = [], LB: number[] = [];
  chips.forEach((c, i) => {
    A.push(c.x, c.z, c.w, c.d); B.push(c.h, c.line, chance(i + 3), chance(i + 70)); const pitch = 0.5 + Math.hypot(c.x, c.z) * 0.012;
    for (const s of [-1, 1]) { for (let u = -c.w / 2 + pitch / 2; u < c.w / 2; u += pitch) { LA.push(c.x + u, c.z + s * (c.d / 2 + 0.12), pitch * 0.45, 0.55); LB.push(c.h * 0.4, c.line, chance(i + 3), 0); } for (let u = -c.d / 2 + pitch / 2; u < c.d / 2; u += pitch) { LA.push(c.x + s * (c.w / 2 + 0.12), c.z + u, 0.55, pitch * 0.45); LB.push(c.h * 0.4, c.line, chance(i + 3), 0); } }
  });
  const block = (data: number[], data2: number[], light: (n: any, e: any, q: any) => any) => {
    const m = solid(), a = attribute('aA', 'vec4'), e = attribute('aB', 'vec4'), up = smoothstep(0, 0.9, on);
    m.positionNode = vec3(positionGeometry.x.mul(a.z), positionGeometry.y.mul(e.x), positionGeometry.z.mul(a.w)).mul(up).add(vec3(a.x, Y, a.y)).add(flown(e.z, on)); m.colorNode = light(varying(normalGeometry, 'vN'), varying(e, 'vE'), varying(vec4(positionGeometry, length(a.xy)), 'vQ')).mul(S.light);
    return new THREE.Mesh(copies(box, { aA: data, aB: data2 }), m);
  };
  const chip = block(A, B, (n, e, q) => {
    // On its lid, sixteen columns of lamps: what its instrument has been playing. Round its edge, a line that lights with its own note.
    const lid = step(0.5, n.y), u = q.xz.add(0.5), edge = max(abs(q.x), abs(q.z)).mul(2), note = F.runs.element(int(floor(e.y.add(0.5)))), lit = exp(note.x.mul(-4)).mul(note.y), g = u.sub(0.5).mul(1.45).add(0.5), i = floor(g.x.mul(16)), j = floor(g.y.mul(8)), inside = step(0, min(min(g.x, g.y), min(g.x.oneMinus(), g.y.oneMinus()))), dot_ = smoothstep(0.42, 0.3, max(abs(fract(g.x.mul(16)).sub(0.5)), abs(fract(g.y.mul(8)).sub(0.5))));
    const lamp = step(j.add(0.5).div(8), S.band(i.add(floor(e.w.mul(5))).mod(20)).x).mul(dot_).mul(inside), c = tint(floor(e.y.add(0.5))), rim = smoothstep(0.9, 0.93, edge).mul(smoothstep(0.99, 0.96, edge)).mul(lid), side = lid.oneMinus().mul(smoothstep(0.1, 0.04, abs(q.y.sub(0.5)))), sky = dot(n, LAMP).mul(0.5).add(0.5);
    return vec3(0.03, 0.032, 0.042).mul(sky).add(c.mul(rim.add(side)).mul(lit.mul(1.9).add(0.2))).add(S.paint(S.hue.add(i.mul(0.02)).add(0.25)).mul(lamp).mul(lid).mul(1.1)).mul(exp(q.w.mul(-0.006)));
  });
  const legs = block(LA, LB, (n, e, q) => { const sky = dot(n, LAMP).mul(0.5).add(0.5), note = F.runs.element(int(floor(e.y.add(0.5)))); return mix(vec3(0.2, 0.2, 0.22), S.paint(S.hue.add(0.2)), 0.3).mul(sky.mul(sky)).mul(0.5).add(tint(floor(e.y.add(0.5))).mul(exp(note.x.mul(-6))).mul(note.y).mul(0.5)).mul(exp(q.w.mul(-0.006))); });
  // Capacitors: cans that stand about in clumps, with bands of light as high as their note is loud.
  const C: number[] = [], D: number[] = []; for (let i = 0; i < 2200 && C.length < 4 * 110; i++) { const a = rnd() * TAU, q = 10 + 120 * Math.pow(rnd(), 1.1), x = Math.sin(a) * q, z = -Math.cos(a) * q, r = 0.45 + q * 0.012, cells: string[] = []; for (let u = -r; u <= r; u += 0.6) for (let v = -r; v <= r; v += 0.6) cells.push(key(x + u, z + v)); if (cells.some(k => full.has(k))) continue; for (const k of cells) full.add(k); C.push(x, z, r, 0); D.push(r * (2.5 + rnd() * 4.5), (i * 7) % 20, chance(i + 5), chance(i + 9)); }
  const can = solid(), ca = attribute('aA', 'vec4'), cb = attribute('aB', 'vec4'), cn = varying(normalGeometry, 'vN'), cy = varying(positionGeometry.y, 'vY'), ce = varying(cb, 'vE'), cl = varying(S.band(cb.y).x, 'vL'), cd = varying(length(ca.xy), 'vD');
  can.positionNode = vec3(positionGeometry.x.mul(ca.z), positionGeometry.y.mul(cb.x), positionGeometry.z.mul(ca.z)).mul(smoothstep(0, 0.9, on)).add(vec3(ca.x, Y, ca.y)).add(flown(cb.z, on));
  const rung = cy.mul(9), bar = smoothstep(0.34, 0.26, abs(fract(rung).sub(0.5))).mul(step(cn.y, 0.5)), lit = step(floor(rung).add(0.5).div(9), cl), face = dot(cn, LAMP).mul(0.5).add(0.5);
  can.colorNode = mix(vec3(0.05, 0.055, 0.07), S.paint(S.hue.add(0.42)), 0.25).mul(face.mul(face)).mul(0.5).add(S.paint(S.hue.add(ce.w.mul(0.3)).add(cy.mul(0.25))).mul(bar).mul(lit.mul(1.1).add(0.03))).mul(exp(cd.mul(-0.006))).mul(S.light);
  // And, all along the horizon, more boards standing on edge in their slots, busy with small lights.
  const W: number[] = [], V: number[] = []; for (let i = 0; i < 26; i++) { const a = (i / 26) * TAU + (chance(i) - 0.5) * 0.12, q = 165 + chance(i + 40) * 110, wide = 26 + chance(i + 20) * 34; W.push(Math.sin(a) * q, -Math.cos(a) * q, wide, a); V.push(22 + Math.pow(chance(i + 60), 1.5) * 75, i, chance(i + 11), q); }
  const wall = solid(THREE.DoubleSide), wa = attribute('aA', 'vec4'), wb = attribute('aB', 'vec4'), we = varying(wb, 'vE'), ww = varying(wa.z, 'vW');
  wall.positionNode = Fn(() => { const x = positionGeometry.x.mul(wa.z); return vec3(x.mul(cos(wa.w)).add(wa.x), positionGeometry.y.mul(wb.x).mul(on).add(Y), x.mul(sin(wa.w)).add(wa.y)); })();
  const uv = varying(positionGeometry.xy, 'vU'), m2 = vec2(uv.x.mul(ww), uv.y.mul(we.x)).div(1.7), ic = floor(m2), fc = abs(fract(m2).sub(0.5)), r1 = hash(ic.x.add(300).mul(71).add(ic.y.mul(1013)).add(we.y.mul(5077))), r2 = fract(r1.mul(57.3)), led = smoothstep(0.34, 0.22, max(fc.x, fc.y)), busy = step(0.52, r1), edge = smoothstep(0.985, 0.995, max(abs(uv.x).mul(2), uv.y));
  const lane = step(0.6, hash(ic.x.add(floor(ic.y.div(9)).mul(37)).add(we.y.mul(91)).add(500))).mul(smoothstep(0.1, 0.04, fc.x)), pulse = LEFT(m2.y.mul(1.7), floor(r1.mul(0).add(hash(ic.x.add(we.y.mul(33)).add(700)).mul(LINES - 0.01))));
  wall.colorNode = S.paint(S.hue.add(0.42)).mul(0.01).add(S.paint(S.hue.add(r2.mul(0.3)).add(we.z.mul(0.25))).mul(led).mul(busy).mul(S.band(floor(r2.mul(19.9))).x.mul(0.75).add(0.03))).add(S.paint(S.hue.add(0.25)).mul(lane).mul(pulse.mul(1.2).add(0.02))).add(S.paint(S.hue.add(0.5)).mul(edge).mul(0.18)).mul(S.light);
  const ring = new THREE.RingGeometry(0.5, 1, 14).rotateX(-Math.PI / 2);
  return [board, new THREE.Mesh(tg, t), new THREE.Mesh(copies(ring, { aA: pads, aB: padK }), o), chip, legs, new THREE.Mesh(copies(new THREE.CylinderGeometry(1, 1, 1, 18).translate(0, 0.5, 0), { aA: C, aB: D }), can), new THREE.Mesh(copies(new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0), { aA: W, aB: V }), wall)];
};

// ------------------------------------------------------------------ what the landscapes share
const ease = (x: number) => { const k = Math.max(0, Math.min(1, x)); return k * k * (3 - 2 * k); };
/** Ground is drawn after what stands on it, so that none is worked out where it can't be seen. */
const under = (m: THREE.Mesh) => { m.renderOrder = 1; return m; };
/** Ground as far as `size` metres, in hoops that lie closer together near you; `land` says how high it is. */
const rolling = (land: (x: number, z: number) => number, spokes: number, hoops: number, size: number) => {
  const P: number[] = [], I: number[] = []; for (let i = 0; i <= hoops; i++) for (let j = 0; j < spokes; j++) { const a = (j / spokes) * TAU, q = size * Math.pow(i / hoops, 2.25), x = Math.sin(a) * q, z = -Math.cos(a) * q; P.push(x, land(x, z), z); if (i < hoops) { const p = i * spokes + j, o = i * spokes + ((j + 1) % spokes); I.push(p, o, p + spokes, o, o + spokes, p + spokes); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); g.computeVertexNormals(); const N = g.attributes.normal; if (N.getY(spokes * 5) < 0) for (let i = 0; i < N.count; i++) N.setXYZ(i, -N.getX(i), -N.getY(i), -N.getZ(i)); return g;
};
/** Limbs of trees and corals, all in one shape. Each has (how far along from the root, its line, its tree's own number, how far off) in aK. */
class Limbs {
  P: number[] = []; N: number[] = []; K: number[] = [];
  add(a: THREE.Vector3, b: THREE.Vector3, ra: number, rb: number, from: number, line: number, id: number) {
    const d = b.clone().sub(a), l = d.length(), n = d.clone().normalize(), x = (Math.abs(n.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).cross(n).normalize(), z = n.clone().cross(x), at = (i: number, q: number) => { const k = (i / 6) * TAU, o = x.clone().multiplyScalar(Math.cos(k)).addScaledVector(z, Math.sin(k)), p = (q ? b : a).clone().addScaledVector(o, q ? rb : ra); this.P.push(p.x, p.y, p.z); this.N.push(o.x, o.y, o.z); this.K.push(from + q * l, line, id, Math.hypot(p.x, p.z)); };
    for (let i = 0; i < 6; i++) for (const [j, q] of [[0, 0], [1, 0], [0, 1], [1, 0], [1, 1], [0, 1]]) at(i + j, q); return from + l;
  }
  make() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3)); g.setAttribute('aK', new THREE.Float32BufferAttribute(this.K, 4)); return g; }
}

// ------------------------------------------------------------------ meadow
/** One curved petal or leaf: x across (-0.5 to 0.5), y along (0 to 1). */
const PETAL = () => new THREE.PlaneGeometry(1, 1, 2, 5).translate(0, 0.5, 0);
const meadow: Form['make'] = (F, S, on) => {
  const Y = S.floor, rnd = (() => { let k = 11; return () => chance(k++ * 1.73); })(), t = S.t, up = smoothstep(0, 0.95, on), night = vec3(0.1, 0.2, 0.17);
  // The lie of the land: level where you stand, rolling further off. Ponds lie in it.
  const PONDS = [[7.5, -10, 4.6], [-15, -13, 6], [-9, 15, 5], [22, 12, 8], [4, -44, 13]], wet = (x: number, z: number) => Math.min(...PONDS.map(([a, b, q]) => Math.hypot(x - a, z - b) - q * (1 + 0.13 * Math.sin(Math.atan2(z - b, x - a) * 3 + a))));
  const land = (x: number, z: number) => { const q = Math.hypot(x, z), k = ease((q - 9) / 55) * (1 - ease((q - 150) / 60)); return Y + k * ease(wet(x, z) / 9) * (2.4 + 2.4 * Math.sin(x * 0.043 + 1) * Math.cos(z * 0.051) + 1.1 * Math.sin(x * 0.11 + z * 0.07)); };
  const rings = (line: any, fade?: number) => F.rings(line, fade);
  const climbs = (along: any, line: any, go: number, tail: number) => F.climbs(along, line, go, tail);
  // Each kick spreads through the grass as a ring of light.
  const pulse = (x: any, z: any) => F.spread(x, z);
  const haze = (c: any, d: any) => mix(c, S.paint(S.hue.add(0.45)).mul(0.035), d.mul(-0.011).exp().oneMinus());
  const breeze = (x: any, z: any, h: any) => vec2(sin(t.mul(0.9).add(h.mul(6.28))).add(sin(x.mul(0.21)).mul(sin(t.mul(0.55)))), cos(t.mul(0.77).add(h.mul(9))).add(sin(z.mul(0.19)).mul(cos(t.mul(0.47)))));

  // ---- The ground, and the ponds in it.
  const gg = rolling(land, 120, 56, 440);
  const g = solid(THREE.DoubleSide), w = positionWorld, gd = length(w.xz), patch = soft(w.xz.mul(0.021)), fine = soft(w.xz.mul(0.23)), eye = normalize(cameraPosition.sub(w));
  let shore: any = float(99), rain: any = float(0);
  PONDS.forEach(([a, b, q], i) => {
    const v = w.xz.sub(vec2(a, b)), d = length(v), ang = atan(v.y, v.x); shore = min(shore, d.sub(ang.mul(3).add(a).sin().mul(0.13).add(1).mul(q)));
    // A drop in each on its own bass note.
    const n = F.runs.element(int(7 + i)), e = length(v.sub(vec2(q * 0.25, -q * 0.2))), one = (age: any, k: any) => { const x = e.sub(age.mul(2.6)); return sin(x.mul(7)).mul(exp(x.mul(x).mul(-1.1))).mul(exp(age.mul(-0.9))).mul(k); }; rain = rain.add(one(n.x, n.y)).add(one(n.z, n.w));
  });
  g.colorNode = Fn(() => {
    Discard(on.lessThan(hash(floor(w.x.mul(2)).mul(151).add(floor(w.z.mul(2)).mul(313)).add(70000)).mul(0.7).add(0.02)));
    const earth = night.mul(0.17).add(S.paint(S.hue.add(0.3)).mul(0.006)).mul(patch.r.mul(0.9).add(0.35)).mul(fine.g.mul(0.9).add(0.5)).mul(0.75), ring = S.paint(S.hue.add(0.1)).mul(pulse(w.x, w.z)).mul(fine.r).mul(0.16);
    // Water: the sky lying in it, broken by the rings.
    const wave = soft(w.xz.mul(0.16).add(vec2(sin(t.mul(0.21)), cos(t.mul(0.17))).mul(0.12))), f = pow(eye.y.max(0).oneMinus(), 3), star = pow(wave.a, 9).mul(1.6), water = S.paint(S.hue.add(0.5)).mul(0.018).add(mix(S.paint(S.hue.add(0.55)), S.paint(S.hue.add(0.2)), wave.r).mul(f.mul(0.26).add(0.02)).mul(wave.g.add(0.4))).add(star.mul(0.18)).add(S.paint(S.hue.add(0.62)).add(0.2).mul(max(rain, 0)).mul(0.75));
    const bank = smoothstep(0.35, 0.02, abs(shore.sub(0.1))).mul(0.1);
    return mix(haze(earth.add(ring).add(S.paint(S.hue.add(0.5)).mul(bank)), gd), haze(water, gd), smoothstep(0.06, -0.06, shore)).mul(S.light);
  })();
  const ground = new THREE.Mesh(gg, g);

  // ---- Grass: thick about your feet, thinner and broader further off.
  const A: number[] = [], B: number[] = [];
  for (let i = 0; i < 46000 && A.length < 4 * 30000; i++) { const a = rnd() * TAU, q = 0.7 + 62 * Math.pow(rnd(), 1.35), x = Math.sin(a) * q, z = -Math.cos(a) * q; if (wet(x, z) < 0.15) continue; const tuft = 0.55 + 0.9 * Math.abs(Math.sin(x * 0.7 + Math.sin(z * 0.5) * 2) * Math.cos(z * 0.6)); A.push(x, land(x, z) - 0.02, z, (0.16 + rnd() * 0.3) * tuft * (1 + q * 0.022)); B.push(0.011 + q * 0.0013, rnd() * TAU, rnd(), 0.25 + rnd() * 0.6); }
  const blade = new THREE.BufferGeometry(); blade.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -0.8, 0.5, 0, 0.8, 0.5, 0, 0, 1, 0], 3)); blade.setIndex([0, 1, 2, 2, 1, 3, 2, 3, 4]);
  const gm = solid(THREE.DoubleSide), ga = attribute('aA', 'vec4'), gb = attribute('aB', 'vec4'), gy = positionGeometry.y, sway = breeze(ga.x, ga.z, gb.z), lean = vec2(sin(gb.y.mul(3)), cos(gb.y.mul(5))).mul(gb.w).add(sway.mul(0.12)).mul(ga.w).mul(gy.mul(gy)), glowG = varying(pulse(ga.x, ga.z), 'vP'), gh = varying(vec4(gy, gb.z, length(ga.xz), 0), 'vG');
  gm.positionNode = ga.xyz.add(vec3(positionGeometry.x.mul(gb.x).mul(cos(gb.y)).add(lean.x), gy.mul(ga.w).mul(up), positionGeometry.x.mul(gb.x).mul(sin(gb.y)).add(lean.y)));
  gm.colorNode = haze(mix(vec3(0.05, 0.17, 0.09), vec3(0.11, 0.2, 0.06), gh.y).add(S.paint(S.hue.add(0.3).add(gh.y.mul(0.1))).mul(0.035)).mul(pow(gh.x, 1.5).mul(1.25).add(0.1)).mul(0.62).add(S.paint(S.hue.add(0.1).add(gh.y.mul(0.08))).mul(glowG).mul(gh.x.mul(gh.x)).mul(0.9)), gh.z).mul(S.light);
  const grass = new THREE.Mesh(copies(blade, { aA: A, aB: B }), gm);

  // ---- Flowers. Each listens for one note of the scale, and opens when it is played.
  // Kinds: petals in a ring, rings, how wide, how far it opens, how far its petals curl back, how long they are.
  const KINDS = [[7, 2, 0.52, 0.75, 0.5, 1], [15, 1, 0.24, 1.35, 0.15, 0.85], [5, 1, 1.05, 1.0, 0.35, 0.95], [6, 1, 0.4, 0.95, 1.5, 1.25], [9, 3, 0.42, 1.15, 0.3, 1.1]];
  const PA: number[] = [], PB: number[] = [], PC: number[] = [], SA: number[] = [], SB: number[] = [], HA: number[] = [], HB: number[] = [], spots: number[][] = [];
  const flower = (x: number, z: number, tall: number, big: number, kind: number, line: number) => {
    const y = land(x, z), h = rnd(), [n, layers, wide, open, curl, long] = KINDS[kind], turn = rnd() * TAU;
    for (let l = 0; l < layers; l++) for (let i = 0; i < n; i++) { PA.push(x, y, z, tall); PB.push(big * long * (1 - l * 0.2), turn + ((i + l * 0.5) / n) * TAU, line, h); PC.push(wide, open * (1 - l * 0.28), curl, 0); }
    if (tall > 0.3) for (let i = 0; i < 2 + (tall > 1.4 ? 2 : 0); i++) { PA.push(x, y + tall * 0.04 * i, z, 0); PB.push(tall * (0.34 + rnd() * 0.16), rnd() * TAU, line, h); PC.push(0.17, 0.5 + rnd() * 0.3, 0.9, 1); }
    SA.push(x, y, z, tall); SB.push(0.012 + big * 0.045, line, h, 0); HA.push(x, y, z, tall); HB.push(big * (kind === 1 ? 0.3 : 0.17), line, h, kind);
  };
  // In drifts of one kind, as they would seed themselves; the tallest stand back from you.
  for (let c = 0; c < 84; c++) {
    const a = (c * 2.39996) % TAU, q = 2.8 + 50 * Math.pow((c + 0.5) / 84, 0.95), kind = c % KINDS.length, line = 12 + ((c * 5) % 12), giant = q > 6 && c % 4 === 1, many = giant ? 3 : 8 + Math.floor(rnd() * 8);
    for (let i = 0; i < many; i++) { const b = rnd() * TAU, v = Math.sqrt(rnd()) * (giant ? 3.5 : 1.4 + q * 0.07), x = Math.sin(a) * q + Math.sin(b) * v, z = -Math.cos(a) * q - Math.cos(b) * v, k = 1 + q * 0.018; if (wet(x, z) < 0.3 || Math.hypot(x, z) < 1.7 || spots.some(o => Math.hypot(o[0] - x, o[1] - z) < 0.3 * k + (giant ? 1 : 0))) continue; spots.push([x, z]); flower(x, z, giant ? 2.4 + rnd() * 2.6 : (0.35 + rnd() * 0.75) * k, giant ? 0.85 + rnd() * 0.6 : (0.2 + rnd() * 0.15) * k, kind, giant ? line : 12 + ((line - 12 + (i % 3)) % 12)); }
  }
  // And lilies on the water, with their pads.
  const LA: number[] = [], LB: number[] = []; PONDS.forEach(([a, b, q], i) => { for (let k = 0; k < 5 + q; k++) { const v = rnd() * TAU, u = Math.sqrt(rnd()) * q * 0.78, x = a + Math.cos(v) * u, z = b + Math.sin(v) * u, big = 0.3 + rnd() * 0.3 + q * 0.03; LA.push(x, Y + 0.015 + k * 0.0006, z, big); LB.push(rnd() * TAU, 7 + i, rnd(), 0); if (k % 2 === 0) flower(x, z, 0.06, big * 0.55, 4, 12 + ((i * 3 + k) % 12)); } });
  const tint = (line: any, h: any) => S.paint(S.hue.add(line.sub(12).mul(0.045)).add(h.mul(0.05)));
  const top = (a: any, h: any, y: any) => { const b = breeze(a.x, a.z, h), l = vec2(sin(h.mul(40)), cos(h.mul(57))).mul(0.16).add(b.mul(0.022)).mul(a.w).mul(y.mul(y)); return vec3(l.x, a.w.mul(y), l.y).mul(up).add(a.xyz); };
  const pm = solid(THREE.DoubleSide), pa = attribute('aA', 'vec4'), pb = attribute('aB', 'vec4'), pc = attribute('aC', 'vec4'), v = positionGeometry.y, lit = rings(pb.z).mul(pc.w.oneMinus()), open = select(pc.w.greaterThan(0.5), float(1), mix(0.52, 1.05, lit.min(1)));
  const th0 = mix(0.06, pc.y, open), th = th0.add(pc.z.mul(open).sub(0.35).mul(v)), mid = th0.add(pc.z.mul(open).sub(0.35).mul(v).mul(0.5)), width = pow(sin(pow(v, 0.72).mul(3.1).add(0.04)), 0.72).mul(pc.x), u = positionGeometry.x.mul(width), cup = u.mul(u).mul(1.3);
  const along = sin(mid).mul(v).sub(cos(th).mul(cup)).add(0.05), high = cos(mid).mul(v).add(sin(th).mul(cup)), ca = cos(pb.y), sa = sin(pb.y), out = (x: any, y: any, z: any) => vec3(x.mul(ca).sub(z.mul(sa)), y, x.mul(sa).add(z.mul(ca))), grow = pb.x.mul(up).mul(lit.mul(0.16).add(1));
  pm.positionNode = top(pa, pb.w, float(1)).add(out(along, high, u).mul(grow));
  const pn = varying(out(cos(th).negate(), sin(th), u.mul(-1.6)), 'vN'), pk = varying(vec4(v, positionGeometry.x, pb.z, pb.w), 'vK'), pl = varying(vec4(lit, pc.w, length(pa.xz), pa.w), 'vL');
  pm.colorNode = (() => {
    const n = normalize(pn), c = tint(floor(pk.z.add(0.5)), pk.w), face = abs(dot(n, LAMP)).mul(0.6).add(0.25), vein = smoothstep(0.1, 0, abs(pk.y)).mul(0.3).add(smoothstep(0.5, 0.2, abs(pk.y.abs().sub(0.28)).mul(4)).mul(0.08)).add(0.85), rim = pow(abs(dot(n, normalize(cameraPosition.sub(positionWorld)))).oneMinus().clamp(0, 1), 3);
    // (A petal is thin: light comes through it, most of all near the heart of the flower.)
    const petal = mix(c.mul(0.5), c.add(0.12), pk.x).mul(face).mul(vein).mul(0.85).add(c.mul(exp(pk.x.mul(-2.6))).mul(pl.x.mul(2.6).add(0.5))).add(c.add(0.1).mul(pl.x).mul(0.62)).add(c.add(0.2).mul(rim).mul(pl.x.mul(0.5).add(0.12)));
    const leaf = vec3(0.05, 0.19, 0.09).add(S.paint(S.hue.add(0.3)).mul(0.03)).mul(face).mul(vein).mul(pk.x.mul(0.7).add(0.3)).mul(0.9);
    return haze(mix(petal, leaf, step(0.5, pl.y)), pl.z).mul(S.light);
  })();
  const petals = new THREE.Mesh(copies(PETAL(), { aA: PA, aB: PB, aC: PC }), pm);
  // Their stems, which the light climbs, and their hearts.
  const sm = solid(), sA = attribute('aA', 'vec4'), sB = attribute('aB', 'vec4'), sy = positionGeometry.y, sv = varying(vec4(sy, sB.z, rings(sB.y, 1.6), length(sA.xz)), 'vS'), sl = varying(sB.y, 'vI'), sn = varying(normalGeometry, 'vN');
  sm.positionNode = top(sA, sB.z, sy).add(vec3(positionGeometry.x, 0, positionGeometry.z).mul(sB.x).mul(sy.mul(-0.4).add(1)).mul(up));
  sm.colorNode = haze(vec3(0.06, 0.19, 0.09).add(S.paint(S.hue.add(0.3)).mul(0.03)).mul(dot(sn, LAMP).mul(0.5).add(0.55)).mul(0.7).add(tint(floor(sl.add(0.5)), sv.y).mul(sv.z).mul(sv.x.pow(3)).mul(0.7)), sv.w).mul(S.light);
  const stems = new THREE.Mesh(copies(new THREE.CylinderGeometry(1, 1, 1, 6, 7, true).translate(0, 0.5, 0), { aA: SA, aB: SB }), sm);
  const hm = solid(), hl = varying(rings(sB.y), 'vH'), hc = varying(vec4(sB.y, sB.z, length(sA.xz), positionGeometry.y), 'vC');
  hm.positionNode = top(sA, sB.z, float(1)).add(positionGeometry.mul(vec3(1, 0.7, 1)).mul(sB.x).mul(up)); hm.colorNode = haze(S.paint(S.hue.add(0.13)).add(vec3(0.3, 0.2, 0)).mul(hc.w.mul(0.3).add(0.35)).mul(hl.mul(2).add(0.3)), hc.z).mul(S.light);
  const hearts = new THREE.Mesh(copies(new THREE.SphereGeometry(1, 10, 6), { aA: HA, aB: HB }), hm);
  const padShape = new THREE.CircleGeometry(1, 20, 0.2, TAU - 0.45).rotateX(-Math.PI / 2), dm = solid(THREE.DoubleSide), da = attribute('aA', 'vec4'), db = attribute('aB', 'vec4'), dp = varying(positionGeometry.xz, 'vD'), dl = varying(vec3(rings(db.y), db.z, length(da.xz)), 'vE');
  dm.positionNode = vec3(positionGeometry.x.mul(cos(db.x)).sub(positionGeometry.z.mul(sin(db.x))), sin(t.mul(0.8).add(db.z.mul(20))).mul(0.006), positionGeometry.x.mul(sin(db.x)).add(positionGeometry.z.mul(cos(db.x)))).mul(vec3(da.w.mul(up), 1, da.w.mul(up))).add(da.xyz);
  dm.colorNode = haze(vec3(0.04, 0.12, 0.07).mul(smoothstep(0.08, 0, abs(fract(atan(dp.y, dp.x).mul(1.9)).sub(0.5))).mul(0.6).add(0.55)).add(S.paint(S.hue.add(0.62)).mul(smoothstep(0.84, 0.98, length(dp))).mul(dl.x.mul(1.1).add(0.1))), dl.z).mul(S.light);
  const pads = new THREE.Mesh(copies(padShape, { aA: LA, aB: LB }), dm);

  // ---- Trees: real limbs, each thinner than the last. A bass note goes up the trunk and out along every one into the leaves.
  const tree = new Limbs(), FA: number[] = [], FB: number[] = [], FC: number[] = [], V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  for (let i = 0; i < 24; i++) {
    const a = i * 2.39996 + 0.5, q = 12 + 70 * Math.pow((i + 0.5) / 24, 1.1), x = Math.sin(a) * q, z = -Math.cos(a) * q; if (wet(x, z) < 0.8) continue;
    const size = (8 + rnd() * 4) * (1 + q * 0.011), willow = i % 3 === 1, line = 7 + (i % 5), id = rnd(), root = V(x, land(x, z) - 0.2, z), leaf = 0.2 + size * 0.022 + q * 0.003, mid_ = V(x, root.y + size * 0.72, z);
    const put = (p: THREE.Vector3, along_: number, k: number) => { FA.push(p.x, p.y, p.z, leaf * (0.7 + rnd() * 0.7) * k); FB.push(along_, line, rnd(), id); const o = p.clone().sub(mid_).divideScalar(size * 0.55); FC.push(o.x, o.y, o.z, willow ? 1 : 0); };
    const go = (p: THREE.Vector3, dir: THREE.Vector3, l: number, rad: number, depth: number, from: number) => {
      // (Each limb in two pieces, so that it bends.)
      const m = p.clone().addScaledVector(dir, l * 0.5), dir2 = dir.clone().add(V(rnd() - 0.5, (rnd() - 0.3) * 0.5, rnd() - 0.5).multiplyScalar(0.45)).normalize(), b = m.clone().addScaledVector(dir2, l * 0.5); let s_ = tree.add(p, m, rad, rad * 0.84, from, line, id); s_ = tree.add(m, b, rad * 0.84, rad * 0.66, s_, line, id);
      if (depth === 0) {
        if (willow) { const n = 7 + Math.floor(rnd() * 8), step_ = leaf * 1.15; for (let k = 0; k < n && b.y - k * step_ > root.y + 0.7; k++) put(V(b.x + dir2.x * 0.12 * Math.sqrt(k), b.y - k * step_, b.z + dir2.z * 0.12 * Math.sqrt(k)), s_ + k * step_, 0.85); }
        else for (let k = 0; k < 9; k++) put(b.clone().add(V(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).multiplyScalar(size * 0.16)), s_ + rnd(), 1.1);
        return;
      }
      const n = depth > 2 ? 4 : 3, spin = rnd() * TAU; for (let k = 0; k < n; k++) { const e = spin + (k / n) * TAU, side = V(Math.cos(e), 0, Math.sin(e)), out_ = 0.62 + rnd() * 0.35; go(b, dir2.clone().multiplyScalar(0.85).addScaledVector(side, out_).add(V(0, willow ? 0.1 : 0.22, 0)).normalize(), l * (0.66 + rnd() * 0.12), rad * 0.62, depth - 1, s_); }
    };
    go(root, V((rnd() - 0.5) * 0.25, 1, (rnd() - 0.5) * 0.25).normalize(), size * 0.36, size * 0.042, 3, 0);
  }
  const tg = tree.make();
  const wood = solid(), k = varying(attribute('aK', 'vec4'), 'vK'), wn = varying(normalGeometry, 'vN'), wl = floor(k.y.add(0.5)), bark = soft(vec2(k.x.mul(0.13), atan(wn.z, wn.x).mul(0.45))), sap = climbs(k.x, wl, 17, 0.3), leafy = (line: any, h: any) => S.paint(S.hue.add(line.sub(7).mul(0.07)).add(h.mul(0.09)).add(0.55));
  wood.positionNode = vec3(positionGeometry.x, mix(float(Y), positionGeometry.y, up), positionGeometry.z); wood.colorNode = Fn(() => { Discard(on.lessThan(0.08)); return haze(vec3(0.17, 0.14, 0.13).mul(dot(wn, LAMP).mul(0.5).add(0.5)).mul(bark.g.mul(1.3).add(0.3)).mul(0.8).add(leafy(wl, k.z).mul(sap).mul(bark.r.mul(1.2).add(0.15)).mul(0.9)), k.w).mul(S.light); })();
  const trees = new THREE.Mesh(tg, wood);
  const card = new THREE.BufferGeometry(); card.setAttribute('position', new THREE.Float32BufferAttribute([0, -0.5, 0, 0.3, 0, 0.1, 0, 0.55, 0, -0.3, 0, 0.1], 3)); card.setIndex([0, 1, 2, 0, 2, 3]);
  const lm = solid(THREE.DoubleSide), fa = attribute('aA', 'vec4'), fb = attribute('aB', 'vec4'), fc = attribute('aC', 'vec4'), spin = fb.z.mul(40).add(sin(t.mul(1.3).add(fb.z.mul(60))).mul(0.35)), tip = mix(sin(fb.z.mul(77)).mul(1.5), sin(t.mul(0.9).add(fb.z.mul(9))).mul(0.15), fc.w), l1 = vec3(positionGeometry.x, positionGeometry.y.mul(cos(tip)).sub(positionGeometry.z.mul(sin(tip))), positionGeometry.y.mul(sin(tip)).add(positionGeometry.z.mul(cos(tip)))), hang = breeze(fa.x, fa.z, fb.w).mul(0.06).mul(fc.w.mul(3).add(1)), lg = varying(climbs(fb.x, fb.y, 17, 0.17), 'vG'), li = varying(vec4(fb.y, fb.z, length(fa.xz), fc.w), 'vI2'), ln = varying(fc.xyz, 'vO'), ly = varying(positionGeometry.y, 'vY');
  lm.positionNode = vec3(l1.x.mul(cos(spin)).sub(l1.z.mul(sin(spin))), l1.y, l1.x.mul(sin(spin)).add(l1.z.mul(cos(spin)))).mul(fa.w).mul(smoothstep(0.4, 1, on)).add(vec3(fa.x.add(hang.x), mix(float(Y), fa.y, up), fa.z.add(hang.y)));
  lm.colorNode = (() => { const line = floor(li.x.add(0.5)), c = leafy(line, li.y), shadeIn = length(ln).clamp(0.25, 1).mul(dot(ln, LAMP).mul(0.45).add(0.6)).clamp(0.12, 1.1), green = vec3(0.06, 0.2, 0.12); return haze(mix(green, c, mix(0.5, 0.25, li.w)).mul(shadeIn).mul(ly.mul(0.4).add(0.8)).mul(li.y.mul(0.5).add(0.6)).mul(0.95).add(c.add(0.08).mul(lg).mul(li.y.mul(0.9).add(0.35))), li.z).mul(S.light); })();
  const leaves = new THREE.Mesh(copies(card, { aA: FA, aB: FB, aC: FC }), lm);

  // ---- Mushrooms, in rings and clumps, which light from inside on the snare.
  const MA: number[] = [], MB: number[] = [];
  for (let c = 0; c < 20; c++) { const a = c * 2.39996 + 1.2, q = 3.4 + c * 1.9, n = 4 + Math.floor(rnd() * 5), fairy = c % 4 === 0; for (let i = 0; i < n * (fairy ? 2 : 1); i++) { const b = fairy ? (i / (n * 2)) * TAU : rnd() * TAU, v_ = fairy ? 1.3 + q * 0.03 : rnd() * (0.5 + q * 0.03), x = Math.sin(a) * q + Math.cos(b) * v_, z = -Math.cos(a) * q + Math.sin(b) * v_; if (wet(x, z) < 0.2 || Math.hypot(x, z) < 1.8) continue; MA.push(x, land(x, z), z, (0.1 + rnd() * 0.17) * (1 + q * 0.05)); MB.push(3 + (c % 2), rnd(), 0, 0); } }
  const cap = mergeGeometries([new THREE.LatheGeometry([[0.001, 1.35], [0.3, 1.3], [0.58, 1.13], [0.74, 0.9], [0.76, 0.8], [0.5, 0.84], [0.1, 0.86]].map(([x, y]) => new THREE.Vector2(x, y)), 14), new THREE.CylinderGeometry(0.11, 0.17, 0.9, 8, 1, true).translate(0, 0.45, 0)]), mm = solid(THREE.DoubleSide), ma = attribute('aA', 'vec4'), mb = attribute('aB', 'vec4'), mp = varying(positionGeometry, 'vM'), mn = varying(normalGeometry, 'vN'), ml = varying(vec4(rings(mb.x, 2.2), mb.y, length(ma.xz), 0), 'vL');
  mm.positionNode = positionGeometry.mul(vec3(1, ml.x.mul(0.1).add(1), 1)).mul(ma.w).mul(up).add(ma.xyz);
  mm.colorNode = (() => { const isCap = smoothstep(0.86, 0.9, mp.y).add(step(0.3, length(mp.xz))).min(1), c = S.paint(S.hue.add(ml.y.mul(0.16)).add(0.8)), ang = atan(mp.z, mp.x), spot = smoothstep(0.17, 0.11, length(vec2(fract(ang.mul(1.11).add(floor(mp.y.mul(6)).mul(0.5))).sub(0.5), fract(mp.y.mul(6)).sub(0.5).mul(0.8)))).mul(step(0.9, mp.y)), s2 = dot(normalize(mn), LAMP).mul(0.5).add(0.5); return haze(mix(vec3(0.24, 0.22, 0.2).mul(s2).mul(0.6).add(c.mul(ml.x).mul(0.8)), c.mul(s2.mul(0.4).add(0.07)).add(c.mul(ml.x).mul(1.3)).add(spot.mul(c.add(0.5)).mul(ml.x.add(0.2)).mul(0.5)), isCap), ml.z).mul(S.light); })();
  const shrooms = new THREE.Mesh(copies(cap, { aA: MA, aB: MB }), mm);

  // ---- Butterflies, each about its own flowers: wings that beat in time and shine on the tune. And fireflies, for the hats.
  const WA: number[] = [], WB: number[] = []; for (let i = 0; i < 44; i++) { const a = i * 2.39996, q = 3.5 + i * 0.55, x = Math.sin(a) * q, z = -Math.cos(a) * q, y = Y + 1 + rnd() * 2.6; for (const s_ of [-1, 1]) { WA.push(x, y, z, (0.1 + rnd() * 0.02) * (1 + q * 0.05)); WB.push(s_, 12 + (i % 12), chance(i + 7), chance(i + 31)); } }
  const wing = new THREE.BufferGeometry(); { const o = [[0, 0], [0.25, 0.55], [0.85, 0.95], [1.05, 0.6], [0.8, 0.12], [0.55, 0], [0.75, -0.3], [0.55, -0.72], [0.22, -0.55]], P: number[] = []; for (let i = 1; i < o.length - 1; i++) P.push(0, 0, 0, o[i][0], 0, o[i][1], o[i + 1][0], 0, o[i + 1][1]); wing.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); }
  const wm = solid(THREE.DoubleSide), wa = attribute('aA', 'vec4'), wb = attribute('aB', 'vec4'), r1 = wb.z.mul(6.28), loop = vec3(sin(t.mul(0.5).add(r1)).add(sin(t.mul(0.83).add(r1.mul(3))).mul(0.5)), sin(t.mul(0.9).add(r1.mul(2))).mul(0.35), cos(t.mul(0.43).add(r1.mul(5))).add(sin(t.mul(0.71).add(r1)).mul(0.5))), head = t.mul(wb.w.sub(0.5)).mul(0.9).add(r1), flap = sin(F.cog.mul(Math.PI * 2).add(t.mul(3)).add(r1)).mul(0.75).add(0.35), wx = positionGeometry.x.mul(wb.x), px = wx.mul(cos(flap)), py = positionGeometry.x.mul(sin(flap)), pz = positionGeometry.z, wp = varying(positionGeometry.xz, 'vW'), wi = varying(vec3(wb.y, wb.z, rings(wb.y)), 'vX');
  wm.positionNode = vec3(px.mul(cos(head)).sub(pz.mul(sin(head))), py, px.mul(sin(head)).add(pz.mul(cos(head)))).mul(wa.w).mul(grown(on)).add(wa.xyz).add(loop); wm.colorNode = (() => { const c = S.paint(S.hue.add(wi.y.mul(0.3)).add(0.35)), d = length(wp), edge = smoothstep(0.75, 1.0, d), eye_ = smoothstep(0.16, 0.1, length(wp.sub(vec2(0.68, 0.55)))); return c.mul(edge.oneMinus().mul(0.5).add(0.06)).mul(wi.z.mul(1.8).add(0.55)).add(c.add(0.4).mul(eye_).mul(0.7)).mul(S.light); })();
  const flies = new THREE.Mesh(copies(wing, { aA: WA, aB: WB }), wm);
  const XA: number[] = []; for (let i = 0; i < 420; i++) { const a = rnd() * TAU, q = 2.5 + 55 * Math.pow(rnd(), 1.2); XA.push(Math.sin(a) * q, land(Math.sin(a) * q, -Math.cos(a) * q) + 0.25 + Math.pow(rnd(), 1.6) * (2 + q * 0.1), -Math.cos(a) * q, rnd()); }
  const fm = glowing(), xa = attribute('aA', 'vec4'), xh = xa.w.mul(6.28), xp = xa.xyz.add(vec3(sin(t.mul(0.37).add(xh)), sin(t.mul(0.53).add(xh.mul(3))).mul(0.4), cos(t.mul(0.31).add(xh.mul(7)))).mul(0.8)), right = cameraWorldMatrix.mul(vec4(1, 0, 0, 0)).xyz, above = cameraWorldMatrix.mul(vec4(0, 1, 0, 0)).xyz, blink = rings(float(5).add(step(0.5, xa.w)), 3).mul(1.5).add(pow(sin(t.mul(0.8).add(xh.mul(11))).mul(0.5).add(0.5), 6).mul(0.8)).add(0.12), fd = length(xa.xz), xv = varying(positionGeometry.xy, 'vF'), xb = varying(blink, 'vB'), xc = varying(xa.w, 'vQ');
  fm.positionNode = xp.add(right.mul(positionGeometry.x).add(above.mul(positionGeometry.y)).mul(fd.mul(0.0042).add(0.045)).mul(grown(on))); fm.colorNode = (() => { const d = length(xv).mul(2), g_ = exp(d.mul(d).mul(-26)).mul(3).add(exp(d.mul(-5)).mul(0.5)).mul(smoothstep(1, 0.6, d)); return mix(vec3(0.9, 0.95, 0.35), S.paint(S.hue.add(xc.mul(0.2))), 0.4).mul(g_).mul(xb).mul(S.light); })();
  const sparks = new THREE.Mesh(copies(new THREE.PlaneGeometry(1, 1), { aA: XA }), fm);
  return [ground, grass, trees, leaves, stems, petals, hearts, pads, shrooms, flies, sparks];
};

// ------------------------------------------------------------------ desert
const desert: Form['make'] = (F, S, on) => {
  const Y = S.floor, rnd = (() => { let k = 23; return () => chance(k++ * 2.11); })(), up = smoothstep(0, 0.95, on), t = S.t, SUN = vec3(-0.66, 0.36, -0.42), V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const dune = (x: number, z: number) => { const q = Math.hypot(x, z), k = ease((q - 8) / 50) * (1 - ease((q - 260) / 90)), a = Math.sin(x * 0.037 + Math.sin(z * 0.021) * 1.7), b = Math.sin(z * 0.029 - x * 0.017 + 2); return Y + k * (3.6 * (1 - Math.abs(a)) ** 1.5 + 2.2 * (1 - Math.abs(b)) ** 2); };
  // The layers of the rock. They were laid down flat before the wind cut the columns out, so they run on from one to the next. For each: how hard it is (how far it stands out), its colour, whether light shows in it, and the band it beats to.
  const BEDS = 64, beds = Array.from({ length: BEDS }, (_, i) => new THREE.Vector4(chance(i + 3), chance(i + 91), chance(i * 7 + 5), (i * 7) % 20)), bedsU = uniformArray(beds);
  const bedAt = (x: number, y: number, z: number) => (y - Y) * 1.25 + 1.5 * Math.sin(x * 0.045 + 1) + 1.2 * Math.cos(z * 0.05) + 8, bedOf = (p: any) => p.y.sub(Y).mul(1.25).add(sin(p.x.mul(0.045).add(1)).mul(1.5)).add(cos(p.z.mul(0.05)).mul(1.2)).add(8);

  // ---- Columns, buttes and arches: each a path swept by a ring, cut back where a layer is soft.
  const P: number[] = [], K: number[] = [], I: number[] = [], RING = 28;
  const sweep = (path: (v: number) => THREE.Vector3, steps: number, girth: (v: number) => number, side: THREE.Vector3, id: number, cut: number) => {
    const first = P.length / 3, q = id * 50;
    for (let i = 0; i <= steps; i++) {
      const v = i / steps, c = path(v), T = path(Math.min(1, v + 0.01)).sub(path(Math.max(0, v - 0.01))).normalize(), B = T.clone().cross(side).normalize();
      for (let j = 0; j < RING; j++) {
        const a = (j / RING) * TAU, o = side.clone().multiplyScalar(Math.cos(a)).addScaledVector(B, Math.sin(a)), R = girth(v), bed = bedAt(c.x + o.x * R, c.y + o.y * R, c.z + o.z * R), n = Math.floor(bed), f = bed - n, hard = (k: number) => beds[((k % BEDS) + BEDS) % BEDS].x, h = hard(n) + (hard(n + 1) - hard(n)) * ease((f - 0.78) / 0.22);
        const lump = 1 + 0.13 * Math.sin(a * 2 + q + c.y * 0.17) + 0.08 * Math.sin(a * 5 + q * 3 + c.y * 0.4) + 0.04 * Math.sin(a * 9 + q + c.y * 1.1), r_ = R * lump * (1 - cut + cut * 2 * h * (1 - 0.25 * Math.abs(f - 0.5)));
        const p = c.clone().addScaledVector(o, r_); P.push(p.x, p.y, p.z); K.push(c.x, c.z, id, Math.hypot(c.x, c.z));
        if (i < steps) { const A = first + i * RING + j, N = first + i * RING + ((j + 1) % RING); I.push(A, A + RING, N, N, A + RING, N + RING); }
      }
    }
  };
  const stood: number[][] = [];
  for (let i = 0; i < 400 && stood.length < 54; i++) {
    const n = stood.length, a = rnd() * TAU, q = 10 + 210 * Math.pow((n + 0.5) / 54, 1.7), x = Math.sin(a) * q, z = -Math.cos(a) * q, kind = n % 5, h = (4.5 + rnd() * 5 + q * (0.1 + rnd() * 0.13)) * (kind === 2 ? 0.75 : 1), R = h * (kind === 2 ? 0.42 : 0.12 + rnd() * 0.07);
    if (q - R * 1.5 < 6.5 || stood.some(o => Math.hypot(o[0] - x, o[1] - z) < (o[2] + R) * 1.7)) continue; stood.push([x, z, R]);
    const y0 = dune(x, z) - 1, leanX = (rnd() - 0.5) * 0.12 * h, leanZ = (rnd() - 0.5) * 0.12 * h, neck = 0.66 + rnd() * 0.14;
    // A spire, a column with a cap of harder rock balanced on it, or a butte with a flat top.
    const girth = (v: number) => { const foot = 1 + 1.1 * Math.exp(-v * 9), end = Math.sqrt(Math.max(0, 1 - Math.pow(Math.max(0, (v - 0.94) / 0.06), 2))); return R * foot * end * (kind === 2 ? 1 - 0.28 * v : kind % 2 ? (v < neck ? 1 - 0.55 * ease(v / neck) : 0.45 + 0.75 * ease((v - neck) / 0.07)) : 1 - 0.68 * v ** 1.2); };
    sweep(v => V(x + leanX * v * v, y0 + v * (h + 1), z + leanZ * v * v), Math.min(88, Math.ceil(h / 0.26)), girth, V(1, 0, 0), rnd(), kind === 2 ? 0.14 : 0.24);
  }
  [[0.55, 27, 15, 11], [2.5, 34, 20, 13], [4.1, 24, 12, 10], [5.35, 62, 34, 24]].forEach(([a, q, wide, high], i) => {
    const x = Math.sin(a) * q, z = -Math.cos(a) * q, along = V(Math.cos(a + 0.5), 0, Math.sin(a + 0.5)), side = V(-along.z, 0, along.x), R = wide * 0.13, y0 = dune(x, z) - 1.5;
    sweep(v => { const k = v * Math.PI; return V(x, y0, z).addScaledVector(along, -Math.cos(k) * wide * 0.5 * (1 - 0.1 * Math.sin(k * 3))).add(V(0, Math.sin(k) ** 0.8 * high, 0)); }, 84, v => R * (1 + 0.9 * Math.pow(Math.abs(v - 0.5) * 2, 4) - 0.25 * Math.sin(v * Math.PI)), side, i * 0.23 + 0.1, 0.2);
  });
  const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); rg.setAttribute('aK', new THREE.Float32BufferAttribute(K, 4)); rg.setIndex(I); rg.computeVertexNormals();
  const haze = (c: any, d: any) => mix(c, S.paint(S.hue.add(0.1)).mul(0.05).add(vec3(0.012, 0.006, 0.008)), d.mul(-0.0065).exp().oneMinus());
  const rm = solid(THREE.DoubleSide), k = varying(attribute('aK', 'vec4'), 'vK'), q = varying(positionGeometry, 'vP'), n0 = varying(normalGeometry, 'vN');
  // (Each comes up out of the sand.)
  rm.positionNode = vec3(positionGeometry.x, mix(float(Y - 1), positionGeometry.y, smoothstep(attribute('aK', 'vec4').z.mul(0.4), attribute('aK', 'vec4').z.mul(0.4).add(0.58), on)), positionGeometry.z);
  rm.colorNode = Fn(() => {
    Discard(on.lessThan(0.02));
    const n = normalize(n0), grit = soft(vec2(q.x.add(q.z), q.y.mul(1.7)).mul(0.11)), fineGrit = soft(vec2(q.x.sub(q.z), q.y.mul(3)).mul(0.43)), bed = bedOf(q).add(grit.r.sub(0.5).mul(0.35)), i = floor(bed), f = fract(bed), b = bedsU.element(int(i.mod(BEDS))), aa = fwidth(bed).clamp(0.001, 0.5);
    const rock = mix(mix(vec3(0.44, 0.15, 0.07), vec3(0.66, 0.4, 0.2), b.y), vec3(0.2, 0.075, 0.08), step(0.72, b.x)).mul(grit.g.mul(0.7).add(0.45)).mul(fineGrit.r.mul(0.8).add(0.6));
    // A low sun on one side, the colour of the scene on the other, and dark in the cracks between layers.
    const sun = max(dot(n, normalize(SUN)), 0), back = max(dot(n, normalize(vec3(0.7, 0.2, 0.5))), 0), crack = smoothstep(0, 0.16, f).mul(smoothstep(1, 0.9, f)).mul(0.65).add(0.35), lit = rock.mul(crack).mul(vec3(1.25, 0.92, 0.68).mul(sun).mul(0.75).add(0.075).add(S.paint(S.hue.add(0.55)).mul(back).mul(0.38)).add(n.y.max(0).mul(0.06)));
    // The beat through the layers: some shine with their own band, in whatever the rock wears now.
    const y = q.y.sub(Y), vein = step(0.5, b.z), level = S.band(b.w).x, own = S.paint(S.hue.add(b.y.mul(0.4)).add(k.z.mul(0.12))).mul(fineGrit.g.mul(0.8).add(0.5)), coat = F.coat('desert', own, q.mul(0.55), k.z.mul(0.3)), body = smoothstep(0, 0.2, f).mul(smoothstep(1, 0.8, f)), shine = coat.mul(vein).mul(body).mul(level.mul(level.mul(0.6).add(0.4)).mul(1.7).add(0.14));
    // The seams between them: one note of the scale each, all across the desert at once. And each kick climbs the columns.
    const seam = smoothstep(aa.add(0.07), 0.02, min(f, f.oneMinus())), note = F.rings(i.mod(12).add(12), 1.3), tune = S.paint(S.hue.add(0.25).add(i.mod(12).mul(0.04))).add(0.12).mul(seam).mul(note).mul(1.7);
    const kick = F.runs.element(int(floor(k.z.mul(2.99)))), climb = (age: any, v: any) => { const e = y.sub(age.mul(24)); return exp(e.mul(e).mul(-0.22)).mul(v).mul(exp(age.mul(-1.1))); }, wave = climb(kick.x, kick.y).add(climb(kick.z, kick.w)).mul(body.mul(0.8).add(0.2));
    return haze(lit.add(shine).add(tune).add(S.paint(S.hue.add(0.1)).mul(wave).mul(rock.add(0.25)).mul(1.1)), k.w).mul(S.light);
  })();
  const rocks = new THREE.Mesh(rg, rm);

  // ---- The sand, in dunes, with the wind's ripples on it.
  const gg = rolling(dune, 150, 70, 520);
  const g = solid(THREE.DoubleSide), w = positionWorld, gd = length(w.xz), gn = varying(normalGeometry, 'vN');
  g.colorNode = Fn(() => {
    Discard(on.lessThan(hash(floor(w.x.mul(2)).mul(151).add(floor(w.z.mul(2)).mul(313)).add(70000)).mul(0.7).add(0.02)));
    const big = soft(w.xz.mul(0.017)), grain = soft(w.xz.mul(0.31)), phase = w.x.mul(8.2).add(w.z.mul(3.7)).add(big.r.mul(44)).add(grain.r.mul(2.4)), aa = smoothstep(1.6, 0.4, fwidth(phase)), rip = sin(phase).mul(aa), slope = cos(phase).mul(aa), n = normalize(normalize(gn).add(vec3(0.91, 0, 0.41).mul(slope).mul(-0.3)));
    const sun = max(dot(n, normalize(SUN)), 0), sand = mix(vec3(0.5, 0.24, 0.12), vec3(0.62, 0.36, 0.19), big.g).mul(grain.g.mul(0.4).add(0.7)), ring = F.spread(w.x, w.z), eye = normalize(cameraPosition.sub(w)), glint = pow(soft(w.xz.mul(1.9)).a, 14).mul(exp(gd.mul(-0.09))).mul(S.band(22).x.mul(2).add(0.25));
    // (The bass lights the sand from under its ripples, here and there.)
    const under = smoothstep(0.55, 0.9, big.b).mul(rip.mul(0.5).add(0.5)).mul(S.band(1).x).mul(0.2);
    return haze(sand.mul(vec3(1.2, 0.85, 0.62).mul(sun).mul(0.34).add(0.03).add(S.paint(S.hue.add(0.55)).mul(pow(eye.y.max(0).oneMinus(), 4)).mul(0.12))).add(S.paint(S.hue.add(0.1)).mul(ring).mul(rip.mul(0.5).add(0.5)).mul(0.5)).add(S.paint(S.hue.add(0.15)).mul(under)).add(glint.mul(0.5)), gd).mul(S.light);
  })();
  const sand = new THREE.Mesh(gg, g);

  // ---- Cacti, whose ribs light on the snare and whose flowers open with it.
  const cactus = new THREE.BufferGeometry(); P.length = K.length = I.length = 0;
  const tube = (path: (v: number) => THREE.Vector3, R: number, side: THREE.Vector3, id: number, steps = 12) => {
    const first = P.length / 3, M = 24; for (let i = 0; i <= steps; i++) { const v = i / steps, c = path(v), T = path(Math.min(1, v + 0.02)).sub(path(Math.max(0, v - 0.02))).normalize(), B = T.clone().cross(side).normalize(), end = Math.sqrt(Math.max(0, 1 - Math.pow(Math.max(0, (v - 0.86) / 0.14), 2))); for (let j = 0; j < M; j++) { const a = (j / M) * TAU, rib = j % 2, o = side.clone().multiplyScalar(Math.cos(a)).addScaledVector(B, Math.sin(a)), p = c.clone().addScaledVector(o, R * end * (rib ? 1 : 0.8)); P.push(p.x, p.y, p.z); K.push(rib, v, id, Math.hypot(c.x, c.z)); if (i < steps) { const A = first + i * M + j, N = first + i * M + ((j + 1) % M); I.push(A, A + M, N, N, A + M, N + M); } } }
  };
  const FA: number[] = [], FB: number[] = [];
  for (let i = 0, made = 0; i < 300 && made < 30; i++) {
    const a = i * 2.39996 + 0.9, d = 7 + 65 * Math.pow(rnd(), 1.3), x = Math.sin(a) * d, z = -Math.cos(a) * d; if (stood.some(o => Math.hypot(o[0] - x, o[1] - z) < o[2] * 2.6 + 1)) continue; stood.push([x, z, 1]); made++;
    const y = dune(x, z) - 0.15, h = (1.5 + rnd() * 2.4) * (1 + d * 0.012), R = h * 0.085, id = rnd(), bloom = (p: THREE.Vector3) => { for (let j = 0; j < 7; j++) { FA.push(p.x, p.y - R * 0.15, p.z, R * 1.5); FB.push((j / 7) * TAU, 3 + (made % 2), id, d); } };
    tube(v => V(x, y + v * h, z), R, V(1, 0, 0), id); bloom(V(x, y + h, z));
    for (let j = 0, n = Math.floor(rnd() * 3.4); j < n; j++) { const b = rnd() * TAU, D = V(Math.cos(b), 0, Math.sin(b)), y1 = h * (0.3 + rnd() * 0.25), out = h * (0.16 + rnd() * 0.06), rise = h * (0.22 + rnd() * 0.25), at = (v: number) => { const e = Math.min(1, v / 0.5), k_ = (e * Math.PI) / 2; return V(x, y + y1, z).addScaledVector(D, Math.sin(k_) * out).add(V(0, (1 - Math.cos(k_)) * out + Math.max(0, v - 0.5) * 2 * rise, 0)); }; tube(at, R * 0.68, V(-D.z, 0, D.x), id, 16); bloom(at(1)); }
  }
  cactus.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); cactus.setAttribute('aK', new THREE.Float32BufferAttribute(K, 4)); cactus.setIndex(I); cactus.computeVertexNormals();
  const cm = solid(THREE.DoubleSide), ck = varying(attribute('aK', 'vec4'), 'vK'), cn = varying(normalGeometry, 'vN'), cy = varying(positionGeometry.y, 'vY'), beat = F.rings(float(3).add(step(0.5, ck.z)), 2.4);
  cm.positionNode = vec3(positionGeometry.x, mix(float(Y - 0.2), positionGeometry.y, up), positionGeometry.z);
  cm.colorNode = (() => { const n = normalize(cn), sun = max(dot(n, normalize(SUN)), 0), spine = smoothstep(0.8, 1, ck.x), dash = smoothstep(0.25, 0.12, abs(fract(cy.mul(7)).sub(0.5))); return haze(vec3(0.1, 0.24, 0.13).mul(ck.x.mul(0.6).add(0.4)).mul(vec3(1.2, 1, 0.75).mul(sun).mul(0.8).add(0.14)).add(S.paint(S.hue.add(0.4).add(ck.z.mul(0.2))).mul(spine).mul(dash).mul(beat.mul(1.9).add(0.08))), ck.w).mul(S.light); })();
  const bm = solid(THREE.DoubleSide), fa = attribute('aA', 'vec4'), fb = attribute('aB', 'vec4'), go = F.rings(fb.y, 1.2), v = positionGeometry.y, tilt = mix(0.25, 1.2, go.min(1)).add(v.mul(0.5)), u = positionGeometry.x.mul(sin(pow(v, 0.7).mul(3.1).add(0.05))).mul(0.7), ox = sin(tilt).mul(v).add(0.1), fl = varying(vec4(v, go, fb.z, fb.w), 'vF');
  bm.positionNode = vec3(ox.mul(cos(fb.x)).sub(u.mul(sin(fb.x))), cos(tilt).mul(v), ox.mul(sin(fb.x)).add(u.mul(cos(fb.x)))).mul(fa.w).mul(up).add(vec3(fa.x, mix(float(Y - 0.2), fa.y, up), fa.z));
  bm.colorNode = haze(S.paint(S.hue.add(0.8).add(fl.z.mul(0.2))).add(0.08).mul(fl.x.mul(0.4).add(0.35)).mul(fl.y.mul(2.2).add(0.5)), fl.w).mul(S.light);
  return [sand, rocks, new THREE.Mesh(cactus, cm), new THREE.Mesh(copies(PETAL(), { aA: FA, aB: FB }), bm)];
};

// ------------------------------------------------------------------ reef
const reef: Form['make'] = (F, S, on) => {
  const Y = S.floor, rnd = (() => { let k = 41; return () => chance(k++ * 1.37); })(), up = smoothstep(0, 0.95, on), t = S.t, D = F.day, V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z), dark = D.oneMinus();
  const bed = (x: number, z: number) => { const q = Math.hypot(x, z), k = ease((q - 6) / 40); return Y + k * (1.8 * Math.sin(x * 0.06 + 2) * Math.cos(z * 0.07) + 0.8 * Math.sin(x * 0.17 - z * 0.13) + ease((q - 40) / 90) * 7 * Math.sin(Math.atan2(x, z) * 3 + 1)); };
  // The water, by which way you look: it is what everything fades into, and what lies behind it all.
  const SUN = normalize(vec3(-0.28, 0.9, -0.34)), water = (d: any) => { const y = d.y.mul(0.5).add(0.5), glow = pow(max(dot(d, SUN), 0), 5); return mix(vec3(0.0015, 0.005, 0.014).mul(y.add(0.4)), mix(vec3(0.002, 0.05, 0.085), vec3(0.03, 0.34, 0.4), pow(y, 2.2)).add(vec3(0.3, 0.5, 0.42).mul(glow).mul(0.5)).mul(0.62), D).add(S.paint(S.hue.add(0.5)).mul(0.006)); };
  // Sunlight, drawn into a net by the waves above.
  const net = (p: any) => { const a = soft(p.mul(0.075).add(vec2(sin(t.mul(0.23)), cos(t.mul(0.19))).mul(0.05))).b, b = soft(p.mul(0.098).add(vec2(cos(t.mul(0.17)), sin(t.mul(0.27))).mul(0.06)).add(0.37)).b; return pow(min(a, b), 3).mul(5); };
  const wet = (col: any, n: any, glow: any) => { const w = positionWorld, v = w.sub(cameraPosition), d = length(v), c = net(w.xz.add(w.y.mul(0.4))).mul(smoothstep(-0.2, 0.7, n.y)); return mix(col.mul(D.mul(n.y.mul(0.5).add(0.62)).mul(vec3(0.62, 0.95, 0.9)).mul(c.mul(1.5).add(0.5)).add(0.035)).add(glow), water(normalize(v)), d.mul(-0.0155).exp().oneMinus()).mul(S.light); };
  const sway = (x: any, z: any, h: any) => vec2(sin(t.mul(0.55).add(h.mul(6.28))).add(sin(x.mul(0.13)).mul(sin(t.mul(0.36)))), cos(t.mul(0.47).add(h.mul(9))).add(sin(z.mul(0.12)).mul(cos(t.mul(0.31)))));
  const hue = (k: any) => S.paint(S.hue.add(k)), out: THREE.Mesh[] = [];

  // ---- All round, the water itself, with the underside of the waves high overhead.
  const dm = solid(THREE.BackSide), dir = normalize(positionWorld.sub(cameraPosition));
  dm.colorNode = Fn(() => { Discard(hash(floor(dir.x.mul(70)).add(300).mul(157).add(floor(dir.y.mul(70)).add(300).mul(311)).add(floor(dir.z.mul(70)).add(300))).greaterThan(on.mul(1.02))); const p = dir.xz.div(dir.y.max(0.08)), high = smoothstep(0.1, 0.55, dir.y), w = float(0).toVar(); If(dir.y.greaterThan(0.1), () => { w.assign(net(p.mul(13))); }); return water(dir).add(vec3(0.5, 0.95, 0.9).mul(w).mul(high).mul(pow(max(dot(dir, SUN), 0), 2).mul(0.5).add(0.05)).mul(D)).mul(S.light); })();
  const dome = new THREE.Mesh(new THREE.SphereGeometry(460, 48, 32), dm); dome.renderOrder = 2; out.push(dome); // (Last of the solid things, so that it is only worked out where nothing hides it.)

  // ---- The sea bed.
  const g = solid(THREE.DoubleSide), w = positionWorld, gn = varying(normalGeometry, 'vN'), q0 = soft(w.xz.mul(0.037)), q1 = soft(w.xz.mul(0.33)), phase = w.x.mul(3.3).add(w.z.mul(5.2)).add(q0.r.mul(30)), rip = sin(phase).mul(smoothstep(1.5, 0.4, fwidth(phase)));
  g.colorNode = Fn(() => { Discard(on.lessThan(0.3)); return wet(mix(vec3(0.5, 0.42, 0.3), vec3(0.25, 0.3, 0.24), smoothstep(0.45, 0.7, q0.g)).mul(q1.g.mul(0.5).add(0.6)).mul(rip.mul(0.16).add(0.85)), normalize(gn), hue(0.1).mul(F.spread(w.x, w.z)).mul(q1.r).mul(dark.mul(0.28).add(0.06))); })();
  out.push(under(new THREE.Mesh(rolling(bed, 120, 52, 420), g)));

  // ---- Corals. Where each colony stands:
  const spots: [number, number, number][] = []; for (let i = 0; i < 600 && spots.length < 150; i++) { const a = rnd() * TAU, q = 2.6 + 62 * Math.pow(rnd(), 1.25), x = Math.sin(a) * q, z = -Math.cos(a) * q, r = 0.5 + q * 0.022; if (spots.some(o => Math.hypot(o[0] - x, o[1] - z) < (o[2] + r) * 0.9)) continue; spots.push([x, z, r]); }
  // Staghorn: the bass climbs it, out to lit tips.
  const stag = new Limbs(), tA: number[] = [], tB: number[] = [], mA: number[] = [], mB: number[] = [], pA: number[] = [], pB: number[] = [], fA: number[] = [], fB: number[] = [], nA: number[] = [], nB: number[] = [];
  spots.forEach(([x, z, r], i) => {
    const y = bed(x, z), kind = i % 5, h = rnd(), tune = 12 + (i * 7) % 12, near = Math.hypot(x, z);
    if (kind === 0) {
      const line = 7 + (i % 5), go = (p: THREE.Vector3, d: THREE.Vector3, l: number, rad: number, depth: number, from: number) => { const b = p.clone().addScaledVector(d, l), e = stag.add(p, b, rad, rad * 0.72, from, line, h); if (!depth) { tA.push(b.x, b.y, b.z, rad * 1.25); tB.push(e, line, h, near); return; } const n = 2 + Math.floor(rnd() * 2.2), o = rnd() * TAU; for (let k = 0; k < n; k++) { const c = o + (k / n) * TAU; go(b, d.clone().multiplyScalar(0.9).add(V(Math.cos(c) * 0.6, 0.35, Math.sin(c) * 0.6)).normalize(), l * (0.7 + rnd() * 0.25), rad * 0.74, depth - 1, e); } };
      for (let k = 0; k < 4; k++) { const c = (k / 4) * TAU + h * 6; go(V(x, y - 0.1, z), V(Math.cos(c) * 0.6, 1, Math.sin(c) * 0.6).normalize(), r * 0.75, r * 0.085, 3, 0); }
    } else if (kind === 1) { for (let k = 0; k < 3; k++) { const c = rnd() * TAU, s_ = r * (1 - k * 0.3); mA.push(x + Math.cos(c) * k * r * 0.9, y - s_ * 0.2, z + Math.sin(c) * k * r * 0.9, s_); mB.push(3 + (i % 2), rnd(), h, near); } }
    else if (kind === 2) { for (let k = 0; k < 7; k++) { const c = (k / 7) * TAU + h, v = k ? r * (0.45 + rnd() * 0.35) : 0; pA.push(x + Math.cos(c) * v, y - 0.05, z + Math.sin(c) * v, r * (1.1 + rnd() * 1.5)); pB.push(12 + ((tune - 12 + (k % 3) * 4) % 12), rnd(), c, near); } }
    else if (kind === 3) { for (let k = 0; k < 2; k++) { fA.push(x + (rnd() - 0.5) * r, y - 0.05, z + (rnd() - 0.5) * r, r * (2.1 + rnd() * 1.3)); fB.push(Math.atan2(z, x) + Math.PI / 2 + (rnd() - 0.5) * 0.9, (i * 3 + k * 5) % 20, rnd(), near); } }
    else { for (let k = 0; k < 34; k++) { const c = k * 2.39996, v = Math.sqrt(k / 34); nA.push(x, y, z, r * (0.75 + 0.4 * (1 - v))); nB.push(c, v, tune, h); } }
  });
  const cm = solid(), ck = varying(attribute('aK', 'vec4'), 'vK'), cn = varying(normalGeometry, 'vN'), line = floor(ck.y.add(0.5)), stagC = (h: any) => hue(h.mul(0.5).add(0.1)).mul(0.5).add(vec3(0.16, 0.1, 0.08));
  cm.positionNode = vec3(positionGeometry.x, mix(float(Y - 1), positionGeometry.y, up), positionGeometry.z); cm.colorNode = wet(stagC(ck.z), normalize(cn), hue(ck.z.mul(0.5).add(0.15)).mul(F.climbs(ck.x, line, 5, 1.1)).mul(1.3)); out.push(new THREE.Mesh(stag.make(), cm));
  const balls = new THREE.SphereGeometry(1, 8, 6), tm = solid(), ta = attribute('aA', 'vec4'), tb = attribute('aB', 'vec4'), tl = varying(F.climbs(tb.x, tb.y, 5, 0.8), 'vL'), th = varying(tb.z, 'vH'), tn = varying(normalGeometry, 'vN');
  tm.positionNode = positionGeometry.mul(ta.w).mul(tl.mul(0.5).add(1)).mul(up).add(vec3(ta.x, mix(float(Y - 1), ta.y, up), ta.z)); tm.colorNode = wet(stagC(th).add(0.2), tn, hue(th.mul(0.5).add(0.2)).add(0.15).mul(tl.mul(2.4).add(dark.mul(0.35)))); out.push(new THREE.Mesh(copies(balls, { aA: tA, aB: tB }), tm));
  // Brain coral: a maze over a boulder, lit along its grooves by the snare.
  const mm = solid(), ma = attribute('aA', 'vec4'), mb = attribute('aB', 'vec4'), mp = varying(positionGeometry, 'vP'), mv = varying(vec4(mb.y, F.rings(mb.x, 2), mb.z, ma.w), 'vM');
  mm.positionNode = positionGeometry.mul(vec3(1, 0.72, 1)).mul(ma.w).mul(up).add(ma.xyz);
  mm.colorNode = (() => { const n = normalize(mp), p = vec2(atan(n.z, n.x).div(TAU).mul(3), n.y.mul(0.55)).add(mv.x), e = sin(soft(p.mul(0.5)).r.mul(54).add(soft(p.mul(1.7)).g.mul(4))), groove = smoothstep(0.1, -0.5, e), c = hue(mv.z.mul(0.5).add(0.45)); return wet(c.mul(0.45).add(vec3(0.2, 0.16, 0.1)).mul(groove.mul(-0.7).add(1)), n, c.add(0.1).mul(groove).mul(mv.y.mul(1.5).add(dark.mul(0.13)))); })(); out.push(new THREE.Mesh(copies(new THREE.SphereGeometry(1, 22, 14), { aA: mA, aB: mB }), mm));
  // Tube sponges: pipes of an organ, which glow from inside, each on its own note.
  const pipe = new THREE.LatheGeometry([[0.13, 0], [0.12, 0.35], [0.15, 0.75], [0.2, 1], [0.165, 1.01], [0.12, 0.8], [0.1, 0.45], [0.001, 0.4]].map(([x, y]) => new THREE.Vector2(x, y)), 12), pm = solid(THREE.DoubleSide), pa = attribute('aA', 'vec4'), pb = attribute('aB', 'vec4'), pv = varying(vec4(positionGeometry.y, length(positionGeometry.xz), pb.y, F.rings(pb.x, 1.3)), 'vV'), pl = varying(pb.x, 'vL'), pn = varying(normalGeometry, 'vN'), inner = varying(step(0.5, attribute('uv', 'vec2').y), 'vU');
  pm.positionNode = (() => { const b = sway(pa.x, pa.z, pb.y).mul(0.05).add(vec2(cos(pb.z), sin(pb.z)).mul(0.2)).mul(positionGeometry.y.pow(2)), fat = pv.w.mul(0.2).mul(positionGeometry.y).add(1); return vec3(positionGeometry.x.mul(fat).add(b.x), positionGeometry.y, positionGeometry.z.mul(fat).add(b.y)).mul(pa.w).mul(up).add(pa.xyz); })();
  pm.colorNode = (() => { const c = hue(floor(pl.add(0.5)).sub(12).mul(0.045).add(0.2)), rib = sin(pv.x.mul(46)).mul(0.14).add(0.86); return wet(c.mul(0.5).add(0.06).mul(rib), normalize(pn), c.add(0.1).mul(mix(pow(pv.x.clamp(0, 1), 5).mul(0.8), float(1.5), inner)).mul(pv.w.mul(1.5).add(dark.mul(0.14)))); })(); out.push(new THREE.Mesh(copies(pipe, { aA: pA, aB: pB }), pm));
  // Sea fans: lace, each rung of it lit as high as its band is loud.
  const fm = solid(THREE.DoubleSide), fa = attribute('aA', 'vec4'), fb = attribute('aB', 'vec4'), fp = varying(positionGeometry.xy, 'vP'), fv = varying(fb, 'vB');
  fm.positionNode = (() => { const b = sway(fa.x, fa.z, fb.z).mul(0.07).mul(positionGeometry.y.pow(2)); return vec3(positionGeometry.x.mul(cos(fb.x)).add(b.x), positionGeometry.y, positionGeometry.x.mul(sin(fb.x)).add(b.y)).mul(fa.w).mul(up).add(fa.xyz); })();
  fm.colorNode = Fn(() => {
    const p = fp, r = length(p), a = atan(p.x, p.y), n = soft(p.mul(0.5).add(fv.z)), shape = r.sub(n.g.mul(0.3).add(0.66)).max(abs(a).sub(1.25)), lace = (k: number, wide: number) => smoothstep(wide + 0.1, wide, abs(fract(a.mul(k).add(n.r.mul(2.4))).sub(0.5)).mul(r).mul(1.5)), rib = lace(2.6, 0.035).max(lace(7.3, 0.022).mul(step(0.25, r))), cross_ = smoothstep(0.2, 0.1, abs(fract(r.mul(21).add(n.r.mul(3))).sub(0.5))).mul(step(0.3, r)), solid_ = rib.max(cross_).max(smoothstep(0.05, 0.02, abs(p.x)).mul(step(p.y, 0.35)));
    Discard(shape.greaterThan(0).or(solid_.lessThan(0.45)));
    const c = hue(fv.z.mul(0.35).add(0.7)), l = S.band(fv.y).x, rung = floor(r.mul(9)).div(9); return wet(c.mul(0.55).add(0.04), vec3(0, 0.6, 0), c.add(0.08).mul(step(rung, l).mul(r.mul(0.8).add(0.3)).mul(0.95).add(dark.mul(0.08))));
  })(); out.push(new THREE.Mesh(copies(new THREE.PlaneGeometry(2, 1, 1, 6).translate(0, 0.5, 0), { aA: fA, aB: fB }), fm));
  // Anemones: fingers that open on a note of the tune.
  const nm = solid(), na = attribute('aA', 'vec4'), nb = attribute('aB', 'vec4'), ny = positionGeometry.y, nl = F.rings(nb.z, 1), nv = varying(vec4(ny, nl, nb.w, nb.y), 'vV'), nn = varying(normalGeometry, 'vN');
  nm.positionNode = (() => { const open = mix(0.3, 1.15, nl.min(1)).mul(nb.y), wave = sin(t.mul(1.1).add(nb.x.mul(3)).sub(ny.mul(2))).mul(0.13).mul(ny), a = open.mul(ny.mul(0.5).add(0.6)).add(wave), x = sin(a).mul(ny).add(nb.y.mul(0.28)), thick = ny.mul(-0.5).add(1).mul(0.055).add(smoothstep(0.86, 0.95, ny).mul(0.035)); return vec3(x.mul(cos(nb.x)).add(positionGeometry.x.mul(thick)), cos(a).mul(ny), x.mul(sin(nb.x)).add(positionGeometry.z.mul(thick))).mul(na.w).mul(up).add(na.xyz); })();
  nm.colorNode = (() => { const c = hue(nv.z.mul(0.4).add(0.6)), tip = smoothstep(0.8, 0.95, nv.x); return wet(mix(c.mul(0.5), vec3(0.8, 0.75, 0.6), tip.mul(0.6)).mul(nv.x.mul(0.7).add(0.3)), normalize(nn), c.add(0.12).mul(tip.mul(2).add(nv.x.mul(0.45))).mul(nv.y.mul(1.2).add(dark.mul(0.25)))); })(); out.push(new THREE.Mesh(copies(new THREE.CylinderGeometry(1, 1, 1, 5, 7).translate(0, 0.5, 0), { aA: nA, aB: nB }), nm));

  // ---- Kelp, as tall as a house: a stalk with leaves all the way up, and the bass running up it.
  const kA: number[] = [], kB: number[] = [], sA: number[] = [], sB: number[] = [];
  for (let c = 0; c < 15; c++) { const a = c * 2.39996 + 0.7, q = 11 + c * 3.4; for (let i = 0; i < 5; i++) { const x = Math.sin(a) * q + (rnd() - 0.5) * (3 + q * 0.1), z = -Math.cos(a) * q + (rnd() - 0.5) * (3 + q * 0.1), y = bed(x, z), tall = 7 + rnd() * 9 + q * 0.12, h = rnd(), line_ = 7 + ((c + i) % 5); sA.push(x, y, z, tall); sB.push(h, line_, 0.035 + q * 0.0011, 0); for (let k = 2; k < 30; k++) { kA.push(x, y, z, tall); kB.push(k / 30, h, line_, k * 2.1 + h * 6); } } }
  const swing = (a: any, h: any, v: any) => { const b = sway(a.x, a.z, h).mul(0.055).mul(v.mul(v)).add(vec2(sin(t.mul(0.7).add(h.mul(20)).sub(v.mul(5))), cos(t.mul(0.6).add(h.mul(30)).sub(v.mul(4)))).mul(0.014).mul(v)); return a.xyz.add(vec3(b.x, v.mul(up), b.y).mul(a.w)); };
  const km = solid(THREE.DoubleSide), ka = attribute('aA', 'vec4'), kb = attribute('aB', 'vec4'), kv = varying(vec4(positionGeometry.xy, kb.x, F.climbs(kb.x.mul(ka.w), kb.z, 9, 0.35)), 'vV'), kh = varying(kb.y, 'vH');
  km.positionNode = (() => { const v = positionGeometry.y, wide = pow(sin(v.mul(3).add(0.1)), 0.8).mul(0.16), droop = sin(t.mul(0.9).add(kb.w).sub(v.mul(3))).mul(0.18).mul(v), o = v.mul(0.95), u = positionGeometry.x.mul(wide), long = kb.x.mul(-0.5).add(1).mul(ka.w.mul(0.07).add(0.45)); return swing(ka, kb.y, kb.x).add(vec3(o.mul(cos(kb.w)).sub(u.mul(sin(kb.w))), v.mul(0.5).sub(v.mul(v).mul(0.45)).add(droop), o.mul(sin(kb.w)).add(u.mul(cos(kb.w)))).mul(long).mul(up)); })();
  km.colorNode = (() => { const vein = smoothstep(0.12, 0.02, abs(kv.x)).mul(0.35).add(0.75); return wet(mix(vec3(0.16, 0.26, 0.05), vec3(0.34, 0.33, 0.08), kv.y).mul(vein).mul(kv.z.mul(0.7).add(0.5)), vec3(0, kv.z.mul(0.5).add(0.3), 0), hue(0.3).add(0.05).mul(kv.w).mul(vein).mul(0.85).add(hue(0.35).mul(dark).mul(pow(kv.y, 3)).mul(0.07))); })(); out.push(new THREE.Mesh(copies(PETAL(), { aA: kA, aB: kB }), km));
  const sm = solid(), sa = attribute('aA', 'vec4'), sb = attribute('aB', 'vec4'), sy = positionGeometry.y, sl = varying(F.climbs(sy.mul(sa.w), sb.y, 9, 0.35), 'vL'), sn = varying(normalGeometry, 'vN');
  sm.positionNode = swing(sa, sb.x, sy).add(vec3(positionGeometry.x, 0, positionGeometry.z).mul(sb.z).mul(sy.mul(-0.5).add(1)).mul(up)); sm.colorNode = wet(vec3(0.18, 0.22, 0.06), sn, hue(0.3).mul(sl)); out.push(new THREE.Mesh(copies(new THREE.CylinderGeometry(1, 1, 1, 5, 14, true).translate(0, 0.5, 0), { aA: sA, aB: sB }), sm));

  // ---- Fish, in shoals that go round and round, silver in the sun and flashing on the hats in the dark.
  const body = new THREE.BufferGeometry(); { const o: number[][] = [[0, 0, 0.5], [0, 0.17, 0.12], [0.07, 0, 0.1], [0, -0.17, 0.12], [-0.07, 0, 0.1], [0, 0, -0.34], [0, 0.17, -0.58], [0, -0.17, -0.58], [0, 0, -0.47]], I = [0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 1, 5, 2, 1, 5, 3, 2, 5, 4, 3, 5, 1, 4, 5, 6, 8, 5, 8, 7]; body.setAttribute('position', new THREE.Float32BufferAttribute(I.flatMap(i => o[i]), 3)); body.computeVertexNormals(); }
  const hA: number[] = [], hB: number[] = []; for (let c = 0; c < 13; c++) { const a = c * 2.39996 + 2, q = 12 + c * 3.6, n = 34 + Math.floor(rnd() * 22), R = 3 + rnd() * 5, sp = (0.22 + rnd() * 0.2) * (c % 2 ? 1 : -1), y = 1.5 + rnd() * 8; for (let i = 0; i < n; i++) { hA.push(Math.sin(a) * q + (rnd() - 0.5) * 2.2, y + (rnd() - 0.5) * 2.4, -Math.cos(a) * q + (rnd() - 0.5) * 2.2, R + (rnd() - 0.5) * 1.6); hB.push(c * 2 + rnd() * 1.5, sp, (0.2 + rnd() * 0.1) * (1 + q * 0.02 + (c % 4 === 0 ? 0.8 : 0)), c * 0.13 + rnd() * 0.06); } }
  const hm = solid(THREE.DoubleSide), ha = attribute('aA', 'vec4'), hb = attribute('aB', 'vec4'), A = hb.x.add(t.mul(hb.y)), sgn = sign(hb.y), fwd = vec2(sin(A).negate(), cos(A).mul(0.65)).mul(sgn).normalize(), spin = (p: any) => vec3(p.x.mul(fwd.y).add(p.z.mul(fwd.x)), p.y, p.z.mul(fwd.y).sub(p.x.mul(fwd.x))), wag = sin(t.mul(7).add(hb.x.mul(40)).add(positionGeometry.z.mul(5))).mul(positionGeometry.z.sub(0.5).mul(-0.11)), hn = varying(spin(normalGeometry), 'vN'), hv = varying(vec3(hb.w, positionGeometry.y, positionGeometry.z), 'vV'), flash = F.rings(float(5), 4).add(F.rings(float(6), 4));
  hm.positionNode = spin(positionGeometry.add(vec3(wag, 0, 0))).mul(hb.z).mul(grown(on)).add(ha.xyz).add(vec3(cos(A).mul(ha.w), sin(A.mul(2)).mul(0.5), sin(A).mul(ha.w).mul(0.65)));
  hm.colorNode = (() => { const n = normalize(hn), c = hue(hv.x), stripe = smoothstep(0.06, 0.02, abs(hv.y)), silver = pow(abs(dot(n, normalize(vec3(0.3, 0.55, 0.4)))), 6); return wet(mix(c, vec3(0.7, 0.8, 0.8), 0.45).mul(hv.y.mul(-2).add(0.65)), n.add(vec3(0, 0.3, 0)), vec3(0.7, 0.95, 0.95).mul(silver).mul(D).mul(0.7).add(c.add(0.15).mul(stripe).mul(flash.mul(0.9).add(0.25)).mul(dark.mul(0.9).add(0.1)))); })(); out.push(new THREE.Mesh(copies(body, { aA: hA, aB: hB }), hm));

  // ---- A whale, a long way off, that goes slowly round. Its flanks carry the bass.
  const bP: number[] = [], bI: number[] = [], L = 44, M = 20; for (let i = 0; i <= L; i++) { const v = i / L, fat = Math.pow(Math.sin(Math.PI * Math.min(1, Math.pow(v, 0.62) * 1.0)), 0.75) * (1 - 0.35 * v) + 0.06 * (1 - v) * Math.sign(v); for (let j = 0; j < M; j++) { const a = (j / M) * TAU, y = Math.sin(a); bP.push(Math.cos(a) * fat * 1.75, y * fat * (y < 0 ? 1.75 : 1.35) + (v > 0.6 ? (v - 0.6) * 1.2 : 0), 9 - v * 20); if (i < L) { const p = i * M + j, o = i * M + ((j + 1) % M); bI.push(p, o, p + M, o, o + M, p + M); } } }
  const fin = (o: number[][]) => { const f = bP.length / 3; for (const p of o) bP.push(...p); for (let i = 1; i < o.length - 1; i++) bI.push(f, f + i, f + i + 1); }; for (const s_ of [-1, 1]) { fin([[0, 0.45, -10], [s_ * 1.6, 0.45, -10.4], [s_ * 3.6, 0.5, -12.4], [s_ * 1.7, 0.45, -12], [0, 0.45, -11.6]]); fin([[s_ * 1.3, -0.9, 4.6], [s_ * 3.2, -1.7, 3.1], [s_ * 5.2, -2.5, 0.6], [s_ * 3.3, -1.9, 1.4], [s_ * 1.4, -1, 2.9]]); }
  const bg = new THREE.BufferGeometry(); bg.setAttribute('position', new THREE.Float32BufferAttribute(bP, 3)); bg.setIndex(bI); bg.computeVertexNormals();
  const bm = solid(THREE.DoubleSide), ba = t.mul(0.035).add(5.2), bp = positionGeometry, bf = vec2(cos(ba), sin(ba)), turn = (p: any) => vec3(p.x.mul(bf.y).add(p.z.mul(bf.x)), p.y, p.z.mul(bf.y).sub(p.x.mul(bf.x))), stroke = sin(t.mul(0.75).add(bp.z.mul(0.16))).mul(pow(bp.z.sub(9).mul(-0.05), 2)).mul(1.9), bn = varying(turn(normalGeometry), 'vN'), bv = varying(bp, 'vP');
  bm.positionNode = turn(bp.add(vec3(0, stroke, 0))).mul(1.5).mul(grown(on)).add(vec3(sin(ba).mul(58), sin(t.mul(0.11)).mul(3).add(13), cos(ba).mul(-58)));
  bm.colorNode = (() => { const n = normalize(bn), pale = smoothstep(-0.3, -0.9, bv.y), pleat = smoothstep(0.2, 0.5, abs(fract(atan(bv.x, bv.y).mul(7)).sub(0.5))).mul(pale).mul(step(-1, bv.z)), row = floor(bv.z.add(12).mul(0.9)), dots = smoothstep(0.36, 0.2, length(vec2(fract(bv.z.add(12).mul(0.9)).sub(0.5), bv.y.sub(0.1).sub(sin(bv.z.mul(0.5)).mul(0.25)).mul(1.5)))), l = S.band(row.mod(6)).x; return wet(mix(vec3(0.08, 0.13, 0.19), vec3(0.4, 0.45, 0.46), pale).mul(pleat.mul(-0.4).add(1)), n, hue(row.mul(0.03).add(0.1)).add(0.1).mul(dots).mul(l.mul(1.5).add(0.15)).mul(2).add(hue(0.5).mul(pow(abs(n.y).oneMinus(), 3)).mul(dark).mul(0.05))); })(); out.push(new THREE.Mesh(bg, bm));

  // ---- Shafts of sunlight.
  const rA: number[] = [], rB: number[] = []; for (let i = 0; i < 20; i++) { const a = i * 2.39996, q = 9 + i * 2.6; rA.push(Math.sin(a) * q, Y, -Math.cos(a) * q, 0.9 + rnd() * 2.2 + q * 0.03); rB.push(rnd(), rnd(), 0, 0); }
  const rm = glowing(), ra = attribute('aA', 'vec4'), rb = attribute('aB', 'vec4'), rv = varying(positionGeometry.xy, 'vV'), rh = varying(rb.x, 'vH'), side = normalize(vec3(ra.z, 0, ra.x.negate()));
  rm.positionNode = ra.xyz.add(vec3(-0.31, 1, -0.38).mul(positionGeometry.y.mul(46))).add(side.mul(positionGeometry.x).mul(ra.w).mul(positionGeometry.y.mul(0.5).add(1)));
  rm.colorNode = vec3(0.35, 0.8, 0.72).mul(pow(cos(rv.x.mul(Math.PI)).max(0), 2)).mul(smoothstep(0, 0.25, rv.y)).mul(smoothstep(1, 0.5, rv.y)).mul(soft(vec2(rv.x.mul(0.5).add(rh), t.mul(0.021).add(rh))).r).mul(sin(t.mul(0.4).add(rh.mul(30))).mul(0.35).add(0.65)).mul(D.mul(D)).mul(0.17).mul(S.light).mul(on); out.push(new THREE.Mesh(copies(new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0), { aA: rA, aB: rB }), rm));

  // ---- Jellyfish. They squeeze on the beat, half of them on each, and each lights up on its own note. In the dark they are lamps.
  const jA: number[] = [], jB: number[] = [], eA: number[] = [], eB: number[] = [], eC: number[] = [];
  for (let i = 0; i < 30; i++) { const a = i * 2.39996 + 0.3, q = 5.5 + i * 1.75, big = i % 9 === 8 ? 3.6 + q * 0.03 : (0.38 + rnd() * 0.55) * (1 + q * 0.025), x = Math.sin(a) * q, z = -Math.cos(a) * q, y = Y + 1.6 + big * 2.4 + rnd() * (3 + q * 0.16), h = rnd(); jA.push(x, y, z, big); jB.push(h, 12 + ((i * 5) % 12), i % 2, 0); for (let k = 0; k < 18; k++) { eA.push(x, y, z, big); eB.push(h, 12 + ((i * 5) % 12), i % 2, 0); eC.push((k / 18) * TAU, k % 3 === 0 ? 1 : 0, rnd(), 1.5 + rnd() * 1.9); } }
  const squeeze = (b: any) => { const k = sin(F.cog.add(b.z).mul(Math.PI / 2)); return k.mul(k); }, floats = (a: any, b: any) => a.xyz.add(vec3(sin(t.mul(0.21).add(b.x.mul(20))).mul(0.5), sin(t.mul(0.29).add(b.x.mul(9))).mul(0.35).add(squeeze(b).mul(0.16)), cos(t.mul(0.18).add(b.x.mul(31))).mul(0.5)).mul(a.w.mul(0.6).add(0.5)));
  const tip = (p: any, b: any) => { const a1 = sin(b.x.mul(50)).mul(0.3), a2 = cos(b.x.mul(70)).mul(0.3), y = p.y.mul(cos(a1)).sub(p.z.mul(sin(a1))), z = p.y.mul(sin(a1)).add(p.z.mul(cos(a1))); return vec3(p.x.mul(cos(a2)).sub(y.mul(sin(a2))), p.x.mul(sin(a2)).add(y.mul(cos(a2))), z); };
  const bell = new THREE.PlaneGeometry(1, 1, 28, 12), jm = veiled(), ja = attribute('aA', 'vec4'), jb = attribute('aB', 'vec4'), ju = positionGeometry.x.add(0.5), jv = float(0.5).sub(positionGeometry.y), jk = squeeze(jb), jr = sin(jv.mul(1.9)).mul(jk.mul(jv).mul(-0.3).add(1)).mul(sin(ju.mul(TAU * 8)).mul(smoothstep(0.75, 1, jv)).mul(0.05).add(1)), jy = cos(jv.mul(1.75)).mul(jk.mul(0.22).add(0.72)), jp = vec3(cos(ju.mul(TAU)).mul(jr), jy, sin(ju.mul(TAU)).mul(jr)), jc = varying(vec4(ju, jv, jb.x, F.rings(jb.y, 0.9)), 'vJ'), jn = varying(tip(vec3(jp.x, jp.y.mul(1.2).add(0.1), jp.z), jb), 'vN');
  jm.positionNode = tip(jp, jb).mul(ja.w).mul(grown(on)).add(floats(ja, jb));
  jm.colorNode = (() => { const n = normalize(jn), v = positionWorld.sub(cameraPosition), d = length(v), rim = pow(abs(dot(n, normalize(v))).oneMinus().clamp(0, 1), 2), c = hue(jc.z.mul(0.5).add(0.1)), c2 = hue(jc.z.mul(0.5).add(0.35)), ribs = pow(cos(jc.x.mul(TAU * 8)).abs(), 9).mul(smoothstep(0.1, 0.5, jc.y)), clover = smoothstep(0.1, 0, abs(length(vec2(fract(jc.x.mul(4)).sub(0.5).mul(1.1), jc.y.sub(0.34).mul(2.6))).sub(0.27))), hem = smoothstep(0.88, 1, jc.y), lamp = jc.w.mul(1.5).add(dark.mul(0.55)).add(0.16), fade = d.mul(-0.0125).exp(); return vec4(c.mul(rim.mul(0.85).add(0.12)).add(c2.add(0.15).mul(clover.mul(0.9).add(ribs.mul(0.35)).add(hem.mul(0.6)))).mul(lamp).add(vec3(0.3, 0.6, 0.6).mul(D).mul(max(n.y, 0)).mul(0.22)).mul(fade).mul(S.light), rim.mul(0.35).add(0.12).mul(fade)); })(); const bells = new THREE.Mesh(copies(bell, { aA: jA, aB: jB }), jm); bells.renderOrder = 2; out.push(bells);
  const em = glowing(), ea = attribute('aA', 'vec4'), eb = attribute('aB', 'vec4'), ec = attribute('aC', 'vec4'), ev = positionGeometry.y.add(0.5).oneMinus(), ek = squeeze(eb), frill = ec.y, er = mix(ek.mul(-0.28).add(0.93), float(0.22), frill), long = mix(ec.w, ec.w.mul(0.62), frill), curl = vec2(sin(t.mul(0.9).add(ec.z.mul(9)).sub(ev.mul(4))), cos(t.mul(0.75).add(ec.z.mul(14)).sub(ev.mul(3.5)))).mul(ev).mul(0.2), eo = varying(vec4(positionGeometry.x, ev, eb.x, F.climbs(ev.mul(3), eb.y, 2.6, 1.2)), 'vE'), ef = varying(frill, 'vF');
  em.positionNode = (() => { const wide = mix(float(0.02), sin(ev.mul(26).add(t)).mul(0.03).add(0.13), frill).mul(ev.mul(-0.7).add(1)), q = vec3(cos(ec.x).mul(er.mul(ev.mul(-0.25).add(1))).add(curl.x).sub(sin(ec.x).mul(positionGeometry.x).mul(wide).mul(2)), ev.negate().mul(long).mul(ek.mul(-0.12).add(1)).add(mix(float(-0.13), float(0.25), frill)), sin(ec.x).mul(er.mul(ev.mul(-0.25).add(1))).add(curl.y).add(cos(ec.x).mul(positionGeometry.x).mul(wide).mul(2))); return tip(q, eb).mul(ea.w).mul(grown(on)).add(floats(ea, eb)); })();
  em.colorNode = (() => { const d = length(positionWorld.sub(cameraPosition)), bead = smoothstep(0.35, 0.1, abs(fract(eo.y.mul(17)).sub(0.5))).mul(0.7).add(0.3), c = hue(eo.z.mul(0.5).add(mix(0.1, 0.35, ef))); return c.add(0.08).mul(mix(bead, float(0.35), ef)).mul(eo.y.oneMinus()).mul(eo.w.mul(1.4).add(dark.mul(0.5)).add(0.12)).mul(smoothstep(0.5, 0.25, abs(eo.x))).mul(d.mul(-0.0125).exp()).mul(0.8).mul(S.light); })(); const arms = new THREE.Mesh(copies(new THREE.PlaneGeometry(1, 1, 1, 16), { aA: eA, aB: eB, aC: eC }), em); arms.renderOrder = 2; out.push(arms);

  // ---- And small lights adrift everywhere, which answer the hats in the dark and are only dust in the sun.
  const dA: number[] = []; for (let i = 0; i < 700; i++) { const a = rnd() * TAU, q = 1.6 + 40 * Math.pow(rnd(), 1.1); dA.push(Math.sin(a) * q, Y + 0.3 + rnd() * (4 + q * 0.4), -Math.cos(a) * q, rnd()); }
  const om = glowing(), oa = attribute('aA', 'vec4'), oh = oa.w.mul(6.28), right = cameraWorldMatrix.mul(vec4(1, 0, 0, 0)).xyz, above = cameraWorldMatrix.mul(vec4(0, 1, 0, 0)).xyz, ov = varying(positionGeometry.xy, 'vV'), ol = varying(F.rings(float(5).add(step(0.5, oa.w)), 3).mul(1.2).add(0.1).mul(dark).add(D.mul(0.07)), 'vL'), oc = varying(oa.w, 'vC');
  om.positionNode = oa.xyz.add(vec3(sin(t.mul(0.17).add(oh)), sin(t.mul(0.23).add(oh.mul(3))), cos(t.mul(0.14).add(oh.mul(7)))).mul(0.5)).add(right.mul(positionGeometry.x).add(above.mul(positionGeometry.y)).mul(length(oa.xz).mul(0.0035).add(0.035)).mul(grown(on)));
  om.colorNode = mix(hue(oc.mul(0.3).add(0.4)), vec3(0.5, 0.9, 1), 0.4).mul(exp(length(ov).mul(-7)).mul(smoothstep(0.5, 0.3, length(ov)))).mul(ol).mul(2.6).mul(S.light); const motes = new THREE.Mesh(copies(new THREE.PlaneGeometry(1, 1), { aA: dA }), om); motes.renderOrder = 2; out.push(motes);
  return out;
};

// ------------------------------------------------------------------ cities
/** Three cities from the same parts (and so the same shaders): blocks, roofs, signs, traffic, a train, and the ground. In all of them a building is an instrument: its windows are a level meter, its edges light on its own note, and the kick runs up it. */
const city = (kind: 'neon' | 'hill' | 'above'): Form['make'] => (F, S, on) => {
  const Y = S.floor, t = S.t, hill = kind === 'hill', above = kind === 'above', rnd = (() => { let k = hill ? 211 : above ? 97 : 53; return () => chance(k++ * 1.61); })(), hue = (k: any) => S.paint(S.hue.add(k)), KIND = uniform(hill ? 1 : above ? 2 : 0), isHill = step(0.5, KIND).mul(step(KIND, 1.5));
  const land = (x: number, z: number) => { const q = Math.hypot(x, z); return hill ? Y + Math.max(0, ease((q - 2) / 130) - ease(12 / 130)) * (78 + 20 * Math.sin(Math.atan2(x, z) * 3 + 1) + 7 * Math.sin(Math.atan2(x, z) * 7)) : Y; };
  // Each block: where (x, z), how wide and deep; its foot, its height (below 0: it hangs), which way it faces, its own number; its band, its note, how brightly it is lit at all, and its colour.
  const A: number[] = [], B: number[] = [], C: number[] = [], RA: number[] = [], RB: number[] = [], RC: number[] = [], SA: number[] = [], SB: number[] = [], SC: number[] = [], KA: number[] = [], KB: number[] = [], KC: number[] = [];
  const block = (x: number, y: number, z: number, w: number, d: number, h: number, turn: number, id: number, band: number, line: number, col: number) => { A.push(x, z, w, d); B.push(y, h, turn, id); C.push(band, line, 0, col); };
  const taken: number[][] = [], free = (x: number, z: number, r: number) => !taken.some(o => Math.hypot(o[0] - x, o[1] - z) < o[2] + r) && (taken.push([x, z, r]), true);
  if (hill) {
    // Houses in rows along the slope, all turned to the square; here and there a tower with a bell in it.
    for (let row = 0; row < 15; row++) { const q0 = 17 + row * 6.4 + row * row * 0.1; for (let a = rnd() * 0.3, end = a + TAU - 0.12; a < end;) {
      const w = (3.6 + rnd() * 3.2) * (1 + row * 0.03), q = q0 + rnd() * 2.2, x = Math.sin(a) * q, z = -Math.cos(a) * q, lane = rnd() < 0.16, n = A.length / 4; a += (w * (lane ? 1.7 : 1.02)) / q; if (lane && row % 2) continue;
      const y = land(x, z) - 3, tower = rnd() < 0.035 && row > 0, h = (tower ? 15 + rnd() * 9 : (3.4 + rnd() * 3.6) * (1 + row * 0.04)) + 3, d = tower ? w * 0.7 : 5 + rnd() * 2, W = tower ? w * 0.7 : w, id = rnd(), line = 12 + (n * 7) % 12; block(x, y, z, W, d, h, a - w / q / 2, id, n % 20, line, rnd());
      if (tower) { KA.push(x, z, W * 0.74, d * 0.74); KB.push(y + h, W * 1.5, a - w / q / 2, id); KC.push(n % 20, 7 + (n % 5), 1, rnd()); } else { RA.push(x, z, W * 1.06, d * 1.12); RB.push(y + h, 1.6 + rnd() * 1.5, a - w / q / 2, id); RC.push(n % 20, line, 1, rnd()); }
    } }
  } else {
    for (let i = 0; i < 2600 && A.length < 4 * (above ? 300 : 340); i++) {
      const n = A.length / 4, a = rnd() * TAU, q = (above ? 40 : 30) + 200 * Math.pow(rnd(), 1.35), w = 6 + rnd() * 6 + q * 0.035, d = 6 + rnd() * 6 + q * 0.035, x = Math.sin(a) * q, z = -Math.cos(a) * q, turn = above ? a : Math.round(a / (Math.PI / 2)) * (Math.PI / 2); if (!free(x, z, Math.max(w, d) * 0.62)) continue;
      const h = (8 + Math.pow(rnd(), 1.9) * 66) * (0.5 + q * 0.0085), id = rnd(), band = (n * 7) % 20, line = 12 + (n * 5) % 12, col = rnd();
      if (above) {
        // Each tower in steps, with a spire; and over your head its fellow, hanging from a ceiling of its own.
        for (const [up, far_] of [[1, 0], [-1, 96]]) { let y = Y + far_, W = w, D_ = d, H = h * (up < 0 ? 0.62 : 1) * 0.52; for (let k = 0; k < 3; k++) { block(x, y, z, W, D_, H * up, turn, id, band, line, col); y += H * up; W *= 0.7; D_ *= 0.7; H *= 0.58; } KA.push(x, z, W * 0.7, D_ * 0.7); KB.push(y, h * 0.16 * up, turn, id); KC.push(band, line, 1, col); }
      } else {
        block(x, Y, z, w, d, h, turn, id, band, line, col); if (rnd() < 0.5) block(x, Y + h, z, w * 0.6, d * 0.6, h * 0.16, turn, id, band, line, col);
        // Signs: standing out from a corner, or flat on the front.
        if (q < 120) for (let k = 0, m = 2 + Math.floor(rnd() * 4); k < m; k++) { const tall = rnd() < 0.6, hh = tall ? 6 + rnd() * 9 : 2 + rnd() * 2.2, ww = tall ? 1.6 + rnd() * 1.1 : 5 + rnd() * 5, y = Y + 3.5 + rnd() * Math.max(0, Math.min(h - hh - 4, 26)), c = Math.cos(turn), s_ = Math.sin(turn), inX = Math.abs(s_) > 0.5 ? Math.sign(-x) : 0, inZ = Math.abs(s_) > 0.5 ? 0 : Math.sign(-z), halfIn = inX ? d / 2 : d / 2, side = (rnd() - 0.5) * w * 0.7; void c; const px = x + inX * (halfIn + (tall ? ww / 2 : 0.25)) + (inZ ? side : 0), pz = z + inZ * (halfIn + (tall ? ww / 2 : 0.25)) + (inX ? side : 0), face = tall ? (inX ? 0 : Math.PI / 2) : inX ? Math.PI / 2 : 0; SA.push(px, y, pz, face); SB.push(ww, hh, rnd() * 90, 12 + ((n + k * 5) % 12)); SC.push(rnd(), tall ? 1 : 0, rnd() < 0.3 ? 1 : 0, 0); }
      }
    }
  }
  const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), gable = new THREE.BufferGeometry(); { const f = (...v: number[]) => v, a = f(-0.5, 0, 0.5), b = f(0.5, 0, 0.5), c = f(0.5, 0, -0.5), d = f(-0.5, 0, -0.5), e = f(-0.5, 1, 0), g = f(0.5, 1, 0); gable.setAttribute('position', new THREE.Float32BufferAttribute([a, b, g, a, g, e, c, d, e, c, e, g, b, c, g, d, a, e].flat(), 3)); gable.computeVertexNormals(); }
  const haze = (c: any, d: any, y: any) => mix(c, mix(hue(0.5), hue(0.1), S.band(1).x.mul(0.5)).mul(exp(y.sub(Y).max(0).mul(-0.022))).mul(0.085), d.mul(mix(0.0048, 0.0038, isHill)).negate().exp().oneMinus());
  const rise = (id: any) => smoothstep(id.mul(0.5), id.mul(0.5).add(0.5), on);
  const walls = (shape: THREE.BufferGeometry, a_: number[], b_: number[], c_: number[], roof: boolean) => {
    const m = solid(roof ? THREE.DoubleSide : THREE.DoubleSide), a = attribute('aA', 'vec4'), b = attribute('aB', 'vec4'), c = attribute('aC', 'vec4'), cs = cos(b.z), sn = sin(b.z), turn = (p: any) => vec3(p.x.mul(cs).sub(p.z.mul(sn)), p.y, p.x.mul(sn).add(p.z.mul(cs))), size = vec3(a.z, b.y, a.w), p = positionGeometry.mul(size), v = varying(vec4(p, b.w), 'vP'), n0 = varying(normalGeometry, 'vN'), nw = varying(turn(vec3(normalGeometry.x, normalGeometry.y.mul(sign(b.y)), normalGeometry.z)), 'vW'), k = varying(c, 'vC'), sz = varying(vec3(a.z, b.y, a.w), 'vS'), foot = varying(b.x, 'vF');
    // (Those on the ground come up out of it, and those above come down.)
    m.positionNode = turn(p.mul(vec3(1, rise(b.w), 1))).add(vec3(a.x, mix(select(b.y.lessThan(0), float(Y + 96), float(Y)), b.x, rise(b.w)), a.y));
    m.colorNode = Fn(() => {
      const n = normalize(nw), w = positionWorld, d = length(w.sub(cameraPosition)), face = step(0.5, abs(n0.x)), u = mix(v.x, v.z, face), wide = mix(sz.x, sz.z, face), high = abs(v.y), lid = step(0.5, abs(n0.y)), id = v.w, line = floor(k.y.add(0.5)), note = F.rings(line, 1.2), level = S.band(floor(k.x.add(0.5))), sky = n.y.mul(0.35).add(0.5).add(dot(n, normalize(vec3(-0.5, 0.2, 0.6))).mul(0.25));
      const beat = F.runs.element(int(floor(id.mul(2.99)))), alt = abs(w.y.sub(Y)), climb = (age: any, e: any) => { const x = alt.sub(age.mul(46)); return exp(x.mul(x).mul(-0.02)).mul(e).mul(exp(age.mul(-1.3))); }, kick = climb(beat.x, beat.y).add(climb(beat.z, beat.w));
      if (roof) {
        const tile = smoothstep(0.12, 0.3, abs(fract(v.y.mul(3.2)).sub(0.5))).mul(0.35).add(0.65), col = mix(hue(k.w.mul(0.2).add(0.1)).mul(0.25).add(vec3(0.03, 0.03, 0.045)), vec3(0.33, 0.12, 0.07).mul(k.w.mul(0.5).add(0.65)).mul(tile), isHill), lamp = smoothstep(0.55, 1, v.y.div(sz.y)).mul(note).mul(isHill.oneMinus().mul(1.1).add(0.3));
        return haze(col.mul(sky).mul(0.5).add(hue(0.3).mul(0.03).mul(n.y.max(0))).add(hue(k.w.mul(0.3)).add(0.1).mul(lamp)), d, w.y).mul(S.light);
      }
      // Windows. Small and crooked, warm, with a cross in each in the old town; in the others, grids of several makes.
      const make = floor(id.mul(3.99)), cw = mix(select(make.lessThan(1), float(0.95), select(make.lessThan(2), float(1.7), float(0.7))), float(1.15), isHill), ch = mix(select(make.lessThan(1), float(1.35), select(make.lessThan(2), float(1.05), float(1.9))), float(1.75), isHill), nx = floor(wide.div(cw)).max(1), gx = u.div(wide).add(0.5).mul(nx), gy = high.div(ch), ix = floor(gx), iy = floor(gy), fx = fract(gx).sub(0.5), fy = fract(gy).sub(0.5), aa = max(fwidth(gx), fwidth(gy)), soften = smoothstep(0.75, 0.25, aa);
      const r1 = hash(ix.add(iy.mul(57)).add(floor(id.mul(4001)).mul(13)).add(face.mul(7)).add(sign(n0.x.add(n0.z)).mul(3)).add(1000)), r2 = fract(r1.mul(77.7)), ww = mix(select(make.lessThan(1), float(0.33), select(make.lessThan(2), float(0.46), float(0.3))), float(0.25), isHill), wh = mix(float(0.36), float(0.31), isHill), pane = smoothstep(aa.add(0.03), 0, abs(fx).sub(ww)).mul(smoothstep(aa.add(0.03), 0, abs(fy).sub(wh))), bars = mix(float(1), smoothstep(0.015, 0.045, abs(fx)).mul(smoothstep(0.015, 0.045, abs(fy.sub(0.04)))), isHill.mul(soften));
      // A few people are always up. The rest of the lights go up the building like a level meter.
      const up = high.div(abs(sz.y)), meter = step(up, level.x.mul(0.95)), home = step(mix(0.72, 0.5, isHill), r1), held = smoothstep(0.035, 0.015, abs(up.sub(level.y.mul(0.95)))), ups = meter.mul(step(0.35, r2)).mul(r2.mul(0.6).add(0.45)), warm = mix(vec3(1, 0.58, 0.22), vec3(1, 0.8, 0.5), r2), colour = mix(mix(hue(k.w.mul(0.45).add(up.mul(0.25))), warm, home.mul(0.55)), mix(warm, hue(k.w.mul(0.5)), meter.mul(0.35)), isHill);
      const glow = colour.mul(home.mul(0.42).add(ups.mul(mix(1, 0.85, isHill))).add(held.mul(0.5))).mul(mix(float(0.42), pane, soften)).mul(bars).mul(lid.oneMinus()).mul(step(mix(0.6, 1.3, isHill), high.sub(isHill.mul(1.8))));
      const stone = soft(vec2(u, high).mul(0.07).add(id)), wall = mix(vec3(0.03, 0.034, 0.05).add(hue(k.w.mul(0.3)).mul(0.012)), mix(mix(vec3(0.42, 0.27, 0.14), vec3(0.3, 0.17, 0.14), step(0.4, k.w)), vec3(0.22, 0.25, 0.32), step(0.72, k.w)).mul(stone.g.mul(0.7).add(0.5)).mul(0.42), isHill).mul(sky).mul(pane.mul(-0.75).add(1));
      // Its edges, drawn in light on its own note.
      const edge = smoothstep(0.34, 0.1, wide.mul(0.5).sub(abs(u))).max(smoothstep(0.34, 0.1, abs(sz.y).sub(high))).mul(lid.oneMinus()).mul(d.mul(-0.004).exp());
      return haze(wall.add(glow).add(hue(k.w.mul(0.45).add(0.3)).add(0.08).mul(edge).mul(note.mul(mix(1.7, 0.45, isHill)).add(mix(0.2, 0, isHill)))).add(hue(0.1).add(0.05).mul(kick).mul(mix(0.3, 0.16, isHill)).mul(stone.r.add(0.4)).mul(lid.oneMinus())), d, w.y).mul(S.light);
    })();
    return new THREE.Mesh(copies(shape, { aA: a_, aB: b_, aC: c_ }), m);
  };
  const out: THREE.Mesh[] = [walls(box, A, B, C, false)]; if (RA.length) out.push(walls(gable, RA, RB, RC, true)); if (KA.length) out.push(walls(new THREE.ConeGeometry(0.72, 1, hill ? 4 : 6).translate(0, 0.5, 0), KA, KB, KC, true));

  // ---- The ground: wet stone, in which every light of the town stands on its head as a long streak.
  const g = solid(THREE.DoubleSide), w = positionWorld, gd = length(w.xz), v = w.sub(cameraPosition), eye = normalize(v), gq = soft(w.xz.mul(0.043)), gf = soft(w.xz.mul(0.41));
  const ground = (top: boolean) => { const m = top ? solid(THREE.DoubleSide) : g; m.colorNode = Fn(() => {
    Discard(on.lessThan(hash(floor(w.x.mul(1.5)).mul(151).add(floor(w.z.mul(1.5)).mul(313)).add(70000)).mul(0.7).add(0.02)));
    const cell = w.xz.div(mix(1.2, 0.34, isHill)).add(vec2(floor(w.z.div(mix(1.2, 0.34, isHill))).mul(0.5), 0)), aa = fwidth(cell.x).add(fwidth(cell.y)), joint = smoothstep(0.5, 0.43, max(abs(fract(cell.x).sub(0.5)), abs(fract(cell.y).sub(0.5)))), slab = mix(joint.mul(0.6).add(0.4), float(0.85), smoothstep(0.15, 0.6, aa)), tone = hash(floor(cell.x).mul(37).add(floor(cell.y).mul(91)).add(50000)).mul(0.35).add(0.75);
    const wetness = smoothstep(0.35, 0.62, gq.r).mul(mix(1, 0.45, isHill)), f = pow(eye.y.abs().oneMinus(), 3).mul(0.9).add(0.06), a = atan(w.x.add(eye.x.mul(16)), w.z.add(eye.z.mul(16))).mul(15).add(gf.r.sub(0.5).mul(0.55)), i = floor(a), streak = smoothstep(0.5, 0.12, abs(fract(a).sub(0.5))), lit = S.band(i.add(200).mul(7).mod(20)).x.mul(0.85).add(0.1), reach_ = gf.g.mul(0.7).add(0.5), mirror = mix(hue(hash(i.add(900)).mul(0.5)), vec3(1, 0.6, 0.28), isHill.mul(0.7)).mul(streak).mul(lit).mul(f).mul(reach_).mul(wetness.mul(0.85).add(0.15));
    // (Overhead it is too far off for paving to show.)
    if (top) return haze(vec3(0.028, 0.03, 0.038).mul(0.68).mul(gf.g.mul(0.5).add(0.6)).add(mirror).add(hue(0.1).mul(F.spread(w.x, w.z)).mul(0.1)), gd, w.y).mul(S.light);
    const dropAt = floor(w.xz.mul(1.3)), h = hash(dropAt.x.add(500).mul(71).add(dropAt.y.add(500).mul(211))), age = fract(t.mul(0.9).add(h.mul(13))), drop_ = smoothstep(0.045, 0, abs(length(fract(w.xz.mul(1.3)).sub(0.5)).sub(age.mul(0.42)))).mul(age.oneMinus()).mul(step(0.45, h)).mul(exp(gd.mul(-0.12))).mul(isHill.oneMinus()).mul(step(KIND, 0.5));
    return haze(mix(vec3(0.028, 0.03, 0.038), vec3(0.13, 0.105, 0.085), isHill).mul(slab).mul(tone).mul(gf.g.mul(0.5).add(0.6)).add(mirror).add(hue(0.5).mul(drop_).mul(wetness).mul(0.28)).add(hue(0.1).mul(F.spread(w.x, w.z)).mul(slab).mul(tone).mul(0.17)), gd, w.y).mul(S.light);
  })(); return m; };
  out.push(under(new THREE.Mesh(rolling(land, 110, 46, hill ? 260 : 430), ground(false)))); if (above) { const c = new THREE.Mesh(new THREE.CircleGeometry(330, 64).rotateX(Math.PI / 2).translate(0, Y + 96, 0), ground(true)); out.push(c); }

  // ---- Signs. The letters are made up as they are needed: five dots by seven, the same on the left as on the right.
  if (SA.length) {
    const m = solid(THREE.DoubleSide), a = attribute('aA', 'vec4'), b = attribute('aB', 'vec4'), c = attribute('aC', 'vec4'), q = varying(positionGeometry.xy.mul(b.xy), 'vQ'), sz = varying(vec4(b.xy, b.z, b.w), 'vS'), k = varying(c, 'vC'), x = positionGeometry.x.mul(b.x);
    m.positionNode = vec3(x.mul(cos(a.w)), positionGeometry.y.mul(b.y), x.mul(sin(a.w))).mul(smoothstep(0.6, 1, on)).add(a.xyz);
    m.colorNode = Fn(() => {
      const tall = k.y, s_ = mix(sz.y, sz.x, tall).mul(0.8), p = vec2(mix(q.x, q.x.add(s_.mul(0.5)), tall), mix(q.y.add(s_.mul(0.5)), q.y, tall)).div(s_), cell = floor(p), f = fract(p), which = cell.x.add(cell.y.mul(17)).add(floor(sz.z).mul(7)).add(200), gx = floor(f.x.mul(7)).sub(3), gy = floor(f.y.mul(9)), in_ = step(abs(gx), 2.5).mul(step(0.5, gy)).mul(step(gy, 7.5)), bit = step(0.47, hash(which.mul(97).add(abs(gx).mul(11)).add(gy.mul(29)))), dot_ = smoothstep(0.5, 0.36, max(abs(fract(f.x.mul(7)).sub(0.5)), abs(fract(f.y.mul(9)).sub(0.5))));
      const e = min(sz.x.mul(0.5).sub(abs(q.x)), sz.y.mul(0.5).sub(abs(q.y))), frame = smoothstep(0.03, 0.06, e).mul(smoothstep(0.17, 0.13, e)), inside = step(0.22, e), line = floor(sz.w.add(0.5)), note = F.rings(line, 1.1), faulty = mix(float(1), step(0.25, fract(sin(floor(t.mul(11)).mul(12.9).add(sz.z)).mul(437.5))), k.z.mul(0.6)), c1 = hue(k.x.mul(0.6)), c2 = hue(k.x.mul(0.6).add(0.45)), d = length(positionWorld.sub(cameraPosition));
      return haze(c1.mul(0.02).add(c1.add(0.12).mul(in_.mul(bit).mul(dot_).mul(inside)).mul(note.mul(1.9).add(0.42)).mul(faulty)).add(c2.add(0.05).mul(frame).mul(note.mul(1.2).add(0.5))), d, positionWorld.y).mul(S.light);
    })(); out.push(new THREE.Mesh(copies(new THREE.PlaneGeometry(1, 1), { aA: SA, aB: SB, aC: SC }), m));
  }

  // ---- Traffic: in the air between the towers, one way on each level; in the old town, lanterns let go over the roofs.
  const TA: number[] = [], TB: number[] = []; for (let i = 0; i < (hill ? 130 : 420); i++) { const lane = i % 7, q = hill ? 12 + 75 * rnd() : 16 + lane * 11 + (rnd() - 0.5) * 2; TA.push(q, hill ? 6 + rnd() * 44 : Y + 15 + lane * 7 + (rnd() - 0.5) * 1.2 + (above ? 8 : 0), rnd() * TAU, hill ? (rnd() - 0.5) * 0.012 : ((lane % 2 ? 1 : -1) * 7) / q); TB.push(rnd(), lane % 2, hill ? 1 : 0, rnd()); }
  const tm = glowing(), ta = attribute('aA', 'vec4'), tb = attribute('aB', 'vec4'), ang = ta.z.add(t.mul(ta.w)), at = vec3(sin(ang).mul(ta.x), ta.y.add(tb.z.mul(sin(t.mul(0.25).add(tb.x.mul(30)))).mul(0.8)), cos(ang).mul(ta.x).negate()), right = cameraWorldMatrix.mul(vec4(1, 0, 0, 0)).xyz, over = cameraWorldMatrix.mul(vec4(0, 1, 0, 0)).xyz, tq = varying(positionGeometry.xy, 'vQ'), tc = varying(vec4(tb.x, tb.y, tb.z, F.rings(float(5).add(step(0.5, tb.w)), 3)), 'vC');
  tm.positionNode = at.add(right.mul(positionGeometry.x).add(over.mul(positionGeometry.y)).mul(ta.x.mul(0.008).add(mix(0.5, 0.75, tb.z))).mul(grown(on)));
  tm.colorNode = (() => { const d = length(tq).mul(2), c = mix(mix(vec3(1, 0.9, 0.7), vec3(1, 0.16, 0.1), tc.y), mix(vec3(1, 0.5, 0.16), hue(tc.x.mul(0.4)), 0.35), tc.z); return c.mul(exp(d.mul(d).mul(-22)).mul(1.5).add(exp(d.mul(-4.5)).mul(0.28))).mul(smoothstep(1, 0.6, d)).mul(tc.w.mul(0.9).add(0.6)).mul(S.light); })(); const traffic = new THREE.Mesh(copies(new THREE.PlaneGeometry(1, 1), { aA: TA, aB: TB }), tm); traffic.renderOrder = 1;
  // ---- And a train, which goes round for ever on its viaduct: a carriage to each band, lit as loud as it is.
  if (!hill) {
    const R = 17.2, H = Y + 8.5, NA: number[] = []; for (let i = 0; i < 9; i++) NA.push(i * 0.36, i * 2, above ? -1 : 1, 0); const nm = solid(), na = attribute('aA', 'vec4'), a = t.mul(0.11).mul(na.z).sub(na.x.mul(na.z)).add(positionGeometry.x.mul(0.34)), q = varying(positionGeometry, 'vQ'), nn = varying(normalGeometry, 'vN'), l = varying(S.band(na.y).x, 'vL'), id = varying(na.y, 'vI');
    nm.positionNode = vec3(sin(a).mul(positionGeometry.z.mul(2.2).add(R)), positionGeometry.y.mul(2.5).add(H).sub(on.oneMinus().mul(22)), cos(a).mul(positionGeometry.z.mul(2.2).add(R)).negate());
    nm.colorNode = (() => { const side = step(0.5, abs(nn.z)), gx = q.x.add(0.5).mul(7), pane = smoothstep(0.42, 0.36, abs(fract(gx).sub(0.5))).mul(smoothstep(0.2, 0.17, abs(q.y.sub(0.62)))).mul(side), stripe = smoothstep(0.045, 0.03, abs(q.y.sub(0.27))).mul(side), c = hue(id.mul(0.03)); return vec3(0.07, 0.075, 0.09).mul(nn.y.mul(0.4).add(0.7)).add(mix(vec3(1, 0.8, 0.5), c, 0.35).mul(pane).mul(l.mul(1.1).add(0.3))).add(c.add(0.1).mul(stripe).mul(l.add(0.25))).mul(S.light); })(); out.push(new THREE.Mesh(copies(new THREE.BoxGeometry(1, 1, 1, 8, 1, 1).translate(0, 0.5, 0), { aA: NA }), nm));
    // (Its track: a beam on thin legs.)
    const beam: THREE.BufferGeometry[] = [new THREE.LatheGeometry([[R - 1.3, H - 0.9], [R + 1.3, H - 0.9], [R + 1.3, H - 0.1], [R - 1.3, H - 0.1], [R - 1.3, H - 0.9]].map(([x, y]) => new THREE.Vector2(x, y)), 96)]; for (let i = 0; i < 18; i++) { const c = (i / 18) * TAU; beam.push(new THREE.CylinderGeometry(0.22, 0.34, H - Y - 0.8, 8, 1).translate(Math.sin(c) * R, (H + Y - 0.8) / 2, Math.cos(c) * R)); } const bm = solid(THREE.DoubleSide), bn = varying(normalGeometry, 'vN');
    bm.positionNode = positionGeometry.sub(vec3(0, on.oneMinus().mul(22), 0)); bm.colorNode = vec3(0.04, 0.043, 0.055).mul(bn.y.mul(0.4).add(0.8)).add(hue(0.5).mul(pow(bn.y.abs().oneMinus(), 2)).mul(smoothstep(H - 0.3, H - 0.1, positionWorld.y)).mul(S.band(20).x.mul(0.5).add(0.1))).mul(S.light); out.push(new THREE.Mesh(mergeGeometries(beam), bm));
  }
  out.push(traffic); return out;
};

// ------------------------------------------------------------------ caustics
const water: Form['make'] = (F, S, on) => {
  const HIGH = 15, m = glowing(), g = new THREE.RingGeometry(0.5, 120, 72, 26).rotateX(Math.PI / 2);
  m.positionNode = Fn(() => { const p = positionGeometry, t = S.t, d = length(p.xz); return vec3(p.x, float(HIGH).add(sin(p.x.mul(0.31)).mul(sin(t.mul(0.7))).add(sin(p.z.mul(0.27).add(1)).mul(sin(t.mul(0.6).add(2)))).add(sin(p.x.mul(0.19).add(p.z.mul(0.23))).mul(sin(t.mul(0.9).add(4)))).mul(0.5)).sub(d.mul(d).mul(0.0007)), p.z); })();
  const p = positionWorld.xz, t = S.t, d = length(p);
  // Two nets of bright lines, each rocking on the spot; where they cross, the light is brought to a point.
  const sway = (k: number) => vec2(sin(t.mul(0.31 + k * 0.07).add(k)), cos(t.mul(0.27 + k * 0.05).add(k * 2))), a = soft(p.mul(0.011).add(sway(1).mul(0.02))), b = soft(p.mul(vec2(-0.013, 0.012)).add(sway(2).mul(0.02)));
  // (A net: where three waves, each across the last, add up to nothing. Bent by the soft noise, no two meshes are alike.)
  const mesh = (size: number, k: number, by: any) => { const q = p.mul(size).add(by.mul(3.2)).add(sway(k).mul(0.7)); let f = float(0); for (let i = 0; i < 3; i++) f = f.add(sin(q.x.mul(Math.cos(i * 2.1 + k)).add(q.y.mul(Math.sin(i * 2.1 + k))).add(sin(t.mul(0.5 + i * 0.13).add(i * 2 + k)).mul(0.9)))); return abs(f).div(3).oneMinus(); };
  const m1 = mesh(0.62, 1, a.rg), m2 = mesh(0.85, 2.3, b.gr), near = exp(d.mul(-0.035)), web = pow(m1, mix(float(4), float(9), near)).mul(0.6).add(pow(m2, mix(float(4), float(9), near)).mul(0.4)).add(pow(m1.mul(m2), 9).mul(1.6)).mul(0.5), net = pow(m1.mul(m2), 2).mul(0.3), up = exp(d.mul(-0.05)), lv = S.band(floor(a.g.mul(13)).add(6)).x;
  m.colorNode = S.paint(S.hue.add(0.5).add(a.r.mul(0.25))).mul(net.add(0.035).add(up.mul(0.1))).add(S.paint(S.hue.add(0.42).add(b.g.mul(0.2))).add(0.1).mul(web).mul(lv.mul(1.1).add(0.35))).mul(exp(d.mul(-0.019))).mul(smoothstep(118, 80, d)).mul(S.light).mul(on);
  // What gets through comes down in shafts.
  const A: number[] = [], B: number[] = []; for (let i = 0; i < 42; i++) { const a = i * 2.39996, r = 6 + 34 * Math.sqrt(chance(i + 3)); A.push(Math.sin(a) * r, -Math.cos(a) * r, 0.5 + chance(i) * 1.3, chance(i + 8)); B.push((i * 7) % 20, 0, 0, 0); }
  const x = glowing(), c = attribute('aA', 'vec4'), e = attribute('aB', 'vec4'), n = varying(normalGeometry, 'vN'); x.side = THREE.FrontSide;
  x.positionNode = Fn(() => { const y = positionGeometry.y, r = c.z.mul(y.mul(-0.7).add(1)), lean = vec2(0.2, 0.1).add(vec2(sin(t.mul(0.2).add(c.w.mul(9))), cos(t.mul(0.17).add(c.w.mul(7)))).mul(0.08)).mul(y.oneMinus()).mul(HIGH); return vec3(positionGeometry.x.mul(r).add(c.x).add(lean.x), mix(float(S.floor), float(HIGH - 0.5), y), positionGeometry.z.mul(r).add(c.y).add(lean.y)); })();
  const y = varying(positionGeometry.y, 'vY'), l2 = varying(S.band(e.x).x, 'vL'), eye = normalize(cameraPosition.sub(positionWorld)), face = abs(dot(normalize(vec3(n.x, 0, n.z)), normalize(vec3(eye.x, 0, eye.z))));
  x.colorNode = S.paint(S.hue.add(0.45).add(varying(c.w, 'vO').mul(0.2))).add(0.1).mul(pow(face, 3)).mul(pow(y, 1.3).mul(0.9).add(0.1)).mul(l2.mul(0.2).add(0.022)).mul(S.light).mul(on);
  return [new THREE.Mesh(g, m), new THREE.Mesh(copies(new THREE.CylinderGeometry(1, 1, 1, 14, 1, true).translate(0, 0.5, 0), { aA: A, aB: B }), x)];
};

// ------------------------------------------------------------------ fire
const fire: Form['make'] = (F, S, on) => {
  const SITES = 13, SHEETS = 5, A: number[] = [], B: number[] = [];
  for (let i = 0; i < SITES; i++) { const a = (i / SITES) * TAU + chance(i) * 0.25, d = [22, 38, 29, 55][i % 4], w = d * 0.5; for (let j = 0; j < SHEETS; j++) { const q = d + (SHEETS / 2 - j) * w * 0.09; A.push(Math.sin(a) * q, -Math.cos(a) * q, w, d * 0.75); B.push(a, j / SHEETS, i % 6, chance(i + 4)); } }
  const m = glowing(), a = attribute('aA', 'vec4'), b = attribute('aB', 'vec4');
  m.positionNode = Fn(() => { const p = positionGeometry, c = cos(b.x), s = sin(b.x), x = p.x.mul(a.z), y = p.y.mul(a.w); return vec3(x.mul(c).add(a.x), y.add(S.floor), x.mul(s).add(a.y)); })();
  const u = varying(positionGeometry.x, 'vX'), y = varying(positionGeometry.y, 'vY'), v = varying(b, 'vB'), lv = varying(S.band(b.z).x.mul(0.75).add(S.band(20).x.mul(0.2)), 'vL'), t = S.t;
  m.colorNode = Fn(() => {
    const slow = softSharp(vec2(u.mul(0.33).add(v.w).add(v.y.mul(0.21)), y.mul(0.3).sub(fract(t.mul(0.23).add(v.y.mul(0.3)))))), fine = softSharp(vec2(u.mul(0.9).add(v.w.mul(3)).add(slow.r.mul(0.12)), y.mul(0.62).sub(fract(t.mul(0.47))).add(v.y.mul(0.37))));
    const tall = lv.mul(0.72).add(0.24), side = abs(u).mul(2), body = slow.r.mul(0.62).add(fine.g.mul(0.5)).sub(y.div(tall).mul(0.62)).sub(pow(side, 3).mul(0.6)), k = pow(smoothstep(0.1, 0.95, body), 1.5);
    Discard(k.lessThan(0.004));
    return mix(S.paint(S.hue.add(0.12).sub(y.mul(0.12))), S.paint(S.hue.add(0.24)).add(0.15), smoothstep(0.6, 1, k).mul(0.6)).mul(k).mul(0.42).mul(smoothstep(0, 0.05, y)).mul(lv.mul(0.9).add(0.4)).mul(S.light).mul(on);
  })();
  return [new THREE.Mesh(copies(new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0), { aA: A, aB: B }), m)];
};

// ------------------------------------------------------------------ nebula
const clouds: Form['make'] = (F, S, on) => [[150, 0.0042, 0, 0.8], [75, 0.0078, 0.37, 0.6], [36, 0.0135, 0.71, 0.42]].map(([R, k, own, thick], i) => {
  const m = veiled(), g = new THREE.IcosahedronGeometry(R, 12);
  // (Each layer bulges in and out, so that no cloud is the same way off all along.)
  m.positionNode = Fn(() => { const p = positionGeometry, n = p.div(R); return p.mul(sin(n.x.mul(4.1).add(own * 9)).mul(sin(n.z.mul(3.7).add(own * 5))).mul(0.2).add(1)); })();
  m.fragmentNode = Fn(() => {
    const p = positionWorld.mul(k).add(own).toVar(), t = S.t, n = normalize(positionWorld), w = vec3(sin(t.mul(0.05).add(own * 7)), cos(t.mul(0.041)), sin(t.mul(0.047).add(2))).mul(0.03);
    const a = softSharp(p.xy.add(w.xy)).r, b = softSharp(p.zy.mul(1.1).add(w.zy)).g, c = softSharp(p.xz.mul(2.7).sub(w.xz)).r, body = a.add(b).mul(0.5).add(c.sub(0.5).mul(0.35));
    const d = smoothstep(0.52, 0.82, body).mul(smoothstep(-0.32, 0.02, n.y)).toVar(); Discard(d.lessThan(0.006));
    const lv = S.band(floor(a.mul(6.9)).add(6 + i * 4)).x, deep = smoothstep(0.55, 0.9, body), col = mix(S.paint(S.hue.add(own * 0.5).add(a.mul(0.3))), S.paint(S.hue.add(own * 0.5 + 0.3)), deep);
    return vec4(col.mul(d).mul(lv.mul(deep).mul(0.85).add(0.1).add(b.mul(0.1))).mul(S.light), d.mul(thick * 0.75)).mul(on);
  })();
  const x = new THREE.Mesh(g, m); m.side = THREE.BackSide; x.renderOrder = -3 + i * 0.1; return x;
});

// ------------------------------------------------------------------ galaxy
/** Each one: how many stars, how big (m), which way and how high it is, how far off, its two tilts, how fast it goes round, its colour. */
const WHEELS = [[17000, 44, -0.3, 0.5, 92, 0.75, 0.35, 0.075, 0], [6000, 30, 1.35, 0.34, 118, 1.15, -0.5, -0.12, 0.3], [6000, 38, 2.7, 0.62, 120, 0.35, 0.7, 0.1, 0.55], [4500, 24, -1.75, 0.25, 105, 1.3, 0.9, 0.16, 0.75], [3000, 17, 0.55, 0.95, 110, 0.5, -0.9, -0.18, 0.15], [2800, 17, -2.5, 0.8, 100, 0.95, 0.2, 0.17, 0.42]];
const wheels = (WHEELS: number[][]): Form['make'] => (F, S, on) => {
  const m = glowing(), g = new THREE.InstancedBufferGeometry(), id = uint(instanceIndex), h = (k: number) => hash(id.add(uint(k))), hue = varyingProperty('float', 'vH'), lit = varyingProperty('float', 'vW');
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1.74, -1, 0, 1.74, -1, 0, 0, 2, 0], 3)); g.instanceCount = WHEELS.reduce((n, w) => n + w[0], 0);
  const turned = (w: number[]) => new THREE.Matrix4().makeRotationY(-w[2]).multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(w[5], 0, w[6])));
  const axis = (k: number, size: number) => uniformArray(WHEELS.map(w => { const v = new THREE.Vector3().setFromMatrixColumn(turned(w), k); return new THREE.Vector4(v.x, v.y, v.z, w[size]); })), X = axis(0, 1), Y = axis(1, 7), Z = axis(2, 8);
  const at = uniformArray(WHEELS.map(w => new THREE.Vector4(Math.sin(w[2]) * Math.cos(w[3]) * w[4], Math.sin(w[3]) * w[4], -Math.cos(w[2]) * Math.cos(w[3]) * w[4], w[4] / 92)));
  m.positionNode = Fn(() => {
    let n = 0, mine: any = int(0); for (const w of WHEELS.slice(0, -1)) { n += w[0]; mine = mine.add(select(id.greaterThanEqual(uint(n)), int(1), int(0))); } const wheel = mine.toVar(), x = X.element(wheel), yy = Y.element(wheel), z = Z.element(wheel), o = at.element(wheel);
    // Two or three arms, and dust between them. The arms go round all in one piece, as real ones do (if the middle went faster, they would wind up into a plain disc in a few
    // minutes), moved on a little by each beat.
    const q = h(11), r = pow(q, 0.72).add(0.015), arms = select(wheel.mod(2).equal(int(0)), float(3), float(2)), arm = floor(h(23).mul(arms)), loose = h(37).sub(0.5), stray = loose.mul(loose).mul(loose).mul(8).mul(mix(float(1), float(3), step(0.78, h(41)))), heart = step(0.83, h(53)), go = S.t.mul(yy.w).add(F.cog.mul(yy.w).mul(0.35));
    const a = arm.mul(TAU).div(arms).add(pow(r, 0.55).mul(6.2).mul(sign(yy.w)).negate()).add(stray.mul(0.75)).add(go), up = h(61).sub(0.5).mul(exp(r.mul(-5)).mul(0.3).add(0.035)), y = h(67).mul(2).sub(1), rr = y.mul(y).oneMinus().max(0).sqrt(), c = h(71).mul(TAU).add(go.mul(2)), ball = vec3(cos(c).mul(rr), y.mul(0.7), sin(c).mul(rr)).mul(pow(h(73), 1.7).mul(0.2));
    const p = mix(vec3(cos(a).mul(r), up, sin(a).mul(r)), ball, heart), band = mix(floor(r.mul(13)).add(6), float(2), heart), l = S.band(band).x; hue.assign(r.mul(0.42).add(h(79).mul(0.08)).add(z.w)); lit.assign(l.mul(l).mul(1.5).add(0.38).mul(mix(float(1), float(0.6), heart)).mul(pow(h(83), 4).mul(1.8).add(0.5)));
    const s = float(0.11).add(pow(h(89), 9).mul(0.3)).mul(l.mul(0.3).add(1)).mul(o.w), w = x.xyz.mul(p.x).add(yy.xyz.mul(p.y)).add(z.xyz.mul(p.z)).mul(x.w).add(o.xyz);
    return w.add(cameraWorldMatrix.element(int(0)).xyz.mul(positionGeometry.x).add(cameraWorldMatrix.element(int(1)).xyz.mul(positionGeometry.y)).mul(s));
  })();
  m.colorNode = S.paint(S.hue.add(hue)).add(0.12).mul(lit).mul(smoothstep(1, 0, length(varying(positionGeometry.xy, 'vQ')))).mul(S.light).mul(on);
  // And the light of all the stars too small to see: the same arms, as a soft glow, on one flat square to each.
  const d = glowing(), A: number[] = [], B: number[] = [], C: number[] = [], D: number[] = [];
  WHEELS.forEach((w, i) => { const M = turned(w), x = new THREE.Vector3().setFromMatrixColumn(M, 0), z = new THREE.Vector3().setFromMatrixColumn(M, 2); A.push(x.x, x.y, x.z, w[1]); B.push(z.x, z.y, z.z, w[7]); C.push(Math.sin(w[2]) * Math.cos(w[3]) * w[4], Math.sin(w[3]) * w[4], -Math.cos(w[2]) * Math.cos(w[3]) * w[4], i % 2 ? 2 : 3); D.push(w[8], i * 0.17, 0, 0); });
  const da = attribute('aA', 'vec4'), db = attribute('aB', 'vec4'), dc = attribute('aC', 'vec4'), dd = attribute('aD', 'vec4');
  d.positionNode = da.xyz.mul(positionGeometry.x).add(db.xyz.mul(positionGeometry.y)).mul(da.w).mul(1.15).add(dc.xyz);
  const q = varying(positionGeometry.xy, 'vD').mul(1.15), r = length(q).max(0.001), speed = varying(db.w, 'vS'), arms = varying(dc.w, 'vA'), own = varying(dd, 'vO'), go = S.t.mul(speed).add(F.cog.mul(speed).mul(0.35)), turn = vec2(q.x.mul(cos(go)).add(q.y.mul(sin(go))), q.y.mul(cos(go)).sub(q.x.mul(sin(go)))), dust = soft(turn.mul(0.55).add(own.y));
  const wind = cos(atan(q.y, q.x).sub(go).add(pow(r, 0.55).mul(6.2).mul(sign(speed))).mul(arms)).mul(0.5).add(0.5), l = S.band(floor(r.mul(13).min(13)).add(6)).x, arm = pow(wind, 2.2).mul(dust.r.mul(1.1).add(0.15)).add(0.06), heart = exp(r.mul(r).mul(-55)).mul(S.band(2).x.mul(0.5).add(0.75));
  d.colorNode = S.paint(S.hue.add(r.mul(0.42)).add(own.x)).mul(arm).mul(exp(r.mul(-2.3))).mul(smoothstep(1.05, 0.55, r)).mul(l.mul(0.7).add(0.42)).mul(0.75).add(S.paint(S.hue.add(own.x)).add(0.3).mul(heart).mul(0.6)).mul(S.light).mul(on);
  const disc = new THREE.Mesh(copies(new THREE.PlaneGeometry(2, 2), { aA: A, aB: B, aC: C, aD: D }), d);
  return [disc, new THREE.Mesh(g, m)];
};
const galaxy = wheels(WHEELS);
/** One so near that it fills half the sky, with three small ones about it: for when there is nothing else out there. */
const greatGalaxy = wheels([[52000, 300, 0.25, 0.62, 330, 0.95, 0.3, 0.03, 0], [3500, 34, -1.5, 0.3, 190, 0.5, -0.9, -0.1, 0.3], [3500, 30, 2.1, 0.45, 180, 1.2, 0.4, 0.12, 0.6], [3000, 26, -2.7, 0.15, 170, 0.35, 0.8, -0.14, 0.45]]);

// ------------------------------------------------------------------ stars below
/** The other half of the night, under your feet, for when there is no ground. A few of the stars twinkle on the hats. */
const starsBelow: Form['make'] = (F, S, on) => {
  const A: number[] = [], B: number[] = []; for (let i = 0; i < 2600; i++) { const y = 0.12 - 1.12 * chance(i * 1.3 + 2), a = chance(i * 2.7 + 9) * TAU, q = Math.sqrt(Math.max(0, 1 - y * y)), d = 420; A.push(Math.sin(a) * q * d, y * d, -Math.cos(a) * q * d, 0.45 + 1.5 * Math.pow(chance(i * 3.9), 9)); B.push(chance(i + 5), chance(i + 77), 0, 0); }
  const m = glowing(), a = attribute('aA', 'vec4'), b = varying(attribute('aB', 'vec4'), 'vB'), q = varying(positionGeometry.xy, 'vQ'), right = cameraWorldMatrix.mul(vec4(1, 0, 0, 0)).xyz, above = cameraWorldMatrix.mul(vec4(0, 1, 0, 0)).xyz;
  m.positionNode = a.xyz.add(right.mul(positionGeometry.x).add(above.mul(positionGeometry.y)).mul(a.w).mul(2));
  m.colorNode = mix(vec3(0.8, 0.88, 1), S.paint(S.hue.add(b.x)), 0.3).mul(smoothstep(1, 0, length(q).mul(2))).mul(b.y.mul(0.8).add(0.3).add(step(0.85, b.x).mul(S.band(22).x).mul(1.5))).mul(S.light).mul(on);
  return [new THREE.Mesh(copies(new THREE.PlaneGeometry(1, 1), { aA: A, aB: B }), m)];
};

// ------------------------------------------------------------------ planets
/** A great striped planet, whose rings are the song: each ringlet as bright as its band, the bass next to the planet and the tune further out. Its moons light with the kick. */
const planets: Form['make'] = (F, S, on) => {
  const SUN = normalize(vec3(-0.75, 0.3, 0.35)), R = 88, at = vec3(150, 190, -330), size = grown(on), axis = new THREE.Vector3(0.38, 0.9, 0.22).normalize(), e1 = new THREE.Vector3().crossVectors(axis, new THREE.Vector3(0, 0, 1)).normalize(), e2 = new THREE.Vector3().crossVectors(axis, e1), N = vec3(axis.x, axis.y, axis.z), E1 = vec3(e1.x, e1.y, e1.z), E2 = vec3(e2.x, e2.y, e2.z);
  const ball = new THREE.SphereGeometry(1, 72, 48), lit = (n: any) => smoothstep(-0.12, 0.75, dot(n, SUN)), edge = (n: any) => pow(dot(n, normalize(cameraPosition.sub(positionWorld))).abs().oneMinus().clamp(0, 1), 3);
  const m = solid(), n = varying(positionGeometry, 'vN');
  m.positionNode = positionGeometry.mul(size).mul(R).add(at);
  m.colorNode = (() => {
    // Stripes of cloud, each blown its own way a little and back; a seam between two of them shines on its own note.
    const u = normalize(n), lat = dot(u, N), lon = atan(dot(u, E2), dot(u, E1)).div(TAU), band = lat.mul(7), i = floor(band.add(20)), wind = sin(S.t.mul(0.05).add(i.mul(2.1))).mul(0.05), c = soft(vec2(lon.mul(3).add(wind).add(i.mul(0.37)), lat.mul(1.3))), fine = soft(vec2(lon.mul(8).add(wind.mul(2)), lat.mul(5).add(c.r.mul(0.25)))), stripe = sin(lat.mul(24).add(c.g.mul(5))).mul(0.5).add(0.5);
    const seam = exp(abs(fract(band.add(c.r.mul(0.5))).sub(0.5)).mul(-15)).mul(F.rings(i.mod(12).add(12), 0.9)), cloud = mix(S.paint(S.hue.add(0.05)), S.paint(S.hue.add(0.3)), stripe).mul(fine.r.mul(0.8).add(0.35)).add(c.a.mul(0.12));
    return cloud.mul(lit(u)).mul(0.85).add(cloud.mul(0.018)).add(S.paint(S.hue.add(0.2).add(lat.mul(0.3))).add(0.1).mul(seam).mul(1.2)).add(S.paint(S.hue.add(0.5)).mul(edge(u)).mul(lit(u).mul(0.7).add(0.05))).mul(S.light);
  })();
  const r = veiled(), ring = new THREE.RingGeometry(1.35, 2.55, 128, 1), q = varying(positionGeometry.xy, 'vQ');
  r.positionNode = E1.mul(positionGeometry.x).add(E2.mul(positionGeometry.y)).mul(size).mul(R).add(at);
  r.colorNode = Fn(() => {
    const d = length(q), k = d.sub(1.35).div(1.2), i = floor(k.mul(20)).clamp(0, 19), l = S.band(i).x, f = fract(k.mul(20)), grain = soft(vec2(d.mul(3.7), 0.3)).r, gap = smoothstep(0, 0.14, f).mul(smoothstep(1, 0.86, f)), division = smoothstep(0.012, 0.03, abs(k.sub(0.62)));
    // (The planet's shadow lies across them.)
    const p = E1.mul(q.x).add(E2.mul(q.y)), along = dot(p, SUN), shade_ = mix(0.1, 1, max(step(0, along), smoothstep(0.97, 1.04, length(p.sub(SUN.mul(along)))))), body = gap.mul(division).mul(smoothstep(0, 0.02, k)).mul(smoothstep(1, 0.97, k)), dust = soft(vec2(atan(q.y, q.x).mul(2.2), d.mul(1.4))).g.mul(0.5).add(0.6);
    const c = S.paint(S.hue.add(k.mul(0.5)).add(0.1)).mul(grain.mul(0.22).add(0.1).mul(shade_).add(l.mul(l).mul(1.05))).mul(dust).mul(body); return vec4(c.mul(S.light), body.mul(grain.mul(0.5).add(0.35))).mul(smoothstep(0, 0.4, on));
  })();
  const A: number[] = [], MOONS = [[-2.2, 0.35, 260, 15, 0.1], [-0.75, 0.62, 300, 9, 0.5], [2.5, 0.2, 340, 24, 0.75]]; for (const [a, up, far_, big, h] of MOONS) A.push(Math.sin(a) * Math.cos(up) * far_, Math.sin(up) * far_, -Math.cos(a) * Math.cos(up) * far_, big);
  const o = solid(), a = attribute('aA', 'vec4'), v = varying(positionGeometry, 'vM'), id = varying(float(instanceIndex), 'vI');
  o.positionNode = positionGeometry.mul(a.w).mul(size).add(a.xyz);
  o.colorNode = (() => { const u = normalize(v), ii = floor(id.add(0.5)), c = soft(vec2(atan(u.z, u.x).mul(0.32), u.y.mul(0.6)).add(ii.mul(0.31))), pit = smoothstep(0.35, 0.6, c.g).mul(0.6).add(0.4), hit = F.rings(ii, 1.4), crack = pow(c.b, 6); return vec3(0.5, 0.48, 0.52).mul(c.r.mul(0.7).add(0.3)).mul(pit).mul(lit(u)).add(S.paint(S.hue.add(ii.mul(0.2))).mul(crack.mul(2.2).add(edge(u).mul(0.7))).mul(hit)).mul(S.light); })();
  const ringMesh = new THREE.Mesh(ring, r); ringMesh.renderOrder = 1;
  return [new THREE.Mesh(ball, m), new THREE.Mesh(copies(new THREE.SphereGeometry(1, 36, 24), { aA: A }), o), ringMesh];
};

// ------------------------------------------------------------------ bass mountains
/** Far behind them, one great peak to each note of the tune, lit from the foot up like the lamps of a level meter, with its last high mark left shining. */
const peaks = (F: Forms, S: Scene3, on: any) => {
  const N = 42, U = N * 8, W = 12, g = new THREE.PlaneGeometry(1, 1, U, W), p = g.attributes.position, hi = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    const u = Math.round((p.getX(i) + 0.5) * U) % U, w = Math.round((0.5 - p.getY(i)) * W), k = Math.floor(u / 8), x = (u % 8) / 8, peak = (j: number) => 0.62 + 0.38 * chance((((j % N) + N) % N) * 5.3), cone = Math.max(peak(k) * (1 - 1.25 * x), peak(k + 1) * (1 - 1.25 * (1 - x)), 0.2);
    hi[i] = w >= W ? 0 : Math.max(0, cone * Math.sin(Math.PI * Math.min(0.5, (w / W) * 0.9)) + (w ? (chance(u * 3.1 + w * 77) - 0.5) * 0.07 : 0));
  }
  g.setAttribute('aH', new THREE.Float32BufferAttribute(hi, 1));
  const m = solid(THREE.DoubleSide), u = positionGeometry.x.add(0.5), w = float(0.5).sub(positionGeometry.y), h = attribute('aH', 'float'), lit = varyingProperty('float', 'vF');
  m.positionNode = Fn(() => { const d = w.mul(170).add(330), a = u.mul(TAU); lit.assign(F.flare(sin(a), cos(a).negate()).mul(F.storm)); return vec3(sin(a).mul(d), h.mul(190).mul(on).add(S.floor - 0.5), cos(a).negate().mul(d)); })();
  // (Which note it is has to be worked out for each dot: between two peaks it changes at once, in the valley.)
  const v = varying(u, 'vU'), up = varying(h, 'vUp'), note = floor(v.mul(N).add(0.5)).mod(N), lv = S.band(note.mod(14).add(6)), rung = up.mul(17), aa = fwidth(rung).max(0.001), gap = abs(fract(rung).sub(0.5)), bar = smoothstep(aa.add(0.36), 0.36, gap), at = floor(rung).add(0.5).div(17), top = float(0.1).add(lv.x.mul(0.85)), held = float(0.1).add(lv.y.mul(0.85));
  const on1 = smoothstep(0.03, -0.03, at.sub(top)), mark = smoothstep(0.04, 0.02, abs(at.sub(held))), col = S.paint(S.hue.add(0.3).add(up.mul(0.42)));
  m.colorNode = col.mul(bar.mul(on1.mul(0.75).add(mark.mul(0.6)).add(0.045)).add(0.012)).add(vec3(0.4, 0.47, 0.7).mul(lit).mul(up.mul(0.5).add(0.05))).mul(S.light).mul(on);
  return new THREE.Mesh(g, m);
};
const mountains: Form['make'] = (F, S, on) => {
  const U = 192, W = 15, g = new THREE.PlaneGeometry(1, 1, U, W), p = g.attributes.position, hi = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    const u = Math.round((p.getX(i) + 0.5) * U) % U, w = Math.round((0.5 - p.getY(i)) * W), a = (u / U) * TAU, f = w / W, ridge = (k: number, o: number) => 1 - Math.abs(Math.sin(a * k + o + f * 3));
    hi[i] = Math.sin(Math.PI * Math.pow(f, 0.8)) * (0.25 + 0.9 * ridge(5, 1) * ridge(8, 2.5) + 0.35 * ridge(17, 0.4) + 0.12 * chance(u * 3.1 + w * 77)) * (w === 0 || w === W ? 0 : 1);
  }
  g.setAttribute('aH', new THREE.Float32BufferAttribute(hi, 1));
  const m = solid(THREE.DoubleSide), u = positionGeometry.x.add(0.5), w = float(0.5).sub(positionGeometry.y), up = varyingProperty('float', 'vUp'), lv = varyingProperty('float', 'vL'), lit = varyingProperty('float', 'vF');
  m.positionNode = Fn(() => {
    // Each bass note has its own six peaks round the horizon.
    const q = u.mul(36), i = floor(q), f = smoothstep(0, 1, fract(q)), l = mix(S.band(i.mod(6)).x, S.band(i.add(1).mod(6)).x, f), d = w.mul(w).mul(150).add(w.mul(30)).add(78), a = u.mul(TAU), h = attribute('aH', 'float').mul(l.mul(1.05).add(0.35)); up.assign(h); lv.assign(l); lit.assign(F.flare(sin(a), cos(a).negate()).mul(F.storm));
    return vec3(sin(a).mul(d), h.mul(d).mul(0.42).mul(on).add(S.floor - 0.3), cos(a).negate().mul(d));
  })();
  const q = vec2(varying(u, 'vU').mul(U), varying(w, 'vW').mul(W)), aa = fwidth(q).max(0.001), e = abs(fract(q.sub(0.5)).sub(0.5)), line = max(smoothstep(aa.x.mul(1.6).add(0.02), aa.x.mul(0.5), e.x), smoothstep(aa.y.mul(1.6).add(0.02), aa.y.mul(0.5), e.y)).mul(smoothstep(1.2, 0.3, max(aa.x, aa.y)).mul(0.8).add(0.2));
  const col = S.paint(S.hue.add(up.mul(0.5)));
  // (Dressed as something else, its wires go faint and the ground between them shows.)
  const own = col.mul(line.mul(up.mul(1.3).add(lv.mul(0.7)).add(0.12)).add(up.mul(up).mul(lv).mul(0.3)).add(up.mul(0.05)).add(0.01)), worn = F.coat('bass mountains', vec3(0), vec3(positionWorld.x, positionWorld.y.mul(1.3), positionWorld.z).mul(0.085)), dressed = F.wears('bass mountains').greaterThan(0.5);
  m.colorNode = select(dressed, worn.mul(up.mul(0.75).add(lv.mul(0.8)).add(0.16)).add(own.mul(0.22)), own).add(vec3(0.5, 0.58, 0.8).mul(lit).mul(up.mul(0.5).add(line.mul(0.25)).add(0.03))).mul(S.light).mul(on);
  return [new THREE.Mesh(g, m), peaks(F, S, on)];
};

// ------------------------------------------------------------------ aurora
const aurora: Form['make'] = (F, S, on) => {
  const A: number[] = []; for (let i = 0; i < 6; i++) A.push(i, [20, -34, 55, -14, 80, -66][i], [21, 27, 36, 17, 46, 40][i], chance(i + 2));
  const m = glowing(), a = attribute('aA', 'vec4'), x = positionGeometry.x, up = positionGeometry.y.add(0.5), thick = varyingProperty('float', 'vT');
  m.positionNode = Fn(() => {
    // A curtain from one horizon to the other, a good way in front of you or behind; its folds come and go where they are.
    const t = S.t, L = x.mul(150), z = a.y.toVar(), dz = float(0).toVar(); [[0.045, 0.19, 11], [0.11, 0.27, 5], [0.23, 0.41, 1.9]].forEach(([k, w, amp], j) => { const th = L.mul(k).add(a.w.mul(20 + j * 7)), go = sin(t.mul(w).add(a.x.mul(1.7 + j))).mul(0.7).add(0.5); z.addAssign(sin(th).mul(amp).mul(go)); dz.addAssign(cos(th).mul(amp * k).mul(go)); });
    const eye = normalize(vec2(L, z)), n = normalize(vec2(dz.negate(), 1)); thick.assign(min(float(1).div(abs(dot(eye, n)).max(0.16)), 5)); // (seen edge on, more of it is in the way)
    return vec3(L, a.z.add(up.mul(a.z.mul(0.62))).sub(L.mul(L).mul(0.0012)), z.negate());
  })();
  const u = varying(x, 'vX'), y = varying(up, 'vY'), own = varying(a.w, 'vO'), i = varying(a.x, 'vI'), rays = soft(vec2(u.mul(5).add(own), sin(S.t.mul(0.06).add(i)).mul(0.2))).r, fineR = soft(vec2(u.mul(21).add(own.mul(3)), sin(S.t.mul(0.09)).mul(0.3))).g, lv = S.band(floor(rays.mul(13)).add(6)).x;
  m.colorNode = S.paint(S.hue.add(y.mul(0.28)).add(own.mul(0.25))).mul(thick.mul(0.2)).mul(rays.mul(fineR).mul(1.9).add(0.12)).mul(smoothstep(0, 0.07, y)).mul(pow(y.oneMinus(), 1.5)).mul(smoothstep(1, 0.6, abs(u))).mul(lv.mul(1.5).add(0.45)).mul(S.light).mul(on);
  return [new THREE.Mesh(copies(new THREE.PlaneGeometry(2, 1, 260, 5), { aA: A }), m)];
};

// ------------------------------------------------------------------ lightning
const lightning: Form['make'] = (F, S, on) => {
  // One bolt as a ribbon from cloud to ground, and five forks off it. Each strike bends them another way.
  const P: number[] = [], K: number[] = [], ROWS = 30, HIGH = 185;
  const strip = (from: number, to: number, rows: number, way: number, wide: number) => { for (let i = 0; i < rows; i++) for (const [x, j] of [[-1, 0], [1, 0], [1, 1], [-1, 0], [1, 1], [-1, 1]]) { const f = (i + j) / rows; P.push(x, from + (to - from) * f, f); K.push(from, way, wide, way ? 1 : 0); } };
  strip(1, 0, ROWS, 0, 1); [[24, 0.38, 0.9], [20, 0.3, -1.1], [16, 0.22, 0.8], [13, 0.12, -0.75], [9, 0.06, 1]].forEach(([row, to, way]) => strip(row / ROWS, to, 11, way, 0.45));
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('aK', new THREE.Float32BufferAttribute(K, 4));
  const m = glowing(), b = F.strikes.element(int(instanceIndex)), k = attribute('aK', 'vec4'), age = varying(b.w, 'vA'), fork = varying(k.w, 'vK'), f = varying(positionGeometry.z, 'vZ'), x = varying(positionGeometry.x, 'vX'), y = varying(positionGeometry.y, 'vY');
  m.positionNode = Fn(() => {
    // (Every corner of a ribbon at one height gets the same numbers, so it stays whole; a fork starts from where the bolt is.)
    const r = (v: any, o: number) => fract(sin(v.mul(91.73).add(b.z.mul(7.31)).add(o)).mul(43758.5)).sub(0.5), bend = (v: any) => sin(v.mul(5).add(b.z)).mul(13).add(sin(v.mul(12).add(b.z.mul(2.3))).mul(6)).add(r(floor(v.mul(ROWS).add(0.5)), 1).mul(7)), v = positionGeometry.y, out = k.x.sub(v), jag = r(floor(v.mul(211).add(0.5)), 5).mul(8).mul(smoothstep(0, 0.08, out));
    const side = mix(bend(v), bend(k.x).add(out.mul(k.y).mul(95)).add(jag), k.w).add(positionGeometry.x.mul(k.z).mul(13)), s = sin(b.x), c = cos(b.x);
    return vec3(s.mul(b.y).add(c.mul(side)), v.mul(HIGH).add(S.floor), c.negate().mul(b.y).add(s.mul(side)));
  })();
  const tint = mix(S.paint(S.hue.add(0.5)), vec3(0.72, 0.82, 1), 0.6), down = smoothstep(0, 0.1, y.sub(float(1).sub(age.div(0.05)))), fade = exp(max(age.sub(0.05), 0).mul(-4.5)).mul(step(age, 1.2)).mul(step(0, age)), core = exp(abs(x).mul(-8)).mul(6).add(exp(abs(x).mul(-4)).sub(0.018).max(0).mul(0.9));
  m.colorNode = tint.mul(core).mul(mix(float(1), f.oneMinus().mul(0.7), fork)).mul(down).mul(fade).mul(S.light).mul(on);
  // And the cloud it comes from, lit from inside.
  const c = glowing(), age2 = varying(b.w, 'vA'), own = varying(b.z, 'vS'), q = varying(positionGeometry.xy, 'vQ');
  c.positionNode = Fn(() => { const s = sin(b.x), e = cos(b.x), w = positionGeometry.x.mul(95); return vec3(s.mul(b.y).add(e.mul(w)), positionGeometry.y.mul(38).add(HIGH + S.floor), e.negate().mul(b.y).add(s.mul(w))); })();
  const puff = soft(q.mul(vec2(0.33, 0.16)).add(own.mul(0.13))), body = smoothstep(1, 0.1, length(q)).mul(smoothstep(0.25, 0.85, puff.r.mul(0.7).add(puff.g.mul(0.5))));
  c.colorNode = tint.mul(body).mul(exp(max(age2, 0).mul(-4.5))).mul(step(age2, 1.5)).mul(2).mul(S.light).mul(on);
  const many = (x: THREE.BufferGeometry) => { const i = new THREE.InstancedBufferGeometry(); i.index = x.index; for (const n of Object.keys(x.attributes)) i.setAttribute(n, x.attributes[n]); i.instanceCount = STRIKES; return i; };
  return [new THREE.Mesh(many(new THREE.PlaneGeometry(2, 2)), c), new THREE.Mesh(many(g), m)];
};

/** Every background that has a solid form, with the flat one it comes from. */
export const FORMS: Form[] = [
  { name: 'plasma', element: 0, where: 'round', make: plasma },
  { name: 'truchet', element: 33, where: 'round', make: truchet },
  { name: 'hex pulse', element: 30, where: 'round', make: honeycomb },
  { name: 'stained glass', element: 27, where: 'round', make: glass },
  { name: 'fractal kaleidoscope', element: 16, where: 'round', make: mirrors },
  { name: 'LED wall', element: 46, where: 'round', make: lights },
  { name: 'circuits', element: -1, where: 'round', make: circuits },
  { name: 'meadow', element: -1, where: 'round', make: meadow },
  { name: 'desert', element: -1, where: 'round', make: desert },
  { name: 'reef', element: -1, where: 'round', make: reef },
  { name: 'neon city', element: -1, where: 'round', make: city('neon') },
  { name: 'hill town', element: -1, where: 'round', make: city('hill') },
  { name: 'city above', element: -1, where: 'round', make: city('above') },
  { name: 'bass mountains', element: 9, where: 'sky', wild: 0.45, make: mountains },
  { name: 'aurora', element: 14, where: 'sky', wild: 0.15, make: aurora },
  { name: 'nebula', element: 15, where: 'sky', wild: 0.2, make: clouds },
  { name: 'galaxy', element: 31, where: 'sky', wild: 0.25, make: galaxy },
  { name: 'great galaxy', element: -1, where: 'sky', wild: 0.2, make: greatGalaxy },
  { name: 'stars below', element: -1, where: 'sky', wild: 0.1, make: starsBelow },
  { name: 'planets', element: -1, where: 'sky', wild: 0.2, make: planets },
  { name: 'fire', element: 34, where: 'sky', wild: 0.85, make: fire },
  { name: 'caustics', element: 35, where: 'sky', wild: 0.1, make: water },
  { name: 'lightning', element: 5, where: 'sky', wild: 0.95, make: lightning },
  { name: 'fireworks', element: 45, where: 'sky', wild: 0.8, make: fireworks },
];
