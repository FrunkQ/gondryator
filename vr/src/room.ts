// Things that are really in the room with you: solid, lit, each at its own distance, hiding what is behind them.
//
// On a screen the show can be a painting. In a headset a painting looks like a very big television, because both eyes
// get the same picture. What makes a place feel real is each eye seeing it differently, near things hiding far ones,
// and everything shifting as you move your head. So the show's big figures are taken off the sky and built here out of
// beads, its lasers are beams you could walk round, and the tune and the bass drop solid things all about you.
//
// All of it stays where it opens (see calm.ts): things turn, swell and fade in their own place.
import * as THREE from 'three/webgpu';
import { abs, attribute, cameraPosition, dot, max, normalWorld, normalize, positionGeometry, positionWorld, pow, smoothstep, uniform, varying, varyingProperty, vec3 } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { U } from '../../src/render/shaders';
import { AROUND, deal, skin } from './skins';

/** Light is only ever added, and the sky still shows through it (a solid thing's alpha is what hides the sky: glass.ts). */
export function addsLight(m: any) {
  m.transparent = true; m.depthWrite = false; m.forceSinglePass = true;
  m.blending = THREE.CustomBlending; m.blendEquation = THREE.AddEquation; m.blendSrc = THREE.SrcAlphaFactor; m.blendDst = THREE.OneFactor;
  m.blendSrcAlpha = THREE.ZeroFactor; m.blendDstAlpha = THREE.OneFactor;
  return m;
}
/** Something solid under one high lamp, with a bright edge. Its colour comes with each copy. */
export function solid() {
  const m = new THREE.MeshBasicNodeMaterial(), n = normalWorld, L = vec3(0.35, 0.82, 0.45), v = normalize(cameraPosition.sub(positionWorld));
  const lit = dot(n, L).mul(0.5).add(0.5), rim = pow(max(abs(dot(n, v)).oneMinus(), 0), 3), shine = pow(max(dot(n, normalize(v.add(L))), 0), 48);
  m.colorNode = vec3(lit.mul(lit).mul(0.85).add(0.06).add(rim.mul(0.8)).add(shine.mul(1.6)));
  return m;
}
/** Something solid in a skin (skins.ts): `kind` says which. Its colour comes with each copy, and how bright its note is with that. */
export function skinned(kind: any, middle: any = null) {
  const m = new THREE.MeshBasicNodeMaterial(), ic: any = varyingProperty('vec3', 'vInstanceColor');
  m.colorNode = (skin as any)(kind, normalWorld, positionGeometry, ic, middle ? normalize(positionWorld.sub(middle)) : normalWorld).div(max(ic, 0.02)); // (three.js multiplies by the copy's colour afterwards)
  return m;
}
export const many = (g: THREE.BufferGeometry, m: THREE.Material, n: number) => {
  const x = new THREE.InstancedMesh(g, m, n); x.frustumCulled = false; x.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const zero = new THREE.Matrix4().makeScale(0, 0, 0), c = new THREE.Color(0);
  for (let i = 0; i < n; i++) { x.setMatrixAt(i, zero); x.setColorAt(i, c); }
  return x;
};

/** The floor, below eyes that are sitting or standing (m). */
export const FLOOR = -1.5;

interface Thing { t0: number; stay: number; at: THREE.Vector3; size: number; axis: THREE.Vector3; spin: number; turn: number; hue: number; sat: number; light: number }
const OPEN = 0.3, SHUT = 0.7;

/** Solid things that pop open on their note, turn where they are, and shrink away. */
export class Things {
  readonly mesh: THREE.InstancedMesh;
  private items: (Thing | null)[]; private next = 0;
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private s = new THREE.Vector3(); private c = new THREE.Color(); private skins: THREE.InstancedBufferAttribute; private n = 0;
  constructor(g: THREE.BufferGeometry, private count: number) {
    g.setAttribute('aSkin', this.skins = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4)); const a: any = varying(attribute('aSkin', 'vec4') as any, 'vSkin'); this.mesh = many(g, skinned(a.w, a.xyz), count); AROUND.worn.push(this.mesh); this.items = new Array(count).fill(null);
  }
  add(x: Thing) { this.items[this.next] = x; this.skins.setXYZW(this.next, x.at.x, x.at.y, x.at.z, deal(this.n++)); this.skins.needsUpdate = true; this.next = (this.next + 1) % this.count; }
  clear() { this.items.fill(null); }
  get any() { return this.items.some(Boolean); }
  update(s: number) {
    for (let i = 0; i < this.count; i++) {
      const x = this.items[i], age = x ? s - x.t0 : 0;
      if (x && age > x.stay + SHUT) this.items[i] = null;
      if (!x || age < -OPEN || age > x.stay + SHUT) { this.mesh.setMatrixAt(i, this.m.makeScale(0, 0, 0)); continue; }
      const k = Math.min(1, (age + OPEN) / OPEN), out = Math.max(0, (age - x.stay) / SHUT);
      const size = x.size * k * k * (3 - 2 * k) * (1 + 0.35 * Math.exp(-Math.max(0, age) / 0.12) * (age >= 0 ? 1 : k * k)) * (1 - out * out);
      this.q.setFromAxisAngle(x.axis, x.turn + x.spin * age);
      this.mesh.setMatrixAt(i, this.m.compose(x.at, this.q, this.s.setScalar(size)));
      this.mesh.setColorAt(i, this.c.setHSL(x.hue, x.sat, 0.5).multiplyScalar(x.light * (1 + 1.6 * Math.exp(-Math.max(0, age) / 0.18))));
    }
    this.mesh.instanceMatrix.needsUpdate = true; this.mesh.instanceColor!.needsUpdate = true;
  }
}

/** The twelve edges of a box. */
function frame() {
  const w = 0.13, bars: THREE.BufferGeometry[] = [];
  for (const a of [-1, 1]) for (const b of [-1, 1]) { const at = 0.72; bars.push(new THREE.BoxGeometry(at * 2 + w, w, w).translate(0, a * at, b * at), new THREE.BoxGeometry(w, at * 2 + w, w).translate(a * at, 0, b * at), new THREE.BoxGeometry(w, w, at * 2 + w).translate(a * at, b * at, 0)); }
  return mergeGeometries(bars);
}

const BEADS = 360, TAU = Math.PI * 2;
/** The figures the show paints on its sky (their numbers in ELEMENTS), as places for bead i of BEADS in a ball about 1 across. */
const FIGURES: Record<number, (i: number, t: number, o: THREE.Vector3, V: any) => number> = {
  // A ball of dots that melts into a ring and back.
  49: (i, t, o) => {
    const y = 1 - (2 * (i + 0.5)) / BEADS, a = i * 2.39996, r = Math.sqrt(1 - y * y), m = 0.5 + 0.5 * Math.sin(t * 0.3), k = m * m * (3 - 2 * m);
    const u = (Math.floor(i / 12) / 30) * TAU, v = ((i % 12) / 12) * TAU, R = 0.75 + 0.27 * Math.cos(v);
    o.set(mix(Math.cos(a) * r, Math.cos(u) * R, k), mix(y, Math.sin(v) * 0.27, k), mix(Math.sin(a) * r, Math.sin(u) * R, k)); return 1;
  },
  // The oscilloscope's figure, as a wire bent through the room: its shape is picked by the notes.
  29: (i, t, o, V) => { const a = (i / BEADS) * TAU, f = V.figure.value; o.set(Math.sin(a * Math.round(f.x) + t * 0.4), Math.sin(a * Math.round(f.y)), 0.8 * Math.sin(a * (Math.round(f.x) + 1) + t * 0.25)); return 0.8; },
  // An atom: a heart of balls and three orbits, with something running round each.
  43: (i, t, o) => {
    if (i < 24) { const y = 1 - (2 * (i + 0.5)) / 24, a = i * 2.39996, r = Math.sqrt(1 - y * y); o.set(Math.cos(a) * r, y, Math.sin(a) * r).multiplyScalar(0.2); return 2.6; }
    const n = (i - 24) % 3, j = Math.floor((i - 24) / 3) / 112, a = j * TAU, c = Math.cos(a), s = Math.sin(a), w = (n * TAU) / 6;
    o.set(c * Math.cos(w) - s * 0.3 * Math.sin(w), c * Math.sin(w) + s * 0.3 * Math.cos(w), s * 0.95);
    const near = Math.abs((((j - t * (0.35 + n * 0.08)) % 1) + 1.5) % 1 - 0.5); return 0.4 + 3 * Math.exp(-near * 45);
  },
  // A square pillar, wrung like a cloth.
  47: (i, t, o, V) => { const e = i % 4, y = (Math.floor(i / 4) / 89) * 2 - 1, a = V.twPhase.value * 0.5 + (e * TAU) / 4 + Math.sin(t * 0.7 + y * 1.4) * 1.6; o.set(Math.cos(a) * 0.42, y * 1.25, Math.sin(a) * 0.42); return 1.05; },
  // One ball drawing a loop, with all the places it has been.
  50: (i, t, o) => { const a = t * 1.3 - i * 0.021, k = i / BEADS; o.set(Math.sin(a * 1.7) * 0.95, Math.sin(a * 2.3 + 1) * 0.8, Math.cos(a * 1.1) * 0.9); return 2.1 * (1 - k) + 0.5; },
};
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
/** Where each of these elements' weights goes (Visualiser.V), so the sky stops drawing them. */
const SLOT: Record<number, [string, string]> = { 29: ['E7', 'y'], 32: ['E8', 'x'], 43: ['E10', 'w'], 47: ['E11', 'w'], 49: ['E12', 'y'], 50: ['E12', 'z'] };

export class Room {
  readonly group = new THREE.Group();
  readonly gems = new Things(new THREE.IcosahedronGeometry(1, 0), 48);
  readonly shards = new Things(new THREE.OctahedronGeometry(1, 0).scale(0.55, 1.35, 0.55), 48);
  /** The bass, in turn: a hoop, a knot, the frame of a box, a spool. */
  readonly bass = [new THREE.TorusGeometry(1, 0.13, 14, 48), new THREE.TorusKnotGeometry(0.72, 0.17, 96, 10), frame(), new THREE.LatheGeometry([[0, -0.9], [0.85, -0.9], [0.9, -0.7], [0.3, -0.45], [0.24, 0], [0.3, 0.45], [0.9, 0.7], [0.85, 0.9], [0, 0.9]].map(([x, y]) => new THREE.Vector2(x, y)), 28)].map(g => new Things(g, 8));
  private beadSkin = uniform(0); private beads = many(new THREE.IcosahedronGeometry(1, 1), skinned(this.beadSkin), BEADS);
  private beams: THREE.InstancedMesh;
  private shape = 49; private from = 49; private morph = 1; private size = 0;
  private centre = new THREE.Vector3(0, 0, -12); private big = 4;
  private n = 0;
  private a = new THREE.Vector3(); private b = new THREE.Vector3(); private q = new THREE.Quaternion(); private e = new THREE.Euler();
  private m = new THREE.Matrix4(); private s = new THREE.Vector3(); private c = new THREE.Color();
  private fans: { at: THREE.Vector3; yaw: number }[] = []; private beamLight = 0;

  constructor() {
    const tube = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true).translate(0, 0.5, 0), light: any = addsLight(new THREE.MeshBasicNodeMaterial({ side: THREE.FrontSide }));
    light.colorNode = vec3(smoothstep(1.0, 0.05, positionGeometry.y).mul(1.5));
    this.beams = many(tube, light, 35);
    this.group.add(this.gems.mesh, this.shards.mesh, ...this.bass.map(b => b.mesh), this.beads, this.beams);
    AROUND.worn.push(this.beads); this.place(0, 0);
  }
  get meshes() { return this.group.children; }
  /** Is this element one of the figures? */
  static figure(e: number) { return e in FIGURES; }
  get things() { return [this.gems, this.shards, ...this.bass]; }

  /** A new scene: the figure and the lasers take new places round where you are looking (only while something else flashes). */
  place(yaw: number, pitch: number) {
    // (Now across a room, now across a square, now as big as a building on the far side of a valley.)
    this.beadSkin.value = [0, 1, 3, 0, 2, 6][this.n % 6]; const d = [11, 26, 6, 48][this.n++ % 4];
    this.big = d * 0.34;
    this.centre.set(Math.sin(yaw), Math.max(0.02, Math.min(0.35, pitch + 0.12)), -Math.cos(yaw)).multiplyScalar(d);
    this.centre.y = Math.max(this.centre.y, FLOOR + this.big * 1.35); // (clear of the ground)
    this.fans = ([[-1.9, 9], [-0.55, 34], [0.8, 14], [1.9, 24], [Math.PI, 12]] as const).map(([d, far]) => ({ yaw: yaw + d, at: new THREE.Vector3(Math.sin(yaw + d) * far, FLOOR, -Math.cos(yaw + d) * far) }));
  }

  /** `V`, `weights`: the show's own. Takes over its figures and lasers, and gives how strongly a figure is showing. */
  update(s: number, dt: number, V: any, weights: Float32Array, hue: number, warming: boolean) {
    let best = 0, w = 0;
    for (const k of Object.keys(FIGURES).map(Number)) if (weights[k] > w) { w = weights[k]; best = k; }
    for (const [e, c] of Object.values(SLOT)) V[e].value[c] = 0;
    if (best && best !== this.shape && this.morph >= 1) { this.from = this.size > 0.05 ? this.shape : best; this.shape = best; this.morph = 0; }
    this.morph = Math.min(1, this.morph + dt / 0.8);
    this.size += ((w > 0.02 ? Math.min(1, w * 1.3) : 0) - this.size) * (1 - Math.exp(-dt / 0.25));
    const t = U.showTime.value as number, kick = U.kick.value as number;
    this.beads.visible = warming || this.size > 0.01;
    if (this.beads.visible) {
      const k = this.morph * this.morph * (3 - 2 * this.morph);
      this.q.setFromEuler(this.e.set(0.35 * Math.sin(t * 0.21), t * 0.45, 0.2 * Math.sin(t * 0.17)));
      for (let i = 0; i < BEADS; i++) {
        let r = FIGURES[this.shape](i, t, this.a, V);
        if (k < 1) { r = mix(FIGURES[this.from](i, t, this.b, V), r, k); this.a.lerpVectors(this.b, this.a, k); }
        this.a.applyQuaternion(this.q);
        const near = this.a.z, h = hue + 0.12 * this.a.y + 0.25 * ((i * 7) % BEADS) / BEADS * (i % 5 === 0 ? 1 : 0);
        this.beads.setMatrixAt(i, this.m.makeScale(1, 1, 1).setPosition(this.a.multiplyScalar(this.big).add(this.centre)).scale(this.s.setScalar(0.03 * this.big * r * this.size * (1 + kick * 1.2))));
        this.beads.setColorAt(i, this.c.setHSL(h, 0.8, 0.5).multiplyScalar(0.9 + near * 0.15 + kick * 1.4));
      }
      this.beads.instanceMatrix.needsUpdate = true; this.beads.instanceColor!.needsUpdate = true;
    }
    // The lasers: fans standing round you, each beam swaying its own way; the snare fires them.
    const l = Math.min(1, weights[32]) * (0.3 + (U.snare.value as number) * 1.8);
    this.beamLight = l; this.beams.visible = warming || l > 0.01;
    if (this.beams.visible) {
      this.fans.forEach((f, n) => { for (let j = 0; j < 7; j++) {
        const i = n * 7 + j, sway = (j - 3) * 0.24 + 0.2 * Math.sin(t * (0.5 + n * 0.09) + j * 1.7), lean = 0.18 + 0.3 * Math.sin(t * 0.31 + n * 2 + j * 0.9);
        // (Up, spread to the sides, and leaning in over your head or away.)
        this.a.set(Math.cos(f.yaw) * sway - Math.sin(f.yaw) * lean, 1, Math.sin(f.yaw) * sway + Math.cos(f.yaw) * lean).normalize();
        this.q.setFromUnitVectors(this.b.set(0, 1, 0), this.a);
        this.beams.setMatrixAt(i, this.m.compose(f.at, this.q, this.s.set(0.03, 60, 0.03)));
        this.beams.setColorAt(i, this.c.setHSL(hue + (n % 2) * 0.33 + j * 0.012, 1, 0.55).multiplyScalar(warming ? 0 : l));
      } });
      this.beams.instanceMatrix.needsUpdate = true; this.beams.instanceColor!.needsUpdate = true;
    }
    for (const p of this.things) { p.update(s); p.mesh.visible = warming || p.any; }
    return Math.max(this.size, this.beamLight * 0.4);
  }
}
