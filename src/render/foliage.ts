// Leaves. Any shape can be given a skin of them: `leafSkin` scatters small folded leaf sprays over a
// part's surface and keeps the part itself, shrunk and darkened, as the shade inside. A crown is a
// handful of such clumps on the ends of real limbs, with sky between them; a hedge is a leafy box.
// The sprays are solid triangles (no see-through cards), so they cast proper shadows, share the
// scenery's one shader, and their edges are smoothed like any other. Their normals follow the clump
// rather than the leaf, so a crown is shaded as one soft mass; the shader lets low sun shine through.

import * as THREE from 'three/webgpu';
import { SURF } from './shaders';
import { T1, colorize, sphere, cyl, lathe, type Part } from './model-kit';

const rng = (seed: number) => { let k = (seed * 48271 + 11) % 2147483647; return () => ((k = (k * 48271) % 2147483647) / 2147483647); };
const V = () => new THREE.Vector3();

/** Leaf sprays over the surface of `core` (which stays, darker and a little smaller, underneath). */
export function leafSkin(core: Part, count: number, size: number, color: number, seed: number, opts: { keep?: (p: THREE.Vector3) => boolean; centre?: THREE.Vector3; droop?: number; shrink?: number; shadeFrom?: number; shadeTo?: number; reach?: number } = {}): Part[] {
  const rnd = rng(seed), src = core.index ? core.toNonIndexed() : core;
  const pos = src.getAttribute('position'), nor = src.getAttribute('normal');
  // Pick triangles by area, so the leaves are spread evenly whatever the mesh.
  const n = pos.count / 3, sum = new Float32Array(n);
  const a = V(), b = V(), c = V(), e1 = V(), e2 = V();
  let total = 0;
  for (let i = 0; i < n; i++) {
    a.fromBufferAttribute(pos, i * 3); b.fromBufferAttribute(pos, i * 3 + 1); c.fromBufferAttribute(pos, i * 3 + 2);
    total += e1.subVectors(b, a).cross(e2.subVectors(c, a)).length();
    sum[i] = total;
  }
  src.computeBoundingBox();
  const bb = src.boundingBox!, lo = opts.shadeFrom ?? bb.min.y, hi = Math.max(lo + 0.01, opts.shadeTo ?? bb.max.y);
  const P: number[] = [], N: number[] = [], C: number[] = [];
  const base = new THREE.Color(color), col = new THREE.Color();
  const p = V(), nn = V(), na = V(), t = V(), s = V(), tip = V(), l = V(), r = V(), out = V(), up = new THREE.Vector3(0, 1, 0);
  for (let k = 0; k < count; k++) {
    const pick = rnd() * total;
    let i0 = 0, i1 = n - 1;
    while (i0 < i1) { const m = (i0 + i1) >> 1; if (sum[m] < pick) i0 = m + 1; else i1 = m; }
    let u = rnd(), v = rnd();
    if (u + v > 1) { u = 1 - u; v = 1 - v; }
    const w = 1 - u - v, o = i0 * 3;
    p.set(0, 0, 0); nn.set(0, 0, 0);
    for (const [j, f] of [[0, w], [1, u], [2, v]] as const) {
      p.addScaledVector(a.fromBufferAttribute(pos, o + j), f);
      nn.addScaledVector(na.fromBufferAttribute(nor, o + j), f);
    }
    nn.normalize();
    if (opts.keep && !opts.keep(p)) continue;
    const big = size * (0.65 + rnd() * 0.7), deep = rnd();
    // A direction along the surface, leaning outwards, hanging a little.
    t.set(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).addScaledVector(nn, 0.25 + rnd() * 0.5);
    t.y -= opts.droop ?? 0.1;
    t.normalize();
    s.crossVectors(t, nn).normalize().multiplyScalar(big * (0.3 + rnd() * 0.14));
    p.addScaledVector(nn, (deep - 0.45) * size * 0.9);
    tip.copy(p).addScaledVector(t, big);
    l.copy(p).addScaledVector(t, big * 0.42).add(s).addScaledVector(nn, big * 0.08);
    r.copy(p).addScaledVector(t, big * 0.42).sub(s).addScaledVector(nn, big * 0.08);
    for (const q of [p, r, tip, p, tip, l]) P.push(q.x, q.y, q.z);
    // Shading normal: mostly the clump's, partly the whole crown's, a little the leaf's own.
    out.copy(nn);
    if (opts.centre) out.addScaledVector(na.subVectors(p, opts.centre).normalize(), 0.9);
    out.addScaledVector(t, 0.35).addScaledVector(up, 0.12).normalize();
    const h = THREE.MathUtils.clamp((p.y - lo) / (hi - lo), 0, 1);
    // (Dark in the heart of the crown, bright at its rim.)
    const rim = opts.centre && opts.reach ? 0.5 + 0.62 * THREE.MathUtils.smoothstep(p.distanceTo(opts.centre) / opts.reach, 0.35, 0.95) : 1;
    const shade = (0.62 + 0.38 * deep) * (0.6 + 0.4 * h) * rim;
    // No two sprays quite the same green.
    col.copy(base).offsetHSL((rnd() - 0.5) * 0.035, (rnd() - 0.5) * 0.12, 0).multiplyScalar(shade * (0.8 + rnd() * 0.4));
    for (let j = 0; j < 6; j++) { N.push(out.x, out.y, out.z); C.push(col.r, col.g, col.b); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  g.setAttribute('mat', new THREE.BufferAttribute(new Float32Array(P.length / 3).fill(SURF.leaf), 1));
  g.userData.spray = true; // (merge() keeps these last, so fewer can be drawn: render/quality.ts)
  // The shade inside: pulled in under the leaves.
  const inner = core.clone(), ip = inner.getAttribute('position'), inn = inner.getAttribute('normal'), ic = inner.getAttribute('color'), pull = (opts.shrink ?? 0.5) * size;
  inner.computeBoundingSphere();
  const lift = inner.boundingSphere!.radius < 1.1 ? 1.8 : 1; // (you can see right into a bush)
  for (let i = 0; i < ip.count; i++) {
    ip.setXYZ(i, ip.getX(i) - inn.getX(i) * pull, ip.getY(i) - Math.max(-1, inn.getY(i)) * pull, ip.getZ(i) - inn.getZ(i) * pull);
    ic.setXYZ(i, base.r * 0.22 * lift, base.g * 0.26 * lift, base.b * 0.2 * lift);
  }
  return [T1(SURF.core, inner), g];
}

/** A tapering limb from a to b with a slight bend. */
export function limb(a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number, color: number, bend = 0.1, seg = 5): Part[] {
  const out: Part[] = [], m = a.clone().lerp(b, 0.5);
  m.y -= a.distanceTo(b) * bend; m.x += a.distanceTo(b) * bend * 0.5;
  for (const [p, q, ra, rb] of [[a, m, r0, (r0 + r1) / 2], [m, b, (r0 + r1) / 2, r1]] as [THREE.Vector3, THREE.Vector3, number, number][]) {
    const len = p.distanceTo(q), g = new THREE.CylinderGeometry(rb, ra, len * 1.04, seg, 1, true);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), q.clone().sub(p).normalize()));
    g.translate((p.x + q.x) / 2, (p.y + q.y) / 2, (p.z + q.z) / 2);
    out.push(T1(SURF.wood, colorize(g, color, 1)));
  }
  return out;
}

export interface CrownOpts { bark?: number; droop?: number; clumps?: number; fill?: number; leaf?: number }
/** The crown of a tree: clumps of leaves on limbs, about `r` across the middle and `flat` times as tall. */
export function canopy(x: number, y: number, z: number, r: number, color: number, seed: number, flat = 0.85, o: CrownOpts = {}): Part[] {
  const rnd = rng(seed * 131 + 7), out: Part[] = [];
  const centre = new THREE.Vector3(x, y, z);
  const count = o.clumps ?? (r < 1.6 ? 6 : r < 2.3 ? 9 : 12);
  const leaf = o.leaf ?? THREE.MathUtils.clamp(0.15 + r * 0.06, 0.2, 0.38);
  // No crown is a ball: it leans, it is wider one way than the other, and some boughs reach past the rest.
  const lean = rnd() * 6.283, off = r * 0.16, wide = 0.94 + rnd() * 0.24, deepZ = 1.02 - rnd() * 0.16, bare = rnd() * 6.283;
  const lumps: { c: THREE.Vector3; r: number }[] = [];
  for (let i = 0; i < count; i++) {
    // Spread round a dome (golden angle), more to the top and sides than underneath.
    const v = (i + 0.5) / count, el = Math.asin(1 - 1.45 * v), az = i * 2.39996 + rnd() * 0.6 + seed;
    const reach = rnd(), d = r * (0.5 + reach * 0.36), size = r * (i % 4 === 1 ? 0.52 : 0.36 - reach * 0.12 + rnd() * 0.12), up = Math.sin(el);
    // (Underneath, one side has lost its lowest boughs.)
    if (count > 6 && up < -0.05 && Math.cos(az - bare) > 0.35) continue;
    lumps.push({ c: new THREE.Vector3(x + Math.cos(az) * Math.cos(el) * d * wide + Math.cos(lean) * off * (up + 0.4), y + up * d * flat * (1 + 0.16 * rnd()), z + Math.sin(az) * Math.cos(el) * d * deepZ + Math.sin(lean) * off * (up + 0.4)), r: size });
  }
  if (r > 1.5) lumps.push({ c: centre.clone(), r: r * 0.4 });
  // A leading shoot, and a low bough or two on their own.
  if (r > 1.6 && count > 6) {
    lumps.push({ c: new THREE.Vector3(x + Math.cos(lean) * r * 0.25, y + r * flat * (0.92 + rnd() * 0.2), z), r: r * 0.27 });
    for (let i = 0; i < 2; i++) { const a = bare + 2.2 + i * 1.9 + rnd() * 0.5; lumps.push({ c: new THREE.Vector3(x + Math.cos(a) * r * 0.62, y - r * flat * (0.72 + rnd() * 0.16), z + Math.sin(a) * r * 0.5), r: r * 0.2 }); }
  }
  const low = y - r * flat, bark = o.bark ?? 0x4a3a2c;
  const fork = new THREE.Vector3(x, y - r * flat * 0.75, z);
  lumps.forEach((l, i) => {
    if (r > 1.25) out.push(...limb(fork.clone().lerp(centre, rnd() * 0.45), l.c, r * 0.04, r * 0.014, bark));
    const ball = sphere(l.r, l.c.x, l.c.y, l.c.z, color, 1, 0.82, 1, 7);
    const area = 4 * Math.PI * l.r * l.r;
    out.push(...leafSkin(ball, Math.round(area / (leaf * leaf * 0.36) * 1.15 * (o.fill ?? 1)), leaf, color, seed * 17 + i, {
      centre, reach: r, droop: o.droop ?? 0.12, shrink: 1.25, shadeFrom: low, shadeTo: y + r * flat * 0.8,
      // (Leaves are missing in patches, and the sky shows through.)
      keep: p => Math.sin(p.x * 2.9 / leaf * 0.35 + i) * Math.sin(p.y * 3.3 / leaf * 0.35 + seed) * Math.sin(p.z * 3.1 / leaf * 0.35) > -0.42 && lumps.every((m, j) => j === i || m.c.distanceToSquared(p) > (m.r * 0.86) ** 2),
    }));
  });
  return out;
}

/** A clipped or overgrown hedge, or a bed of plants: a leafy box. */
export function hedgeBox(w: number, h: number, d: number, x: number, y: number, z: number, color: number, leaf = 0.24, fill = 1): Part[] {
  const g = new THREE.BoxGeometry(w, h, d, Math.ceil(w / 0.8), 2, 1);
  // Lumpy, not built.
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const q = p.getX(i), k = Math.sin(q * 1.7 + color) * 0.5 + Math.sin(q * 0.6 + z) * 0.5;
    if (p.getY(i) > 0) p.setY(i, p.getY(i) + k * h * 0.13);
    p.setZ(i, p.getZ(i) * (1 + Math.sin(q * 2.3 + color * 0.1) * 0.12));
  }
  g.translate(x, y, z);
  const area = 2 * (w * h + w * d + h * d);
  return leafSkin(colorize(g, color, 0.7), Math.round(area / (leaf * leaf * 0.36) * 0.8 * fill), leaf, color, Math.round(Math.abs(x * 7 + w * 3)) + 5, { shadeFrom: y - h / 2 });
}

/** One Italian cypress at x, about 10 m tall at scale 1: a leafy flame, not a cone. */
export function cypress(x: number, scale: number, color: number, seed: number): Part[] {
  const H = 10 * scale, R = 1.15 * scale;
  const flame = lathe([[0, 0.4], [R * 0.75, 0.9], [R, H * 0.28], [R * 0.92, H * 0.55], [R * 0.62, H * 0.8], [R * 0.25, H * 0.95], [0, H]], color, 9);
  flame.translate(x, 0, 0);
  // A few tufts break up the outline.
  let k = seed * 7919 + 13;
  const rnd = () => ((k = (k * 9301 + 49297) % 233280) / 233280);
  const tufts: Part[] = [];
  for (let i = 0; i < 5; i++) {
    const y = H * (0.2 + rnd() * 0.6), r = R * (0.9 - (y / H) * 0.6), a = rnd() * Math.PI * 2;
    tufts.push(sphere(R * 0.45, x + Math.cos(a) * r * 0.7, y, Math.sin(a) * r * 0.7, color, 1, 1.6, 1, 6));
  }
  const skin = leafSkin(flame, Math.round(300 * scale), 0.34 * scale, color, seed, { droop: -0.7, shrink: 0.4 });
  return [...skin, ...tufts.flatMap((g, i) => leafSkin(g, 40, 0.3 * scale, color, seed + i, { droop: -0.7, shrink: 0.4 })), cyl(0.18 * scale, 0.22 * scale, 0.6, x, 0.3, 0, 0x4a3828, 6)];
}
