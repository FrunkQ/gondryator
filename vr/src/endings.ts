// @ts-nocheck -- TSL node typings are too strict for swizzles and number arguments.
// How it ends. The finale bursts on the song's last note, and then there are some quiet seconds that belong to nobody:
//
//   the stars    the floor goes, and you are left among the galaxies (places.ts: the deep)
//   the ball     after the party: an empty floor, and the glitterball slower and slower, its spots going out one by one (solos.ts)
//   the llama    a big low sun straight ahead. A llama strolls across it, stops, and looks round at you as the sun goes down
//   the lamp     a lava lamp as tall as a house. It is clicked off, and the wax sinks in what is left of the light
//
// These are the website's endings (src/render/curtains.ts) built as things that stand in the room, where that can be done.
// Its other three, the television, the burning film and the cassette, do it to the whole picture, and a headset should
// not have its whole picture squeezed, melted or carried off: here they are machines to look at (machines.ts).
//
// A song has the stars, or now and then one of the others (shape.ts). The llama and the lamp also come in the middle of a song, where it is quiet.
//
// Each takes the time from the last note (`bow`) to when the lights are out (`close`). Nothing here comes towards you.
import * as THREE from 'three/webgpu';
import {
  Fn, Loop, If, Break, uniform, uniformArray, positionGeometry, positionLocal, positionWorld, normalWorld, cameraPosition, modelWorldMatrixInverse,
  vec2, vec3, vec4, float, int, mix, max, min, abs, exp, pow, dot, sin, cos, log, atan, length, normalize, smoothstep,
} from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MACHINES, Machines } from './machines';
import { FLOOR, addsLight } from './room';

export const ENDINGS = ['the stars', 'the ball', 'the llama', 'the lamp', ...MACHINES] as const;
export type Ending = (typeof ENDINGS)[number];
/** Where each of them is (places.ts). How long they last is LASTS in shape.ts. */
export const AFTER: Record<Ending, string> = { 'the stars': 'the deep', 'the ball': 'the empty floor', 'the llama': 'still water', 'the lamp': 'still water', 'the set': 'still water', 'the film': 'still water', 'the cassette': 'still water' };

const TAU = Math.PI * 2, BLOBS = 9;
const ease = (x: number) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
/** Wax and water that go together. */
const LAMPS = [[[1, 0.2, 0.03], [0.32, 0.03, 0.42]], [[1, 0.12, 0.1], [0.6, 0.32, 0.03]], [[0.62, 1, 0.08], [0.02, 0.2, 0.5]], [[1, 0.16, 0.42], [0.08, 0.1, 0.55]]];

export class Endings {
  readonly group = new THREE.Group();
  private evening = new THREE.Group(); private lamp = new THREE.Group();
  private dusk = uniform(0); private sunY = uniform(50); private glow = uniform(0); private t = uniform(0);
  private sun!: THREE.Mesh; private animal!: THREE.Group; private neck!: THREE.Group; private head!: THREE.Group; private eyes!: THREE.Mesh[]; private legs: { hip: THREE.Group; knee: THREE.Group; turn: number }[] = [];
  private blobs = uniformArray(Array.from({ length: BLOBS }, () => new THREE.Vector4(0, 1.3, 0, 0.2))); private wax = uniform(new THREE.Vector3(1, 0.2, 0.03)); private water = uniform(new THREE.Vector3(0.3, 0.03, 0.4));
  private lumps = Array.from({ length: BLOBS }, (_, i) => ({ x: Math.sin(i * 2.4) * 0.16, z: Math.cos(i * 2.4) * 0.16, y: 1.3 + (i % 5) * 0.55, r: 0.2 + (i % 3) * 0.05, heat: 1 - (i % 5) * 0.16, v: 0 })); private next = 0;
  private began = -1;

  private machines: Machines;

  constructor(S: any) {
    this.machines = new Machines(S);
    this.sunset(); this.llama(); this.lavaLamp(); this.group.add(this.evening, this.lamp, this.machines.group);
    this.group.traverse(o => { o.frustumCulled = false; });
  }
  get meshes() { const all: THREE.Mesh[] = []; this.group.traverse(o => { if ((o as any).isMesh) all.push(o as THREE.Mesh); }); return all; }

  update(name: Ending | null, s: number, dt: number, bow: number, close: number, yaw: number, warming: boolean) {
    const u = s - bow, left = close - s, here = !warming && u > 0 && left > -0.5, llama = here && name === 'the llama', lamp = here && name === 'the lamp';
    this.evening.visible = warming || llama; this.lamp.visible = warming || lamp; this.t.value = s;
    // (Straight ahead of where you were looking on the last note, and there it stays.)
    let turn: number | null = null; if (!here) this.began = -1; else if (this.began !== bow) { turn = yaw; this.began = bow; for (const g of [this.evening, this.lamp]) g.rotation.y = -yaw; const L = LAMPS[Math.floor(bow * 7) % LAMPS.length]; this.wax.value.set(...L[0]); this.water.value.set(...L[1]); this.next = 0; }
    const on = warming ? 1 : ease(u / 2) * ease(left / 1.6);
    this.machines.update(here ? name : null, u, dt, left, on, turn, warming);
    if (this.evening.visible) this.stroll(u, left, on, warming);
    if (this.lamp.visible) this.simmer(u, dt, left, on);
  }

  // ------------------------------------------------------------------ the llama at sunset
  private stroll(u: number, left: number, on: number, warming: boolean) {
    const T = u + left, down = Math.max(0.1, T - 2), stop = T - 5.4, far = 7.5;
    this.dusk.value = on * (1 - 0.75 * ease((u - down * 0.6) / (down * 0.45)));
    this.sunY.value = this.sun.position.y = warming ? 40 : 52 - 112 * Math.min(1, u / down) ** 2.1;
    // It walks at one speed and comes to a stand in front of the sun; its feet go by how far it has gone.
    const k = Math.min(1, Math.max(0, u / stop)), gone = far * (k < 0.85 ? k / 0.925 : 1 - ((1 - k) / 0.15) ** 2 * (0.075 / 0.925)), step = (gone / 1.5) * TAU, going = k < 1 ? Math.min(1, (1 - k) / 0.12) : 0;
    this.animal.position.set(gone - far, FLOOR + 0.03 * Math.abs(Math.sin(step)) * going, -12);
    for (const l of this.legs) { const a = step + l.turn; l.hip.rotation.z = Math.sin(a) * 0.36 * going; l.knee.rotation.z = -Math.max(0, Math.cos(a)) * 0.75 * going; }
    const look = ease((u - stop - 0.5) / 0.5) * (1 - ease((1.9 - left) / 0.6)), blink = [stop + 1.7, stop + 2.0].some(x => Math.abs(u - x) < 0.07) ? 0.1 : 1;
    this.neck.rotation.set(0, -0.35 * look, -0.05 + 0.05 * Math.sin(step) * going); this.head.rotation.set(0, -1.15 * look, 0.08 * look); for (const e of this.eyes) e.scale.y = blink;
  }
  private sunset() {
    const G = this.evening, warm = vec3(1, 0.42, 0.12), dusk = vec3(0.34, 0.1, 0.42), on = this.dusk;
    const sky = addsLight(new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide })), d = normalize(positionGeometry), h = max(d.y, 0), ahead = d.z.negate().mul(0.5).add(0.5), near = length(vec3(d.x, d.y.sub(this.sunY.div(340)), d.z.add(1)));
    const streak = sin(d.y.mul(70).add(sin(d.x.mul(5)).mul(1.6)).add(sin(d.x.mul(13).add(1)).mul(0.6))).mul(0.5).add(0.5);
    sky.colorNode = warm.mul(exp(h.mul(-7)).mul(pow(ahead, 3)).mul(0.6)).add(dusk.mul(exp(h.mul(-2.6))).mul(ahead.mul(0.45).add(0.12))).add(vec3(1, 0.55, 0.2).mul(exp(near.mul(-4.5)).mul(0.6))).add(warm.mul(pow(streak, 5)).mul(exp(h.mul(-6))).mul(smoothstep(0.03, 0.12, h)).mul(pow(ahead, 4)).mul(0.28)).mul(smoothstep(-0.01, 0.005, d.y)).mul(on);
    G.add(new THREE.Mesh(new THREE.SphereGeometry(372, 64, 40), sky));
    const disc = addsLight(new THREE.MeshBasicNodeMaterial()), y = positionGeometry.y.div(52);
    disc.colorNode = mix(vec3(0.95, 0.25, 0.06), vec3(1, 0.78, 0.36), smoothstep(-1, 0.7, y)).mul(smoothstep(1, 0.985, length(positionGeometry.xy).div(52))).mul(smoothstep(-0.001, 0.001, normalize(positionWorld.sub(cameraPosition)).y)).mul(on.mul(0.9)); // (nothing of it under the horizon)
    this.sun = new THREE.Mesh(new THREE.CircleGeometry(52, 96), disc); this.sun.position.set(0, 50, -340); G.add(this.sun);
    // Three rows of hills, darker as they are nearer, standing up out of the dark as it begins.
    [[300, 9, 20, 0.3], [215, 5, 13, 0.14], [150, 2, 8, 0.05]].forEach(([r, low, tall, bright], i) => {
      const n = 220, pos: number[] = [], idx: number[] = [];
      for (let j = 0; j <= n; j++) { const a = (j / n) * TAU, x = Math.sin(a) * r, z = -Math.cos(a) * r, y = low + tall * (0.5 + 0.26 * Math.sin(a * 5 + i * 2.1) + 0.16 * Math.sin(a * 11 + i) + 0.08 * Math.sin(a * 23 + i * 5)); pos.push(x, 0, z, x, y, z); if (j < n) idx.push(j * 2, j * 2 + 1, j * 2 + 2, j * 2 + 1, j * 2 + 3, j * 2 + 2); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
      const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }), face = normalize(positionGeometry).z.negate().mul(0.5).add(0.5);
      m.positionNode = vec3(positionGeometry.x, positionGeometry.y.mul(smoothstep(0, 0.35, on)).add(FLOOR), positionGeometry.z);
      m.colorNode = mix(dusk, warm, face.mul(0.6)).mul(bright).mul(pow(face, 2).mul(0.9).add(0.1)).mul(on);
      G.add(new THREE.Mesh(g, m));
    });
    // The sun on the shiny ground, in broken pieces.
    const path = addsLight(new THREE.MeshBasicNodeMaterial()), q = positionGeometry, away = q.z.negate(), wide = q.x.div(away.mul(0.13).add(0.6)), rip = sin(log(away.add(2)).mul(46).add(sin(q.x.mul(0.8).add(this.t.mul(0.5))).mul(1.1)).add(this.t.mul(0.3))).mul(0.5).add(0.5);
    path.colorNode = vec3(1, 0.5, 0.17).mul(exp(wide.mul(wide).negate())).mul(mix(float(0.5), rip, 0.75)).mul(smoothstep(3, 16, away)).mul(smoothstep(-45, 20, this.sunY)).mul(on.mul(0.5));
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(70, 145, 1, 1).rotateX(-Math.PI / 2).translate(0, 0, -74), path); strip.position.y = FLOOR + 0.02; strip.renderOrder = -5; G.add(strip);
  }
  private llama() {
    // Dark against the sun, with the light caught in its wool all round the edge.
    const wool = new THREE.MeshBasicNodeMaterial(), n = normalWorld, v = normalize(cameraPosition.sub(positionWorld)), rim = pow(abs(dot(n, v)).oneMinus().max(0), 2.2), p = positionLocal;
    const tuft = sin(p.x.mul(31).add(sin(p.y.mul(27)).mul(1.5))).mul(sin(p.y.mul(33).add(sin(p.z.mul(29)).mul(1.5)))).mul(0.3).add(0.8);
    wool.colorNode = vec3(0.05, 0.022, 0.03).mul(n.y.mul(0.5).add(0.7)).add(vec3(1, 0.5, 0.18).mul(rim).mul(tuft).mul(n.y.mul(0.35).add(0.65)).mul(smoothstep(-50, 30, this.sunY).mul(0.9).add(0.1))).mul(this.dusk.mul(0.9).add(0.1).mul(smoothstep(0, 0.1, this.dusk)));
    const ball = (x: number, y: number, z: number, a: number, b = a, c = a) => new THREE.SphereGeometry(1, 24, 16).scale(a, b, c).translate(x, y, z);
    const limb = (top: number, foot: number, len: number) => new THREE.CylinderGeometry(top, foot, len, 12, 1).translate(0, -len / 2, 0);
    const put = (gs: THREE.BufferGeometry[], to: THREE.Object3D) => { const m = new THREE.Mesh(mergeGeometries(gs.map(g => { const x = g.index ? g.toNonIndexed() : g; x.deleteAttribute('uv'); return x; })), wool); to.add(m); return m; };
    const A = this.animal = new THREE.Group(); A.scale.setScalar(1.5); this.evening.add(A);
    put([ball(0, 1.18, 0, 0.66, 0.38, 0.33), ball(0.42, 1.24, 0, 0.37, 0.39, 0.32), ball(-0.46, 1.22, 0, 0.36, 0.37, 0.33), ball(-0.84, 1.3, 0, 0.13, 0.19, 0.12)], A);
    for (const [x, z, turn] of [[-0.48, 0.17, 0], [-0.44, -0.17, Math.PI], [0.42, 0.16, Math.PI * 1.5], [0.46, -0.16, Math.PI * 0.5]]) {
      const hip = new THREE.Group(), knee = new THREE.Group(); hip.position.set(x, 1.0, z); knee.position.y = -0.48; A.add(hip); hip.add(knee);
      put([limb(0.16, 0.075, 0.5), ball(0, -0.06, 0, 0.17, 0.2, 0.14)], hip); put([ball(0, 0, 0, 0.077), limb(0.072, 0.05, 0.46), ball(0.03, -0.48, 0, 0.085, 0.045, 0.06)], knee); this.legs.push({ hip, knee, turn });
    }
    const N = this.neck = new THREE.Group(); N.position.set(0.6, 1.36, 0); A.add(N);
    put([new THREE.CylinderGeometry(0.115, 0.2, 0.86, 16, 1).translate(0, 0.43, 0).rotateZ(-0.16), ball(0, 0.02, 0, 0.23, 0.25, 0.22)], N);
    const H = this.head = new THREE.Group(); H.position.set(0.14, 0.9, 0); N.add(H);
    const ear = (z: number) => new THREE.ConeGeometry(0.05, 0.25, 10).scale(1, 1, 0.6).rotateX(z * 1.5).translate(-0.05, 0.25, z);
    put([ball(0.02, 0.02, 0, 0.17, 0.15, 0.135), ball(0.2, -0.035, 0, 0.13, 0.085, 0.082), ball(-0.04, 0.13, 0, 0.12, 0.1, 0.11), ear(0.085), ear(-0.085)], H);
    const white = new THREE.MeshBasicNodeMaterial(); white.colorNode = vec3(1, 0.9, 0.72).mul(smoothstep(0.02, 0.2, this.dusk)).mul(0.8);
    this.eyes = [0.105, -0.105].map(z => { const e = new THREE.Mesh(new THREE.SphereGeometry(0.02, 10, 8), white); e.position.set(0.115, 0.06, z); H.add(e); return e; });
  }

  // ------------------------------------------------------------------ the lava lamp
  private simmer(u: number, dt: number, left: number, on: number) {
    const off = left - 5; // (when it is switched off)
    this.glow.value = on * (off > 0 ? 1 : 0.3 * Math.exp(off / 0.12) + 0.42 * Math.exp(off / 1.5));
    this.next -= dt;
    if (off > 0 && this.next <= 0) { this.next = 1.1; const b = this.lumps.reduce((a, b) => (b.y - b.heat < a.y - a.heat ? b : a)); if (b.y < 1.75) { b.heat = 1; b.r = 0.15 + Math.random() * 0.15; b.x = (Math.random() - 0.5) * 0.4; b.z = (Math.random() - 0.5) * 0.4; } }
    this.lumps.forEach((b, i) => {
      b.heat = Math.max(0, b.heat - dt * (off > 0 ? 0.1 + Math.max(0, b.y - 2.4) * 0.07 : 0.45)); b.v += ((b.heat - 0.42) * (off > 0 ? 1.15 : 1.5) - b.v) * (1 - Math.exp(-dt / 0.7));
      b.y = Math.max(1.12, Math.min(3.95 - b.r, b.y + b.v * dt)); b.x += Math.sin(u * 0.5 + i) * dt * 0.05; b.z += Math.cos(u * 0.43 + i * 2) * dt * 0.05;
      const w = Math.max(0.01, 0.62 - (b.y - 1.2) * 0.093 - b.r - 0.05), r = Math.hypot(b.x, b.z); if (r > w) { b.x *= w / r; b.z *= w / r; }
      this.blobs.array[i].set(b.x, b.y, b.z, b.r * (1 + 0.05 * Math.sin(u * 1.3 + i)));
    });
  }
  private lavaLamp() {
    const G = this.lamp, L = this.glow, wide = (y: any) => float(0.62).sub(y.sub(1.2).mul(0.093)), K = 9;
    const metal = new THREE.MeshBasicNodeMaterial(), n = normalWorld, v = normalize(cameraPosition.sub(positionWorld)), e = atan(n.x, n.z);
    metal.colorNode = vec3(0.75, 0.72, 0.7).mul(pow(abs(cos(e.sub(0.4).mul(1.5))), 9).mul(0.4).add(pow(abs(cos(e.add(0.7).mul(2))), 22).mul(0.5)).add(0.03)).mul(L.mul(0.5).add(0.02)).add(this.wax.mul(pow(abs(dot(n, v)).oneMinus().max(0), 2)).mul(0.25).mul(L));
    const turned = (pts: number[][]) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 48), glass = new THREE.MeshBasicNodeMaterial();
    glass.colorNode = Fn(() => {
      const ro = positionLocal.toVar(), rd = normalize(ro.sub(modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)).xyz)).toVar(), t = float(0.01).toVar(), hit = float(0).toVar(), nor = vec3(0, 1, 0).toVar(), at = ro.toVar(), close = float(9).toVar();
      Loop(30, () => {
        const p = ro.add(rd.mul(t)).toVar(), sum = exp(p.y.sub(1.38).mul(-K)).toVar(), g = vec3(0, sum, 0).toVar();
        If(t.greaterThan(0.05).and(length(p.xz).greaterThan(wide(p.y))).or(p.y.lessThan(1.19)).or(p.y.greaterThan(4.21)), () => { Break(); });
        Loop(BLOBS, ({ i }: any) => { const b = this.blobs.element(i), q = p.sub(b.xyz).mul(vec3(1, 0.86, 1)).toVar(), l = length(q).max(0.001).toVar(), w = exp(l.sub(b.w).mul(-K)).toVar(); sum.addAssign(w); g.addAssign(q.div(l).mul(w)); });
        const d = log(sum).div(-K).toVar(); close.assign(min(close, d));
        If(d.lessThan(0.012), () => { hit.assign(1); nor.assign(normalize(g)); at.assign(p); Break(); });
        t.addAssign(max(d.mul(0.9), 0.02));
      });
      // Lit from the bulb underneath: the liquid glows, and the wax glows more where it faces down.
      const low = exp(at.y.sub(1.2).mul(-0.42)), edge = length(vec2(dot(ro.xz, normalize(vec2(rd.z, rd.x.negate()))), 0)).div(wide(ro.y)).toVar(), lamp = exp(ro.y.sub(1.2).mul(-0.45));
      const liquid = mix(this.water, this.wax, 0.1).mul(lamp.mul(0.9).add(0.12)).mul(float(1.05).sub(edge.mul(edge).mul(0.62))).add(this.wax.mul(exp(max(close, 0).mul(-7))).mul(0.25));
      const wax = mix(this.wax, this.wax.mul(0.5).add(vec3(0.55, 0.4, 0.2)), low.mul(0.5)).mul(nor.y.mul(-0.5).add(0.6)).mul(low.mul(1.15).add(0.25)).add(vec3(0.5).mul(pow(max(dot(nor, normalize(vec3(-0.5, 0.75, 0.4))), 0), 16)).mul(0.5));
      const shine = vec3(0.7, 0.8, 1).mul(exp(edge.sub(0.86).mul(24).pow(2).negate()).mul(0.13));
      return mix(liquid, wax, hit).mul(L).add(shine.mul(L.mul(0.8).add(0.04)));
    })();
    const body = new THREE.Group(); body.add(
      new THREE.Mesh(turned([[0.001, 0], [0.8, 0], [0.78, 0.06], [0.46, 0.6], [0.5, 0.7], [0.68, 1.2], [0.62, 1.22]]), metal),
      new THREE.Mesh(new THREE.CylinderGeometry(0.341, 0.62, 3, 56, 1, true).translate(0, 2.7, 0), glass),
      new THREE.Mesh(turned([[0.36, 4.18], [0.25, 4.72], [0.22, 4.76], [0.001, 4.76]]), metal));
    for (const up of [1, -1]) { const b = up > 0 ? body : body.clone(); b.position.set(0, FLOOR, -8); b.scale.y = up; G.add(b); } // (the other is its reflection)
    const pool = addsLight(new THREE.MeshBasicNodeMaterial()), r = length(positionGeometry.xz);
    pool.colorNode = mix(this.wax, this.water, smoothstep(0.5, 5, r)).mul(exp(r.mul(-0.55))).mul(smoothstep(9, 5, r)).mul(L).mul(0.7);
    const spill = new THREE.Mesh(new THREE.CircleGeometry(9, 48).rotateX(-Math.PI / 2), pool); spill.position.set(0, FLOOR + 0.02, -8); spill.renderOrder = -5; G.add(spill);
  }
}
