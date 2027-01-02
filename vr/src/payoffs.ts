// Effects that are set up and then pay off. A small version comes back a few times in a song, a little different each time, and
// then, on a drop, the big one. When each comes is planned with the rest of the song (shape.ts: `families` and `visits`); this is
// what they do.
//
//   the rain    drops land on the glass of your headset (visor.ts), a few at first, on the hats. Then a real shower, and a low sun
//               comes up behind it. From the drop on, the next time you look at the sun its light breaks in every drop and a huge
//               rainbow stands round it. If you never look, it opens all the same a few bars later, and it is so wide that
//               its near side comes into view
//   the sky     cracks on the kicks, loses a piece with the next place behind it, and on the drop breaks altogether (crack.ts)
//   the flies   a few more with every phrase, and on the drop they are a huge animal made of stars (fireflies.ts)
//   the atom    a heart of balls with lights running round it, a heavier one each time it comes back, until the last: too big to
//               hold together, it shakes, and on the drop it splits, and there is the cloud (blast.ts)
//
// What keeps them comfortable: the drops are stuck to the glass and only a few run, each on its own; the sun and the rainbow belong
// to the world and stay where they are when you turn; and the rainbow is drawn in along its own curve, never growing out at you.
import * as THREE from 'three/webgpu';
import { exp, length, positionGeometry, smoothstep, uniform, vec3 } from 'three/tsl';
import type { Score } from '../../src/score/types';
import { CRACK, Crack } from './crack';
import { Fireflies, SWARM } from './fireflies';
import { addsLight, many, solid } from './room';
import type { Shape, Visit } from './shape';
import { HALF, type Drop } from './visor';

export const RAIN = 'the rain', ATOM = 'the blast';
const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x)), ease = (x: number) => { x = clamp(x); return x * x * (3 - 2 * x); };
const toward = (yaw: number, pitch: number, o = new THREE.Vector3()) => o.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
const r = Math.random;
interface Seen { yaw: number; pitch: number; raw: { yaw: number; pitch: number } | null; eye: { w: number } | null }

/** How long the rainbow stands, how long it waits to be looked at, and how near the sun counts as looking at it (radians; wider when only the head is known). */
const STANDS = 17, WAITS = 16, NEAR = 0.28, NEARISH = 0.36;
const FULL = 130;

export class Rain {
  drops: Drop[] = [];
  /** For glass.ts. How much water shows (0..1), how strongly it breaks the light into colours, how much of the rainbow there is and how far round it has been drawn, and how dull the day is. */
  amount = 0; colours = 0; bow = 0; drawn = 0; dull = 0;
  /** Which way the sun is, and how loud each of the rainbow's seven bands is (the low notes are red). */
  readonly sun = new THREE.Vector3(0, 0.4, -0.9); readonly bands = new Float32Array(7);
  /** The sun itself, for the scene that is drawn once behind both eyes. */
  readonly light: THREE.Mesh; private shine = uniform(0); private up = 0;
  say: (x: string) => void = () => {};
  private v: Visit | null = null; private paid = Infinity; private seen = 0; private ptr = 0; private last = -9; private runs = new Map<Drop, { left: number; speed: number; trail: number; gap: number }>(); private g = new THREE.Vector3();

  constructor() {
    const m = addsLight(new THREE.MeshBasicNodeMaterial()), d: any = length(positionGeometry.xy);
    m.colorNode = vec3(1, 0.86, 0.62).mul(smoothstep(0.1, 0.085, d).mul(3.2)).add(vec3(1, 0.72, 0.42).mul(exp(d.mul(-7)).mul(0.9).add(exp(d.mul(-2.6)).mul(0.22)))).mul(smoothstep(1, 0.55, d)).mul(this.shine);
    this.light = new THREE.Mesh(new THREE.CircleGeometry(1, 48), m); this.light.scale.setScalar(150); this.light.frustumCulled = false; this.light.renderOrder = 30; this.light.visible = false;
  }
  get showing() { return this.amount > 0.02 || this.bow > 0.01; }
  clear() { this.drops = []; this.runs.clear(); this.v = null; this.paid = Infinity; this.amount = this.colours = this.bow = this.drawn = this.dull = this.up = this.shine.value = 0; this.light.visible = false; }

  /** `v`: the visit that is on, if any. `allowed`: false where there should be no rain at all. `lamp`: which way this place's own sun is, if it has one. */
  update(v: Visit | null, s: number, dt: number, score: Score, look: Seen, allowed: boolean, lamp: THREE.Vector3 | null, high: number, warming: boolean) {
    if (warming) { this.light.visible = true; this.place(new THREE.Vector3(0, 0.4, -0.9)); this.shine.value = 0.3; return; }
    if (s < this.last - 0.05 || s > this.last + 1) { this.clear(); this.ptr = 0; while (this.ptr < score.events.length && score.events[this.ptr].t <= s) this.ptr++; }
    this.last = s;
    if (v && v !== this.v && v.hit !== this.v?.hit) this.begin(v, s, look, lamp, high);
    const at = this.v, big = !!at?.big, over = !at || !allowed || s > (this.paid < Infinity ? this.paid + STANDS : big ? at.hit + WAITS + 6 : at.to);
    const build = at ? (big ? clamp((s - at.from) / Math.max(1, at.hit - at.from)) : 0.16 * clamp((s - at.from) / 3)) : 0;
    this.gravity(look); this.fall(s, dt, score, over ? 0 : this.paid < Infinity ? 0 : big ? build : 0.16);

    // Looking at the sun?
    const g = look.raw ?? look, near = this.g.copy(toward(g.yaw, g.pitch)).angleTo(this.sun), close = look.raw ? NEAR : NEARISH;
    this.seen = near < close ? this.seen + dt : Math.max(0, this.seen - dt * 2);
    if (big && at && allowed && this.paid === Infinity && s < at.hit + WAITS + 4) {
      const beat = (x: number, on: (b: any) => boolean) => score.beats.find(b => b.t >= x && on(b))?.t ?? x;
      // (Already looking as the drop comes: then it lands on the drop.)
      if (s > at.hit - 0.15 && s < at.hit && this.seen > 0.2) { this.paid = at.hit; this.say('Rainbow: you were looking, on the drop'); }
      else if (s >= at.hit && this.seen > 0.2) { this.paid = beat(s + 0.04, () => true); this.say(`Rainbow: you looked, ${(s - at.hit).toFixed(1)} s after the drop`); }
      else if (s > at.hit + WAITS - 2.5) { this.paid = beat(s, b => b.downbeat); this.say('Rainbow: nobody looked, so it opens by itself'); }
    }
    const since = s - this.paid, leaving = over ? 0 : ease((this.paid + STANDS - s) / 5), shown = since >= 0 ? leaving : 0;
    const to = (x: number, want: number, t: number) => x + (want - x) * (1 - Math.exp(-dt / t));
    this.amount = to(this.amount, over ? 0 : 1, over ? 0.7 : 0.15); if (over && this.amount < 0.01) { this.drops = []; this.runs.clear(); this.amount = 0; if (this.bow < 0.01) { this.v = null; this.paid = Infinity; } }
    // (A hint of it beforehand: the nearer you look to the sun, the more the drops colour.)
    this.colours = to(this.colours, since >= 0 ? 1.15 * shown : (0.03 + 0.4 * build * build * clamp(1.5 - near / 0.5)) * (over ? 0 : 1), since >= 0 && since < 1 ? 0.05 : 0.4);
    this.bow = to(this.bow, shown, since < 1 ? 0.07 : 0.3); this.drawn = since >= 0 ? 1 - Math.exp(-since / 0.75) : 0;
    this.dull = to(this.dull, since >= 0 || over ? 0 : big ? 0.3 * build : 0, since >= 0 ? 0.25 : 1.2);
    // The sun comes up through the shower; while it waits to be noticed, it swells a little with each bar.
    this.up = to(this.up, over || !big ? 0 : since >= 0 ? 1.1 * leaving : 0.12 + 0.75 * build * build, since >= 0 ? 0.15 : 0.9);
    const down = score.beats.length && at && s > at.hit && since < 0 ? 0.35 * Math.exp(-Math.max(0, s - (score.beats.reduce((a, b) => (b.downbeat && b.t <= s ? b.t : a), at!.hit))) / 0.5) : 0;
    this.shine.value = this.up * (1 + down); this.light.visible = this.shine.value > 0.005;
    for (let i = 0; i < 7; i++) this.bands[i] *= Math.exp(-dt / 0.45);
  }

  private begin(v: Visit, s: number, look: Seen, lamp: THREE.Vector3 | null, high: number) {
    this.v = v; this.paid = Infinity; this.seen = 0; if (!v.big) return;
    // To one side of where you look now, and not so low that the ground hides its light.
    const side = r() < 0.5 ? -1 : 1, yaw = look.yaw + side * (0.8 + r() * 0.2);
    this.place(lamp ? lamp.clone().normalize() : toward(yaw, high)); this.say(`Rain from ${s.toFixed(0)} s, and the sun ${lamp ? 'where this place has it' : side < 0 ? 'to the left' : 'to the right'}`);
  }
  private place(d: THREE.Vector3) { this.sun.copy(d); this.light.position.copy(d).multiplyScalar(340); this.light.lookAt(0, 0, 0); }
  /** Which way is down on the glass, with your head tipped. */
  private gravity(look: Seen & { roll?: number }) { this.down.set(-Math.sin(look.roll ?? 0), -Math.cos(look.roll ?? 0)); }
  private down = new THREE.Vector2(0, -1);

  /** One more on the glass. Small ones mostly, and fewer and smaller in the middle, where you look. */
  private land(most = 0.06) {
    for (let k = 0; k < 8; k++) {
      const a = r() * Math.PI * 2, q = Math.sqrt(r()) * 1.25, x = Math.cos(a) * q, y = Math.sin(a) * q * 0.92; if (q < 0.34 && r() < 0.75) continue;
      const size = Math.min(q < 0.34 ? 0.016 : most, 0.009 + 0.055 * r() ** 2.2);
      if (this.drops.some(d => Math.hypot(d.x - x, d.y - y) < (d.r + size) * 0.95)) continue;
      this.drops.push({ x, y, r: size, a: 0, long: 0.06 + r() * 0.12, own: r() }); return;
    }
  }
  private fall(s: number, dt: number, score: Score, much: number) {
    const ev = score.events, want = FULL * much;
    while (this.ptr < ev.length && ev[this.ptr].t <= s) {
      const e = ev[this.ptr++]; if (s - e.t > 0.2) continue;
      if (e.kind === 'note' && e.pitch !== null) { const i = Math.round(clamp((e.pitch - 40) / 44) * 6); this.bands[i] = Math.max(this.bands[i], 0.5 + 0.5 * e.vel); }
      if (!much) continue;
      if (e.kind === 'hat' || e.kind === 'snare' || (e.kind === 'note' && e.stem !== 'bass')) { const n = this.drops.length < want ? 1 + Math.round(much * 2) : 0; for (let i = 0; i < n; i++) this.land(); }
      // (A kick shakes one loose.)
      if (e.kind === 'kick' && this.runs.size < 3) { const d = this.drops.filter(d => d.r > 0.026 && !this.runs.has(d)).sort((a, b) => b.r - a.r)[0]; if (d && r() < 0.6) this.runs.set(d, { left: 0.25 + r() * 0.5, speed: 0.15 + r() * 0.2, trail: 0, gap: 0.05 }); }
    }
    // (A song with few hats still gets its shower.)
    if (this.drops.length < want * 0.9 && r() < dt * 9 * (0.3 + much)) this.land();
    // (The beads a runner leaves dry up in a few seconds.)
    for (let i = this.drops.length - 1; i >= 0; i--) { const d = this.drops[i]; if (d.r < 0.0085) { d.r -= dt * 0.0016; if (d.r < 0.002) { this.drops.splice(i, 1); continue; } } d.a = Math.min(1, d.a + dt / 0.06); }
    for (const [d, x] of this.runs) {
      // It goes in fits and starts, takes in what it meets, and leaves beads behind it.
      const step = Math.min(x.left, dt * x.speed * (0.35 + 1.3 * Math.max(0, Math.sin(s * 5 + d.own * 40)))); const way = Math.sin(d.y * 23 + d.own * 50) * 0.35; d.x += (this.down.x - this.down.y * way) * step; d.y += (this.down.y + this.down.x * way) * step; x.left -= step; x.trail += step; d.long += ((x.left > 0.01 ? 0.9 : 0.12) - d.long) * (1 - Math.exp(-dt / 0.2));
      for (let i = this.drops.length - 1; i >= 0; i--) { const o = this.drops[i]; if (o !== d && !this.runs.has(o) && o.a > 0.9 && Math.hypot(o.x - d.x, o.y - d.y) < d.r + o.r * 0.5 && (o.x - d.x) * this.down.x + (o.y - d.y) * this.down.y > -d.r * 0.3) { d.r = Math.min(0.055, Math.sqrt(d.r * d.r + o.r * o.r * 0.5)); this.drops.splice(i, 1); } }
      if (x.trail > x.gap) { x.trail = 0; x.gap = 0.03 + r() * 0.11; d.r *= 0.97; this.drops.push({ x: d.x - this.down.x * d.r * 2.4, y: d.y - this.down.y * d.r * 2.4 + (r() - 0.5) * 0.01, r: 0.0035 + r() * 0.0049, a: 0.3, long: 0.2, own: r() }); }
      if (x.left <= 0.001 || Math.abs(d.y) > HALF) this.runs.delete(d);
    }
  }
}

/** Helium, carbon, iron, uranium: how many balls in the heart of each, how many lights go round, and how big it stands. */
const KINDS = [{ balls: 4, lights: 2, size: 2.3 }, { balls: 12, lights: 6, size: 3.2 }, { balls: 34, lights: 12, size: 4.3 }, { balls: 92, lights: 18, size: 8 }], MOST = 92, TAIL = 12, LIGHTS = 18, WINDS = 6;

export class Atom {
  readonly group = new THREE.Group();
  /** Which way the last one stood, and so where the cloud belongs. */ yaw: number | null = null;
  private balls = many(new THREE.IcosahedronGeometry(1, 3), solid(), MOST); private lights: THREE.InstancedMesh;
  private at = new THREE.Vector3(); private v: Visit | null = null; private kind = 0; private ptr = 0; private last = -9; private kick = 0; private lit = new Float32Array(LIGHTS); private note = 0;
  private m = new THREE.Matrix4(); private p = new THREE.Vector3(); private e = new THREE.Euler(); private q = new THREE.Quaternion(); private one = new THREE.Vector3(); private c = new THREE.Color();
  constructor() {
    const glow = addsLight(new THREE.MeshBasicNodeMaterial()); glow.colorNode = vec3(2.6);
    this.lights = many(new THREE.IcosahedronGeometry(1, 1), glow, LIGHTS * TAIL); this.group.add(this.balls, this.lights); this.group.visible = false;
  }
  get meshes() { return [this.balls, this.lights]; }
  get showing() { return this.group.visible; }

  update(v: Visit | null, s: number, score: Score, look: { yaw: number; pitch: number }, hue: number, light: number, warming: boolean) {
    if (s < this.last - 0.05 || s > this.last + 1) { this.v = null; this.yaw = null; this.ptr = 0; while (this.ptr < score.events.length && score.events[this.ptr].t <= s) this.ptr++; }
    this.last = s;
    if (v && v.hit !== this.v?.hit) {
      this.v = v; this.kind = v.big ? 3 : Math.min(2, v.step - 1);
      const yaw = look.yaw + (v.big ? 0 : (r() < 0.5 ? -1 : 1) * (0.3 + r() * 0.25)), d = v.big ? 40 : 11 + this.kind * 4; if (v.big) this.yaw = yaw;
      toward(yaw, v.big ? 0.2 : 0.16 + r() * 0.12, this.at).multiplyScalar(d);
    }
    const a = this.v, to = a ? (a.big ? a.hit : a.to) : 0, on = warming ? 1 : a && v ? ease((s - a.from) / (a.big ? 1.6 : 0.8)) * (a.big ? (s < a.hit ? 1 : 0) : ease((to - s) / 0.9)) : 0;
    const ev = score.events; while (this.ptr < ev.length && ev[this.ptr].t <= s) { const e = ev[this.ptr++]; if (e.kind === 'kick') this.kick = e.t; if (e.kind === 'note' && e.stem !== 'bass') this.lit[this.note++ % KINDS[this.kind].lights] = e.t; }
    this.group.visible = on > 0.001; if (!this.group.visible) return;
    const K = KINDS[warming ? 3 : this.kind], R = K.size * ease(on), thump = Math.exp(-Math.max(0, s - this.kick) / 0.16), u = a?.big ? clamp(1 - (a.hit - s) / WINDS) : 0;
    // The heart: packed like oranges, turning, and thrown a little apart by each kick. The heavy one trembles, draws out to two lobes, and lets go on the drop.
    const ball = R * 0.62 / Math.cbrt(K.balls), turn = s * (0.5 + 1.6 * u * u); this.e.set(turn * 0.43, turn, 0); this.q.setFromEuler(this.e);
    for (let i = 0; i < MOST; i++) {
      if (i >= K.balls) { this.balls.setMatrixAt(i, this.m.makeScale(0, 0, 0)); continue; }
      const k = i + 0.5, y = 1 - (2 * ((k * 0.618034) % 1)), w = i * 2.39996, rr = Math.sqrt(1 - y * y), out = R * 0.55 * Math.cbrt(k / K.balls) * (1 + 0.14 * thump);
      this.p.set(Math.cos(w) * rr, y, Math.sin(w) * rr).multiplyScalar(out); const part = ease((u - 0.45) / 0.55); this.p.x += Math.sign(this.p.x) * part * R * 0.42; this.p.y *= 1 - 0.18 * part;
      this.p.applyQuaternion(this.q); const shake = u * u * ball * 0.5; this.p.x += Math.sin(s * 31 + i * 7.1) * shake; this.p.y += Math.sin(s * 37 + i * 3.7) * shake;
      this.balls.setMatrixAt(i, this.m.compose(this.p.add(this.at), this.q, this.one.setScalar(ball * (1 + 0.1 * thump))));
      const warm = i % 2 === 0; this.balls.setColorAt(i, this.c.setHSL(warm ? 0.04 + 0.05 * u : hue + 0.5, warm ? 0.9 : 0.55, 0.5).multiplyScalar((0.75 + 0.5 * thump + 1.6 * u * u * u) * light * on));
    }
    for (let j = 0; j < LIGHTS; j++) for (let t = 0; t < TAIL; t++) {
      const i = j * TAIL + t; if (j >= K.lights) { this.lights.setMatrixAt(i, this.m.makeScale(0, 0, 0)); continue; }
      const ring = j % 3, far = R * (1.0 + 0.3 * Math.floor(j / 6)), th = s * (1.7 - 0.25 * Math.floor(j / 6)) * (1 + u) + (j / K.lights) * Math.PI * 2 - t * 0.06, tilt = (ring * Math.PI) / 3 + this.kind * 0.5;
      this.p.set(Math.cos(th) * far, Math.sin(th) * far * 0.28, Math.sin(th) * far * 0.96); const c = Math.cos(tilt), n = Math.sin(tilt), x = this.p.x * c - this.p.y * n; this.p.y = this.p.x * n + this.p.y * c; this.p.x = x;
      const lit = Math.exp(-Math.max(0, s - this.lit[j]) / 0.35), k = 1 - t / TAIL; this.lights.setMatrixAt(i, this.m.compose(this.p.add(this.at), this.q.identity(), this.one.setScalar(R * (a?.big ? 0.035 : 0.06) * k * (1 + lit)))); this.q.setFromEuler(this.e);
      this.lights.setColorAt(i, this.c.setHSL(hue + ring * 0.12, 0.8, 0.6).multiplyScalar(k * k * (0.7 + 1.6 * lit) * light * on));
    }
    for (const x of this.meshes) { x.instanceMatrix.needsUpdate = true; x.instanceColor!.needsUpdate = true; }
  }
}

/** All of them, for calm.ts. */
export class Payoffs {
  readonly rain = new Rain(); readonly atom = new Atom(); readonly crack = new Crack(); readonly flies = new Fireflies();
  /** Start the rain, or the atom, by hand at the next update (for trying them out). */ ask: 'rain' | 'crack' | 'flies' | null = process.env.PAY === 'rain' ? 'rain' : null; private byHand: Visit | null = null;
  get showing() { return [...(this.rain.bow > 0.05 ? ['RAINBOW'] : this.rain.showing ? ['rain'] : []), ...(this.atom.showing ? ['the atom'] : []), ...(this.crack.showing ? ['the cracked sky'] : []), ...(this.flies.showing ? [this.flies.showing] : [])]; }
  reset() { this.rain.clear(); this.crack.clear(); this.flies.clear(); this.byHand = null; }

  update(x: { s: number; dt: number; score: Score; shape: Shape; look: Seen; hue: number; light: number; show: boolean; running: boolean; dry: boolean; lamp: THREE.Vector3 | null; /** How high a sun has to be to be seen here. */ high: number; warming: boolean; /** Nothing in front, or another scene has it: none of this. */ empty: boolean; /** How much floor there is, and a fit place to break through to if the song has none of its own ready. */ floor: number; other: () => { place: number; back: string } }) {
    const { s, dt, score, shape } = x;
    if (this.ask === 'rain' && x.running && s > 0) { const hit = score.beats.find(b => b.downbeat && b.t > s + 13)?.t ?? s + 14; this.byHand = { name: RAIN, step: 1, of: 0, hit, from: s, to: hit + 40, big: true }; this.ask = null; this.rain.clear(); }
    if (this.ask === 'crack' && x.running && s > 0) { const hit = score.beats.find(b => b.downbeat && b.t > s + 12)?.t ?? s + 13; this.byHand = { name: CRACK, step: 1, of: 0, hit, from: s, to: hit + 8, big: true }; this.ask = null; this.crack.clear(); }
    if (this.ask === 'flies' && x.running && s > 0) { const hit = score.beats.find(b => b.downbeat && b.t > s + 9)?.t ?? s + 10; this.byHand = { name: SWARM, step: 1, of: 0, hit, from: s, to: hit + 20, big: true }; this.ask = null; this.flies.clear(); }
    if (this.byHand && (s > this.byHand.to || s < this.byHand.from - 1)) this.byHand = null;
    const now = (name: string) => shape.visits.find(v => v.name === name && s >= v.from && s < v.to) ?? null;
    const by = this.byHand?.name === RAIN ? this.byHand : null;
    const broken = x.show && x.running ? (this.byHand?.name === CRACK ? this.byHand : now(CRACK)) : null; this.crack.update(broken, s, x.running ? dt : 0, score, x.look, x.hue, x.floor, x.warming);
    // (What is behind it is the next part's own place. Started by hand, it is another one that would do.)
    if (broken?.big && s < broken.hit) { const a = shape.acts.find(a => Math.abs(a.a - broken.hit) < 0.5); if (a) this.crack.next = { place: a.place, back: a.back }; else this.crack.next ??= x.other(); }
    // (They are about from their first small visit to their last big one, and not only while one is on.)
    const mine = shape.visits.filter(v => v.name === SWARM), held = this.byHand?.name === SWARM ? this.byHand : null, swarm = held ?? now(SWARM), since = held?.from ?? mine[0]?.from ?? Infinity, until = held?.to ?? mine.filter(v => v.big).pop()?.hit ?? -1;
    this.flies.update(x.show && x.running && swarm?.big ? swarm : null, s < until ? since : Infinity, s, x.running ? dt : 0, score, x.look, x.hue, x.light, x.show && !x.empty, x.warming);
    this.rain.update(x.show && x.running ? by ?? now(RAIN) : null, s, x.running ? dt : 0, score, x.look, x.show && (!!by || !x.dry), x.lamp, x.high, x.warming);
    this.atom.update(x.show && x.running ? now(ATOM) : null, s, score, x.look, x.hue, x.light, x.warming);
  }
}
