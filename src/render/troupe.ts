// The cast of the stage show, and the crowd round it. Each dancer is a jointed figure (hips, waist, neck,
// shoulders, elbows, knees) whose pose is a pure function of show time and the troupe's own notes. Moves wind
// up and land: a foot comes down on the kick, hands meet on the snare. The hips ride on whichever leg reaches
// the floor, so feet stay planted. Lights sewn into each costume flare on that troupe's notes, nobody else's.
// Original characters all: padded giants, bass climbers, wind-up tin toys, sky swimmers and a chorus line.

import * as THREE from 'three/webgpu';
import { attribute, float, hash, instanceIndex, normalView, positionLocal, positionViewDirection, sin, smoothstep, uniform, vec3 } from 'three/tsl';
import type { TroupeSpec } from '../packs/types';
import { palette, U } from './shaders';
import { QUALITY } from './quality';

export interface Ev { t: number; vel: number; pitch: number; role: string; idx: number; tier: 1 | 2 | 3 }

interface Pose {
  x: number; y: number; z: number; rotY: number;
  /** The whole body tipped forward about the hips, and rocked sideways. */
  pitch: number; roll: number;
  /** Waist: bend and twist. Neck: nod and turn. */
  lean: number; twist: number; nod: number; look: number;
  /** Shoulders (minus is forwards and up), how far the arms stand out, elbows (minus bends). */
  armL: number; armR: number; spreadL: number; spreadR: number; elbowL: number; elbowR: number;
  /** Hips (minus lifts the thigh forwards) and knees (plus bends). */
  legL: number; legR: number; kneeL: number; kneeR: number;
}
const REST: Pose = { x: 0, y: 0, z: 0, rotY: 0, pitch: 0, roll: 0, lean: 0, twist: 0, nod: 0, look: 0, armL: 0, armR: 0, spreadL: 0.1, spreadR: 0.1, elbowL: -0.15, elbowR: -0.15, legL: 0, legR: 0, kneeL: 0, kneeR: 0 };

type Style = TroupeSpec['style'];
type PartName = 'torso' | 'head' | 'armL' | 'armR' | 'foreL' | 'foreR' | 'thighL' | 'thighR' | 'shinL' | 'shinR';
const PARTS: PartName[] = ['torso', 'head', 'armL', 'armR', 'foreL', 'foreR', 'thighL', 'thighR', 'shinL', 'shinR'];

/** Measurements, m: torso height, shoulder and hip half-widths, upper arm, forearm, thigh, shin, head radius. */
const BUILD: Record<Style, { torso: number; sh: number; hip: number; arm: number; fore: number; thigh: number; shin: number; head: number }> = {
  stompers: { torso: 0.78, sh: 0.4, hip: 0.17, arm: 0.36, fore: 0.34, thigh: 0.42, shin: 0.42, head: 0.19 },
  climbers: { torso: 0.62, sh: 0.23, hip: 0.1, arm: 0.33, fore: 0.32, thigh: 0.47, shin: 0.47, head: 0.14 },
  walkers: { torso: 0.6, sh: 0.33, hip: 0.13, arm: 0.32, fore: 0.32, thigh: 0.42, shin: 0.42, head: 0.18 },
  swimmers: { torso: 0.62, sh: 0.24, hip: 0.1, arm: 0.34, fore: 0.34, thigh: 0.47, shin: 0.47, head: 0.145 },
  hoppers: { torso: 0.58, sh: 0.2, hip: 0.09, arm: 0.33, fore: 0.33, thigh: 0.5, shin: 0.5, head: 0.14 },
};
const SKIN = [0xf0c8a4, 0x8a5a3c, 0xc98d62, 0x5c3a28, 0xe0ae84, 0x74482f, 0xd9a070];

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (x: number) => { const u = clamp01(x); return u * u * (3 - 2 * u); };
/** 0 at `lead` seconds before a note, 1 on it, then dying away: a move that lands on its note. */
const land = (s: number, last: Ev | undefined, next: Ev | undefined, lead: number, decay: number) =>
  Math.max(last ? Math.exp(-(s - last.t) / decay) : 0, next ? smooth(1 - (next.t - s) / lead) : 0);

// --- making the bodies --------------------------------------------------------------------------

/** What a face of a costume is: its colour, and how brightly it lights up on the troupe's notes. */
type Paint = number | ((x: number, y: number, z: number) => [number, number]);
const c3 = new THREE.Color();
/** Colour a shape face by face, so stripes and piping have clean edges. */
function dress(g: THREE.BufferGeometry, paint: Paint, glow = 0): THREE.BufferGeometry {
  const n = g.index ? g.toNonIndexed() : g, p = n.getAttribute('position'), col = new Float32Array(p.count * 3), lit = new Float32Array(p.count);
  for (let i = 0; i < p.count; i += 3) {
    const mid = (f: 'getX' | 'getY' | 'getZ') => (p[f](i) + p[f](i + 1) + p[f](i + 2)) / 3;
    const [c, l] = typeof paint === 'number' ? [paint, glow] : paint(mid('getX'), mid('getY'), mid('getZ'));
    c3.set(c);
    for (let k = i; k < i + 3; k++) { col[k * 3] = c3.r; col[k * 3 + 1] = c3.g; col[k * 3 + 2] = c3.b; lit[k] = l; }
  }
  n.deleteAttribute('uv');
  n.setAttribute('color', new THREE.BufferAttribute(col, 3));
  n.setAttribute('glow', new THREE.BufferAttribute(lit, 1));
  return n;
}
function join(gs: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  for (const [name, size] of [['position', 3], ['normal', 3], ['color', 3], ['glow', 1]] as const) {
    const all = new Float32Array(gs.reduce((a, g) => a + g.getAttribute('position').count, 0) * size);
    let o = 0;
    for (const g of gs) { all.set(g.getAttribute(name).array as Float32Array, o); o += g.getAttribute('position').count * size; }
    out.setAttribute(name, new THREE.BufferAttribute(all, size));
  }
  return out;
}
/** A shape turned on a lathe from a smooth curve through [radius, height] points, flattened front to back. */
function turned(rings: [number, number][], flat = 1, around = 32, up = 44) {
  const curve = new THREE.CatmullRomCurve3(rings.map(([r, y]) => new THREE.Vector3(r, y, 0)), false, 'centripetal');
  return new THREE.LatheGeometry(curve.getPoints(up).map(p => new THREE.Vector2(Math.max(0.0005, p.x), p.y)), around).scale(1, 1, flat);
}
/** A limb hanging from its joint: round at both ends, with some muscle `m` a third of the way down. */
const limb = (len: number, r0: number, r1: number, m = 1.12) => turned([[0.001, r0 * 0.9], [r0 * 0.75, r0 * 0.55], [r0, 0], [r0 * m, -len * 0.3], [(r0 + r1) / 2, -len * 0.65], [r1, -len], [r1 * 0.7, -len - r1 * 0.6], [0.001, -len - r1 * 0.95]], 1, 20, 30);
const ball = (r: number, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) => new THREE.SphereGeometry(r, 22, 16).scale(sx, sy, sz).translate(x, y, z);
const hoop = (R: number, r: number, y: number, flat = 1, tilt = 0) => new THREE.TorusGeometry(R, r, 8, 32).rotateX(Math.PI / 2 + tilt).scale(1, 1, flat).translate(0, y, 0);
const shoe = (y: number, r: number, long: number, c: number, sole: number, glow = 0) => [
  dress(new THREE.CapsuleGeometry(r, long, 6, 16).rotateX(Math.PI / 2).scale(1, 0.85, 1).translate(0, y + r * 0.75, long * 0.38), c),
  dress(new THREE.CapsuleGeometry(r * 1.06, long, 4, 16).rotateX(Math.PI / 2).scale(1, 0.28, 1).translate(0, y + r * 0.2, long * 0.38), sole, glow),
];
/** A hand: a palm, a thumb and four fingers held together. `side` puts the thumb in front. */
const hand = (y: number, r: number, c: number) => [
  dress(ball(r, 0, y - r * 0.9, 0, 0.55, 1.15, 0.95), c), dress(ball(r * 0.85, 0, y - r * 2.2, 0, 0.42, 1.2, 0.9), c),
  dress(new THREE.CapsuleGeometry(r * 0.26, r * 0.9, 4, 8).rotateX(-0.6).translate(0, y - r * 1.1, r * 0.95), c),
];
/** A face, white so that each dancer's own skin colour can be laid over it. */
const face = (r: number) => [
  dress(turned([[0.001, -r * 1.12], [r * 0.5, -r * 1.02], [r * 0.82, -r * 0.45], [r * 0.95, r * 0.2], [r * 0.8, r * 0.8], [0.001, r * 1.12]], 1.05), 0xffffff),
  dress(new THREE.CylinderGeometry(r * 0.42, r * 0.5, r * 1.1, 16).translate(0, -r * 1.35, -r * 0.08), 0xffffff),
  dress(ball(r * 0.17, 0, -r * 0.05, r * 1.0, 0.8, 1.3, 1), 0xffffff),
  ...[-1, 1].flatMap(e => [dress(ball(r * 0.13, e * r * 0.36, r * 0.16, r * 0.88), 0x120c0a), dress(ball(r * 0.2, e * r * 0.97, 0, 0, 0.4, 1.2, 0.8), 0xffffff)]),
  dress(new THREE.TorusGeometry(r * 0.26, r * 0.045, 6, 14, Math.PI * 0.8).rotateZ(Math.PI * 1.1).translate(0, -r * 0.42, r * 0.9), 0x6a2018),
];

/** Everything a dancer of this style wears, part by part, each hanging from its own joint. */
function costume(style: Style, A: number, B: number): Record<PartName, THREE.BufferGeometry> {
  const b = BUILD[style], h = b.torso, r = b.head;
  const both = (make: (side: -1 | 1) => THREE.BufferGeometry[]) => [join(make(-1)), join(make(1))];
  let torso: THREE.BufferGeometry[], head: THREE.BufferGeometry[], arm: THREE.BufferGeometry[], fore: THREE.BufferGeometry[], thigh: THREE.BufferGeometry[], shin: THREE.BufferGeometry[];
  switch (style) {
    case 'stompers': { // Patchwork giants: squares of quilt in plum, gold and teal, gold boots and mitts, a hood with a lit rim.
      const PATCH = [A, 0x8a2f5c, 0x2b6f78, A, 0xc58a2a, 0x47307c, 0x9c4a2c], patch = (rows: number) => (x: number, y: number, z: number): [number, number] => { const a = (Math.atan2(z, x) / 6.2832 + 1) * 7, u = y * rows, f = (v: number) => Math.min(v - Math.floor(v), 1 - v + Math.floor(v)); return f(a) < 0.045 || f(u) < 0.045 ? [0xf0d8a0, 0.25] : [PATCH[(((Math.floor(a) * 3 + Math.floor(u) * 5) % 7) + 7) % 7], 0]; };
      const rolls = (len: number, R: number, n: number, taper = 0.85) => new THREE.LatheGeometry(Array.from({ length: n * 24 + 1 }, (_, i) => { const u = i / (n * 24); return new THREE.Vector2(i === 0 || i === n * 24 ? 0.001 : R * (1 - (1 - taper) * u) * (0.95 + 0.06 * Math.sqrt(Math.abs(Math.sin(u * n * Math.PI)))), R * 0.35 - u * (len + R * 0.35)); }).reverse(), 70);
      const quilt = (len: number, R: number, n: number, t?: number) => dress(rolls(len, R, n, t), patch(5.2));
      const body = new THREE.LatheGeometry(Array.from({ length: 91 }, (_, i) => { const u = i / 90; return new THREE.Vector2(i % 90 === 0 ? 0.001 : (0.37 + 0.09 * Math.sin(u * 2.7 + 0.2)) * (0.96 + 0.05 * Math.sqrt(Math.abs(Math.sin(u * 4 * Math.PI)))), -0.1 + u * (h + 0.12)); }), 84).scale(1, 1, 0.78);
      torso = [dress(body, patch(4.6)), dress(hoop(0.455, 0.035, h * 0.2, 0.78), B, 0.9), ...[0, 1, 2].map(k => dress(ball(0.035, 0, h * (0.38 + k * 0.19), 0.345 - k * 0.012, 1, 1, 0.5), B, 1))];
      head = [...face(r), dress(new THREE.SphereGeometry(r * 1.32, 30, 20, 0, Math.PI * 2, 0, Math.PI * 0.62).rotateX(-0.95).translate(0, 0, -r * 0.12), 0x47307c), dress(new THREE.TorusGeometry(r * 1.12, r * 0.2, 10, 30).rotateX(-0.12).translate(0, 0, r * 0.42), B, 0.9)];
      arm = both(() => [quilt(b.arm, 0.17, 2, 0.95)]); fore = both(() => [quilt(b.fore, 0.155, 2), dress(hoop(0.1, 0.03, -b.fore, 1), B, 0.9), dress(ball(0.125, 0, -b.fore - 0.12, 0, 0.8, 1.15, 1), B), dress(ball(0.05, 0, -b.fore - 0.07, 0.12, 1, 1.4, 1), B)]);
      thigh = both(() => [quilt(b.thigh, 0.2, 2, 0.92)]); shin = both(() => [quilt(b.shin - 0.1, 0.17, 2, 0.95), dress(new THREE.CylinderGeometry(0.15, 0.16, 0.16, 22).translate(0, -b.shin + 0.12, 0), B), ...shoe(-b.shin, 0.15, 0.2, B, 0xfff2e0, 0.8)]);
      break;
    }
    case 'climbers': { // A sleek suit piped in light, a ruff, and swept-up hair.
      const line = (_x: number, y: number, z: number): [number, number] => Math.abs(z) < 0.014 ? [B, 1.3] : [y < -9 ? B : A, 0];
      const L = (len: number, r0: number, r1: number) => dress(limb(len, r0, r1), line);
      torso = [dress(turned([[0.001, -0.12], [0.13, -0.07], [0.165, 0.02], [0.118, h * 0.4], [0.17, h * 0.76], [0.15, h * 0.93], [0.055, h + 0.01], [0.001, h + 0.03]], 0.66, 48), (x, y, z) => Math.abs(Math.abs(x) - 0.07 - y * 0.06) < 0.009 && z > 0 ? [B, 1.3] : [A, 0]),
        dress(new THREE.TorusGeometry(0.105, 0.045, 10, 60).rotateX(Math.PI / 2).translate(0, h + 0.015, 0), (x, _y, z) => [Math.sin(Math.atan2(z, x) * 15) > 0 ? 0xf4fff8 : B, 0.35]), dress(hoop(0.128, 0.016, h * 0.36, 0.68), B, 1)];
      head = [...face(r), dress(new THREE.SphereGeometry(r * 1.1, 26, 18, 0, Math.PI * 2, 0, Math.PI * 0.55).rotateX(-0.5), 0x1a120e), dress(turned([[0.001, r * 0.8], [r * 0.55, r * 1.05], [r * 0.5, r * 1.5], [r * 0.62, r * 1.9], [0.001, r * 2.2]], 1).rotateX(-0.25), 0x1a120e), dress(hoop(r * 1.03, 0.016, r * 0.5, 1.05, -0.25), B, 1.3)];
      arm = both(() => [L(b.arm, 0.058, 0.044)]); fore = both(() => [L(b.fore, 0.046, 0.032), ...hand(-b.fore, 0.042, 0xf4fff8)]);
      thigh = both(() => [L(b.thigh, 0.092, 0.06)]); shin = both(() => [L(b.shin - 0.05, 0.062, 0.038), ...shoe(-b.shin, 0.052, 0.13, 0xf4fff8, B, 0.7)]);
      break;
    }
    case 'walkers': { // Tin toys: riveted drums, ribbed tube limbs, lamp eyes, a dial on the chest and a key in the back.
      const tube = (len: number, R: number) => [dress(new THREE.CylinderGeometry(R * 0.72, R * 0.72, len, 18).translate(0, -len / 2, 0), 0x6a6e78), ...Array.from({ length: 6 }, (_, k) => dress(hoop(R * 0.78, R * 0.2, -len * (k + 1) / 7), A)), dress(ball(R * 1.25), 0xb8553a)];
      torso = [dress(turned([[0.001, -0.1], [0.2, -0.095], [0.23, -0.06], [0.2, -0.02], [0.215, 0.04], [0.26, h * 0.7], [0.27, h * 0.78], [0.24, h * 0.86], [0.1, h * 0.98], [0.001, h]], 0.8, 40), (_x, y) => [y > h * 0.66 && y < h * 0.8 ? 0xb8553a : A, 0]),
        dress(new THREE.CylinderGeometry(0.115, 0.115, 0.03, 32).rotateX(Math.PI / 2).translate(0, h * 0.42, 0.185), 0x23252c), dress(new THREE.TorusGeometry(0.115, 0.014, 8, 36).translate(0, h * 0.42, 0.2), B, 0.5),
        ...Array.from({ length: 9 }, (_, k) => { const a = -2.2 + k * 0.55; return dress(ball(0.013, Math.sin(a) * 0.085, h * 0.42 + Math.cos(a) * 0.085, 0.204), [0xff5030, B, 0x60ffb0][k % 3], 2); }),
        ...Array.from({ length: 14 }, (_, k) => dress(ball(0.012, Math.sin(k / 14 * 6.283) * 0.272, h * 0.74, Math.cos(k / 14 * 6.283) * 0.218), 0xe8e0c8)),
        dress(new THREE.CylinderGeometry(0.018, 0.018, 0.16, 10).rotateX(Math.PI / 2).translate(0, h * 0.5, -0.26), 0xd8a838), ...[-1, 1].map(e => dress(new THREE.TorusGeometry(0.05, 0.016, 8, 20).translate(e * 0.06, h * 0.5, -0.34), 0xd8a838))];
      head = [dress(new THREE.CylinderGeometry(r * 0.92, r, r * 1.5, 34), A), dress(new THREE.SphereGeometry(r * 0.92, 34, 12, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.55, 1).translate(0, r * 0.75, 0), 0xb8553a), dress(hoop(r * 1.0, 0.014, -r * 0.7), 0xe8e0c8), dress(new THREE.CylinderGeometry(r * 0.35, r * 0.35, r * 0.7, 16).translate(0, -r * 1.0, 0), 0x3a3c44),
        ...[-1, 1].flatMap(e => [dress(new THREE.CylinderGeometry(r * 0.3, r * 0.34, r * 0.24, 22).rotateX(Math.PI / 2).translate(e * r * 0.42, r * 0.12, r * 0.9), 0x3a3c44), dress(ball(r * 0.25, e * r * 0.42, r * 0.12, r * 1.0, 1, 1, 0.5), B, 2.4), dress(new THREE.CylinderGeometry(r * 0.26, r * 0.26, r * 0.24, 18).rotateZ(Math.PI / 2).translate(e * r * 1.05, 0, 0), 0xb8553a)]),
        ...[0, 1, 2, 3].map(k => dress(new THREE.BoxGeometry(r * 0.1, r * 0.24, 0.02).translate((k - 1.5) * r * 0.2, -r * 0.42, r * 0.97), 0x23252c)),
        dress(new THREE.CylinderGeometry(0.008, 0.012, r * 1.1, 8).translate(0, r * 1.7, 0), 0x6a6e78), dress(ball(0.038, 0, r * 2.35, 0), B, 2.4)];
      arm = both(() => tube(b.arm, 0.062)); fore = both(() => [...tube(b.fore, 0.055), ...[-1, 1].map(e => dress(new THREE.TorusGeometry(0.06, 0.02, 8, 16, Math.PI * 0.85).rotateY(Math.PI / 2).rotateX(e > 0 ? Math.PI * 1.42 : Math.PI * 0.42).translate(0, -b.fore - 0.06, 0), 0xb8553a))]);
      thigh = both(() => tube(b.thigh, 0.075)); shin = both(() => [...tube(b.shin - 0.06, 0.068), ...shoe(-b.shin, 0.09, 0.14, 0xb8553a, 0xe8e0c8)]);
      break;
    }
    case 'swimmers': { // Deep-sea swimmers: striped from neck to ankle, flippers, goggles, a finned cap and a lantern on a stalk.
      const stripes = (y: number, w = 0.052): [number, number] => ((y / w) % 2 + 2) % 2 < 1 ? [0xf6f4ee, 0.25] : [A, 0];
      torso = [dress(turned([[0.001, -0.14], [0.13, -0.09], [0.168, 0], [0.125, h * 0.4], [0.18, h * 0.76], [0.155, h * 0.92], [0.055, h + 0.01], [0.001, h + 0.03]], 0.66, 40, 66), (_x, y) => stripes(y)), dress(hoop(0.128, 0.018, h * 0.38, 0.68), 0xff5a4a, 0.8)];
      head = [...face(r), dress(new THREE.SphereGeometry(r * 1.1, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.52).rotateX(-0.32), 0x1fb5a6), ...[0, 1, 2, 3, 4].map(k => dress(ball(r * 0.34, 0, r * 0.45, 0, 0.16, 1.5 - k * 0.12, 0.7).translate(0, r * 0.75, 0).rotateX(0.1 - k * 0.42), k % 2 ? 0xffb03a : 0xff7a3c, 0.35)),
        dress(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[0, 1.0, 0.45], [0, 1.75, 0.75], [0, 1.95, 1.35], [0, 1.6, 1.75]].map(([x, y, z]) => new THREE.Vector3(x, y * r, z * r))), 18, r * 0.05, 8), 0x1fb5a6), dress(ball(r * 0.26, 0, r * 1.45, r * 1.8), 0xfff0a0, 2.6),
        ...[-1, 1].map(e => dress(new THREE.TorusGeometry(r * 0.24, r * 0.07, 8, 18).translate(e * r * 0.36, r * 0.17, r * 0.95), 0xff5a4a, 0.8))];
      const L = (len: number, r0: number, r1: number) => dress(limb(len, r0, r1), 0xffffff);
      arm = both(() => [dress(limb(b.arm, 0.058, 0.045), (_x, y) => stripes(y))]); fore = both(() => [L(b.fore, 0.044, 0.03), ...hand(-b.fore, 0.042, 0xffffff)]);
      thigh = both(() => [dress(limb(b.thigh, 0.092, 0.058), (_x, y) => stripes(y))]);
      shin = both(() => [dress(limb(b.shin - 0.05, 0.061, 0.038), (_x, y) => stripes(y)), dress(new THREE.CapsuleGeometry(0.075, 0.24, 6, 16).rotateX(Math.PI / 2).scale(1.25, 0.32, 1).translate(0, -b.shin + 0.03, 0.12), 0xff7a3c, 0.5)]);
      break;
    }
    case 'hoppers': { // A chorus line: pleated skirts, a feather plume, and a visor with a light running in it.
      const pleat = new THREE.LatheGeometry([[0.1, 0.06], [0.16, 0.02], [0.27, -0.09], [0.37, -0.2], [0.36, -0.205], [0.26, -0.1], [0.13, -0.01]].map(([x, y]) => new THREE.Vector2(x, y)), 72), pp = pleat.getAttribute('position');
      for (let i = 0; i < pp.count; i++) { const x = pp.getX(i), z = pp.getZ(i), R = Math.hypot(x, z), a = Math.atan2(z, x), k = 1 + 0.1 * Math.sin(a * 18) * clamp01((R - 0.12) * 5); pp.setXYZ(i, x * k, pp.getY(i) + 0.02 * Math.sin(a * 18 + 1), z * k); }
      pleat.computeVertexNormals();
      torso = [dress(turned([[0.001, -0.1], [0.11, -0.06], [0.135, 0.02], [0.098, h * 0.38], [0.15, h * 0.76], [0.125, h * 0.93], [0.048, h + 0.01], [0.001, h + 0.03]], 0.66, 40), (x, y, z) => z > 0 && Math.abs(x) < 0.028 + y * 0.05 && y > 0 ? [0xffe2ea, 0] : [A, 0]),
        dress(pleat, (x, y, z) => y < -0.17 ? [0xffd0dc, 1.2] : [Math.sin(Math.atan2(z, x) * 18) > 0 ? A : 0x8a1c44, 0]), dress(hoop(0.105, 0.017, h * 0.33, 0.68), 0xffd0dc, 1), ...[-1, 1].map(e => dress(ball(0.068, e * 0.17, h * 0.92, 0, 1.2, 0.7, 1), 0xffe2ea, 0.4))];
      head = [...face(r), dress(new THREE.SphereGeometry(r * 1.09, 26, 18, 0, Math.PI * 2, 0, Math.PI * 0.5).rotateX(-0.42), 0x1c0a12), dress(new THREE.CylinderGeometry(r * 1.12, r * 1.12, r * 0.36, 32, 1, true, -1.15, 2.3).translate(0, r * 0.17, r * 0.02), 0xff9ab8, 1.6),
        ...Array.from({ length: 7 }, (_, k) => dress(ball(r * 0.17, 0, r * 0.75, 0, 0.5, 6.4 - Math.abs(k - 3) * 0.9, 1).rotateX(-0.95 + k * 0.17).translate(0, r * 0.62, -r * 0.35), k % 2 ? 0xff6a94 : 0xffe2ea, 0.45))];
      arm = both(() => [dress(limb(b.arm, 0.048, 0.037), A)]); fore = both(() => [dress(limb(b.fore, 0.039, 0.028), (_x, y) => y < -0.1 ? [0xffe2ea, 0.1] : [A, 0]), ...hand(-b.fore, 0.039, 0xffe2ea)]);
      thigh = both(() => [dress(limb(b.thigh, 0.082, 0.05), (_x, y) => Math.abs(y + 0.2) < 0.014 ? [0xffd0dc, 1.2] : [0x35101e, 0])]); shin = both(() => [dress(limb(b.shin - 0.05, 0.053, 0.032), 0x35101e), ...shoe(-b.shin, 0.045, 0.12, 0xff6a94, 0xffe2ea, 0.8)]);
      break;
    }
  }
  return { torso: join(torso), head: join(head), armL: arm[0], armR: arm[1], foreL: fore[0], foreR: fore[1], thighL: thigh[0], thighR: thigh[1], shinL: shin[0], shinR: shin[1] };
}

/** Cloth, tin and skin under stage light: a coloured rim from the lights behind, and the costume's own lamps. */
function costumeMaterial(style: Style, hit: any) {
  const tin = style === 'walkers', m = new THREE.MeshStandardNodeMaterial({ roughness: tin ? 0.3 : 0.78, metalness: tin ? 0.75 : 0 });
  const col: any = attribute('color', 'vec3'), glow: any = attribute('glow', 'float'), V: any = U;
  const rim: any = (normalView as any).normalize().dot(positionViewDirection as any).clamp(0, 1).oneMinus();
  m.colorNode = col;
  const back: any = (palette as any)((V.hue as any).add(0.15)).mul(0.6).add(vec3(0.4) as any);
  m.emissiveNode = col.mul(glow).mul((hit as any).mul(1.5).add(0.12)).add(back.mul(rim.pow(3)).mul(col.mul(0.8).add(0.12)).mul(V.kick.mul(0.5).add(0.55)));
  return m;
}

// --- dancing ------------------------------------------------------------------------------------

const v3 = new THREE.Vector3(), H = new THREE.Matrix4(), W = new THREE.Matrix4(), J = new THREE.Matrix4(), t4 = new THREE.Matrix4();

export class Troupe {
  readonly events: Ev[] = [];
  readonly poses: Pose[] = [];
  readonly center = new THREE.Vector3();
  readonly stairs: { origin: THREE.Vector3; dir: THREE.Vector3; side: THREE.Vector3 } | null = null;
  private meshes = new Map<PartName, THREE.InstancedMesh>();
  private hit = uniform(0);
  /** For a troupe whose notes belong to one dancer at a time: how brightly each is lit. */
  private flare: THREE.InstancedBufferAttribute | null = null;
  private ptr = 0;

  constructor(readonly spec: TroupeSpec, group: THREE.Group) {
    const geo = costume(spec.style, new THREE.Color(spec.body).getHex(), new THREE.Color(spec.accent).getHex()), solo = spec.style === 'hoppers', mat = costumeMaterial(spec.style, solo ? attribute('flare', 'float') : this.hit);
    if (solo) { this.flare = new THREE.InstancedBufferAttribute(new Float32Array(spec.count), 1); this.flare.setUsage(THREE.DynamicDrawUsage); for (const k of PARTS) geo[k].setAttribute('flare', this.flare); }
    for (const k of PARTS) {
      const m = new THREE.InstancedMesh(geo[k], mat, spec.count);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      m.castShadow = m.receiveShadow = true;
      // Everybody has their own skin (tin has none).
      const bare = spec.style !== 'walkers' && (k === 'head' || (spec.style === 'swimmers' && (k === 'foreL' || k === 'foreR')));
      for (let i = 0; i < spec.count; i++) m.setColorAt(i, c3.set(bare ? SKIN[(i * 3 + spec.count) % SKIN.length] : 0xffffff));
      this.meshes.set(k, m);
      group.add(m);
    }
    const a = THREE.MathUtils.degToRad(spec.at.angle);
    this.center.set(Math.sin(a) * spec.at.radius, 0, Math.cos(a) * spec.at.radius);
    for (let i = 0; i < spec.count; i++) this.poses.push({ ...REST });
    if (spec.style === 'climbers') {
      // The stairs stand along the edge of the stage, turned a little outwards, so they never hide the middle.
      const dir = this.center.clone().normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(70));
      this.stairs = { origin: this.center.clone().addScaledVector(dir, -2.25), dir, side: new THREE.Vector3(dir.z, 0, -dir.x) };
    }
  }

  add(e: Ev) { this.events.push(e); }

  reset(s: number) {
    let lo = 0, hi = this.events.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (this.events[m].t <= s) lo = m + 1; else hi = m; }
    this.ptr = lo;
  }

  /** The last note before now that fits, and the next one after. */
  private near(fits: (e: Ev) => boolean): [Ev | undefined, Ev | undefined] {
    let a: Ev | undefined, b: Ev | undefined;
    for (let i = this.ptr - 1; i >= Math.max(0, this.ptr - 64) && !a; i--) if (fits(this.events[i])) a = this.events[i];
    for (let i = this.ptr; i < Math.min(this.events.length, this.ptr + 64) && !b; i++) if (fits(this.events[i])) b = this.events[i];
    return [a, b];
  }

  update(s: number, _dt: number, beats: number) {
    while (this.ptr < this.events.length && this.events[this.ptr].t <= s) this.ptr++;
    while (this.ptr > 0 && this.events[this.ptr - 1].t > s) this.ptr--;
    const sp = this.spec, a0 = THREE.MathUtils.degToRad(sp.at.angle), last = this.events[this.ptr - 1];
    this.hit.value = last ? Math.exp(-(s - last.t) / (sp.style === 'swimmers' ? 0.9 : 0.16)) * (0.5 + 0.5 * last.vel) : 0;
    this.poses.forEach((p, i) => {
      Object.assign(p, REST);
      const ang = a0 + (i - (sp.count - 1) / 2) * sp.at.spread / Math.max(1, sp.at.radius);
      p.x = Math.sin(ang) * sp.at.radius; p.z = Math.cos(ang) * sp.at.radius; p.y = 0.5; p.rotY = ang;
      // Breathing, and a weight that shifts from hip to hip, so that nobody ever stands frozen.
      const w = s * 1.3 + i * 1.7;
      p.roll = 0.025 * Math.sin(w); p.lean = 0.03 + 0.015 * Math.sin(w * 1.7); p.look = 0.18 * Math.sin(w * 0.6); p.kneeL = p.kneeR = 0.06; p.legL = p.legR = -0.03;
    });
    this[sp.style](s, beats);
    this.write();
  }

  /** Drums: a knee comes up and the boot lands on the kick, left and right by turns; mitts meet overhead on the snare. */
  private stompers(s: number) {
    const [k, kn] = this.near(e => e.role === 'stomp'), [c, cn] = this.near(e => e.role === 'clap');
    const n = k ? k.idx : 0, gap = k && kn ? Math.min(0.42, kn.t - k.t) : 0.42;
    const up = kn ? Math.sin(Math.PI * clamp01(1 - (kn.t - s) / gap)) ** 0.8 : 0, thud = k ? Math.exp(-(s - k.t) / 0.13) * (0.5 + 0.5 * k.vel) : 0;
    const clap = land(s, c, cn, 0.22, 0.13), open = cn ? Math.sin(Math.PI * clamp01(1 - (cn.t - s) / 0.3)) : 0;
    // Counted per kick, not per note, so the feet always take turns.
    const count = this.kicksBefore(n), left = count % 2 === 0, heading = (c: number) => [0, 0.7, 0, -0.7][(c >> 3) % 4], turn = heading(count) + (heading(count + 1) - heading(count)) * (kn && k ? smooth(1 - (kn.t - s) / gap) : 0);
    this.poses.forEach((p, i) => {
      const L = left !== (i % 2 === 1), knee = 1.25 * up;
      const bend = 0.12 + 0.42 * thud;
      p.legL = -bend * 0.6 - (L ? knee : 0); p.kneeL = bend * 1.2 + (L ? knee * 1.15 : 0);
      p.legR = -bend * 0.6 - (L ? 0 : knee); p.kneeR = bend * 1.2 + (L ? 0 : knee * 1.15);
      p.rotY += turn; p.roll = (L ? 0.1 : -0.1) * up; p.lean = 0.08 + 0.22 * thud - 0.12 * clap; p.nod = 0.3 * thud - 0.15 * clap; p.look = -turn * 0.6; p.twist = (L ? -0.28 : 0.28) * up;
      // Fists pump against the knees, until the clap takes both arms.
      const mix = (a: number, b: number) => a + (b - a) * clap;
      p.armL = mix(-0.25 + (L ? 0.35 : -0.75) * up, -2.95); p.armR = mix(-0.25 + (L ? -0.75 : 0.35) * up, -2.95);
      p.elbowL = p.elbowR = mix(-1.35, -0.25);
      p.spreadL = p.spreadR = mix(0.28 + 0.35 * open, -0.36);
    });
  }
  private kickCount: number[] = [];
  private kicksBefore(idx: number) {
    for (let i = this.kickCount.length; i < this.events.length; i++) this.kickCount.push((this.kickCount[i - 1] ?? 0) + (this.events[i].role === 'stomp' ? 1 : 0));
    return this.kickCount[idx] ?? 0;
  }

  /** Bass: up and down the stairs, one to a note, the step as high as the note. */
  private climbers(s: number) {
    const st = this.stairs!, [e, n] = this.near(() => true), step = (p: number) => Math.round(clamp01((p - 28) / 26) * 8);
    // They are on their way before the note, and arrive on it.
    const s0 = e ? step(e.pitch) : 0, s1 = n ? step(n.pitch) : s0, lead = n && e ? Math.min(0.2, n.t - e.t) : 0.2;
    const u = n ? smooth(1 - (n.t - s) / lead) : 0, level = s0 + (s1 - s0) * u, air = Math.sin(Math.PI * u), thud = e ? Math.exp(-(s - e.t) / 0.14) : 0, foot = (e?.idx ?? 0) % 2 ? 1 : -1;
    this.poses.forEach((p, i) => {
      v3.copy(st.origin).addScaledVector(st.dir, level * 0.5 + 0.25).addScaledVector(st.side, (i - (this.spec.count - 1) / 2) * 0.95);
      p.x = v3.x; p.z = v3.z; p.y = 0.5 + (level + 1) * 0.34 + air * (0.1 + 0.05 * Math.abs(s1 - s0));
      p.rotY = Math.atan2(st.dir.x, st.dir.z) + Math.PI; // facing down the stairs, towards the stage
      const f = i % 2 ? foot : -foot, bend = 0.1 + 0.3 * thud;
      p.legL = -bend * 0.6 - 0.8 * air * Math.max(0, f); p.legR = -bend * 0.6 - 0.8 * air * Math.max(0, -f);
      p.kneeL = bend * 1.2 + 1.2 * air * Math.max(0, f); p.kneeR = bend * 1.2 + 1.2 * air * Math.max(0, -f);
      p.twist = 0.35 * f * thud; p.roll = 0.09 * f * thud; p.look = -0.4 * f * thud; p.nod = 0.12 * thud;
      // Arms draw the size of the leap: low notes hug, high notes reach.
      const reach = level / 8;
      p.armL = -0.5 - 1.5 * reach - 0.3 * air; p.armR = -0.5 - 1.5 * reach - 0.3 * air; p.spreadL = 0.35 + 0.5 * reach + 0.2 * f * thud; p.spreadR = 0.35 + 0.5 * reach - 0.2 * f * thud;
      p.elbowL = p.elbowR = -1.1 + 0.7 * reach - 0.3 * thud;
    });
  }

  /** Lead: the tin toys walk the circle, a stiff step to a note, arms winding up to the pitch of the tune. */
  private walkers(s: number) {
    const [e, nx] = this.near(() => true), n = e ? e.idx + 1 : 0, lead = nx && e ? Math.min(0.17, nx.t - e.t) : 0.17;
    const u = nx ? smooth(1 - (nx.t - s) / lead) : 0, r = this.spec.at.radius, prog = (n + u) * 0.5 / r, air = Math.sin(Math.PI * u), thud = e ? Math.exp(-(s - e.t) / 0.1) : 0;
    const high = (p?: number) => p === undefined ? 0 : THREE.MathUtils.clamp((p - 60) / 18, -0.5, 1.4), raise = high(e?.pitch) + (high(nx?.pitch ?? e?.pitch) - high(e?.pitch)) * u;
    this.poses.forEach((p, i) => {
      const ang = THREE.MathUtils.degToRad(this.spec.at.angle) + prog + (i * 2 * Math.PI) / this.spec.count, odd = (n + i) % 2 === 1, f = odd ? 1 : -1;
      p.x = Math.sin(ang) * r; p.z = Math.cos(ang) * r; p.rotY = ang + Math.PI / 2;
      // Stride: one leg swings through while the other carries.
      // (As wide as the half metre it covers, so the standing foot stays put.)
      const sw = 0.3 * (1 - 2 * u) * f;
      p.legL = sw - 0.35 * air * (odd ? 1 : 0); p.legR = -sw - 0.35 * air * (odd ? 0 : 1); p.kneeL = 0.05 + 0.8 * air * (odd ? 1 : 0); p.kneeR = 0.05 + 0.8 * air * (odd ? 0 : 1);
      p.roll = 0.07 * f * (1 - 2 * u); p.lean = 0.02; p.twist = 0.12 * f * (1 - 2 * u);
      // Heads snap round to the audience on every other note.
      p.look = (n >> 1) % 2 ? -1.2 * (1 - thud * 0.3) : 0; p.nod = -0.12 * thud;
      const one = i % 2 ? 1 : 0.35, two = i % 2 ? 0.35 : 1;
      p.armL = -0.35 - 1.7 * raise * one - 0.3 * sw; p.armR = -0.35 - 1.7 * raise * two + 0.3 * sw; p.elbowL = p.elbowR = -1.45 + 0.6 * clamp01(raise); p.spreadL = p.spreadR = 0.08;
    });
  }

  /** Pads: each chord takes the swimmers off the floor, and they crawl through the air until it fades. */
  private swimmers(s: number, beats: number) {
    const [e, n] = this.near(() => true), up = land(s, e, n, 0.6, 2.6), whole = (x: Ev) => { let j = x.idx; while (this.events[j + 1] && this.events[j + 1].t - x.t < 0.03) j++; return (this.events[j].pitch % 12) / 12; };
    // They turn to each new chord's heading on the way up to it; the strokes keep to the beat.
    const r0 = e ? whole(e) : 0.5, root = r0 + (n ? (whole(n) - r0) * smooth(1 - (n.t - s) / 0.6) : 0);
    this.poses.forEach((p, i) => {
      const lift = smooth(up * 1.25 - i * 0.05), ph = (beats / 2) * Math.PI + i * 0.8, stroke = 0.35 + 0.65 * lift;
      p.y += lift * (1.15 + 0.28 * Math.sin(s * 1.6 + i * 1.1)); p.pitch = 1.32 * lift; p.rotY += (root - 0.5) * 0.7 + 1.25 * lift;
      p.armL = lift * (ph % (Math.PI * 2)) + (1 - lift) * (-1.5 + 0.7 * Math.sin(ph)); p.armR = lift * ((ph + Math.PI) % (Math.PI * 2)) + (1 - lift) * (-1.5 - 0.7 * Math.sin(ph));
      p.elbowL = -0.25 - 0.5 * Math.max(0, Math.sin(ph)) * stroke; p.elbowR = -0.25 - 0.5 * Math.max(0, -Math.sin(ph)) * stroke; p.spreadL = p.spreadR = 0.15;
      p.roll = 0.2 * Math.sin(ph) * lift; p.nod = -0.75 * lift; p.look = 0.35 * Math.sin(ph) * lift; p.lean = 0.1 * (1 - lift);
      const kick = Math.sin(ph * 3) * 0.28 * lift; p.legL = kick - 0.05; p.legR = -kick - 0.05; p.kneeL = 0.12 + 0.25 * Math.max(0, -kick); p.kneeR = 0.12 + 0.25 * Math.max(0, kick);
    });
  }

  /** Hats: a chorus line, arms along each other's shoulders; every hat is the next dancer's high kick. */
  private hoppers(s: number) {
    const N = this.spec.count;
    this.poses.forEach((p, i) => {
      const [a, b] = this.near(e => e.idx % N === i), e = a && (!b || s - a.t < b.t - s) ? a : b, d = e ? s - e.t : 9;
      const k = d < 0 ? smooth(1 + d / 0.13) : Math.exp(-Math.max(0, d - 0.12) / 0.14), big = k * (0.6 + 0.4 * (e?.vel ?? 0)), left = e ? Math.floor(e.idx / N) % 2 === 0 : true;
      const bend = 0.1 * (1 - k);
      if (this.flare) this.flare.setX(i, d < 0 ? 0 : k);
      p.legL = -bend - (left ? 1.9 * big : 0); p.legR = -bend - (left ? 0 : 1.9 * big); p.kneeL = 0.1 + bend + (left ? 0.5 * Math.sin(Math.PI * k) : 0); p.kneeR = 0.1 + bend + (left ? 0 : 0.5 * Math.sin(Math.PI * k));
      p.y += 0.09 * big; p.lean = -0.14 * big; p.nod = 0.1 * big; p.look = (left ? -0.3 : 0.3) * big; p.roll += (left ? -0.05 : 0.05) * big;
      p.spreadL = p.spreadR = 1.42; p.armL = p.armR = 0.12; p.elbowL = p.elbowR = -0.12;
    });
    if (this.flare) this.flare.needsUpdate = true;
  }

  /** Hang every part from the one before it: hips, then waist, neck and arms, and the legs. */
  private write() {
    const b = BUILD[this.spec.style], put = (k: PartName, i: number, m: THREE.Matrix4) => this.meshes.get(k)!.setMatrixAt(i, m);
    const reach = (leg: number, knee: number) => b.thigh * Math.cos(leg) + b.shin * Math.cos(leg + knee);
    this.poses.forEach((p, i) => {
      // The hips are as high as the longer-reaching leg allows, so that foot is on the floor.
      H.makeTranslation(p.x, p.y + Math.max(reach(p.legL, p.kneeL), reach(p.legR, p.kneeR)), p.z).multiply(t4.makeRotationY(p.rotY)).multiply(t4.makeRotationX(p.pitch)).multiply(t4.makeRotationZ(p.roll));
      for (const [e, leg, knee, up, low] of [[-1, p.legL, p.kneeL, 'thighL', 'shinL'], [1, p.legR, p.kneeR, 'thighR', 'shinR']] as const) {
        J.copy(H).multiply(t4.makeTranslation(e * b.hip, 0, 0)).multiply(t4.makeRotationZ(-p.roll)).multiply(t4.makeRotationX(leg)); put(up, i, J);
        J.multiply(t4.makeTranslation(0, -b.thigh, 0)).multiply(t4.makeRotationX(knee)); put(low, i, J);
      }
      W.copy(H).multiply(t4.makeRotationY(p.twist)).multiply(t4.makeRotationX(p.lean)); put('torso', i, W);
      J.copy(W).multiply(t4.makeTranslation(0, b.torso + b.head * 1.45, 0)).multiply(t4.makeRotationY(p.look - p.twist)).multiply(t4.makeRotationX(p.nod)); put('head', i, J);
      for (const [e, arm, out, bend, up, low] of [[-1, p.armL, p.spreadL, p.elbowL, 'armL', 'foreL'], [1, p.armR, p.spreadR, p.elbowR, 'armR', 'foreR']] as const) {
        J.copy(W).multiply(t4.makeTranslation(e * b.sh, b.torso - 0.08, 0)).multiply(t4.makeRotationZ(e * out)).multiply(t4.makeRotationX(arm)); put(up, i, J);
        J.multiply(t4.makeTranslation(0, -b.arm, 0)).multiply(t4.makeRotationX(bend)); put(low, i, J);
      }
    });
    for (const m of this.meshes.values()) m.instanceMatrix.needsUpdate = true;
  }
}

/** The crowd: dark shapes round the stage, bouncing on the kick, more hands in the air the more there is going on. */
export function crowd(): THREE.Group {
  const g = new THREE.Group(), n = [90, 220, 380][Math.min(2, QUALITY.level)], m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  const rnd = (i: number) => { const x = Math.sin(i * 127.1 + 3.7) * 43758.5453; return x - Math.floor(x); };
  const person = (hands: boolean) => join([
    dress(turned([[0.001, 0], [0.17, 0.02], [0.19, 0.8], [0.25, 1.28], [0.2, 1.42], [0.06, 1.5], [0.001, 1.52]], 0.62, 12, 12), 0x0c0a12), dress(new THREE.SphereGeometry(0.12, 12, 10).scale(0.9, 1.15, 1).translate(0, 1.64, 0), 0x0c0a12),
    ...[-1, 1].map(e => dress(new THREE.CapsuleGeometry(0.045, 0.6, 3, 8).translate(0, -0.3, 0).rotateZ(hands ? e * 2.75 : e * 0.18).translate(e * 0.24, 1.36, 0), 0x0c0a12)),
  ]);
  for (const hands of [false, true]) {
    const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.9 }), V: any = U, seed: any = hash((instanceIndex as any).add(hands ? 700 : 20)), y: any = (positionLocal as any).y;
    mat.colorNode = attribute('color', 'vec3') as any;
    const rim: any = (normalView as any).normalize().dot(positionViewDirection as any).clamp(0, 1).oneMinus();
    mat.emissiveNode = (palette as any)(V.hue.add(seed.mul(0.2))).mul(rim.pow(2.5)).mul(V.kick.mul(0.6).add(0.3));
    const sway: any = (sin as any)(V.showTime.mul(2.2).add(seed.mul(6.28))).mul(0.05), lift: any = V.kick.mul(seed.mul(0.09).add(0.03));
    const wave: any = hands ? (smoothstep as any)(1.4, 2.0, y).mul((sin as any)(V.showTime.mul(5).add(seed.mul(6.28)))).mul(V.energy).mul(0.12) : float(0);
    mat.positionNode = (positionLocal as any).add((vec3 as any)(sway.mul(y).add(wave), lift, 0));
    const count = Math.round(n * (hands ? 0.4 : 0.6)), mesh = new THREE.InstancedMesh(person(hands), mat, count);
    for (let i = 0; i < count; i++) {
      const k = i + (hands ? 5000 : 0), a = rnd(k) * 6.2832, r = 12.4 + rnd(k + 0.5) ** 0.8 * 11, size = 0.9 + rnd(k + 0.25) * 0.2;
      mesh.setMatrixAt(i, m4.compose(v3.set(Math.sin(a) * r, 0, Math.cos(a) * r), q.setFromAxisAngle(up, a + Math.PI + (rnd(k + 0.75) - 0.5)), new THREE.Vector3(size, size, size)));
    }
    mesh.frustumCulled = false;
    g.add(mesh);
  }
  return g;
}
