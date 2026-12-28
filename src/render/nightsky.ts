// @ts-nocheck -- TSL node typings are too strict for swizzles and number arguments.
// Midnight, for the ghost train. Two skies in one: over the graveyard a fat full moon behind torn cloud,
// cold and blue; over the nightmare country a black sun with a burning rim, and clouds lit from below by
// whatever is on fire. The air is the same formula as the sky (as in sky.ts), so the land melts into it
// with no edge, and a low mist creeps over the ground on both sides. Lightning glows inside the clouds.

import * as THREE from 'three/webgpu';
import {
  Fn, uniform, vec2, vec3, vec4, float, mix, max, abs, exp, pow, dot, sin, normalize, length, fract, floor, hash, smoothstep, step, clamp, cross, atan,
  positionWorld, cameraPosition, positionLocal, output, If, mx_worley_noise_float,
} from 'three/tsl';
import { soft, softSharp, relief } from './noise';
import { U } from './shaders';

const at = (yaw: number, el: number) => { const a = THREE.MathUtils.degToRad(yaw), e = THREE.MathUtils.degToRad(el); return new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)); };
/** The full moon over the graveyard (it lights the ride), and the black sun over the nightmare. */
export const MOON = at(134, 21), BLACK_SUN = at(27, 19);

export const NIGHT = {
  /** 0..1: how much of the nightmare side is on fire. */
  hell: uniform(0),
  /** The flash of the strike now, and where in the sky it is. */
  flash: uniform(0), flashDir: uniform(new THREE.Vector3(0, 0.3, -1)),
  /** The throb on the kick, and its colour. */
  pulse: uniform(0), pulseCol: uniform(new THREE.Color(0.6, 0.06, 0.12)),
  /** 0..1: under the roof of the haunted house. */
  inside: uniform(0),
};

/** The colour of the air along `d`: what distance fades to, and the sky behind the clouds. */
export const nightAir = Fn(([d]) => {
  const far = smoothstep(-0.35, 0.35, d.z), e = max(d.y, 0);
  const low = exp(e.mul(-5)), mid = exp(e.mul(-1.7));
  const cold = vec3(0.006, 0.010, 0.026).add(vec3(0.034, 0.056, 0.095).mul(low)).add(vec3(0.012, 0.02, 0.042).mul(mid)).add(vec3(0.11, 0.14, 0.2).mul(pow(max(dot(d, vec3(MOON.x, MOON.y, MOON.z)), 0), 9).mul(0.55)));
  const sick = vec3(0.014, 0.006, 0.022).add(mix(vec3(0.075, 0.022, 0.05), vec3(0.24, 0.048, 0.012), NIGHT.hell).mul(low)).add(mix(vec3(0.02, 0.008, 0.03), vec3(0.055, 0.012, 0.014), NIGHT.hell).mul(mid))
    .add(vec3(0.3, 0.06, 0.02).mul(pow(max(dot(d, vec3(BLACK_SUN.x, BLACK_SUN.y, BLACK_SUN.z)), 0), 14)).mul(0.6));
  return mix(sick, cold, far).add(NIGHT.pulseCol.mul(NIGHT.pulse.mul(low.mul(0.16).add(0.015)).mul(far.mul(0.7).oneMinus()))).add(vec3(0.3, 0.34, 0.5).mul(NIGHT.flash).mul(low.mul(0.35).add(0.06)));
});

/** The whole night sky along `d`. */
const nightSky = Fn(([d]) => {
  const far = smoothstep(-0.12, 0.12, d.z), up = d.y.max(0).toVar();
  const c = nightAir(d).toVar();
  // --- clouds: two layers sliding over each other on a flat ceiling, torn by finer noise
  const q = d.xz.div(up.add(0.13)).toVar(), t = U.showTime;
  const wind = vec2(t.mul(0.0045), t.mul(0.0016));
  const density = (p: any) => {
    const w = softSharp(p.mul(0.045).add(wind.mul(0.6))).rg.sub(0.5).mul(0.35);
    const big = softSharp(p.mul(0.075).add(wind).add(w.mul(0.3))).r, fine = softSharp(p.mul(0.31).add(wind.mul(2.3)).add(w)).g;
    return big.mul(0.72).add(fine.mul(0.28));
  };
  const n = density(q).toVar();
  const cover = smoothstep(0.42, 0.68, n).toVar();
  // Lit from the moon (or the black sun): thinner towards it is brighter, and a silver lining close to it.
  const sunD = vec3(BLACK_SUN.x, BLACK_SUN.y, BLACK_SUN.z), moonD = vec3(MOON.x, MOON.y, MOON.z), lamp = normalize(mix(sunD, moonD, smoothstep(-0.5, 0.5, d.z))).toVar();
  const lq = lamp.xz.div(lamp.y.add(0.13)), to = normalize(lq.sub(q).add(1e-4));
  const slope = n.sub(density(q.add(to.mul(0.35)))).mul(4).clamp(-0.6, 1).toVar();
  const mu = max(max(dot(d, sunD), dot(d, moonD)), 0).toVar();
  const near = pow(mu, 10).mul(0.65).add(pow(mu, 60).mul(1.1)).toVar();
  const thin = smoothstep(0.86, 0.44, n);
  const silver = vec3(0.36, 0.46, 0.66).mul(near.mul(thin.mul(0.9).add(0.12)).add(slope.max(0).mul(0.12)).add(0.028));
  // (Over the nightmare the light comes from under them: the fires below.)
  const under = exp(up.mul(-3.2)), ember = mix(vec3(0.13, 0.035, 0.07), vec3(0.62, 0.12, 0.02), NIGHT.hell);
  const burnt = ember.mul(under.mul(slope.mul(0.5).add(0.55)).mul(0.62).add(near.mul(thin).mul(0.7)).add(0.05));
  const cloud = mix(burnt, silver, far).toVar();
  cloud.addAssign(NIGHT.pulseCol.mul(NIGHT.pulse).mul(0.16).mul(far.mul(0.8).oneMinus()));
  // Lightning: the cloud round the strike lights up from inside, everything else a little.
  const hot = max(dot(d, NIGHT.flashDir), 0);
  cloud.addAssign(vec3(0.75, 0.8, 1.15).mul(NIGHT.flash).mul(pow(hot, 14).mul(2.2).add(pow(hot, 3).mul(0.25)).add(0.05)).mul(n.mul(1.5).sub(0.35).max(0.1)));
  // --- stars, where there are gaps
  const S = (k: number, keep: number, size: number) => { const p = d.mul(k), h = hash(floor(p).dot(vec3(1, 57, 113)).add(50000)), f = fract(p).sub(0.5).add(vec3(hash(h.mul(91)), hash(h.mul(57)), hash(h.mul(33))).sub(0.5).mul(0.5)); return step(keep, h).mul(smoothstep(size, 0, length(f))).mul(fract(h.mul(711)).pow(3).mul(1.5).add(0.12)).mul(sin(t.mul(fract(h.mul(97)).mul(2).add(0.7)).add(h.mul(300))).mul(0.2).add(0.8)); };
  c.addAssign(vec3(0.75, 0.83, 1).mul(S(190, 0.985, 0.32).add(S(80, 0.993, 0.2).mul(2))).mul(smoothstep(0.02, 0.3, up)).mul(far.mul(0.6).add(0.4)));
  // --- the moon: seas, bright rays, a dark limb, and a wide soft halo
  const M = vec3(MOON.x, MOON.y, MOON.z), X = normalize(cross(vec3(0, 1, 0), M)), Y = cross(M, X);
  const m = vec2(dot(d, X), dot(d, Y)).div(0.094).toVar(), r = length(m).toVar(), front = step(0, dot(d, M));
  If(r.mul(front).add(front.oneMinus().mul(9)).lessThan(1.01), () => {
  const ball = vec3(m, float(1).sub(r.mul(r)).max(0).sqrt()).toVar();
  const muv = ball.xy.div(ball.z.mul(0.6).add(1)).toVar();
  const seas = smoothstep(0.42, 0.62, softSharp(muv.mul(0.21).add(vec2(0.13, 0.41))).r.mul(0.75).add(softSharp(muv.mul(0.6)).g.mul(0.25)));
  const pits = softSharp(muv.mul(0.42).add(0.3)).b.mul(0.6).add(softSharp(muv.mul(1.1).add(0.1)).r.mul(0.4)), tycho = length(muv.add(vec2(0.16, 0.52)));
  const face = mix(vec3(0.95, 0.88, 0.74), vec3(0.3, 0.32, 0.36), seas.mul(0.8)).mul(pits.mul(0.75).add(0.5)).add(exp(tycho.mul(-9)).mul(0.35)).mul(smoothstep(0.05, 0.09, tycho).mul(0.4).add(0.6)).mul(ball.z.mul(0.35).add(0.65));
  c.assign(mix(c, face.mul(0.95), smoothstep(1.0, 0.985, r).mul(front)));
  });
  c.addAssign(vec3(0.42, 0.52, 0.7).mul(front).mul(exp(r.sub(1).max(0).mul(-1.3)).mul(0.3).mul(smoothstep(0.97, 1.0, r)).add(exp(r.mul(-0.28)).mul(0.09))));
  // --- the black sun: a hole in the sky with fire streaming off its rim
  const B = vec3(BLACK_SUN.x, BLACK_SUN.y, BLACK_SUN.z), BX = normalize(cross(vec3(0, 1, 0), B)), BY = cross(B, BX);
  const b = vec2(dot(d, BX), dot(d, BY)).div(0.07).toVar(), br = length(b).toVar(), bf = step(0, dot(d, B)), ba = atan(b.y, b.x).div(6.28318);
  If(bf.mul(step(br, 9)).greaterThan(0.5), () => {
  const lick = softSharp(vec2(ba.mul(2), br.mul(0.13).sub(t.mul(0.018)))).r.mul(0.6).add(softSharp(vec2(ba.mul(5), br.mul(0.2).sub(t.mul(0.03)))).g.mul(0.4));
  const crown = exp(br.sub(1).max(0).div(lick.mul(lick).mul(1.5).add(0.05)).negate()).toVar();
  c.addAssign(mix(vec3(0.9, 0.12, 0.03), vec3(1.7, 0.75, 0.3), crown.mul(crown).mul(crown)).mul(crown).mul(smoothstep(0.96, 1.01, br)).mul(bf).mul(U.kick.mul(0.25).add(1)));
  c.mulAssign(smoothstep(1.0, 0.965, br).mul(bf).mul(0.97).oneMinus());
  });
  // The clouds go in front, and sink into the air at the horizon.
  const deep = cover.mul(smoothstep(0.015, 0.11, d.y)).mul(0.93);
  // (Only wisps cross the black sun: it stays a hole.)
  c.assign(mix(c, cloud, deep.mul(near.mul(0.35).min(0.45).oneMinus()).mul(smoothstep(1.03, 0.96, br).mul(bf).mul(0.8).oneMinus())));
  return c;
});

export class NightSky {
  readonly dome: THREE.Mesh;
  readonly envDome: THREE.Mesh;
  constructor() {
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, fog: false, depthWrite: false });
    m.colorNode = Fn(() => nightSky(normalize(positionWorld.sub(cameraPosition))))();
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(3000, 48, 24), m);
    this.dome.renderOrder = 50; // (after everything solid, so only the sky that shows is worked out)
    this.dome.frustumCulled = false;
    // What polished things reflect: the night, two moons' worth of light, and a string of fairground bulbs.
    const e = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, fog: false });
    e.colorNode = Fn(() => {
      const d = normalize(positionLocal), sky = nightAir(d).mul(2.2).toVar();
      sky.addAssign(vec3(3.2, 3.6, 4.6).mul(smoothstep(0.985, 0.995, dot(d, vec3(MOON.x, MOON.y, MOON.z)))));
      sky.addAssign(vec3(3.4, 0.8, 0.25).mul(smoothstep(0.97, 0.99, dot(d, vec3(BLACK_SUN.x, BLACK_SUN.y, BLACK_SUN.z)))));
      const lamps = smoothstep(0.35, 0.1, length(vec2(fract(atan(d.x, d.z).mul(4.5)).sub(0.5), d.y.sub(0.5).mul(6))));
      return mix(vec3(0.02, 0.014, 0.014), sky, smoothstep(-0.05, 0.05, d.y)).add(vec3(1.5, 0.75, 0.25).mul(lamps));
    })();
    this.envDome = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 24), e);
  }
}

/** The air for scene.fogNode: thin murk with distance, and a mist lying on the ground in drifts. */
export const nightFog = Fn(() => {
  const V = positionWorld.sub(cameraPosition), D = length(V), d = V.div(D);
  const drift = soft(positionWorld.xz.mul(0.011).add(vec2(U.showTime.mul(0.006), U.showTime.mul(0.002)))).r.mul(0.7).add(soft(positionWorld.xz.mul(0.045).sub(vec2(U.showTime.mul(0.012), 0))).g.mul(0.3));
  const open = NIGHT.inside.oneMinus();
  const murk = float(1).sub(exp(D.sub(12).max(0).mul(-0.0043)));
  const lie = exp(positionWorld.y.max(0).mul(-0.42)).mul(float(1).sub(exp(D.sub(5).max(0).mul(-0.022)))).mul(smoothstep(0.28, 0.75, drift)).mul(0.72);
  const air = nightAir(vec3(d.x, 0.02, d.z).normalize());
  const far = smoothstep(-0.2, 0.2, d.z), glow = mix(mix(vec3(0.03, 0.022, 0.032), vec3(0.09, 0.026, 0.012), NIGHT.hell), vec3(0.045, 0.06, 0.085), far);
  const a = lie.mul(open), misty = mix(output.rgb, air.mul(0.75).add(glow), a);
  const hall = float(1).sub(exp(D.mul(-0.011))).mul(NIGHT.inside);
  return vec4(mix(mix(misty, air, murk.mul(open)), vec3(0.012, 0.007, 0.011), hall), output.a);
})();

/** The ground by night. Main side: dead heath, or cracked rock over fire (`burning`). Far side: churchyard turf. */
export function makeNightGround(burning: boolean): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0 });
  const p = positionWorld.xz, far = smoothstep(-2, 2, positionWorld.z), D = length(positionWorld.sub(cameraPosition));
  const a = soft(p.mul(0.013)), b = soft(p.mul(0.09)), g = soft(p.mul(0.61));
  const lumps = b.r.mul(0.6).add(g.r.mul(0.4));
  // Water lies in the low places and shows the sky.
  const wet = smoothstep(0.42, 0.34, a.r.mul(0.7).add(b.g.mul(0.3))).mul(burning ? far : 1);
  const heath = mix(vec3(0.03, 0.022, 0.024), vec3(0.085, 0.07, 0.052), lumps).mul(mix(0.75, 1.3, a.g));
  const turf = mix(vec3(0.022, 0.034, 0.022), vec3(0.075, 0.095, 0.05), lumps).mul(mix(0.7, 1.25, a.g));
  // Fallen leaves on the turf.
  const leafy = step(0.66, g.a).mul(smoothstep(0.45, 0.7, b.g)).mul(exp(D.mul(-0.03)));
  const lawn = mix(turf, mix(vec3(0.2, 0.075, 0.018), vec3(0.16, 0.12, 0.03), g.g), leafy.mul(0.8));
  let main: any = heath, emissive: any = vec3(0), height: any = lumps;
  if (burning) {
    const q = p.add(b.rg.sub(0.5).mul(3.2));
    const w = mx_worley_noise_float(q.mul(0.21)), plate = smoothstep(0.32, 0.72, w);
    const seam = smoothstep(0.62, 0.95, w.add(g.b.sub(0.5).mul(0.16))), veins = smoothstep(0.86, 0.97, b.b).mul(0.35);
    const heat = seam.add(veins).mul(smoothstep(0.35, 0.6, a.g.add(NIGHT.hell.mul(0.14)))).mul(far.oneMinus());
    main = mix(vec3(0.045, 0.034, 0.032), vec3(0.018, 0.012, 0.012), plate).mul(lumps.add(0.45));
    emissive = mix(vec3(0.7, 0.06, 0.005), vec3(1.9, 0.62, 0.09), heat.mul(heat)).mul(heat).mul(soft(p.mul(0.03).add(U.showTime.mul(0.02))).r.mul(0.9).add(0.5).add(U.kick.mul(0.5)));
    height = lumps.sub(plate.mul(0.6));
  }
  m.colorNode = mix(main, lawn, far).mul(wet.mul(0.55).oneMinus());
  m.roughnessNode = mix(float(0.92), float(0.13), wet);
  m.normalNode = relief(height.mul(wet.oneMinus()).mul(exp(D.mul(-0.03))).mul(0.22));
  m.emissiveNode = emissive;
  return m;
}
void abs;
