// The river: through one part of the song that keeps its drums, a river swings in from the hills and runs
// beside the line. A bridge strides over the train and across it on every second downbeat, and its arches
// close into circles in the water. (The water itself is the crossing's sheet, cut to this shape: crossing.ts.)
//
// Like the harbour's quays, a bridge lies along the slanted line that comes into view all at once, so it
// arrives whole on its beat.

import * as THREE from 'three/webgpu';
import type { Score } from '../score/types';
import { FAR_SIDE, MOUTH, type Crossed, type Crossing } from './crossing';
import { Pools, type PooledObject } from './pool';
import type { CameraRig } from './rig';
import { QUALITY } from './quality';

const WALL = 7.6, BAY = 6, FAR_BAY = 12;
/** The bridges, in the order the water knows them by (crossing.ts mirrors each kind). */
export const BRIDGES = ['bridge-stone', 'bridge-bow', 'bridge-truss', 'bridge-foot'];

export class River {
  readonly pools = new Pools(60);
  private placed = new Map<string, PooledObject>();
  private keep = new Set<string>();
  private spans: { x: number; kind: number }[] = [];
  private laidFor = '';
  score: Score | null = null;

  constructor(private crossing: Crossing, private rig: CameraRig) {
    this.pools.warm([...BRIDGES, 'river-wall', 'embankment', 'plane-tree']);
  }

  private put(key: string, model: string, x: number, d: number, turn = 0, sx = 1, scale = 1) {
    this.keep.add(key);
    if (this.placed.has(key)) return;
    const o = this.pools.acquire(model);
    if (!o) return;
    o.x = x; o.z = -d; o.y = 0; o.sx = sx * scale; o.sy = o.sz = scale; o.rotY = turn;
    this.pools.write(o);
    this.placed.set(key, o);
  }

  /** Where this river's bridges stand: every second bar line, a grand one to begin each four bars, no two alike in a row. */
  private lay(c: Crossed) {
    const key = `${c.xa} ${c.xb} ${this.score?.beats.length}`;
    if (key === this.laidFor) return;
    this.laidFor = key; this.spans = [];
    const downs = (this.score?.beats ?? []).filter(b => b.downbeat && b.t > c.a + 0.5 * c.bar && b.t < c.b - 0.9 * c.bar), every = c.bar < 1.5 ? 4 : 2;
    let n = 0;
    downs.forEach((b, i) => { if ((i + 1) % every === 0) { this.spans.push({ x: this.rig.travel(b.t), kind: n % 2 ? [1, 3][(n >> 1) % 2] : [0, 2][(n >> 1) % 2] }); n++; } });
  }

  update(trainX: number) {
    const cr = this.crossing, k = cr.slope, ahead = trainX + 300, behind = trainX - 50;
    this.keep.clear();
    const c = cr.river;
    if (c) {
      this.lay(c);
      const near = (x: number, pad = 0) => x > behind - pad && x < ahead + pad, id = Math.round(c.xa);
      // The parapet beside the line, running on a little past the river at both ends.
      const from = c.xa + k * WALL, n = Math.max(1, Math.round((c.xb - c.xa) / BAY)), w = (c.xb - c.xa) / n;
      for (let i = Math.max(-4, Math.floor((behind - from) / w)); i < n + 4 && from + i * w < trainX + 130; i++) this.put(`${id}w${i}`, 'river-wall', from + (i + 0.5) * w, WALL, 0, w / BAY);
      // The embankment on the far side, between the two places where the river comes from the hills and goes back; planes along it.
      const a = c.xa + MOUTH + k * FAR_SIDE, b = c.xb - MOUTH + k * FAR_SIDE, m = Math.max(1, Math.round((b - a) / FAR_BAY)), v = (b - a) / m;
      for (let i = Math.max(0, Math.floor((behind - a) / v)); i < m && a + i * v < ahead; i++) {
        const x = a + (i + 0.5) * v;
        this.put(`${id}e${i}`, 'embankment', x, FAR_SIDE, 0, v / FAR_BAY);
        if (!this.spans.some(q => Math.abs(q.x + k * (FAR_SIDE + 4) - x) < 9)) this.put(`${id}t${i}`, 'plane-tree', x, FAR_SIDE + 3.6, i * 2.4, 1, 0.72 + ((i * 37) % 10) * 0.02);
      }
      this.spans.forEach((q, i) => { if (near(q.x + k * 30, 30)) this.put(`${id}b${i}`, BRIDGES[q.kind], q.x, 0, Math.atan2(1, k)); });
      // The water mirrors the nearest of them.
      const seen = this.spans.filter(q => q.x > trainX - 60 - 60 * k && q.x < trainX + 200).sort((p, q) => Math.abs(p.x - trainX) - Math.abs(q.x - trainX));
      cr.setBridges(seen.slice(0, QUALITY.level < 1 ? 1 : 3));
    }
    for (const [key, o] of this.placed) if (!this.keep.has(key)) { this.pools.release(o); this.placed.delete(key); }
    this.pools.group.visible = this.placed.size > 0;
    if (this.placed.size) this.pools.flush();
  }
}
