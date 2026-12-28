// @ts-nocheck -- TSL node typings are too strict for swizzles and number arguments.
// The Underside, a world for the train's other window: the land is overhead, everything on it grows down,
// and under the rails there is only air. On a downbeat halfway through (or on the hit, if its part of the
// song has one) the whole of it turns over in one beat, and the same village stands the right way up.
// otherside.ts says when; pool.ts hangs the models (HANG); here are the land and the air.

import * as THREE from 'three/webgpu';
import { float, vec2, vec3, vec4, Fn, Discard, positionWorld, cameraPosition, uniform, mix, smoothstep, step, abs, fract, floor, hash, length, max, min, sin, exp, fwidth } from 'three/tsl';
import { U } from './shaders';
import { AIR } from './sky';
import { soft, softSharp } from './noise';
import { farAngle, type Region } from './farworld';

/** Soft noise, about -1..1, from the ready-made picture; its lumps are about 1 across. */
const lumps = (p: any) => soft(p.mul(0.2)).r.mul(2.4).sub(1.2);
/** How bright a white thing is at this hour. */
const day = () => AIR.horizon.mul(1.15).add(0.04);

/** The land, seen from below: ploughed fields, hedges, lanes, and beyond the village holes with the sky in them. */
export function makeLand(R: Region) {
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, fog: false });
  m.colorNode = Fn(() => {
    const a = farAngle();
    Discard(a.lessThan(R.from).or(a.greaterThan(R.to)));
    const p = positionWorld.xz, far = length(p.sub(cameraPosition.xz)), w = fwidth(p.x).add(fwidth(p.y));
    const bend = soft(p.mul(0.0026)).rg.sub(0.5).mul(26).toVar(), q = p.add(bend);
    const hole = lumps(p.mul(0.011).add(7)).mul(0.85).sub(smoothstep(160, 85, far));
    Discard(hole.greaterThan(0.34));
    const cell = q.div(vec2(46, 31)), id = hash(floor(cell).dot(vec2(17, 131)).add(5000)), f = fract(cell).sub(0.5), edge = min(float(0.5).sub(abs(f.x)).mul(46), float(0.5).sub(abs(f.y)).mul(31));
    const rows = sin(q.y.mul(2.4).add(id.mul(20))).mul(0.5).add(0.5), fine = smoothstep(1.4, 0.3, w);
    const grass = mix(vec3(0.13, 0.25, 0.045), vec3(0.22, 0.31, 0.07), lumps(p.mul(0.35)).mul(0.5).add(0.5));
    const soil = mix(vec3(0.15, 0.085, 0.045), vec3(0.24, 0.15, 0.085), rows.mul(fine).add(fine.oneMinus().mul(0.5))), corn = mix(vec3(0.40, 0.29, 0.09), vec3(0.52, 0.40, 0.15), rows.mul(fine).add(fine.oneMinus().mul(0.5)));
    const c = mix(mix(grass, soil, step(0.55, id)), corn, step(0.8, id)).toVar();
    c.assign(mix(c, vec3(0.05, 0.10, 0.025), smoothstep(1.3, 0.8, edge)));                          // hedges
    c.assign(mix(c, vec3(0.36, 0.32, 0.26), smoothstep(1.7, 1.4, abs(p.y.sub(cameraPosition.z).sub(12.5)).add(lumps(p.mul(0.4)).mul(0.2))))); // the lane
    c.mulAssign(lumps(p.mul(1.9)).mul(0.12).add(1));
    c.assign(mix(c, vec3(0.30, 0.20, 0.12), smoothstep(0.26, 0.33, hole)));                           // (torn soil round a hole)
    // From below it is lit by the bright air underneath.
    const lit = c.mul(day()).mul(mix(vec3(1.5), vec3(1.75, 1.45, 1.1), U.night.oneMinus()));
    return vec4(mix(lit, day().mul(0.92), float(1).sub(exp(far.mul(-0.0034)))), 1);
  })();
  return m;
}

/** All the air there is: blue above (through the holes, and once the land has turned over), deep below, with clouds far down. */
export function makeAir(R: Region) {
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, fog: false });
  m.colorNode = Fn(() => {
    const d = positionWorld.sub(cameraPosition).normalize(), a = farAngle();
    Discard(a.lessThan(R.from).or(a.greaterThan(R.to)));
    const down = step(d.y, 0), e = abs(d.y), light = day();
    const up = mix(light, AIR.zenith.mul(1.5), smoothstep(0, 0.55, e)), deep = mix(light, mix(AIR.zenith.mul(1.3), vec3(0.012, 0.07, 0.19).mul(light), 0.6), smoothstep(0, 0.42, e));
    const c = mix(up, deep, down).toVar();
    // Two sheets of cloud, one far below and one far above, each a level plane (a ray meets only one of them).
    const big = mix(900, 420, down), p = cameraPosition.xz.add(d.xz.div(e.max(0.012)).mul(mix(420, 150, down))).add(vec2(U.showTime.mul(3), 0)).div(big);
    const n = softSharp(p).r, n2 = softSharp(p.mul(2.7).add(0.37)).g, thick = n.add(n2.sub(0.5).mul(0.4)), rim = softSharp(p.add(0.02)).r;
    const shade = light.mul(mix(vec3(0.72, 0.78, 0.9), vec3(1.25, 1.2, 1.12), smoothstep(-0.12, 0.14, n.sub(rim).add(0.03))));
    c.assign(mix(c, shade, smoothstep(mix(0.54, 0.47, down), mix(0.76, 0.68, down), thick).mul(smoothstep(0.015, 0.09, e)).mul(0.95)));
    return vec4(c, 1);
  })();
  return m;
}
