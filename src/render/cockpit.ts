// @ts-nocheck -- TSL node typings are too strict for swizzles and number arguments.
// The starship you sit in: a long glass canopy on ribs, and a flight desk down each side whose instruments
// play the song (a spectrum, a trace, a scanner, keys that light on the hats).

import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Fn, vec2, vec3, float, mix, max, abs, exp, pow, sin, fract, floor, hash, length, smoothstep, step, uv, atan, mx_noise_float } from 'three/tsl';
import type { Pack } from '../packs/types';
import { soft, relief } from './noise';
import { makeCanopyMaterial, U, palette } from './shaders';

/** The face of the desk: `uv` in metres (x along the ship, y up the slope). */
function deskMaterial() {
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0.55 });
  const p = uv(), W = 0.62, H = 0.36;
  const c = floor(p.x.div(W)), q = vec2(fract(p.x.div(W)).mul(W), p.y), h = hash(c.add(17)), kind = c.mod(4);
  const inner = vec2(q.x.sub(W / 2).abs().sub(W / 2 - 0.035), q.y.sub(H / 2 + 0.012).abs().sub(H / 2 - 0.05)), edge = max(inner.x, inner.y);
  const screen = step(edge, 0), bezel = smoothstep(0.016, 0.0, abs(edge.sub(0.006)));
  const s = vec2(q.x.sub(0.035).div(W - 0.07), q.y.sub(0.062).div(H - 0.1)), t = U.showTime;
  const seam = smoothstep(0.004, 0.001, q.x.min(float(W).sub(q.x)));
  m.colorNode = mix(vec3(0.05, 0.056, 0.066).mul(soft(p.mul(0.7)).r.mul(0.5).add(0.75)), vec3(0.004), screen).mul(seam.mul(0.8).oneMinus()).add(vec3(0.16).mul(bezel).mul(screen.oneMinus()));
  m.roughnessNode = mix(float(0.42), float(0.12), screen);
  m.normalNode = relief(bezel.mul(0.004).sub(seam.mul(0.003)));
  m.emissiveNode = Fn(() => {
    const out = vec3(0).toVar(), ink = mix(vec3(0.2, 0.75, 1.0), vec3(1.0, 0.6, 0.22), step(0.62, h)).toVar();
    // (All four are worked out everywhere and one is kept: inside branches, two of them came out black.)
    const show = (k: number, col: any) => out.addAssign(col.mul(step(abs(kind.sub(k)), 0.5)).mul(screen));
    {
      const grid = smoothstep(0.03, 0.0, abs(fract(s.x.mul(8)).sub(0.5)).oneMinus().sub(0.5)).add(smoothstep(0.05, 0.0, abs(fract(s.y.mul(4)).sub(0.5)).oneMinus().sub(0.5))).mul(0.06);
      { // the spectrum
        const b = floor(s.x.mul(18)), low = exp(b.mul(-0.35)), lev = low.mul(U.kick).mul(0.75).add(exp(b.sub(8).mul(b.sub(8)).mul(-0.06)).mul(U.snare).mul(0.5)).add(exp(b.sub(15).mul(b.sub(15)).mul(-0.1)).mul(U.hat).mul(0.55)).add(mx_noise_float(vec2(b.mul(0.7), t.mul(3))).mul(0.5).add(0.5).mul(U.energy).mul(0.55)).add(0.05);
        const on = step(s.y, lev).mul(step(0.18, fract(s.x.mul(18)))).mul(step(0.25, fract(s.y.mul(14))));
        show(0, mix(ink, vec3(1, 0.25, 0.3), smoothstep(0.55, 0.95, s.y)).mul(on.mul(0.9).add(grid)));
      }
      { // the trace
        const y = sin(s.x.mul(19).sub(t.mul(6))).mul(U.energy.mul(0.16).add(0.03)).add(sin(s.x.mul(47).add(t.mul(9))).mul(U.hat).mul(0.1)).add(exp(s.x.sub(0.5).mul(9).pow(2).negate()).mul(U.kick).mul(0.3)), d = abs(s.y.sub(0.66).sub(y));
        show(1, ink.mul(exp(d.mul(-60)).mul(1.4).add(exp(d.mul(-9)).mul(0.16)).add(grid)));
      }
      { // the scanner
        const v = s.sub(0.5).mul(vec2(W - 0.07, H - 0.1)), r = length(v).mul(7.4), a = fract(atan(v.y, v.x).div(6.28318).sub(t.mul(-0.25))), cell = floor(v.mul(38)), blip = step(0.965, hash(cell.x.add(cell.y.mul(37)).add(floor(t.mul(0.25)).mul(3)))).mul(step(r, 1));
        show(2, ink.mul(smoothstep(0.05, 0.0, abs(fract(r.mul(3)).sub(0.5)).oneMinus().sub(0.5)).mul(step(r, 1.02)).mul(0.3).add(pow(a, 7).mul(step(r, 1)).mul(0.45)).add(blip.mul(pow(a, 2)).mul(1.4))));
      }
      { // rows of keys
        const k = floor(s.mul(vec2(9, 4))), f = abs(fract(s.mul(vec2(9, 4))).sub(0.5)), kh = hash(k.x.add(k.y.mul(41)).add(c.mul(7))), lit = step(0.55, hash(kh.mul(91).add(floor(t.mul(kh.mul(1.5).add(0.5)))))), key = smoothstep(0.4, 0.34, max(f.x, f.y));
        show(3, mix(ink, pow(palette(kh.add(U.hue)), vec3(1.6)), 0.5).mul(key).mul(lit.mul(U.hat.mul(0.9).add(0.45)).add(0.05)));
      }
    }
    // A strip of light along the lip, breathing on the kick.
    out.addAssign(vec3(0.3, 0.8, 1).mul(smoothstep(0.004, 0.001, abs(p.y.sub(H + 0.022)))).mul(U.kick.mul(0.8).add(0.35)));
    return out.mul(1.25);
  })();
  return m;
}

export function buildCockpit(pack: Pack): THREE.Group {
  const eye = pack.rig.eyeHeight, L = 20, R = 2.7, y0 = eye - 0.3, z0 = 0.75, under = 0.52; // (`under`: how far the glass wraps below the horizontal, radians)
  const g = new THREE.Group();
  const pane = (geo: THREE.BufferGeometry) => { const m = new THREE.Mesh(geo, makeCanopyMaterial()); m.renderOrder = 10; g.add(m); };
  pane(new THREE.CylinderGeometry(R, R, L, 64, 1, true, Math.PI - under, Math.PI + 2 * under).rotateZ(-Math.PI / 2).translate(0, y0, z0));
  const metal = (c: THREE.ColorRepresentation, rough: number, glow = 0.012) => new THREE.MeshStandardMaterial({ color: c, roughness: rough, metalness: 0.75, emissive: new THREE.Color(c).multiplyScalar(glow) });
  const frame = metal(new THREE.Color(pack.window.frame).multiplyScalar(0.42), 0.5), hull = metal(pack.window.wall, 0.6), brass = metal(0xc99a3e, 0.3);
  const parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const add = (geo: THREE.BufferGeometry, m: THREE.Material) => { if (!parts.has(m)) parts.set(m, []); parts.get(m)!.push(geo.index ? geo.toNonIndexed() : geo); };
  // Ribs every few metres, none straight ahead: a flanged beam with bolts along it.
  for (let k = -3; k < 3; k++) {
    const x = (k + 0.5) * 3.4, arc = Math.PI + 2 * under, rib = (r: number, w: number, d: number, m: THREE.Material, dx = 0) => {
      const s = new THREE.Shape(); s.absarc(0, 0, r + d, -under, Math.PI + under, false); s.absarc(0, 0, r, Math.PI + under, -under, true);
      add(new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false, curveSegments: 48 }).translate(0, 0, -w / 2).rotateY(Math.PI / 2).translate(x + dx, y0, z0), m);
    };
    rib(R - 0.02, 0.085, 0.02, frame); rib(R - 0.075, 0.018, 0.06, frame);
    for (let i = 0; i < 40; i++) for (const dx of [-0.028, 0.028]) { const a = -under + arc * (i + 0.5) / 40; add(new THREE.CylinderGeometry(0.007, 0.007, 0.008, 6).translate(0, -(R - 0.024), 0).rotateX(a + Math.PI / 2).translate(x + dx, y0, z0), brass); }
  }
  // Two slim stringers run fore and aft, high up.
  for (const a of [0.95, Math.PI - 0.95]) add(new THREE.BoxGeometry(L, 0.03, 0.05).rotateX(-a + Math.PI / 2).translate(0, y0 + Math.sin(a) * R, z0 + Math.cos(a) * R), frame);
  const sillY = y0 - Math.sin(under) * R, sillZ = Math.cos(under) * R, floorY = eye - 1.5;
  add(new THREE.BoxGeometry(L, 0.06, 2 * sillZ).translate(0, floorY, z0), hull);
  // Each end is a round window of the same glass in a slim frame.
  for (const sx of [-1, 1]) {
    pane(new THREE.CircleGeometry(R, 64).rotateY(Math.PI / 2).translate(sx * L / 2, y0, z0));
    add(new THREE.TorusGeometry(R, 0.05, 8, 64).rotateY(Math.PI / 2).translate(sx * L / 2, y0, z0), frame);
    add(new THREE.TorusGeometry(R * 0.55, 0.025, 6, 48).rotateY(Math.PI / 2).translate(sx * L / 2, y0, z0), frame);
  }
  // The desks: a sloping face of instruments, a padded lip at the near edge, a cowl at the far one.
  const desk = deskMaterial(), slope = 0.78, D = 0.38;
  for (const sz of [-1, 1]) {
    const near = z0 + sz * 1.9, y = eye - 0.86, dz = Math.cos(slope) * D, dy = Math.sin(slope) * D;
    const face = new THREE.PlaneGeometry(L - 0.4, D), at = face.getAttribute('uv');
    for (let i = 0; i < at.count; i++) at.setXY(i, at.getX(i) * (L - 0.4), at.getY(i) * D);
    face.rotateX(slope - Math.PI / 2); // (leaning back: near edge low, far edge high)
    if (sz > 0) face.rotateY(Math.PI);
    const mesh = new THREE.Mesh(face.translate(0, y + dy / 2, near + sz * dz / 2), desk);
    g.add(mesh);
    add(new THREE.CylinderGeometry(0.032, 0.032, L - 0.4, 14).rotateZ(Math.PI / 2).translate(0, y - 0.012, near - sz * 0.012), hull);
    add(new THREE.BoxGeometry(L - 0.4, 0.035, 0.07).translate(0, y + dy + 0.006, near + sz * (dz + 0.03)), frame);
    add(new THREE.BoxGeometry(L - 0.4, 0.05, 0.36).rotateX(sz * 0.35).translate(0, y + dy - 0.1, near + sz * (dz + 0.2)), hull);
    add(new THREE.BoxGeometry(L - 0.4, y - floorY, 0.05).translate(0, (y + floorY) / 2, near + sz * 0.06), hull);
    // Throttles and a grab rail between the instruments.
    for (let k = -7; k <= 7; k++) { const x = k * 1.24 + 0.31; add(new THREE.CylinderGeometry(0.006, 0.006, 0.09, 6).rotateX(sz * -0.5).translate(x, y + dy + 0.05, near + sz * (dz + 0.0)), brass); add(new THREE.SphereGeometry(0.014, 10, 8).translate(x, y + dy + 0.095, near + sz * (dz - 0.02)), brass); }
  }
  for (const [m, gs] of parts) g.add(new THREE.Mesh(mergeGeometries(gs.map(q => { q.deleteAttribute('uv'); return q; }), false)!, m));
  return g;
}
