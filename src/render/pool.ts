// Instance pools: one mesh per model, fixed capacity, no allocation per frame, all on one shader build
// (instancing.ts).

import * as THREE from 'three/webgpu';
import { getModel } from './models';
import { makeLeafMaterial, makeSceneryMaterial, makePlainMaterial } from './shaders';
import { FLAGS } from './flags';
import { QUALITY } from './quality';
import { Instances } from './instancing';
import { perf } from '../ui/frames';

export interface PooledObject {
  model: string;
  slot: number; // index inside the instanced mesh, -1 when free
  // World placement.
  x: number; y: number; z: number;
  sx: number; sy: number; sz: number;
  rotY: number;
  color: THREE.Color;
  // Animation
  grow: number; // 0..1 spawn-in animation progress (1 = done)
  /** 0 folded flat on the ground .. 1 standing: the page turn, and pop-ups (spawner.ts). */
  fold: number;
  vx: number; // world velocity along x (moving objects like the passing train)
  t0: number; // show time the x refers to (for movers)
  // Bookkeeping for the spawner
  tag: number;
  /** 0..1, its own for as long as it stands: makes each copy of a model look different. */
  seed: number;
}

/** Models that hang from the land overhead (underside.ts): how high it is, and how far the world has turned over (0 hanging .. 1 upright). */
export const HANG = { h: 11, k: 0 };
let sharedScenery: THREE.Material | undefined, sharedLeaf: THREE.Material | undefined;
/** Steps round 0..1 so that neighbours never get close seeds (the golden ratio). */
let nextSeed = 0;

export class Pools {
  readonly group = new THREE.Group();
  private meshes = new Map<string, Instances>();
  private owners = new Map<string, PooledObject[]>();
  private material: THREE.Material;
  private capacity: number;
  private free: PooledObject[] = [];

  /** `other`: a material of its own for some models (the drawn worlds, render/craft.ts). */
  constructor(capacity = 160, material?: THREE.Material, private leaf: THREE.Material | undefined = FLAGS.procedural ? (sharedLeaf ??= makeLeafMaterial()) : undefined, private other?: (model: string) => THREE.Material | null) {
    this.capacity = capacity;
    this.material = material ?? (sharedScenery ??= FLAGS.procedural ? makeSceneryMaterial() : makePlainMaterial());
  }

  private mesh(model: string): Instances {
    let m = this.meshes.get(model);
    if (!m) {
      const cap = model === 'fence-post' || model === 'marker-post' || model === 'vine-stake' || model === 'catenary-pole' ? this.capacity * 2 : this.capacity;
      m = new Instances(getModel(model), this.other?.(model) ?? this.material, cap, this.leaf);
      m.mesh.name = model;
      m.mesh.castShadow = true;
      m.mesh.receiveShadow = true;
      this.meshes.set(model, m);
      this.owners.set(model, []);
      this.group.add(m.mesh);
    }
    return m;
  }

  /** Pre-create meshes so the first spawn of a model does not hitch. */
  warm(models: string[]) { for (const m of models) this.mesh(m); }

  acquire(model: string): PooledObject | null {
    const m = this.mesh(model);
    const owners = this.owners.get(model)!;
    if (m.count >= m.capacity) return null;
    const o = this.free.pop() ?? {
      model, slot: -1, x: 0, y: 0, z: 0, sx: 1, sy: 1, sz: 1, rotY: 0, color: new THREE.Color(1, 1, 1), grow: 1, fold: 1, vx: 0, t0: 0, tag: 0, seed: 0,
    };
    o.model = model;
    if (!m.mesh.userData.used) { m.mesh.userData.used = true; perf.mark(`first ${model}`); }
    o.slot = m.count;
    o.grow = 1; o.fold = 1; o.vx = 0; o.t0 = 0; o.rotY = 0; o.y = 0;
    o.seed = nextSeed = (nextSeed + 0.61803399) % 1;
    o.color.setRGB(1, 1, 1);
    owners[o.slot] = o;
    m.count++;
    return o;
  }

  release(o: PooledObject) {
    if (o.slot < 0) return;
    const m = this.meshes.get(o.model)!;
    const owners = this.owners.get(o.model)!;
    const last = m.count - 1;
    if (o.slot !== last) {
      const moved = owners[last];
      owners[o.slot] = moved;
      moved.slot = o.slot;
      this.write(moved);
    }
    owners.length = last;
    m.count = last;
    o.slot = -1;
    this.free.push(o);
  }

  /** The same object in another costume: it keeps its place, its turn and its seed. */
  swap(o: PooledObject, model: string): PooledObject | null {
    if (o.model === model) return o;
    const { x, y, z, sx, sy, sz, rotY, grow, fold, vx, t0, seed } = o, color = o.color.clone();
    this.release(o);
    const n = this.acquire(model);
    if (!n) return null;
    Object.assign(n, { x, y, z, sx, sy, sz, rotY, grow, fold, vx, t0, seed });
    n.color.copy(color);
    return n;
  }

  /** Set down again everything that hangs: the land it hangs from is on the move. */
  rehang() { for (const [name, list] of this.owners) if (name.startsWith('under-')) for (const o of list) this.write(o); }

  write(o: PooledObject) {
    const g = o.grow >= 1 ? 1 : easeOutBack(o.grow);
    if (o.model.startsWith('under-')) {
      // Turned about the line of sight (not mirrored), so that its lighting stays right; flat at the half-way point.
      const up = 2 * HANG.k - 1, way = up < 0 ? -1 : 1, big = Math.max(0.001, g);
      this.meshes.get(o.model)!.set(o.slot, o.x, HANG.h * (1 - HANG.k) + o.y * up, o.z, way * o.sx * big, way * o.sy * Math.max(0.001, g * o.fold * Math.abs(up)), o.sz * big, o.rotY, o.color, o.seed);
      return;
    }
    this.meshes.get(o.model)!.set(o.slot, o.x, o.y, o.z, o.sx * Math.max(0.001, g), o.sy * Math.max(0.001, g * o.fold), o.sz * Math.max(0.001, g), o.rotY, o.color, o.seed);
  }

  flush() {
    for (const m of this.meshes.values()) {
      m.flush();
      if (!m.sprays || !m.count) continue;
      // Leaves: as many as the nearest copy needs, and the machine can take.
      let near = 1e9;
      for (let i = 0; i < m.count; i++) near = Math.min(near, Math.abs(m.array[i * 16 + 11]));
      m.leaves = QUALITY.leaves * THREE.MathUtils.clamp(Math.round(340 / near) / 10, 0.3, 1);
    }
  }

  get activeCount() {
    let n = 0;
    for (const m of this.meshes.values()) n += m.count;
    return n;
  }
}

function easeOutBack(x: number) {
  const c1 = 1.4, c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}
