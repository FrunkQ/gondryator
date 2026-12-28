// @ts-nocheck -- TSL node typings are too strict for swizzles and number arguments.
// Deep space, for the starship. The nebula is worked out once, in fine detail, into a cube of light and dust,
// and coloured live: each part of the song has its own pair of gases, and they breathe on the kick. The stars
// are drawn fresh every frame, so they stay pinpoints. When the drums drop out, the ship falls towards a
// black hole: it swells through the whole break, bending the sky around it, and on the hit that brings
// the drums back it flings you past. The other window keeps its vortex, now with something in it.

import * as THREE from 'three/webgpu';
import {
  Fn, uniform, vec2, vec3, vec4, float, mix, max, abs, exp, pow, dot, sin, cos, normalize, length, fract, floor, hash, smoothstep, step, clamp, cross, atan, acos, If,
  positionLocal, cubeTexture, texture3D,
} from 'three/tsl';
import { findBreaks, type Break } from '../score/breaks';
import { sectionAt, type Score } from '../score/types';
import type { CameraRig } from './rig';
import { softSharp } from './noise';
import { U, palette } from './shaders';
import { QUALITY } from './quality';

export const SPACE = {
  gasA: uniform(new THREE.Color(0.1, 0.45, 0.6)), gasB: uniform(new THREE.Color(0.75, 0.2, 0.32)),
  /** The black hole: where it is, how big its shadow looks (radians), and how hard its disc burns. */
  hole: uniform(new THREE.Vector3(0, 0.1, -1).normalize()), holeSize: uniform(0), holeGlow: uniform(0),
};
/** The two gases of each part of the song, by turns: hydrogen rose and oxygen teal, gold and blue, violet and green... */
const GASES: [string, string][] = [['#2fa3c4', '#d8466e'], ['#d98a3a', '#3a63d6'], ['#8d4be0', '#2fc49a'], ['#e0503a', '#e0b04a'], ['#3a7be0', '#c44fd0'], ['#4fc0a0', '#e08a50']];

/** Perlin noise in a box that repeats every 8 units. (Looked up, not worked out: sixty-odd layers of noise written out
 *  in one shader took Windows' shader compiler the best part of a minute, with the page frozen.) */
let noiseBox: THREE.Data3DTexture | null = null;
function makeNoiseBox() {
  const P = 8, N = 80, K = N / P, perm = new Uint8Array(P * P * P);
  let s = 90210; for (let i = 0; i < perm.length; i++) perm[i] = (s = (s * 48271) % 2147483647) % 12;
  const G = [[1, 1, 0], [-1, 1, 0], [1, -1, 0], [-1, -1, 0], [1, 0, 1], [-1, 0, 1], [1, 0, -1], [-1, 0, -1], [0, 1, 1], [0, -1, 1], [0, 1, -1], [0, -1, -1]];
  const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10), data = new Uint16Array(N * N * N);
  for (let z = 0, o = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++, o++) {
    const X = Math.floor(x / K), Y = Math.floor(y / K), Z = Math.floor(z / K), fx = x / K - X, fy = y / K - Y, fz = z / K - Z;
    let v = 0;
    for (let c = 0; c < 8; c++) {
      const i = c & 1, j = (c >> 1) & 1, k = c >> 2, g = G[perm[(X + i) % P + P * ((Y + j) % P + P * ((Z + k) % P))]];
      v += (i ? fade(fx) : 1 - fade(fx)) * (j ? fade(fy) : 1 - fade(fy)) * (k ? fade(fz) : 1 - fade(fz)) * (g[0] * (fx - i) + g[1] * (fy - j) + g[2] * (fz - k));
    }
    data[o] = THREE.DataUtils.toHalfFloat(v * 0.982);
  }
  const t = new THREE.Data3DTexture(data, N, N, N);
  t.format = THREE.RedFormat; t.type = THREE.HalfFloatType; t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.unpackAlignment = 1; t.needsUpdate = true;
  return t;
}
const noise = (p: any) => texture3D(noiseBox, p.div(8).add(0.5 / 80)).level(0).r;
const fbm = (p: any, n: number) => { let s: any = float(0), a = 0.5, q = p; for (let i = 0; i < n; i++) { s = s.add(noise(q).mul(a)); q = q.mul(2.03).add(vec3(3.7, 1.3, 7.1)); a *= 0.52; } return s; };
const ridged = (p: any, n: number) => { let s: any = float(0), a = 0.5, q = p; for (let i = 0; i < n; i++) { s = s.add(float(1).sub(abs(noise(q)).mul(1.7)).max(0).pow(2).mul(a)); q = q.mul(2.1).add(vec3(1.7, 9.2, 4.4)); a *= 0.5; } return s; };

/** Two gases, dust, and the glow of stars too faint to see, over the whole sky. */
function bake(renderer: THREE.WebGPURenderer) {
  noiseBox ??= makeNoiseBox();
  // (See-through in name only: a solid material would lose the fourth channel.)
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, fog: false, transparent: true, blending: THREE.NoBlending });
  m.colorNode = Fn(() => {
    const d = normalize(positionLocal).toVar();
    const warp = vec3(fbm(d.mul(1.6), 4), fbm(d.mul(1.6).add(11), 4), fbm(d.mul(1.6).add(23), 4)).toVar();
    const q = d.add(warp.mul(0.75)).toVar();
    // The plane of the galaxy, leaning across the main window.
    const plane = normalize(vec3(0.34, 0.9, 0.22)), off = dot(d, plane).add(warp.x.mul(0.22)), band = exp(off.mul(off).mul(-14)).toVar();
    const body = smoothstep(-0.12, 0.42, fbm(q.mul(1.35).add(4), 6)).toVar();
    const strands = ridged(q.mul(2.3), 6), fine = ridged(q.mul(5.2).add(warp.mul(1.5)), 5);
    const a = body.mul(strands.mul(0.9).add(fine.mul(0.35))).pow(2.1).mul(band.mul(0.9).add(0.35)).mul(1.9);
    const body2 = smoothstep(0.0, 0.5, fbm(q.mul(1.1).add(17), 6));
    const b = body2.mul(ridged(q.mul(1.8).add(31), 6).add(fine.mul(0.25))).pow(2.3).mul(band.mul(0.8).add(0.3)).mul(2.2);
    const dust = smoothstep(0.42, 0.95, ridged(q.mul(1.9).add(warp).add(47), 6)).mul(band.mul(0.85).add(0.15)).add(smoothstep(0.1, 0.5, fbm(q.mul(3.1).add(60), 5)).mul(0.5));
    const faint = band.pow(1.6).mul(fbm(q.mul(3).add(80), 5).mul(0.9).add(0.55)).max(0);
    return vec4(a, b, dust, faint);
  })();
  const scene = new THREE.Scene(), mesh = new THREE.Mesh(new THREE.SphereGeometry(10, 64, 32), m);
  scene.add(mesh);
  const rt = new THREE.CubeRenderTarget(QUALITY.level > 1 ? 1024 : QUALITY.level > 0 ? 512 : 192, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  new THREE.CubeCamera(0.1, 100, rt).update(renderer as any, scene);
  mesh.geometry.dispose(); m.dispose();
  return rt;
}

export class DeepSky {
  readonly dome: THREE.Mesh;
  readonly envDome: THREE.Mesh;
  private rt: THREE.CubeRenderTarget;
  private score: Score | null = null;
  private seen = '';
  private falls: Break[] = [];
  private to: [THREE.Color, THREE.Color] = [new THREE.Color(), new THREE.Color()];
  /** 0..1: how close the black hole is (the light on everything follows it). */
  near = 0;

  constructor(renderer: THREE.WebGPURenderer) {
    this.rt = bake(renderer);
    const gases = (d: any, live: boolean) => {
      const n = live ? cubeTexture(this.rt.texture, d) : cubeTexture(this.rt.texture, d).level(3);
      const veil = exp(n.b.mul(vec3(1.25, 1.6, 2.1)).negate());
      // (Thin gas is its own colour; where it is thick it burns towards white.)
      const A = vec3(SPACE.gasA).mul(n.r).add(vec3(1, 0.93, 0.85).mul(n.r.mul(n.r).mul(0.22))), B = vec3(SPACE.gasB).mul(n.g).add(vec3(1, 0.85, 0.75).mul(n.g.mul(n.g).mul(0.2)));
      return [vec3(0.0025, 0.003, 0.007).add(A.add(B).mul(U.kick.mul(0.16).add(1.15))).add(vec3(0.062, 0.056, 0.062).mul(n.a)).mul(veil), n];
    };
    const stars = (d: any, thick: any) => {
      const layer = (k: number, keep: number, size: number, bright: number) => {
        const p = d.mul(k), c = floor(p), h = hash(c.dot(vec3(1, 57, 113)).add(k + 60000)), f = fract(p).sub(0.5).add(vec3(hash(h.mul(911)), hash(h.mul(577)), hash(h.mul(331))).sub(0.5).mul(0.55));
        const hot = hash(h.mul(133)), col = mix(mix(vec3(1, 0.55, 0.3), vec3(1, 0.93, 0.82), smoothstep(0.0, 0.4, hot)), vec3(0.55, 0.72, 1.15), smoothstep(0.55, 1.0, hot));
        const mag = pow(hash(h.mul(719)), 5).mul(3).add(0.18), r = length(f).div(size);
        return col.mul(step(float(keep).sub(thick.mul(0.05)), h)).mul(exp(r.mul(r).mul(-3)).sub(0.05).max(0)).mul(mag).mul(bright).mul(1.5);
      };
      return layer(330, 0.962, 0.4, 0.8).add(layer(150, 0.975, 0.24, 1.5)).add(layer(52, 0.985, 0.12, 3.4));
    };

    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, fog: false, depthWrite: false });
    m.colorNode = Fn(() => {
      const d = normalize(positionLocal).toVar(), out = vec3(0).toVar(), t = U.showTime;
      const side = smoothstep(-0.12, 0.2, d.z).toVar();
      If(side.lessThan(0.999), () => {
        const H = normalize(SPACE.hole), X = normalize(cross(vec3(0.27, 1, 0), H)).toVar(), Y = cross(H, X).toVar();
        const size = SPACE.holeSize, th = acos(clamp(dot(d, H), -1, 1)).toVar(), q = vec2(dot(d, X), dot(d, Y)).toVar();
        q.assign(q.div(length(q).max(1e-5)).mul(th).div(size.max(1e-4)));
        const r = length(q).toVar(), look = d.toVar();
        If(size.greaterThan(0.001), () => {
          // Light bends round it: what you see beside it comes from behind it.
          const from = th.sub(size.mul(size).mul(3.4).div(th.max(0.001))), flat = X.mul(q.x).add(Y.mul(q.y)).div(r.max(1e-4));
          look.assign(normalize(H.mul(cos(from)).add(flat.mul(sin(from)))));
        });
        const [gas, n] = gases(look, true);
        out.assign(gas.add(stars(look, n.a)));
        If(size.greaterThan(0.001).and(r.lessThan(9)), () => {
          out.mulAssign(smoothstep(0.98, 1.03, r));
          // The disc, in streaks that whirl faster the closer in they are. Seen twice: across the front, nearly
          // edge on, and its far side bent up over the top (and, fainter, under).
          const streaks = (a: any, rad: any) => { const u = a.div(6.28318), w = t.mul(-0.55).div(rad.pow(1.5)); return softSharp(vec2(u.mul(2).add(w), rad.mul(0.31))).r.mul(0.55).add(softSharp(vec2(u.mul(3).add(w.mul(2)), rad.mul(1.13))).g.mul(0.6)).pow(1.6).mul(1.7); };
          const heat = (k: any) => mix(mix(vec3(0.7, 0.1, 0.02), vec3(1.5, 0.52, 0.12), smoothstep(0.0, 0.45, k)), vec3(2.2, 1.75, 1.35), smoothstep(0.45, 1.0, k));
          const beam = float(1).sub(q.x.div(r.max(0.5)).mul(0.55)); // (the side coming towards you is brighter)
          const e = vec2(q.x, q.y.div(0.17)), er = length(e).toVar(), ea = atan(e.y, e.x);
          const frontMask = max(step(q.y, 0), smoothstep(1.0, 1.05, r));
          const kE = exp(er.sub(1.75).max(0).mul(-0.62)).mul(smoothstep(1.45, 1.8, er)).mul(streaks(ea, er)).mul(smoothstep(7.5, 4, er)).toVar();
          const over = mix(float(0.35), float(1), smoothstep(-0.6, 0.6, q.y));
          const kO = exp(r.sub(1.16).max(0).mul(-2.6)).mul(smoothstep(1.02, 1.14, r)).mul(streaks(atan(q.y, q.x), r.mul(1.7))).mul(over).toVar();
          const ring = exp(r.sub(1.04).abs().mul(-46)).mul(1.1);
          const pulse = SPACE.holeGlow.mul(U.kick.mul(0.3).add(U.energy.mul(0.4)).add(0.85));
          out.mulAssign(kE.mul(frontMask).min(1).oneMinus());
          out.addAssign(heat(kO.mul(beam)).mul(kO).mul(beam).add(vec3(1.6, 1.15, 0.8).mul(ring)).add(heat(kE.mul(beam)).mul(kE).mul(beam).mul(frontMask).mul(1.25)).mul(pulse));
          out.addAssign(vec3(0.5, 0.17, 0.05).mul(exp(r.mul(-0.7))).mul(pulse).mul(0.3).mul(smoothstep(0.98, 1.1, r)));
        });
      });
      If(side.greaterThan(0.001), () => {
        // The other window: a vortex you can see into. Arms of coloured gas wind down it, veined and torn, with light at the bottom.
        const ang = atan(d.y, d.x), rad = acos(clamp(d.z, -1, 1)).toVar(), dp = rad.max(0.02).log().toVar();
        const turn = ang.div(6.28318), run = t.mul(0.035);
        const wob = softSharp(vec2(turn.add(dp.mul(0.12)), dp.mul(0.23).sub(run))).rg.sub(0.5).toVar();
        const arm = turn.mul(3).add(dp.mul(0.9)).sub(t.mul(0.1)).add(wob.x.mul(0.8)).toVar();
        const v1 = softSharp(vec2(turn.mul(2).add(dp.mul(0.5)).add(wob.y.mul(0.3)), dp.mul(0.5).sub(run.mul(2)))).b, v2 = softSharp(vec2(turn.mul(5).add(dp.mul(1.3)), dp.mul(1.1).sub(run.mul(4)))).b;
        const lane = sin(arm.mul(6.28318)).mul(0.5).add(0.5), gas = lane.mul(0.75).add(wob.x.mul(0.9)).clamp(0, 1);
        const c1 = pow(palette(sin(arm.mul(6.28318 / 3)).mul(0.22).add(U.hue)), vec3(1.7)), c2 = pow(palette(dp.mul(0.35).add(U.hue).add(0.35)), vec3(1.5));
        const v = c1.mul(gas.mul(gas).mul(0.34).add(0.02)).add(c2.mul(pow(v1.mul(v2), 3).mul(1.5))).add(mix(c1, vec3(1), 0.35).mul(pow(v2, 9)).mul(lane).mul(0.5)).toVar();
        v.mulAssign(U.kick.mul(0.5).add(0.72));
        v.addAssign(mix(c1, vec3(1), 0.55).mul(exp(rad.mul(-6.5))).mul(U.kick.mul(0.6).add(0.75)));
        v.addAssign(stars(d, float(0)).mul(0.8));
        out.assign(mix(out, v, side));
      });
      return out;
    })();
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(3000, 64, 32), m);
    this.dome.renderOrder = 50; // (after everything solid, so only the sky that shows is worked out)
    this.dome.frustumCulled = false;
    // What hulls reflect: the gases, softly, a hard white sun, and a cool work light from below.
    const e = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, fog: false });
    e.colorNode = Fn(() => {
      const d = normalize(positionLocal);
      return gases(d, false)[0].mul(1.6).add(vec3(9, 8.2, 7).mul(smoothstep(0.985, 0.995, dot(d, vec3(-0.76, 0.33, 0.56))))).add(vec3(0.05, 0.09, 0.13).mul(smoothstep(0.2, -0.9, d.y))).add(vec3(0.02));
    })();
    this.envDome = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 24), e);
    const [a, b] = GASES[0];
    SPACE.gasA.value.set(a); SPACE.gasB.value.set(b); SPACE.holeSize.value = 0;
  }

  setScore(score: Score | null) { this.score = score; this.seen = ''; this.falls = []; }

  update(s: number, dt: number) {
    const sc = this.score;
    let k = 0;
    if (sc) {
      const now = `${sc.track.hash} ${sc.frontierSec} ${sc.final} ${sc.sections.length} ${sc.events.length}`;
      if (now !== this.seen) {
        this.seen = now;
        const kept = this.falls.filter(c => c.a < s + 8 && c.b > s - 6);
        this.falls = [...kept, ...findBreaks(sc).filter(b => b.a > 0.12 * sc.track.durationSec && !kept.some(c => b.a < c.b + 12 && b.b > c.a - 12)).sort((p, q) => (q.b - q.a) - (p.b - p.a)).slice(0, 2)];
      }
      const { section, index } = sectionAt(sc, s + 0.4);
      k = section ? (section.group ?? index) : 0;
    }
    const [a, b] = GASES[((k % GASES.length) + GASES.length) % GASES.length], ease = 1 - Math.exp(-dt / 0.7);
    SPACE.gasA.value.lerp(this.to[0].set(a), ease); SPACE.gasB.value.lerp(this.to[1].set(b), ease);
    // The fall: a dark speck on the bar line, filling the window by the end; then past it, and gone.
    const f = this.falls.find(c => s > c.a - 1 && s < c.b + 2.2);
    let size = 0, yaw = -20, el = 7;
    if (f) {
      const u = THREE.MathUtils.clamp((s - f.a + 1) / (f.b - f.a + 1), 0, 1), past = Math.max(0, s - f.b);
      size = 0.012 + 0.05 * u + 0.2 * u ** 3.2;
      if (s < f.a) size *= s - f.a + 1;
      yaw = THREE.MathUtils.lerp(4, -22, THREE.MathUtils.smoothstep(u, 0, 1));
      if (past > 0) { const w = past / 1.1; yaw -= 130 * (1 - Math.exp(-w * w * 2.2)); size *= Math.exp(-past * past * 1.5) * (1 + 0.5 * Math.min(1, past * 5)); if (past > 2) size = 0; }
      el = 9 - 4 * u;
    }
    const y = THREE.MathUtils.degToRad(yaw), e = THREE.MathUtils.degToRad(el);
    SPACE.hole.value.set(Math.sin(y) * Math.cos(e), Math.sin(e), -Math.cos(y) * Math.cos(e));
    SPACE.holeSize.value = size;
    SPACE.holeGlow.value = Math.min(1, size * 25);
    this.near = THREE.MathUtils.clamp(size / 0.24, 0, 1);
  }

  dispose() { this.rt.dispose(); }
}
