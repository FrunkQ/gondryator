// @ts-nocheck -- TSL node typings are too strict for swizzles and number arguments.
// Fire, and ghosts: the parts of a model that are not solid. A model file says where its flames stand
// (FIRES), and every frame each copy in view gets them drawn here, all in one go: a soft tongue of fire
// always turned to the camera, sparks flying off the big ones, and the light they throw on the ground.
// Ghosts (SPIRITS) borrow the placements of a pooled model and draw it as a pale veil instead.

import * as THREE from 'three/webgpu';
import { Fn, attribute, uv, vec2, vec3, vec4, float, mix, max, abs, exp, sin, fract, length, normalize, smoothstep, step, cross, varying, uniform, cameraPosition, mrt, normalWorldGeometry, positionWorld, positionLocal, modelWorldMatrix, hash, If } from 'three/tsl';
import { softSharp } from './noise';
import { instancePosition, instanceSeed, instanceTint, type Instances } from './instancing';
import { QUALITY } from './quality';
import { U } from './shaders';

/** A flame standing at (x, y, z) in its model, `r` across from the middle, `h` tall. */
export interface Fire { x: number; y: number; z: number; r: number; h: number }
/** Model name -> its flames. */
export const FIRES = new Map<string, Fire[]>();
/** Model name -> the shape drawn as a spirit. */
export const SPIRITS = new Map<string, () => THREE.BufferGeometry>();

const MAX = 1400, STRIDE = 8;
const FLAME = 0, POOL = 1, SPARK = 2;

/** Fires that are nobody's: jets and such. x, y, z in the world; life 0..1. */
export interface Jet { x: number; y: number; z: number; r: number; h: number }

export class Fires {
  readonly group = new THREE.Group();
  private array = new Float32Array(MAX * STRIDE);
  private buffer = new THREE.InstancedInterleavedBuffer(this.array, STRIDE, 1);
  private geo = new THREE.InstancedBufferGeometry();
  readonly mesh: THREE.Mesh;
  private n = 0;
  private veil: THREE.Material | null = null;
  private dressed = new Map<THREE.Object3D, THREE.InstancedBufferGeometry>();

  constructor() {
    const g = this.geo;
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([-1, 0, 1, 0, 1, 1, -1, 1], 2));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('fireA', new THREE.InterleavedBufferAttribute(this.buffer, 4, 0));
    g.setAttribute('fireB', new THREE.InterleavedBufferAttribute(this.buffer, 4, 4));
    g.instanceCount = 0;
    this.mesh = new THREE.Mesh(g, fireMaterial());
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    this.group.add(this.mesh);
  }

  private put(x: number, y: number, z: number, r: number, h: number, kind: number, seed: number, far: number) {
    if (this.n >= MAX) return;
    const a = this.array, o = this.n++ * STRIDE;
    a[o] = x; a[o + 1] = y; a[o + 2] = z; a[o + 3] = r; a[o + 4] = h; a[o + 5] = kind; a[o + 6] = seed; a[o + 7] = far;
  }
  private one(x: number, y: number, z: number, r: number, h: number, seed: number, d: number) {
    this.put(x, y, z, r, h, FLAME, seed, d);
    if (r < 0.15) return;
    if (d < 130) this.put(x, 0.12, z, Math.min(16, 2.2 + h * 1.5 + r * 2), 1, POOL, seed, d);
    const sparks = d < 90 ? Math.round(Math.min(9, 2 + h) * QUALITY.particles) : 0;
    for (let k = 0; k < sparks; k++) this.put(x, y + h * 0.35, z, r, h, SPARK, (seed + k * 0.137) % 1, d);
  }

  /** `rides`: the groups of pooled models now in view. */
  update(rides: THREE.Object3D[], camX: number, jets: Jet[] = []) {
    this.n = 0;
    for (const j of jets) this.one(j.x, j.y, j.z, j.r, j.h, (Math.abs(j.x * 0.37 + j.z * 0.11)) % 1, Math.hypot(j.x - camX, j.z));
    for (const ride of rides) {
      const flip = ride.scale.z;
      for (const mesh of ride.children) {
        const inst = mesh.userData.instances as Instances | undefined;
        if (!inst || !inst.count) continue;
        if (SPIRITS.has(mesh.name)) this.dress(mesh as THREE.Mesh, inst);
        const fires = FIRES.get(mesh.name);
        if (!fires) continue;
        const a = inst.array;
        for (let i = 0; i < inst.count; i++) {
          const o = i * 16, px = a[o + 3], pz = a[o + 11], d = Math.hypot(px - camX, pz);
          if (px - camX < -160 || d > 700) continue;
          const sx = Math.hypot(a[o], a[o + 8]), sy = a[o + 5];
          fires.forEach((f, k) => {
            if (f.h * sy < d * 0.006) return; // (too small to see)
            this.one(px + a[o] * f.x + a[o + 2] * f.z, a[o + 7] + sy * f.y, (pz + a[o + 8] * f.x + a[o + 10] * f.z) * flip, f.r * sx, f.h * sy, (a[o + 15] + k * 0.31) % 1, d);
          });
        }
      }
    }
    this.geo.instanceCount = this.n;
    this.mesh.visible = this.n > 0;
    if (this.n) { this.buffer.clearUpdateRanges(); this.buffer.addUpdateRange(0, this.n * STRIDE); this.buffer.needsUpdate = true; }
    for (const [mesh, g] of this.dressed) g.instanceCount = (mesh.userData.instances as Instances).count;
  }

  private dress(mesh: THREE.Mesh, inst: Instances) {
    if (this.dressed.has(mesh)) return;
    const shape = SPIRITS.get(mesh.name)!(), g = new THREE.InstancedBufferGeometry();
    for (const k of ['position', 'normal', 'color']) g.setAttribute(k, shape.getAttribute(k));
    g.index = shape.index;
    for (let k = 0; k < 4; k++) g.setAttribute('inst' + k, mesh.geometry.getAttribute('inst' + k));
    g.instanceCount = inst.count;
    const veil = new THREE.Mesh(g, this.veil ??= veilMaterial());
    veil.frustumCulled = false;
    veil.renderOrder = 5;
    mesh.add(veil);
    this.dressed.set(mesh, g);
  }
}

function fireMaterial() {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
  const A = attribute('fireA', 'vec4'), B = attribute('fireB', 'vec4');
  const kind = B.y, seed = B.z, t = U.showTime;
  const vk = varying(kind, 'vFireKind'), vs = varying(seed, 'vFireSeed'), tall = varying(B.x.div(A.w), 'vFireTall');
  const age = fract(t.mul(seed.mul(0.4).add(0.35)).add(seed.mul(17))), vAge = varying(age, 'vFireAge');
  m.positionNode = Fn(() => {
    const at = A.xyz, q = attribute('position', 'vec3');
    const to = cameraPosition.sub(at), side = normalize(vec3(to.z, 0, to.x.negate()));
    // (Fires jump on the kick; each breathes at its own pace as well.)
    const h = B.x.mul(sin(t.mul(3.1).add(seed.mul(40))).mul(0.06).add(1.18).add(U.kick.mul(0.16)));
    const flame = at.add(side.mul(q.x.mul(A.w).mul(1.75))).add(vec3(0, q.y.mul(h).sub(A.w.mul(0.12)), 0));
    const pool = at.add(vec3(q.x.mul(A.w), 0, q.y.mul(2).sub(1).mul(A.w)));
    const w = vec2(sin(age.mul(9).add(seed.mul(60))), sin(age.mul(7).add(seed.mul(90)))).mul(A.w).mul(age.mul(1.2).add(0.4));
    const s = float(0.022).add(length(to).mul(0.0011)), up = age.mul(B.x.mul(1.4).add(2.5));
    const spark = at.add(vec3(w.x.sub(age.mul(age).mul(1.5)), up, w.y)).add(side.mul(q.x.mul(s))).add(vec3(0, q.y.mul(2).sub(1).mul(s.mul(1.7)), 0));
    return mix(mix(flame, pool, step(0.5, kind)), spark, step(1.5, kind));
  })();
  const col = Fn(() => {
    const u = uv().toVar(), D = varying(B.w, 'vFireFar'), out = vec3(0).toVar();
    If(vk.lessThan(0.5), () => {
      const v = u.y, k = tall.clamp(1.2, 7), rise = t.mul(0.62);
      const n1 = softSharp(vec2(u.x.mul(0.16).add(vs.mul(7)), v.mul(0.13).mul(k).sub(rise.mul(0.55)))).r, n2 = softSharp(vec2(u.x.mul(0.34).add(vs.mul(3)), v.mul(0.24).mul(k).sub(rise))).g;
      const x = u.x.mul(1.75).add(n1.sub(0.5).mul(v.mul(2.6).add(0.15)));
      const w = smoothstep(-0.12, 0.16, v).mul(float(1).sub(v).max(0).pow(0.62)).mul(1.02).add(0.02);
      const body = float(1).sub(abs(x).div(w)).sub(n2.mul(v.mul(1.5).add(0.22))).add(0.12).toVar();
      const a = smoothstep(0, 0.3, body).mul(smoothstep(1, 0.8, v)), heat = body.mul(1.35).add(float(0.35).sub(v.mul(0.5)));
      const c = mix(mix(vec3(0.75, 0.05, 0.004), vec3(1.5, 0.36, 0.03), smoothstep(0.05, 0.5, heat)), vec3(2.3, 1.45, 0.55), smoothstep(0.5, 1.05, heat));
      out.assign(c.mul(a).mul(1.15));
    }).ElseIf(vk.lessThan(1.5), () => {
      const r = length(vec2(u.x, u.y.mul(2).sub(1)));
      out.assign(vec3(0.62, 0.17, 0.03).mul(exp(r.mul(r).mul(-5)).sub(0.0067).max(0)).mul(0.33).mul(softSharp(vec2(t.mul(0.5), vs)).r.mul(0.5).add(0.72)));
    }).Else(() => {
      const r = length(vec2(u.x, u.y.mul(2).sub(1)));
      out.assign(vec3(2.4, 0.8, 0.15).mul(smoothstep(1, 0.1, r)).mul(smoothstep(0, 0.08, vAge)).mul(smoothstep(1, 0.5, vAge)));
    });
    return out.mul(exp(D.mul(-0.0035)));
  })();
  m.colorNode = col;
  m.mrtNode = mrt({ emissive: vec4(col.mul(0.32), 1) });
  return m;
}

/** A spirit: brightest at its edges, thinning to nothing at the hem, always slowly billowing. */
function veilMaterial() {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide });
  const y = varying(attribute('position', 'vec3').y, 'vVeilY');
  m.positionNode = Fn(() => {
    const p = instancePosition().toVar(), h = attribute('position', 'vec3').y, loose = smoothstep(3.6, 1.2, h), t = U.showTime.mul(1.4).add(instanceSeed.mul(50));
    p.x.addAssign(sin(t.add(h.mul(1.9))).mul(0.32).mul(loose).add(sin(t.mul(0.6)).mul(0.25)));
    p.z.addAssign(sin(t.mul(0.8).add(h.mul(2.3))).mul(0.22).mul(loose));
    p.y.addAssign(sin(t.mul(0.7)).mul(0.28).add(U.kick.mul(0.18)));
    return p;
  })();
  const V = normalize(cameraPosition.sub(positionWorld)), face = abs(V.dot(normalize(normalWorldGeometry))), D = length(cameraPosition.sub(positionWorld));
  const rim = float(1).sub(face).pow(1.6), fold = softSharp(vec2(positionWorld.x.sub(positionWorld.z).mul(0.12).add(instanceSeed.mul(9)), y.mul(0.05).sub(U.showTime.mul(0.05)))).r;
  const dark = attribute('color', 'vec3').x; // eyes and mouth are black in the model
  const col = mix(vec3(0.12, 0.36, 0.42), vec3(0.72, 0.98, 0.92), rim).mul(rim.mul(0.85).add(0.2)).mul(fold.mul(0.8).add(0.45)).mul(instanceTint).mul(U.kick.mul(0.35).add(0.95));
  const cloth = step(0.3, dark), a = rim.mul(0.5).add(fold.mul(0.3)).add(0.12).mul(smoothstep(1.35, 2.7, y)).mul(exp(D.mul(-0.004)));
  m.colorNode = mix(vec3(0.004, 0.012, 0.016), col.mul(1.7), cloth);
  m.opacityNode = mix(float(0.9).mul(exp(D.mul(-0.004))), a, cloth);
  m.mrtNode = mrt({ emissive: vec4(col.mul(0.4).mul(cloth), 1) });
  return m;
}
void max; void cross; void uniform; void positionLocal; void modelWorldMatrix; void hash;
