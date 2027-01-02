// @ts-nocheck -- TSL node typings are too strict for swizzles and number arguments.
// The inside of the railway carriage: rounded windows in rubber gaskets, aluminium reveals, laminate
// walls, seats, a parcel rack. It is lit the way a carriage by day is lit: dim, with what comes in
// at the windows. Where the sun gets in is worked out exactly (is there a window between this spot and
// the sun?), so bright patches with rounded corners slide over the walls as the sun moves, and no
// shadow map is needed.

import * as THREE from 'three/webgpu';
import { Loop, If, int } from 'three/tsl';
import {
  Fn, uniform, attribute, vec2, vec3, vec4, float, mix, abs, max, min, step, smoothstep, fract, floor, length, dot, pow, hash, clamp, select, normalize,
  positionGeometry, normalGeometry, vertexColor, cameraPosition, positionWorld, mx_noise_float, viewportSharedTexture, screenUV, sin, exp,
} from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CAVE } from './tunnel';
import { AIR, airColour, sunReaching } from './sky';
import { U } from './shaders';
import { HATS, HAT_COUNT } from './weather';
import type { Pack } from '../packs/types';

/** Finishes: what each part of the carriage is made of. */
const FIN = { laminate: 0, metal: 1, rubber: 2, cloth: 3, wood: 4, lamp: 5 } as const;
/** The carriage's own lamps: off by day, on at dusk (or always, on a winter's night). */
export const LAMPS = uniform(new THREE.Color(0, 0, 0));

export interface CarriageShape { width: number; height: number; pitch: number; bottom: number; front: number; back: number; count: number; radius: number }

/** Is the window plane open at (x, y)? 1 inside a rounded window, 0 at the wall. */
const windowAt = (S: CarriageShape, x: any, y: any, soft: any) => {
  const cx = abs(fract(x.div(S.pitch).add(0.5)).sub(0.5)).mul(S.pitch);
  const inRow = step(abs(x), S.pitch * S.count / 2);
  const q = vec2(cx, abs(y.sub(S.bottom + S.height / 2))).sub(vec2(S.width / 2 - S.radius, S.height / 2 - S.radius));
  const d = length(max(q, 0)).add(min(max(q.x, q.y), 0)).sub(S.radius);
  return smoothstep(soft, soft.negate(), d).mul(inRow);
};

function makeCarriageMaterial(S: CarriageShape): THREE.MeshBasicNodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial({ fog: false });
  m.colorNode = Fn(() => {
    const P = positionGeometry, N = normalGeometry, L = AIR.sunDir;
    const fin = attribute('fin', 'float');
    const is = (k: number) => step(abs(fin.sub(k)), 0.5);
    // Which side the sun is on, and where the ray to it leaves the carriage.
    const plane = select(L.z.lessThan(0), float(-S.front), float(S.back));
    const t = plane.sub(P.z).div(select(abs(L.z).lessThan(0.02), float(0.02), L.z));
    const sunIn = windowAt(S, P.x.add(L.x.mul(t)), P.y.add(L.y.mul(t)), float(0.006).add(abs(t).mul(0.006)))
      .mul(step(0.0, t)).mul(max(dot(N, L), 0)).mul(sunReaching(vec3(cameraPosition.x, 0, 0)));
    // Daylight from the windows: more on what faces them and is near them.
    const mid = S.bottom + S.height / 2;
    const toMain = pow(max(N.z.negate().mul(0.6).add(0.4), 0), 1.5).div(float(1).add(P.z.add(S.front).mul(1.1)));
    const toFar = pow(max(N.z.mul(0.6).add(0.4), 0), 1.5).div(float(1).add(float(S.back).sub(P.z).mul(1.1)));
    const high = exp(abs(P.y.sub(mid)).mul(-0.55));
    const up = N.y.mul(0.15).add(0.85);
    // Close to a window's edge the wall catches light from it; corners of the room go dark.
    const day = toMain.add(toFar).mul(high).mul(up);
    const base = vertexColor().rgb;
    const speck = hash(floor(P.xy.mul(420)).dot(vec2(1, 517)).add(floor(P.z.mul(420)).mul(31))).sub(0.5);
    const weave = sin(P.x.mul(520)).mul(sin(P.y.mul(520))).mul(0.5).add(0.5);
    const blot = mx_noise_float(P.mul(2.2)).mul(0.5).add(0.5);
    const brushed = mx_noise_float(P.mul(vec3(3, 260, 260))).mul(0.5).add(0.5);
    const seam = smoothstep(0.004, 0.0015, abs(fract(P.x.div(S.pitch)).sub(0.5)).mul(S.pitch)).mul(is(FIN.laminate));
    const finish = float(1).add(speck.mul(0.14).mul(is(FIN.laminate))).sub(blot.mul(0.1)).add(weave.sub(0.5).mul(0.35).mul(is(FIN.cloth))).add(brushed.sub(0.5).mul(0.22).mul(is(FIN.metal))).sub(seam.mul(0.55));
    const alb = base.mul(finish);
    const sky = airColour(vec3(0, 0, N.z.sign().add(0.001))).mul(2.6);
    const out = CAVE.mul(-0.95).add(1);
    let c: any = alb.mul(sky.mul(out).mul(day.mul(0.34).add(0.018)).add(AIR.sun.mul(sunIn).mul(out).mul(0.32)).add(LAMPS.mul(N.y.mul(-0.25).add(0.75))));
    // A sheen off the metal and the laminate, from the window opposite.
    const V = normalize(cameraPosition.sub(positionWorld));
    const fres = pow(float(1).sub(max(dot(V, N), 0)), 4.0);
    c = c.add(sky.mul(fres).mul(is(FIN.metal).mul(0.35).add(is(FIN.laminate).mul(0.1)).add(is(FIN.rubber).mul(0.05))));
    return c.add(LAMPS.mul(is(FIN.lamp)).mul(5));
  })();
  return m;
}

/** The panes: a faint picture of the carriage, smears that show against the light. Adds light only. */
function makePaneMaterial(S: CarriageShape): THREE.MeshBasicNodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending });
  m.colorNode = Fn(() => {
    const P = positionGeometry;
    const v = normalize(positionWorld.sub(cameraPosition)).toVar();
    // Follow the reflection back across the carriage to the windows on the other side.
    const across = float(S.back + S.front).div(max(abs(v.z), 0.05));
    const image = (dx: number) => {
      const x = P.x.add(dx).add(v.x.mul(across)), y = P.y.add(v.y.mul(across));
      const open = windowAt(S, x, y, float(0.02));
      const seat = smoothstep(0.02, 0, length(vec2(abs(fract(x.div(S.pitch)).sub(0.5)).mul(S.pitch).sub(0.42), max(y.sub(S.bottom + 0.22), 0))).sub(0.2));
      return open.mul(float(1).sub(seat.mul(0.6)));
    };
    const F = float(0.014).add(pow(float(1).sub(abs(v.z)), 5.0).mul(0.5));
    const other = airColour(vec3(v.x, 0, v.z.negate()));
    const mirror = other.mul(image(0).add(image(0.012).mul(0.5))).mul(0.55).add(LAMPS.mul(0.6));
    // Dirt: wiped arcs and dust, hardly there until you look towards the sun.
    const w = P.xy.sub(vec2(floor(P.x.div(S.pitch).add(0.5)).mul(S.pitch), S.bottom));
    const arc = length(w.sub(vec2(0.25, -0.7)));
    const wipe = mx_noise_float(vec3(arc.mul(14), w.x.mul(0.8), 3)).mul(0.5).add(0.5);
    // (The glass is an arm's length away and out of focus: a veil with faint wide arcs in it. Anything sharper
    // looks like dirt on the houses.)
    const dust = float(0.5);
    const low = exp(w.y.max(0).mul(-9)).add(exp(float(S.width / 2).sub(abs(w.x)).max(0).mul(-14)).mul(0.6));
    const dirt = wipe.mul(0.12).add(dust.mul(0.85)).add(low.mul(dust.add(0.3)).mul(1.4));
    const mu = max(dot(v, AIR.sunDir), 0);
    const flare = AIR.sun.mul(pow(mu, 12.0).mul(0.07).add(pow(mu, 4.0).mul(0.003)).add(0.0022)).mul(dirt);
    return mirror.mul(F).add(flare);
  })();
  return m;
}

/** Rain on the glass: beads that sit, and runners that let go and streak back. */
function makeRainMaterial(S: CarriageShape): THREE.MeshBasicNodeMaterial {
  // (The drops write their depth, so the motion blur knows they travel with the camera and stay sharp.)
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: true, alphaTest: 0.3, fog: false });
  const all = Fn(() => {
    const w = positionGeometry.xy;
    const off = vec2(0).toVar(), wet = float(0).toVar(), rim = float(0).toVar();
    // Beads in three sizes: one to a cell, each a little lens with its own place and size.
    [[16, 0.5, 0, 0.05], [34, 0.45, 7, 0.024], [70, 0.35, 19, 0.01]].forEach(([k, full, s, bend]) => { // (a small lens bends less)
      const c = floor(w.mul(k)), f = fract(w.mul(k)).sub(0.5);
      const h = hash(c.x.add(c.y.mul(131)).add(s)), h2 = hash(c.x.mul(17).add(c.y.mul(57)).add(s + 3)), h3 = hash(c.x.mul(5).add(c.y.mul(91)).add(s + 9));
      const r = h3.mul(0.2).add(0.12).mul(step(h, full)).mul(U.rain.mul(1.4).sub(h3.mul(0.4)).clamp(0, 1));
      const q = f.sub(vec2(h2.sub(0.5), h.mul(3).fract().sub(0.5)).mul(0.44)).mul(vec2(1, 0.88)).div(max(r, 0.001));
      const d = length(q.add(vec2(sin(q.y.mul(3).add(h.mul(40))), sin(q.x.mul(4).add(h2.mul(40)))).mul(0.09)));
      const a = smoothstep(1.0, 0.86, d).mul(step(0.01, r));
      off.assign(mix(off, q.negate().mul(bend).mul(float(1).sub(d.mul(d)).max(0).sqrt().mul(0.6).add(0.4)), a));
      rim.assign(mix(rim, smoothstep(0.55, 0.95, d).mul(q.y.mul(0.5).add(0.35)), a));
      wet.assign(max(wet, a));
    });
    // Runners: the wind of the train pulls them back, their weight pulls them down.
    const slope = float(1.1).div(max(U.speed.mul(0.16), 1.2));
    for (let i = 0; i < 2; i++) {
      const lane = w.y.add(w.x.mul(slope)).mul(i ? 9 : 5).add(i * 0.37);
      const id = floor(lane), h = hash(id.add(i * 41));
      const x = w.x.add(U.showTime.mul(h.mul(0.5).add(0.35)).mul(clamp(U.speed.div(20), 0.15, 1.2))).mul(0.55).add(h.mul(9));
      const run = fract(x), wob = mx_noise_float(vec3(w.x.mul(6), id, i)).mul(0.16);
      const y = fract(lane).sub(0.5).add(wob).div(i ? 9 : 5);
      const head = smoothstep(0.0055, 0.0035, length(vec2(run.sub(0.06).div(0.55).mul(0.75), y)));
      const tail = smoothstep(0.0032, 0.001, abs(y)).mul(smoothstep(0.55, 0.06, run)).mul(step(0.06, run)).mul(step(0.35, mx_noise_float(vec3(w.x.mul(70), id, 5)).add(run.oneMinus()).sub(0.1)));
      const a = max(head, tail.mul(0.85)).mul(step(h, U.rain.mul(0.75)));
      off.assign(mix(off, vec2(run.sub(0.06).mul(-0.2), y.mul(-7)).mul(0.6).clamp(-0.05, 0.05), a));
      rim.assign(mix(rim, y.mul(90).clamp(-0.2, 0.6), a));
      wet.assign(max(wet, a));
    }
    // The hi-hats' own drops: each lands on its beat with a little ring, sits a moment, then lets go.
    Loop({ start: int(0), end: int(HAT_COUNT) }, ({ i }) => {
      const D = HATS.element(i), age = U.showTime.sub(D.z), go = age.sub(1.1).max(0), at = D.xy.sub(vec2(go.mul(go).mul(0.5), go.mul(go).mul(0.5).mul(slope)));
      If(age.greaterThan(0).and(age.lessThan(3)), () => {
        const q = w.sub(at).div(D.w), d = length(q.add(mx_noise_float(q.mul(1.3).add(D.z)).mul(0.14)));
        const a = smoothstep(1.0, 0.86, d).mul(smoothstep(0, 0.03, age)).mul(smoothstep(3, 2.6, age));
        off.assign(mix(off, q.negate().mul(0.05).mul(float(1).sub(d.mul(d)).max(0).sqrt().mul(0.6).add(0.4)), a));
        rim.assign(mix(rim, smoothstep(0.55, 0.95, d).mul(q.y.mul(0.5).add(0.35)), a));
        const ring = smoothstep(0.35, 0.0, abs(length(q).sub(age.mul(16).add(1)))).mul(smoothstep(0.17, 0.05, age)).mul(step(0, age));
        rim.assign(mix(rim, -1.2, ring)); wet.assign(max(wet, max(a, ring.mul(0.8))));
      });
    });
    // (Next to the frame a drop bends the view less, or it would show the black rubber.)
    off.mulAssign(windowAt(S, w.x, w.y, float(0.09)).mul(2).sub(1).max(0));
    const behind = viewportSharedTexture(screenUV.add(vec2(off.x, off.y.negate()))).rgb;
    return vec4(behind.mul(float(0.94).sub(rim.max(0).mul(0.45))).add(airColour(vec3(0, 0, -1)).mul(rim.negate().max(0).mul(0.5).add(0.02))), wet);
  })();
  m.colorNode = all.rgb;
  m.opacityNode = all.a.mul(step(positionWorld.z, cameraPosition.z)); // (the other window has no weather)
  return m;
}

const roundRect = (p: THREE.Path, x: number, y: number, w: number, h: number, r: number) => {
  p.moveTo(x + r, y); p.lineTo(x + w - r, y); p.absarc(x + w - r, y + r, r, -Math.PI / 2, 0, false);
  p.lineTo(x + w, y + h - r); p.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2, false);
  p.lineTo(x + r, y + h); p.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI, false);
  p.lineTo(x, y + r); p.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5, false);
  return p;
};

export interface Carriage { group: THREE.Group; rain: THREE.Mesh }

export function buildCarriage(pack: Pack): Carriage {
  const W = pack.window, eye = pack.rig.eyeHeight;
  const S: CarriageShape = { width: W.width, height: W.height, pitch: W.width + W.pillar, bottom: eye + W.bottom, front: W.distance, back: W.back ?? 2.5, count: W.count ?? 7, radius: 0.1 };
  const BACK = S.back, solo = BACK < 1.5;
  const floorY = eye - 1.45, ceilY = eye + (W.roof ?? 1.05), top = S.bottom + S.height, half = S.count * S.pitch / 2 + (solo ? 0.25 : 0.6);
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, colour: THREE.ColorRepresentation, fin: number) => {
    const q = g.index ? g.toNonIndexed() : g;
    q.deleteAttribute('uv');
    const n = q.getAttribute('position').count, c = new THREE.Color(colour), a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.toArray(a, i * 3);
    q.setAttribute('color', new THREE.BufferAttribute(a, 3));
    q.setAttribute('fin', new THREE.BufferAttribute(new Float32Array(n).fill(fin), 1));
    parts.push(q);
  };
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, c: THREE.ColorRepresentation, fin: number) => add(new THREE.BoxGeometry(w, h, d).translate(x, y, z), c, fin);
  const rubber = '#1b1b1c', alu = '#a9adb0', seat = W.seat ?? '#4a5560';
  const wall = new THREE.Color(W.wall).multiplyScalar(0.62), trim = new THREE.Color(W.frame).multiplyScalar(0.75), dark = '#4a453e';

  for (const side of [-1, 1]) {
    const zc = side < 0 ? -S.front : BACK, inn = -side; // `inn`: which way is into the carriage
    // The wall, with a rounded hole for each window.
    const shape = new THREE.Shape();
    shape.moveTo(-half, floorY); shape.lineTo(half, floorY); shape.lineTo(half, ceilY); shape.lineTo(-half, ceilY); shape.lineTo(-half, floorY);
    const xs = Array.from({ length: S.count }, (_, k) => (k - (S.count - 1) / 2) * S.pitch - S.width / 2);
    for (const x of xs) shape.holes.push(roundRect(new THREE.Path(), x, S.bottom, S.width, S.height, S.radius));
    const put = (g: THREE.BufferGeometry, z: number) => g.translate(0, 0, z);
    add(put(new THREE.ExtrudeGeometry(shape, { depth: 0.07, bevelEnabled: false, curveSegments: 6 }), inn > 0 ? zc - 0.03 : zc - 0.04), wall, FIN.laminate);
    const ring = (grow: number, inset: number, depth: number, z: number, c: THREE.ColorRepresentation, fin: number) => {
      for (const x of xs) {
        const r = roundRect(new THREE.Shape(), x - grow, S.bottom - grow, S.width + 2 * grow, S.height + 2 * grow, S.radius + grow);
        r.holes.push(roundRect(new THREE.Path(), x + inset, S.bottom + inset, S.width - 2 * inset, S.height - 2 * inset, S.radius - inset));
        add(put(new THREE.ExtrudeGeometry(r, { depth, bevelEnabled: fin === FIN.metal, bevelSize: 0.009, bevelThickness: 0.007, bevelSegments: 2, curveSegments: 6 }), z), c, fin);
      }
    };
    // Aluminium surround on the wall's face, rubber gasket holding the glass.
    ring(0.03, 0.004, 0.012, inn > 0 ? zc + 0.038 : zc - 0.05, trim, FIN.metal);
    ring(0, 0.02, 0.018, zc - 0.009, rubber, FIN.rubber);
    // Sill, dado rail, blind box over the windows, and the parcel rack with its lamps.
    box(half * 2, 0.022, 0.075, 0, S.bottom - 0.05, zc + inn * 0.07, alu, FIN.metal);
    box(half * 2, 0.05, 0.02, 0, S.bottom - 0.42, zc + inn * 0.045, dark, FIN.laminate);
    box(half * 2, 0.06, 0.05, 0, top + 0.075, zc + inn * 0.06, trim, FIN.metal);
    if (solo) { box(half * 1.5, 0.012, 0.05, 0, ceilY - 0.032, zc + inn * 0.16, '#ffffff', FIN.lamp); continue; }
    box(half * 2, 0.02, 0.34, 0, ceilY - 0.2, zc + inn * 0.22, trim, FIN.metal);
    box(half * 2, 0.03, 0.03, 0, ceilY - 0.17, zc + inn * 0.4, alu, FIN.metal);
    box(half * 2, 0.012, 0.07, 0, ceilY - 0.217, zc + inn * 0.25, '#ffffff', FIN.lamp);
    // Seats in facing pairs, backs to the pillars, clear of the view from your own.
    for (let k = 0; k <= S.count; k++) {
      const x = (k - S.count / 2) * S.pitch;
      const back = new THREE.CapsuleGeometry(0.075, 0.86, 3, 8).scale(1, 1, 3.2).translate(x, floorY + 0.78, side < 0 ? -0.62 : BACK - 0.62);
      add(back, seat, FIN.cloth);
      box(0.17, 0.2, 0.36, x, eye - 0.13, side < 0 ? -0.62 : BACK - 0.62, '#d8d2c4', FIN.cloth);
      for (const s of [-1, 1]) box(0.46, 0.13, 0.5, x + s * 0.32, floorY + 0.42, side < 0 ? -0.62 : BACK - 0.62, seat, FIN.cloth);
    }
  }
  const depth = BACK + S.front + 0.1, mid = (BACK - S.front) / 2;
  box(half * 2, 0.05, depth, 0, floorY, mid, dark, FIN.laminate);
  box(half * 2, 0.05, depth, 0, ceilY, mid, wall, FIN.laminate);
  for (const sx of [-1, 1]) box(0.1, ceilY - floorY, depth, sx * half, (ceilY + floorY) / 2, mid, wall, FIN.laminate);
  if (solo) {
    // A carriage for one: a stool to turn round on, a wooden ledge under each window, a door drawn on each end.
    add(new THREE.CylinderGeometry(0.19, 0.17, 0.09, 28).translate(0, eye - 0.8, 0), seat, FIN.cloth);
    add(new THREE.CylinderGeometry(0.035, 0.05, eye - 0.84 - floorY, 14).translate(0, (eye - 0.84 + floorY) / 2, 0), alu, FIN.metal);
    add(new THREE.CylinderGeometry(0.17, 0.19, 0.03, 28).translate(0, floorY + 0.04, 0), alu, FIN.metal);
    for (const z of [-S.front + 0.1, BACK - 0.1]) box(S.width * 0.8, 0.025, 0.13, 0, S.bottom - 0.1, z, '#7a5a3a', FIN.wood);
    for (const sx of [-1, 1]) {
      const x = sx * (half - 0.055), w = (BACK + S.front) * 0.62, h = ceilY - floorY - 0.24, y = floorY + h / 2 + 0.03;
      box(0.012, h, w, x, y, mid, trim, FIN.laminate); box(0.02, h * 0.36, w * 0.66, x, y + h * 0.24, mid, wall, FIN.laminate); box(0.02, h * 0.3, w * 0.66, x, y - h * 0.24, mid, wall, FIN.laminate);
      box(0.05, 0.03, 0.14, x - sx * 0.03, y, mid + w * 0.36, alu, FIN.metal);
    }
  } else box(0.72, 0.03, 0.42, 0, S.bottom - 0.27, -S.front + 0.25, '#7a5a3a', FIN.wood);
  const merged = mergeGeometries(parts.map(p => { for (const k of Object.keys(p.attributes)) if (!['position', 'normal', 'color', 'fin'].includes(k)) p.deleteAttribute(k); return p; }), false)!;

  const group = new THREE.Group();
  const inside = new THREE.Mesh(merged, makeCarriageMaterial(S));
  const panes: THREE.BufferGeometry[] = [];
  for (let k = 0; k < S.count; k++) for (const z of pack.rig.lookYaw ? [-S.front, BACK] : [-S.front]) {
    const g = new THREE.PlaneGeometry(S.width - 0.02, S.height - 0.02);
    if (z > 0) g.rotateY(Math.PI);
    panes.push(g.translate((k - (S.count - 1) / 2) * S.pitch, S.bottom + S.height / 2, z));
  }
  const glass = mergeGeometries(panes, false)!;
  const pane = new THREE.Mesh(glass, makePaneMaterial(S));
  pane.renderOrder = 10;
  // (Its own mesh, shown only when wet: looking through the drops means copying the whole picture.)
  const rain = new THREE.Mesh(glass, makeRainMaterial(S));
  rain.renderOrder = 9;
  rain.visible = false;
  for (const m of [inside, pane, rain]) { m.frustumCulled = false; group.add(m); }
  return { group, rain };
}
