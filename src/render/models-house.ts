// The haunted house the ghost train crashes through (render/house.ts): its front and back, and what
// stands about in the great hall. Original and procedural, like models.ts.

import * as THREE from 'three/webgpu';
import { SURF, T1, box, cyl, cone, sphere, lathe, colorize, merge, type Part } from './model-kit';
import { FIRES } from './fires';

const STONE = 0x4a4650, STONE_DK = 0x34313a, SLATE = 0x23212b, OAK = 0x3a2418, GOLD = 0xb8842c, IRON = 0x1c1a1e, BONE = 0xd6ccb0, HOLE = 0x070508, LIT = 0xff9a38, RED = 0xff2410;
/** How wide (each side of the line) and how high the doorway is, and the hall inside. */
export const DOOR = { half: 3.3, high: 10.5 }, HALL = { half: 15.2, high: 17 };

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
function rod(a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number, color: number, mat: number, seg = 6): Part {
  const d = b.clone().sub(a), g = new THREE.CylinderGeometry(r1, r0, d.length(), seg, 1).translate(0, d.length() / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize())).translate(a.x, a.y, a.z);
  return T1(mat, colorize(g, color, 0.85));
}

/** A skull of size s, facing +z. */
function skull(x: number, y: number, z: number, s: number, eyes: number): Part[] {
  const g = new THREE.SphereGeometry(0.5 * s, 18, 14), p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) if (p.getY(i) < 0) p.setX(i, p.getX(i) * (1 + p.getY(i) / s * 0.55));
  g.computeVertexNormals();
  const out = [T1(SURF.plaster, colorize(g.translate(x, y + 0.1 * s, z), BONE, 0.8)), T1(SURF.plaster, box(0.44 * s, 0.24 * s, 0.4 * s, x, y - 0.42 * s, z + 0.17 * s, BONE))];
  for (const e of [-1, 1]) { out.push(T1(SURF.paint, sphere(0.13 * s, x + e * 0.19 * s, y + 0.04 * s, z + 0.4 * s, HOLE, 1, 1.05, 0.7, 10))); if (eyes) out.push(T1(SURF.glow, sphere(0.045 * s, x + e * 0.19 * s, y + 0.04 * s, z + 0.47 * s, eyes, 1, 1, 1, 8))); }
  out.push(T1(SURF.paint, colorize(new THREE.ConeGeometry(0.06 * s, 0.14 * s, 3).translate(x, y - 0.17 * s, z + 0.47 * s), HOLE)));
  for (let k = -3; k <= 3; k++) out.push(T1(SURF.paint, box(0.012 * s, 0.14 * s, 0.02 * s, x + k * 0.06 * s, y - 0.4 * s, z + 0.375 * s, HOLE)));
  return out;
}

/** A pointed window on the face at -x, lit from inside. */
function lancet(z: number, y: number, w: number, h: number, x: number, lit: number): Part[] {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(w / 2, h * 0.62); s.quadraticCurveTo(w / 2, h * 0.86, 0, h); s.quadraticCurveTo(-w / 2, h * 0.86, -w / 2, h * 0.62); s.closePath();
  const face = (k: number, d: number, col: number, mat: number) => T1(mat, colorize(new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false, curveSegments: 6 }).translate(0, -h * 0.42, 0).scale(k, k, 1).translate(0, h * 0.42, 0).rotateY(-Math.PI / 2).translate(x, y, z), col, 0.75));
  return [face(1.22, 0.22, STONE_DK, SURF.stone), face(1, 0.3, lit, lit === HOLE ? SURF.paint : SURF.glow), T1(SURF.metal, box(0.06, h * 0.96, 0.09, x - 0.34, y + h * 0.48, z, IRON)), ...[0.25, 0.5].map(k => T1(SURF.metal, box(0.06, 0.07, w, x - 0.34, y + h * k, z, IRON)))];
}

export const HOUSE_MODELS: Record<string, () => THREE.BufferGeometry> = {
  // The front, standing across the line (x = 0) and looking back down it (-x): a mansion whose doorway is
  // the open mouth of a skull, with towers, gables, and somebody at home.
  'house-front': () => {
    const P: Part[] = [], D = DOOR, W = 21;
    // The wall, in three pieces round the doorway.
    // (Finely divided, so the braziers' light can fall off across it.)
    for (const s of [-1, 1]) P.push(T1(SURF.stone, colorize(new THREE.BoxGeometry(1.6, 19, W - D.half, 1, 26, 24).translate(0.8, 9.5, s * (W + D.half) / 2), STONE)));
    P.push(T1(SURF.stone, box(1.6, 19 - D.high, D.half * 2, 0.8, (19 + D.high) / 2, 0, STONE)));
    // Roof between the towers, with a gable over the door.
    for (const [z, w, h, y] of [[0, 17, 9, 19], [-13.5, 8, 6, 19], [13.5, 8, 6, 19]]) {
      const s = new THREE.Shape(); s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(0, h); s.closePath();
      P.push(T1(SURF.stone, colorize(new THREE.ExtrudeGeometry(s, { depth: 1.5, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(1.5, y, z), STONE_DK)));
      for (const e of [-1, 1]) P.push(rod(V(0.4, y - 0.4, z + e * (w / 2 + 0.5)), V(0.4, y + h + 0.3, z), 0.28, 0.28, SLATE, SURF.metal, 4));
      P.push(T1(SURF.metal, cone(0.22, 2.4, 0.4, y + h + 1.2, z, IRON, 6)));
      P.push(...lancet(z, y + 1, w * 0.13, h * 0.42, 0, LIT));
    }
    // Two crooked towers with witch's-hat roofs.
    for (const s of [-1, 1]) {
      const z = s * 20.5, h = s < 0 ? 27 : 23;
      P.push(T1(SURF.stone, cyl(3.4, 3.9, h, 1.5, h / 2, z, STONE, 12)), T1(SURF.stone, cyl(4.1, 3.5, 1.2, 1.5, h, z, STONE_DK, 12)));
      P.push(T1(SURF.tile, colorize(new THREE.ConeGeometry(4.6, 11, 12, 5).translate(1.5, h + 6, z), SLATE, 0.6)), T1(SURF.metal, cone(0.16, 3, 1.5, h + 12.6, z, IRON, 5)));
      for (const y of [h - 5, h - 12]) P.push(...lancet(z, y, 1.1, 3, -2.1, s < 0 === y > 18 ? LIT : HOLE));
    }
    for (const [z, y, on] of [[-9, 3, 1], [9, 3, 1], [-14, 3, 0], [14, 3, 1], [-9.5, 11.5, 0], [9.5, 11.5, 1], [-14.5, 11.5, 1], [14.5, 11.5, 0]]) P.push(...lancet(z, y, 1.9, 5, 0, on ? LIT : HOLE));
    // String courses and buttresses.
    for (const y of [9.6, 18.6]) for (const s of [-1, 1]) P.push(T1(SURF.stone, box(0.7, 0.5, W - 5.4, -0.2, y, s * (W + 5.4) / 2, STONE_DK)));
    for (const z of [-17, -11.7, 11.7, 17]) P.push(T1(SURF.stone, box(1.1, 15, 0.9, -0.4, 7.5, z, STONE_DK)));
    // The skull round the door: cheekbones either side, eyes over it, teeth top and bottom.
    const face: Part[] = [];
    const arch = new THREE.TorusGeometry(D.half + 0.75, 0.95, 10, 28, Math.PI).scale(1, 1.05, 0.9).translate(0, D.high - D.half - 0.2, 0);
    face.push(T1(SURF.plaster, colorize(arch, BONE, 0.9)));
    for (const s of [-1, 1]) face.push(T1(SURF.plaster, colorize(new THREE.CapsuleGeometry(0.95, D.high - D.half - 1, 6, 12).translate(s * (D.half + 0.75), (D.high - D.half) / 2, 0), BONE, 0.7)), T1(SURF.plaster, sphere(1.7, s * (D.half + 1.3), D.high - 2.4, 0.1, BONE, 1, 0.8, 0.8, 14)));
    const brow = new THREE.SphereGeometry(5.2, 26, 16, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 1.02, 0.42).translate(0, D.high + 0.3, 0);
    face.push(T1(SURF.plaster, colorize(brow, BONE, 0.8)));
    for (const s of [-1, 1]) {
      face.push(T1(SURF.paint, sphere(1.35, s * 2, D.high + 2.3, 1.75, HOLE, 1, 0.95, 0.55, 16)), T1(SURF.glow, sphere(0.42, s * 1.95, D.high + 2.2, 2.4, RED, 1, 1, 0.6, 12)));
      face.push(rod(V(s * 0.7, D.high + 3.4, 2.15), V(s * 3.5, D.high + 4.5, 1.6), 0.42, 0.3, BONE, SURF.plaster, 8));
    }
    face.push(T1(SURF.paint, colorize(new THREE.ConeGeometry(0.62, 1.3, 3).translate(0, D.high + 0.9, 2.1), HOLE)));
    for (let k = -3; k <= 3; k++) {
      face.push(T1(SURF.plaster, colorize(new THREE.CapsuleGeometry(0.36, 0.9, 4, 8).translate(k * 0.88, D.high - 0.25 - Math.abs(k) * 0.32, 0.4), BONE, 0.75)));
      if (Math.abs(k) > 1) face.push(T1(SURF.plaster, colorize(new THREE.CapsuleGeometry(0.33, 0.6, 4, 8).translate(k * 0.98, 0.35, 0.6), BONE, 0.75)));
    }
    for (const g of face) P.push(g.scale(1, 1, 0.75).rotateY(-Math.PI / 2).translate(-0.35, 0, 0) as Part);
    // Braziers either side of the way in.
    for (const s of [-1, 1]) P.push(rod(V(-3.5, 0, s * 5.6), V(-3.5, 4, s * 5.6), 0.14, 0.12, IRON, SURF.metal), T1(SURF.metal, lathe([[0.1, 3.9], [0.7, 4.3], [0.9, 4.9]], IRON, 12).translate(-3.5, 0, s * 5.6)));
    for (const g of P) {
      const p = g.getAttribute('position'), c = g.getAttribute('color'), m = g.getAttribute('mat');
      if (m.getX(0) === SURF.glow) continue;
      for (let i = 0; i < p.count; i++) {
        const lit = [-5.6, 5.6, -14.5, 14.5].reduce((a, z) => a + 5.5 / (1 + ((p.getY(i) - 6) ** 2 * 0.09) + (p.getZ(i) - z) ** 2 * 0.16), 0) * (p.getX(i) < 0.6 ? 1 : 0.1);
        c.setXYZ(i, c.getX(i) * (1 + lit), c.getY(i) * (1 + lit * 0.62), c.getZ(i) * (1 + lit * 0.34));
      }
    }
    FIRES.set('house-front', [...[-1, 1].map(s => ({ x: -3.5, y: 4.5, z: s * 5.6, r: 0.9, h: 3 })), ...[-1, 1].map(s => ({ x: -1.2, y: 5.6, z: s * 14.5, r: 0.4, h: 1.5 }))]);
    return merge(P);
  },
  // One leaf of the doors, hinged at the origin, closed along +z.
  'house-door': () => {
    const w = DOOR.half - 0.05, h = DOOR.high - 1.4, P: Part[] = [];
    for (let k = 0; k < 6; k++) P.push(T1(SURF.wood, box(0.2, h - Math.abs(k - 0) * 0.02, w / 6 - 0.03, 0, h / 2, (k + 0.5) * w / 6, k % 2 ? OAK : 0x442a1c)));
    for (const y of [1.2, h * 0.5, h - 1.2]) { P.push(T1(SURF.metal, box(0.28, 0.26, w * 0.92, 0, y, w * 0.48, IRON))); for (let k = 0; k < 5; k++) for (const s of [-1, 1]) P.push(T1(SURF.metal, sphere(0.09, s * 0.14, y, 0.35 + k * w * 0.2, IRON, 0.7, 1, 1, 6))); }
    for (const s of [-1, 1]) P.push(T1(SURF.metal, colorize(new THREE.TorusGeometry(0.33, 0.06, 8, 18).rotateY(Math.PI / 2).translate(s * 0.22, h * 0.42, w - 0.55), GOLD)));
    return merge(P);
  },

  // An iron candle stand, five candles, wax everywhere (hats).
  'candelabra': () => {
    const P: Part[] = [T1(SURF.metal, lathe([[0.32, 0], [0.3, 0.06], [0.07, 0.16], [0.04, 0.6], [0.07, 0.66], [0.035, 0.75], [0.035, 1.5], [0.08, 1.56], [0.03, 1.64]], GOLD, 10))], fires = [];
    for (let k = -2; k <= 2; k++) {
      const x = k * 0.23, y = 1.95 - Math.abs(k) * 0.13;
      if (k) { const c = new THREE.QuadraticBezierCurve3(V(0, 1.4, 0), V(x * 1.1, 1.3, 0), V(x, y - 0.05, 0)); P.push(T1(SURF.metal, colorize(new THREE.TubeGeometry(c, 8, 0.02, 5), GOLD))); }
      P.push(T1(SURF.metal, cyl(0.07, 0.04, 0.05, x, y - 0.03, 0, GOLD, 8)), T1(SURF.paint, cyl(0.035, 0.04, 0.26, x, y + 0.12, 0, 0xe8dcc0, 8)));
      fires.push({ x, y: y + 0.25, z: 0, r: 0.07, h: 0.28 });
    }
    FIRES.set('candelabra', fires);
    return merge(P);
  },
  // A coffin stood on end, its lid flung open and its owner leaning out, arms up (kicks).
  'coffin': () => {
    const P: Part[] = [], o: [number, number][] = [[-0.45, 0], [0.45, 0], [0.78, 1.9], [0.42, 2.75], [-0.42, 2.75], [-0.78, 1.9]];
    const s = new THREE.Shape(o.map(p => new THREE.Vector2(...p))), hole = new THREE.Path(o.map(([x, y]) => new THREE.Vector2(x * 0.85, 0.1 + y * 0.93)));
    P.push(T1(SURF.wood, colorize(new THREE.ExtrudeGeometry(s, { depth: 0.08, bevelEnabled: false }).translate(0, 0, -0.35), OAK)));
    const walls = s.clone(); walls.holes = [hole];
    P.push(T1(SURF.wood, colorize(new THREE.ExtrudeGeometry(walls, { depth: 0.6, bevelEnabled: false }).translate(0, 0, -0.3), 0x4a2c1c)));
    P.push(T1(SURF.glow, colorize(new THREE.ShapeGeometry(new THREE.Shape(o.map(([x, y]) => new THREE.Vector2(x * 0.84, 0.1 + y * 0.93)))).translate(0, 0, -0.26), 0x0c4a2c)));
    const lid = colorize(new THREE.ExtrudeGeometry(s, { depth: 0.09, bevelEnabled: false }).translate(0.78, 0, 0).rotateY(1.95).translate(-0.8, 0, 0.3), OAK);
    P.push(T1(SURF.wood, lid));
    // Bones: spine, ribs, pelvis, limbs, and a grin.
    const B = (a: THREE.Vector3, b: THREE.Vector3, r = 0.03) => P.push(rod(a, b, r, r * 0.85, BONE, SURF.plaster, 6), T1(SURF.plaster, sphere(r * 1.5, b.x, b.y, b.z, BONE, 1, 1, 1, 6)));
    B(V(0, 1.15, 0.05), V(0, 1.98, 0.22), 0.035);
    for (let k = 0; k < 6; k++) { const y = 1.42 + k * 0.085, r = 0.2 - Math.abs(k - 3) * 0.015; P.push(T1(SURF.plaster, colorize(new THREE.TorusGeometry(r, 0.015, 5, 14).scale(1, 0.75, 1).rotateX(Math.PI / 2 + 0.15).translate(0, y, 0.12 + k * 0.018), BONE))); }
    P.push(T1(SURF.plaster, sphere(0.16, 0, 1.12, 0.05, BONE, 1.2, 0.6, 0.7, 8)));
    for (const e of [-1, 1]) {
      B(V(e * 0.1, 1.08, 0.05), V(e * 0.16, 0.62, 0.14)); B(V(e * 0.16, 0.62, 0.14), V(e * 0.14, 0.14, 0));
      B(V(0, 1.92, 0.2), V(e * 0.26, 1.9, 0.2)); B(V(e * 0.26, 1.9, 0.2), V(e * 0.6, 2.05, 0.45)); B(V(e * 0.6, 2.05, 0.45), V(e * 0.62, 2.5, 0.62), 0.024);
      for (let f = -1; f <= 1; f++) B(V(e * 0.62, 2.5, 0.62), V(e * (0.62 + f * 0.09), 2.68, 0.66), 0.012);
    }
    P.push(...skull(0, 2.27, 0.3, 0.42, 0x6dff7a));
    return merge(P);
  },
  // Ancestors, in heavy gilt frames (snares). Their eyes are lit.
  ...Object.fromEntries([0, 1, 2].map(kind => [`ancestor-${kind}`, () => {
    const P: Part[] = [], W = kind === 1 ? 3.6 : 2.7, H = 3.9, oval = kind === 1;
    const frame = (r: number, k: number, col: number, z: number): Part => {
      const g = oval ? new THREE.TorusGeometry(1, r / 1.7, 8, 40).scale(W / 2 * k, H / 2 * k, 1.7) : null;
      if (g) return T1(SURF.metal, colorize(g.translate(0, H / 2, z), col));
      const w = W / 2 * k, h = H / 2 * k;
      return merge([[w, 0, r, h + r], [-w, 0, r, h + r], [0, h, w + r, r], [0, -h, w + r, r]].map(([x, y, a, b]) => T1(SURF.metal, box(a * 2, b * 2, r * 1.6, x, H / 2 + y, z, col)))) as Part;
    };
    P.push(T1(SURF.paint, colorize(oval ? new THREE.CircleGeometry(1, 36).scale(W / 2, H / 2, 1).translate(0, H / 2, 0) : new THREE.PlaneGeometry(W, H).translate(0, H / 2, 0), 0x2a1a14)));
    P.push(frame(0.17, 1.03, GOLD, 0.06), frame(0.07, 0.9, 0xe0b050, 0.1));
    if (!oval) for (const x of [-1, 1]) for (const y of [-1, 1]) P.push(T1(SURF.metal, sphere(0.27, x * W * 0.515, H / 2 + y * H * 0.515, 0.12, GOLD, 1, 1, 0.6, 8)));
    const skin = [0x9aa88a, 0xb8b0a4, 0x8a98a8][kind], cloth = [0x3c1018, 0x14141c, 0x1c3022][kind], cy = H * 0.6;
    const at = (g: THREE.BufferGeometry, c: number, m: number = SURF.paint) => P.push(T1(m, colorize(g, c, 0.7)));
    at(new THREE.SphereGeometry(0.95, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2).scale(1.05, 1.15, 0.12).translate(0, 0.35, 0.02), cloth);
    at(new THREE.CylinderGeometry(0.17, 0.24, 0.5, 10).scale(1, 1, 0.4).translate(0, cy - 0.6, 0.06), skin);
    at(new THREE.SphereGeometry(0.5, 18, 14).scale(0.82, 1.18, 0.3).translate(0, cy, 0.06), skin);
    if (kind === 0) { at(new THREE.SphereGeometry(0.56, 16, 12, 0, Math.PI * 2, 0, 1.5).scale(1, 1.25, 0.3).translate(0, cy + 0.1, 0.01), 0xb8b4b0); for (const e of [-1, 1]) at(new THREE.SphereGeometry(0.2, 10, 8).scale(1, 1.8, 0.4).translate(e * 0.47, cy - 0.25, 0.04), 0xb8b4b0); at(new THREE.TorusGeometry(0.3, 0.09, 6, 20).scale(1, 0.4, 0.4).translate(0, cy - 0.76, 0.1), 0xd8d0c0); }
    if (kind === 1) { at(new THREE.CylinderGeometry(0.42, 0.46, 0.75, 18).scale(1, 1, 0.3).translate(0, cy + 0.88, 0.06), 0x0c0c10); at(new THREE.CylinderGeometry(0.75, 0.75, 0.07, 22).scale(1, 1, 0.35).translate(0, cy + 0.52, 0.07), 0x0c0c10); for (const e of [-1, 1]) at(new THREE.TorusGeometry(0.16, 0.035, 5, 12, 2.4).rotateZ(e > 0 ? -0.5 : 1.2).translate(e * 0.16, cy - 0.3, 0.2), 0x201814); }
    if (kind === 2) { at(new THREE.SphereGeometry(0.62, 16, 12).scale(1, 1.5, 0.24).translate(0, cy - 0.12, -0.01), 0x120c0a); at(new THREE.TorusGeometry(0.2, 0.03, 5, 16).scale(1, 1.1, 0.4).translate(0, cy - 0.78, 0.13), 0xd8a040, SURF.metal); }
    for (const e of [-1, 1]) { at(new THREE.SphereGeometry(0.115, 10, 8).scale(1, 0.95, 0.3).translate(e * 0.17, cy + 0.08, 0.19), HOLE); at(new THREE.SphereGeometry(0.05, 8, 6).scale(1, 1, 0.5).translate(e * 0.17, cy + 0.08, 0.235), [0xff5020, 0xffd040, 0x60ffb0][kind], SURF.glow); }
    at(new THREE.ConeGeometry(0.07, 0.3, 4).scale(1, 1, 0.6).translate(0, cy - 0.06, 0.2), skin);
    at(new THREE.BoxGeometry(0.24, 0.035, 0.03).translate(0, cy - 0.33, 0.185), HOLE);
    return merge(P);
  }])),
  // A suit of armour with a halberd, not quite empty (bass).
  'armour': () => {
    const P: Part[] = [], S = 0x8a8e98, M = (g: THREE.BufferGeometry, c = S) => P.push(T1(SURF.metal, colorize(g, c, 0.8)));
    P.push(T1(SURF.stone, box(1.6, 0.5, 1.4, 0, 0.25, 0, STONE_DK)));
    for (const e of [-1, 1]) {
      M(new THREE.CapsuleGeometry(0.17, 0.62, 4, 10).translate(e * 0.24, 1.0, 0)); M(new THREE.CapsuleGeometry(0.2, 0.55, 4, 10).translate(e * 0.23, 1.75, 0));
      M(new THREE.SphereGeometry(0.19, 10, 8).translate(e * 0.24, 1.38, 0.06)); M(new THREE.BoxGeometry(0.24, 0.16, 0.52).translate(e * 0.25, 0.58, 0.1));
      M(new THREE.SphereGeometry(0.3, 12, 8).scale(1, 0.85, 1).translate(e * 0.55, 3.0, 0)); M(new THREE.CapsuleGeometry(0.13, 0.5, 4, 8).rotateZ(e * 0.2).translate(e * 0.66, 2.55, 0.04));
    }
    M(new THREE.CapsuleGeometry(0.13, 0.4, 4, 8).rotateX(-1.1).translate(0.74, 2.2, 0.28)); M(new THREE.CapsuleGeometry(0.13, 0.42, 4, 8).translate(-0.72, 2.05, 0.06));
    M(new THREE.SphereGeometry(0.5, 16, 12).scale(1, 1.15, 0.75).translate(0, 2.75, 0)); M(new THREE.CylinderGeometry(0.4, 0.52, 0.4, 14).scale(1, 1, 0.75).translate(0, 2.12, 0));
    M(new THREE.CylinderGeometry(0.25, 0.3, 0.52, 14).translate(0, 3.6, 0)); M(new THREE.SphereGeometry(0.25, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 3.86, 0)); M(new THREE.ConeGeometry(0.29, 0.34, 4, 1, true).rotateX(Math.PI / 2).translate(0, 3.55, 0.3));
    P.push(T1(SURF.paint, box(0.4, 0.07, 0.06, 0, 3.7, 0.25, HOLE)), ...[-1, 1].map(e => T1(SURF.glow, sphere(0.035, e * 0.09, 3.7, 0.29, RED, 1, 1, 1, 6))));
    P.push(T1(SURF.paint, colorize(new THREE.SphereGeometry(0.2, 10, 8).scale(0.4, 1.7, 1.5).translate(0, 4.25, -0.12), 0x7a1018)));
    P.push(rod(V(0.8, 0.5, 0.5), V(0.8, 5.0, 0.5), 0.045, 0.04, OAK, SURF.wood)); M(new THREE.ConeGeometry(0.07, 0.75, 4).translate(0.8, 5.35, 0.5));
    const ax = new THREE.Shape(); ax.moveTo(0, -0.25); ax.lineTo(0.35, -0.5); ax.quadraticCurveTo(0.62, 0, 0.35, 0.5); ax.lineTo(0, 0.25); ax.closePath();
    M(new THREE.ExtrudeGeometry(ax, { depth: 0.04, bevelEnabled: false }).translate(0.8, 4.65, 0.48), 0xa8acb8);
    return merge(P);
  },
  // A wheel of candles on a long chain from the roof (pads). Hung from y = 0 downwards.
  'chandelier': () => {
    const P: Part[] = [rod(V(0, -5, 0), V(0, 0, 0), 0.035, 0.035, IRON, SURF.metal, 5), T1(SURF.metal, sphere(0.2, 0, -5, 0, GOLD, 1, 1.4, 1, 10))], fires = [];
    for (const [R, y, n] of [[1.7, -6, 10], [0.85, -5.35, 6]] as const) {
      P.push(T1(SURF.metal, colorize(new THREE.TorusGeometry(R, 0.055, 8, 40).rotateX(Math.PI / 2).translate(0, y, 0), GOLD)));
      for (let k = 0; k < n; k++) {
        const a = k / n * Math.PI * 2, x = Math.cos(a) * R, z = Math.sin(a) * R;
        if (k % 2 === 0) P.push(rod(V(x, y, z), V(0, -4.6, 0), 0.018, 0.018, IRON, SURF.metal, 4));
        P.push(T1(SURF.metal, cyl(0.1, 0.05, 0.08, x, y + 0.06, z, GOLD, 8)), T1(SURF.paint, cyl(0.04, 0.045, 0.24, x, y + 0.2, z, 0xe8dcc0, 7)));
        fires.push({ x, y: y + 0.31, z, r: 0.09, h: 0.36 });
      }
    }
    FIRES.set('chandelier', fires);
    return merge(P);
  },
};
