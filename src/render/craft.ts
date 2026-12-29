// @ts-nocheck -- TSL node typings are too strict for swizzles and number arguments.
// Three more hand-made worlds for the train's other window, next to the pop-up book (render/farworld.ts):
//   crayon  a colouring book: black outlines on white paper, scribbled in as they pass
//   comic   four-colour comics with printed dots; a breakdown goes black, white and red; a drop bursts
//   kraft   a town of corrugated cardboard boxes, drawn on with marker pens
// Each has a sheet for a sky, a floor, and a material for its cut-outs (models-craft.ts). `PAPER.ink` drains the
// colour on a breakdown in all of them: outlines only, black and white, or card nobody has drawn on yet.

import * as THREE from 'three/webgpu';
import {
  Fn, If, Discard, uniform, attribute, float, vec2, vec3, vec4, mix, smoothstep, step, sin, cos, abs, fract, floor, hash, max, min, atan, length, dot, clamp, pow, fwidth,
  mx_noise_float, positionWorld, positionGeometry, normalGeometry, cameraPosition, screenUV, screenCoordinate, vertexColor, texture, toneMappingExposure, select,
} from 'three/tsl';
import { U } from './shaders';
import { PAPER, Region, farAngle } from './farworld';
import { instancePosition, instanceSeed, instanceSize, instanceTint } from './instancing';
import { PRINT, COLS, ROWS, printSheet } from './print';

/** Surface ids of the cut-outs: middle to edge runs from the id to the id + 0.4 (models-paper.ts `card`). */
export const CRAFT = { crayon: 22, comic: 23, kraft: 24, kraftPrint: 25, comicPrint: 26 };
/** 0..1: the burst behind a comic's drop. */
export const BURST = uniform(0);
const WHITE = vec3(0.93, 0.925, 0.9), INK = vec3(0.012, 0.012, 0.016), RED = vec3(0.72, 0.02, 0.02);

/** Flat art is seen at its own brightness, whatever the camera's exposure is doing. */
const flat = (c: any) => pow(c.max(0.0001), vec3(1.3)).mul(float(1.55).div(toneMappingExposure));
const noise = (p: any) => mx_noise_float(p);
const turned = (p: any, a: number) => vec2(p.x.mul(Math.cos(a)).add(p.y.mul(Math.sin(a))), p.y.mul(Math.cos(a)).sub(p.x.mul(Math.sin(a))));
/** The tooth of the paper, which wax skips over: fixed to the sheet, so it hardly moves. */
const tooth = noise(screenCoordinate.xy.mul(0.42)).mul(0.6).add(noise(screenCoordinate.xy.mul(0.17)).mul(0.4));
/** Drawn again a few times a second, as hand-drawn animation is. */
const boil = floor(U.showTime.mul(5)).mul(7.31);
/** Crayon strokes `w` wide at an angle: 0 bare paper, 1 full wax. `press` is how hard. */
const strokes = (p: any, a: number, w: number, press: any) => {
  const q = turned(p, a).div(w), v = q.y.add(noise(vec2(q.x.mul(0.09), q.y.mul(0.16))).mul(1.5)).add(sin(q.x.mul(0.21)).mul(0.22));
  const line = abs(fract(v).sub(0.5)).mul(2), hard = hash(floor(v).add(900)).mul(0.35);
  return smoothstep(0.32, -0.12, line.sub(press).sub(hard).sub(0.12).add(tooth.mul(0.55)));
};
/** Halftone dots at 45 degrees: `tone` 0 none .. 1 solid, `cell` in the units of p. */
const dots = (p: any, cell: any, tone: any) => {
  const q = turned(p, 0.785).div(cell), r = length(fract(q).sub(0.5)), aa = fwidth(q.x).add(fwidth(q.y)).mul(0.6).clamp(0.02, 0.6);
  return smoothstep(aa, aa.negate(), r.sub(tone.max(0).sqrt().mul(0.72)));
};
const line = (d: any, r: any, soft: any) => smoothstep(r.add(soft), r.sub(soft), abs(d));
const dome = (d: any) => vec2(atan(d.x, d.z.max(0.001)), d.y.div(length(d.xz).max(0.001)));
/** Where the page ends as it turns: 0 at its edge. */
const edgeOf = (R: Region, a: any) => { const turning = step(-1.6, R.from).add(step(R.to, 1.6)).min(1); return min(a.sub(R.from), R.to.sub(a)).add(turning.oneMinus().mul(9)); };

// ---------------------------------------------------------------- skies
const SKIES = {
  crayon: (p: any) => {
    const c = vec3(WHITE).toVar(), px = 0.0011, k = PAPER.ink;
    const put = (col: any, a: any) => c.assign(mix(c, col, a.clamp(0, 1)));
    // The sky is a band along the top of the paper, as everybody knows, scrubbed in with the side of the crayon.
    const low = p.y.add(noise(vec2(p.x.mul(7), 3)).mul(0.035)).add(noise(vec2(p.x.mul(31), 5)).mul(0.012));
    put(vec3(0.10, 0.36, 0.80), strokes(p, 0.16, 0.016, smoothstep(0.24, 0.5, low).mul(0.75)).mul(smoothstep(0.23, 0.27, low)).mul(k));
    // A sun in the corner, with a face, and rays that wag on the beat.
    const s = p.sub(vec2(-0.42, mix(0.16, 0.36, PAPER.sun))), r = length(s), w = atan(s.y, s.x), rr = r.add(noise(s.mul(9).add(boil)).mul(0.006));
    const ray = abs(fract(w.mul(14 / 6.28318).add(sin(U.beatPhase.mul(6.28318)).mul(0.06))).sub(0.5));
    put(vec3(0.98, 0.42, 0.03), smoothstep(0.1, 0.04, ray).mul(smoothstep(0.005, -0.005, abs(r.sub(0.155)).sub(0.03))).mul(tooth.mul(0.5).add(0.9)).mul(k.mul(0.9).add(0.1)));
    put(vec3(0.98, 0.72, 0.04), smoothstep(0.004, -0.004, rr.sub(0.1)).mul(mix(1, strokes(s, 0.7, 0.012, float(0.75)), 0.8)).mul(k));
    put(INK, line(rr.sub(0.103), float(0.0024), float(px)).mul(0.9));
    for (const x of [-0.034, 0.034]) put(INK, smoothstep(0.009, 0.006, length(s.sub(vec2(x, 0.022)).mul(vec2(1, 0.7)))));
    put(INK, line(length(s.sub(vec2(0, 0.004))).sub(0.055), float(0.0026), float(px)).mul(step(s.y, -0.012)));
    // Curly clouds, and birds that are all the letter m.
    const cx = p.x.add(U.showTime.mul(0.006)).mul(1.9), id = floor(cx), h = hash(id.add(77)), q = vec2(fract(cx).sub(0.5).div(1.9), p.y.sub(h.mul(0.13).add(0.27)));
    const lump = length(q.mul(vec2(1, 1.5))).sub(abs(sin(atan(q.y.mul(1.5), q.x).mul(3.5).add(h.mul(5)))).mul(0.026).add(0.075)).add(noise(q.mul(16).add(boil)).mul(0.006));
    put(WHITE, smoothstep(0.002, -0.002, lump)); put(INK, line(lump, float(0.0023), float(px)).mul(0.9));
    const curl = atan(q.y, q.x).div(6.28318).add(length(q).mul(26)); put(INK, line(fract(curl).sub(0.5).div(26), float(0.0018), float(px)).mul(step(length(q), 0.036)).mul(0.8));
    const bx = p.x.sub(U.showTime.mul(0.011)).mul(3.7), bi = hash(floor(bx).add(31)), b = vec2(fract(bx).sub(0.5).div(3.7), p.y.sub(bi.mul(0.2).add(0.16)));
    const flap = sin(U.beatPhase.mul(6.28318).add(bi.mul(6))).mul(0.3).add(0.8);
    put(INK, line(b.y.sub(abs(sin(b.x.mul(110))).mul(0.016).mul(flap)), float(0.002), float(px)).mul(step(abs(b.x), 0.0285)).mul(step(0.55, bi)));
    // A rainbow when the drop comes: a crayon for every stripe.
    const arc = length(p.sub(vec2(0.5, -0.22))).add(noise(p.mul(12)).mul(0.004)), n = floor(arc.sub(0.5).div(0.022)), on = step(0, n).mul(step(n, 5.5)).mul(BURST).mul(k);
    const cols = select(n.lessThan(0.5), vec3(0.48, 0.12, 0.62), select(n.lessThan(1.5), vec3(0.08, 0.25, 0.8), select(n.lessThan(2.5), vec3(0.08, 0.6, 0.2), select(n.lessThan(3.5), vec3(0.98, 0.78, 0.05), select(n.lessThan(4.5), vec3(0.98, 0.42, 0.04), vec3(0.88, 0.06, 0.07))))));
    put(cols, on.mul(smoothstep(0.42, -0.1, abs(fract(arc.sub(0.5).div(0.022)).sub(0.5)).sub(0.1).add(tooth.mul(0.5)))).mul(smoothstep(-0.02, 0.05, p.y)));
    return flat(c);
  },
  comic: (p: any) => {
    const px = fwidth(p.y).max(0.0006), k = PAPER.ink;
    const c = mix(vec3(0.98, 0.80, 0.42), vec3(0.03, 0.42, 0.72), smoothstep(0.02, 0.1, p.y)).toVar();
    // Printed sky: magenta-free cyan, thinning to dots, then to paper, at the horizon.
    c.assign(mix(vec3(0.96, 0.93, 0.80), vec3(0.03, 0.46, 0.76), dots(p, float(0.0105), smoothstep(0.02, 0.62, p.y).mul(1.15).add(0.06))));
    // The drop: a burst of wedges from behind the skyline, jumping round with the beat.
    const q = p.sub(vec2(0.02, 0.07)), w = atan(q.y, q.x), spin = floor(U.showTime.mul(9)).mul(0.37), wedge = fract(w.mul(18 / 6.28318).add(noise(vec2(floor(w.mul(18 / 6.28318)), spin)).mul(0.2))), ra = length(q);
    const burst = mix(vec3(0.98, 0.70, 0.02), vec3(0.88, 0.07, 0.03), step(0.5, wedge)), lines = step(hash(floor(w.mul(150 / 6.28318)).add(300).add(spin)).mul(0.9).add(0.22), ra).mul(step(0.45, hash(floor(w.mul(150 / 6.28318)).add(900).add(spin))));
    c.assign(mix(c, mix(mix(burst, vec3(1, 0.93, 0.6), dots(p, float(0.013), float(0.75).sub(ra.mul(1.6)).max(0))), INK, lines), step(ra.mul(0.4), BURST.mul(1.02).sub(0.01))));
    // Clouds: a fat line, a flat fill, a few dots underneath.
    const cx = p.x.add(U.showTime.mul(0.007)).mul(1.5), id = floor(cx), h = hash(id.add(41)), u = fract(cx).sub(0.5).div(1.5), v = p.y.sub(h.mul(0.16).add(0.2));
    const top = u.div(0.2).mul(u.div(0.2)).oneMinus().max(0).sqrt().mul(0.06).mul(abs(sin(u.mul(34).add(h.mul(9)))).mul(0.6).add(0.6)), cl = max(max(v.sub(top), v.negate().sub(0.012)), abs(u).sub(0.2));
    const cloud = step(0.25, h).mul(BURST.oneMinus());
    c.assign(mix(c, INK, smoothstep(px, px.negate(), cl.sub(0.0045)).mul(cloud)));
    c.assign(mix(c, mix(WHITE, vec3(0.25, 0.62, 0.84), dots(p, float(0.0105), smoothstep(0.03, -0.012, v).mul(0.6))), smoothstep(px, px.negate(), cl).mul(cloud)));
    // The breakdown: night in black ink, a great white moon, its light ruled across the dark.
    const m = length(p.sub(vec2(-0.3, 0.3))), beam = fract(p.y.mul(46).add(noise(vec2(p.x.mul(3), p.y.mul(9))).mul(0.8)));
    const night = mix(INK, WHITE, max(smoothstep(px, px.negate(), m.sub(0.125)).mul(step(0.018, abs(noise(p.mul(19)).sub(0.25)))), smoothstep(0.1, 0.02, beam.sub(smoothstep(0.55, 0.13, m).mul(0.42))).mul(step(0.13, m)).mul(step(m, 0.6))));
    c.assign(mix(night, c, smoothstep(-0.1, 0.1, k.mul(1.3).sub(0.15).sub(p.y.mul(0.2)))));
    return flat(c);
  },
  kraft: (p: any) => {
    const c = cardboard(p.mul(9), 1).mul(1.25).toVar(), k = PAPER.ink;
    const ink = (col: any, a: any) => c.mulAssign(mix(vec3(1), col, a.clamp(0, 1)));
    // A board leant up for a sky. Blue marker, running out towards the bottom.
    const v = p.y.mul(26).add(noise(p.mul(vec2(2.5, 9))).mul(0.7)), id = floor(v), end = noise(vec2(id.mul(3.1), 1)).mul(0.5);
    const dry = smoothstep(0.75, 0.2, noise(vec2(p.x.mul(5), id.mul(7)).add(noise(p.mul(vec2(20, 300))).mul(1.5))).add(0.25));
    ink(vec3(0.09, 0.62, 1.75), smoothstep(0.48, 0.42, abs(fract(v).sub(0.5))).mul(dry).mul(step(0.16, p.y.add(end.mul(0.1)))).mul(k).mul(0.85));
    // The flap's crease, and brown tape along it.
    const seam = p.x.sub(0.62), tape = step(abs(seam), 0.055).mul(step(0.0, p.y)); c.mulAssign(line(p.y.sub(0.61), float(0.003), float(0.003)).mul(0.4).oneMinus());
    c.assign(mix(c, vec3(0.50, 0.30, 0.10).mul(noise(p.mul(vec2(140, 3))).mul(0.12).add(1.02)).add(smoothstep(0.02, 0, abs(p.y.sub(0.3).sub(seam.mul(0.6)))).mul(0.10)), tape.mul(0.85)));
    // Cut-outs hung on string: a sun, and clouds, each casting a shadow on the board behind.
    const hang = (d: (q: any) => any, x: any, y: any, col: any, drawn: number) => {
      c.mulAssign(smoothstep(0.03, -0.012, d(p.add(vec2(-0.016, 0.022)))).mul(0.42).oneMinus());
      const e = d(p);
      c.assign(mix(c, vec3(0.75, 0.68, 0.52), line(p.x.sub(x), float(0.0011), float(0.0008)).mul(step(0, e)).mul(step(y, p.y)).mul(step(e, 5))));
      c.assign(mix(c, vec3(0.62, 0.44, 0.25), smoothstep(0.0012, -0.0012, e)));
      c.assign(mix(c, cardboard(p.mul(11).add(drawn * 9), 1).mul(1.4).mul(mix(vec3(1), col, k)), smoothstep(0.0012, -0.0012, e.add(0.006))));
      ink(vec3(0.08), line(e.add(0.017), float(0.0032), float(0.001)).mul(k.mul(0.95)));
    };
    const at = vec2(-0.36, mix(0.2, 0.37, PAPER.sun)), swing = sin(U.beatPhase.mul(6.28318)).mul(0.05);
    hang((q: any) => { const s = q.sub(at), w = atan(s.y, s.x).add(swing); return length(s).sub(0.12).sub(abs(fract(w.mul(12 / 6.28318)).sub(0.5)).mul(0.075)); }, at.x, at.y, vec3(1.5, 1.1, 0.12), 1);
    const cx = p.x.add(U.showTime.mul(0.005)).mul(1.7), ci = floor(cx), h = hash(ci.add(55)), mid = ci.add(0.5).div(1.7).sub(U.showTime.mul(0.005));
    hang((q: any) => { const u = q.x.sub(mid), y = q.y.sub(h.mul(0.16).add(0.26)); return min(min(length(vec2(u, y)).sub(0.062), length(vec2(u.sub(0.068), y.add(0.018))).sub(0.044)), length(vec2(u.add(0.07), y.add(0.014))).sub(0.048)).add(step(h, 0.3).mul(9)); }, mid, h.mul(0.16).add(0.26), vec3(1.35, 1.45, 1.6), 2);
    return c.mul(float(1.15).div(toneMappingExposure));
  },
};

/** Corrugated board: brown, flecked, the flutes just showing through as ribs. `rib` 0..1. */
function cardboard(p: any, rib: any) {
  const w = fwidth(p.x).mul(1.6), flutes = sin(p.x.mul(31)).mul(clamp(float(1).sub(w.mul(7)), 0, 1)).mul(rib);
  const fleck = noise(p.mul(vec2(9, 23))).mul(0.06).add(noise(p.mul(1.3)).mul(0.09)).add(noise(p.mul(vec2(0.6, 41))).mul(0.05));
  return vec3(0.47, 0.285, 0.135).mul(fleck.add(1).add(flutes.mul(0.055)));
}

export function makeCraftSky(kind: string, R: Region): THREE.MeshBasicNodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, fog: false });
  m.colorNode = Fn(() => {
    const d = positionWorld.sub(cameraPosition).normalize(), p = dome(d);
    Discard(p.x.lessThan(R.from).or(p.x.greaterThan(R.to)));
    const c = SKIES[kind](p).toVar(), e = edgeOf(R, p.x);
    // The page's edge: a comic has a gutter with a ruled border, the others a cut edge and its shade.
    if (kind === 'comic') { c.assign(mix(c, flat(INK), step(e, 0.05))); c.assign(mix(c, flat(WHITE), step(e, 0.042))); }
    else { c.mulAssign(e.mul(-7).exp().mul(0.5).oneMinus()); c.assign(mix(c, kind === 'kraft' ? vec3(0.6, 0.42, 0.24) : flat(WHITE), smoothstep(0.03, 0.02, e))); }
    return vec4(c, 1);
  })();
  return m;
}

// ---------------------------------------------------------------- floors
export function makeCraftFloor(kind: string, R: Region): THREE.Material {
  const lit = kind === 'kraft';
  const m = lit ? new THREE.MeshLambertNodeMaterial({ side: THREE.DoubleSide, fog: false }) : new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, fog: false });
  const page = Fn(() => {
    const a = farAngle();
    Discard(a.lessThan(R.from).or(a.greaterThan(R.to)));
    const p = positionWorld.xz, far = length(p.sub(cameraPosition.xz)), w = fwidth(p.x).add(fwidth(p.y)), k = PAPER.ink, near = smoothstep(110, 25, far);
    const c = vec3(WHITE).toVar(), put = (col: any, al: any) => c.assign(mix(c, col, al.clamp(0, 1)));
    const wander = sin(p.x.mul(0.031)).mul(5).add(sin(p.x.mul(0.083)).mul(2)), hand = noise(p.mul(0.6)).mul(0.35), rule = (d: any, r: number) => smoothstep(w.mul(0.8).add(r), w.mul(0.3).add(r * 0.6), abs(d));
    const river = abs(p.y.sub(29).sub(wander).add(hand)), plot = noise(p.mul(0.024)).add(hand.mul(0.1));
    if (kind === 'crayon') {
      // Grass in hard green strokes, a second green over some of it, a blue river and a grey road, all with their black lines.
      const g = strokes(p.add(noise(p.mul(0.11)).mul(1.6)), 1.05, 0.3, float(0.55).add(noise(p.mul(0.05)).mul(0.3))), g2 = strokes(p, 0.35, 0.34, float(0.3));
      put(vec3(0.16, 0.58, 0.10), mix(float(0.62), g, near).mul(k));
      put(vec3(0.05, 0.36, 0.12), mix(float(0.4), g2, near).mul(smoothstep(0.1, 0.14, plot)).mul(k));
      put(WHITE, step(river, 3.4)); put(vec3(0.08, 0.38, 0.86), mix(float(0.65), strokes(p, 0.08, 0.4, float(0.5)), near).mul(step(river, 3.2)).mul(k));
      put(INK, rule(river.sub(3.4), 0.07));
      put(INK, rule(plot.sub(0.12).mul(30), 0.08).mul(near).mul(0.7));
      c.assign(mix(c, mix(vec3(0.5, 0.74, 0.44), vec3(0.9), k.oneMinus()), smoothstep(120, 700, far)));
    } else if (kind === 'comic') {
      const road = p.y.sub(12.4), cell = float(0.24);
      c.assign(mix(vec3(0.42, 0.66, 0.10), vec3(0.97, 0.76, 0.14), step(0.1, plot)));
      put(vec3(0.05, 0.42, 0.16), dots(p, cell, smoothstep(-0.25, 0.1, plot).oneMinus().mul(0.55).add(0.1)).mul(near));
      put(INK, rule(plot.sub(0.1).mul(30), 0.1));
      put(vec3(0.03, 0.42, 0.70), step(river, 3.3)); put(WHITE, step(0.86, fract(p.y.mul(0.6).add(sin(p.x.mul(0.8)).mul(0.2)))).mul(step(0.35, noise(p.mul(vec2(0.3, 0.9))))).mul(step(river, 3))); put(INK, rule(river.sub(3.3), 0.13));
      put(vec3(0.42, 0.45, 0.50), step(abs(road), 2)); put(vec3(0.24, 0.26, 0.32), dots(p, float(0.3), smoothstep(-2, 2, road).mul(0.6)).mul(step(abs(road), 2)).mul(near));
      put(INK, rule(abs(road).sub(2), 0.11)); put(WHITE, step(abs(road), 0.1).mul(step(0.5, fract(p.x.div(5)))));
      const bw = mix(INK, WHITE, max(step(river, 3.3), max(rule(abs(road).sub(2), 0.12), step(abs(road), 0.12).mul(step(0.5, fract(p.x.div(5)))))).add(step(0.86, fract(p.y.mul(0.35).add(noise(p.mul(0.2)).mul(0.5)))).mul(near).mul(0.9)).min(1));
      c.assign(mix(bw, c, step(0.4, k)));
      c.assign(mix(c, mix(INK, vec3(0.8, 0.78, 0.4), step(0.4, k)), smoothstep(200, 900, far)));
    } else {
      // Single-faced board, flutes up: they run away from the line and turn like spokes.
      const flute = sin(p.x.mul(8.4)), fade = clamp(float(1).sub(w.mul(1.5)), 0, 1), sheet = floor(p.x.div(31)), seam = abs(fract(p.x.div(31)).sub(0.5).mul(31).add(noise(p.mul(1.7)).mul(0.25)).add(noise(p.mul(6)).mul(0.08))).sub(15.5).negate();
      c.assign(vec3(0.47, 0.285, 0.135).mul(noise(p.mul(vec2(2, 0.6))).mul(0.12).add(noise(p.mul(0.2)).mul(0.12)).add(0.95).add(hash(sheet.add(500)).mul(0.14))).mul(flute.mul(0.3).mul(fade).add(0.82)));
      const wet = (col: any, al: any, w2: number, an: number) => { const q = turned(p, an).div(w2), b = abs(fract(q.y.add(noise(q.mul(0.12)).mul(0.8))).sub(0.5)); c.mulAssign(mix(vec3(1), col, al.mul(k).mul(mix(float(0.8), smoothstep(0.5, 0.4, b).mul(0.8).add(smoothstep(0.42, 0.5, b).mul(1.0)), near)).clamp(0, 1))); };
      wet(vec3(0.22, 0.95, 0.35), smoothstep(0.08, 0.1, plot), 0.7, 1.2);
      wet(vec3(0.10, 0.55, 1.5), step(river, 3.2), 0.6, 0.05);
      c.mulAssign(rule(river.sub(3.3), 0.14).mul(k).mul(0.9).oneMinus());
      c.mulAssign(smoothstep(0.5, 0.0, seam).mul(0.55).oneMinus());
      c.assign(mix(c, vec3(0.5, 0.33, 0.17), smoothstep(150, 800, far)));
    }
    const e = edgeOf(R, a);
    if (kind === 'comic') { c.assign(mix(c, INK, step(e, 0.05))); c.assign(mix(c, WHITE, step(e, 0.042))); } else c.mulAssign(e.mul(-7).exp().mul(0.5).oneMinus());
    return c;
  });
  const c = page().toVar();
  m.colorNode = vec4(lit ? c : flat(c), 1);
  if (lit) m.emissiveNode = c.mul(max(PAPER.lamp.add(0.27), smoothstep(60, 500, length(positionWorld.xz.sub(cameraPosition.xz))).mul(0.6)));
  return m;
}

// ---------------------------------------------------------------- cut-outs
/** One square of the printed sheet (flipped: this whole side of the train is built as a mirror image), a different one for each copy of the model: x ink, y second colour. */
const printed = (kind: readonly [number, number]) => {
  const v = vertexColor(), i = floor(fract(instanceSeed.mul(3.7).add(v.b.mul(0.618))).mul(kind[1])).add(kind[0]);
  const at = vec2(i.mod(COLS).add(v.r.oneMinus().clamp(0.004, 0.996)).div(COLS), float(1).sub(floor(i.div(COLS)).add(1).sub(v.g.clamp(0.004, 0.996)).div(ROWS)));
  return texture(printSheet(), at).rg;
};
const shape = () => {
  const id = attribute('mat', 'float'), kind = floor(id.add(0.05)), P = positionGeometry.mul(instanceSize), N = abs(normalGeometry);
  const q = select(N.y.greaterThan(max(N.x, N.z)), P.xz, select(N.x.greaterThan(N.z.mul(1.6)), P.zy, P.xy)).add(instanceSeed.mul(40));
  const dz = positionWorld.z.sub(cameraPosition.z).max(2), rim = id.sub(kind).div(0.4).clamp(0, 1);
  return { id, kind, P, q, dz, rim, base: vertexColor().rgb.mul(instanceTint) };
};

/** Crayon and comic: art on paper, so no light falls on it. */
export function makeFlatCraft(): THREE.MeshBasicNodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, fog: false });
  m.positionNode = instancePosition();
  const { kind, P, q, dz, rim, base } = shape(), word = printed(PRINT.word);
  const pen = (r: number) => { const t = float(1).sub(dz.mul(r).div(0.11).clamp(0.16, 0.62)); return smoothstep(t.sub(0.1), t.add(0.06), rim.mul(noise(q.mul(1.4).add(boil)).mul(0.35).add(1))); };
  m.colorNode = Fn(() => {
    const c = vec3(WHITE).toVar();
    If(kind.lessThan(22.5), () => {
      // Scribbled in as it goes by: it comes into the window as an outline.
      const s = q.div(dz), done = smoothstep(0.0, 0.3, screenUV.x.add(noise(s.mul(20)).mul(0.1)).sub(0.03)).mul(PAPER.ink), lean = hash(floor(instanceSeed.mul(97)).add(400));
      const wax = mix(strokes(s, 0.75, 0.0105, done.mul(0.95).sub(0.35)), strokes(s, 1.15, 0.0125, done.mul(0.95).sub(0.35)), step(0.5, lean)).mul(smoothstep(0.02, 0.15, done));
      const again = strokes(s, -0.3, 0.013, float(0.12)).mul(step(0.62, noise(s.mul(17)).add(0.5))).mul(done);
      const bright = base.mul(1.12).add(0.015);
      c.assign(mix(c, bright, wax)); c.assign(mix(c, bright.mul(0.62), again.mul(0.7)));
      c.assign(mix(c, INK, pen(0.0034).mul(smoothstep(0.75, 0.35, tooth.add(0.15)).mul(0.5).add(0.5))));
    }).ElseIf(kind.lessThan(23.5), () => {
      const lum = dot(base, vec3(0.3, 0.6, 0.1)), side = noise(q.mul(0.33)).mul(0.25).add(smoothstep(5.5, 0.0, P.y).mul(0.45)).add(abs(normalGeometry.x).mul(0.5));
      const cell = dz.mul(0.0088), fill = mix(base, base.mul(vec3(0.42, 0.36, 0.5)), dots(q, cell, side));
      c.assign(mix(fill, mix(fill, vec3(1), 0.75), dots(q, cell, smoothstep(0.75, 1.3, noise(q.mul(0.2).add(9)).add(P.y.mul(0.05))).mul(0.5))));
      // By night: black shapes, white where the light catches, and only the red is left.
      const rule = step(fract(q.x.add(q.y).div(dz.mul(0.011))), smoothstep(0.08, 0.6, lum).mul(0.9).sub(side.mul(0.5)));
      const red = step(base.g.mul(3), base.r).mul(step(0.3, base.r)), night = mix(mix(INK, WHITE, rule), RED, red);
      c.assign(mix(mix(night, INK, side.sub(0.42).mul(9).clamp(0, 1).mul(red.oneMinus())), c, step(0.4, PAPER.ink)));
      const edge = pen(0.0042);
      c.assign(mix(c, mix(mix(WHITE, INK, step(0.25, lum)), INK, step(0.4, PAPER.ink)), edge));
    }).Else(() => {
      Discard(max(word.x, word.y).lessThan(0.35));
      c.assign(mix(c, vec3(0.90, 0.05, 0.03), step(word.x, word.y))); c.assign(mix(c, INK, smoothstep(0.35, 0.65, word.x)));
    });
    return vec4(flat(c), 1);
  })();
  return m;
}

/** Card and marker pen: real card in real light. A black (0,0,0) colour means nobody has drawn on it. */
export function makeKraft(): THREE.MeshLambertNodeMaterial {
  const m = new THREE.MeshLambertNodeMaterial({ side: THREE.DoubleSide, fog: false });
  m.positionNode = instancePosition();
  const { id, kind, P, q, dz, rim, base } = shape(), label = printed(PRINT.firm);
  const col = Fn(() => {
    const c = cardboard(q.mul(1.3), 0.8).mul(hash(floor(instanceSeed.mul(97)).add(60)).mul(0.22).add(0.98)).toVar(), k = PAPER.ink;
    If(kind.greaterThan(24.5), () => {
      // Printed by the firm, long ago, a bit faded: this ink never goes.
      const worn = noise(q.mul(5)).mul(0.25).add(0.85), b = fract(instanceSeed.mul(5.3).add(vertexColor().b));
      const second = select(b.lessThan(0.34), vec3(0.75, 0.10, 0.10), select(b.lessThan(0.67), vec3(0.10, 0.28, 0.62), vec3(0.10, 0.42, 0.22)));
      c.assign(mix(c, second.mul(0.55), label.y.mul(worn).mul(1.05).min(1))); c.assign(mix(c, vec3(0.035, 0.03, 0.03), label.x.mul(worn).mul(1.1).min(1)));
    }).Else(() => {
      const mark = step(0.002, base.r.add(base.g).add(base.b)).mul(k), s = q.div(dz.mul(0.017)), v = s.y.mul(0.96).add(s.x.mul(0.28)).add(noise(s.mul(0.16)).mul(0.9)), b = abs(fract(v).sub(0.5));
      // Marker: wet stripes, darker where they overlap, missing a corner here and there.
      const pass = smoothstep(0.5, 0.43, b).mul(0.2).add(0.62).add(smoothstep(0.4, 0.48, b).mul(0.3)), miss = step(0.93, hash(floor(v).add(floor(s.x.mul(0.05)).mul(31)).add(800))).mul(step(0.3, b));
      c.assign(mix(c, mix(c.mul(base.mul(2.6).min(1.6)), base.mul(1.15), 0.6), mark.mul(pass).mul(miss.oneMinus())));
      const t = float(0.95).sub(dz.mul(0.0062).div(0.11).clamp(0.2, 0.75)), wob = rim.mul(noise(q.mul(1.1)).mul(0.3).add(1));
      c.mulAssign(smoothstep(t.sub(0.08), t, wob).mul(smoothstep(0.99, 0.9, rim)).mul(mark).mul(0.94).oneMinus());
      // The cut edge: two liners and the flute between them.
      const across = id.sub(kind).sub(0.41).div(0.08), run = P.x.add(P.y).add(P.z), wave = abs(across.sub(0.5).sub(sin(run.mul(26)).mul(0.3))), show = clamp(float(1.4).sub(fwidth(run).mul(16)), 0, 1);
      const flute = max(smoothstep(0.17, 0.09, wave), step(0.36, abs(across.sub(0.5))));
      c.assign(mix(c, vec3(0.60, 0.40, 0.21).mul(mix(float(0.72), flute.mul(0.8).add(0.2), show)), step(0.405, id.sub(kind))));
    });
    return c;
  })().toVar();
  m.colorNode = vec4(col, 1);
  m.emissiveNode = col.mul(PAPER.lamp.add(0.34));
  return m;
}
