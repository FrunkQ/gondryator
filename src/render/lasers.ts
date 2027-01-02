// @ts-nocheck -- TSL node typings are too strict for swizzles and number arguments.
// Lasers through smoke. A beam of light can't be seen from the side: what you see is the smoke it goes through. So there
// is one bank of smoke here, everywhere at once and slowly turning over, and each beam, sheet and cone only shows what it
// cuts out of it. Two that cross show the same wisp.
//
//   fans    six of twelve beams each, a long way round you. Each beam has a note of its own, and flares as it is played;
//           the fans open, close and cross on the beat.
//   sheets  a beam swept so fast that it is a surface: it ripples over your head, and the smoke drifts across it.
//   cone    a circle drawn in the air from far ahead, wide enough to sit inside.
//
// Every four bars they change places. They only turn where they stand, and none comes near your eyes.
import * as THREE from 'three/webgpu';
import { Fn, attribute, varying, positionGeometry, positionWorld, cameraPosition, cameraWorldMatrix, vec2, vec3, vec4, float, mix, max, abs, exp, pow, dot, cross, sin, cos, floor, length, normalize, smoothstep, step } from 'three/tsl';
import { soft } from './noise';
import { copies, glowing, type Forms, type Scene3 } from './solid-forms';

const TAU = Math.PI * 2, FANS = 6, BEAMS = 12;

export function lasers(F: Forms, S: Scene3, on: any): THREE.Mesh[] {
  const t = S.t, Y = S.floor, kick = S.band(20), snare = S.band(21), turn = floor(F.bar.div(4)).mod(4), is = (n: number) => step(abs(turn.sub(n)), 0.5), up = smoothstep(0, 0.9, on);
  /** How thick the smoke is there, 0 to about 1.6. */
  const smoke = (p: any) => {
    const big = soft(p.xz.mul(0.0105).add(vec2(t.mul(0.0055), t.mul(0.0035)))), q = p.add(vec3(big.r, big.g, big.a).sub(0.5).mul(15)), mid = soft(q.xy.mul(0.0235).add(vec2(t.mul(-0.006), 0.3))), fine = soft(vec2(q.z.add(q.y.mul(0.6)), q.x.sub(q.y.mul(0.4))).mul(0.061).add(vec2(t.mul(0.008), t.mul(-0.005))));
    return smoothstep(0.34, 0.78, big.r.mul(0.5).add(mid.g.mul(0.5))).mul(fine.r.mul(1.25).add(0.12)).add(pow(mid.b, 6).mul(0.35));
  };

  // ---- Fans.
  const A: number[] = []; for (let k = 0; k < FANS; k++) for (let j = 0; j < BEAMS; j++) A.push(k, j, (k / FANS) * TAU + TAU / 12, k % 2);
  const m = glowing(), a = attribute('aA', 'vec4'), j = a.y.sub((BEAMS - 1) / 2), x = positionGeometry.x, y = positionGeometry.y;
  // (A fan leans, opens and shuts to one of a few poses, and moves to the next with the beat.)
  const pose = F.cog.add(a.x.mul(2)), open = sin(pose.mul(TAU / 8)).mul(0.055).add(0.085), lean = sin(pose.mul(TAU / 16).add(a.x)).mul(0.42), rise = cos(pose.mul(TAU / 32).add(a.x.mul(1.7))).mul(0.17).add(0.62);
  const foot = vec3(sin(a.z).mul(62), Y + 0.6, cos(a.z).mul(-62)), yaw = a.z.add(Math.PI / 2).add(lean.mul(1.2)), tilt = j.mul(open).add(lean);
  // In the plane that stands across the line to you, and a little away from you.
  const along = normalize(vec3(cos(a.z).mul(sin(tilt)).add(sin(a.z).mul(0.3)), cos(tilt).mul(rise.add(0.3)), sin(a.z).mul(sin(tilt)).sub(cos(a.z).mul(0.3))));
  const LONG = 210, V = varying(vec2(x, y), 'vU'), loud = varying(F.rings(float(12).add(a.y), 2.2).mul(1.5).add(mix(kick.y, snare.y, a.w).mul(0.5)).add(0.2), 'vL'), tint = varying(a.w.mul(0.36).add(a.y.mul(0.012)), 'vT');
  m.positionNode = Fn(() => { const p = foot.add(along.mul(y.mul(LONG).mul(up))), eye = p.sub(cameraPosition), w = length(eye).mul(0.0105).add(0.12), shown = is(0).add(is(1)).add(is(3)).add(is(2).mul(step(0.5, a.w))).min(1); return p.add(normalize(cross(along, eye)).mul(x).mul(w).mul(shown).mul(step(0.001, on))); })();
  m.colorNode = Fn(() => {
    const s = smoke(positionWorld), d = V.x.mul(V.x), core = exp(d.mul(-150)).mul(1.25), halo = exp(d.mul(-9)).mul(0.42).mul(s.mul(1.3)).mul(smoothstep(1, 0.6, abs(V.x))), c = S.paint(S.hue.add(tint)), far = exp(V.y.mul(-1.5)).mul(smoothstep(1, 0.72, V.y));
    return mix(c, vec3(1), core.mul(0.35)).mul(core.add(halo)).mul(s.mul(1.9).add(0.2)).mul(loud).mul(far).mul(2).mul(on).mul(S.light);
  })();
  const fans = new THREE.Mesh(copies(new THREE.PlaneGeometry(2, 1, 1, 1).translate(0, 0.5, 0), { aA: A }), m);

  // ---- Sheets, and the cone (the same thing rolled up).
  const sheet = (cone: boolean) => {
    const n = glowing(), b = attribute('aA', 'vec4'), r = y.mul(y.mul(0.35).add(0.65)).mul(cone ? 150 : 190), ang = x, k = b.x;
    const place = (r_: any, g: any) => {
      if (cone) { const w = g.mul(Math.PI).add(t.mul(0.05)), wide = r_.mul(0.27).mul(sin(g.mul(Math.PI * 5).add(t.mul(0.5))).mul(0.035).add(1)); return vec3(cos(w).mul(wide), sin(w).mul(wide).add(r_.mul(0.03)).add(Y + 13), r_.sub(95)); }
      // (From its lamp, over your head and out the other side, rippling like cloth in a light wind.)
      const w = g.mul(0.62).add(sin(t.mul(0.13).add(k.mul(2))).mul(0.12)), h = sin(g.mul(6).add(t.mul(0.55)).add(k.mul(3))).mul(0.045).add(sin(g.mul(13).sub(t.mul(0.4))).mul(0.014)).add(g.mul(sin(t.mul(0.17).add(k.mul(1.3)))).mul(0.16)).add(0.105), lx = sin(w).mul(r_), lz = cos(w).mul(r_).sub(78), q = b.z;
      return vec3(lx.mul(cos(q)).sub(lz.mul(sin(q))), h.mul(r_).add(Y + 5), lx.mul(sin(q)).add(lz.mul(cos(q))));
    };
    const U = varying(vec2(x, r), 'vU'), N = varying(vec3(0), 'vN'), hue_ = varying(b.w, 'vT'), loud_ = varying(F.rings(float(7).add(k), 1.3).mul(0.7).add(kick.y.mul(0.35)).add(0.55), 'vL'), shown = cone ? is(2) : is(1).add(is(3));
    n.positionNode = Fn(() => { const p = place(r.mul(up), ang); N.assign(cross(place(r.add(0.5), ang).sub(p), place(r.add(0.01), ang.add(0.01)).sub(p))); return mix(vec3(0, -900, 0), p, shown.mul(step(0.001, on))); })();
    n.colorNode = Fn(() => {
      const v = positionWorld.sub(cameraPosition), d = length(v), s = smoke(positionWorld), thin = abs(dot(normalize(N), v.div(d))), slant = float(0.34).div(thin.add(0.2)).min(1.5); // (Seen along itself a sheet is brighter: there is more of it in the way.)
      const rays = soft(vec2(U.x.mul(cone ? 3 : 1.3).add(hue_), t.mul(0.011))).a.mul(0.5).add(0.6), edge = cone ? float(1) : smoothstep(1, 0.985, abs(U.x)), rim = cone ? float(0) : smoothstep(0.975, 0.992, abs(U.x)).mul(0.9), c = S.paint(S.hue.add(hue_).add(U.x.mul(cone ? 0 : 0.07)));
      return c.mul(s.mul(1.15).add(0.035)).mul(slant).mul(rays).mul(edge).mul(rim.add(1)).mul(float(34).div(U.y.add(26)).add(0.16)).mul(smoothstep(cone ? 150 : 190, cone ? 96 : 120, U.y)).mul(smoothstep(1.5, 7, d)).mul(loud_).mul(1.25).mul(on).mul(S.light);
    })();
    const B = cone ? [0, 0, 0, 0.2] : [0, 0, 0.35, 0, 1, 0, 0.35 + TAU * 0.37, 0.36];
    return new THREE.Mesh(copies(new THREE.PlaneGeometry(2, 1, cone ? 160 : 80, 20).translate(0, 0.5, 0), { aA: B }), n);
  };

  // ---- The lamps themselves: a hard point with a star round it.
  const P: number[] = []; for (let k = 0; k < FANS; k++) { const w = (k / FANS) * TAU + TAU / 12; P.push(Math.sin(w) * 62, Y + 0.6, -Math.cos(w) * 62, (k % 2) * 0.36); }
  const g = glowing(), l = attribute('aA', 'vec4'), q = varying(positionGeometry.xy.mul(2), 'vQ'), lc = varying(l.w, 'vT'); g.positionNode = l.xyz.add(cameraWorldMatrix.mul(vec4(1, 0, 0, 0)).xyz.mul(x).add(cameraWorldMatrix.mul(vec4(0, 1, 0, 0)).xyz.mul(y)).mul(7).mul(up));
  g.colorNode = (() => { const d = length(q), star = exp(abs(q.x.mul(q.y)).mul(-90)).mul(exp(d.mul(-5))); return mix(S.paint(S.hue.add(lc)), vec3(1), exp(d.mul(-9))).mul(exp(d.mul(d).mul(-130)).mul(2).add(star.mul(0.7)).add(exp(d.mul(-5)).mul(0.22))).mul(smoothstep(1, 0.6, d)).mul(kick.y.mul(0.7).add(0.45)).mul(on).mul(S.light); })();
  return [sheet(false), sheet(true), fans, new THREE.Mesh(copies(new THREE.PlaneGeometry(1, 1), { aA: P }), g)];
}
