// @ts-nocheck -- TSL node typings are too strict for swizzles and number arguments.
// Floors to stand on, as good a base for anything as the disco's tiles: wet pavement, and a pool of shimmering water. Both
// are mirrors of a kind, so they belong to whatever stands over them. Name one as a backdrop (BACK="pool+lasers"), in a
// place with no tiles. When one goes and another comes they melt: the same cloud says where each is, so what the one gives
// up the other takes, in patches, and nothing slides under your feet.
import * as THREE from 'three/webgpu';
import { Fn, Discard, atan, positionWorld, cameraPosition, vec2, vec3, float, mix, max, abs, exp, pow, dot, sin, cos, floor, fract, length, normalize, smoothstep, step, fwidth, hash } from 'three/tsl';
import { soft } from './noise';
import { solid, under, type Forms, type Scene3 } from './solid-forms';

const MOON = [-0.36, 0.5, -0.78];

/** Wet stone, in which every light stands on its head as a long streak: one to each band of the music, all the way round. `old`: 0 big slabs, 1 cobbles (drier, and lit by lamps). `rain`: how hard it falls. `top`: seen from so far off that no paving shows. */
export const paving = (F: Forms, S: Scene3, old: any, rain: any, top = false) => {
  const w = positionWorld, gd = length(w.xz), eye = normalize(w.sub(cameraPosition)), gq = soft(w.xz.mul(0.043)), gf = soft(w.xz.mul(0.41)), t = S.t, hue = (k: any) => S.paint(S.hue.add(k));
  const size = mix(1.2, 0.34, old), cell = w.xz.div(size).add(vec2(floor(w.z.div(size)).mul(0.5), 0)), aa = fwidth(cell.x).add(fwidth(cell.y)), joint = smoothstep(0.5, 0.43, max(abs(fract(cell.x).sub(0.5)), abs(fract(cell.y).sub(0.5)))), slab = mix(joint.mul(0.6).add(0.4), float(0.85), smoothstep(0.15, 0.6, aa)), tone = hash(floor(cell.x).mul(37).add(floor(cell.y).mul(91)).add(50000)).mul(0.35).add(0.75);
  const wetness = smoothstep(0.35, 0.62, gq.r).mul(mix(1, 0.45, old)), f = pow(eye.y.abs().oneMinus(), 3).mul(0.9).add(0.06), a = atan(w.x.add(eye.x.mul(16)), w.z.add(eye.z.mul(16))).mul(15).add(gf.r.sub(0.5).mul(0.55)), i = floor(a), streak = smoothstep(0.5, 0.12, abs(fract(a).sub(0.5))), lit = S.band(i.add(200).mul(7).mod(20)).x.mul(0.85).add(0.1), reach = gf.g.mul(0.7).add(0.5), mirror = mix(hue(hash(i.add(900)).mul(0.5)), vec3(1, 0.6, 0.28), old.mul(0.7)).mul(streak).mul(lit).mul(f).mul(reach).mul(wetness.mul(0.85).add(0.15));
  if (top) return vec3(0.028, 0.03, 0.038).mul(0.68).mul(gf.g.mul(0.5).add(0.6)).add(mirror).add(hue(0.1).mul(F.spread(w.x, w.z)).mul(0.1));
  const dropAt = floor(w.xz.mul(1.3)), h = hash(dropAt.x.add(500).mul(71).add(dropAt.y.add(500).mul(211))), age = fract(t.mul(0.9).add(h.mul(13))), ring = smoothstep(0.045, 0, abs(length(fract(w.xz.mul(1.3)).sub(0.5)).sub(age.mul(0.42)))).mul(age.oneMinus()).mul(step(0.45, h)).mul(exp(gd.mul(-0.12))).mul(rain);
  return mix(vec3(0.028, 0.03, 0.038), vec3(0.13, 0.105, 0.085), old).mul(slab).mul(tone).mul(gf.g.mul(0.5).add(0.6)).add(mirror).add(hue(0.5).mul(ring).mul(wetness).mul(0.28)).add(hue(0.1).mul(F.spread(w.x, w.z)).mul(slab).mul(tone).mul(0.17));
};

/** Dark water that is never still. What it shows is worked out from where each facet of it looks: columns of light far off, one to a band, and a glitter of moonlight. The kicks go out over it as rings. */
const pool = (F: Forms, S: Scene3) => {
  const w = positionWorld, d = length(w.xz), eye = normalize(w.sub(cameraPosition)), t = S.t, hue = (k: any) => S.paint(S.hue.add(k)), p = w.xz;
  const a = soft(p.mul(0.047).add(vec2(sin(t.mul(0.21)), cos(t.mul(0.17))).mul(0.035))), b = soft(p.mul(0.131).add(vec2(cos(t.mul(0.29)), sin(t.mul(0.33))).mul(0.03)).add(0.4)), c = soft(p.mul(0.37).add(vec2(sin(t.mul(0.47)), sin(t.mul(0.41)).mul(0.8)).mul(0.03)).add(0.7));
  const rings = F.spread(p.x, p.y), tip = a.rg.sub(0.5).mul(0.24).add(b.gr.sub(0.5).mul(0.2)).add(c.rg.sub(0.5).mul(0.13)).add(rings.mul(0.05)), n = normalize(vec3(tip.x, 1, tip.y)), r = eye.sub(n.mul(dot(eye, n).mul(2)));
  const high = r.y.abs(), glass = pow(max(dot(eye, n).negate(), 0).oneMinus(), 4).mul(0.93).add(0.07), way = atan(r.x, r.z).mul(3.5), k = floor(way), column = smoothstep(0.5, 0.05, abs(fract(way).sub(0.5))), lit = S.band(k.add(200).mul(7).mod(20)).x.mul(1.2).add(0.1);
  const sky = hue(hash(k.add(700)).mul(0.5)).mul(column).mul(lit).mul(exp(high.mul(-4.2))).mul(1.15).add(hue(high.mul(0.5).add(0.2)).mul(0.07)), moon = dot(r, normalize(vec3(...MOON))).max(0), glitter = pow(moon, 260).mul(smoothstep(0.58, 0.8, soft(p.mul(0.93).add(vec2(sin(t.mul(0.6)), cos(t.mul(0.53))).mul(0.05)).add(tip)).a)).mul(1.5).add(pow(moon, 40).mul(0.07));
  // Close by you see into it: a net of light on the bottom, as in a swimming bath at night.
  const net = pow(soft(p.mul(0.16).add(tip.mul(0.3)).add(vec2(sin(t.mul(0.19)), cos(t.mul(0.23))).mul(0.05))).b.min(soft(p.mul(0.21).sub(tip.mul(0.3)).add(vec2(cos(t.mul(0.27)), 0.3).mul(0.06))).b), 4).mul(5);
  return sky.mul(glass).add(vec3(0.85, 0.93, 1).mul(glitter).mul(glass.add(0.12))).add(hue(0.45).mul(net.mul(0.34).mul(S.band(2).x.mul(0.8).add(0.45)).add(0.035)).mul(exp(d.mul(-0.075))).mul(glass.oneMinus())).add(hue(0.1).mul(rings).mul(0.16));
};

const floorOf = (made: (F: Forms, S: Scene3) => any, low: number, other: boolean) => (F: Forms, S: Scene3, on: any): THREE.Mesh[] => {
  const m = solid(THREE.DoubleSide);
  m.colorNode = Fn(() => {
    const w = positionWorld, d = length(w.xz), cloud = soft(w.xz.mul(0.021)).r.mul(0.75).add(soft(w.xz.mul(0.13)).g.mul(0.25)), here = other ? cloud.oneMinus() : cloud, edge = on.mul(1.1).sub(here.mul(0.9)).sub(0.05); Discard(edge.lessThan(0));
    // (What fireworks and lightning throw on it, on the side they are.)
    const flash = F.flare(w.x, w.z).mul(F.storm), melt = smoothstep(0.05, 0, edge).mul(on.oneMinus().min(1)).mul(1.4);
    return made(F, S).mul(flash.mul(1.6).add(1)).add(vec3(1, 0.8, 0.5).mul(flash).mul(0.035)).mul(exp(d.mul(-0.007))).add(S.paint(S.hue.add(0.3)).mul(melt)).mul(S.light);
  })();
  const g = new THREE.Mesh(new THREE.CircleGeometry(700, 64).rotateX(-Math.PI / 2).translate(0, S.floor - low, 0), m); return [under(g)];
};
export function wetPavement(F: Forms, S: Scene3, on: any) { return floorOf((f, s) => paving(f, s, float(0), float(1)), 0.02, false)(F, S, on); }
export function shimmeringPool(F: Forms, S: Scene3, on: any) { return floorOf(pool, 0.06, true)(F, S, on); }
