// @ts-nocheck -- TSL node typings are too strict for swizzles and number arguments.
// Branch lines: the extra tracks beside the train's own. The line already exists (a train passes on
// the next track in the breakdown); these make it a railway. The countryside keeps just the one
// neighbouring track; towns get a branch more, industrial yards two, and one runs on the far side.
// A branch peels off its neighbour where the scenery changes (on a section change) and runs back into
// it before the next change; each section nudges the lines across a little, and when someone sings
// (envelopes.voice) the branches weave. Instanced segments laid each frame around the train, like the
// ghost train's coaster track.

import * as THREE from 'three/webgpu';
import { positionWorld, normalWorld, vec3, float, mix, step, smoothstep, mx_noise_float, hash, floor, fwidth, length, clamp, bumpMap, positionLocal, positionGeometry, normalGeometry, abs } from 'three/tsl';
import { nearCell } from './noise';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { sampleEnvelope, sectionAt, type Score } from '../score/types';
import type { CameraRig } from './rig';

interface Lane {
  /** Resting distance from our track (negative: the main window's side). */
  z: number;
  /** The track it branches from, and joins again. */
  from: number;
  /** Scenery themes it runs through. */
  themes: string[];
  /** The line right beside ours: always there, always straight. */
  main?: boolean;
}

const LANES: Lane[] = [
  { z: -4.3, from: -4.3, themes: [], main: true },
  { z: -10.2, from: -4.3, themes: ['town', 'industrial'] },
  { z: -13.2, from: -10.2, themes: ['industrial'] },
  { z: 4.6, from: 0, themes: ['town', 'industrial'] },
];

/** Segment length (m), how far the lines are laid behind and ahead of the train, and the peel-off length. */
const SEG = 1.3, BEHIND = 90, AHEAD = 240, PEEL = 60;
const GAUGE = 0.72;

export class BranchLines {
  readonly group = new THREE.Group();
  score: Score | null = null;
  private rails: THREE.InstancedMesh;
  private ties: THREE.InstancedMesh;
  private bed: THREE.InstancedMesh;
  private readonly n = Math.ceil((BEHIND + AHEAD) / SEG);
  private readonly margin = Math.ceil(PEEL / SEG);

  constructor(private themeForX: (x: number) => string) {
    const per = this.n * LANES.length;
    this.rails = new THREE.InstancedMesh(railGeometry(SEG + 0.03), makeRailMaterial(), 2 * per);
    this.ties = new THREE.InstancedMesh(sleepers(), makeSleeperMaterial(), per);
    this.bed = new THREE.InstancedMesh(bedGeometry(SEG + 0.04), makeBallastMaterial(), per);
    for (const m of [this.bed, this.ties, this.rails]) { m.frustumCulled = false; m.receiveShadow = true; m.count = 0; this.group.add(m); }
  }

  /** How far a lane sits from its resting line in this section: sections nudge the yard about. */
  private shiftAt(t: number, x: number, rig: CameraRig, lane: number): number {
    const sc = this.score;
    if (!sc?.sections.length) return 0;
    const { section, index } = sectionAt(sc, t);
    if (!section) return 0;
    const shift = (i: number) => {
      const s = sc.sections[i];
      const h = Math.sin(((s.group ?? i) + 1) * 12.9898 + lane * 78.233) * 43758.5453;
      return (Math.round((h - Math.floor(h)) * 2) - 1) * 1.1; // -1.1, 0 or 1.1 m
    };
    const now = shift(index), before = index > 0 ? shift(index - 1) : now;
    const k = Math.min(1, Math.max(0, (x - rig.travel(section.t)) / PEEL));
    return before + (now - before) * k * k * (3 - 2 * k);
  }

  /** The weave: someone singing (or the lead line, if the voice curve is missing) bends the branches. */
  private weaveAt(t: number, x: number, lane: number): number {
    const env = this.score?.envelopes;
    if (!env) return 0;
    const v = env.voice
      ? (sampleEnvelope(env.voice, t - 0.6) + sampleEnvelope(env.voice, t) + sampleEnvelope(env.voice, t + 0.6)) / 3
      : 0.4 * Math.max(0, sampleEnvelope(env.contour, t) - 0.3);
    return 1.4 * Math.min(1, v) * Math.sin(x * (Math.PI * 2 / 90) + lane * 2.1);
  }

  /** Do any of the branches run here (as well as the line beside ours)? */
  runsAt(x: number) { const th = this.themeForX(x); return LANES.some(l => !l.main && l.z < 0 && l.themes.includes(th)); }

  private laid = '';
  update(trainX: number, rig: CameraRig) {
    // Laid afresh only every few metres, or when the analysis has more to say about what is ahead.
    const n = this.n, mg = this.margin, k0 = Math.floor((trainX - BEHIND) / SEG / 8) * 8 - mg, total = n + 2 * mg;
    const now = `${k0} ${this.score?.track.hash} ${this.score?.frontierSec} ${this.score?.sections.length}`;
    if (now === this.laid) return;
    this.laid = now;
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
    const on = new Float32Array(total), up = new Float32Array(total), dn = new Float32Array(total);
    const ts = new Float32Array(total);
    for (let i = 0; i < total; i++) ts[i] = rig.timeAtTravel((k0 + i) * SEG);
    const themes = Array.from({ length: total }, (_, i) => this.themeForX((k0 + i) * SEG));
    let nr = 0, nt = 0;
    const zs = new Float32Array(n + 1);
    LANES.forEach((lane, li) => {
      for (let i = 0; i < total; i++) on[i] = lane.main || lane.themes.includes(themes[i]) ? 1 : 0;
      // Peel off after the change, run back in before the next one (stable in the world, not the screen).
      for (let i = 0; i < total; i++) up[i] = on[i] ? Math.min(1, (i ? up[i - 1] : 1) + SEG / PEEL) : 0;
      for (let i = total - 1; i >= 0; i--) dn[i] = on[i] ? Math.min(1, (i < total - 1 ? dn[i + 1] : 1) + SEG / PEEL) : 0;
      for (let j = 0; j <= n; j++) {
        const i = Math.min(total - 1, j + mg), x = (k0 + i) * SEG, t = ts[i];
        const pres = Math.min(up[i], dn[i]), e = pres * pres * (3 - 2 * pres);
        // (The outer yard line moves half as much: the near houses start not far beyond it.)
        const z = lane.main ? lane.z : lane.z + (li === 2 ? 0.5 : 1) * (this.shiftAt(t, x, rig, li) + this.weaveAt(t, x, li));
        zs[j] = pres > 0 ? lane.from + (z - lane.from) * e : NaN;
      }
      for (let j = 0; j < n; j++) {
        const z0 = zs[j], z1 = zs[j + 1];
        if (Number.isNaN(z0) || Number.isNaN(z1)) continue;
        const xa = (k0 + j + mg) * SEG, ang = Math.atan2(z1 - z0, SEG), c = Math.cos(ang);
        q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, -ang);
        const zm = (z0 + z1) / 2, xm = xa + SEG / 2;
        this.bed.setMatrixAt(nt, m4.compose(p.set(xm, li * 0.004, zm), q, one));
        this.ties.setMatrixAt(nt++, m4.compose(p.set(xm, 0.26, zm), q, one));
        for (const g of [-GAUGE, GAUGE]) this.rails.setMatrixAt(nr++, m4.compose(p.set(xm - g * Math.sin(ang), 0.32, zm + g * c), q, one.set(1 / c, 1, 1)));
        one.set(1, 1, 1);
      }
    });
    this.rails.count = nr; this.ties.count = this.bed.count = nt;
    for (const m of [this.bed, this.ties, this.rails]) m.instanceMatrix.needsUpdate = true;
  }
}

// ------------------------------------------------------------------ rails, sleepers, stones
const fades = (p: any, cell: number) => clamp(float(1).sub(length(fwidth(p)).div(cell).mul(1.4)), 0, 1);

/** A flat-bottomed rail: polished only where the wheels run; the rest is rust. */
function railGeometry(len: number) {
  const s = new THREE.Shape([[-0.075, 0], [0.075, 0], [0.075, 0.018], [0.014, 0.035], [0.014, 0.115], [0.036, 0.13], [0.036, 0.158], [-0.036, 0.158], [-0.036, 0.13], [-0.014, 0.115], [-0.014, 0.035], [-0.075, 0.018]].map(([x, y]) => new THREE.Vector2(x, y)));
  return new THREE.ExtrudeGeometry(s, { depth: len, bevelEnabled: false }).translate(0, 0, -len / 2).rotateY(Math.PI / 2);
}
function makeRailMaterial() {
  const m = new THREE.MeshStandardNodeMaterial();
  const top = smoothstep(0.8, 0.95, normalGeometry.y).mul(step(0.15, positionGeometry.y));
  const n = mx_noise_float(positionWorld.mul(vec3(1.3, 9, 9))).mul(0.5).add(0.5);
  m.colorNode = mix(mix(vec3(0.075, 0.035, 0.02), vec3(0.17, 0.085, 0.045), n), vec3(0.62, 0.62, 0.64), top);
  m.metalnessNode = top;
  m.roughnessNode = mix(float(0.92), float(0.2), top);
  return m;
}
/** Two concrete sleepers to a segment, half buried, with a clip each side of each rail. */
function sleepers() {
  const parts: THREE.BufferGeometry[] = [];
  for (const x of [-SEG / 4, SEG / 4]) {
    parts.push(new THREE.BoxGeometry(0.25, 0.1, 2.5).translate(x, 0.02, 0));
    for (const g of [-GAUGE, GAUGE]) for (const s of [-1, 1]) parts.push(new THREE.BoxGeometry(0.1, 0.05, 0.07).translate(x, 0.09, g + s * 0.1));
  }
  return mergeGeometries(parts, false)!;
}
function makeSleeperMaterial() {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.9 });
  const p = positionWorld, n = mx_noise_float(p.mul(5)).mul(0.5).add(0.5), each = hash(floor(p.x.div(SEG / 2)));
  const rust = smoothstep(0.35, 0.0, abs(abs(positionGeometry.z).sub(GAUGE))).mul(0.6);
  m.colorNode = mix(vec3(0.21, 0.19, 0.165).mul(each.mul(0.45).add(0.7)).mul(n.mul(0.5).add(0.75)), vec3(0.12, 0.065, 0.04), rust.mul(n));
  return m;
}
/** The ballast: a bed with sloping shoulders, its stones drawn (and lit) by the shader. */
function bedGeometry(len: number) {
  const s = new THREE.Shape([[-2.75, -0.02], [2.75, -0.02], [1.75, 0.26], [-1.75, 0.26]].map(([x, y]) => new THREE.Vector2(x, y)));
  return new THREE.ExtrudeGeometry(s, { depth: len, bevelEnabled: false }).translate(0, 0, -len / 2).rotateY(Math.PI / 2);
}
export function makeBallastMaterial() {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.95 });
  const p = positionWorld, q = p.mul(vec3(13, 13, 13));
  const near = fades(p.xz, 0.09);
  const w = nearCell(q), shade = mx_noise_float(floor(q.add(0.5)).mul(1.71)).mul(0.5).add(0.5), big = mx_noise_float(p.mul(0.6)).mul(0.5).add(0.5);
  const stone = mix(float(0.86), smoothstep(0.75, 0.15, w).mul(0.9).add(0.25).mul(shade.mul(0.8).add(0.6)), near);
  const from = abs(positionGeometry.z);
  const rust = smoothstep(0.45, 0.05, abs(from.sub(GAUGE))).mul(0.55), oil = smoothstep(0.5, 0.1, from).mul(0.35), edge = smoothstep(1.7, 2.6, from).mul(big.add(0.2));
  const base = mix(mix(vec3(0.185, 0.168, 0.148), vec3(0.15, 0.085, 0.052), rust), vec3(0.06, 0.055, 0.05), oil);
  m.colorNode = mix(base, vec3(0.07, 0.085, 0.03), edge.mul(0.7)).mul(stone).mul(big.mul(0.35).add(0.82));
  m.normalNode = bumpMap(smoothstep(0.7, 0.1, w).mul(near), 0.06);
  return m;
}
