// @ts-nocheck -- TSL node typings are too strict for swizzles and number arguments.
// Openings: a shape hung in the air with something in the middle of it. (A plain ring says nothing the tenth time.)
//
//   mirror     what is behind you, in rippling silver: each kick rings out from the middle of it
//   elsewhere  this same place, now, seen from somewhere up among the lamps on the far side
//   beyond     another world that goes on for ever (the three in src/render/showpieces.ts)
//   dancer     somebody in a dark room, lit only on the beat, so caught in a new pose each time
//   nest       the same shape inside itself, and again, each a note: two mirrors face to face
//
// Each opens on its note, in one of six shapes, and closes where it is. What is seen in them has depth: each eye looks
// through from its own place. Nothing in them flows towards you. The dancer's light never goes right out and never
// comes more than about twice a second, so it is not a strobe in your eyes.
import * as THREE from 'three/webgpu';
import {
  Fn, If, Loop, Break, Discard, attribute, uniform, uniformArray, varying, positionGeometry, cameraPosition, texture,
  vec2, vec3, vec4, float, int, mix, max, min, abs, exp, pow, dot, sin, cos, atan, floor, fract, length, normalize, reflect, smoothstep, step, select, clamp,
} from 'three/tsl';
import { beyond, type Hears } from '../../src/render/showpieces';

const MANY = 6, VIEW = 512, FOV = 105, TAU = Math.PI * 2, OPEN = 0.3, SHUT = 0.6;
export const KINDS = ['mirror', 'elsewhere', 'beyond', 'dancer', 'nest'] as const;
type Kind = (typeof KINDS)[number];
interface Opening { t0: number; stay: number; at: THREE.Vector3; q: THREE.Quaternion; size: number; kind: number; shape: number; seed: number }
const chance = (k: number) => { const x = Math.sin(k * 12.9898 + 1.7) * 43758.5453; return x - Math.floor(x); };

/** A picture of the show from somewhere else: what stands there, and the sky behind it (kept apart, as in main.ts: each then uses the shaders the eyes do). */
export class View {
  readonly cam: THREE.PerspectiveCamera; readonly things: THREE.RenderTarget; readonly sky: THREE.RenderTarget;
  constructor(size = VIEW, private fov = FOV) {
    this.cam = new THREE.PerspectiveCamera(fov, 1, 0.1, 1000); this.things = new THREE.RenderTarget(size, size, { type: THREE.HalfFloatType, samples: 4, depthBuffer: true }); this.sky = new THREE.RenderTarget(size, size, { type: THREE.HalfFloatType, depthBuffer: false });
    this.cam.coordinateSystem = THREE.WebGPUCoordinateSystem; this.cam.updateProjectionMatrix(); }
  /** Its light in direction `d`, as the camera sees directions (-z ahead). */
  light(d: any) {
    const p = d.xy.div(max(d.z.negate(), 0.05)).div(Math.tan((this.fov * Math.PI) / 360)), uv = vec2(p.x, p.y.negate()).mul(0.5).add(0.5), c = texture(this.things.texture, uv).level(0), edge = smoothstep(1, 0.85, max(abs(p.x), abs(p.y))).mul(step(0.05, d.z.negate()));
    return c.rgb.add(texture(this.sky.texture, uv).level(0).rgb.mul(c.a.clamp(0, 1).oneMinus())).min(6).mul(edge);
  }
}

export class Openings {
  readonly mesh: THREE.Mesh;
  private items: (Opening | null)[] = new Array(MANY).fill(null); private next = 0; private n = 0;
  private A: THREE.InstancedBufferAttribute; private Q: THREE.InstancedBufferAttribute; private B: THREE.InstancedBufferAttribute;
  private behind = new View(); private there = new View(); private turned = uniform(new THREE.Matrix4());
  private limbs = uniformArray(Array.from({ length: 20 }, () => new THREE.Vector4())); private lit = uniform(new THREE.Vector2()); private beat = -1;
  private light = uniform(1); private yaw = 0; private round = 0; private turn = 0; private busy = [false, false];
  /** Hold to one kind (for trying it out). */
  only: Kind | null = null;

  constructor(private H: Hears) {
    const g = new THREE.InstancedBufferGeometry(), f = (n: number) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(MANY * n), n); a.setUsage(THREE.DynamicDrawUsage); return a; };
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1.2, -1.2, 0, 1.2, -1.2, 0, 1.2, 1.2, 0, -1.2, 1.2, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = MANY;
    g.setAttribute('aAt', this.A = f(4)); g.setAttribute('aTurn', this.Q = f(4)); g.setAttribute('aWhat', this.B = f(4));
    const at = attribute('aAt', 'vec4'), q = attribute('aTurn', 'vec4'), what = attribute('aWhat', 'vec4');
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: true, fog: false, side: THREE.FrontSide });
    m.blending = THREE.CustomBlending; m.blendEquation = THREE.AddEquation; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor; m.blendSrcAlpha = THREE.OneFactor; m.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
    const turnBy = (v: any, r: any) => { const t = r.xyz.cross(v).mul(2); return v.add(t.mul(r.w)).add(r.xyz.cross(t)); };
    const world = turnBy(positionGeometry, q).mul(at.w).add(at.xyz); m.positionNode = world;
    const vAt = varying(at, 'vAt'), vQ = varying(q, 'vTurn'), vW = varying(what, 'vWhat'), here = varying(world, 'vHere'), flat = varying(positionGeometry.xy, 'vFlat');
    m.fragmentNode = Fn(() => {
      const back = vec4(vQ.xyz.negate(), vQ.w).toVar(), kind = floor(vW.x.add(0.5)).toVar(), shape = floor(vW.y.add(0.5)).toVar(), seed = vW.z.toVar(), open = vW.w.toVar();
      const ray = normalize(here.sub(cameraPosition)).toVar(), ro = turnBy(cameraPosition.sub(vAt.xyz), back).div(vAt.w).toVar(), rd = normalize(turnBy(ray, back)).toVar();
      const edge = this.edge(flat, shape).toVar(), aa = edge.fwidth().max(0.002).toVar(); Discard(edge.greaterThan(0.14));
      const c = vec3(0).toVar(), inner = smoothstep(aa, 0, edge);
      If(edge.lessThan(aa), () => {
        If(kind.lessThan(0.5), () => {
          // Ripples lean the silver a little, so what is in it bends as they pass.
          const r = length(flat).add(0.001), slope = float(0).toVar(); for (const k of ['x', 'y', 'z', 'w']) { const age = H.kicks[k]; slope.addAssign(sin(r.sub(age.mul(1.1)).mul(26)).mul(exp(abs(r.sub(age.mul(1.1))).mul(-9))).mul(exp(age.mul(-2.2)))); }
          const n = normalize(vec3(flat.div(r).mul(slope).mul(0.09), 1)), out = turnBy(reflect(rd, n), vQ), cam = this.turned.mul(vec4(out, 0)).xyz;
          c.assign(this.behind.light(cam).mul(1.15).add(H.paint(r.mul(0.3).add(seed)).mul(abs(slope).mul(0.14).add(0.018))));
        }).ElseIf(kind.lessThan(1.5), () => { c.assign(this.there.light(rd).mul(1.3).add(0.006)); })
          .ElseIf(kind.lessThan(2.5), () => { c.assign(beyond(ro, rd, floor(seed.mul(2.999)), H)); })
          .ElseIf(kind.lessThan(3.5), () => { c.assign(this.dancer(ro, rd, seed)); })
          .Else(() => {
            // The rims of the same shape, one behind another, each turned a little.
            for (let i = 1; i < 9; i++) {
              const t = ro.z.add(i * 0.34).div(rd.z.negate()), p = ro.add(rd.mul(t)).xy, a = H.t.mul(0.11).add(seed.mul(6)).sin().mul(0.13 * i), k = vec2(p.x.mul(cos(a)).sub(p.y.mul(sin(a))), p.x.mul(sin(a)).add(p.y.mul(cos(a)))), e = abs(this.edge(k.div(0.94), shape).add(0.05)), v = H.note((i * 5) % 12);
              c.addAssign(H.paint(seed.add(i * 0.075)).mul(smoothstep(0.05, 0.018, e).mul(v.mul(1.7).add(0.5)).add(exp(e.mul(-9)).mul(v).mul(0.35))).mul(0.86 ** i));
            }
          });
      });
      // The frame: a thin bright edge, in the colour of its note.
      const rim = smoothstep(0.035, 0.012, abs(edge.sub(0.02))), halo = exp(abs(edge.sub(0.02)).mul(-38)).mul(smoothstep(0.14, 0.06, edge)), paint = H.paint(seed.add(0.2)), hit = H.note(int(seed.mul(11.99)));
      const a = max(inner, rim).mul(smoothstep(0, 0.15, open));
      return vec4(c.mul(inner).mul(rim.oneMinus()).add(paint.mul(rim.mul(hit.mul(1.6).add(0.75)).add(halo.mul(hit.mul(0.5).add(0.1))))).mul(this.light).mul(smoothstep(0, 0.15, open)), a);
    })();
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 1;
  }

  /** How far outside the shape `p` is: circle, hexagon, star, heart, soft square, drop-leaf. */
  // (A function of its own in the shader: written out in place, all but the first shape came out empty the second time.)
  private edge = Fn(([p, shape]: any) => {
      const d = float(0).toVar(), r = length(p), a = atan(p.x, p.y), many = (n: number, turn = 0) => { const w = TAU / n, k = fract(a.add(turn).div(w)).sub(0.5).mul(w); return r.mul(cos(k)); };
      If(shape.lessThan(0.5), () => { d.assign(r.sub(0.98)); })
        .ElseIf(shape.lessThan(1.5), () => { d.assign(many(6).sub(0.87)); })
        .ElseIf(shape.lessThan(2.5), () => { const w = TAU / 5, k = abs(fract(a.div(w).add(0.5)).sub(0.5)).mul(w), q = vec2(sin(k), cos(k)).mul(r); d.assign(dot(q.sub(vec2(0, 1.05)), vec2(0.819, 0.574))); })
        .ElseIf(shape.lessThan(3.5), () => { const x = abs(p.x), y = p.y.add(0.08).sub(x.mul(0.62).mul(float(1.5).sub(x).max(0))); d.assign(length(vec2(p.x, y.mul(1.08))).sub(0.82).mul(0.8)); })
        .ElseIf(shape.lessThan(4.5), () => { const q = abs(p).sub(0.58); d.assign(length(max(q, 0)).add(min(max(q.x, q.y), 0)).sub(0.3)); })
        .Else(() => { d.assign(max(length(p.sub(vec2(0.42, -0.42))).sub(1.16), length(p.sub(vec2(-0.42, 0.42))).sub(1.16)).mul(0.95)); });
      return d;
  }).setLayout({ name: 'openingEdge', type: 'float', inputs: [{ name: 'p', type: 'vec2' }, { name: 'shape', type: 'float' }] });

  private dancer(ro: any, rd: any, seed: any) {
    const H = this.H, t = ro.z.add(0.9).div(rd.z.negate()).max(0.01).toVar(), hit = float(0).toVar(), which = float(0).toVar(), out = vec3(0).toVar();
    const map = (p: any, tell = false) => { const d = float(9).toVar(), w = float(0).toVar(); Loop(10, ({ i }: any) => { const a = this.limbs.element(i.mul(2)), b = this.limbs.element(i.mul(2).add(1)), ab = b.xyz.sub(a.xyz), q = p.sub(a.xyz), k = clamp(dot(q, ab).div(dot(ab, ab).max(1e-5)), 0, 1), x = length(q.sub(ab.mul(k))).sub(mix(a.w, b.w, k)); if (tell) w.assign(select(x.lessThan(d), float(i), w)); const h = max(float(0.05).sub(abs(d.sub(x))), 0); d.assign(min(d, x).sub(h.mul(h).mul(5))); }); return tell ? vec2(d, w) : d; };
    Loop(26, () => { const d = map(ro.add(rd.mul(t))).toVar(); If(d.lessThan(0.004), () => { hit.assign(1); Break(); }); t.addAssign(d); If(t.mul(rd.z).add(ro.z).lessThan(-3.2), () => { Break(); }); });
    // Two lamps, one each side, changing places on every beat; and a back wall and floor for them to fall on.
    const side = this.lit.y, A = H.paint(seed), B = H.paint(seed.add(0.45)), la = normalize(vec3(side, 0.7, 0.55)), lb = normalize(vec3(side.negate(), 0.2, 0.3)), on = this.lit.x;
    const wall = float(-3.2).sub(ro.z).div(rd.z), ground = float(-0.97).sub(ro.y).div(min(rd.y, -0.001)), far = min(wall, ground), p0 = ro.add(rd.mul(far)), pool = exp(length(p0.sub(vec3(0, -0.97, -1.7)).mul(vec3(0.9, 0.6, 1))).mul(-1.5));
    out.assign(mix(A, B, 0.35).mul(pool).mul(on).mul(0.55));
    If(hit.greaterThan(0.5), () => { const p = ro.add(rd.mul(t)), e = 0.006, d = map(p), n = normalize(vec3(map(p.add(vec3(e, 0, 0))), map(p.add(vec3(0, e, 0))), map(p.add(vec3(0, 0, e)))).sub(d)); which.assign(map(p, true).y);
      out.assign(A.mul(max(dot(n, la), 0)).add(B.mul(max(dot(n, lb), 0)).mul(0.9)).mul(on).add(mix(A, B, 0.5).mul(pow(abs(dot(n, rd)).oneMinus(), 2)).mul(on.mul(0.5).add(0.05)))); });
    return out;
  }
  /** A new pose: where each limb goes (shoulders, elbows, hips, knees), thrown from the beat's number. */
  private pose(k: number) {
    const L = this.limbs.array, r = (i: number) => chance(k * 3.3 + i) * 2 - 1, V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z), Z = -1.75;
    const hip = V(r(1) * 0.13, -0.2 + r(2) * 0.06, Z), chest = V(hip.x * 0.2 + r(3) * 0.12, 0.2 + r(2) * 0.04, Z + r(4) * 0.06), head = V(chest.x + r(5) * 0.07, chest.y + 0.3, Z + 0.03);
    const limb = (i: number, a: THREE.Vector3, b: THREE.Vector3, w0: number, w1: number) => { L[i * 2].set(a.x, a.y, a.z, w0); L[i * 2 + 1].set(b.x, b.y, b.z, w1); };
    limb(0, hip, chest, 0.1, 0.125); limb(1, head, head.clone().add(V(0, 0.05, 0)), 0.095, 0.1);
    for (const s of [-1, 1]) {
      const i = s < 0 ? 2 : 6, up = chance(k * 1.7 + s) * 2.6 - 0.9, el = up + (chance(k * 2.9 + s) - 0.3) * 1.9, sh = chest.clone().add(V(s * 0.15, 0.06, 0)), e = sh.clone().add(V(s * Math.cos(up) * 0.24, Math.sin(up) * 0.24, r(8 + s) * 0.08)), h = e.clone().add(V(s * Math.cos(el) * 0.23, Math.sin(el) * 0.23, 0.08));
      limb(i, sh, e, 0.05, 0.042); limb(i + 1, e, h, 0.042, 0.04);
      // (Feet on the floor, except when one kicks.)
      const kick = chance(k * 5.1) > 0.6 && (chance(k * 6.3) > 0.5 ? 1 : -1) === s, foot = kick ? V(s * 0.55, -0.55 + r(11) * 0.2, Z + 0.15) : V(s * (0.16 + chance(k + s) * 0.2), -0.93, Z + r(12 + s) * 0.08), hp = hip.clone().add(V(s * 0.08, -0.02, 0)), knee = hp.clone().lerp(foot, 0.5).add(V(s * 0.09, 0.03, 0.1));
      limb(i + 2, hp, knee, 0.068, 0.05); limb(i + 3, knee, foot, 0.05, 0.042);
    }
  }

  clear() { this.items.fill(null); }
  get any() { return this.items.some(Boolean); }
  /** How many are open now or about to be. */
  get count() { return this.items.filter(Boolean).length; }

  /** One more, for the note at `t`: in view but to one side of where you are looking (`yaw`), never in the very middle, and clear of the others and of `avoid`. Without `views`, none that needs the show drawn again. */
  add(t: number, stay: number, yaw: number, pitch: number, avoid: THREE.Vector3 | null, views = true) {
    const r = Math.random, dir = (a: number, e: number) => new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)), taken = [...this.items.filter(Boolean).map(x => x!.at.clone().normalize()), ...(avoid ? [avoid.clone().normalize()] : [])];
    let best = dir(yaw, 0.1), room = -1;
    for (let i = 0; i < 10; i++) { const d = dir(yaw + (r() < 0.5 ? -1 : 1) * (0.2 + 0.8 * r() ** 1.4), Math.max(-0.1, pitch * 0.5 + 0.12 + (r() - 0.5) * 0.6)), near = taken.length ? Math.min(...taken.map(q => q.angleTo(d))) : 9; if (near > room) { room = near; best = d; } }
    if (room < 0.3) return;
    const d = 5 * Math.pow(5, r()), size = 0.23 * Math.pow(d, 0.86) * (0.8 + r() * 0.55), at = best.multiplyScalar(d); at.y = Math.max(at.y, -1.4 + size);
    // (Facing you, but not quite: a little turned and leant, like a picture somebody knocked.)
    const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(new THREE.Vector3(0, 0, 0), at, new THREE.Vector3(0, 1, 0))).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler((r() - 0.5) * 0.5, (r() - 0.5) * 0.9, (r() - 0.5) * 0.3)));
    if (this.round % KINDS.length === 0) this.turn = Math.floor(r() * KINDS.length);
    let kind = this.only ? KINDS.indexOf(this.only) : (this.round++ * 2 + this.turn) % KINDS.length; if (!views && kind < 2) kind += 2;
    const shape = (this.n++ * 5 + 1) % 6;
    if (kind === 1 && !this.busy[1]) { const a = r() * TAU, e = 20 + r() * 8; this.there.cam.position.set(Math.sin(a) * e, 5 + r() * 8, -Math.cos(a) * e); this.there.cam.lookAt(0, 0.5, 0); }
    this.items[this.next] = { t0: t, stay, at, q, size, kind, shape, seed: r() }; this.next = (this.next + 1) % MANY;
  }

  update(s: number, beats: { t: number }[], yaw: number, light: number, warming: boolean) {
    this.yaw = yaw; this.light.value = light; this.busy = [warming, warming];
    for (let i = 0; i < MANY; i++) {
      const x = this.items[i], age = x ? s - x.t0 : 0; if (x && (age > x.stay + SHUT || age < -3)) this.items[i] = null;
      let k = 0; if (x && age > -OPEN && age < x.stay + SHUT) { const u = Math.min(1, (age + OPEN) / OPEN), o = Math.max(0, (age - x.stay) / SHUT); k = u * u * (3 - 2 * u) * (1 + 0.12 * Math.exp(-Math.max(0, age) / 0.12) * u) * (1 - o * o); }
      if (!x || k <= 0) { this.A.setXYZW(i, 0, -50, 0, warming ? 0.01 : 0); continue; }
      if (x.kind < 2) this.busy[x.kind] = true;
      this.A.setXYZW(i, x.at.x, x.at.y, x.at.z, x.size * k); this.Q.setXYZW(i, x.q.x, x.q.y, x.q.z, x.q.w); this.B.setXYZW(i, x.kind, x.shape, x.seed, Math.min(1, k));
    }
    this.A.needsUpdate = this.Q.needsUpdate = this.B.needsUpdate = true; this.mesh.visible = warming || this.any;
    // The dancer moves only in the dark between lights: every beat, or every other one of a fast song.
    let i = 0, hi = beats.length; while (i < hi) { const m = (i + hi) >> 1; if (beats[m].t <= s) i = m + 1; else hi = m; }
    const b = beats[i - 1], gap = b && beats[i] ? beats[i].t - b.t : 0.5, every = gap < 0.42 ? 2 : 1, k = Math.floor((i - 1) / every), from = beats[k * every]?.t ?? s;
    if (k !== this.beat) { this.beat = k; this.pose(Math.max(0, k)); }
    this.lit.value.set(0.16 + 0.95 * Math.exp(-Math.max(0, s - from) / 0.3), k % 2 ? 0.8 : -0.8);
  }

  /** Draw what the mirrors and the far views show, before the eyes are drawn: by turns, so never more than one small picture a frame. */
  views(renderer: any, scene: THREE.Object3D, sky: THREE.Object3D, frame: number, all: boolean) {
    const which = all ? [0, 1] : this.busy[0] && this.busy[1] ? [frame % 2] : this.busy[0] ? [0] : this.busy[1] ? [1] : [];
    if (!which.length) return false;
    const was = this.mesh.visible; this.mesh.visible = false;
    for (const i of which) {
      const v = i ? this.there : this.behind;
      if (!i) { v.cam.position.set(0, 0, 0); v.cam.rotation.set(0.06, Math.PI - this.yaw, 0, 'YXZ'); }
      v.cam.updateMatrixWorld(); if (!i) this.turned.value.copy(v.cam.matrixWorldInverse);
      renderer.setRenderTarget(v.things); renderer.render(scene, v.cam); renderer.setRenderTarget(v.sky); renderer.render(sky, v.cam);
    }
    renderer.setRenderTarget(null); this.mesh.visible = was; return true;
  }
}
