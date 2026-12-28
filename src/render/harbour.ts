// The harbour: where the land ends at the water of a crossing (crossing.ts) there is a quay, not a beach.
// A granite wall runs out from the line with the fishing fleet tied along it, a sea wall stands beside
// the train the whole way over, a jetty arrives on each downbeat, and at the far quay the harbour light
// comes into view on the very hit that brings the drums back.
//
// The trick that keeps it on the beat: everything laid along a shore's slanted line (x - slope * depth
// constant) comes into view whole, at every depth at once.

import * as THREE from 'three/webgpu';
import { sampleEnvelope, type Score } from '../score/types';
import type { Crossed, Crossing } from './crossing';
import type { Lamp } from './crossing';
import { Pools, type PooledObject } from './pool';
import type { CameraRig } from './rig';
import { QUALITY } from './quality';
import { U } from './shaders';

/** Metres out: the middle of the sea wall, and where the quay stops (the hills cover the rest). */
export const SEA_WALL = 7.6;
const QUAY_FROM = 7.85, BAY = 12, WALL = 6;
const FLEET = ['trawler-blue', 'workboat', 'trawler-red', 'yacht', 'trawler-green', 'workboat', 'trawler-blue'];
const FLEET_AT = [15, 25.5, 36, 48.5, 62, 78, 98];

interface Piece { o: PooledObject; bob: number }

export class Harbour {
  readonly pools = new Pools(70);
  private placed = new Map<string, Piece>();
  private keep = new Set<string>();
  private phase = 0;
  private last = 0;
  score: Score | null = null;

  constructor(private crossing: Crossing, private rig: CameraRig) {
    this.pools.warm(['sea-wall-bay', 'quay-bay', 'quay-drum', 'quay-lamp', 'pots', 'jetty', 'harbour-light', ...new Set(FLEET)]);
  }

  /** `u`: along the line where the piece comes into view; `d`: metres out. `way`: 1 runs out from the line facing the way we go, -1 the other. */
  private put(key: string, model: string, u: number, d: number, way: 0 | 1 | -1 = 0, sx = 1, bob = 0) {
    this.keep.add(key);
    if (this.placed.has(key)) return;
    const o = this.pools.acquire(model);
    if (!o) return;
    const k = this.crossing.slope;
    o.x = u + k * d; o.z = -d; o.y = 0; o.sx = sx; o.sy = o.sz = 1;
    o.rotY = way === 0 ? 0 : way > 0 ? Math.atan2(1, k) : Math.atan2(-1, -k);
    this.pools.write(o);
    this.placed.set(key, { o, bob });
  }

  update(s: number, trainX: number) {
    const cr = this.crossing, k = cr.slope, dt = Math.min(0.1, Math.max(0, s - this.last));
    this.last = s;
    this.keep.clear();
    const ahead = trainX + 330, behind = trainX - 45;
    const near = (x: number, pad = 0) => x > behind - pad && x < ahead + pad;
    for (const c of cr.list) {
      if (c.xb + 420 * Math.max(0, k) < behind || c.xa > ahead) continue;
      const id = Math.round(c.xa);
      // Beside the line: whole bays, stretched a touch so that the last one fits.
      const from = c.xa + k * SEA_WALL, n = Math.max(1, Math.round((c.xb - c.xa) / WALL)), w = (c.xb - c.xa) / n;
      // (It runs on past the quays at both ends, in front of their flanks.)
      for (let i = Math.max(-5, Math.floor((behind - from) / w)); i < n + 5 && from + i * w < trainX + 130; i++) this.put(`${id}w${i}`, 'sea-wall-bay', c.xa + (i + 0.5) * w, SEA_WALL, 0, w / WALL);
      // The two quays, running out to the hills.
      const run = BAY / Math.hypot(1, k);
      for (let i = 0; i < 20; i++) {
        const d = QUAY_FROM + (i + 0.5) * run;
        if (near(c.xa + k * d, 30)) this.put(`${id}a${i}`, 'quay-bay', c.xa, d, 1);
        if (near(c.xb + k * d, 30)) this.put(`${id}b${i}`, 'quay-bay', c.xb, d, -1);
      }
      if (near(c.xa + k * 9)) this.put(`${id}d0`, 'quay-drum', c.xa - 0.6, 8.9);
      if (near(c.xb + k * 9)) this.put(`${id}d1`, 'quay-drum', c.xb + 0.6, 8.9);
      const boats = QUALITY.level >= 2 ? FLEET.length : 4;
      for (let i = 0; i < boats; i++) {
        const big = FLEET[i].startsWith('trawler'), d = FLEET_AT[i];
        if (near(c.xa + k * d)) this.put(`${id}f${i}`, FLEET[i], c.xa + 0.5 + (big ? 2.4 : 1.4), d, 1, 1, i + 1);
      }
      for (let i = 0; i < 5; i++) {
        const d = 14 + i * 17;
        if (near(c.xa + k * d)) this.put(`${id}l${i}`, 'quay-lamp', c.xa - 2.4, d);
        if (near(c.xb + k * d)) this.put(`${id}m${i}`, 'quay-lamp', c.xb + 2.4, d + 6);
        if (i < 3 && near(c.xa + k * d)) this.put(`${id}p${i}`, 'pots', c.xa - 4, d + 7, 1);
      }
      if (near(c.xb + k * 26)) this.put(`${id}h`, 'harbour-light', c.xb + 3.2, 27);
      // A jetty on the downbeats, but only open water over the last bar, so that the drop has room.
      const step = c.bar < 1.7 || QUALITY.level < 2 ? 2 : 1;
      for (let i = 1; c.a + i * step * c.bar < c.b - 1.2 * c.bar; i++) {
        const x = this.rig.travel(c.a + i * step * c.bar);
        if (near(x + k * 31, 30)) this.put(`${id}j${i}`, 'jetty', x, 31, 1);
      }
    }
    for (const [key, p] of this.placed) if (!this.keep.has(key)) { this.pools.release(p.o); this.placed.delete(key); }
    this.pools.group.visible = this.placed.size > 0;
    if (!this.placed.size) return;
    // The fleet rides the swell, and the bass is the swell.
    const bass = this.score ? sampleEnvelope(this.score.envelopes.bass, s) : 0;
    this.phase += dt * (0.9 + 2.4 * bass);
    for (const p of this.placed.values()) if (p.bob) {
      p.o.y = 0.02 + (0.045 + 0.03 * bass) * Math.sin(this.phase + p.bob * 1.9);
      this.pools.write(p.o);
    }
    this.pools.flush();
  }

  /** The quay's lamps and cabin lights, for the water to mirror. */
  lamps(out: Lamp[]) {
    const n = U.night.value;
    if (n < 0.02) return;
    for (const { o } of this.placed.values()) {
      const [y, r, g, b] = o.model === 'quay-lamp' ? [5.75, 2.4, 1.25, 0.45] : o.model === 'quay-drum' ? [5.1, 2.4, 1.25, 0.45] : o.model === 'jetty' ? [3.3, 1.8, 0.95, 0.35]
        : o.model === 'harbour-light' ? [11.3, 3.2, 2.2, 1.1] : o.model.startsWith('trawler') ? [3.05, 1.7, 0.9, 0.35] : [0, 0, 0, 0];
      if (!y) continue;
      const end = o.model === 'jetty' ? 15.4 : 0;
      out.push({ x: o.x + end * Math.cos(o.rotY), y, z: o.z - end * Math.sin(o.rotY), r: r * n, g: g * n, b: b * n });
    }
  }
}

/** How high the ground stands at a spot near a quay: up the ramp, across the setts. */
export function standing(list: Crossed[], slope: number, x: number, d: number): number {
  if (d < QUAY_FROM) return 0;
  const u = x - slope * d;
  for (const c of list) {
    const inland = u < c.xa ? c.xa - u : u > c.xb ? u - c.xb : 0;
    if (inland > 0 && inland < 26 && d < 240) return 1.5 * Math.min(1, (26 - inland) / 12);
  }
  return 0;
}
