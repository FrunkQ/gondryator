// @ts-nocheck -- TSL node typings are too strict for swizzles and number arguments.
// The Kitchen Kit: a breakfast table where every hit puts down another drum, and they all stay.
//
//   kick          a bass drum with its toms and a crash
//   snare         a snare on its stand
//   hat           a hi-hat
//   bass          a speaker, bigger for lower notes
//   melody        a milk bottle, filled as high as the note is high
//   pads          an accordion, drawn out for as long as the chord holds
//   sections      a new table runner, and a new finish for the drums; a part that returns brings its own back
//   breakdown     dusk: the bottles glow, and you rise to see everything the song has put down so far
//   build, drop   the toaster heats up, and pops on the drop
//   the end       up to the ceiling, and the whole song played again round the spiral
//
// Everything stands on one long spiral out from the toaster, in the song's own order, so the table fills up with
// the song. A hit is also heard by what's already there: it runs out over the table as a ring, and every kick drum
// it reaches jumps to a kick, every snare to a snare. Where things stand never changes, so a frame costs one short
// strip of numbers (the last few seconds of hits) however full the table is. Models: models-table.ts.

import * as THREE from 'three/webgpu';
import {
  Fn, uniform, attribute, positionGeometry, normalGeometry, varying, texture, vec2, vec3, vec4, float, mix, max, abs, exp, pow, dot, sin, cos,
  normalize, reflect, length, smoothstep, step, sign, fract, floor, hash, clamp, select, atan, sqrt, mx_noise_float, mod,
} from 'three/tsl';
import type { Pack } from '../packs/types';
import { sectionAt, type Score, type ScoreEvent } from '../score/types';
import type { CardInfo, ShowDriver } from './driver';
import type { GazeSource } from './spawner';
import { soft } from './noise';
import { QUALITY } from './quality';
import { SHELL, CHROME, SKIN, CYMBAL, CONE, LIQUID, COIL, GLAZE, TOAST, HOOP, BELLOWS, kickDrum, snareDrum, hiHat, speaker, bottleGlass, bottleMilk, accordion, toaster, toast, breakfast } from './models-table';

/** The spiral: where it starts, metres from the middle, and how far apart its turns are. The runner's half width. */
const R0 = 12, TURN = 7.2, HALF = 3.15, RUN_IN = 4;
/** Things come down in the last moment before their hit, and land on it. */
const FALL = 0.14;
/** The strip of recent hits: columns a second, and how many. Rings run out at SPEED m/s. */
const HZ = 60, COLS = 192, SPEED = 17;
/** Which way the window is. */
const WIN = new THREE.Vector3(0.52, 0, -0.854), SIDE = new THREE.Vector3(0.854, 0, 0.52);

/** Each part of the song has its own finish: drum shells, hoops, and the runner's cloth and pattern. */
const LOOKS = [
  { shell: 0x1f8f92, hoop: 0xf2e6cc, cloth: 0xf1e7d0, ink: 0x3b8f94, pat: 0 },
  { shell: 0xe8952a, hoop: 0x5a2c16, cloth: 0x274a66, ink: 0xf0b545, pat: 2 },
  { shell: 0x8a4fb0, hoop: 0xf4d9e6, cloth: 0xf0cfd6, ink: 0x8d5aa8, pat: 3 },
  { shell: 0x3f9a4c, hoop: 0xf6efda, cloth: 0xe9dca6, ink: 0x3c7a48, pat: 1 },
  { shell: 0xe0607e, hoop: 0xfff0e0, cloth: 0x2f6f63, ink: 0xf5cdbb, pat: 4 },
  { shell: 0x2f5fc0, hoop: 0xf5d98a, cloth: 0xf4c95a, ink: 0x35549c, pat: 5 },
];
const STAVES = { shell: 0x55606e, hoop: 0xd8d2c0, cloth: 0xf3ecd6, ink: 0x2c2a30, pat: 6 };

const smooth = (x: number) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
const rnd = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
/** How many of `a` are at or before t. */
const upTo = (a: { t: number }[], t: number) => { let lo = 0, hi = a.length; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m].t <= t) lo = m + 1; else hi = m; } return lo; };

// ---------------------------------------------------------------- the spiral, here and in the shaders alike
const radius = (s: number) => Math.sqrt(Math.max(R0 * R0 + s * TURN / Math.PI, 1));
const angle = (r: number) => (r - R0) * 2 * Math.PI / TURN;
const spot = (s: number, u = 0) => { const r = radius(s), a = angle(r); return { x: (r + u) * Math.sin(a), z: (r + u) * Math.cos(a), a, r }; };

interface Item { t: number; x: number; z: number; turn: number; size: number; ch: number; level: number; seed: number; c: THREE.Color; c2: THREE.Color }

/**
 * Copies of a model, placed by the attributes their shader reads. (An InstancedMesh brings a matrix for each copy too,
 * and with many copies that is a ninth vertex buffer: WebGPU allows eight, and draws nothing.) It answers to what
 * World.warmup asks of `userData.instances`, so its shader is built at the station.
 */
class Copies {
  readonly mesh: THREE.Mesh; readonly array = new Float32Array(16); private geo = new THREE.InstancedBufferGeometry();
  constructor(model: THREE.BufferGeometry, mat: THREE.Material) {
    for (const [k, v] of Object.entries(model.attributes)) this.geo.setAttribute(k, v as THREE.BufferAttribute);
    this.geo.index = model.index;
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = mat.transparent ? 3 : 0; this.mesh.userData.instances = this;
    this.count = 0;
  }
  get count() { return this.geo.instanceCount; }
  set count(n: number) { this.geo.instanceCount = n; this.mesh.visible = n > 0; }
  /** Draw this many from now on. */
  show(n: number) { this.count = n; this.mesh.userData.used = n > 0; }
  flush() { /* the rows send their own */ }
  dispose() { this.geo.dispose(); }
}

/** Everything of one kind: the newest few in full detail, the rest in a light version, each with its shadow. */
class Row {
  items: Item[] = [];
  private near: Copies[] = []; private far: Copies[] = [];
  private nb: THREE.InstancedBufferAttribute[]; private fb: THREE.InstancedBufferAttribute[];
  private shown = -1; private shadows = -1;
  constructor(group: THREE.Group, fine: THREE.BufferGeometry, plain: THREE.BufferGeometry | null, mats: THREE.Material[], private cap: number, private close: number) {
    const build = (geo: THREE.BufferGeometry, n: number, out: Copies[]) => {
      const at = ['aP', 'aQ', 'aC', 'aD'].map(name => { const b = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); b.setUsage(THREE.DynamicDrawUsage); geo.setAttribute(name, b); return b; });
      for (const mat of mats) { const c = new Copies(geo, mat); out.push(c); group.add(c.mesh); }
      return at;
    };
    this.nb = build(fine, close, this.near); this.fb = plain ? build(plain, cap, this.far) : [];
  }
  private put(b: THREE.InstancedBufferAttribute[], i: number, o: Item) {
    b[0].setXYZW(i, o.x, o.z, o.turn, o.size); b[1].setXYZW(i, o.t, o.ch, o.level, o.seed); b[2].setXYZW(i, o.c.r, o.c.g, o.c.b, 0); b[3].setXYZW(i, o.c2.r, o.c2.g, o.c2.b, 0);
  }
  set(items: Item[]) {
    while (items.length > this.cap) items = items.filter((_, i) => i % 2 === 0); // (only a set hours long gets here)
    this.items = items.sort((a, b) => a.t - b.t); this.shown = -1;
    if (this.fb.length) { const n = Math.min(this.cap, items.length); for (let i = 0; i < n; i++) this.put(this.fb, i, this.items[i]); for (const b of this.fb) b.needsUpdate = true; }
  }
  update(now: number) {
    const n = upTo(this.items, now + FALL), q = QUALITY.level;
    if (n === this.shown && q === this.shadows) return;
    this.shown = n; this.shadows = q;
    const a = Math.max(0, n - this.close);
    for (let i = a; i < n; i++) this.put(this.nb, i - a, this.items[i]);
    for (const b of this.nb) b.needsUpdate = true;
    // (The second material of a row is its shadow: a struggling machine goes without the far ones.)
    this.near.forEach(m => m.show(n - a));
    this.far.forEach((m, k) => m.show(k === 1 && q < 2 ? 0 : Math.min(a, this.cap)));
  }
  get count() { return Math.max(0, this.shown); }
}

export class Table implements ShowDriver {
  readonly group = new THREE.Group();
  metric = { hits: 0, total: 0, recent: [] as boolean[], byLayer: {} as Record<string, [number, number]> };
  steering = false; gazeSpawning = false; activeCount = 0;

  private G = {
    now: uniform(-9), v: uniform(3.2), cam: uniform(new THREE.Vector3()), head: uniform(new THREE.Vector2()), sun: uniform(new THREE.Vector3(0.4, 0.6, -0.7)), sunCol: uniform(new THREE.Vector3(1, 1, 1)),
    day: uniform(1), dusk: uniform(0), size: uniform(40), coil: uniform(0), pop: uniform(0), spin: uniform(0), front: uniform(-1e4), wide: uniform(1), song: uniform(100), runner: uniform(0), finale: uniform(0),
  };
  private land = new THREE.Group(); private pose = new THREE.Matrix4();
  private strip = new Uint8Array(COLS * 2 * 4); private tex: THREE.DataTexture;
  /** Along the song: the runner's cloth and ink, and its pattern. */
  private cloth = new Uint8Array(1024 * 2 * 4); private clothTex: THREE.DataTexture;
  private rows: Record<string, Row> = {}; private floor: THREE.Mesh; private sign: THREE.Mesh; private roll: THREE.Mesh;
  private heard: { t: number; vel: number }[][] = [[], [], [], [], []]; private drops: number[] = []; private read0 = ''; private last = -1e9; private lift = 0;

  constructor(_pack: Pack, private score: Score, _camera: THREE.PerspectiveCamera) {
    this.tex = new THREE.DataTexture(this.strip, COLS, 2, THREE.RGBAFormat); this.tex.magFilter = this.tex.minFilter = THREE.LinearFilter;
    this.clothTex = new THREE.DataTexture(this.cloth, 1024, 2, THREE.RGBAFormat); this.clothTex.magFilter = this.clothTex.minFilter = THREE.NearestFilter;
    const solid = this.stuff(false), shade = this.stuff(true), both = [solid, shade];
    const R = (k: string, fine: any, plain: any, mats: THREE.Material[], cap: number, close: number) => { this.rows[k] = new Row(this.land, fine, plain, mats, cap, close); };
    R('kick', kickDrum(true), kickDrum(false), both, 2400, 18); R('snare', snareDrum(true), snareDrum(false), both, 1600, 14); R('hat', hiHat(true), hiHat(false), both, 8000, 44);
    R('bass', speaker(true), speaker(false), both, 3000, 26); R('milk', bottleMilk(true), bottleMilk(false), both, 4000, 36); R('glass', bottleGlass(true), bottleGlass(false), [this.glass()], 4000, 36);
    const long = [this.stuff(false, true), this.stuff(true, true)];
    R('pad', accordion(), null, long, 600, 600);
    R('toaster', toaster(), null, both, 1, 1); R('toast', toast(), null, both, 2, 2);
    for (let k = 0; k < 7; k++) R('thing' + k, breakfast(k), null, both, 3, 3);
    this.floor = this.tableTop(); this.roll = this.makeRoll(); this.sign = this.makeSign();
    this.land.matrixAutoUpdate = false;
    this.land.add(this.floor, this.roll, this.roomMesh());
    this.group.add(this.land, this.sign);
    this.reset(-RUN_IN);
  }

  /** The next song on the same table, cleared (so nothing is built twice). */
  setScore(score: Score) { this.score = score; this.reset(-RUN_IN); return this; }
  themeAt() { return 'table'; }
  refreshLeads() { /* everything is read straight off the song */ }
  horizon() { return Math.max(0, this.last) + 0.5; }
  resync() { this.read0 = ''; }
  reset(s: number) { this.last = -1e9; this.read0 = ''; void s; }

  // ---------------------------------------------------------------- the kitchen
  /** What you see of the room along `d`, thoroughly out of focus: a big window, a wall, a shelf of jars. Shiny things reflect it too. */
  private room(d: any) {
    const G = this.G, W = vec3(WIN.x, 0, WIN.z), X = vec3(SIDE.x, 0, SIDE.z), f = dot(d, W), x = dot(d, X).div(max(f, 0.05)), y = d.y.div(max(f, 0.05));
    const soft2 = (a: any, lo: number, hi: number, e: number) => smoothstep(lo - e, lo + e, a).mul(smoothstep(hi + e, hi - e, a));
    const pane = soft2(x, -1.0, 1.0, 0.05).mul(soft2(y, 0.1, 1.15, 0.05)).mul(smoothstep(0.05, 0.2, f));
    const bars = smoothstep(0.02, 0.07, abs(abs(x).sub(0.36))).mul(smoothstep(0.02, 0.07, abs(y.sub(0.62))));
    const sky = mix(mix(vec3(0.75, 0.9, 1.0), vec3(0.3, 0.56, 0.95), smoothstep(0.2, 1.1, y)), mix(vec3(1.0, 0.5, 0.25), vec3(0.2, 0.2, 0.5), smoothstep(0.15, 0.9, y)), G.dusk).mul(G.day.mul(1.35).add(0.12));
    const garden = mix(vec3(0.1, 0.24, 0.08), vec3(0.38, 0.5, 0.14), smoothstep(-0.4, 0.5, sin(x.mul(9)).mul(0.5).add(sin(x.mul(23).add(y.mul(12))).mul(0.3)))).mul(G.day.add(0.06));
    const out = mix(garden, sky, smoothstep(0.24, 0.42, y.add(sin(x.mul(5).add(1)).mul(0.07))));
    const wall = mix(mix(vec3(0.3, 0.15, 0.08), vec3(0.42, 0.52, 0.47), smoothstep(-0.1, 0.02, d.y)), vec3(0.62, 0.56, 0.45), smoothstep(0.35, 0.8, d.y));
    // Jars on two shelves: round blurs of colour.
    const az = atan(d.x, d.z).mul(5.4), row = d.y.sub(0.13).div(0.17), id = floor(az).add(floor(row).mul(31)).add(700), q = vec2(fract(az).sub(0.5), fract(row).sub(0.42).mul(0.95));
    const jar = smoothstep(0.42, 0.2, length(q)).mul(step(0, row)).mul(step(row, 2)).mul(step(0.35, hash(id))).mul(smoothstep(0.35, 0.0, f)), jars = mix(vec3(0.75, 0.3, 0.12), mix(vec3(0.9, 0.72, 0.3), vec3(0.2, 0.42, 0.5), hash(id.add(40))), hash(id.add(9)));
    const ledge = [0.115, 0.285].reduce((k: any, h) => k.mul(smoothstep(0.004, 0.02, abs(d.y.sub(h))).mul(0.5).add(0.5)), float(1)); // (the shelves themselves)
    const light = G.day.mul(0.42).add(0.045).mul(f.mul(-0.25).add(0.8)), lamp = exp(length(d.sub(normalize(vec3(-0.62, 0.42, 0.5)))).mul(-6.5));
    return mix(mix(wall.mul(ledge), jars, jar).mul(light).add(vec3(1.0, 0.55, 0.2).mul(lamp).mul(G.day.oneMinus().mul(1.3).add(0.12))), out, pane.mul(bars));
  }
  private roomMesh() {
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, fog: false, depthWrite: false });
    m.positionNode = positionGeometry.add(this.G.cam);
    m.colorNode = this.room(normalize(varying(positionGeometry, 'rD')));
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(900, 48, 32), m); mesh.renderOrder = -10; mesh.frustumCulled = false;
    return mesh;
  }
  /** How much sun reaches a point: it comes through the panes, and their bars cross the table. */
  private sunlit(p: any) {
    const G = this.G, W = vec3(WIN.x, 0, WIN.z), X = vec3(SIDE.x, 0, SIDE.z), far = G.size.mul(1.5), k = far.sub(dot(p, W)).div(max(dot(G.sun, W), 0.1)), q = p.add(G.sun.mul(k)), cx = dot(G.sun, X).div(dot(G.sun, W)).mul(far), cy = G.sun.y.div(dot(G.sun, W)).mul(far);
    const x = dot(q, X).sub(cx).div(G.size), y = q.y.sub(cy).div(G.size), e = 0.012;
    const bar = (a: any, w: number) => { const c = abs(fract(a).sub(0.5)); return smoothstep(w - e, w + e, c); };
    return bar(x.mul(1.5).add(0.18), 0.035).mul(bar(y.mul(1.7).add(0.25), 0.05)).mul(smoothstep(1.5, 1.42, abs(x)));
  }
  /** Sun, the light of the room, and what the bottles and the toaster give off. */
  private light(col: any, n: any, P: any, sun: any) {
    const G = this.G, d = max(dot(n, G.sun), 0).mul(sun), up = n.y.mul(0.5).add(0.5), W = max(dot(n, vec3(WIN.x, 0.25, WIN.z)), 0);
    const hot = vec3(1.0, 0.34, 0.1).mul(G.coil).mul(exp(length(P.sub(vec3(0, 3, 0))).mul(-0.16))).mul(1.1);
    return col.mul(G.sunCol.mul(d).mul(G.day).mul(1.65).add(mix(vec3(0.2, 0.13, 0.08), vec3(0.4, 0.42, 0.46), up).mul(G.day.mul(0.75).add(0.16))).add(vec3(0.32, 0.36, 0.42).mul(W).mul(G.day.mul(0.8).add(0.1))).add(hot));
  }

  /** The table's own colour at a point: planks, and the runner as far as it has unrolled. */
  private top(p: any) {
    const G = this.G, x = p.x.mul(0.33), plank = floor(x), g = soft(vec2(p.z.mul(0.011).add(plank.mul(0.37)), p.x.mul(0.21))), fine = soft(vec2(p.z.mul(0.05).add(plank.mul(0.7)), p.x.mul(1.1)));
    const seam = smoothstep(0.012, 0.03, abs(fract(x).sub(0.5)).negate().add(0.5));
    const wood = mix(vec3(0.3, 0.135, 0.05), vec3(0.62, 0.35, 0.15), g.r.mul(0.65).add(fine.g.mul(0.35)).add(hash(plank.add(90)).sub(0.5).mul(0.3))).mul(seam.mul(0.55).add(0.45)).mul(smoothstep(0.35, 0.6, fine.b).mul(-0.22).add(1));
    // Where on the spiral: which turn, how far off its middle, how far along.
    const r = length(p.xz), a = atan(p.x, p.z), k = floor(r.sub(R0).div(TURN).sub(a.div(6.28318)).add(0.5)), rr = a.div(6.28318).add(k).mul(TURN).add(R0), u = r.sub(rr), s = rr.mul(rr).sub(R0 * R0).mul(Math.PI / TURN), t = s.div(G.v);
    const on = smoothstep(HALF, HALF - 0.03, abs(u)).mul(step(R0 - 0.5, rr)).mul(step(s, G.runner)).mul(step(-9, s));
    const at = clamp(t.div(G.song), 0.0005, 0.9995), A = texture(this.clothTex, vec2(at, 0.25)).level(0), B = texture(this.clothTex, vec2(at, 0.75)).level(0), pat = A.a.mul(255).div(32), is = (n: number) => step(abs(pat.sub(n)), 0.3);
    const line = (v: any, w: number) => smoothstep(w + 0.02, w - 0.02, abs(fract(v).sub(0.5))), D = abs(u);
    const gingham = line(u.mul(1.6), 0.25).mul(0.5).add(line(s.mul(1.6), 0.25).mul(0.5)), stripes = line(u.mul(1.25), 0.2), dots = smoothstep(0.24, 0.19, length(fract(vec2(u.mul(1.3).add(floor(s.mul(1.3)).mul(0.5)), s.mul(1.3))).sub(0.5)));
    const zig = line(s.add(abs(fract(u.mul(0.8)).sub(0.5)).mul(1.4)).mul(1.3), 0.17), checks = mod(floor(u.mul(1.25).add(20)).add(floor(s.mul(1.25).add(20))), 2), dia = step(abs(fract(u.mul(0.8)).sub(0.5)).add(abs(fract(s.mul(0.55)).sub(0.5))), 0.36).mul(0.85);
    const stave = smoothstep(0.035, 0.02, abs(fract(u.mul(2.2)).sub(0.5)).div(2.2)).mul(step(abs(fract(u.div(3.1).add(0.5)).sub(0.5)), 0.4)).max(smoothstep(0.04, 0.025, abs(fract(s.div(6)).sub(0.5)).mul(6)));
    const ink = gingham.mul(is(0)).add(stripes.mul(is(1))).add(dots.mul(is(2))).add(zig.mul(is(3))).add(checks.mul(is(4))).add(dia.mul(is(5))).add(stave.mul(is(6)));
    const hem = smoothstep(HALF - 0.3, HALF - 0.27, D), weave = sin(u.mul(70)).mul(sin(s.mul(70))).mul(0.05).add(fine.a.mul(0.12)).add(0.92);
    const cloth = mix(A.rgb.mul(A.rgb), B.rgb.mul(B.rgb), max(ink, hem)).mul(weave).mul(smoothstep(0.02, 0.05, abs(D.sub(HALF - 0.42))).mul(0.25).add(0.75));
    return { col: mix(wood, cloth, on), on, fine };
  }
  private tableTop() {
    const m = new THREE.MeshBasicNodeMaterial({ fog: false, side: THREE.DoubleSide }), G = this.G, wide = G.size;
    const P = vec3(positionGeometry.x.mul(wide), positionGeometry.y, positionGeometry.z.mul(wide));
    m.positionNode = P;
    const p = varying(P, 'tP');
    m.colorNode = Fn(() => {
      const T = this.top(p), v = normalize(p.sub(G.cam)), n = normalize(vec3(T.fine.r.sub(0.5).mul(0.05), 1, T.fine.g.sub(0.5).mul(0.05))), F = pow(max(dot(v, n).negate(), 0).oneMinus(), 5).mul(0.6).add(0.035);
      const lit = this.light(T.col, vec3(0, 1, 0), p, this.sunlit(p));
      return lit.add(this.room(reflect(v, n)).mul(F).mul(T.on.mul(-0.85).add(1)));
    })();
    // A disc with a rounded edge and an apron under it.
    const g = new THREE.LatheGeometry([[0, 0], [0.5, 0], [0.985, 0], [0.996, -0.3], [1, -0.9], [0.995, -1.6], [0.96, -1.9], [0.955, -7]].map(([r, y]) => new THREE.Vector2(r, y)), 160);
    const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false;
    return mesh;
  }

  // ---------------------------------------------------------------- everything that stands on it
  /** The hits as they pass `at` (x, z): how hard each thing there is jumping to its own instrument, now. */
  private struck(at: any, t: any, ch: any) {
    const G = this.G, d = length(at.sub(G.head)), x = d.div(SPEED).mul(HZ).add(0.5).div(COLS), a = texture(this.tex, vec2(x, 0.25)).level(0), b = texture(this.tex, vec2(x, 0.75)).level(0);
    const e = select(ch.lessThan(0.5), a.r, select(ch.lessThan(1.5), a.g, select(ch.lessThan(2.5), a.b, select(ch.lessThan(3.5), a.a, b.r))));
    const again = step(t, G.front).mul(exp(G.front.sub(t).max(0).div(G.wide).negate())); // (the whole song, once more, at the end)
    return e.mul(exp(d.mul(-0.035))).mul(step(x, 1)).max(again).mul(step(ch, 4.5));
  }
  private place(long: boolean) {
    const G = this.G, A = attribute('aP', 'vec4'), Q = attribute('aQ', 'vec4'), kind = attribute('mat', 'float'), is = (k: number) => step(abs(kind.sub(k)), 0.4), t = Q.x, age = G.now.sub(t), p0 = positionGeometry, n = normalGeometry;
    if (long) {
      // An accordion: from its chord's first beat to now, or to its end; A is (across, seconds long, -, size).
      const s = t.add(positionGeometry.z.mul(clamp(age, 0.12, A.y))).mul(G.v), r = sqrt(s.mul(TURN / Math.PI).add(R0 * R0)), a = r.sub(R0).mul(6.28318 / TURN), hit = this.struck(vec2(r.mul(sin(a)), r.mul(cos(a))), t, float(3)), out = r.add(A.x).add(p0.x.mul(A.w));
      const y = p0.y.mul(A.w).mul(smoothstep(-FALL, 0, age)).mul(hit.mul(0.1).add(1)), f = vec3(cos(a), 0, sin(a).negate()), o = vec3(sin(a), 0, cos(a));
      return { P: vec3(out.mul(sin(a)), y, out.mul(cos(a))), N: o.mul(n.x).add(vec3(0, n.y, 0)).add(f.mul(n.z)), hit, age, kind, Q };
    }
    const hit = this.struck(A.xy, t, Q.y), land = exp(age.max(0).mul(-9)).mul(step(0, age)), up = smoothstep(-FALL, 0, age);
    // Skins and cones push out, cymbals rock, milk stands as high as its note; toast goes with the toaster.
    const rung = max(hit, land), out = n.mul(is(SKIN).add(is(CONE)).mul(rung).mul(0.055)), rock = p0.x.mul(is(CYMBAL)).mul(sin(G.now.mul(31).add(Q.w.mul(40)))).mul(rung).mul(0.32);
    const p = vec3(p0.x, select(is(LIQUID).mul(step(Q.y, 4.5)).greaterThan(0.5), p0.y.mul(Q.z), p0.y).add(rock).add(is(TOAST).mul(G.pop)), p0.z).add(out);
    // It drops in, lands on its hit and squashes; and hops when a later one reaches it.
    const squash = land.mul(cos(age.mul(27))).mul(-0.26).add(hit.mul(0.1)).mul(step(Q.y, 4.5)).add(1), wide = float(2).sub(squash).mul(0.5).add(0.5), size = A.w.mul(up.mul(0.6).add(0.4)).mul(step(-FALL, age));
    const q = vec3(p.x.mul(wide), p.y.mul(squash), p.z.mul(wide)).mul(size), a = A.z.add(hit.mul(Q.w.sub(0.5)).mul(0.25)), c = cos(a), s = sin(a), turn = (w: any) => vec3(w.x.mul(c).add(w.z.mul(s)), w.y, w.z.mul(c).sub(w.x.mul(s)));
    const P = turn(q).add(vec3(A.x, up.oneMinus().mul(1.5).add(hit.mul(hit).mul(0.2)), A.y));
    return { P, N: turn(n), hit: max(hit, land), age, kind, Q };
  }
  private stuff(shadow: boolean, long = false) {
    const m = new THREE.MeshBasicNodeMaterial({ fog: false, side: THREE.DoubleSide }), G = this.G, id = (shadow ? 's' : 'o') + (long ? 'l' : 'i'), O = this.place(long);
    if (shadow) {
      // Pressed flat along the sun, and painted as the table is where no sun falls on it (so two shadows are no darker than one).
      const h = O.P.y.max(0), F = vec3(O.P.x.sub(G.sun.x.div(G.sun.y).mul(h)), 0.025, O.P.z.sub(G.sun.z.div(G.sun.y).mul(h)));
      m.positionNode = F;
      const p = varying(F, id + 'F'), hh = varying(h, id + 'H');
      m.colorNode = Fn(() => { const T = this.top(p); return this.light(T.col.mul(0.9), vec3(0, 1, 0), p, this.sunlit(p).mul(smoothstep(0.5, 9, hh).mul(0.45))); })();
      return m;
    }
    m.positionNode = O.P;
    const P = varying(O.P, id + 'P'), N = varying(O.N, id + 'N'), hit = varying(O.hit, id + 'T'), kind = varying(O.kind, id + 'K'), L = varying(positionGeometry, id + 'L'), own = varying(attribute('aC', 'vec4').rgb, id + 'C'), trim = varying(attribute('aD', 'vec4').rgb, id + 'D'), Q = varying(O.Q, id + 'Q');
    m.colorNode = Fn(() => {
      const is = (k: number) => step(abs(kind.sub(k)), 0.4), v = normalize(P.sub(G.cam)), n = normalize(N).toVar(), base = attribute('color', 'vec3');
      n.assign(n.mul(sign(dot(n, v)).negate()));
      // Sparkle lacquer; brass turned in rings; pleats, light and dark; crust.
      const sp = hash(floor(L.x.mul(90)).add(floor(L.y.mul(90)).mul(57)).add(floor(L.z.mul(90)).mul(113)).add(90000)), rings = sin(length(L.xz.sub(vec2(0, select(L.y.greaterThan(1.3), -0.42, 0)))).mul(260)).mul(0.12).add(0.9);
      const crust = smoothstep(1.15, 1.75, max(abs(L.x), abs(L.y.sub(0.1)))).max(smoothstep(0.2, 0.24, abs(L.z)).oneMinus().mul(0.9)), bread = mix(mix(vec3(0.85, 0.55, 0.22), vec3(0.6, 0.28, 0.07), mx_noise_float(L.mul(1.6)).mul(0.5).add(G.coil.mul(0.4)).add(0.35)), vec3(0.32, 0.12, 0.03), crust);
      const egg = L.xy.sub(vec2(0, 0.53)), er = length(egg), white = smoothstep(0.012, -0.012, er.sub(sin(atan(egg.y, egg.x).mul(3).add(1)).mul(0.035).add(0.25))), yolk = smoothstep(0.012, -0.012, length(egg.sub(vec2(0.03, 0.02))).sub(0.105));
      const col = mix(base, own, is(SHELL).add(is(LIQUID).mul(step(Q.y, 4.5))).add(is(BELLOWS)).min(1)).toVar();
      col.assign(mix(col, trim, is(HOOP))); col.assign(mix(col, bread, is(TOAST))); col.mulAssign(is(SHELL).mul(step(0.86, sp)).mul(0.7).add(1)); col.mulAssign(is(CYMBAL).mul(rings.sub(1)).add(1));
      // Every band has a badge on its bass drum: this one's a fried egg.
      col.assign(mix(col, mix(mix(trim.mul(0.82), vec3(1, 0.99, 0.95), white), vec3(1.0, 0.55, 0.05), yolk), is(SKIN).mul(step(Q.y, 0.5)).mul(step(0.2, L.z))));
      const sun = this.sunlit(P), foot = smoothstep(-0.1, 0.45, P.y).mul(0.4).add(0.6), F = pow(max(dot(v, n).negate(), 0).oneMinus(), 5), R = this.room(reflect(v, n)), H = normalize(G.sun.sub(v)), glint = pow(max(dot(n, H), 0), 140).mul(sun).mul(G.day).mul(3);
      const metal = is(CHROME).add(is(CYMBAL)), gloss = is(SHELL).mul(F.mul(0.9).add(0.09)).add(is(GLAZE).mul(F.mul(0.8).add(0.06))).add(is(HOOP).mul(F.mul(0.5).add(0.03))).add(is(LIQUID).mul(F.mul(0.4)));
      const lit = this.light(col, n, P, sun).mul(foot).mul(metal.mul(0.72).oneMinus());
      const shine = R.mul(metal.mul(mix(vec3(0.9), col.mul(1.7), is(CYMBAL))).add(gloss)).mul(foot).add(vec3(1, 0.95, 0.85).mul(glint).mul(metal.add(is(SHELL)).add(is(GLAZE)).min(1)));
      // What lights up: a struck skin, a sounding bottle, the wires in the toaster.
      const glow = vec3(1.0, 0.72, 0.4).mul(is(SKIN)).mul(hit).mul(0.22).add(col.mul(is(LIQUID)).mul(step(Q.y, 4.5)).mul(hit.mul(1.4).add(G.day.oneMinus().mul(0.75)).add(0.1))).add(vec3(1.0, 0.26, 0.05).mul(is(COIL)).mul(G.coil.mul(3).add(0.04))).add(col.mul(is(BELLOWS).add(is(CONE))).mul(hit).mul(0.35)).add(col.mul(hit).mul(G.finale));
      return lit.add(shine).add(glow);
    })();
    return m;
  }
  /** The bottle itself: hardly there but for its edges and the window in it. */
  private glass() {
    const m = new THREE.MeshBasicNodeMaterial({ fog: false, transparent: true, depthWrite: false }), G = this.G, O = this.place(false);
    m.positionNode = O.P;
    const P = varying(O.P, 'gP'), N = varying(O.N, 'gN'), v = normalize(P.sub(G.cam)), n = normalize(N), F = pow(max(dot(v, n).negate(), 0).oneMinus(), 2.6);
    m.colorNode = this.room(reflect(v, n)).mul(1.1).add(vec3(0.75, 0.9, 0.9).mul(F).mul(G.day.mul(0.75).add(0.16)));
    m.opacityNode = F.mul(0.85).add(0.16);
    return m;
  }
  /** What is left of the runner, still rolled up, going ahead of the song. */
  private makeRoll() {
    const m = new THREE.MeshBasicNodeMaterial({ fog: false }), G = this.G, at = clamp(G.runner.div(G.v).div(G.song), 0.0005, 0.9995), L = positionGeometry, c = cos(G.spin), s = sin(G.spin);
    // (Laid across the runner at its leading edge.)
    const S = max(G.runner, -20), r = sqrt(S.mul(TURN / Math.PI).add(R0 * R0)), a = r.sub(R0).mul(6.28318 / TURN), o = vec3(sin(a), 0, cos(a)), f = vec3(cos(a), 0, sin(a).negate());
    const P = o.mul(r.add(L.x)).add(vec3(0, L.y.add(0.2), 0)).add(f.mul(L.z));
    m.positionNode = P;
    const p = varying(P, 'oP'), n = varying(o.mul(normalGeometry.x).add(vec3(0, normalGeometry.y, 0)).add(f.mul(normalGeometry.z)), 'oN'), q = varying(L, 'oL');
    m.colorNode = Fn(() => {
      const A = texture(this.clothTex, vec2(at, 0.25)).level(0).rgb, B = texture(this.clothTex, vec2(at, 0.75)).level(0).rgb, y = q.y.mul(c).sub(q.z.mul(s)), end = step(HALF - 0.01, abs(q.x)), ring = step(0.5, fract(length(q.yz).mul(22)));
      return this.light(mix(A.mul(A), B.mul(B), mix(step(0.0, y).mul(0.6).max(step(HALF - 0.3, abs(q.x))), ring, end)), normalize(n), p, this.sunlit(p));
    })();
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, HALF * 2, 24).rotateZ(Math.PI / 2), m); mesh.frustumCulled = false;
    return mesh;
  }

  // ---------------------------------------------------------------- the recipe card
  private canvas = document.createElement('canvas');
  private text = { name: '', line2: '', status: '', p: null as number | null };
  private makeSign() {
    this.canvas.width = 1024; this.canvas.height = 640;
    this.canvas.getContext('2d'); // (blank until drawn on: sent without one, the card refuses it)
    const tex = new THREE.CanvasTexture(this.canvas); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 4), new THREE.MeshBasicMaterial({ map: tex, transparent: true, fog: false, depthTest: false }));
    mesh.renderOrder = 8;
    return mesh;
  }
  card(kind: 'landing' | 'title' | 'end', info: CardInfo): boolean {
    const plain = kind === 'landing' && info.name === 'Gondryator', end = kind === 'end';
    this.text = { name: plain ? 'The Kitchen Kit' : end ? 'Washing up' : info.name, line2: plain ? 'Drop a music file' : end ? this.score.track.title || 'One song, well beaten' : info.line2, status: '', p: null };
    this.draw();
    return true;
  }
  setWaiting(text: string, progress: number | null = null) {
    const status = text === 'Waiting for a clear line' ? 'Boiling the eggs' : text.replace('Departs in', 'Ready in').replace('Departing', 'Breakfast!'), p = progress === null ? null : Math.round(progress * 40) / 40;
    if (status === this.text.status && p === this.text.p) return;
    this.text.status = status; this.text.p = p; this.draw();
  }
  private draw() {
    const g = this.canvas.getContext('2d')!, { name, line2, status, p } = this.text, W = 1024, H = 640;
    g.clearRect(0, 0, W, H);
    g.save(); g.translate(W / 2, H / 2); g.rotate(-0.018); g.translate(-W / 2, -H / 2);
    g.shadowColor = 'rgba(40,20,5,0.45)'; g.shadowBlur = 26; g.shadowOffsetY = 12;
    g.fillStyle = '#fbf4e2'; g.beginPath(); g.roundRect(60, 50, W - 120, H - 110, 18); g.fill();
    g.shadowColor = 'transparent';
    g.strokeStyle = 'rgba(70,130,150,0.35)'; g.lineWidth = 2;
    for (let y = 190; y < H - 80; y += 62) { g.beginPath(); g.moveTo(62, y); g.lineTo(W - 62, y); g.stroke(); }
    g.strokeStyle = 'rgba(215,95,75,0.6)'; g.lineWidth = 3; g.beginPath(); g.moveTo(62, 128); g.lineTo(W - 62, 128); g.stroke();
    // Where the mug stood.
    g.strokeStyle = 'rgba(120,70,25,0.16)'; g.lineWidth = 11; g.beginPath(); g.arc(850, 455, 74, 0.4, 6.1); g.stroke();
    g.textAlign = 'left'; g.textBaseline = 'alphabetic'; g.fillStyle = '#b5573f'; g.font = 'italic 600 34px Georgia, serif'; g.fillText('Recipe for one song', 100, 108);
    const words = name.split(' '); let lines = [name];
    if (name.length > 17 && words.length > 1) { let best = 1e9, k = 1; for (let i = 1; i < words.length; i++) { const d = Math.abs(words.slice(0, i).join(' ').length - words.slice(i).join(' ').length); if (d < best) { best = d; k = i; } } lines = [words.slice(0, k).join(' '), words.slice(k).join(' ')]; }
    let size = 104; do { size -= 3; g.font = `700 ${size}px Georgia, serif`; } while (size > 28 && lines.some(l => g.measureText(l).width > 800));
    g.fillStyle = '#2b3a44'; lines.forEach((l, i) => g.fillText(l, 100, (lines.length > 1 ? 225 : 262) + i * size * 1.05, 820));
    g.font = 'italic 400 38px Georgia, serif'; g.fillStyle = '#5d6a70'; g.fillText(line2, 102, 392, 700);
    // A row of eggs, cooked one by one as the song is read.
    if (status) {
      g.font = '700 34px Georgia, serif'; g.fillStyle = '#b5573f'; g.fillText(status, 102, 458, 640);
      for (let i = 0; i < 8; i++) {
        const on = p === null || p * 8 >= i + 0.5, x = 130 + i * 74, y = 516;
        g.fillStyle = on ? '#ffffff' : 'rgba(120,110,90,0.16)'; g.strokeStyle = 'rgba(120,110,90,0.4)'; g.lineWidth = 2; g.beginPath(); for (let k = 0; k <= 40; k++) { const a = k / 40 * 6.283, r = 29 + 4 * Math.sin(a * 3 + i); g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r * 0.82); } g.closePath(); g.fill(); g.stroke();
        if (on) { g.fillStyle = '#f7ab25'; g.beginPath(); g.arc(x, y - 1, 12, 0, 7); g.fill(); }
      }
    }
    g.restore();
    (this.sign.material as THREE.MeshBasicMaterial).map!.needsUpdate = true;
  }

  // ---------------------------------------------------------------- the song, laid out on the table
  private look(i: number) { const S = this.score.sections[i]; return !S ? LOOKS[0] : S.label === 'breakdown' ? STAVES : LOOKS[(S.group ?? i) % LOOKS.length]; }

  private read() {
    const sc = this.score, ev = sc.events, S = sc.sections, key = `${ev.length}:${S.length}:${(sc.moments ?? []).length}:${sc.track.durationSec}:${sc.final}`;
    if (key === this.read0) return;
    this.read0 = key;
    const D = Math.max(20, sc.track.durationSec || 240), G = this.G, V = G.v.value = Math.max(1.9, Math.min(3.2, 3.2 * 420 / D));
    G.song.value = D; G.size.value = radius(D * V) + 17;
    const colour = (h: number) => new THREE.Color(h), looks = S.map((_, i) => { const l = this.look(i); return [colour(l.shell), colour(l.hoop)]; }), none = [colour(LOOKS[0].shell), colour(LOOKS[0].hoop)];
    const pick = (e: ScoreEvent) => looks[sectionAt(sc, e.t).index] ?? none;
    const lay = (list: ScoreEvent[], ch: number, u: (e: ScoreEvent, i: number) => number, more: (e: ScoreEvent, i: number) => Partial<Item> = () => ({})): Item[] => list.map((e, i) => {
      const p = spot(e.t * V, u(e, i)), [c, c2] = pick(e), seed = rnd(e.t * 7.3 + ch);
      return { t: e.t, x: p.x, z: p.z, turn: p.a + Math.PI / 2 + (seed - 0.5) * 0.3, size: 1, ch, level: 0, seed, c, c2, ...more(e, i) };
    });
    const of = (f: (e: ScoreEvent) => boolean) => ev.filter(f), notes = of(e => (e.stem === 'other' || e.stem === 'vocals') && e.kind === 'note' && !!e.pitch), tune = notes.filter(e => e.dur < 1.2), pads = notes.filter(e => e.dur >= 1.2);
    const kicks = of(e => e.kind === 'kick'), snares = of(e => e.kind === 'snare'), hats = of(e => e.kind === 'hat'), bass = of(e => e.stem === 'bass' && e.kind === 'note' && !!e.pitch);
    const P = tune.map(e => e.pitch!).sort((a, b) => a - b), lo = P[Math.floor(P.length * 0.03)] ?? 50, hi = Math.max(lo + 12, P[Math.floor(P.length * 0.97)] ?? 80), high = (e: ScoreEvent) => Math.min(1, Math.max(0, (e.pitch! - lo) / (hi - lo)));
    this.rows.kick.set(lay(kicks, 0, () => 0.1, e => ({ size: 0.95 + e.vel * 0.2 })));
    this.rows.snare.set(lay(snares, 1, () => 1.32, e => ({ size: 0.95 + e.vel * 0.25 })));
    this.rows.hat.set(lay(hats, 2, (_e, i) => -1.02 - (i % 2) * 0.3, e => ({ size: 0.8 + e.vel * 0.25 })));
    this.rows.bass.set(lay(bass, 3, () => 2.42, e => ({ size: Math.min(1.2, Math.max(0.62, 1.25 - (e.pitch! - 28) * 0.022)) })));
    // Milkshakes: a flavour to each note of the scale.
    const bottles = lay(tune, 4, (e, i) => -2.05 - (i % 2) * 0.34, e => ({ level: 0.3 + 0.95 * high(e), size: 1.15, c: new THREE.Color().setHSL((e.pitch! * 7 % 12) / 12, 0.8, 0.56), turn: 0 }));
    this.rows.milk.set(bottles); this.rows.glass.set(bottles.map(b => ({ ...b })));
    // Chords: an accordion to a voice, three abreast at most, on the inside where the bottles leave room.
    const busy: number[] = [];
    this.rows.pad.set(pads.flatMap(e => {
      let k = 0; while (k < 3 && (busy[k] ?? -1) > e.t) k++;
      if (k === 3) return [];
      busy[k] = e.t + e.dur;
      const [c, c2] = pick(e), hue = new THREE.Color().setHSL((e.pitch! * 7 % 12) / 12, 0.6, 0.5);
      return [{ t: e.t, x: [-2.75, 2.75, 0.75][k], z: Math.min(e.dur, 9) * 0.97, turn: 0, size: 0.62 + e.vel * 0.2, ch: 3, level: 0, seed: 0, c: hue.lerp(c, 0.25), c2 }];
    }).slice(0, 600));
    const always = (x: number, z: number, turn: number, size = 1): Item => ({ t: -1e3, x, z, turn, size, ch: 9, level: 1, seed: 0.5, c: colour(0xffffff), c2: colour(0xffffff) });
    this.rows.toaster.set([always(0, 0, 0.5)]); this.rows.toast.set([-0.75, 0.75].map(z => always(z * Math.sin(0.5), z * Math.cos(0.5), 0.5)));
    for (let k = 0; k < 7; k++) this.rows['thing' + k].set([0, 1, 2].map(j => { const a = (j * 7 + k + rnd(k * 5 + j) * 0.5) / 21 * Math.PI * 2, r = G.size.value - 7 - rnd(k + j * 9) * 2.5; return always(Math.sin(a) * r, Math.cos(a) * r, a + rnd(k * 3 + j) * 6, 0.85 + rnd(k + j) * 0.25); }));
    // The runner.
    const px = (hex: number) => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
    for (let i = 0; i < 1024; i++) { const l = this.look(Math.max(0, sectionAt(sc, (i + 0.5) / 1024 * D).index)); this.cloth.set([...px(l.cloth), l.pat * 32], i * 4); this.cloth.set([...px(l.ink), 255], (1024 + i) * 4); }
    this.clothTex.needsUpdate = true;
    this.drops = (sc.moments ?? []).filter(m => m.kind === 'drop').map(m => m.t);
    this.heard = [kicks, snares, hats, bass, tune]; // (all in time order already)
  }

  /** The last few seconds of hits, newest first, as each one dies away. */
  private listen(now: number, playing: boolean) {
    const d = this.strip; d.fill(0);
    const TAU = [0.13, 0.12, 0.07, 0.16, 0.2];
    if (playing) this.heard.forEach((L, ch) => {
      const o = ch < 4 ? ch : COLS * 4, tau = TAU[ch] * HZ;
      for (let i = upTo(L, now) - 1; i >= 0; i--) {
        const c = (now - L[i].t) * HZ;
        if (c > COLS + tau * 3) break;
        for (let x = Math.min(COLS - 1, Math.floor(c)); x >= 0; x--) { const v = 255 * L[i].vel * Math.exp(-(c - x) / tau); if (v < 4) break; const k = x * 4 + o; if (v > d[k]) d[k] = Math.min(255, v); }
      }
    });
    // A drop sends everything up at once.
    if (playing) for (const t of this.drops) { const c = (now - t) * HZ; if (c >= 0 && c < COLS + 40) for (let x = Math.min(COLS - 1, Math.floor(c)); x >= 0; x--) { const v = 255 * Math.exp(-(c - x) / 14); if (v < 4) break; for (const o of [0, 1, 2, 3, COLS * 4]) d[x * 4 + o] = Math.max(d[x * 4 + o], v); } }
    this.tex.needsUpdate = true;
  }

  // ---------------------------------------------------------------- every frame
  /** The toast: down in the slots, up on the drop (thrown high, caught again), and down for the next one. */
  private toasting(now: number) {
    const DOWN = 2.0, REST = 3.9;
    const last = this.drops.filter(t => t <= now).pop(), next = this.drops.find(t => t > now);
    let y = DOWN;
    if (last !== undefined) { const u = now - last, T = 1.5; y = u < T ? DOWN + (REST - DOWN) * u / T + 21 * u * (1 - u / T) : REST; y += (DOWN - REST) * smooth((u - 9) / 0.6); if (next !== undefined && next - now < 7) y = Math.min(y, REST + (DOWN - REST) * smooth(1 - (next - now - 6.2) / 0.6)); }
    this.G.pop.value = y;
    this.G.coil.value = Math.max(0.05, next !== undefined ? smooth(1 - (next - now) / 6.5) : 0, last !== undefined ? Math.exp(-(now - last) / 0.7) : 0);
  }
  /** Up over the table in a breakdown, and down again exactly on what follows. */
  private rise(t: number) {
    const S = this.score.sections, { section, index } = sectionAt(this.score, t), next = S[index + 1];
    if (section?.label !== 'breakdown') return 0;
    return smooth((t - section.t) / Math.min(5, next ? (next.t - section.t) * 0.5 : 5)) * (next ? 1 - smooth((t - next.t + 1.6) / 1.6) : 1);
  }

  update(s: number, dt: number, _gaze: GazeSource, frontier: number, running: boolean) {
    const G = this.G, sc = this.score;
    this.read();
    const D = G.song.value, V = G.v.value, playing = running && s >= 0, after = running ? s - D : -1, now = !running ? -RUN_IN : Math.min(s, D, Math.max(frontier, 0));
    const jump = Math.abs(s - this.last) > 1, ease = (tau: number) => (jump ? 1 : 1 - Math.exp(-dt / tau));
    this.last = s;
    G.now.value = playing || after > 0 ? now + Math.max(0, after) : -1;
    for (const r of Object.values(this.rows)) r.update(playing ? now : -1);
    this.listen(now + Math.max(0, after), playing); this.toasting(now);
    const along = Math.max(now, -RUN_IN) * V, H = spot(along);
    G.head.value.set(H.x, H.z);
    G.runner.value = Math.min(D * V, along + 0.8); G.spin.value = along / 0.2;
    this.roll.visible = after < 0;
    // Morning to evening over the song; in a breakdown the light goes, and it's back on the beat that ends it.
    const up = playing ? this.rise(now) : 0, through = Math.min(1, Math.max(0, now / D)), dark = up * 0.86, el = 0.62 + 0.2 * Math.sin(through * 2.6 + 0.3) - 0.2 * through, sway = 0.75 - 1.35 * through;
    G.sun.value.copy(WIN).addScaledVector(SIDE, sway).normalize().multiplyScalar(Math.cos(el)); G.sun.value.y = Math.sin(el);
    G.dusk.value = Math.max(smooth((through - 0.72) / 0.3) * 0.75, dark); G.day.value = (1 - dark) * (1 - 0.35 * smooth((through - 0.8) / 0.2));
    G.sunCol.value.set(1.05, 0.93 - 0.22 * G.dusk.value, 0.74 - 0.38 * G.dusk.value);
    // The last thing: the whole song once more, round the table from the middle out.
    G.wide.value = D * 0.05; G.front.value = after > 1.5 ? (after - 1.5) / 6.5 * D * 1.2 : -1e4; G.finale.value = after > 0 ? 1.6 : 0;

    // You are out ahead of the newest drum, looking back over everything it has left behind.
    const end = after > 0 ? smooth(after / 5) : 0, high = Math.max(up * 0.62, end);
    this.lift += (high - this.lift) * (up > 0 && up < 1 ? 1 : ease(0.25));
    // (With a glance at the toaster as it goes off.)
    let toastAt = 0;
    if (playing) for (const t of this.drops) toastAt = Math.max(toastAt, smooth((now - t + 1.2) / 1.2) * (1 - smooth((now - t - 1.5) / 2)));
    const f = new THREE.Vector3(Math.cos(H.a), 0, -Math.sin(H.a)), out = new THREE.Vector3(Math.sin(H.a), 0, Math.cos(H.a)), head = new THREE.Vector3(H.x, 0, H.z);
    const back = f.clone().negate().addScaledVector(out, -0.7).normalize(), bob = Math.sin(s * 0.43) * 0.12;
    const eye = head.clone().addScaledVector(back, -4.1).setY(2.45 + bob + 1.3 * toastAt), aim = head.clone().addScaledVector(back, 2.6).setY(0.6).lerp(new THREE.Vector3(0, 6, 0), 0.3 * toastAt);
    const over = out.clone().multiplyScalar(H.r * 0.95 + 9).setY(H.r * 1.0 + 9), k = this.lift;
    eye.lerp(over, k); aim.lerp(new THREE.Vector3(0, 0, 0), k * k * (3 - 2 * k));
    this.pose.lookAt(eye, aim, new THREE.Vector3(0, 1, 0)).setPosition(eye);
    this.land.matrix.copy(this.pose).invert(); this.land.matrixWorldNeedsUpdate = true;
    G.cam.value.copy(eye);

    // The card leans on nothing in front of you, and slips under the table when the music starts.
    const show = running ? Math.max(1 - smooth((s + RUN_IN) / 1.6), smooth((after - 9.5) / 2)) : 1;
    this.sign.visible = show > 0.001; this.sign.position.set(0, (after > 0 ? -2.9 : 0.35) - (1 - show) * 6, after > 0 ? -8.5 : -6.6); this.sign.rotation.set(-0.06, 0, (1 - show) * 0.4);
    this.activeCount = ['kick', 'snare', 'hat', 'bass', 'milk', 'pad'].reduce((n, r) => n + this.rows[r].count, 0);
    this.metric.hits = this.metric.total = this.activeCount;
  }
}
