// The Underside (render/underside.ts): a friendly village that hangs from the land overhead. The models
// stand up here like any others (y = 0 is the soil); pool.ts turns them over to hang them. What stands
// near the line is tall, or it would be out of sight above the window.

import * as THREE from 'three/webgpu';
import { SURF, T1, box, cyl, cone, sphere, roof, lathe, merge, windowsOnFace, colorize, type Part } from './model-kit';
import { canopy, hedgeBox, leafSkin, limb } from './foliage';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const glowBox = (w: number, h: number, x: number, y: number, z: number) => T1(SURF.glow, box(w, h, 0.06, x, y, z, 0xffc46a));
/** A line of washing between two poles, sheets blowing. */
const washing = (x: number, z: number): Part[] => [
  cyl(0.06, 0.06, 2.4, x - 2.2, 1.2, z, 0x6b5a45, 5), cyl(0.06, 0.06, 2.4, x + 2.2, 1.2, z, 0x6b5a45, 5), box(4.4, 0.03, 0.03, x, 2.3, z, 0xd8d4c8),
  ...[0xf4f1e6, 0xc9483c, 0x4a86b8, 0xe8b93f].map((c, i) => T1(SURF.paint, box(0.8, 1.15 - (i % 2) * 0.35, 0.03, x - 1.5 + i, 1.72 + (i % 2) * 0.17, z, c, [0.16 - 0.1 * i, 0, 0]))),
];
/** A tulip on a very long stem. */
const tulip = (x: number, z: number, h: number, c: number): Part[] => [
  ...limb(V(x, 0, z), V(x + 0.12, h, z), 0.05, 0.035, 0x5f8a3c, 0.05, 5),
  // Six petals, three inside three, each a pointed cup of its own.
  ...Array.from({ length: 6 }, (_, i) => {
    const g = new THREE.SphereGeometry(0.2, 8, 8), p = g.getAttribute('position');
    for (let k = 0; k < p.count; k++) { const y = p.getY(k) / 0.2, w = y > 0 ? 1 - 0.75 * y * y : 1; p.setXYZ(k, p.getX(k) * 0.82 * w, (y + 1) * 0.33, p.getZ(k) * 0.3 + 0.13 - 0.1 * y * y + (y > 0.5 ? (y - 0.5) * 0.1 : 0)); }
    g.computeVertexNormals();
    return T1(SURF.paint, colorize(g.scale(i % 2 ? 0.94 : 1, i % 2 ? 1.06 : 1, 1).rotateY(i * Math.PI / 3).translate(x + 0.12, h - 0.06, z), i % 2 ? new THREE.Color(c).multiplyScalar(0.86).getHex() : c, 0.6));
  }),
  ...[0.18, 0.42, 0.62].map((k, i) => colorize(new THREE.ConeGeometry(0.11, 1.5, 4, 1).scale(1, 1, 0.25).translate(0, 0.75, 0).rotateZ(i % 2 ? 0.42 : -0.42).translate(x + 0.07, h * k, z), 0x6f9a45)),
];

export const UNDER_MODELS: Record<string, () => THREE.BufferGeometry> = {
  'under-tulips': () => merge([...tulip(-0.35, 0, 6.7, 0xd6453c), ...tulip(0.1, 0.1, 7.2, 0xf0b632)]),
  'under-tulips-pink': () => merge([...tulip(-0.2, 0.05, 7.1, 0xe57fa4), ...tulip(0.3, -0.05, 6.5, 0xf3ede0)]),
  // Seven metres of cast iron, so that its lamp hangs level with your eyes.
  'under-lamp': () => merge([
    cyl(0.3, 0.42, 0.5, 0, 0.25, 0, 0x2c3a38, 8), cyl(0.08, 0.13, 6.4, 0, 3.6, 0, 0x2c3a38, 8), cyl(0.18, 0.18, 0.14, 0, 5.4, 0, 0x2c3a38, 8), box(1.1, 0.07, 0.07, 0, 5.9, 0, 0x2c3a38),
    cyl(0.32, 0.2, 0.12, 0, 6.85, 0, 0x2c3a38, 6), T1(SURF.glow, cyl(0.34, 0.22, 0.62, 0, 7.22, 0, 0xffd890, 6)), cone(0.44, 0.34, 0, 7.7, 0, 0x2c3a38, 6),
  ]),
  'under-cottage': () => merge([
    T1(SURF.plaster, box(7, 3.5, 5, 0, 1.75, 0, 0xf0e3c8)), T1(SURF.tile, roof(7.8, 6, 3, 0, 3.5, 0, 0xb9553c)), T1(SURF.brick, box(0.9, 2.6, 0.9, 2.2, 5.6, 0, 0x9a5a44)),
    ...windowsOnFace(5.6, 1.6, 2.5, 1, 3, 1.2), T1(SURF.paint, box(1, 2.1, 0.1, 0.1, 1.05, 2.54, 0x3f7f86)), ...hedgeBox(8.6, 0.9, 0.6, 0, 0.45, 4, 0x4f7a34), ...washing(-0.6, 5.4),
  ]),
  'under-shop': () => merge([
    T1(SURF.plaster, box(6, 6, 5, 0, 3, 0, 0x8fb7b0)), T1(SURF.tile, roof(6.6, 5.8, 2.6, 0, 6, 0, 0x5d5450)), T1(SURF.brick, box(0.8, 2, 0.8, -2, 7.8, 0, 0x9a5a44)),
    ...windowsOnFace(4.8, 1.5, 2.5, 1, 3, 4), glowBox(3.4, 1.5, -0.8, 1.4, 2.53),
    // Its window: a frame, a shelf, and jars, loaves and boxes against the light.
    ...[-2.5, -1.37, -0.23, 0.9].map(x => T1(SURF.paint, box(0.09, 1.6, 0.1, x, 1.4, 2.57, 0xf0e8d6))), ...[0.62, 2.18].map(y => T1(SURF.paint, box(3.5, 0.1, 0.14, -0.8, y, 2.57, 0xf0e8d6))), T1(SURF.wood, box(3.3, 0.05, 0.1, -0.8, 1.42, 2.58, 0x6b4a33)),
    ...[0x8a3b2c, 0xc98a3a, 0x3f6f58, 0xb9553c, 0x4a6d92, 0xd3a24a, 0x7a4a6a, 0x9a5a3a].flatMap((c, i) => [T1(SURF.paint, box(0.26, 0.3 + (i % 3) * 0.1, 0.08, -2.25 + i * 0.41, 0.82 + (i % 3) * 0.05, 2.58, c)), T1(SURF.paint, cyl(0.1, 0.12, 0.26 + (i % 2) * 0.12, -2.2 + i * 0.41, 1.6 + (i % 2) * 0.06, 2.58, [0xc98a3a, 0x3f6f58, 0x8a3b2c][i % 3], 7))]),
    T1(SURF.glass, box(0.6, 0.7, 0.06, 2, 1.65, 2.6, 0x2c3540)), sphere(0.05, 1.65, 1.05, 2.63, 0xe0b04a), T1(SURF.paint, box(1, 2.2, 0.1, 2, 1.1, 2.54, 0x9c3a34)),
    ...[0, 1, 2, 3, 4, 5].map(i => T1(SURF.paint, box(1, 0.08, 1.3, -2.5 + i, 2.55, 3.05, i % 2 ? 0xf4efe2 : 0xc9483c, [0.35, 0, 0]))),
  ]),
  // A garden terrace, laid as long as its bass note.
  'under-terrace': () => merge([
    T1(SURF.stone, box(9, 1.6, 5, 0, 0.8, 0, 0xa79a83)), ...hedgeBox(9, 1.2, 0.9, 0, 2.2, 1.7, 0x4b7431, 0.42), ...canopy(-2.6, 5.2, -0.6, 1.9, 0x5f8f3a, 11, 0.85, { leaf: 0.5, clumps: 6 }), cyl(0.16, 0.24, 3, -2.6, 3, -0.6, 0x6b5a45, 6),
    ...canopy(2.4, 4.6, -0.4, 1.6, 0x7a9a3c, 23, 0.85, { leaf: 0.46, clumps: 5 }), cyl(0.14, 0.2, 2.6, 2.4, 2.8, -0.4, 0x6b5a45, 6), T1(SURF.paint, box(1.2, 1.3, 0.08, 0.2, 2.2, 2.22, 0xf4efe2)),
  ]),
  'under-spire': () => merge([
    T1(SURF.stone, box(3.2, 9, 3.2, 0, 4.5, 0, 0xcbbd9f)), T1(SURF.stone, box(3.6, 0.35, 3.6, 0, 9, 0, 0xb5a88c)), T1(SURF.tile, colorize(new THREE.ConeGeometry(2.4, 7, 4, 1).rotateY(Math.PI / 4).translate(0, 12.6, 0), 0x56707a)),
    T1(SURF.glow, cyl(0.95, 0.95, 0.12, 0, 0, 0, 0xffe3a8, 18).rotateX(Math.PI / 2).translate(0, 7, 1.63)), box(0.13, 0.72, 0.05, 0.14, 7.28, 1.72, 0x24262a, [0, 0, -0.45]), box(0.16, 0.5, 0.05, -0.2, 7.06, 1.72, 0x24262a, [0, 0, 1.3]),
    ...Array.from({ length: 12 }, (_, i) => box(0.07, 0.15, 0.04, Math.sin(i * Math.PI / 6) * 0.78, 7 + Math.cos(i * Math.PI / 6) * 0.78, 1.71, 0x24262a, [0, 0, -i * Math.PI / 6])), glowBox(0.5, 1.5, -0.6, 3.6, 1.62), glowBox(0.5, 1.5, 0.6, 3.6, 1.62), sphere(0.22, 0, 16.2, 0, 0xe0b04a),
  ]),
  // (Forty of these are in view at once, so they have few leaves, and big ones.)
  'under-poplar': () => merge([cyl(0.2, 0.34, 3.4, 0, 1.7, 0, 0x6b5a45, 6),
    ...leafSkin(sphere(1.5, 0, 6.4, 0, 0x5b8639, 1, 2.6, 1, 8), 420, 0.52, 0x5b8639, 31, { droop: -0.7 }), ...leafSkin(sphere(1.15, 0.25, 9.8, 0.15, 0x6f9a45, 1, 2.7, 1, 7), 260, 0.48, 0x6f9a45, 32, { droop: -0.8 }),
    ...leafSkin(sphere(1.1, -0.5, 4.4, 0.1, 0x64903f, 1, 1.3, 1, 7), 170, 0.48, 0x64903f, 33, { droop: -0.5 })]),
  // A whole hill with its walls and its sheep, 60 m across.
  'under-hill': () => merge([
    T1(SURF.grass, colorize(new THREE.SphereGeometry(30, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.85, 0.5), 0x86a850)),
    ...Array.from({ length: 9 }, (_, i) => { const a = -0.95 + i * 0.24, y = 25.5 * Math.cos(a) * 0.86, x = 30 * Math.sin(a) * 0.86; return T1(SURF.plaster, sphere(1, x, y * 0.97, 8.4, 0xf3efe4, 1.5, 1, 1)); }),
  ]),
};
