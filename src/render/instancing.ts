// @ts-nocheck -- TSL node typings are too strict for swizzles and number arguments.
// Instancing that shares its shader. three builds a new shader for every InstancedMesh (the instance
// buffer's name is part of the code), so a hundred models meant hundreds of builds of one and the same
// material: most of the wait at the station, and a hitch the first time each model came into view.
// Here every model's placements are ordinary geometry attributes with fixed names, so all of them, and
// every model added later, use the one build.
//
// Each instance is 16 floats: a 3x4 matrix by rows, then a tint (rgb) and a seed (0..1) that the
// materials use to make every copy of a model look a little different.

import * as THREE from 'three/webgpu';
import { attribute, vec3, vec4, dot, Fn, positionGeometry, normalGeometry, normalLocal, varying, sqrt } from 'three/tsl';

const STRIDE = 16;
const row = (k: number) => attribute('inst' + k, 'vec4');

/** The instance's tint and seed, in the fragment shader. */
export const instanceTint = varying(row(3).xyz, 'vInstTint');
export const instanceSeed = varying(row(3).w, 'vInstSeed');
/** How far the instance is stretched along each of its own axes: patterns drawn at true size need it. */
export const instanceSize = varying(sqrt(vec3(row(0).x.mul(row(0).x).add(row(2).x.mul(row(2).x)), row(1).y.mul(row(1).y), row(0).z.mul(row(0).z).add(row(2).z.mul(row(2).z)))), 'vInstSize');

/** Model space to the mesh's space, for the instance being drawn; sets the normal as it goes. */
export const placeInstance = Fn(([p]) => {
  const a = row(0), b = row(1), c = row(2);
  const X = vec3(a.x, b.x, c.x), Y = vec3(a.y, b.y, c.y), Z = vec3(a.z, b.z, c.z);
  // (Divide by each axis's squared length: right for a turn with a different stretch on each axis.)
  const n = normalGeometry.div(vec3(dot(X, X), dot(Y, Y), dot(Z, Z)).max(1e-9));
  normalLocal.assign(X.mul(n.x).add(Y.mul(n.y)).add(Z.mul(n.z)).normalize());
  const q = vec4(p, 1);
  return vec3(dot(a, q), dot(b, q), dot(c, q));
});
/** The position to start from in a material's positionNode. */
export const instancePosition = () => placeInstance(positionGeometry);

/** A mesh drawn many times, whose material uses placeInstance. */
export class Instances {
  readonly mesh: THREE.Mesh;
  readonly array: Float32Array;
  private buffer: THREE.InstancedInterleavedBuffer;
  private geo: THREE.InstancedBufferGeometry;
  readonly sprays: number;

  constructor(model: THREE.BufferGeometry, material: THREE.Material, readonly capacity: number, leaf?: THREE.Material) {
    this.array = new Float32Array(capacity * STRIDE);
    this.buffer = new THREE.InstancedInterleavedBuffer(this.array, STRIDE, 1);
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    const g = this.geo = new THREE.InstancedBufferGeometry();
    for (const [k, v] of Object.entries(model.attributes)) g.setAttribute(k, v);
    g.index = model.index;
    for (let k = 0; k < 4; k++) g.setAttribute('inst' + k, new THREE.InterleavedBufferAttribute(this.buffer, 4, k * 4));
    g.instanceCount = 0;
    this.sprays = model.userData.sprays ?? 0;
    this.mesh = new THREE.Mesh(g, material);
    // The leaves are drawn by a mesh of their own, from the same vertices and placements.
    if (this.sprays && leaf) {
      const solid = g.getAttribute('position').count - this.sprays;
      const l = this.leafGeo = new THREE.InstancedBufferGeometry();
      for (const [k, v] of Object.entries(g.attributes)) l.setAttribute(k, v as THREE.BufferAttribute);
      l.instanceCount = 0;
      g.setDrawRange(0, solid);
      l.setDrawRange(solid, this.sprays);
      const crown = new THREE.Mesh(l, leaf);
      crown.frustumCulled = false;
      crown.castShadow = crown.receiveShadow = true;
      this.mesh.add(crown);
    }
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.userData.instances = this;
  }

  /** Draw this share of the model's leaves (0..1); everything else always shows. */
  set leaves(k: number) {
    if (!this.leafGeo) return;
    this.leafGeo.setDrawRange(this.geo.getAttribute('position').count - this.sprays, Math.round(this.sprays * k / 6) * 6);
  }
  private leafGeo: THREE.InstancedBufferGeometry | null = null;

  /** Draw only this share of the model's triangles (for grass: any first part of a tuft is a thinner tuft). */
  thin(k: number) { this.geo.setDrawRange(0, Math.round(this.geo.getAttribute('position').count * k / 3) * 3); }

  get count() { return this.geo.instanceCount; }
  set count(n: number) { this.geo.instanceCount = n; if (this.leafGeo) this.leafGeo.instanceCount = n; this.mesh.visible = n > 0; }

  /** A turn about y, a scale and a place, with a tint and a seed. */
  set(i: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, rotY: number, tint: THREE.Color, seed: number) {
    const a = this.array, o = i * STRIDE, c = Math.cos(rotY), s = Math.sin(rotY);
    a[o] = c * sx; a[o + 1] = 0; a[o + 2] = s * sz; a[o + 3] = x;
    a[o + 4] = 0; a[o + 5] = sy; a[o + 6] = 0; a[o + 7] = y;
    a[o + 8] = -s * sx; a[o + 9] = 0; a[o + 10] = c * sz; a[o + 11] = z;
    a[o + 12] = tint.r; a[o + 13] = tint.g; a[o + 14] = tint.b; a[o + 15] = seed;
  }

  /** Send the instances in use (and only those) to the graphics card. */
  flush() {
    if (!this.geo.instanceCount) return;
    this.buffer.clearUpdateRanges();
    this.buffer.addUpdateRange(0, this.geo.instanceCount * STRIDE);
    this.buffer.needsUpdate = true;
  }
  /** (The model's own vertices belong to every mesh that uses it, so only the placements go.) */
  dispose() { this.geo.dispose(); this.leafGeo?.dispose(); }
}
