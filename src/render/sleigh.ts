// @ts-nocheck -- TSL node typings are too strict for swizzles and number arguments.
// The Sleigh: Christmas Eve, down a snowy valley behind nine reindeer, and the village comes home to the song.
//
//   melody        a cottage whose windows light on the note, as far up the hillside as the note is high; they stay lit
//   kick          a pair of lamps on the river bank, and the lantern round the leader's neck
//   snare         a fir at the water's edge comes on, all its lights at once
//   hat           a patch of stars flares
//   bass          the ice glows from underneath, as loud as the bass, and the sleigh rides it like a swell
//   loudness      the aurora
//   breakdown     up through the cloud into moonlight: there each note lights a star, and the tune draws a constellation
//   build         snow, thicker and thicker; for the last beat every flake hangs still
//   drop          out of the cloud, and the great tree in the valley lights from its foot to its star
//
// "Now" is a line across the valley, NOW metres ahead: beyond it the village is dark, this side of it it's lit.
// Everything stands still in the song's own space (z = -time * V) and the land slides by, so a frame costs next to
// nothing however busy the music is. The models are in models-sleigh.ts.

import * as THREE from 'three/webgpu';
import {
  Fn, uniform, attribute, positionGeometry, positionLocal, positionWorld, normalWorld, cameraPosition, cameraWorldMatrix, varying, texture, vec2, vec3, vec4, float, mix, max, min, abs, exp, pow, dot, cross, sin, cos,
  normalize, reflect, length, smoothstep, step, sign, fract, floor, hash, clamp, select, atan, uv, mx_noise_float,
} from 'three/tsl';
import type { Pack } from '../packs/types';
import { sampleEnvelope, sectionAt, type Score, type ScoreEvent } from '../score/types';
import type { CardInfo, ShowDriver } from './driver';
import type { GazeSource } from './spawner';
import { QUALITY, fewer } from './quality';
import { U } from './shaders';
import { WINDOW, LAMP, BULBS, BIG, GOLD, PAINT, FUR, STAR, CLOTH, rnd, cottage, churchModel, lampModel, fir, greatTree, sleighModel, reinsModel, reindeerModel } from './models-sleigh';

const V = 30, NOW = 92, RUN_IN = 4;
/** How far ahead and behind the land is dressed, metres; and how high the cloud lies. */
const FAR = 640, BACK = 70, CLOUD = 118;
const COLS = 1024, HZ = 24;
const MOON = new THREE.Vector3(0.42, 0.44, -0.8).normalize();
/** What you see in the middle of a cloud. */
const FOG = [0.2, 0.26, 0.4];
/** Fairy lights. */
const BRIGHT = [[1.0, 0.16, 0.08], [1.0, 0.62, 0.12], [0.15, 0.85, 0.3], [0.2, 0.45, 1.0], [0.95, 0.25, 0.7]];
const smooth = (x: number) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
/** The last of `a` at or before t. */
const before = (a: { t: number }[], t: number) => { let lo = 0, hi = a.length; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m].t <= t) lo = m + 1; else hi = m; } return lo - 1; };

// ---------------------------------------------------------------- the lie of the land, here and in the shader alike
/** Where the river runs: metres across, at z. */
const bend = (z: number) => 30 * Math.sin(z / 210) + 13 * Math.sin(z / 87 + 1);
const bendG = (z: any) => sin(z.div(210)).mul(30).add(sin(z.div(87).add(1)).mul(13));
/** Height of the ground, `u` metres from the middle of the river. */
function ground(u: number, z: number) {
  const a = Math.abs(u), r = Math.max(a - 15, 0), k = Math.min(r / 45, 1);
  return 84 * (1 - Math.exp(-(r * r) / 9500)) + (Math.sin(z * 0.023 + u * 0.004) * Math.sin(u * 0.041 + z * 0.011) * 6 + Math.sin(z * 0.061 + u * 0.07) * 1.7) * k - 1.3 * (1 - smooth((a - 9) / 3.5));
}
const groundG = (u: any, z: any) => {
  const a = abs(u), r = max(a.sub(15), 0), k = min(r.div(45), 1);
  return exp(r.mul(r).div(-9500)).oneMinus().mul(84).add(sin(z.mul(0.023).add(u.mul(0.004))).mul(sin(u.mul(0.041).add(z.mul(0.011)))).mul(6).add(sin(z.mul(0.061).add(u.mul(0.07))).mul(1.7)).mul(k)).sub(smoothstep(9, 12.5, a).oneMinus().mul(1.3));
};

/** Something that stands in the valley at t and comes on then (or at `on`): `u` metres from the river, its size and which way it's turned. */
interface Thing { t: number; on?: number; u: number; s: number; turn: number; seed: number; vel: number }

/** Copies of one model, standing in the song: only those near enough to see are drawn. */
class Row {
  readonly mesh: THREE.InstancedMesh;
  private info: THREE.InstancedBufferAttribute;
  private a = -1; private b = -1;
  things: Thing[] = [];
  constructor(geo: THREE.BufferGeometry, mat: THREE.Material, private cap: number, private reach = FAR) {
    this.info = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); this.info.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aI', this.info);
    this.mesh = new THREE.InstancedMesh(geo, mat, cap); this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0; this.mesh.frustumCulled = false;
  }
  set(things: Thing[]) { this.things = things.sort((p, q) => p.t - q.t); this.a = -1; }
  update(z: number) {
    const L = this.things, a = before(L, (-z - BACK) / V) + 1, b = Math.min(before(L, (-z + this.reach) / V) + 1, a + this.cap);
    if (a === this.a && b === this.b) return;
    this.a = a; this.b = b;
    const M = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
    for (let i = a; i < b; i++) {
      const o = L[i], zz = -o.t * V;
      M.compose(p.set(bend(zz) + o.u, ground(o.u, zz) - 0.35 * o.s, zz), q.setFromAxisAngle(UP, o.turn), s.setScalar(o.s));
      this.mesh.setMatrixAt(i - a, M); this.info.setXYZW(i - a, o.on ?? o.t, o.seed, o.vel, o.s);
    }
    this.mesh.userData.used = b > a; // (so the warm-up leaves its count alone)
    this.mesh.count = b - a; this.mesh.instanceMatrix.needsUpdate = true; this.info.needsUpdate = true;
  }
}

/** Soft round glows that face you: windows and lamps, or (`star`) stars with four points. */
class Glows {
  readonly mesh: THREE.InstancedMesh;
  private at: THREE.InstancedBufferAttribute; private how: THREE.InstancedBufferAttribute; private n = 0;
  constructor(private cap: number, now: any, fade: any, star = false) {
    const g = new THREE.PlaneGeometry(2, 2);
    this.at = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); this.how = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    for (const a of [this.at, this.how]) a.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aAt', this.at); g.setAttribute('aHow', this.how);
    // aAt: where, and how big. aHow: when it comes on, and its colour.
    const A = attribute('aAt', 'vec4'), H = attribute('aHow', 'vec4'), m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide });
    const age = now.sub(H.x), pop = varying(step(0, age).mul(exp(age.max(0).mul(-3.5)).mul(star ? 2.2 : 1.5).add(star ? 0.55 : 0.4)), 'vPop'), col = varying(H.yzw, 'vCol');
    const X = cameraWorldMatrix.mul(vec4(1, 0, 0, 0)).xyz, Y = cameraWorldMatrix.mul(vec4(0, 1, 0, 0)).xyz, Z = cameraWorldMatrix.mul(vec4(0, 0, 1, 0)).xyz;
    const big = A.w.mul(step(0, age)).mul(exp(age.max(0).mul(-5)).mul(0.6).add(1));
    m.positionNode = A.xyz.add(X.mul(positionGeometry.x).add(Y.mul(positionGeometry.y)).mul(big)).add(Z.mul(star ? 0 : 3));
    const p = uv().sub(0.5).mul(2), r = length(p), soft = pow(max(r.oneMinus(), 0), 2.4);
    const spikes = exp(abs(p.x).mul(-26)).mul(exp(abs(p.y).mul(-4))).add(exp(abs(p.y).mul(-26)).mul(exp(abs(p.x).mul(-4)))).mul(max(r.oneMinus(), 0));
    m.colorNode = col.mul(star ? soft.mul(0.35).add(spikes).add(smoothstep(0.1, 0.02, r).mul(1.5)) : soft.mul(0.62)).mul(pop).mul(fade);
    this.mesh = new THREE.InstancedMesh(g, m, cap);
    const I = new THREE.Matrix4(); for (let i = 0; i < cap; i++) this.mesh.setMatrixAt(i, I);
    this.mesh.count = 0; this.mesh.frustumCulled = false; this.mesh.renderOrder = 3;
  }
  clear() { this.n = 0; }
  add(x: number, y: number, z: number, size: number, t: number, c: number[]) { if (this.n < this.cap) { this.at.setXYZW(this.n, x, y, z, size); this.how.setXYZW(this.n++, t, c[0], c[1], c[2]); } }
  done() { this.mesh.count = this.n; this.at.needsUpdate = this.how.needsUpdate = true; }
}

export class Sleigh implements ShowDriver {
  readonly group = new THREE.Group();
  metric = { hits: 0, total: 0, recent: [] as boolean[], byLayer: {} as Record<string, [number, number]> };
  steering = false; gazeSpawning = false; activeCount = 0;

  private G = {
    now: uniform(0), z: uniform(0), moon: uniform(MOON.clone()), mist: uniform(0), dusk: uniform(1), above: uniform(0), aurora: uniform(0.2), stride: uniform(0), run: uniform(0), kick: uniform(0),
    snow: uniform(0.4), fall: uniform(0), drift: uniform(0), rush: uniform(0), hat: uniform(new THREE.Vector4(0, 1, 0, 0)), figure: uniform(1),
  };
  /** Everything but the sleigh, so that it can lean; in it the land, which slides, and the sky, which doesn't. */
  private outside = new THREE.Group(); private land = new THREE.Group(); private sky = new THREE.Group(); private car = new THREE.Group();
  /** The bass and the loudness, a column to every 1/HZ s, for the ice. */
  private data = new Uint8Array(COLS * 4); private tex: THREE.DataTexture; private from = 0; private to = 0;
  private houses: Row[] = []; private church: Row; private lamps: Row; private firs: Row; private woods: Row; private tree: Row; private rows: Row[];
  private halos: Glows; private stars: Glows; private lines: THREE.Mesh; private flakes: THREE.InstancedMesh; private deck: THREE.Mesh; private team: THREE.InstancedMesh; private sign: THREE.Mesh;
  private read0 = ''; private haloKey = ''; private wood0 = 1e9; private starFor = -2;
  private hats: ScoreEvent[] = []; private kicks: ScoreEvent[] = []; private lead: ScoreEvent[] = [];
  private lo = 48; private hi = 84; private last = -1e9; private alt = 1e9; private bank = 0; private pitch = 0; private swell = 0;

  constructor(_pack: Pack, private score: Score, _camera: THREE.PerspectiveCamera) {
    this.tex = new THREE.DataTexture(this.data, COLS, 1, THREE.RGBAFormat);
    this.tex.wrapS = THREE.RepeatWrapping; this.tex.magFilter = this.tex.minFilter = THREE.LinearFilter;
    const lit = this.stuff(), G = this.G;
    for (let k = 0; k < 3; k++) this.houses.push(new Row(cottage(k), lit, 260));
    this.church = new Row(churchModel(), lit, 6); this.lamps = new Row(lampModel(), lit, 260, 420); this.firs = new Row(fir(true), lit, 160);
    this.woods = new Row(fir(false), lit, 900); this.tree = new Row(greatTree(), lit, 4);
    this.rows = [...this.houses, this.church, this.lamps, this.firs, this.woods, this.tree];
    this.halos = new Glows(700, G.now, G.mist.oneMinus());
    this.stars = new Glows(400, G.now, G.figure.mul(G.mist.oneMinus()), true); this.stars.mesh.renderOrder = -7;
    this.lines = this.makeLines(); this.deck = this.clouds(); this.flakes = this.snow(); this.team = this.reindeer();
    this.land.add(this.terrain(), ...this.rows.map(r => r.mesh), this.halos.mesh);
    this.sky.add(this.dome(), this.stars.mesh, this.lines);
    this.outside.add(this.sky, this.land, this.deck, this.flakes);
    this.car.add(new THREE.Mesh(sleighModel(), this.near()), this.team, new THREE.Mesh(reinsModel(), this.near()));
    this.sign = this.makeSign();
    this.group.add(this.outside, this.car, this.sign);
    this.reset(-RUN_IN);
  }

  /** The next song down the same valley (so nothing is built twice). */
  setScore(score: Score) { this.score = score; this.reset(-RUN_IN); return this; }
  themeAt() { return 'snow'; }
  /** What only shows above the clouds, for the shader warm-up. */
  get hidden(): THREE.Object3D[] { return [this.deck, this.stars.mesh, this.lines]; }
  refreshLeads() { /* everything is read straight off the song */ }
  horizon() { return Math.max(0, this.last) + FAR / V; }
  resync(from: number) { this.read0 = ''; this.to = Math.min(this.to, Math.floor(from * HZ)); }
  reset(s: number) { this.last = s; this.from = this.to = 0; this.read0 = ''; this.data.fill(0); this.tex.needsUpdate = true; this.starFor = -2; this.alt = 1e9; this.G.fall.value = this.G.drift.value = 0; }

  // ---------------------------------------------------------------- light and air
  /** The colour far things fade to, along `d`: the last of the sunset low on the left, blue everywhere else. */
  private air(d: any) {
    const west = pow(max(dot(normalize(vec3(d.x, 0.001, d.z)), normalize(vec3(-0.75, 0, -0.66))), 0), 3).mul(this.G.dusk), low = exp(max(d.y, 0).mul(-6));
    return mix(vec3(0.014, 0.03, 0.085), vec3(0.075, 0.12, 0.24), low).add(vec3(0.62, 0.2, 0.13).mul(west).mul(low)).add(vec3(0.16, 0.05, 0.12).mul(west).mul(exp(max(d.y, 0).mul(-2.6))));
  }
  private far(c: any, v: any, dist: any) { return mix(mix(c, this.air(v), exp(dist.mul(-0.0031)).oneMinus()), vec3(...FOG), this.G.mist); }
  /** Moonlight, blue light off the sky and the snow, then the air between. */
  private shade(col: any, n: any, glow: any) {
    const w = positionWorld.sub(cameraPosition), dist = length(w), moon = max(dot(n, this.G.moon).mul(0.85).add(0.15), 0);
    const c = col.mul(vec3(0.5, 0.62, 0.95).mul(moon).mul(0.95).add(mix(vec3(0.07, 0.09, 0.17), vec3(0.13, 0.19, 0.36), n.y.mul(0.5).add(0.5)))).add(glow);
    return this.far(c, w.div(dist), dist);
  }
  /** Everything that stands in the valley: paint, stone and snow, and whatever comes on with its note. */
  private stuff() {
    const m = new THREE.MeshBasicNodeMaterial({ fog: false, side: THREE.DoubleSide }), I = attribute('aI', 'vec4'), kind = varying(attribute('mat', 'float'), 'vKind'), at = varying(I.x, 'vAt'), seed = varying(I.y, 'vSeed'), p = varying(positionGeometry, 'vP');
    m.colorNode = Fn(() => {
      const n = normalize(normalWorld), is = (k: number) => step(abs(kind.sub(k)), 0.4), age = this.G.now.sub(at).toVar(), on = smoothstep(-0.03, 0.02, age), pop = on.mul(exp(age.max(0).mul(-3)).mul(1.8).add(1)).toVar();
      const warm = mix(vec3(1.0, 0.46, 0.12), vec3(1.0, 0.66, 0.3), hash(seed.mul(9100)));
      // Fairy lights: bulbs on a net round the tree, each its own colour, twinkling, climbing from the foot as it comes on.
      const big = is(BIG), py = p.y.mul(mix(1.5, 0.8, big)), ring = floor(py), around = floor(mix(float(17).sub(p.y.mul(1.1)).max(5), float(76).sub(p.y.mul(1.28)).max(6), big)), turn = atan(p.x, p.z).div(6.2832).add(0.5).mul(around).add(ring.mul(0.37)), id = floor(turn), b = vec2(fract(turn).sub(0.5).mul(1.5), fract(py).sub(0.5));
      const h = hash(id.mul(13).add(ring.mul(71)).add(seed.mul(5000)).add(500)), bulb = smoothstep(0.22, 0.08, length(b)).add(smoothstep(0.55, 0, length(b)).mul(0.22));
      const hue = select(h.lessThan(0.22), vec3(1.0, 0.13, 0.06), select(h.lessThan(0.5), vec3(1.0, 0.6, 0.14), select(h.lessThan(0.68), vec3(0.12, 0.85, 0.3), select(h.lessThan(0.86), vec3(0.16, 0.42, 1.0), vec3(1.0, 0.25, 0.65)))));
      const tw = sin(U.showTime.mul(h.mul(3).add(2)).add(h.mul(40))).mul(0.25).add(0.85), climb = smoothstep(0, 0.06, age.add(0.7).sub(p.y.mul(0.012))).mul(smoothstep(-0.7, -0.65, age));
      const glow = warm.mul(is(WINDOW)).mul(pop).mul(0.95).add(vec3(1.0, 0.7, 0.36).mul(is(LAMP)).mul(pop).mul(2.2)).add(hue.mul(bulb).mul(tw).mul(climb).mul(pop.add(0.6)).mul(is(BULBS).add(big)).mul(big.mul(0.7).add(1.3))).add(vec3(1.0, 0.8, 0.35).mul(is(STAR)).mul(pop).mul(3));
      const col = mix(attribute('color', 'vec3'), vec3(0.02, 0.028, 0.05), is(WINDOW).add(is(LAMP)).min(1));
      // (A lit house warms its own walls and the snow on its sills.)
      const own = warm.mul(col).mul(pop.min(1.6)).mul(is(WINDOW).oneMinus()).mul(exp(p.y.mul(-0.22))).mul(0.2);
      return this.shade(col, n, glow.add(own));
    })();
    return m;
  }

  // ---------------------------------------------------------------- the valley
  private terrain() {
    const us: number[] = [], zs: number[] = [], pos: number[] = [], idx: number[] = [], W = 46;
    for (let i = -W; i <= W; i++) { const k = i / W; us.push(Math.sign(k) * (Math.abs(k) * 70 + Math.abs(k) ** 3 * 290)); }
    for (let d = -BACK; d < 1050; d += 4 + Math.max(0, d) * 0.022) zs.push(d);
    for (const d of zs) for (const u of us) pos.push(u, 0, -d);
    for (let r = 0; r < zs.length - 1; r++) for (let i = 0; i < us.length - 1; i++) { const p = r * us.length + i, q = p + us.length; idx.push(p, p + 1, q, p + 1, q + 1, q); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    const m = new THREE.MeshBasicNodeMaterial({ fog: false, side: THREE.DoubleSide }), G = this.G;
    // The mesh keeps pace with you and the land runs through it: `at` is where a point really is.
    const u = positionGeometry.x, z = positionGeometry.z.add(G.z), H = (a: any, b: any) => vec3(bendG(b).add(a), groundG(a, b), b), P = H(u, z), N = cross(H(u, z.sub(1.5)).sub(P), H(u.add(1.5), z).sub(P));
    m.positionNode = P;
    const at = varying(P, 'gP'), n0 = varying(N, 'gN'), uu = varying(u, 'gU');
    m.colorNode = Fn(() => {
      const w = positionWorld.sub(cameraPosition), dist = length(w), v = w.div(dist), near = smoothstep(190, 20, dist), n = normalize(n0).toVar();
      n.assign(normalize(n.mul(sign(n.y)).add(vec3(mx_noise_float(at.xz.mul(vec2(0.35, 0.16))), 0, mx_noise_float(at.xz.mul(vec2(0.2, 0.3)).add(9))).mul(0.24).mul(near.mul(0.7).add(0.3)))));
      const snow = mix(vec3(0.66, 0.75, 0.92), vec3(0.9, 0.93, 0.98), mx_noise_float(at.xz.mul(0.05)).mul(0.5).add(0.5));
      // Sparkle: a few crystals in a thousand catch the moon.
      const cell = floor(at.xz.mul(5)), glint = step(0.9965, hash(cell.x.mul(7.13).add(cell.y.mul(113.7)).add(400000))).mul(smoothstep(45, 12, dist)).mul(sin(U.showTime.mul(3).add(cell.x)).mul(0.5).add(0.5));
      // A lane along each bank, trodden by sledges.
      const a = abs(uu), off = a.sub(15.6), lane = smoothstep(1.5, 1.1, abs(off)), ruts = smoothstep(0.22, 0.1, abs(abs(off).sub(0.6))).mul(near);
      const land = this.shade(snow.mul(lane.mul(0.14).oneMinus()).mul(ruts.mul(0.3).oneMinus()), n, vec3(glint.mul(0.9)));
      // The river: black ice with drifts blown over it, lit from below by the bass.
      const t = at.z.negate().div(V), snd = texture(this.tex, vec2(t.mul(HZ).add(0.5).div(COLS), 0.5)).level(0), since = G.now.sub(t), heard = select(since.lessThan(0), exp(since.mul(3)).mul(0.5), exp(since.mul(-0.55)).mul(0.9).add(0.25));
      const crack = smoothstep(0.035, 0.0, abs(mx_noise_float(at.xz.mul(0.22)).add(mx_noise_float(at.xz.mul(0.8)).mul(0.3)))).mul(near), blown = smoothstep(0.02, 0.45, mx_noise_float(at.xz.mul(vec2(0.16, 0.05))));
      const r = reflect(v, normalize(vec3(n.x.mul(0.15), 1, n.z.mul(0.15)))), F = pow(max(v.y.negate(), 0).oneMinus(), 4).mul(0.75).add(0.1);
      const wide = smoothstep(float(4).add(snd.x.mul(7)), 0, a), aur = mix(vec3(0.05, 0.75, 0.6), vec3(0.2, 0.35, 1.0), snd.y);
      const ice = mix(this.air(r).mul(F.mul(1.6)).add(vec3(0.008, 0.02, 0.04)).add(vec3(0.7, 0.8, 1).mul(pow(max(dot(r, G.moon), 0), 90)).mul(0.9)).add(vec3(0.12, 0.17, 0.24).mul(crack)), snow.mul(vec3(0.13, 0.18, 0.32)), blown.mul(0.55))
        .add(aur.mul(wide).mul(snd.x).mul(heard).mul(blown.mul(0.5).oneMinus()).mul(crack.mul(2).add(1.7)));
      return mix(this.far(ice, v, dist), land, smoothstep(9.2, 10.4, a.add(mx_noise_float(at.xz.mul(0.13)).mul(1.4))));
    })();
    const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false;
    return mesh;
  }

  /** Cloud from above, by moonlight. It is only there once you are through it. */
  private clouds() {
    const pos: number[] = [], idx: number[] = [], R = 60, A = 96;
    for (let r = 0; r <= R; r++) for (let a = 0; a < A; a++) { const d = 4 + 1500 * (r / R) ** 2.1, th = (a / A) * Math.PI * 2; pos.push(Math.sin(th) * d, 0, Math.cos(th) * d); }
    for (let r = 0; r < R; r++) for (let a = 0; a < A; a++) { const p = r * A + a, q = r * A + ((a + 1) % A); idx.push(p, q, p + A, q, q + A, p + A); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    const m = new THREE.MeshBasicNodeMaterial({ fog: false, side: THREE.DoubleSide, transparent: true }), G = this.G;
    const puff = (p: any) => { const q = vec3(p.x, p.y, U.showTime.mul(1.2)).mul(0.012); return abs(mx_noise_float(q)).mul(34).add(abs(mx_noise_float(q.mul(2.6).add(5))).mul(15)).add(mx_noise_float(q.mul(0.3)).mul(14)).sub(2); };
    const p = vec2(positionGeometry.x, positionGeometry.z.add(G.z)), y = puff(p), e = 4;
    m.positionNode = vec3(positionGeometry.x, y, positionGeometry.z);
    const n = varying(normalize(vec3(y.sub(puff(p.add(vec2(e, 0)))), e, y.sub(puff(p.add(vec2(0, e)))))), 'cN'), hy = varying(y, 'cY'), q = varying(p, 'cP');
    m.colorNode = Fn(() => {
      const w = positionWorld.sub(cameraPosition), dist = length(w), v = w.div(dist), fine = mx_noise_float(vec3(q.mul(0.09), 3)).add(mx_noise_float(vec3(q.mul(0.24), 7)).mul(0.5)).mul(0.3).mul(smoothstep(320, 40, dist)), nn = normalize(n.add(vec3(fine, 0, fine.negate())));
      const lit = max(dot(nn, G.moon).mul(0.62).add(0.38), 0), rim = pow(max(dot(v, G.moon), 0), 5);
      const c = mix(vec3(0.09, 0.11, 0.21), vec3(0.72, 0.76, 0.92), pow(lit, 1.6).mul(smoothstep(-4, 20, hy).mul(0.8).add(0.2))).add(vec3(0.42, 0.45, 0.55).mul(rim).mul(lit)).add(vec3(0.03, 0.12, 0.1).mul(G.aurora).mul(nn.y).mul(0.4));
      return mix(mix(c, this.air(v).add(vec3(0.04, 0.055, 0.1)), exp(dist.mul(-0.0016)).oneMinus()), vec3(...FOG), G.mist);
    })();
    m.opacityNode = G.above;
    const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 1;
    return mesh;
  }

  // ---------------------------------------------------------------- the sky
  private dome() {
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, fog: false, depthWrite: false }), G = this.G;
    m.colorNode = Fn(() => {
      const d = normalize(positionLocal).toVar(), up = max(d.y, 0), c = this.air(d).toVar(), t = U.showTime, az = atan(d.x, d.z.negate());
      // Stars, two sizes; those round the last hi-hat flare.
      const S = (k: number, keep: number, size: number) => { const p = d.mul(k), h = hash(floor(p).dot(vec3(1, 57, 113)).add(50000)), f = fract(p).sub(0.5).add(vec3(hash(h.mul(9100)), hash(h.mul(5700)), hash(h.mul(3300))).sub(0.5).mul(0.5)); return step(keep, h).mul(smoothstep(size, 0, length(f))).mul(fract(h.mul(711)).pow(2).mul(1.6).add(0.2)).mul(sin(t.mul(fract(h.mul(97)).mul(3).add(1)).add(h.mul(300))).mul(0.25).add(0.8)); };
      const flare = exp(length(d.sub(G.hat.xyz)).mul(-13)).mul(G.hat.w).mul(7).add(1), night = G.dusk.mul(0.5).oneMinus();
      c.addAssign(vec3(0.8, 0.88, 1).mul(S(170, 0.984, 0.34).add(S(75, 0.99, 0.22).mul(1.8))).mul(smoothstep(0.03, 0.35, up)).mul(night).mul(flare));
      // The aurora: curtains hanging off slow wandering lines.
      const q = d.xz.div(up.add(0.22)), fold = mx_noise_float(vec3(q.mul(0.9), t.mul(0.05))).mul(0.8).add(mx_noise_float(vec3(q.mul(2.6), t.mul(0.09))).mul(0.3));
      const band = (off: number) => { const x = q.y.add(q.x.mul(0.35)).add(fold).add(off), hang = select(x.lessThan(0), exp(x.mul(9)), exp(x.mul(-1.7))); return hang.mul(mx_noise_float(vec2(q.x.mul(7).add(fold.mul(6)), t.mul(0.35))).mul(0.35).add(0.65)); };
      c.addAssign(mix(vec3(0.05, 0.85, 0.48), vec3(0.5, 0.16, 0.9), smoothstep(0.25, 0.75, up)).mul(band(1.35).add(band(2.5).mul(0.7))).mul(smoothstep(0.08, 0.3, up)).mul(G.aurora).mul(0.5));
      // The moon.
      const M = vec3(MOON.x, MOON.y, MOON.z), X = normalize(cross(vec3(0, 1, 0), M)), Y = cross(M, X), mu = max(dot(d, M), 0), p = vec2(dot(d, X), dot(d, Y)).div(0.062), r = length(p), ball = float(1).sub(r.mul(r)).max(0).sqrt(), face = vec3(p, ball);
      const seas = smoothstep(-0.05, 0.35, mx_noise_float(face.mul(1.6).add(4)).add(mx_noise_float(face.mul(4)).mul(0.35))), pits = mx_noise_float(face.mul(9)).mul(0.12);
      c.assign(mix(c, vec3(1.0, 0.97, 0.9).mul(seas.mul(-0.42).add(1).add(pits)).mul(ball.mul(0.35).add(0.75)).mul(1.25), smoothstep(1.02, 0.97, r).mul(step(0, dot(d, M)))));
      c.addAssign(vec3(0.42, 0.52, 0.75).mul(pow(mu, 60).mul(0.4).add(pow(mu, 9).mul(0.1))));
      // Mountains, two ranges deep, with snow on their moonlit sides.
      for (const [k, tall, sd, solid] of [[5, 0.2, 3, 0.42], [8, 0.125, 11, 0.7]]) {
        const ridge = (a: any) => { const w = vec2(sin(a), cos(a)).mul(k); return abs(mx_noise_float(vec3(w, sd))).oneMinus().mul(0.62).add(abs(mx_noise_float(vec3(w.mul(2.6), sd + 4))).oneMinus().mul(0.26)).add(mx_noise_float(vec3(w.mul(8), sd)).mul(0.07)).mul(tall).sub(tall * 0.35); };
        const h = ridge(az), slope = h.sub(ridge(az.add(0.012))).mul(28), lit = smoothstep(-0.25, 0.5, slope.add(mx_noise_float(vec3(az.mul(k * 5).add(d.y.mul(20)), d.y.mul(60), sd)).mul(0.9)));
        const rock = mix(vec3(0.03, 0.05, 0.12), vec3(0.32, 0.4, 0.62), lit), haze = this.air(vec3(d.x, 0.02, d.z));
        c.assign(mix(c, mix(haze, rock, smoothstep(0, tall * 0.42, d.y).mul(solid)), smoothstep(h.add(0.0012), h.sub(0.0012), d.y)));
      }
      return mix(c, vec3(...FOG), G.mist);
    })();
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1900, 48, 32), m); mesh.renderOrder = -10; mesh.frustumCulled = false;
    return mesh;
  }

  /** The strokes of the constellation, each drawn in the time between its two notes. */
  private makeLines() {
    const g = new THREE.BufferGeometry(), N = 200;
    g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(N * 18), 3)); g.setAttribute('aL', new THREE.Float32BufferAttribute(new Float32Array(N * 24), 4));
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide }), L = varying(attribute('aL', 'vec4'), 'lL'), G = this.G;
    // aL: how far along, its two times, and which side of the middle.
    m.colorNode = vec3(0.42, 0.62, 1.0).mul(step(L.x, G.now.sub(L.y).div(L.z.sub(L.y).max(0.02)))).mul(smoothstep(1, 0.1, abs(L.w))).mul(0.6).mul(G.figure).mul(G.mist.oneMinus());
    const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = -8; g.setDrawRange(0, 0);
    return mesh;
  }
  private constellation(k: number) {
    this.stars.clear();
    const S = this.score.sections, sec = S[k], P = this.lines.geometry.attributes.position as THREE.BufferAttribute, L = this.lines.geometry.attributes.aL as THREE.BufferAttribute;
    let n = 0;
    if (sec) {
      const end = S[k + 1]?.t ?? this.score.track.durationSec, all = this.lead.filter(e => e.t >= sec.t && e.t < end - 0.1), notes = all.filter((e, i) => !all.some((o, j) => j !== i && Math.abs(o.t - e.t) < 0.09 && (o.pitch! > e.pitch! || (o.pitch === e.pitch && j < i)))).slice(0, 190), R = 1500;
      const pts = notes.map(e => { const az = THREE.MathUtils.degToRad(lerp(-40, 34, (e.t - sec.t) / Math.max(1, end - sec.t))), el = THREE.MathUtils.degToRad(8 + this.high(e.pitch!) * 13 + rnd(e.t) * 2); return new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).multiplyScalar(R); });
      pts.forEach((p, i) => {
        this.stars.add(p.x, p.y, p.z, 34 + notes[i].vel * 22 + Math.min(1.5, notes[i].dur) * 14, notes[i].t, [0.75, 0.86, 1.0]);
        if (!i) return;
        const a = pts[i - 1], side = new THREE.Vector3().crossVectors(p.clone().sub(a), p).normalize().multiplyScalar(2.2), t0 = Math.max(notes[i - 1].t, notes[i].t - 0.5);
        for (const [q, x, sd] of [[a, 0, 1], [a, 0, -1], [p, 1, 1], [p, 1, 1], [a, 0, -1], [p, 1, -1]] as const) { P.setXYZ(n, q.x + side.x * sd, q.y + side.y * sd, q.z + side.z * sd); L.setXYZW(n++, x, t0, notes[i].t, sd); }
      });
    }
    this.stars.done(); P.needsUpdate = L.needsUpdate = true; this.lines.geometry.setDrawRange(0, n);
  }

  // ---------------------------------------------------------------- snow
  private snow() {
    const N = 2600, g = new THREE.PlaneGeometry(2, 2), s = new Float32Array(N * 4), G = this.G;
    for (let i = 0; i < s.length; i++) s[i] = rnd(i * 3.7 + 1);
    g.setAttribute('aS', new THREE.InstancedBufferAttribute(s, 4));
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide }), S = attribute('aS', 'vec4'), B = vec3(64, 34, 100);
    const c = fract(S.xyz.add(vec3(G.fall.mul(S.w.sub(0.5)).mul(0.5), G.fall.negate().mul(S.w.mul(0.5).add(0.7)), G.drift).div(B))).mul(B).sub(vec3(32, 15, 92)), wander = vec3(sin(G.fall.mul(1.3).add(S.w.mul(50))), 0, cos(G.fall.add(S.x.mul(50)))).mul(0.35);
    const X = cameraWorldMatrix.mul(vec4(1, 0, 0, 0)).xyz, Y = cameraWorldMatrix.mul(vec4(0, 1, 0, 0)).xyz, there = step(S.w, G.snow), size = fract(S.w.mul(77)).mul(0.035).add(0.028).mul(there);
    m.positionNode = c.add(wander).add(X.mul(positionGeometry.x).add(Y.mul(positionGeometry.y)).mul(size)).add(vec3(0, 0, positionGeometry.y.mul(G.rush).mul(0.24).mul(there)));
    const dist = varying(length(c), 'sD'), r = length(uv().sub(0.5).mul(2));
    m.colorNode = vec3(0.72, 0.82, 1.0); m.opacityNode = smoothstep(1, 0.25, r).mul(smoothstep(2.5, 7, dist)).mul(smoothstep(92, 40, dist)).mul(0.75);
    const mesh = new THREE.InstancedMesh(g, m, N), I = new THREE.Matrix4(); for (let i = 0; i < N; i++) mesh.setMatrixAt(i, I);
    mesh.frustumCulled = false; mesh.renderOrder = 5;
    return mesh;
  }

  // ---------------------------------------------------------------- the sleigh and its team
  /** Things you could reach out and touch: they shine a little, and take the light of the lantern on the dash. */
  private near() {
    const m = new THREE.MeshBasicNodeMaterial({ fog: false, side: THREE.DoubleSide }), kind = varying(attribute('mat', 'float'), 'nK'), G = this.G;
    m.colorNode = Fn(() => {
      const n = normalize(normalWorld).toVar(), w = positionWorld.sub(cameraPosition), v = normalize(w), is = (k: number) => step(abs(kind.sub(k)), 0.4), col = attribute('color', 'vec3');
      n.assign(n.mul(sign(dot(n, v)).negate()));
      const L = vec3(0, -0.72, -2.0).sub(w), l = length(L), to = L.div(l), lamp = max(dot(n, to).mul(0.7).add(0.3), 0).div(l.mul(l).mul(0.9).add(0.5)).mul(G.kick.mul(0.25).add(0.75));
      const r = reflect(v, n), env = this.air(r).add(vec3(0.7, 0.8, 1).mul(pow(max(dot(r, G.moon), 0), 30))).add(vec3(1.0, 0.55, 0.2).mul(pow(max(dot(r, to), 0), 12)).mul(0.7)), F = pow(max(dot(v, n).negate(), 0).oneMinus(), 4);
      const gold = is(GOLD), fur = is(FUR), shine = is(PAINT).mul(F.mul(0.7).add(0.07)), fluff = is(CLOTH).mul(F).mul(0.25);
      const base = col.mul(vec3(0.4, 0.5, 0.8).mul(max(dot(n, G.moon), 0)).mul(0.8).add(vec3(0.09, 0.12, 0.22)).add(vec3(1.0, 0.56, 0.24).mul(lamp).mul(1.15)));
      return mix(base.mul(gold.mul(0.7).oneMinus()).add(env.mul(shine.add(col.mul(gold).mul(1.5)))).add(col.mul(fluff)).add(mix(vec3(0.3, 0.4, 0.7), this.air(v).mul(2), 0.4).mul(F.mul(0.9).add(max(n.y, 0).mul(0.22)).mul(fur))).add(col.mul(vec3(0.3, 0.33, 0.45)).mul(fur)), vec3(1.0, 0.66, 0.3).mul(G.kick.mul(0.8).add(1.6)), is(LAMP));
    })();
    return m;
  }
  /** Four pairs and a leader, at a gallop: one stride to the beat. */
  private reindeer() {
    const geo = reindeerModel(), m = this.near(), N = 9, G = this.G, me = attribute('aWho', 'vec4'), who = me.w, leg = attribute('aLeg', 'vec4'), p = positionGeometry;
    // (A positionNode replaces the instance's own matrix, so each one's place in the team comes along as an attribute.)
    geo.setAttribute('aWho', new THREE.InstancedBufferAttribute(new Float32Array(Array.from({ length: N }, (_, i) => [i === 8 ? 0 : i % 2 ? 0.82 : -0.82, -2.35 + (i >> 1) * 0.2, i === 8 ? -19.2 : -6 - (i >> 1) * 3.2, i]).flat()), 4));
    // Fore and hind legs reach and gather in turn, folding below the knee on the way forward; the back rocks between them.
    const hind = leg.w.greaterThan(1.5), at = G.stride.add(who.mul(0.083)), c1 = at.add(leg.z).mul(6.2832), swing = sin(c1).mul(0.72).mul(G.run), fold = max(cos(c1), 0).mul(select(hind, -0.95, 0.95)).mul(G.run).mul(smoothstep(0.62, 0.4, p.y));
    const rot = (q: any, cy: any, cz: any, a: any) => { const y = q.y.sub(cy), z = q.z.sub(cz); return vec3(q.x, y.mul(cos(a)).sub(z.mul(sin(a))).add(cy), y.mul(sin(a)).add(z.mul(cos(a))).add(cz)); };
    const knee = rot(p, float(0.57), leg.y.add(select(hind, 0.14, 0)), fold), moved = mix(p, rot(knee, leg.x, leg.y, swing), step(0.5, leg.w)), c2 = at.mul(6.2832);
    m.positionNode = rot(moved, float(1.1), float(0), sin(c2).mul(0.1).mul(G.run)).add(vec3(0, cos(c2.add(0.7)).mul(0.11).mul(G.run), 0)).add(me.xyz);
    const mesh = new THREE.InstancedMesh(geo, m, N), M = new THREE.Matrix4();
    for (let i = 0; i < N; i++) mesh.setMatrixAt(i, M);
    mesh.frustumCulled = false;
    return mesh;
  }

  // ---------------------------------------------------------------- the sign
  private canvas = document.createElement('canvas');
  private text = { name: '', line2: '', status: '', p: null as number | null };
  private makeSign() {
    this.canvas.width = 1024; this.canvas.height = 576;
    this.canvas.getContext('2d'); // (blank until drawn on: sent without one, the card refuses it)
    const tex = new THREE.CanvasTexture(this.canvas); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(9.6, 5.4), new THREE.MeshBasicMaterial({ map: tex, transparent: true, fog: false, depthTest: false }));
    mesh.renderOrder = 8;
    return mesh;
  }
  card(kind: 'landing' | 'title' | 'end', info: CardInfo): boolean {
    const plain = kind === 'landing' && info.name === 'Gondryator', end = kind === 'end';
    this.text = { name: plain ? 'The Sleigh' : end ? 'Happy Christmas' : info.name, line2: plain ? 'Drop a music file' : end ? this.score.track.title || 'and to all a good night' : info.line2, status: '', p: null };
    this.draw();
    return true;
  }
  setWaiting(text: string, progress: number | null = null) {
    const status = text === 'Waiting for a clear line' ? 'Checking the list twice' : text.replace('Departs in', 'Away in').replace('Departing', 'Up and away'), p = progress === null ? null : Math.round(progress * 60) / 60;
    if (status === this.text.status && p === this.text.p) return;
    this.text.status = status; this.text.p = p; this.draw();
  }
  private draw() {
    const g = this.canvas.getContext('2d')!, { name, line2, status, p } = this.text, W = 1024, H = 576;
    g.clearRect(0, 0, W, H);
    const wood = g.createLinearGradient(0, 70, 0, 500); wood.addColorStop(0, '#5a3420'); wood.addColorStop(1, '#38200f');
    g.fillStyle = wood; g.beginPath(); g.roundRect(60, 74, W - 120, 430, 34); g.fill();
    g.strokeStyle = 'rgba(20,10,4,0.35)'; g.lineWidth = 3;
    for (let i = 1; i < 5; i++) { g.beginPath(); for (let x = 64; x <= W - 64; x += 20) g.lineTo(x, 74 + i * 86 + Math.sin(x * 0.02 + i * 9) * 2); g.stroke(); }
    g.lineWidth = 1.2;
    for (let i = 0; i < 26; i++) { const y = 90 + rnd(i) * 400, x = 90 + rnd(i + 50) * 700; g.beginPath(); g.moveTo(x, y); g.bezierCurveTo(x + 60, y + 3, x + 100, y - 3, x + 60 + rnd(i + 9) * 140, y); g.stroke(); }
    g.strokeStyle = '#d9a441'; g.lineWidth = 5; g.beginPath(); g.roundRect(84, 98, W - 168, 382, 22); g.stroke();
    // Snow along the top, and icicles.
    g.fillStyle = '#eef4ff'; g.beginPath(); g.moveTo(50, 92);
    for (let x = 50; x <= W - 50; x += 6) g.lineTo(x, 58 - 16 * Math.sin(((x - 50) / (W - 100)) * Math.PI) - 7 * Math.sin(x * 0.021) - 4 * Math.sin(x * 0.05));
    for (let x = W - 50; x >= 50; x -= 6) g.lineTo(x, 90 + Math.max(0, Math.sin(x * 0.09) * Math.sin(x * 0.023)) * 30);
    g.fill();
    // The bulbs round the edge show how far the reading has got.
    const spots: [number, number][] = [];
    for (let i = 5; i >= 0; i--) spots.push([72, 440 - i * 58]);
    for (let i = 0; i < 17; i++) spots.push([96 + i * 52, 492]);
    for (let i = 0; i < 6; i++) spots.push([W - 72, 440 - i * 58]);
    const on = p === null ? spots.length : Math.round(p * spots.length);
    spots.forEach(([x, y], i) => {
      const c = BRIGHT[i % 5].map(v => Math.round(255 * Math.sqrt(v) * (i < on ? 1 : 0.3)));
      if (i < on) { const h = g.createRadialGradient(x, y, 2, x, y, 30); h.addColorStop(0, `rgba(${c},0.6)`); h.addColorStop(1, `rgba(${c},0)`); g.fillStyle = h; g.fillRect(x - 30, y - 30, 60, 60); }
      g.fillStyle = `rgb(${c})`; g.beginPath(); g.ellipse(x, y, 9, 12, 0, 0, 7); g.fill();
    });
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#ffeccb';
    const words = name.split(' '); let lines = [name];
    if (name.length > 18 && words.length > 1) { let best = 1e9, k = 1; for (let i = 1; i < words.length; i++) { const d = Math.abs(words.slice(0, i).join(' ').length - words.slice(i).join(' ').length); if (d < best) { best = d; k = i; } } lines = [words.slice(0, k).join(' '), words.slice(k).join(' ')]; }
    let size = 100; do { size -= 3; g.font = `italic 700 ${size}px Georgia, serif`; } while (size > 26 && lines.some(l => g.measureText(l).width > 780));
    lines.forEach((l, i) => g.fillText(l, W / 2, 232 + (i - (lines.length - 1) / 2) * size * 1.1, 800));
    g.font = '400 36px Georgia, serif'; g.fillStyle = '#e8c68e'; g.fillText(line2, W / 2, 352, 760);
    if (status) { g.font = '700 32px Georgia, serif'; g.fillStyle = '#ffd35c'; g.fillText(status, W / 2, 424, 760); }
    (this.sign.material as THREE.MeshBasicMaterial).map!.needsUpdate = true;
  }

  // ---------------------------------------------------------------- the song, laid out along the valley
  private high(p: number) { return Math.min(1, Math.max(0, (p - this.lo) / (this.hi - this.lo))); }
  private aloft(t: number) { return sectionAt(this.score, t).section?.label === 'breakdown'; }

  private read() {
    const ev = this.score.events, S = this.score.sections, M = this.score.moments ?? [], key = `${ev.length}:${S.length}:${M.length}:${this.score.final}`;
    if (key === this.read0) return;
    this.read0 = key; this.starFor = -2; this.haloKey = ''; this.wood0 = 1e9;
    this.lead = ev.filter(e => (e.stem === 'other' || e.stem === 'vocals') && e.kind === 'note' && e.pitch);
    this.hats = ev.filter(e => e.kind === 'hat'); this.kicks = ev.filter(e => e.kind === 'kick');
    const p = this.lead.map(e => e.pitch!).sort((a, b) => a - b);
    if (p.length > 8) { this.lo = p[Math.floor(p.length * 0.04)] - 1; this.hi = Math.max(this.lo + 12, p[Math.floor(p.length * 0.96)] + 1); }
    // (The great tree stands on the left bank: nothing else is built in its way.)
    const drops = M.filter(m => m.kind === 'drop').map(m => m.t), free = (t: number, u: number, r: number) => u > 0 || !drops.some(d => Math.abs(d - t) * V < r);
    const H: Thing[][] = [[], [], []];
    this.lead.forEach((e, i) => {
      if (this.aloft(e.t)) return;
      const up = 25 + this.high(e.pitch!) * 74 + rnd(e.t) * 3, want = i % 2 ? 1 : -1, side = up < 55 && !free(e.t, want, 34) ? 1 : want, r = rnd(e.t * 3.1 + 7);
      H[Math.floor(r * 3)].push({ t: e.t, u: side * up, s: 0.95 + Math.min(1.5, e.dur) * 0.3, turn: -side * 0.92 + (rnd(e.t + 1) - 0.5) * 0.6, seed: r, vel: e.vel });
    });
    // After the last note the rest of the village comes on, house by house away up the valley, so you leave it lit.
    const tail = ev[ev.length - 1];
    if (this.score.final && tail) for (let i = 0; i < 84; i++) { const k = i >> 1, r = rnd(i * 7.7), side = i % 2 ? 1 : -1; H[Math.floor(r * 3)].push({ t: tail.t + (k + 1) * 0.36, on: tail.t + 0.4 + i * 0.05, u: side * (24 + ((k * 23) % 62) + r * 5), s: 1.1, turn: -side * 0.92 + (r - 0.5) * 0.6, seed: r, vel: 0.8 }); }
    this.houses.forEach((h, k) => h.set(H[k]));
    this.lamps.set(this.kicks.filter(e => !this.aloft(e.t)).flatMap(e => [-1, 1].map(sd => ({ t: e.t, u: sd * 13.4, s: 1.5, turn: 0, seed: 0.5, vel: e.vel }))));
    this.firs.set(ev.filter(e => e.kind === 'snare' && !this.aloft(e.t)).map((e, i) => { const sd = i % 2 && free(e.t, -1, 24) ? -1 : 1; return { t: e.t, u: sd * (19.5 + rnd(e.t) * 2), s: 0.85 + e.vel * 0.45, turn: rnd(e.t) * 6, seed: rnd(e.t), vel: e.vel }; }));
    this.tree.set(drops.map(t => ({ t, u: -29, s: 1, turn: 0, seed: 0.3, vel: 1 })));
    // A church to each part of the song, coming on with its first beat.
    this.church.set(S.filter(s => s.t > 1 && s.label !== 'breakdown').map(s => ({ t: s.t, u: 58, s: 1.25, turn: -0.9, seed: 0.2, vel: 1 })));
  }
  /** Woods on the slopes, by hash, wherever nobody lives. */
  private plant(z: number) {
    const C = 9, c0 = Math.floor((-z - BACK) / C / 4) * 4;
    if (c0 === this.wood0) return;
    this.wood0 = c0;
    const L: Thing[] = [], built = [...this.houses, this.church, this.tree];
    for (let c = c0; c < c0 + (FAR + BACK) / C; c++) for (let k = 0; k < Math.round(12 * QUALITY.density); k++) {
      const h = rnd(c * 17.3 + k * 5.71), sd = k % 2 ? 1 : -1, grove = Math.sin(c * 0.21 + sd * 2) * 0.5 + 0.5, u = sd * (24 + 170 * h ** 0.75), t = (c + rnd(c + k * 31)) * C / V;
      if (rnd(c * 3.3 + k) > 0.35 + grove * 0.6) continue;
      const taken = built.some(row => { const r = row === this.tree ? 24 : row === this.church ? 17 : 10, w = r / V; for (let i = before(row.things, t - w) + 1; i < row.things.length && row.things[i].t < t + w; i++) if (Math.abs(row.things[i].u - u) < r) return true; return false; });
      if (!taken) L.push({ t, u, s: 0.65 + rnd(c * 7 + k) * 0.75, turn: h * 6, seed: h, vel: 0 });
    }
    this.woods.set(L);
  }
  /** Keep the ice's strip of sound filled from behind you to well ahead, never past what is final. */
  private listen(now: number, frontier: number) {
    const a = Math.floor((now - BACK / V - 4) * HZ), b = Math.floor(Math.min(frontier, now + 34) * HZ), E = this.score.envelopes;
    if (this.to < a || this.from > a + HZ) { this.data.fill(0); this.from = this.to = Math.max(0, a); }
    if (b <= this.to) return;
    for (let i = this.to; i < b; i++) { const c = (i % COLS) * 4; this.data[c] = 255 * Math.min(1, sampleEnvelope(E.bass, i / HZ)); this.data[c + 1] = 255 * Math.min(1, sampleEnvelope(E.mix, i / HZ)); this.data[c + 3] = 255; }
    this.to = b; this.from = Math.max(this.from, a); this.tex.needsUpdate = true;
  }
  private lightUp(z: number) {
    const key = `${Math.floor(-z / 20)}:${this.read0}`;
    if (key === this.haloKey) return;
    this.haloKey = key; this.halos.clear();
    const put = (row: Row, dy: number, size: number, c: (o: Thing) => number[]) => {
      for (let i = before(row.things, (-z - 40) / V) + 1; i < row.things.length && row.things[i].t < (-z + NOW + 230) / V; i++) { const o = row.things[i], zz = -o.t * V; this.halos.add(bend(zz) + o.u, ground(o.u, zz) + dy * o.s, zz, size * o.s, o.on ?? o.t, c(o)); }
    };
    for (const h of this.houses) put(h, 2.4, 9, o => [0.6 + o.vel * 0.2, 0.3, 0.09]);
    put(this.lamps, 4.3, 4.6, () => [1.3, 0.8, 0.32]); put(this.firs, 5, 8, o => BRIGHT[Math.floor(o.seed * 5)].map(v => v * 0.32)); put(this.church, 9, 20, () => [0.55, 0.32, 0.12]);
    put(this.tree, 26, 60, () => [0.5, 0.33, 0.14]); put(this.tree, 57, 26, () => [1.0, 0.8, 0.42]);
    this.halos.done();
  }

  // ---------------------------------------------------------------- every frame
  /** Where in the song's valley we are, in seconds: the team picks up speed through the run-in, and slows at the end. */
  private spun(s: number, running: boolean) {
    if (!running || s < -RUN_IN) return -RUN_IN / 2;
    const D = this.score.track.durationSec || 1e9;
    if (s < 0) return -RUN_IN / 2 + ((s + RUN_IN) ** 2) / (2 * RUN_IN);
    if (s > D) { const u = Math.min(s - D, 12); return D + u - (u * u) / 30; }
    return s;
  }
  /** How high to fly: low over the loud parts, over the clouds in a breakdown, and down out of them exactly on what follows. */
  private height(t: number) {
    const H: Record<string, number> = { intro: 33, verse: 25, chorus: 19, drop: 18, breakdown: CLOUD + 34, outro: 36 }, S = this.score.sections, { section, index } = sectionAt(this.score, t);
    if (!section) return 30;
    const prev = S[index - 1], next = S[index + 1], up = section.label === 'breakdown';
    let h = H[section.label] ?? 25;
    if (prev && prev.label !== 'breakdown') h = lerp(H[prev.label] ?? 25, h, smooth((t - section.t) / (up ? 3 : 2.4)));
    if (up && next) h = lerp(h, H[next.label] ?? 25, smooth((t - next.t + 1.5) / 1.5));
    return h;
  }

  update(s: number, dt: number, _gaze: GazeSource, frontier: number, running: boolean) {
    const G = this.G, sc = this.score, D = sc.track.durationSec || 1e9, now = this.spun(s, running), playing = running && s >= 0;
    const jump = Math.abs(s - this.last) > 1 || this.alt > 1e8, ease = (tau: number) => (jump ? 1 : 1 - Math.exp(-dt / tau)), on = running ? smooth((s + RUN_IN) / RUN_IN) : 0, away = running ? smooth((s - D - 0.5) / 6) : 0;
    const level = (e: any) => (playing ? sampleEnvelope(e, now) : 0);
    this.last = s;
    this.read();
    this.listen(now, running || sc.final ? frontier : Math.min(frontier, sc.frontierSec));
    // You are NOW metres short of the line where things happen.
    const z = -now * V + NOW, slope = (bend(z - 40) - bend(z)) / 40;
    G.now.value = now; G.z.value = z;
    this.plant(z); this.lightUp(z);
    for (const r of this.rows) r.update(z);
    // Flying: a swell from the bass, a lean into each bend, and nose up or down as the height changes.
    const h = this.height(now) + away * 60, climb = jump || !dt ? 0 : (h - this.alt) / Math.max(dt, 1 / 120) / V, curve = (bend(z - 80) - 2 * bend(z - 40) + bend(z)) / 1600;
    this.alt = h;
    this.swell += (level(sc.envelopes.bass) - this.swell) * ease(0.3);
    this.bank += (THREE.MathUtils.clamp(curve * 60, -0.2, 0.2) - this.bank) * ease(0.6);
    this.pitch += (THREE.MathUtils.clamp(climb * 0.3, -0.32, 0.26) - this.pitch) * ease(0.3);
    const y = h + this.swell * 1.6 + Math.sin(s * 0.7) * 0.4;
    this.outside.rotation.set(-this.pitch - 0.02, Math.atan(slope), this.bank, 'ZXY');
    this.land.position.set(-bend(z), -y, -z);
    G.moon.value.copy(MOON).applyEuler(this.outside.rotation);
    G.above.value = smooth((h - CLOUD - 6) / 16); G.mist.value = Math.min(0.97, Math.exp(-(((h - CLOUD) / 17) ** 2)) * 1.05);
    this.deck.visible = G.above.value > 0.004; this.deck.position.y = CLOUD - y - 16; this.land.visible = G.above.value < 0.996;
    G.dusk.value = running ? 1 - smooth(s / Math.min(D, 240)) * 0.8 : 1;
    G.aurora.value += (0.18 + (playing ? level(sc.envelopes.mix) : 0.2) * 0.7 + G.above.value * 0.7 - G.aurora.value) * ease(0.8);
    // Kicks and hats, straight off the score.
    const k = this.kicks[before(this.kicks, now)], kick = G.kick.value = running && k ? k.vel * Math.exp(-(now - k.t) / 0.16) : 0, hat = this.hats[before(this.hats, now)];
    if (running && hat) { const az = (rnd(hat.t * 7) - 0.5) * 1.9, el = 0.25 + rnd(hat.t * 3) * 0.6; G.hat.value.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el), hat.vel * Math.exp(-(now - hat.t) / 0.13)); } else G.hat.value.w = 0;
    // Snow: thicker through a build, and every flake holds its breath for the last beat before a drop.
    const b = before(sc.beats, now), beat = sc.beats[b] && sc.beats[b + 1] ? sc.beats[b + 1].t - sc.beats[b].t : 0.5;
    let build = level(sc.envelopes.rise), held = 0;
    if (running) for (const m of sc.moments ?? []) if (m.kind === 'drop' && m.t > now && m.t < now + 7) { build = Math.max(build, smooth(1 - (m.t - now) / 7)); held = 1 - smooth((m.t - now - beat) / 0.2); }
    G.snow.value += ((0.26 + build * 0.74 - G.above.value * 0.2 * (1 - build)) * (0.35 + 0.65 * QUALITY.particles) - G.snow.value) * ease(0.5);
    G.fall.value += dt * (1.6 + build * 2) * (1 - held); G.drift.value += dt * V * 0.8 * on * (1 - held); G.rush.value = on * (1 - held) * (0.7 + build * 1.2);
    this.flakes.count = fewer(2600);
    // Constellations: this breakdown's, from its first note until the cloud closes over it.
    const { section, index } = sectionAt(sc, now), want = running && section?.label === 'breakdown' ? index : -1;
    if (want !== this.starFor) { this.starFor = want; this.constellation(want); }
    this.stars.mesh.visible = this.lines.visible = want >= 0;
    // The team keeps step, easing in from a stand.
    const ph = b >= 0 ? b + Math.min(1, (now - sc.beats[b].t) / beat) : now * 2;
    G.stride.value = ph + 0.18; G.run.value = on * (1 - away * 0.35);
    this.car.position.set(0, kick * -0.02 + Math.sin(ph * Math.PI * 2) * 0.012 * on, 0);
    this.team.rotation.set(THREE.MathUtils.clamp(climb * 0.12, -0.12, 0.14), slope * 0.25, 0);
    // The sign stands ahead while you wait and lifts away; it comes back with a greeting.
    const show = Math.max(running ? 1 - smooth((s + RUN_IN) / 2) : 1, running ? smooth((s - D - 1.5) / 2.5) : 0);
    this.sign.visible = show > 0.001; this.sign.position.set(0, 2.5 + (1 - show) * 9, -13); (this.sign.material as THREE.MeshBasicMaterial).opacity = show;
    this.activeCount = [...this.houses, this.lamps, this.firs, this.tree].reduce((n, r) => n + r.mesh.count, 0);
    this.metric.hits = this.metric.total = before(this.lead, now) + 1;
  }
}
