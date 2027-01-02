// @ts-nocheck -- TSL node typings are too strict for swizzles and number arguments.
// The big single ideas, as things that stand in the room.
//
// The website's solos (src/render/homage.ts) are flat stages that turn to follow you. These are the same ideas built in
// three dimensions: each stands in one place, as big as a car or a house, and you look at it, into it, or away.
//
//   the clock         a globe of beads, each ring turning at its own rate; on the phrase they all fall into line
//   the hand          the tune draws a path of cubes, in eight mirrors
//   flame             a fractal grown from the song's notes, folded to a knot before the drop, opened by it
//   the appointment   dust that is already on its way to the next note, and all of it one shape on the drop
//   veils             curtains of slow light, one behind another
//   the ball          a glitterball on a cord: twelve lamps, one to a note, in every mirror
//   the windows       five round windows hung in the air, with somewhere endless behind each
//
// And the showpieces (the jelly, the lantern, the puzzle, the jar): each is one shader, written once for any screen in
// src/render/showpieces.ts. Here each eye looks into it from its own place, so it has real depth.
//
// ("Tomorrow" is a tunnel, so it stays on the website. "Phosphor" is the bent wire in room.ts.)
// The ball's spots never sweep round together, as they would in a dance hall: that is the world turning. Each has its
// own place and its own slow way to go.
import * as THREE from 'three/webgpu';
import {
  Fn, Loop, Discard, attribute, uniform, uniformArray, instanceIndex, varying, varyingProperty, positionGeometry, positionWorld, normalWorld, cameraPosition, cameraWorldMatrix,
  vec2, vec3, vec4, float, int, uint, mix, max, min, abs, exp, pow, dot, sin, cos, atan, sqrt, length, normalize, reflect, smoothstep, step, select, hash, uv,
} from 'three/tsl';
import { sampleEnvelope, type Score } from '../../src/score/types';
import { U } from '../../src/render/shaders';
import { SHOWPIECES, beyond, type Hears, type Showpiece } from '../../src/render/showpieces';
import { FLOOR, addsLight, many, solid } from './room';

export const SOLOS = ['the clock', 'the hand', 'flame', 'the appointment', 'veils', 'the ball', 'the windows', 'the jelly', 'the lantern', 'the puzzle', 'the jar'] as const;
export type Solo = (typeof SOLOS)[number];
/** Which suit which part of a song. */
export const SOLO_FOR: Record<string, Solo[]> = {
  intro: ['the clock', 'the hand', 'veils'], verse: ['the clock', 'the hand', 'flame', 'the ball'], chorus: ['flame', 'the ball', 'the hand', 'the clock'],
  breakdown: ['veils', 'the appointment', 'the ball', 'the windows'], drop: ['flame', 'the ball', 'the clock'], outro: ['veils', 'the ball', 'the windows'],
};
for (const p of SHOWPIECES) for (const part of p.suits) SOLO_FOR[part].unshift(p.name as Solo);
/** How far off each stands, and how big it is (metres). */
const PLACE: Record<Solo, [number, number]> = { 'the clock': [9, 3.2], 'the hand': [13, 5], flame: [15, 7], 'the appointment': [22, 9], veils: [20, 1], 'the ball': [8, 1.5], 'the windows': [7, 1.7], ...Object.fromEntries(SHOWPIECES.map(p => [p.name, [p.far, p.big]])) } as Record<Solo, [number, number]>;

export interface Now { s: number; dt: number; score: Score; frontier: number; lifts: { t: number; size: number }[]; notes: ArrayLike<number>; hue: number; light: number; warming: boolean; /** The party is over, and this is how far gone it is (0 to 1). */ rest?: number }

const TAU = Math.PI * 2, UP = new THREE.Vector3(0, 1, 0);
const smoother = (x: number) => { x = Math.min(1, Math.max(0, x)); return x * x * x * (x * (x * 6 - 15) + 10); };
const chance = (k: number) => { const x = Math.sin(k * 12.9898) * 43758.5453; return x - Math.floor(x); };
/** The first event after `t`. */
const after = (ev: { t: number }[], t: number) => { let i = 0, hi = ev.length; while (i < hi) { const m = (i + hi) >> 1; if (ev[m].t <= t) i = m + 1; else hi = m; } return i; };
/** A speck drawn n times: one triangle round a soft dot. */
const specks = (n: number) => {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1.74, -1, 0, 1.74, -1, 0, 0, 2, 0], 3)); g.instanceCount = n;
  return g;
};
/** A flat thing's corner, turned to face whoever is looking. */
const facing = (size: any) => cameraWorldMatrix.element(int(0)).xyz.mul(positionGeometry.x).add(cameraWorldMatrix.element(int(1)).xyz.mul(positionGeometry.y)).mul(size);

export class Solos {
  readonly group = new THREE.Group();
  private want = -1; private seed = 0.5;
  private on = SOLOS.map(() => 0);
  private made: { obj: THREE.Object3D; light: any; update: (n: Now, on: number) => void }[];
  private pitch = uniformArray(Array.from({ length: 12 }, () => new THREE.Vector4()));
  private now = uniform(0); private seedU = uniform(0.5);

  constructor(private V: any) {
    this.made = [this.clock(), this.hand(), this.flame(), this.dust(), this.veils(), this.ball(), this.windows(), ...SHOWPIECES.map(p => this.showpiece(p))];
    for (const m of this.made) { m.obj.traverse(o => { o.frustumCulled = false; }); this.group.add(m.obj); }
    this.place(0, 0);
  }

  get showing(): Solo | null { return this.want < 0 ? null : SOLOS[this.want]; }
  /** Bring one on, round where you are looking; it then stays put. */
  show(name: Solo | null, seed: number, yaw: number, pitch: number) {
    const i = name === null ? -1 : SOLOS.indexOf(name);
    if (i === this.want) return;
    this.want = i;
    if (i >= 0 && this.on[i] < 0.02) { this.seed = seed; this.seedU.value = seed; this.place(yaw, pitch, i); }
  }
  private place(yaw: number, pitch: number, only = -1) {
    SOLOS.forEach((name, i) => {
      if (only >= 0 && i !== only) return;
      const [d, big] = PLACE[name], o = this.made[i].obj;
      o.position.set(Math.sin(yaw), Math.max(0.02, Math.min(0.35, pitch + 0.1)), -Math.cos(yaw)).multiplyScalar(d);
      o.position.y = name === 'veils' ? FLOOR : name === 'the ball' ? 2.1 : name === 'the windows' ? 0 : Math.max(o.position.y, FLOOR + big * 1.1);
      if (name === 'veils' || name === 'the windows') { o.position.set(0, name === 'veils' ? FLOOR : 0, 0); o.rotation.y = -yaw; }
      o.updateMatrixWorld(true);
    });
  }

  /** Where the one that is on stands, or null. */
  get where(): THREE.Vector3 | null { const n = this.showing; return !n || n === 'veils' || n === 'the windows' ? null : this.made[this.want].obj.position; }

  /** Gives how strongly one is showing. */
  update(n: Now) {
    this.now.value = n.s;
    for (let i = 0; i < 12; i++) this.pitch.array[i].x = n.notes[i];
    this.listen(n);
    let most = 0;
    this.made.forEach((m, i) => {
      const to = i === this.want ? 1 : 0;
      this.on[i] += (to - this.on[i]) * (1 - Math.exp(-n.dt / (to ? 0.25 : 0.4)));
      if (!to && this.on[i] < 0.005) this.on[i] = 0;
      const on = this.on[i]; m.obj.visible = n.warming || on > 0; most = Math.max(most, on);
      m.light.value = on * n.light;
      if (m.obj.visible) m.update(n, on);
    });
    return most;
  }

  private paint = (t: any) => max(this.V.pa.add(this.V.pb.mul(cos(this.V.pc.mul(t).add(this.V.pd).mul(TAU)))), 0.0);
  private glow() { return addsLight(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, fog: false })); }

  // ------------------------------------------------------------------ the showpieces
  private kicks = uniform(new THREE.Vector4(9, 9, 9, 9)); private bass = uniform(0); private turns = uniform(0); private open = uniform(1); private snare = uniform(0); private beat = uniform(0);
  private flash = uniformArray(Array.from({ length: 4 }, () => new THREE.Vector4())); private struck = 0;
  /** What the showpieces are told about the music. */
  readonly hears: Hears = { note: i => this.pitch.element(int(i)).x, t: U.showTime, kick: this.beat, snare: this.snare, bass: this.bass, kicks: this.kicks, flash: i => this.flash.element(int(i)), turns: this.turns, open: this.open, seed: this.seedU, paint: x => this.paint(x) };
  private listen(n: Now) {
    const ev = n.score.events, age = [9, 9, 9, 9], snares: number[] = [];
    for (let i = after(ev, n.s) - 1, k = 0; i >= 0 && ev[i].t > n.s - 2.5; i--) { if (ev[i].kind === 'kick' && k < 4) age[k++] = n.s - ev[i].t; else if (ev[i].kind === 'snare' && snares.length < 4) snares.push(ev[i].t); }
    this.kicks.value.set(...(age as [number, number, number, number])); this.beat.value = Math.exp(-age[0] / 0.16);
    this.bass.value += (sampleEnvelope(n.score.envelopes.bass, n.s) - this.bass.value) * (1 - Math.exp(-n.dt / 0.06));
    // (Each strike keeps its own place in the cloud, and flickers once as it dies.)
    for (let i = 0; i < 4; i++) { const t = snares[i], f = this.flash.array[i]; if (t === undefined) { f.w = 0; continue; } const a = n.s - t, k = t * 7.77; f.set((chance(k) - 0.5) * 1.1, (chance(k + 1) - 0.5) * 0.7, (chance(k + 2) - 0.5) * 1.1, Math.exp(-a / 0.13) + 0.45 * Math.exp(-(((a - 0.17) / 0.05) ** 2))); }
    this.snare.value = snares.length ? Math.exp(-(n.s - snares[0]) / 0.16) : 0;
    const ph = n.score.phrases, i = after(ph, n.s), next = ph[i]?.t ?? 1e9; this.turns.value = i + smoother(1 - (next - n.s) / 1.4); // (it arrives on the phrase, so it sets off a little before)
    const lift = n.lifts.find(l => l.t > n.s && l.size > 0.45), left = lift ? lift.t - n.s : 99, to = left < 5 ? 0.15 + 0.5 * (left / 5) : 0.62 + 0.25 * sampleEnvelope(n.score.envelopes.mix, n.s);
    this.open.value += (to - this.open.value) * (1 - Math.exp(-n.dt / (to > this.open.value ? 0.16 : 0.5)));
  }
  /** One shader in a ball of air: each eye's ray goes in where it meets the ball. */
  private showpiece(x: Showpiece) {
    const light = uniform(0), centre = uniform(new THREE.Vector3()), m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: true, fog: false });
    // (What it gives is light already, and how much of what is behind it hides.)
    m.blending = THREE.CustomBlending; m.blendEquation = THREE.AddEquation; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor; m.blendSrcAlpha = THREE.OneFactor; m.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
    m.fragmentNode = Fn(() => {
      const ro = cameraPosition.sub(centre).div(x.big).toVar(), rd = normalize(positionWorld.sub(cameraPosition)).toVar(), b = dot(ro, rd).toVar(), h = b.mul(b).sub(dot(ro, ro)).add(1).toVar();
      Discard(h.lessThanEqual(0));
      const q = sqrt(h), c = x.see(ro, rd, max(b.negate().sub(q), 0.01), b.negate().add(q), float(0.0009), this.hears).toVar();
      Discard(max(c.a, max(c.r, max(c.g, c.b))).lessThan(0.003));
      return c.mul(vec4(vec3(light), smoothstep(0, 0.25, light)));
    })();
    const ball = new THREE.Mesh(new THREE.IcosahedronGeometry(x.big * 1.02, 4), m), obj = new THREE.Group(); obj.add(ball);
    return { obj, light, update: () => { centre.value.copy(obj.position); } };
  }

  // ------------------------------------------------------------------ the windows
  private windows() {
    const [d, big] = PLACE['the windows'], obj = new THREE.Group(), light = uniform(0), made: { rim: THREE.Mesh; at: THREE.Group }[] = [];
    [[-1.3, 0.3, 2], [-0.66, 0.04, 0], [0.62, 0.36, 1], [1.2, 0.05, 2], [2.5, 0.2, 1], [-2.5, 0.2, 0]].forEach(([yaw, el, kind], i) => {
      const at = new THREE.Group(), R = big * (i % 2 ? 1.12 : 0.9), m = new THREE.MeshBasicNodeMaterial({ fog: false }), inv = uniform(new THREE.Matrix4());
      at.position.set(Math.sin(yaw) * Math.cos(el), Math.sin(el), -Math.cos(yaw) * Math.cos(el)).multiplyScalar(d + (i % 3)); at.lookAt(0, 0, 0);
      m.fragmentNode = Fn(() => { const ro = inv.mul(vec4(cameraPosition, 1)).xyz.toVar(), rd = normalize(inv.mul(vec4(positionWorld, 1)).xyz.sub(ro)).toVar(); return vec4(beyond(ro, rd, float(kind), this.hears).mul(light), 1); })();
      const pane = new THREE.Mesh(new THREE.CircleGeometry(1, 64), m), rim = new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.055, 12, 72), new THREE.MeshBasicNodeMaterial());
      rim.material.colorNode = solid().colorNode.mul(this.paint(this.seedU.add(i * 0.11))).mul(this.pitch.element(int((i * 5) % 12)).x.mul(2.2).add(0.35)).mul(light);
      pane.onBeforeRender = () => { inv.value.copy(pane.matrixWorld).invert(); }; at.add(pane, rim); at.userData.R = R; obj.add(at); made.push({ rim, at });
    });
    return { obj, light, update: (n: Now, on: number) => { for (const w of made) { w.at.scale.setScalar(Math.max(0.001, w.at.userData.R * smoother(on))); w.at.updateMatrixWorld(true); } } };
  }

  // ------------------------------------------------------------------ the clock
  private clock() {
    // 40 rings of five beads from pole to pole. Ring k turns k times as fast as the first, so they drift apart, and
    // come into line again whenever the first has gone a simple fraction of the way round. That is made to be the phrase.
    const RINGS = 40, EACH = 5, big = PLACE['the clock'][1], beads = many(new THREE.IcosahedronGeometry(1, 1), solid(), RINGS * EACH), light = uniform(0);
    const REST = [1 / 12, 1 / 8, 1 / 6, 1 / 5, 1 / 4, 1 / 3, 3 / 8, 2 / 5, 1 / 2, 3 / 5, 2 / 3, 3 / 4, 5 / 6, 1];
    const obj = new THREE.Group(); obj.add(beads);
    const m = new THREE.Matrix4(), c = new THREE.Color(), p = new THREE.Vector3(), lean = new THREE.Quaternion();
    let stops: { t: number; v: number }[] = [], key = '';
    const build = (n: Now) => {
      const k = `${n.score.track.hash}/${n.score.phrases.length}/${n.lifts.length}`; if (k === key) return; key = k; stops = [];
      const marks = [...n.score.phrases.map(q => ({ t: q.t, one: false })), ...n.lifts.filter(l => l.size > 0.5).map(l => ({ t: l.t, one: true }))].sort((a, b) => a.t - b.t);
      let v = 0;
      for (const q of marks) {
        const last = stops[stops.length - 1]; if (last && q.t - last.t < 1.2) continue;
        const f = v - Math.floor(v + 1e-9); v = Math.floor(v + 1e-9) + (REST.find(x => x > f + 0.01) ?? 1); stops.push({ t: q.t, v });
      }
    };
    const at = (s: number) => { const i = after(stops, s), a = stops[i - 1] ?? { t: 0, v: 0 }, b = stops[i] ?? { t: a.t + 8, v: a.v + 1 / 12 }; return a.v + (b.v - a.v) * smoother((s - a.t) / (b.t - a.t)); };
    return { obj, light, update: (n: Now, on: number) => {
      build(n);
      const phi = at(n.s), kick = U.kick.value as number, i0 = after(stops, n.s), hit = stops[i0 - 1] ? Math.exp(-(n.s - stops[i0 - 1].t) / 0.5) : 0;
      lean.setFromAxisAngle(p.set(0.8, 0, 0.6), 0.45);
      for (let k = 0; k < RINGS; k++) for (let j = 0; j < EACH; j++) {
        const y = 1 - (2 * (k + 0.5)) / RINGS, r = Math.sqrt(1 - y * y), a = ((phi * (k + 1)) % 1) * TAU + (j / EACH) * TAU, note = n.notes[k % 12], i = k * EACH + j;
        p.set(Math.cos(a) * r, y, Math.sin(a) * r).applyQuaternion(lean).multiplyScalar(big);
        beads.setMatrixAt(i, m.makeScale(1, 1, 1).setPosition(p).scale(new THREE.Vector3().setScalar(big * 0.034 * on * (1 + note * 0.9 + kick * 0.6 + hit * 0.5))));
        beads.setColorAt(i, c.setHSL(n.hue + (k / RINGS) * 0.3, 0.8, 0.5).multiplyScalar(0.6 + note * 1.8 + hit * 1.5));
      }
      beads.instanceMatrix.needsUpdate = true; beads.instanceColor.needsUpdate = true;
    } };
  }

  // ------------------------------------------------------------------ the hand
  private hand() {
    const TOUCHES = 64, big = PLACE['the hand'][1], cubes = many(new THREE.BoxGeometry(1, 1, 1), solid(), TOUCHES * 8), light = uniform(0), GRID = 0.075;
    const touches = Array.from({ length: TOUCHES }, () => ({ x: 0, y: 0, z: 0, t: -99, hue: 0, big: 0 })), obj = new THREE.Group(); obj.add(cubes);
    let slot = 0, seen = -1, trail = 0, last = [0.5, 0.3, 0.3], lastT = -1;
    const m = new THREE.Matrix4(), c = new THREE.Color(), s3 = new THREE.Vector3();
    const where = (p: number) => { const a = p * 0.7 + this.seed * 7; return [0.14 + 0.8 * Math.abs(Math.sin(a)), Math.min(0.85, 0.12 + Math.abs(p - 66) * 0.045), 0.14 + 0.8 * Math.abs(Math.cos(a * 1.3))]; };
    const put = (q: number[], t: number, hue: number, size: number) => { const g = (x: number) => (Math.round(x / GRID - 0.5) + 0.5) * GRID; Object.assign(touches[slot++ % TOUCHES], { x: g(q[0]), y: g(q[1]), z: g(q[2]), t, hue, big: size }); };
    return { obj, light, update: (n: Now, on: number) => {
      const ev = n.score.events, tune = (e: any) => e.kind === 'note' && e.pitch !== null && e.stem !== 'bass';
      if (n.s < seen - 0.1 || n.s > seen + 0.5) { seen = n.s; trail = n.s; for (const q of touches) q.t = -99; }
      let i = after(ev, seen);
      for (; i < ev.length && ev[i].t <= n.s; i++) if (tune(ev[i])) { last = where(ev[i].pitch); lastT = ev[i].t; put(last, lastT, (ev[i].pitch % 12) / 30, 1); }
      // It knows the tune, so it is already gliding to the next note.
      let k = i; while (k < ev.length && k < i + 40 && !tune(ev[k])) k++;
      const nx = ev[k];
      if (nx && nx.t < n.frontier && nx.t - n.s < 1.6 && n.s - trail > 0.08) {
        const to = where(nx.pitch), u = smoother((n.s - lastT) / Math.max(0.05, nx.t - lastT));
        put(last.map((x, q) => x + (to[q] - x) * u), n.s, 0.2, 0.55); trail = n.s;
      }
      seen = n.s;
      const kick = U.kick.value as number;
      for (let q = 0; q < TOUCHES; q++) {
        const t = touches[q], age = n.s - t.t, size = age > 2.4 ? 0 : on * big * GRID * (0.55 + t.big * 0.55 + 0.9 * t.big * Math.exp(-age / 0.14)) * (1 - smoother((age - 1.2) / 1.2));
        for (let f = 0; f < 8; f++) {
          const i = q * 8 + f;
          cubes.setMatrixAt(i, m.makeScale(1, 1, 1).setPosition((f & 1 ? -1 : 1) * t.x * big, (f & 2 ? -1 : 1) * t.y * big, (f & 4 ? -1 : 1) * t.z * big).scale(s3.setScalar(size)));
          cubes.setColorAt(i, c.setHSL(n.hue + t.hue + age * 0.12, 0.85, 0.5).multiplyScalar(0.5 + kick * 0.8 + 2 * Math.exp(-age / 0.25) * (0.3 + t.big)));
        }
      }
      cubes.instanceMatrix.needsUpdate = true; cubes.instanceColor.needsUpdate = true;
    } };
  }

  // ------------------------------------------------------------------ flame
  private flame() {
    const N = 60000, m = this.glow(), light = uniform(0), big = PLACE.flame[1], open = uniform(1), petals = uniform(5), spin = uniform(0);
    const A = uniformArray(Array.from({ length: 4 }, () => new THREE.Vector4())), B = uniformArray(Array.from({ length: 4 }, () => new THREE.Vector4()));
    const tone = varyingProperty('float', 'vTone'), lit = varyingProperty('float', 'vLit');
    m.positionNode = Fn(() => {
      const id = uint(instanceIndex), p = vec3(hash(id), hash(id.add(uint(300007))), hash(id.add(uint(700001)))).mul(2).sub(1).toVar(), c = hash(id.add(uint(600011))).toVar(), act = float(0).toVar();
      for (let i = 0; i < 11; i++) {
        const j = int(hash(id.add(uint(i * 230003 + 11))).mul(4)).toVar(), a = A.element(j), b = B.element(j);
        const q = vec3(a.x.mul(p.x).add(a.y.mul(p.y)).add(b.x), a.z.mul(p.x).add(a.w.mul(p.y)).add(b.y), p.z.mul(0.72).add(b.w)).toVar(), r2 = dot(q, q).toVar();
        // Bent four ways, and rolled over (x to y to z) each time, so it grows alike in every direction.
        const sine = sin(q.mul(1.5)), swirl = vec3(q.x.mul(sin(r2)).sub(q.y.mul(cos(r2))), q.x.mul(cos(r2)).add(q.y.mul(sin(r2))), q.z);
        const turned = q.div(r2.add(0.25)).mul(0.8), petal = q.mul(cos(atan(q.y, q.x).mul(petals)).mul(0.4).add(1));
        const v = select(j.equal(0), sine, select(j.equal(1), swirl, select(j.equal(2), turned, petal)));
        p.assign(mix(q.mul(0.45), v, open).yzx);
        c.assign(mix(c, float(j).div(3), 0.45)); act.assign(mix(act, b.z, 0.35));
      }
      tone.assign(c); lit.assign(act);
      const cs = cos(spin), sn = sin(spin), o = vec3(p.x.mul(cs).add(p.z.mul(sn)), p.y, p.z.mul(cs).sub(p.x.mul(sn))).clamp(-1.6, 1.6).mul(big * 0.75);
      return o.add(facing(float(0.022).add(hash(id.add(uint(41))).mul(0.026)).mul(act.mul(0.5).add(1))));
    })();
    const v = varying(positionGeometry.xy, 'vQ');
    m.colorNode = this.paint(tone.mul(0.6).add(this.seedU)).mul(lit.mul(2).add(0.7)).mul(open.mul(0.75).add(0.25)).mul(U.kick.mul(1.2).add(1)).mul(smoothstep(1, 0.1, length(v))).mul(light);
    const act = [0, 0, 0, 0]; let t = 0;
    return { obj: new THREE.Mesh(specks(N), m), light, update: (n: Now) => {
      t += n.dt * (0.1 + 0.2 * sampleEnvelope(n.score.envelopes.bass, n.s)); spin.value = (spin.value + n.dt * 0.22) % TAU;
      const h = (k: number) => chance(k + this.seed * 61);
      for (let j = 0; j < 4; j++) {
        act[j] = Math.max(n.notes[j], n.notes[j + 4], n.notes[j + 8], act[j] * Math.exp(-n.dt / 0.3));
        const th = h(j) * TAU + t * (j % 2 ? 1 : -1) * (0.5 + h(j + 9)), k = 0.62 + 0.3 * h(j + 20), sk = 0.75 + 0.5 * h(j + 30), w = t * 0.7 + j * 1.7;
        A.array[j].set(Math.cos(th) * k, -Math.sin(th) * k * sk, Math.sin(th) * k, Math.cos(th) * k * sk);
        B.array[j].set((h(j + 40) - 0.5) * 1.3 + Math.sin(w) * 0.18, (h(j + 50) - 0.5) * 1.3 + Math.cos(w * 0.9) * 0.18, act[j], (h(j + 60) - 0.5) * 1.1);
      }
      petals.value = 3 + Math.floor(h(77) * 5);
      const next = n.lifts.find(l => l.t > n.s), left = next ? next.t - n.s : 99, to = left < 6 ? 0.25 + 0.6 * (left / 6) ** 0.7 : 1;
      open.value += (to - open.value) * (1 - Math.exp(-n.dt / (to > open.value ? 0.14 : 0.5)));
    } };
  }

  // ------------------------------------------------------------------ the appointment
  private dust() {
    const N = 26000, CALLS = 16, m = this.glow(), light = uniform(0), big = PLACE['the appointment'][1];
    const calls = uniformArray(Array.from({ length: CALLS }, () => new THREE.Vector4(0, 0, -99, 0))), drop = uniform(-99), form = uniform(0), spin = uniform(0);
    const id = instanceIndex, h1 = hash(id), h2 = hash(id.add(uint(77777))), h3 = hash(id.add(uint(155555))), h4 = hash(id.add(uint(200003)));
    const warm = varyingProperty('float', 'vWarm'), hue = varyingProperty('float', 'vHue');
    m.positionNode = Fn(() => {
      const t = U.showTime, c = id.mod(uint(12)), act = this.pitch.element(c).x, ca = float(c).div(12).mul(TAU).add(t.mul(0.04));
      // Adrift round twelve homes, one to a note, which pull harder while it sounds.
      const home = vec3(cos(ca).mul(0.8), sin(ca.mul(3)).mul(0.35), sin(ca).mul(0.8));
      const wide = pow(h1, 0.6).mul(act.oneMinus().mul(0.4).add(0.16)), w = t.mul(h2.mul(0.5).add(0.25)).add(h3.mul(TAU));
      const p = home.add(vec3(cos(w), sin(w.mul(1.31).add(h4.mul(6))), sin(w.mul(0.77))).mul(wide)).toVar();
      // Called: a sixteenth of it sets off for each coming note, and arrives at rest as it sounds.
      const call = calls.element(id.div(uint(12)).mod(uint(CALLS))), u = this.now.sub(call.z.sub(1.15)).div(1.15).clamp(0, 1), go = u.mul(u).mul(u.mul(-2).add(3));
      const gone = this.now.sub(call.z).max(0), away = smoothstep(0.5, 2.4, gone), held = go.mul(away.oneMinus()).toVar();
      const y = h1.mul(2).sub(1), la = h2.mul(TAU), rr = sqrt(float(1).sub(y.mul(y))), ball = vec3(rr.mul(cos(la)), y, rr.mul(sin(la)));
      const seat = call.xyw.add(ball.mul(float(0.07).add(gone.mul(0.25).div(gone.mul(0.8).add(1)))).mul(cos(la.mul(5)).mul(0.25).add(1)));
      p.assign(mix(p, seat, held));
      // The drop: all of it, one form, complete on the beat.
      const v = this.now.sub(drop.sub(4)).div(4).clamp(0, 1), all = smoothstep(h4.mul(0.55), h4.mul(0.4).add(0.6), v), since = this.now.sub(drop).max(0), left = smoothstep(2.5, 7, since), as = all.mul(left.oneMinus()).toVar();
      const tube = h1.mul(TAU), kr = cos(la.mul(3)).mul(0.38).add(0.72);
      const torus = vec3(cos(la.mul(2)).mul(kr), sin(la.mul(2)).mul(kr), sin(la.mul(3)).mul(0.4)).add(vec3(cos(tube), sin(tube), cos(tube.add(la))).mul(0.075));
      const star = ball.mul(pow(abs(sin(la.mul(2.5)).mul(rr)), 3).mul(0.9).add(0.35));
      const f0 = select(form.lessThan(0.5), torus, select(form.lessThan(1.5), ball.mul(sin(y.mul(18).add(t)).mul(0.05).add(0.7)), star)), cs = cos(spin), sn = sin(spin);
      p.assign(mix(p, vec3(f0.x.mul(cs).add(f0.z.mul(sn)), f0.y, f0.z.mul(cs).sub(f0.x.mul(sn))), as));
      warm.assign(max(held, as).mul(0.8).add(act.mul(0.5)).add(exp(since.mul(-2.5)).mul(step(0.001, since)).mul(1.5)).add(exp(gone.mul(-5)).mul(step(0.0001, gone)).mul(1.6)));
      hue.assign(float(c).div(12).mul(0.35).add(as.mul(y).mul(0.2)).add(this.seedU));
      return p.mul(big).add(facing(float(0.028).add(h3.mul(0.03)).mul(warm.mul(0.3).add(1))));
    })();
    const q = varying(positionGeometry.xy, 'vQ');
    m.colorNode = mix(this.paint(hue), this.paint(hue.add(0.3)).add(0.25), warm.clamp(0, 1).mul(0.7)).mul(smoothstep(1, 0, length(q))).mul(warm.mul(0.9).add(0.45)).mul(light);
    let slot = 0, seen = -1;
    return { obj: new THREE.Mesh(specks(N), m), light, update: (n: Now) => {
      if (n.s < seen - 2 || n.s > seen + 0.5) { seen = n.s; for (const c of calls.array) c.z = -99; }
      const until = Math.min(n.s + 1.15, n.frontier), ev = n.score.events;
      for (let i = after(ev, seen); i < ev.length && ev[i].t <= until; i++) {
        const e = ev[i]; if (e.kind !== 'note' || e.pitch === null || e.stem === 'bass') continue;
        const a = e.pitch * 2.39 + this.seed * 9; calls.array[slot++ % CALLS].set(Math.sin(a) * 0.85, Math.max(-0.5, Math.min(0.6, (e.pitch - 66) * 0.03)), e.t, Math.cos(a * 1.7) * 0.7);
      }
      seen = Math.max(seen, until);
      const next = n.lifts.find(l => l.size > 0.45 && l.t > n.s - 7 && l.t - n.s < 4), to = next?.t ?? -99;
      if (to !== drop.value) { drop.value = to; form.value = Math.floor(chance(to + this.seed) * 3); }
      spin.value = (spin.value + n.dt * 0.4) % TAU;
    } };
  }

  // ------------------------------------------------------------------ veils
  private veils() {
    // Three curtains hung one behind another. Where a curtain folds back on itself you look through more of it, so it is brighter.
    const g = new THREE.InstancedBufferGeometry(), pl = new THREE.PlaneGeometry(2, 1, 260, 10), m = this.glow(), light = uniform(0), fold = uniform(0.5);
    g.index = pl.index; g.setAttribute('position', pl.getAttribute('position')); g.instanceCount = 3;
    const thick = varyingProperty('float', 'vThick'), u = varyingProperty('float', 'vU'), h = varyingProperty('float', 'vH'), tone = varyingProperty('float', 'vTone');
    m.positionNode = Fn(() => {
      const i = float(instanceIndex), x = positionGeometry.x, up = positionGeometry.y.add(0.5), t = U.showTime, far = pow(float(1.75), i).mul(17), side = i.mod(2).mul(2).sub(1);
      const a = x.mul(1.15).add(i.sub(1).mul(0.28)).toVar(), da = float(1.15).toVar(), out = float(0).toVar();
      // Slow waves along it, some going left and some right.
      [[9, 0.11, 0.05], [15, -0.16, 0.034], [27, 0.23, 0.018]].forEach(([k, w, amp], j) => {
        const th = x.mul(k).add(t.mul(w).mul(side)).add(i.mul(2.1 + j)).add(this.seedU.mul(9 + j)), A = fold.mul(amp);
        a.addAssign(sin(th).mul(A)); da.addAssign(cos(th).mul(A).mul(k)); out.addAssign(cos(th.mul(0.7)).mul(A).mul(1.6));
      });
      thick.assign(min(float(1).div(abs(da).max(0.12)), 6)); u.assign(x); h.assign(up); tone.assign(i.mul(0.17).add(x.mul(0.22)).add(up.mul(0.16)).add(this.seedU));
      const r = far.mul(out.add(1)), tall = far.mul(1.15);
      return vec3(sin(a).mul(r), up.mul(tall).add(0.6).add(sin(x.mul(4).add(t.mul(0.2))).mul(far).mul(0.02)), cos(a).negate().mul(r));
    })();
    const rays = sin(u.mul(210).add(U.showTime.mul(0.5))).mul(0.18).add(sin(u.mul(83).sub(U.showTime.mul(0.3))).mul(0.22)).add(0.75);
    m.colorNode = this.paint(tone).mul(thick.mul(0.42)).mul(rays).mul(smoothstep(0, 0.08, h)).mul(pow(h.oneMinus(), 1.6)).mul(smoothstep(1, 0.8, abs(u))).mul(U.kick.mul(0.8).add(1)).mul(light);
    return { obj: new THREE.Mesh(g, m), light, update: (n: Now) => {
      const next = n.lifts.find(l => l.t > n.s), left = next ? next.t - n.s : 99, to = 0.55 + 0.5 * sampleEnvelope(n.score.envelopes.other, n.s) + (left < 3 ? smoother(1 - left / 3) * 0.7 : 0);
      fold.value += (to - fold.value) * (1 - Math.exp(-n.dt / 1.2));
    } };
  }

  // ------------------------------------------------------------------ the ball
  private ball() {
    const big = PLACE['the ball'][1], light = uniform(0), obj = new THREE.Group(), lamps = uniformArray(Array.from({ length: 12 }, () => new THREE.Vector4()));
    // Rows of little flat mirrors, none of them quite straight.
    const pos: number[] = [], nor: number[] = [], at: number[] = [], idx: number[] = [], ROWS = 26, P = (th: number, ph: number) => [Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)];
    for (let r = 0; r < ROWS; r++) {
      const t0 = (r / ROWS) * Math.PI, t1 = ((r + 1) / ROWS) * Math.PI, n = Math.max(6, Math.round(Math.sin((t0 + t1) / 2) * ROWS * 2));
      for (let j = 0; j < n; j++) {
        const a = (j / n) * TAU, b = ((j + 1) / n) * TAU, k = pos.length / 3, mid = P((t0 + t1) / 2 + (chance(k) - 0.5) * 0.05, (a + b) / 2 + (chance(k + 1) - 0.5) * 0.05);
        for (const [th, ph, x, y] of [[t0, a, 0, 0], [t0, b, 1, 0], [t1, b, 1, 1], [t1, a, 0, 1]]) { pos.push(...P(th, ph)); nor.push(...mid); at.push(x, y); }
        idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
      }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(at, 2)); g.setIndex(idx);
    const mirror = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }), bright = uniform(1);
    mirror.colorNode = Fn(() => {
      const nn = normalize(normalWorld), r = reflect(normalize(positionWorld.sub(cameraPosition)), nn), sum = vec3(0.03, 0.035, 0.05).add(this.paint(r.y.mul(0.4).add(this.seedU)).mul(smoothstep(-0.2, 0.9, r.y)).mul(0.16)).toVar();
      Loop(12, ({ i }: any) => {
        const a = float(i).mul(TAU / 12), e = select(i.mod(int(3)).equal(int(0)), float(0.3), select(i.mod(int(3)).equal(int(1)), float(0.8), float(-0.45))), L = vec3(cos(a).mul(cos(e)), sin(e), sin(a).mul(cos(e))), d = max(dot(r, L), 0), lamp = lamps.element(i);
        sum.addAssign(lamp.xyz.mul(pow(d, 90).mul(5).add(pow(d, 12).mul(0.35))));
      });
      const edge = min(min(uv().x, uv().x.oneMinus()), min(uv().y, uv().y.oneMinus()));
      return sum.mul(smoothstep(0.02, 0.09, edge).mul(0.85).add(0.15)).mul(bright);
    })();
    const ball = new THREE.Mesh(g, mirror); ball.scale.setScalar(big);
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 60, 6).translate(0, 30 + big, 0), new THREE.MeshBasicMaterial({ color: 0x555566 }));
    // Its spots: on the ground, and on the dark all round.
    const SPOTS = 170, glow = this.glow(), dots = many(new THREE.CircleGeometry(1, 20), glow, SPOTS), hang = new THREE.Group(); hang.add(ball, cord);
    glow.colorNode = vec3(smoothstep(1, 0.55, length(uv().sub(0.5).mul(2))).mul(light));
    obj.add(hang, dots);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), z = new THREE.Vector3(0, 0, 1), s3 = new THREE.Vector3(), c = new THREE.Color();
    return { obj, light, update: (n: Now, on: number) => {
      const rest = n.rest ?? 0, kick = U.kick.value as number, last = n.lifts.filter(l => l.t <= n.s && l.size > 0.45).pop(), flash = last ? Math.exp(-(n.s - last.t) / 0.7) : 0;
      hang.position.y = n.warming ? 0 : 14 * (1 - smoother(on)); // (let down on its cord)
      ball.rotation.y = (ball.rotation.y + n.dt * 0.35 * (1 - rest) ** 1.5) % TAU; bright.value = (0.6 - rest * 0.45) + kick * 1.2 + flash * 2;
      for (let i = 0; i < 12; i++) { c.setHSL(n.hue + (i % 3) * 0.16 + i * 0.01, 0.85, 0.55).multiplyScalar(0.35 + (rest > 0 ? 0.9 * (1 - rest) : 0) + 1.8 * n.notes[i]); lamps.array[i].set(c.r, c.g, c.b, 0); }
      for (let i = 0; i < SPOTS; i++) {
        // Each lives a few seconds in its own place, then has another.
        const long = 4 + chance(i) * 4, turn = n.s / long + chance(i + 0.5), life = Math.floor(turn), f = turn - life, k = i * 7.3 + life * 3.1, a = chance(k) * TAU, way = chance(k + 2) * TAU, go = (f - 0.5) * 0.09;
        const note = n.notes[i % 12] + (rest > 0 ? 0.7 : 0), gone = Math.max(0, Math.min(1, (chance(i * 3.1) * 0.95 + 0.05 - rest) * 12)), low = i % 2 === 0; let size: number;
        if (low) { const d = 2.5 * Math.pow(12, chance(k + 1)); p.set(Math.sin(a) * d + Math.cos(way) * go * d, FLOOR + 0.02, -Math.cos(a) * d + Math.sin(way) * go * d); size = 0.12 + d * 0.022; q.setFromAxisAngle(s3.set(1, 0, 0), -Math.PI / 2); }
        else { const d = 25 + chance(k + 1) * 35, e = 0.05 + chance(k + 3) * 1.1 + Math.sin(way) * go; p.set(Math.sin(a + Math.cos(way) * go) * Math.cos(e), Math.sin(e), -Math.cos(a + Math.cos(way) * go) * Math.cos(e)); q.setFromUnitVectors(z, s3.copy(p).negate()); p.multiplyScalar(d); size = d * 0.02; }
        dots.setMatrixAt(i, m.compose(p.sub(obj.position), q, s3.setScalar(size)));
        dots.setColorAt(i, c.setHSL(n.hue + (i % 3) * 0.16, 0.8, 0.55).multiplyScalar(Math.sin(f * Math.PI) ** 1.5 * gone * (0.3 + note * 1.2 + kick * 0.7 + flash * 1.5)));
      }
      dots.instanceMatrix.needsUpdate = true; dots.instanceColor.needsUpdate = true;
    } };
  }
}
