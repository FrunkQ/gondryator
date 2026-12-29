// @ts-nocheck -- TSL node typings are too strict for swizzles and number arguments.
// What the train's other window shares between its worlds (render/otherside.ts): the clean edge that
// sweeps one world off and the next one on, like a page turning, and the pop-up book's own sky and floor.

import * as THREE from 'three/webgpu';
import { uniform, float, vec2, vec3, vec4, Fn, Discard, positionWorld, cameraPosition, mix, smoothstep, step, sin, abs, fract, floor, hash, max, min, atan, length, exp, dot, mx_noise_float, screenCoordinate } from 'three/tsl';
import { U } from './shaders';

/** Angles round from straight out of the far window, + ahead. Beyond the edge of the view either way. */
export const SWEEP = 1.62;

/** One world's share of the far view: it shows where `from` < angle < `to`. */
export class Region {
  from = uniform(SWEEP); to = uniform(SWEEP);
  get shows() { return this.from.value < this.to.value - 1e-3; }
  /** 0..1: how much of the view it has. */
  get share() { return Math.max(0, this.to.value - this.from.value) / (2 * SWEEP); }
}
/** The angle of the point being drawn. */
export const farAngle = () => { const q = positionWorld.sub(cameraPosition); return atan(q.x, q.z.max(0.001)); };

/** Shared with the ground (which opens where the world has none) and the effects (which leave a world its own sky). */
export const FAR = {
  /** Where there is no ground at all: out among the planets. */
  open: new Region(),
  /** Where that is among the stars. */
  space: new Region(),
  book: new Region(),
  /** 0..1: this side has a sky of its own that the trip look's sunburst must leave alone. */
  own: uniform(0),
};
/** The light from below on a village that hangs overhead (underside.ts). */
export const UNDER = uniform(0);
/** The pop-up book: `ink` 0 pencil .. 1 full colour; `sun` 0 down .. 1 up; `lamp` the light the page has of its own at night. */
export const PAPER = { ink: uniform(1), sun: uniform(0.2), lamp: uniform(0) };

export const CREAM = vec3(0.80, 0.66, 0.43), PENCIL = vec3(0.05, 0.06, 0.11);
const HAZE = vec3(0.86, 0.74, 0.52);
const grainOf = (p: any) => mx_noise_float(p.mul(3.1)).mul(0.5).add(mx_noise_float(p.mul(9.7)).mul(0.5));

/** The sheet the sky is printed on, with torn-paper clouds at three depths and a paper sun. */
export function makePaperSky(): THREE.MeshBasicNodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, fog: false });
  m.colorNode = Fn(() => {
    const d = positionWorld.sub(cameraPosition).normalize(), a = atan(d.x, d.z.max(0.001)), e = d.y.div(length(d.xz).max(0.001));
    Discard(a.lessThan(FAR.book.from).or(a.greaterThan(FAR.book.to)));
    const p = vec2(a, e), fibre = grainOf(vec2(screenCoordinate.x, screenCoordinate.y).mul(0.13)).mul(0.02);
    const c = mix(HAZE, vec3(0.12, 0.40, 0.55), smoothstep(0.0, 0.6, e)).toVar();
    // Each thing on the sheet: a white torn edge round it, and its soft shadow on whatever is behind.
    const stick = (dist: any, shade: any, col: any, rim: number) => {
      c.mulAssign(smoothstep(0.035, -0.01, shade).mul(0.2).oneMinus());
      c.assign(mix(c, vec3(0.93, 0.91, 0.85), smoothstep(0.0015, -0.0015, dist)));
      c.assign(mix(c, col, smoothstep(0.0015, -0.0015, dist.add(rim))));
    };
    const sunAt = vec2(-0.34, mix(-0.3, 0.34, PAPER.sun)), sunD = (q: any) => { const v = q.sub(sunAt), r = length(v), w = atan(v.y, v.x); return r.sub(0.15).sub(abs(fract(w.mul(16 / 6.28318)).sub(0.5)).mul(0.07)); };
    stick(sunD(p), sunD(p.add(vec2(-0.02, 0.025))), mix(CREAM, mix(vec3(0.9, 0.52, 0.1), vec3(0.95, 0.68, 0.2), step(length(p.sub(sunAt)), 0.12)), PAPER.ink), 0.006);
    const layer = (q0: any, k: number, y: number, speed: number, col: any) => {
      const cloud = (q: any) => {
        const x = q.x.add(U.showTime.mul(speed)).mul(k), i = floor(x), f = fract(x).sub(0.5);
        const r = hash(i.add(k * 31)), w = float(0.3).add(r.mul(0.14)), lift = float(y).add(hash(i.add(k * 77)).mul(0.13)), v = q.y.sub(lift).mul(k), u = f.div(w);
        // Scallops round the top, flat along the bottom.
        const top = u.mul(u).oneMinus().max(0).sqrt().mul(0.22).mul(abs(sin(u.mul(6).add(r.mul(9)))).mul(0.4).add(0.75));
        return max(max(v.sub(top), v.negate().sub(0.03)), abs(f).sub(w)).div(k).add(mx_noise_float(q.mul(60)).mul(0.0022)).add(step(r, 0.25));
      };
      stick(cloud(q0), cloud(q0.add(vec2(-0.014, 0.022))), col, 0.007);
    };
    layer(p, 1.6, 0.3, 0.004, vec3(0.42, 0.62, 0.66));
    layer(p, 2.3, 0.2, 0.007, vec3(0.62, 0.74, 0.72));
    layer(p, 3.1, 0.1, 0.011, vec3(0.84, 0.82, 0.72));
    const grey = dot(c, vec3(0.3, 0.6, 0.1));
    c.assign(mix(mix(CREAM, vec3(grey), 0.25).mul(grey.mul(0.55).add(0.5)), c, PAPER.ink));
    // The page's own edge as it turns: a bright lip, and the shade of its curl behind it.
    const lip = min(a.sub(FAR.book.from), FAR.book.to.sub(a)), turning = step(-1.6, FAR.book.from).add(step(FAR.book.to, 1.6)).min(1);
    c.mulAssign(exp(lip.mul(-7)).mul(turning).mul(0.5).oneMinus());
    c.assign(mix(c, vec3(0.95, 0.93, 0.87), smoothstep(0.03, 0.02, lip).mul(turning)));
    return vec4(c.add(fibre).mul(0.92), 1);
  })();
  return m;
}

/** The page underfoot: ruled lines, a printed river, and the fold down the middle of each spread. */
export function makePaperFloor(): THREE.MeshLambertNodeMaterial {
  const m = new THREE.MeshLambertNodeMaterial({ side: THREE.DoubleSide, fog: false });
  const page = Fn(() => {
    const a = farAngle();
    Discard(a.lessThan(FAR.book.from).or(a.greaterThan(FAR.book.to)));
    const p = positionWorld.xz, w = length(vec2(p.x.dFdx(), p.x.dFdy())).add(length(vec2(p.y.dFdx(), p.y.dFdy()))), far = length(p.sub(cameraPosition.xz));
    const line = (d: any, r: number) => smoothstep(w.mul(0.7).add(r), w.mul(0.2).add(r * 0.5), abs(d)).mul(smoothstep(r * 26, r * 5, w));
    const c = CREAM.mul(grainOf(p.mul(1.7)).mul(0.05).add(1)).toVar();
    // Meadows in flat green, each with a cut edge; the river and its two banks.
    const field = mx_noise_float(p.mul(0.021)).add(mx_noise_float(p.mul(0.07)).mul(0.25)), green = smoothstep(0.02, 0.03, field);
    c.assign(mix(c, mix(CREAM.mul(1.05), mix(vec3(0.20, 0.33, 0.08), vec3(0.33, 0.42, 0.10), step(0.22, field)), smoothstep(0.045, 0.055, field)), green.mul(PAPER.ink)));
    c.assign(mix(c, PENCIL, line(field.sub(0.04).mul(40), 0.08).mul(PAPER.ink.oneMinus()).mul(0.85)));
    const river = abs(p.y.sub(28).sub(sin(p.x.mul(0.031)).mul(6)).sub(sin(p.x.mul(0.083)).mul(2)));
    c.assign(mix(c, vec3(0.93, 0.91, 0.84), smoothstep(3.6, 3.5, river).mul(PAPER.ink)));
    c.assign(mix(c, mix(vec3(0.08, 0.30, 0.44), vec3(0.2, 0.46, 0.54), step(0.5, fract(p.y.mul(0.55).add(sin(p.x.mul(0.7)).mul(0.16))))), smoothstep(3.1, 3.0, river).mul(PAPER.ink)));
    c.assign(mix(c, PENCIL, line(river.sub(3.3), 0.05).mul(PAPER.ink.oneMinus()).mul(0.85)));
    // Ruled across the page, and the gutter every 96 m.
    c.assign(mix(c, vec3(0.46, 0.55, 0.66), line(fract(p.x.div(6)).sub(0.5).mul(6), 0.05).mul(0.3)));
    const g = abs(fract(p.x.div(96)).sub(0.5).mul(96));
    c.mulAssign(exp(g.mul(-0.55)).mul(0.45).oneMinus());
    c.assign(mix(c, HAZE, smoothstep(120, 900, far)));
    const lip = min(a.sub(FAR.book.from), FAR.book.to.sub(a)), turning = step(-1.6, FAR.book.from).add(step(FAR.book.to, 1.6)).min(1);
    c.mulAssign(exp(lip.mul(-7)).mul(turning).mul(0.5).oneMinus());
    return c;
  });
  const c = page().toVar();
  m.colorNode = vec4(c, 1);
  // (Far off, the page is as bright as the sheet behind it, whatever the hour.)
  m.emissiveNode = c.mul(max(PAPER.lamp.add(0.27), smoothstep(60, 500, length(positionWorld.xz.sub(cameraPosition.xz))).mul(0.55)));
  return m;
}
