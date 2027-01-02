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
//   in the sky or on the horizon (round whatever place it is)
//     caustics       the surface of the water, over your head, with light coming down through it
//     fire           flames with depth, as tall as the bass
//     nebula         clouds you can see between
//     galaxy         six wheels of stars, all round, each tilted and turning its own way
//     bass mountains a range that stands up with the bass, and far behind it peaks that light up like level meters
//     aurora         curtains hung across the sky
//
// To be comfortable all round you, nothing drifts one way, turns or swells as a whole: patterns boil where they are (waves
// that stand still), and what does turn is small, or far away with an edge to it.
import * as THREE from 'three/webgpu';
import {
  Fn, Discard, attribute, uniform, uniformArray, varying, varyingProperty, positionGeometry, normalGeometry, positionWorld, cameraPosition, cameraWorldMatrix, instanceIndex,
  vec2, vec3, vec4, float, int, uint, mix, max, min, abs, exp, pow, dot, cross, sin, cos, floor, fract, length, normalize, smoothstep, sign, step, select, clamp, fwidth, hash,
} from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { soft, softSharp } from './noise';
import type { Score } from '../score/types';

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
  /** Its name and number in ELEMENTS (visualiser.ts), which is its flat form. */ name: string; element: number;
  /** `round`: a place to be in. `sky`: goes round other things. */ where: 'round' | 'sky';
  make: (F: Forms, S: Scene3, on: any) => THREE.Mesh[];
}

/** Where a piece is while it all comes together or flies apart: `h` is its own number, `on` 0 to 1. */
const flown = (h: any, on: any) => { const u = on.oneMinus(), a = h.mul(91.7); return vec3(sin(a), sin(h.mul(57.3)).mul(0.5).add(0.3), cos(a)).mul(u.mul(u).mul(30)); };
const grown = (on: any) => smoothstep(0, 0.5, on);
/** One shape drawn many times, each copy with its own numbers (four to a name). */
const copies = (g: THREE.BufferGeometry, data: Record<string, number[]>) => {
  const x = new THREE.InstancedBufferGeometry(); x.index = g.index; for (const k of Object.keys(g.attributes)) x.setAttribute(k, g.attributes[k]);
  for (const k in data) { x.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(data[k]), 4)); x.instanceCount = data[k].length / 4; }
  return x;
};
/** Light laid over what is behind it. (Its alpha stays 0: in a headset alpha is what hides the sky.) */
const glowing = () => {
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

const RIPPLES = 8;
export class Forms {
  /** The beat's number, moving on quickly and then resting; the bar's number. */
  cog = uniform(0); bar = uniform(0);
  /** Where the last kicks landed on the wall round you (a direction), and how long ago. */
  ripples = uniformArray(Array.from({ length: RIPPLES }, () => new THREE.Vector4(0, 1, 0, 99)));
  private beat = 0; private ptr = 0; private next = 0; private last = -1e9;

  constructor(private S: Scene3) {}
  make(f: Form, on: any) { const made = f.make(this, this.S, on); for (const m of made) m.frustumCulled = false; return made; }

  update(s: number, dt: number, score: Score, frontier: number) {
    const B = score.beats, ev = score.events, R = this.ripples.array;
    if (s < this.last - 0.05 || s > this.last + 1) { this.beat = this.ptr = 0; while (this.ptr < ev.length && ev[this.ptr].t < s) this.ptr++; for (const r of R) r.w = 99; }
    this.last = s;
    while (this.beat < B.length && B[this.beat].t <= s) this.beat++;
    const since = this.beat ? s - B[this.beat - 1].t : 0, k = Math.min(1, since / 0.22); this.cog.value = this.beat + k * k * (3 - 2 * k); this.bar.value = Math.floor(Math.max(0, this.beat - 1) / 4);
    for (const r of R) r.w += dt;
    for (; this.ptr < ev.length && ev[this.ptr].t <= s && ev[this.ptr].t < frontier; this.ptr++) if (ev[this.ptr].kind === 'kick') for (let i = 0; i < 2; i++) {
      // (Two to a kick, on opposite sides: it never spreads from one point for the whole view.)
      const q = this.next++, y = chance(q * 3.1) * 1.3 - 0.35, a = q * 2.4 + chance(q) * 0.9 + i * 1.2, r = Math.sqrt(Math.max(0, 1 - y * y)); R[q % RIPPLES].set(Math.sin(a) * r, y, -Math.cos(a) * r, s - ev[this.ptr].t);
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
  m.colorNode = shade(normalize(n), S.paint(S.hue.add(v.mul(0.75))), lv.mul(lv).mul(0.9).add(smoothstep(0.45, 0.9, v).mul(0.22)).add(0.05)).mul(far(d, 0.018)).mul(S.light);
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
  const col = S.paint(S.hue.add(sin(positionWorld.x.mul(0.11)).mul(0.2)).add(sin(positionWorld.y.mul(0.13).add(positionWorld.z.mul(0.09))).mul(0.25)));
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
  const col = S.paint(S.hue.add(own.mul(0.12)).add(d.mul(0.012))), hot = S.paint(S.hue.add(0.45).add(own.mul(0.1)));
  const rim = smoothstep(0.8, 0.9, e), lid = smoothstep(0.78, 0.7, e), inner = col.mul(lv.mul(lv).mul(0.9).add(0.09)).mul(e.mul(-0.5).add(1)).mul(lid).add(hot.mul(rim).mul(lit.mul(1.5).add(0.1)));
  // (The sides glow deep in the cracks, where a ripple has pushed a cell forward.)
  const wall = mix(hot, col, deep).mul(exp(deep.mul(-3))).mul(lit.mul(0.22).add(lv.mul(0.1)).add(0.03));
  m.colorNode = mix(wall, inner.add(shade(normalize(n), col, float(0)).mul(0.45)), face).mul(far(d, 0.014)).mul(S.light);
  return [new THREE.Mesh(copies(new THREE.CylinderGeometry(1, 1, 1, 6, 1), { aA: A, aT: T, aB: B }), m)];
};

// ------------------------------------------------------------------ stained glass
const glass: Form['make'] = (F, S, on) => {
  const pos: number[] = [], C: number[] = [], E: number[] = [], U: number[] = [];
  // Far panes first, so that each is laid over what is behind it.
  for (const [layer, r0, r1, N, keep] of [[0, 170, 230, 340, 0.8], [1, 92, 125, 230, 0.5], [2, 50, 66, 150, 0.3], [3, 27, 36, 110, 0.13]]) {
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
    const col = S.paint(S.hue.add(v.z.mul(0.9)).add(grain.g.mul(0.09))), hot = lv.mul(lv), lamp = exp(length(q.sub(vec2(v.z.sub(0.5).mul(0.2), 0.04))).mul(-5));
    const shine = pow(abs(dot(N, normalize(eye.add(LAMP)))), 60).mul(0.5).add(pow(abs(dot(N, eye)).oneMinus(), 3).mul(0.3)), pane = col.mul(streak.mul(hot.mul(1.6).add(0.3)).add(lamp.mul(hot).mul(1.3)).add(lamp.mul(0.12)).add(S.band(22).x.mul(step(0.75, v.z)).mul(0.5))).add(shine.mul(0.35));
    const leads = col.mul(0.06).add(shine.mul(0.5)), k = S.light.mul(far(v.w, 0.0028)).mul(grown(on)), hide = mix(float(0.42), float(1), lead).mul(grown(on));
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
    const col = S.paint(S.hue.add(own.mul(0.35)).add(abs(dot(N3, eye)).mul(0.4)));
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
const WHEELS = [[15000, 62, -0.3, 0.5, 92, 0.75, 0.35, 0.075, 0], [5200, 40, 1.35, 0.34, 118, 1.15, -0.5, -0.12, 0.3], [5200, 52, 2.7, 0.62, 120, 0.35, 0.7, 0.1, 0.55], [3600, 30, -1.75, 0.25, 105, 1.3, 0.9, 0.16, 0.75], [2600, 24, 0.55, 0.95, 110, 0.5, -0.9, -0.18, 0.15], [2400, 22, -2.5, 0.8, 100, 0.95, 0.2, 0.17, 0.42]];
const galaxy: Form['make'] = (F, S, on) => {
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
  return [new THREE.Mesh(g, m)];
};

// ------------------------------------------------------------------ bass mountains
/** Far behind them, one great peak to each note of the tune, lit from the foot up like the lamps of a level meter, with its last high mark left shining. */
const peaks = (S: Scene3, on: any) => {
  const N = 42, U = N * 8, W = 12, g = new THREE.PlaneGeometry(1, 1, U, W), p = g.attributes.position, hi = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    const u = Math.round((p.getX(i) + 0.5) * U) % U, w = Math.round((0.5 - p.getY(i)) * W), k = Math.floor(u / 8), x = (u % 8) / 8, peak = (j: number) => 0.62 + 0.38 * chance((((j % N) + N) % N) * 5.3), cone = Math.max(peak(k) * (1 - 1.25 * x), peak(k + 1) * (1 - 1.25 * (1 - x)), 0.2);
    hi[i] = w >= W ? 0 : Math.max(0, cone * Math.sin(Math.PI * Math.min(0.5, (w / W) * 0.9)) + (w ? (chance(u * 3.1 + w * 77) - 0.5) * 0.07 : 0));
  }
  g.setAttribute('aH', new THREE.Float32BufferAttribute(hi, 1));
  const m = solid(THREE.DoubleSide), u = positionGeometry.x.add(0.5), w = float(0.5).sub(positionGeometry.y), h = attribute('aH', 'float');
  m.positionNode = Fn(() => { const d = w.mul(170).add(330), a = u.mul(TAU); return vec3(sin(a).mul(d), h.mul(190).mul(on).add(S.floor - 0.5), cos(a).negate().mul(d)); })();
  // (Which note it is has to be worked out for each dot: between two peaks it changes at once, in the valley.)
  const v = varying(u, 'vU'), up = varying(h, 'vUp'), note = floor(v.mul(N).add(0.5)).mod(N), lv = S.band(note.mod(14).add(6)), rung = up.mul(17), aa = fwidth(rung).max(0.001), gap = abs(fract(rung).sub(0.5)), bar = smoothstep(aa.add(0.36), 0.36, gap), at = floor(rung).add(0.5).div(17), top = float(0.1).add(lv.x.mul(0.85)), held = float(0.1).add(lv.y.mul(0.85));
  const on1 = smoothstep(0.03, -0.03, at.sub(top)), mark = smoothstep(0.04, 0.02, abs(at.sub(held))), col = S.paint(S.hue.add(0.3).add(up.mul(0.42)));
  m.colorNode = col.mul(bar.mul(on1.mul(0.75).add(mark.mul(0.6)).add(0.045)).add(0.012)).mul(S.light).mul(on);
  return new THREE.Mesh(g, m);
};
const mountains: Form['make'] = (F, S, on) => {
  const U = 192, W = 15, g = new THREE.PlaneGeometry(1, 1, U, W), p = g.attributes.position, hi = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    const u = Math.round((p.getX(i) + 0.5) * U) % U, w = Math.round((0.5 - p.getY(i)) * W), a = (u / U) * TAU, f = w / W, ridge = (k: number, o: number) => 1 - Math.abs(Math.sin(a * k + o + f * 3));
    hi[i] = Math.sin(Math.PI * Math.pow(f, 0.8)) * (0.25 + 0.9 * ridge(5, 1) * ridge(8, 2.5) + 0.35 * ridge(17, 0.4) + 0.12 * chance(u * 3.1 + w * 77)) * (w === 0 || w === W ? 0 : 1);
  }
  g.setAttribute('aH', new THREE.Float32BufferAttribute(hi, 1));
  const m = solid(THREE.DoubleSide), u = positionGeometry.x.add(0.5), w = float(0.5).sub(positionGeometry.y), up = varyingProperty('float', 'vUp'), lv = varyingProperty('float', 'vL');
  m.positionNode = Fn(() => {
    // Each bass note has its own six peaks round the horizon.
    const q = u.mul(36), i = floor(q), f = smoothstep(0, 1, fract(q)), l = mix(S.band(i.mod(6)).x, S.band(i.add(1).mod(6)).x, f), d = w.mul(w).mul(150).add(w.mul(30)).add(78), a = u.mul(TAU), h = attribute('aH', 'float').mul(l.mul(1.05).add(0.35)); up.assign(h); lv.assign(l);
    return vec3(sin(a).mul(d), h.mul(d).mul(0.42).mul(on).add(S.floor - 0.3), cos(a).negate().mul(d));
  })();
  const q = vec2(varying(u, 'vU').mul(U), varying(w, 'vW').mul(W)), aa = fwidth(q).max(0.001), e = abs(fract(q.sub(0.5)).sub(0.5)), line = max(smoothstep(aa.x.mul(1.6).add(0.02), aa.x.mul(0.5), e.x), smoothstep(aa.y.mul(1.6).add(0.02), aa.y.mul(0.5), e.y)).mul(smoothstep(1.2, 0.3, max(aa.x, aa.y)).mul(0.8).add(0.2));
  const col = S.paint(S.hue.add(up.mul(0.5)));
  m.colorNode = col.mul(line.mul(up.mul(1.3).add(lv.mul(0.7)).add(0.12)).add(up.mul(up).mul(lv).mul(0.3)).add(up.mul(0.05)).add(0.01)).mul(S.light).mul(on);
  return [new THREE.Mesh(g, m), peaks(S, on)];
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

/** Every background that has a solid form, with the flat one it comes from. */
export const FORMS: Form[] = [
  { name: 'plasma', element: 0, where: 'round', make: plasma },
  { name: 'truchet', element: 33, where: 'round', make: truchet },
  { name: 'hex pulse', element: 30, where: 'round', make: honeycomb },
  { name: 'stained glass', element: 27, where: 'round', make: glass },
  { name: 'fractal kaleidoscope', element: 16, where: 'round', make: mirrors },
  { name: 'LED wall', element: 46, where: 'round', make: lights },
  { name: 'bass mountains', element: 9, where: 'sky', make: mountains },
  { name: 'aurora', element: 14, where: 'sky', make: aurora },
  { name: 'nebula', element: 15, where: 'sky', make: clouds },
  { name: 'galaxy', element: 31, where: 'sky', make: galaxy },
  { name: 'fire', element: 34, where: 'sky', make: fire },
  { name: 'caustics', element: 35, where: 'sky', make: water },
];
