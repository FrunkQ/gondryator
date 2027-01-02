// Fireflies. A handful drift about you from early in the song, and a few more join them with every phrase. Before a drop the rest come, and
// they all draw together in one place; on the drop they fly into their places and are a huge animal made of stars, which moves with
// the music: a stag, a bird of light, a dragon or a centaur with a bow. When it goes they are fireflies again, and rise, and fade.
//
// (They keep near one place each, slowly; drawing together is seen from outside, never round your head; and the animal stays where it is.)
import * as THREE from 'three/webgpu';
import { exp, length, positionGeometry, smoothstep, vec3 } from 'three/tsl';
import type { Score } from '../../src/score/types';
import { FLOOR, addsLight, many } from './room';
import type { Visit } from './shape';

export const SWARM = 'the fireflies';
const MANY = 640, LINES = 190, GATHERS = 8, STAYS = 15, LEAVES = 3.5, AWAY = 46, BIG = 20;
const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x)), ease = (x: number) => { x = clamp(x); return x * x * (3 - 2 * x); }, r = Math.random;
type P4 = [number, number, number, number]; // x (the way it faces), y up, z towards you, and how thick it is there
interface Animal { name: string; /** Its limbs, as lines through points. */ limbs: P4[][]; /** How it moves: `t` counts bars, and `beat` is 1 on each beat and sinks. */ move(p: THREE.Vector3, t: number, beat: number): void }
const both = (f: (z: number) => P4[][]) => [...f(1), ...f(-1)];

const STAG: Animal = { name: 'a stag', limbs: [
  [[-0.47, 0.08, 0, 0.13], [-0.2, 0.06, 0, 0.17], [0.12, 0.04, 0, 0.16], [0.34, 0.12, 0, 0.15]], [[0.32, 0.16, 0, 0.1], [0.44, 0.34, 0, 0.075], [0.54, 0.52, 0, 0.06]], [[0.54, 0.54, 0, 0.055], [0.67, 0.5, 0, 0.045], [0.8, 0.43, 0, 0.022]], [[-0.47, 0.14, 0, 0.03], [-0.57, 0.06, 0, 0.02]],
  ...both(z => [[[0.52, 0.58, z * 0.04, 0.01], [0.42, 0.78, z * 0.14, 0.01], [0.44, 0.98, z * 0.2, 0.01], [0.6, 1.14, z * 0.2, 0.005]], [[0.47, 0.68, z * 0.09, 0.008], [0.66, 0.76, z * 0.12, 0.004]], [[0.42, 0.82, z * 0.15, 0.008], [0.6, 0.94, z * 0.18, 0.004]], [[0.43, 0.94, z * 0.19, 0.008], [0.28, 1.1, z * 0.22, 0.004]], [[0.5, 0.56, z * 0.05, 0.015], [0.42, 0.6, z * 0.13, 0.008]]]).map(l => l.map(([x, y, z, k]): P4 => [x + z * 0.95, y, z, k])), // (turned a little to you, so that both are seen)
  [[0.3, 0.02, 0.09, 0.06], [0.32, -0.32, 0.09, 0.03], [0.29, -0.66, 0.09, 0.02], [0.34, -0.7, 0.09, 0.015]], [[0.3, 0.02, -0.09, 0.06], [0.52, -0.16, -0.09, 0.03], [0.44, -0.42, -0.09, 0.02]], [[-0.4, 0.04, 0.09, 0.09], [-0.5, -0.28, 0.09, 0.035], [-0.44, -0.66, 0.09, 0.02], [-0.39, -0.7, 0.09, 0.015]], [[-0.4, 0.04, -0.09, 0.09], [-0.36, -0.3, -0.09, 0.035], [-0.5, -0.64, -0.09, 0.02]],
], move(p, t, beat) {
  // It lifts its head as each bar starts, and breathes; the raised hoof paws.
  const up = p.x > 0.3 && p.y > 0.14 ? clamp((p.y - 0.14) / 0.3) : 0, a = up * (0.1 * Math.sin(t * Math.PI) + 0.05 * beat), x = p.x - 0.34, y = p.y - 0.16; p.x = 0.34 + x * Math.cos(a) - y * Math.sin(a); p.y = 0.16 + x * Math.sin(a) + y * Math.cos(a);
  if (!up) p.multiplyScalar(1 + 0.015 * beat); if (p.z < -0.05 && p.y < 0 && p.x > 0.25) p.y += 0.05 * Math.sin(t * Math.PI * 2) * clamp(-p.y * 3);
} };

const BIRD: Animal = { name: 'a bird of light', limbs: [
  [[0, -0.16, 0, 0.06], [0, 0.02, 0.04, 0.1], [0, 0.16, 0.08, 0.07], [0.03, 0.32, 0.14, 0.045], [0.07, 0.4, 0.18, 0.05], [0.18, 0.39, 0.2, 0.01]], [[0.05, 0.44, 0.16, 0.01], [-0.02, 0.56, 0.1, 0.005]], [[0.07, 0.45, 0.16, 0.01], [0.06, 0.6, 0.1, 0.005]],
  ...both(z => { const top: P4[] = [[z * 0.06, 0.1, 0.02, 0.05], [z * 0.3, 0.3, 0, 0.035], [z * 0.62, 0.36, -0.03, 0.025], [z * 0.95, 0.24, -0.06, 0.015], [z * 1.2, 0.04, -0.08, 0.006]]; const at = (u: number): P4 => { const k = Math.min(3, Math.floor(u * 4)), f = u * 4 - k; return top[k].map((a, i) => a + (top[k + 1][i] - a) * f) as P4; };
    return [top, ...[0.12, 0.27, 0.41, 0.55, 0.69, 0.83].map((u, i): P4[] => { const a = at(u), long = 0.3 + 0.16 * Math.sin(u * 3); return [[a[0], a[1], a[2], 0.02], [a[0] + z * (0.02 + 0.07 * i), a[1] - long * 0.6, a[2] - 0.03, 0.015], [a[0] + z * (0.02 + 0.12 * i), a[1] - long, a[2] - 0.05, 0.004]]; }), [[z * 0.02, -0.16, 0, 0.02], [z * 0.1, -0.42, -0.04, 0.015], [z * 0.24, -0.7, -0.06, 0.01], [z * 0.2, -0.9, -0.06, 0.02]]]; }),
  [[0, -0.16, 0, 0.02], [0.02, -0.5, -0.05, 0.015], [-0.02, -0.98, -0.07, 0.025]],
], move(p, t) {
  // A wing beat every half bar: down hard, to be lowest on the beat, and slowly up again. The tail follows.
  const u = ((t * 2) % 1 + 1) % 1, k = u < 0.7 ? -0.5 + 1.1 * ease(u / 0.7) : 0.6 - 1.1 * ease((u - 0.7) / 0.3), far = Math.max(0, Math.abs(p.x) - 0.06); if (p.y > -0.3 || far > 0.3) { p.y += far * k * (0.5 + 0.3 * far); p.x *= 1 - 0.1 * Math.abs(k) * far; }
  p.y -= 0.05 * k; if (p.y < -0.2 && far < 0.3) p.x += 0.07 * (p.y + 0.2) * Math.sin(t * Math.PI + p.y * 4);
} };

const spine = Array.from({ length: 15 }, (_, i): P4 => { const u = i / 14; return [-1.25 + 2.1 * u, 0, 0, 0.015 + 0.11 * Math.sin(Math.min(1, u * 1.25) * 2.2)]; });
const DRAGON: Animal = { name: 'a dragon', limbs: [
  spine, [[0.85, 0.02, 0, 0.07], [0.97, 0.08, 0, 0.085], [1.12, 0.06, 0, 0.05], [1.24, 0.04, 0, 0.035]], [[0.95, 0, 0, 0.03], [1.08, -0.07, 0, 0.02], [1.18, -0.08, 0, 0.015]],
  ...both(z => [[[0.95, 0.14, z * 0.05, 0.012], [0.82, 0.27, z * 0.09, 0.01], [0.68, 0.32, z * 0.12, 0.004]], [[0.84, 0.25, z * 0.09, 0.006], [0.84, 0.36, z * 0.12, 0.003]], [[1.22, 0.05, z * 0.03, 0.005], [1.34, 0.16, z * 0.1, 0.004], [1.3, 0.3, z * 0.16, 0.003], [1.16, 0.36, z * 0.2, 0.002]],
    [[0.45, -0.04, z * 0.06, 0.035], [0.55, -0.2, z * 0.12, 0.02], [0.46, -0.3, z * 0.14, 0.02], [0.56, -0.35, z * 0.14, 0.006]], [[-0.45, -0.04, z * 0.06, 0.035], [-0.36, -0.2, z * 0.12, 0.02], [-0.46, -0.3, z * 0.14, 0.02], [-0.36, -0.35, z * 0.14, 0.006]]]),
  ...[...Array(9)].map((_, i): P4[] => { const x = -0.95 + i * 0.2; return [[x, 0.06, 0, 0.01], [x - 0.07, 0.17, 0, 0.003]]; }), [[-1.25, 0, 0, 0.01], [-1.38, 0.1, 0, 0.01]], [[-1.25, 0, 0, 0.01], [-1.4, -0.03, 0, 0.01]],
], move(p, t) {
  // A wave runs along it, one to a bar, and its head rides on it.
  const k = 1 - 0.45 * clamp((p.x - 0.5) / 0.6), w = p.x * 3.3 - t * Math.PI; p.y += 0.19 * Math.sin(w) * k + 0.14 * clamp(p.x); p.z += 0.2 * Math.cos(w * 0.8) * k; p.x *= 0.92;
} };
// (An archer. What is drawn back with the string is marked by how far forward it is, 0.15 not at all to 0.3 all the way, and the arrow is at 0.45.)
const CENTAUR: Animal = { name: 'a centaur', limbs: [
  [[-0.5, 0.06, 0, 0.13], [-0.22, 0.04, 0, 0.16], [0.1, 0.02, 0, 0.14], [0.32, 0.06, 0, 0.14]], [[0.34, 0.14, 0, 0.1], [0.36, 0.32, 0, 0.075], [0.38, 0.54, 0, 0.1]], [[0.39, 0.62, 0, 0.03], [0.41, 0.72, 0, 0.07], [0.42, 0.82, 0, 0.05]], [[0.36, 0.82, 0, 0.02], [0.28, 0.72, 0, 0.02], [0.24, 0.6, 0, 0.01]],
  [[-0.5, 0.12, 0, 0.03], [-0.66, 0.08, 0, 0.04], [-0.72, -0.14, 0, 0.03], [-0.68, -0.34, 0, 0.01]],
  [[0.28, -0.02, 0.09, 0.06], [0.3, -0.34, 0.09, 0.03], [0.27, -0.68, 0.09, 0.02], [0.33, -0.72, 0.09, 0.015]], [[0.3, 0, -0.09, 0.06], [0.54, -0.14, -0.09, 0.03], [0.48, -0.42, -0.09, 0.02]], [[-0.42, 0, 0.09, 0.09], [-0.53, -0.3, 0.09, 0.035], [-0.47, -0.68, 0.09, 0.02], [-0.41, -0.72, 0.09, 0.015]], [[-0.42, 0, -0.09, 0.09], [-0.38, -0.32, -0.09, 0.035], [-0.52, -0.66, -0.09, 0.02]],
  [[0.42, 0.56, 0.02, 0.035], [0.64, 0.58, 0.1, 0.025], [0.88, 0.62, 0.15, 0.02]], [[0.72, 1.06, 0.15, 0.008], [0.85, 0.88, 0.15, 0.01], [0.9, 0.62, 0.15, 0.01], [0.86, 0.38, 0.15, 0.01], [0.74, 0.18, 0.15, 0.008]],
  [[0.72, 1.06, 0.15, 0.002], [0.72, 0.62, 0.3, 0.002], [0.74, 0.18, 0.15, 0.002]], [[0.36, 0.56, 0.02, 0.035], [0.46, 0.5, 0.225, 0.025], [0.7, 0.62, 0.3, 0.02]], [[0.74, 0.62, 0.45, 0.002], [1.0, 0.63, 0.45, 0.002], [1.14, 0.635, 0.45, 0.012]],
], move(p, t, beat) {
  // It draws for two bars and lets go as the next one starts; the arrow is gone over the horizon, and there is another on the string.
  const u = ((t / 2) % 1 + 1) % 1, pull = u < 0.2 ? 0 : 0.27 * ease((u - 0.2) / 0.55), hand = clamp((p.z - 0.15) / 0.15), arrow = p.z > 0.4;
  if (p.y > 0.15 && p.x > 0.15) { p.x -= pull * hand; if (arrow && u < 0.16) { p.x += u * 32; p.y += u * 7; } if (p.z > 0) p.z *= 0.4; }
  else { p.multiplyScalar(1 + 0.012 * beat); if (p.z < -0.05 && p.y < 0 && p.x > 0.25) p.y += 0.05 * Math.sin(t * Math.PI * 2) * clamp(-p.y * 3); if (p.x < -0.55) p.x += 0.06 * Math.sin(t * Math.PI + p.y * 5) * clamp(-p.x * 4 - 2); }
} };
const ANIMALS = [STAG, BIRD, DRAGON, CENTAUR];

interface Fly { /** Where it lives. */ home: THREE.Vector3; from: THREE.Vector3; own: number; speed: number; born: number; lit: number; /** Its place on the animal. */ spot: THREE.Vector3; joint: boolean }

export class Fireflies {
  readonly group = new THREE.Group(); say: (x: string) => void = () => {};
  private dots: THREE.InstancedMesh; private ties: THREE.InstancedMesh; private flies: Fly[]; private pairs: [THREE.Vector3, THREE.Vector3, number][] = [];
  private v: Visit | null = null; private animal = ANIMALS[0]; private turn = Math.floor(r() * 4); private at = new THREE.Vector3(0, 8, -AWAY); private q = new THREE.Quaternion(); private there = 0; private ptr = 0; private last = -9; private count = 0; private kick = -9; private way = 1;
  private m = new THREE.Matrix4(); private p = new THREE.Vector3(); private a = new THREE.Vector3(); private b = new THREE.Vector3(); private o = new THREE.Quaternion(); private s = new THREE.Vector3(); private c = new THREE.Color(); private z = new THREE.Vector3(0, 0, 1); private x = new THREE.Vector3(); private y = new THREE.Vector3();
  constructor() {
    const dot = addsLight(new THREE.MeshBasicNodeMaterial()), d: any = length(positionGeometry.xy); dot.colorNode = vec3(1).mul(exp(d.mul(d).mul(-60)).mul(3).add(exp(d.mul(-5)).mul(0.35))).mul(smoothstep(1, 0.6, d));
    const tie = addsLight(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide })), e: any = (positionGeometry as any).y.mul(2); tie.colorNode = vec3(1).mul(exp(e.mul(e).mul(-9)));
    this.dots = many(new THREE.CircleGeometry(1, 10), dot, MANY); this.ties = many(new THREE.PlaneGeometry(1, 1), tie, LINES); this.group.add(this.ties, this.dots); this.group.visible = false;
    this.flies = Array.from({ length: MANY }, () => ({ home: new THREE.Vector3(), from: new THREE.Vector3(), own: r(), speed: 0.5 + r(), born: 1e9, lit: -9, spot: new THREE.Vector3(), joint: false }));
  }
  get meshes() { return [this.dots, this.ties]; }
  get showing() { return this.group.visible ? this.v && this.last >= this.v.hit ? this.animal.name.toUpperCase() : 'fireflies gathering' : ''; }
  /** Is the animal here, or about to be? Then nothing else big should stand there. */
  holds(s: number) { return !!this.v && s > this.v.hit - 1 && s < Math.min(this.v.to, this.v.hit + STAYS) + 1; }
  clear() { this.v = null; this.count = 0; this.there = 0; this.group.visible = false; for (const f of this.flies) f.born = 1e9; }

  /** One more, somewhere about you: not too near, and above the ground. */
  private add(s: number, yaw: number) {
    if (this.count >= MANY) return; const f = this.flies[this.count++], a = yaw + (r() - 0.5) * (this.count % 3 ? 2.2 : Math.PI * 2), d = 3 * Math.pow(6, r());
    f.home.set(Math.sin(a) * d, FLOOR + 0.4 + r() * (1.2 + d * 0.45), -Math.cos(a) * d); f.born = s + r() * 1.5; f.lit = -9;
  }
  /** Where the animal is to stand, and who is which star. */
  private choose(yaw: number) {
    this.animal = (process.env.ANIMAL ? ANIMALS.find(a => a.name.includes(process.env.ANIMAL!)) : null) ?? ANIMALS[this.turn++ % ANIMALS.length]; this.way = r() < 0.5 ? -1 : 1; const w = yaw + (r() < 0.5 ? -1 : 1) * 0.12, up = this.animal === STAG || this.animal === CENTAUR ? 0.4 : 0.5; this.at.set(Math.sin(w) * Math.cos(up), Math.sin(up), -Math.cos(w) * Math.cos(up)).multiplyScalar(AWAY); this.q.setFromEuler(new THREE.Euler(up * 0.6, -w + this.way * 0.2, 0, 'YXZ'));
    const L = this.animal.limbs, bits: { a: P4; b: P4; k: number }[] = []; this.pairs = [];
    for (const l of L) for (let i = 1; i < l.length; i++) { const a = l[i - 1], b = l[i]; bits.push({ a, b, k: Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) * (0.6 + 9 * (a[3] + b[3])) + 0.02 }); if (this.pairs.length < LINES) this.pairs.push([new THREE.Vector3(a[0], a[1], a[2]), new THREE.Vector3(b[0], b[1], b[2]), r()]); }
    // First a bright star at every joint, then the rest shared out along the limbs, on their skin.
    const all = bits.reduce((n, x) => n + x.k, 0); let i = 0; for (const l of L) for (const p of l) if (i < MANY) { const f = this.flies[i++]; f.spot.set(p[0], p[1], p[2]); f.joint = true; }
    for (let n = i, left = MANY - i; i < MANY; i++) { let w = ((i - n + r()) / left) * all, j = 0; while (j < bits.length - 1 && w > bits[j].k) w -= bits[j++].k; const { a, b } = bits[j], u = r(), t = r() * Math.PI * 2, thick = (a[3] + (b[3] - a[3]) * u), dx = b[0] - a[0], dy = b[1] - a[1], n2 = Math.hypot(dx, dy) || 1, f = this.flies[i]; f.joint = false; f.spot.set(a[0] + dx * u - (dy / n2) * Math.cos(t) * thick, a[1] + dy * u + (dx / n2) * Math.cos(t) * thick, a[2] + (b[2] - a[2]) * u + Math.sin(t) * thick); }
    this.say(`The fireflies gather for ${this.animal.name}`);
  }
  private stand(p: THREE.Vector3, t: number, beat: number, o: THREE.Vector3) { o.copy(p); this.animal.move(o, t, beat); o.x *= this.way; return o.multiplyScalar(BIG).applyQuaternion(this.q).add(this.at); }

  /** `v`: the big one that is on, if any. `since`: when they first come in this song. `here`: whether anything of the kind belongs here now. */
  update(v: Visit | null, since: number, s: number, dt: number, score: Score, look: { yaw: number; pitch: number }, hue: number, light: number, here: boolean, warming: boolean) {
    const ev = score.events; if (s < this.last - 0.05 || s > this.last + 1) { this.clear(); this.ptr = 0; while (this.ptr < ev.length && ev[this.ptr].t <= s) this.ptr++; for (const p of score.phrases) if (p.t >= since && p.t < s) for (let i = 0; i < 7; i++) this.add(s - 2, look.yaw); }
    const was = this.last; this.last = s; if (warming) { this.group.visible = true; return; }
    if (dt > 0 && s >= since) { if (was < since) for (let i = 0; i < 9; i++) this.add(s, look.yaw); for (const p of score.phrases) if (p.t > was && p.t <= s && p.t > since + 1 && !this.v && this.count < 170) for (let i = 0; i < 8; i++) this.add(s, look.yaw); }
    while (this.ptr < ev.length && ev[this.ptr].t <= s) { const e = ev[this.ptr++]; if (e.kind === 'kick') this.kick = e.t; else if (e.kind === 'hat' || (e.kind === 'note' && e.stem !== 'bass')) for (let i = 0; i < (this.v ? 9 : 2); i++) if (this.count) this.flies[Math.floor(r() * this.count)].lit = e.t; }
    if (v && v.hit !== this.v?.hit && s < v.hit) { this.v = v; this.choose(look.yaw); }
    const a = this.v, over = a ? Math.min(a.to, a.hit + STAYS) : Infinity; if (a && s > over + LEAVES) { this.clear(); return; }
    if (a && s > a.hit - GATHERS && s < a.hit) { const want = Math.round(MANY * ease((s - a.hit + GATHERS) / (GATHERS - 1.5))); while (this.count < want) this.add(s - 1, look.yaw); }
    if (a && s >= a.hit) while (this.count < MANY) this.add(s - 3, look.yaw);
    this.there += ((here || (a && s > a.hit - GATHERS) ? 1 : 0) - this.there) * (1 - Math.exp(-dt / 0.6)); this.group.visible = this.count > 0 && this.there > 0.01; if (!this.group.visible) return;

    // Time by the song's bars, for the animal; a beat that sinks; and how far they are drawn together, in place, and gone again.
    let lo = 0, hi = score.beats.length; while (lo < hi) { const k = (lo + hi) >> 1; if (score.beats[k].t <= s) lo = k + 1; else hi = k; } const B = score.beats, b0 = B[lo - 1], b1 = B[lo], f0 = b0 && b1 ? (s - b0.t) / (b1.t - b0.t) : 0, bars = (b0 ? b0.bar + (b0.beat - 1 + f0) / 4 : s / 2), beat = b0 ? Math.exp(-(s - b0.t) / 0.18) : 0;
    const near = a ? ease((s - a.hit + GATHERS) / (GATHERS - 1)) : 0, gone = a ? clamp((s - over) / LEAVES) : 0, mid = this.y.copy(this.at).multiplyScalar(0.42), shown = a && s > a.hit - 0.5 ? 1 - ease(gone * 1.6) : 0, thump = Math.exp(-Math.max(0, s - this.kick) / 0.15);
    for (let i = 0; i < MANY; i++) {
      const f = this.flies[i], age = s - f.born; if (i >= this.count || age < 0) { this.dots.setMatrixAt(i, this.m.makeScale(0, 0, 0)); continue; }
      const w = s * 0.35 * f.speed, n = f.own * 50, P = this.p.copy(f.home); P.x += Math.sin(w + n) * 0.7 + Math.sin(w * 2.3 + n * 2) * 0.2; P.y += Math.sin(w * 1.3 + n * 3) * 0.35; P.z += Math.cos(w * 0.9 + n * 1.7) * 0.7; P.y = Math.max(FLOOR + 0.15, P.y);
      if (near > 0) { // (A loose ball that tightens and turns, out in front.)
        const t = near * near * (0.6 + 0.4 * f.own) + 0.4 * near ** 6 * (1 - f.own), h = n * 7.7 + s * (0.5 + near * 1.6), y = ((f.own * 97.3) % 1) * 2 - 1, q = Math.sqrt(1 - y * y), R = (5.2 - 2.9 * near) * (0.45 + 0.55 * ((f.own * 31.7) % 1)); P.lerp(this.a.set(Math.cos(h) * q * R, y * R, Math.sin(h) * q * R).add(mid), clamp(t)); }
      const go = a ? ease((s - a.hit + 0.28 - 0.1 * f.own) / 0.28 + 0.0001) : 0; // (all home as the drop lands)
      if (go > 0) { P.lerp(this.stand(f.spot, bars, beat, this.b), go); if (gone > 0) { P.y += gone * gone * (4 + 10 * f.own); P.x += Math.sin(n + gone * 3) * gone * 3; } }
      const lit = Math.exp(-Math.max(0, s - f.lit) / 0.3), far = P.length(), blink = 0.5 + 0.5 * Math.sin(s * (0.8 + f.speed) + n), k = ease(age / 0.8) * (1 - ease(gone * 1.2 - 0.2 * f.own)) * this.there, star = go * (f.joint ? 1 : 0);
      const size = (0.055 + far * 0.0085) * (1 + 0.7 * lit + 1.0 * star * (1 + 0.5 * thump)) * (go > 0 ? 1 + 0.25 * thump : 1); this.o.setFromUnitVectors(this.z, this.x.copy(P).negate().normalize()); this.dots.setMatrixAt(i, this.m.compose(P, this.o, this.s.setScalar(size * k)));
      const gold = 0.13 + 0.05 * f.own; this.c.setHSL(go > 0 ? gold + (hue + 0.12 * f.own - gold) * go * (f.joint ? 0.25 : 0.75) : gold, 0.85 - 0.45 * star, 0.55 + 0.2 * star).multiplyScalar(((0.18 + 1.0 * blink * blink * (1 - go) + 1.25 * go + 1.5 * lit + 1.2 * star) * (1 + 1.2 * (a ? Math.exp(-Math.max(0, s - a.hit) / 0.5) * go : 0))) * k * light); this.dots.setColorAt(i, this.c);
    }
    // The lines between its stars, drawn in just after the drop, as on a map of the sky.
    for (let i = 0; i < LINES; i++) {
      const x = this.pairs[i], on = x && a ? shown * ease((s - a.hit - 0.05 - x[2] * 0.5) / 0.35) : 0; if (!x || on < 0.01) { this.ties.setMatrixAt(i, this.m.makeScale(0, 0, 0)); continue; }
      this.stand(x[0], bars, beat, this.a); this.stand(x[1], bars, beat, this.b); const long = this.a.distanceTo(this.b) * on, dir = this.x.copy(this.b).sub(this.a).normalize(); this.p.copy(this.a).addScaledVector(dir, long / 2);
      const up = this.s.crossVectors(this.p, dir).normalize(), face = this.b.crossVectors(dir, up); this.m.makeBasis(this.x.multiplyScalar(long), up.multiplyScalar(0.22), face).setPosition(this.p); this.ties.setMatrixAt(i, this.m); this.ties.setColorAt(i, this.c.setHSL(hue + 0.05, 0.6, 0.6).multiplyScalar((0.6 + 0.6 * beat) * on * light * this.there));
    }
    for (const x of this.meshes) { x.instanceMatrix.needsUpdate = true; x.instanceColor!.needsUpdate = true; }
  }
}
