// @ts-nocheck -- TSL node typings are too strict for swizzles and number arguments.
// The cracked sky. Everything you see turns out to have been behind glass, or painted on it.
//
//   small      on a big kick a hairline crack appears somewhere up to one side; each bar's kick sends it a little further, and then it heals
//   the big    one crack spreads over the whole sky, a step on every bar. Six seconds before the drop a few pieces fall out, and through
//              the hole is the place that is really coming next (the song is read ahead, so we know). On the drop all of it breaks:
//              every piece carries its own part of the old world down with it, and the next one is already standing there behind
//
// What keeps it comfortable: the glass stands still, 30 m off, until it breaks; the pieces lean away from you and drop, each on its
// own, none towards you; the ground never moves; and what is bright are only the edges, so nothing flashes.
import * as THREE from 'three/webgpu';
import { Discard, Fn, attribute, cameraPosition, cos, dot, exp, fract, max, min, mix, normalize, positionWorld, sin, smoothstep, step, uniform, varying, vec3, vec4, float, abs } from 'three/tsl';
import type { Score } from '../../src/score/types';
import type { Fill } from './fill';
import { View } from './openings';
import { FLOOR, addsLight } from './room';
import type { Visit } from './shape';

export const CRACK = 'the cracked sky';
const R = 30, SPOKES = 16, RINGS = [0.07, 0.15, 0.27, 0.43, 0.64, 0.9, 1.2, 1.55, 1.95, 2.4, 2.9], CELLS = SPOKES * RINGS.length * 2, EDGES = SPOKES * RINGS.length * 2, GONE = 4.5, EARLY = 6;
const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x)), ease = (x: number) => { x = clamp(x); return x * x * (3 - 2 * x); }, r = Math.random;
const toward = (yaw: number, pitch: number) => new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));

export class Crack {
  readonly group = new THREE.Group();
  say: (x: string) => void = () => {};
  /** Where your head is, for the pictures on the glass. */ readonly head = uniform(new THREE.Vector3());
  /** Which place is behind it, and what stands behind that. */ next: { place: number; back: string } | null = null;
  private lines: THREE.Mesh; private sheen: THREE.Mesh; private shards: THREE.Mesh; private hole: THREE.Mesh;
  /** The old world, as it was the moment before; and the next one, seen through the hole. */
  private old = new View(2048, 110); private ahead = new View(1024, 80); private oldTurn = uniform(new THREE.Matrix4()); private aheadTurn = uniform(new THREE.Matrix4());
  private now = uniform(0); private reach = uniform(0); private hit = uniform(0); private light = uniform(0); private hue = uniform(0.6); private ground = uniform(1);
  private v: Visit | null = null; private target = 0; private beat = 0; private opens = Infinity; private at = new THREE.Vector3(0, 0.3, -1); private look = { yaw: 0, pitch: 0 };
  private took = ''; private half = false; private count = 0;

  constructor() {
    const geo = (n: number, attrs: Record<string, number>) => { const g = new THREE.BufferGeometry(); for (const k in attrs) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(n * attrs[k]), attrs[k])); g.setDrawRange(0, n); return g; };
    const glass = geo(CELLS * 6, { position: 3, aMid: 4, aSpin: 4, aEdge: 4, aOwn: 4 }), paint = (h: any) => cos(vec3(0, 0.33, 0.67).add(h).mul(Math.PI * 2)).mul(0.5).add(0.5);
    const mid = attribute('aMid', 'vec4'), spin = attribute('aSpin', 'vec4'), own = attribute('aOwn', 'vec4'), P = attribute('position', 'vec3'), edge = varying(attribute('aEdge', 'vec4'), 'vEdge'), rim = min(min(edge.x, edge.y), min(edge.z, edge.w));
    const flat = varying(P, 'vFlat'), vOwn = varying(own, 'vOwn'), under = () => Discard(positionWorld.y.lessThan(FLOOR).and(this.ground.greaterThan(0.5)));

    // The pieces. `aMid`: its middle, and when it lets go; `aOwn`: when it is first a piece and not just sky, how far from the blow, its own number, and whether it is part of the hole.
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
    const nor = varying(vec3(0), 'vNorm');
    m.positionNode = Fn(() => {
      const t = this.now.sub(mid.w).max(0), a = t.mul(spin.w), k = spin.xyz, turn = (p: any) => p.mul(cos(a)).add(k.cross(p).mul(sin(a))).add(k.mul(dot(k, p)).mul(cos(a).oneMinus()));
      nor.assign(turn(normalize(mid.xyz)));
      const on = step(own.x, this.now).mul(smoothstep(GONE, GONE - 1.2, t)), out = normalize(mid.xyz).mul(t.mul(own.z.mul(1.6).add(0.9)));
      return turn(P.sub(mid.xyz).mul(on)).add(mid.xyz).add(out).sub(vec3(0, t.mul(t).mul(2.6), 0));
    })();
    m.colorNode = Fn(() => {
      under(); const d = this.oldTurn.mul(vec4(flat.sub(this.head), 0)).xyz, free = smoothstep(0, 0.25, this.now.sub(varying(mid.w, 'vFree')));
      // (Glass where there is no picture of it, a shine as it turns, and a bright broken edge.)
      const n = normalize(nor), eye = normalize(cameraPosition.sub(positionWorld)), shine = exp(abs(dot(n, normalize(eye.add(vec3(0.35, 0.82, 0.45))))).oneMinus().mul(-26)).mul(free);
      const tint = paint(this.hue.add(vOwn.z.mul(0.3)));
      return this.old.light(d).add(tint.mul(0.012)).mul(free.mul(-0.15).add(1)).add(vec3(0.8, 0.9, 1).mul(shine).mul(0.5)).add(mix(tint, vec3(1), 0.6).mul(smoothstep(0.1, 0.02, rim)).mul(abs(dot(n, eye)).oneMinus().mul(0.9).add(vOwn.z.mul(0.35)).add(0.12)).mul(free.mul(0.5).add(0.5)));
    })();
    this.shards = new THREE.Mesh(glass, m);

    // A faint shine on each piece of the glass while it still holds, different on every one.
    const f = addsLight(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide })), since = this.now.sub(this.hit);
    f.positionNode = P;
    f.colorNode = Fn(() => { under(); const there = smoothstep(vOwn.y.add(0.12), vOwn.y.add(0.3), this.reach), fresh = exp(abs(this.reach.sub(vOwn.y.add(0.25))).mul(-9)).mul(exp(since.mul(-5))); return mix(paint(this.hue.add(vOwn.z.mul(0.5))), vec3(1), 0.4).mul(there).mul(vOwn.z.mul(vOwn.z).mul(0.014).add(fresh.mul(vOwn.z).mul(0.05))).mul(this.light).mul(vOwn.w.oneMinus()); })();
    this.sheen = new THREE.Mesh(glass, f);

    // The hole: what is really there behind it, as far off as it really is.
    const h = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
    h.positionNode = P.mul(step(0.5, own.w)).mul(step(mid.w, this.now));
    h.colorNode = Fn(() => { under(); const ray = normalize(positionWorld.sub(cameraPosition)), d = this.aheadTurn.mul(vec4(ray, 0)).xyz; return this.ahead.light(d).add(paint(this.hue.add(0.5)).mul(exp(abs(ray.y).mul(-5)).mul(0.1).add(0.006))); })();
    this.hole = new THREE.Mesh(glass, h);

    // The cracks themselves: hairlines, each there as far as the blow has got.
    const g = geo(EDGES * 7 * 6, { position: 3, aLine: 4, aGoes: 1 }), l = addsLight(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide })), q = varying(attribute('aLine', 'vec4'), 'vLine'), goes = varying(attribute('aGoes', 'float'), 'vGoes');
    l.colorNode = Fn(() => {
      under(); const past = this.reach.sub(q.x), on = smoothstep(0, 0.012, past), tip = exp(past.max(0).mul(-7)).mul(exp(since.mul(-4.5)));
      const line = exp(q.y.mul(q.y).mul(-22)), halo = exp(abs(q.y).mul(-4)), c = mix(paint(q.z.add(q.x.mul(0.8))), vec3(1), 0.55);
      return c.mul(line.mul(q.w.mul(1.1).add(tip.mul(2))).add(halo.mul(tip.mul(0.5).add(0.025)))).mul(on).mul(step(this.now, goes)).mul(smoothstep(1, 0.8, abs(q.y))).mul(this.light);
    })();
    this.lines = new THREE.Mesh(g, l);
    for (const [x, o] of [[this.shards, 0], [this.hole, 0], [this.sheen, 40], [this.lines, 41]]) { x.frustumCulled = false; x.renderOrder = o; this.group.add(x); }
    this.group.visible = false;
  }
  get meshes() { return [...this.group.children]; }
  get showing() { return this.group.visible; }
  /** It breaks on this beat: whoever draws must not skip what comes before it. */
  get due() { return this.want !== ''; }
  /** Once, as it breaks. */
  breaks(s: number) { const yes = !!this.v?.big && s >= this.v.hit && !this.broke; if (yes) this.broke = true; return yes; } private broke = false;
  clear() { this.broke = false; this.v = null; this.target = this.reach.value = this.light.value = 0; this.opens = Infinity; this.took = ''; this.half = false; this.next = null; this.group.visible = false; }

  update(v: Visit | null, s: number, dt: number, score: Score, look: { yaw: number; pitch: number }, hue: number, floor: number, warming: boolean) {
    this.look = look; this.hue.value = hue; this.ground.value = floor > 0.5 ? 1 : 0; if (warming) { this.group.visible = true; for (const x of this.meshes) x.visible = true; return; }
    if (this.v && (s < this.v.from - 1 || s > Math.max(this.v.to, this.v.hit + GONE + 2))) this.clear();
    if (v && v.hit !== this.v?.hit && s < v.hit - (v.big ? 1 : -9)) this.begin(v, s, score);
    const a = this.v; this.group.visible = !!a; if (!a) return;
    this.now.value = s;
    // A step further on every bar, as its kick lands.
    let on = this.beat; for (const b of score.beats) { if (b.t > s) break; if (b.downbeat && b.t >= a.from - 0.05) on = b.t; }
    const end = a.big ? a.hit : a.to, u = clamp((s - a.from) / (end - a.from));
    if (on > this.beat) { this.beat = on; this.hit.value = on; this.target = a.big ? 0.22 + 2.9 * u ** 1.5 : Math.min(0.24 + 0.07 * a.step, this.target + 0.13 + 0.03 * a.step); }
    this.reach.value += (this.target - this.reach.value) * (1 - Math.exp(-dt / 0.07));
    const heal = a.big ? (s < a.hit ? 1 : 0) : ease((a.to - s) / 1.6); this.light.value = heal;
    const [shards, hole, sheen, lines] = [this.shards, this.hole, this.sheen, this.lines]; lines.visible = heal > 0.001; sheen.visible = heal > 0.001; hole.visible = a.big && s >= this.opens && s < a.hit;
    shards.visible = a.big && ((s >= this.opens && s < this.opens + GONE + 1) || (s >= a.hit && s < a.hit + GONE + 1));
  }

  private begin(v: Visit, s: number, score: Score) {
    this.clear(); this.v = v; this.beat = -1; const downs = score.beats.filter(b => b.downbeat).map(b => b.t);
    // Off to one side; the big one low enough that there is something of the next place to see through it.
    const side = r() < 0.5 ? -1 : 1; this.at = toward(this.look.yaw + side * (v.big ? 0.3 : 0.25 + r() * 0.35), v.big ? 0.24 : 0.3 + r() * 0.3);
    this.opens = v.big ? downs.filter(t => t >= v.hit - EARLY - 1.2 && t < v.hit - 2).shift() ?? v.hit - EARLY : Infinity;
    this.build(v); if (v.big) this.say(`The sky cracks from ${s.toFixed(0)} s, a hole at ${this.opens.toFixed(1)} s, and it breaks at ${v.hit.toFixed(1)} s`);
  }

  /** New glass, broken in a new way from where it was struck. */
  private build(v: Visit) {
    const z = this.at, x = new THREE.Vector3(-z.z, 0, z.x).normalize(), y = new THREE.Vector3().crossVectors(x, z).negate(); if (y.y < 0) y.negate();
    const point = (i: number, j: number) => net[j][((i % SPOKES) + SPOKES) % SPOKES];
    const lean = Array.from({ length: SPOKES }, () => (r() - 0.5) * 0.7), late = Array.from({ length: SPOKES }, () => r() ** 1.5 * 0.5);
    const net = RINGS.map((q, j) => Array.from({ length: SPOKES }, (_, i) => { const a = ((i + lean[i] * 0.75 + (r() - 0.5) * 0.3) / SPOKES) * Math.PI * 2, o = Math.min(3.05, q * (1 + (r() - 0.5) * 0.28)); return new THREE.Vector3().addScaledVector(z, Math.cos(o)).addScaledVector(x, Math.cos(a) * Math.sin(o)).addScaledVector(y, Math.sin(a) * Math.sin(o)).multiplyScalar(R); }));
    const blow = z.clone().multiplyScalar(R), far = (p: THREE.Vector3) => p.angleTo(z);
    // Which cells fall out first: the ones at the blow, and a few more to one side of it and up.
    const first = [14, 15, 5, 6][Math.floor(r() * 4)], inHole = (i: number, j: number) => v.big && (j < 2 || (j < 4 && (i - first + SPOKES) % SPOKES < 5));
    const G = this.shards.geometry, A = (n: string) => G.getAttribute(n) as THREE.BufferAttribute; let n = 0;
    const cell = (ps: THREE.Vector3[], i: number, j: number) => {
      const c = ps.reduce((a, b) => a.add(b), new THREE.Vector3()).divideScalar(ps.length), d = far(c), hole = inHole(i, j), k = r(), axis = new THREE.Vector3(r() - 0.5, (r() - 0.5) * 0.5, r() - 0.5).normalize();
      const from = hole ? this.opens : v.big ? v.hit : 1e6, lets = from + (hole ? 0.02 + r() * 0.5 : 0.02 + 0.28 * d * r() + 0.12 * r());
      const sides = ps.map((p, e) => { const q = ps[(e + 1) % ps.length], w = q.clone().sub(p).normalize(); return (o: THREE.Vector3) => { const t = o.clone().sub(p); return t.addScaledVector(w, -t.dot(w)).length(); }; });
      for (let t = 1; t + 1 < ps.length; t++) for (const p of [ps[0], ps[t], ps[t + 1]]) {
        A('position').setXYZ(n, p.x, p.y, p.z); A('aMid').setXYZW(n, c.x, c.y, c.z, lets); A('aSpin').setXYZW(n, axis.x, axis.y, axis.z, (0.5 + r() * 0) * (1 + 2 * k)); A('aOwn').setXYZW(n, from, d, k, hole ? 1 : 0);
        const e = sides.map(f => f(p)); A('aEdge').setXYZW(n, e[0], e[1], e[2], e[3] ?? 9); n++;
      }
    };
    for (let i = 0; i < SPOKES; i++) for (let j = 0; j < RINGS.length; j++) {
      if (!j) { cell([blow, point(i, 0), point(i + 1, 0)], i, 0); continue; }
      const [a, b, c, d] = [point(i, j - 1), point(i + 1, j - 1), point(i + 1, j), point(i, j)]; if (r() < 0.35) { cell([a, b, c], i, j); cell([a, c, d], i, j); } else cell([a, b, c, d], i, j);
    }
    G.setDrawRange(0, n); for (const k in G.attributes) G.attributes[k].needsUpdate = true;
    // The lines between them. A few run ahead of the rest, and the rings join up behind.
    const L = this.lines.geometry, lp = L.getAttribute('position') as THREE.BufferAttribute, la = L.getAttribute('aLine') as THREE.BufferAttribute; n = 0;
    const go = L.getAttribute('aGoes') as THREE.BufferAttribute, piece = (a: THREE.Vector3, b: THREE.Vector3, t0: number, t1: number, k: number, until: number, h: number) => {
      const w = new THREE.Vector3().crossVectors(b.clone().sub(a), a).normalize().multiplyScalar(0.09);
      for (const [p, side, t] of [[a, -1, t0], [b, -1, t1], [b, 1, t1], [a, -1, t0], [b, 1, t1], [a, 1, t0]] as const) { lp.setXYZ(n, p.x + w.x * side, p.y + w.y * side, p.z + w.z * side); la.setXYZW(n, t, side, h, k); go.setX(n, until); n++; }
    };
    // (Glass doesn't crack along a ruler: each goes in short jags, some have a splinter that leads nowhere, and they thin out.)
    const line = (a: THREE.Vector3, b: THREE.Vector3, t0: number, t1: number, k: number, until: number) => {
      const long = a.distanceTo(b), m = Math.max(1, Math.min(5, Math.round(long / 2.2))), side = new THREE.Vector3().crossVectors(b.clone().sub(a), a).normalize(), h = r(); let p = a;
      for (let i = 1; i <= m; i++) { const u = i / m, q = a.clone().lerp(b, u); if (i < m) q.addScaledVector(side, (r() - 0.5) * 0.14 * long); q.setLength(R); piece(p, q, t0 + (t1 - t0) * (u - 1 / m), t0 + (t1 - t0) * u, k * (0.6 + r() * 0.5), until, h);
        if (i < m && r() < 0.4) { const e = q.clone().lerp(b, 0.25 + r() * 0.35).addScaledVector(side, (r() < 0.5 ? -1 : 1) * long * (0.12 + r() * 0.2)).setLength(R); piece(q, e, t0 + (t1 - t0) * u, t0 + (t1 - t0) * u + 0.1, k * 0.45, until, h); } p = q; }
    };
    const cut = (...cs: [number, number][]) => cs.every(([i, j]) => inHole(i, j)) ? this.opens + 0.05 : 1e7;
    for (let i = 0; i < SPOKES; i++) for (let j = 0; j < RINGS.length; j++) {
      const a = j ? point(i, j - 1) : blow, b = point(i, j), c = point(i + 1, j), wait = (i: number) => late[((i % SPOKES) + SPOKES) % SPOKES] * Math.min(1, RINGS[j] * 3), strong = (0.35 + 0.65 * r()) * (i % 3 ? 0.55 : 1);
      line(a, b, far(a) + wait(i), far(b) + wait(i), strong, cut([i, j], [(i - 1 + SPOKES) % SPOKES, j]));
      const edge = inHole(i, j) !== inHole(i, j + 1); if (edge || r() < 0.62) { const t = Math.max(far(b), far(c)) + 0.07 + Math.max(wait(i), wait(i + 1)) + r() * 0.12; line(b, c, t, t + b.angleTo(c) * 0.5, edge ? 1.5 : 0.2 + 0.4 * r(), cut([i, j], [i, j + 1])); }
    }
    L.setDrawRange(0, n); lp.needsUpdate = la.needsUpdate = go.needsUpdate = true;
  }

  /** What has to be drawn now: the old world for the pieces that are about to fall, or the next one for the hole. */
  private get want() {
    const a = this.v, s = this.now.value; if (!a?.big || !this.group.visible) return '';
    if (s > this.opens - 0.06 && s < this.opens + 0.5 && this.took === '') return 'opens'; if (s > a.hit - 0.06 && s < a.hit + 0.5 && this.took !== 'breaks') return 'breaks'; return '';
  }
  /** Before the eyes are drawn. True if it has drawn a picture, which is enough for one frame. */
  views(renderer: any, scene: THREE.Object3D, sky: THREE.Object3D, mine: THREE.Object3D, fill: Fill, warming: boolean): boolean {
    const want = warming ? 'opens' : this.want, a = this.v, s = this.now.value, was = this.group.visible; let drew = false;
    const aim = (v: View, yaw: number, pitch: number, turn: any) => { v.cam.position.copy(this.head.value); v.cam.rotation.set(pitch, -yaw, 0, 'YXZ'); v.cam.updateMatrixWorld(); turn.value.copy(v.cam.matrixWorldInverse); }, to = { yaw: Math.atan2(this.at.x, -this.at.z), pitch: Math.asin(this.at.y) };
    const take = (rt: any, what: THREE.Object3D, cam: any) => { renderer.setRenderTarget(rt); renderer.render(what, cam); renderer.setRenderTarget(null); drew = true; };
    this.group.visible = false;
    if (want) {
      // (In two halves, a frame each, if there is time before the beat.)
      if (!this.half || warming) { const d = want === 'opens' ? to : this.look; aim(this.old, d.yaw, clamp(d.pitch + 0.1, -0.2, 0.7), this.oldTurn); take(this.old.things, scene, this.old.cam); this.half = true; }
      if (drew === false || warming || s > (want === 'opens' ? this.opens : a!.hit) - 0.02) { take(this.old.sky, sky, this.old.cam); this.half = false; if (!warming) this.took = want; }
    }
    if (warming || (!drew && a?.big && this.next && s > this.opens - 0.3 && s < a.hit && this.count++ % 2 === 0)) {
      // Nothing but the next place, as it will stand.
      const hid = [...scene.children.filter(x => x !== mine), ...mine.children.filter(x => x !== fill.group)].filter(x => x.visible); for (const x of hid) x.visible = false;
      aim(this.ahead, to.yaw, to.pitch, this.aheadTurn); fill.ahead(this.next?.place ?? fill.place, this.next?.back ?? '', () => take(this.ahead.things, scene, this.ahead.cam)); for (const x of hid) x.visible = true;
    }
    this.group.visible = was; return drew;
  }
}
