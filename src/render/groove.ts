// @ts-nocheck -- TSL node typings are too strict for swizzles and number arguments.
// The Needle: you ride the stylus of a record player, down in the groove, and the groove is the song.
//
//   the groove      a real groove swings from side to side with the music, so this one does: it steers with the
//                   bass line, its left wall ripples with the tune and its right wall with the bass. It is narrow
//                   and deep in a build, and opens into a valley exactly where the needle meets the drop.
//   kick            a ridge pressed right across it, a speed bump you can see coming
//   snare           a crack in both walls, and a fan of vinyl chips as the needle strikes it
//   hat             a spark of static between the needle and the wall
//   melody          a bright line engraved on the left wall, as high as the note, dim ahead and lit as it is played
//   bass            the same on the right wall, broad and amber
//   sections        a new pressing: black, blue, oxblood, smoke in the breakdown, gold for the last chorus
//   next door       a record turns once in 1.8 s, so the groove to the right IS the song 1.8 s from now, and the one
//                   to the left 1.8 s ago. Nothing is faked: it is the same shape, read at another time.
//
// "Now" is the needle. Nothing in the scene travels: the rider sits at the origin, and a rolling strip of the song
// (a small texture) slides through a fixed mesh, so the drawing costs the same however busy the music is.

import * as THREE from 'three/webgpu';
import {
  Fn, uniform, attribute, positionGeometry, positionWorld, normalWorld, cameraPosition, varying, texture, vec2, vec3, vec4, float, mix, max, min, abs, exp, pow, dot, cross, sin, cos,
  normalize, reflect, length, smoothstep, step, sign, fract, floor, hash, fwidth, clamp, select, atan, asin, uv, sqrt,
} from 'three/tsl';
import type { Pack } from '../packs/types';
import { sampleEnvelope, sectionAt, type Score, type ScoreEvent, type Section } from '../score/types';
import type { CardInfo, ShowDriver } from './driver';
import type { GazeSource } from './spawner';
import { QUALITY, fewer } from './quality';
import { U } from './shaders';

/** Metres of groove a second. */
const V = 24;
/** The needle meets the record this far ahead of the rider. */
const NEEDLE = 12;
/** One turn of a 33 1/3 rpm record, seconds; and how far apart its grooves are, metres. */
const TURN = 1.8, PITCH = 30;
/** The strip: columns a second, and how many. */
const HZ = 48, COLS = 2048, SPAN = COLS / HZ;
const BEHIND = 15, AHEAD = 26.5;
/** The groove is a spiral: metres to the right per metre ahead, squared. The label's middle is at the radius that makes. */
const BEND = 0.0011, RADIUS = 1 / (2 * BEND);
const RUN_IN = 4;

const smooth = (x: number) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const half = THREE.DataUtils.toHalfFloat;

/** The groove at one moment: half-width, depth, and how high over the bottom you ride. */
interface Shape { w: number; d: number; up: number }
const SHAPES: Record<string, Shape> = {
  intro: { w: 6, d: 3, up: 4.6 }, verse: { w: 7.5, d: 5, up: 6.6 }, chorus: { w: 10, d: 6.5, up: 9.4 },
  breakdown: { w: 9, d: 1.1, up: 4.4 }, drop: { w: 12.5, d: 5.5, up: 10 }, outro: { w: 6, d: 2.5, up: 5 },
};
const BUILD: Shape = { w: 4.6, d: 9.5, up: 5.4 }, BLANK: Shape = { w: 5, d: 0.35, up: 4.4 };

/** Pressings: colour of the vinyl, and how metallic. */
const PRESS = {
  black: [0.012, 0.012, 0.016, 0], blue: [0.01, 0.05, 0.16, 0.15], oxblood: [0.13, 0.012, 0.018, 0.15], green: [0.01, 0.075, 0.055, 0.15],
  smoke: [0.1, 0.095, 0.11, 0.05], gold: [0.75, 0.42, 0.1, 1],
};
type Press = keyof typeof PRESS;

export class Groove implements ShowDriver {
  readonly group = new THREE.Group();
  metric = { hits: 0, total: 0, recent: [] as boolean[], byLayer: {} as Record<string, [number, number]> };
  steering = false;
  gazeSpawning = false;
  activeCount = 0;

  private data = new Uint16Array(COLS * 4 * 4);
  private tex: THREE.DataTexture;
  /** Columns [from, to) are the song; everything else is blank vinyl. */
  private from = 0; private to = 0;
  private G = { now: uniform(0), cam: uniform(new THREE.Vector3()), kick: uniform(0), lamp: uniform(1), cat: uniform(0), play: uniform(0), boom: uniform(0) };
  /** What moves with the record (everything but the room). */
  private world = new THREE.Group();
  private shell = new THREE.Group();
  private tip = new THREE.Group();
  private vinyl: THREE.Mesh;
  private chips: THREE.InstancedMesh; private chipAt = 0; private chipT: THREE.InstancedBufferAttribute; private chipV: THREE.InstancedBufferAttribute;
  private sparks: THREE.Mesh[] = [];
  private dust: THREE.InstancedMesh;
  private hair: THREE.Mesh;
  private label: THREE.Mesh;
  private notesN = -1;
  private bass: { t: number; x: number; e: ScoreEvent }[] = [];
  private lead: ScoreEvent[] = [];
  private hits: ScoreEvent[] = [];
  private hitAt = 0;
  private last = -1e9;
  private camY = 24; private camX = 0; private bump = 0;
  private lo = 48; private hi = 84;

  constructor(_pack: Pack, private score: Score, private camera: THREE.PerspectiveCamera) {
    this.tex = new THREE.DataTexture(this.data, COLS, 4, THREE.RGBAFormat, THREE.HalfFloatType);
    this.tex.wrapS = THREE.RepeatWrapping; this.tex.magFilter = this.tex.minFilter = THREE.LinearFilter;
    this.blank(0, COLS);
    this.group.add(this.room(), this.world);
    this.vinyl = this.record();
    this.world.add(this.vinyl, this.middle());
    this.headshell();
    this.world.add(this.shell, this.tip);
    this.chips = this.makeChips();
    this.dust = this.makeDust();
    this.hair = this.makeHair();
    for (let i = 0; i < 4; i++) this.sparks.push(this.makeSpark());
    this.world.add(this.chips, this.dust, this.hair, ...this.sparks);
    this.label = this.sleeve();
    this.group.add(this.label);
  }

  /** The next song on the same record player (so nothing is built twice). */
  setScore(score: Score) { this.score = score; this.reset(-RUN_IN); return this; }

  themeAt() { return 'vinyl'; }
  refreshLeads() { /* everything is read straight off the song */ }
  horizon() { return Math.max(0, this.last) + 14; }
  resync(from: number) { this.notesN = -1; this.to = Math.min(this.to, Math.floor(from * HZ)); }
  reset(s: number) { this.last = s; this.from = this.to = 0; this.notesN = -1; this.hitAt = -1; this.blank(0, COLS); this.chipT.array.fill(-99); this.chipT.needsUpdate = true; }

  // ------------------------------------------------------------------ the song, pressed into the strip
  private blank(a: number, b: number) {
    const c = [0, BLANK.w, BLANK.d, 0, 0, 0, 0.5, 0, 0, 0, 0, 0, ...PRESS.black];
    for (let i = a; i < b; i++) this.put(i, c);
  }
  private put(i: number, v: number[]) {
    const c = ((i % COLS) + COLS) % COLS;
    for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) this.data[(r * COLS + c) * 4 + k] = half(v[r * 4 + k]);
  }

  /** The notes, once per change of score. */
  private read() {
    const ev = this.score.events;
    if (ev.length === this.notesN) return;
    this.notesN = ev.length;
    const bass = ev.filter(e => e.stem === 'bass' && e.kind === 'note' && e.pitch), sorted = bass.map(e => e.pitch!).sort((a, b) => a - b), mid = sorted[sorted.length >> 1] ?? 40;
    this.bass = bass.map(e => ({ t: e.t, e, x: Math.max(-1, Math.min(1, (e.pitch! - mid) / 7)) * 2.4 }));
    this.lead = ev.filter(e => (e.stem === 'other' || e.stem === 'vocals') && e.kind === 'note' && e.pitch);
    const p = this.lead.map(e => e.pitch!).sort((a, b) => a - b);
    if (p.length > 8) { this.lo = p[Math.floor(p.length * 0.04)] - 1; this.hi = Math.max(this.lo + 12, p[Math.floor(p.length * 0.96)] + 1); }
    this.hits = ev.filter(e => e.kind === 'kick' || e.kind === 'snare' || e.kind === 'hat');
    this.hitAt = -1;
  }

  private shapeOf(sec: Section | null): Shape {
    if (!sec) return BLANK;
    const b = SHAPES[sec.label] ?? SHAPES.verse, k = 0.75 + 0.5 * sec.energy;
    return sec.label === 'breakdown' ? b : { w: b.w * lerp(1, k, 0.5), d: b.d * k, up: b.up * lerp(1, k, 0.4) };
  }
  /** The groove at show time t. New sections cut in across a third of a second, centred on their first beat. */
  private shape(t: number): Shape {
    const D = this.score.track.durationSec || 1e9;
    const { section, index } = sectionAt(this.score, t + 0.15);
    let a = this.shapeOf(section);
    if (section && index > 0) {
      const b = this.shapeOf(this.score.sections[index - 1]), k = smooth((t + 0.15 - section.t) / 0.3), ku = smooth((t + 0.15 - section.t) / 1.1);
      a = { w: lerp(b.w, a.w, k), d: lerp(b.d, a.d, k), up: lerp(b.up, a.up, ku) };
    }
    // The walls close in over the last bars before a drop, and are gone on its beat.
    for (const m of this.score.moments ?? []) {
      if ((m.kind !== 'drop' && m.kind !== 'lift') || m.size < 0.4 || m.t < t - 0.2 || m.t > t + 5) continue;
      const k = smooth((t - m.t + 5) / 4) * (1 - smooth((t - m.t + 0.15) / 0.3)) * Math.min(1, 0.4 + m.size);
      a = { w: lerp(a.w, BUILD.w, k), d: lerp(a.d, BUILD.d, k), up: lerp(a.up, BUILD.up, k) };
    }
    const out = smooth((t - D + 1.5) / 1.5) + (1 - smooth(t / 0.4)) * (t < 0.4 ? 1 : 0);
    return out > 0 ? { w: lerp(a.w, BLANK.w, out), d: lerp(a.d, BLANK.d, out), up: lerp(a.up, BLANK.up, out) } : a;
  }

  private press(t: number): Press {
    const S = this.score.sections, { section, index } = sectionAt(this.score, t);
    if (!section || t > (this.score.track.durationSec || 1e9)) return 'black';
    if (section.label === 'breakdown') return 'smoke';
    // Gold is kept for the last loud part, once the whole song is known.
    if (this.score.final) {
      let top = -1;
      for (let i = 0; i < S.length; i++) if (S[i].label === 'drop' || S[i].label === 'chorus') top = i;
      if (index === top && index > 0) return 'gold';
    }
    if (section.label === 'intro' || section.label === 'outro') return 'black';
    const g = section.group ?? index;
    return (['black', 'blue', 'oxblood', 'green'] as Press[])[(g + 1) % 4];
  }

  private static before<T extends { t: number }>(a: T[], t: number) { let lo = 0, hi = a.length; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m].t <= t) lo = m + 1; else hi = m; } return lo - 1; }

  private fill(a: number, b: number) {
    const n = b - a, rows = new Float32Array(n * 16), sc = this.score;
    for (let i = 0; i < n; i++) {
      const t = (a + i) / HZ, o = i * 16, sh = this.shape(t);
      // The groove steers with the bass line, and arrives at each note as it sounds.
      const j = Groove.before(this.bass, t + 0.14), x0 = this.bass[j - 1]?.x ?? 0, x1 = this.bass[j]?.x ?? 0;
      rows[o] = lerp(x0, x1, j < 0 ? 0 : smooth((t + 0.14 - this.bass[j].t) / 0.14)) * Math.min(1, sh.d / 4);
      rows[o + 1] = sh.w; rows[o + 2] = sh.d;
      const bl = sampleEnvelope(sc.envelopes.bass, t);
      const be = this.bass[j]?.e, bt = be ? t - be.t : 9, held = be ? Math.min(1, Math.max(0, bt / 0.03)) * Math.exp(-Math.max(0, bt - be.dur) / 0.12) : 0;
      rows[o + 5] = Math.sin(bt * 6.283 * 2.2) * held * (0.35 + bl * 0.6) * Math.min(1, sh.d / 4);
      rows[o + 6] = 0.5; rows[o + 10] = held * (0.5 + 0.5 * Math.exp(-Math.max(0, bt) / 0.3));
      rows[o + 11] = sampleEnvelope(sc.envelopes.mix, t);
      rows.set(PRESS[this.press(t)], o + 12);
      const k = Groove.before(this.lead, t);
      if (k >= 0) rows[o + 6] = this.high(this.lead[k].pitch!);
    }
    const T0 = a / HZ, T1 = b / HZ;
    for (let k = Math.max(0, Groove.before(this.lead, T0 - 8)); k < this.lead.length && this.lead[k].t < T1 + 0.1; k++) {
      const e = this.lead[k], h = this.high(e.pitch!), end = Math.min(e.t + Math.max(0.12, e.dur), this.lead[k + 1]?.t ?? Infinity);
      for (let i = Math.max(0, Math.floor((e.t - T0) * HZ)); i < n && i < (end - T0) * HZ + 6; i++) {
        const t = T0 + i / HZ, u = t - e.t, l = e.vel * Math.min(1, Math.max(0, (u + 0.02) / 0.02)) * (0.5 + 0.5 * Math.exp(-u / 0.22)) * Math.min(1, Math.exp(-(t - end) / 0.05)), o = i * 16;
        if (l > rows[o + 7]) { rows[o + 7] = l; rows[o + 6] = h; rows[o + 4] = Math.sin(u * 6.283 * (3 + 6 * h)) * l * 0.5; }
      }
    }
    for (let k = Math.max(0, Groove.before(this.hits, T0 - 0.2)); k < this.hits.length && this.hits[k].t < T1 + 0.2; k++) {
      const e = this.hits[k], at = e.kind === 'kick' ? 3 : e.kind === 'snare' ? 8 : 9, c = (e.t - T0) * HZ, sg = e.kind === 'kick' ? 1.5 : 0.8;
      for (let i = Math.max(0, Math.ceil(c - 5)); i < n && i <= c + 5; i++) rows[i * 16 + at] = Math.max(rows[i * 16 + at], (0.4 + 0.6 * e.vel) * Math.exp(-(((i - c) / sg) ** 2)));
    }
    for (let i = 0; i < n; i++) this.put(a + i, Array.from(rows.subarray(i * 16, i * 16 + 16)));
  }
  private high(p: number) { return Math.min(1, Math.max(0, (p - this.lo) / (this.hi - this.lo))); }

  /** Keep the strip filled from a little behind to well ahead, never past what is final. */
  private roll(now: number, frontier: number) {
    const a = Math.floor((now - BEHIND) * HZ), want = Math.floor((now + AHEAD) * HZ), D = this.score.track.durationSec;
    if (this.to < a || this.from > a + HZ) { this.blank(0, COLS); this.from = this.to = Math.max(0, a); }
    const known = Math.floor(Math.min(frontier >= D ? D + 60 : frontier - 0.3, want / HZ) * HZ);
    if (want - this.edge >= HZ / 2 || this.edge > want + 1 || this.to < Math.min(known, this.edge)) {
      const b = Math.max(this.to, known);
      if (b > this.to) this.fill(this.to, b);
      this.to = b; this.from = Math.max(this.from, a);
      if (want > b) this.blank(Math.max(b, want - COLS + 1), want);
      this.edge = want;
      this.tex.needsUpdate = true;
    }
  }
  private edge = -1e9;

  // ------------------------------------------------------------------ the record
  private at(t: any, row: number) { return texture(this.tex, vec2(t.mul(HZ).add(0.5).div(COLS), (row + 0.5) / 4)).level(0); }

  /** A point on the record: groove k (0 is ours), q across it (-1..1), at song time t. `dist` is metres ahead of the needle. */
  private point(k: any, q: any, dist: any, now: any) {
    const t = now.add(dist.div(V)).add(k.mul(TURN)), A = this.at(t, 0), B = this.at(t, 1);
    const a = abs(q), s = sign(q), wall = min(a.div(0.7), 1), land = max(a.sub(0.7).div(0.3), 0);
    const up = sqrt(wall.mul(wall).add(0.012)).sub(0.11).div(0.896); // (a rounded bottom)
    const wig = select(q.lessThan(0), B.x, B.y).mul(smoothstep(0, 0.5, wall)).mul(land.oneMinus());
    const w = A.y.add(wig);
    const x = s.mul(mix(w.mul(wall), float(PITCH / 2), land)).add(A.x.mul(land.oneMinus())).add(k.mul(PITCH));
    const lip = exp(pow(a.sub(0.74).div(0.06), 2).negate()).mul(0.28).mul(min(A.z.div(3), 1));
    const y = A.z.mul(up.sub(1)).mul(select(a.greaterThan(0.7), 0, 1)).add(lip).add(A.w.mul(0.75).mul(wall.oneMinus()).mul(min(A.z.div(2), 1)));
    return vec3(x.add(dist.add(NEEDLE).mul(abs(dist.add(NEEDLE))).mul(BEND)), y, dist.add(NEEDLE).negate());
  }

  private record() {
    // Rows from behind you to the far rim, close together near by; across, our own groove finely and its neighbours less so.
    const rows: number[] = [];
    for (let d = -62; d < 42; d += 0.3) rows.push(d);
    for (let d = 42, h = 0.3; d < 420; d += h, h *= 1.021) rows.push(d);
    const pos: number[] = [], idx: number[] = [];
    for (const k of [0, 1, -1, 2, -2, 3, -3, 4, 5, 6, 7]) {
      const n = k === 0 ? 40 : Math.abs(k) < 3 ? 24 : 16, base = pos.length / 3, qs = Array.from({ length: n + 1 }, (_, i) => -1 + (2 * i) / n);
      for (const d of rows) for (const q of qs) pos.push(k, q, d);
      for (let r = 0; r < rows.length - 1; r++) for (let i = 0; i < n; i++) { const p = base + r * (n + 1) + i, u = p + n + 1; idx.push(p, p + 1, u, p + 1, u + 1, u); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    const m = new THREE.MeshBasicNodeMaterial({ fog: false, side: THREE.DoubleSide }), G = this.G;
    const k = varying(positionGeometry.x, 'gK'), q = varying(positionGeometry.y, 'gQ'), d = varying(positionGeometry.z, 'gD');
    m.positionNode = this.point(positionGeometry.x, positionGeometry.y, positionGeometry.z, G.now);
    m.colorNode = Fn(() => {
      const kk = floor(k.add(0.5)), p0 = this.point(kk, q, d, G.now).toVar();
      const eq = select(q.lessThan(0), 0.02, -0.02), ed = d.mul(0.004).max(0.12);
      const along = this.point(kk, q, d.add(ed), G.now).sub(this.point(kk, q, d.sub(ed), G.now)).toVar();
      const across = this.point(kk, q.add(eq), d, G.now).sub(p0).mul(sign(eq));
      const T = normalize(along), n = normalize(cross(T, across)).toVar();
      n.assign(n.mul(sign(n.y.add(0.0001))));
      const t = G.now.add(d.div(V)).add(kk.mul(TURN)).toVar(), A = this.at(t, 0), B = this.at(t, 1), C = this.at(t, 2), P = this.at(t, 3);
      const a = abs(q), wall = min(a.div(0.7), 1), onWall = smoothstep(0.72, 0.68, a), mine = select(abs(kk).lessThan(0.5), 1, 0.4);
      // Fine lines run along the vinyl, too fine to draw far off: there they only spread the shine.
      const fine = a.mul(150), aa = smoothstep(0.9, 0.25, fwidth(fine)), scr = sin(fine.mul(6.283)).mul(0.09).mul(aa);
      const across1 = normalize(across.add(1e-5));
      n.assign(normalize(n.add(across1.mul(scr))));
      const wp = p0.sub(G.cam), v = normalize(wp), r = reflect(v, n), metal = P.w;
      const F = pow(max(dot(v, n).negate(), 0).oneMinus(), 4).mul(0.75).add(0.06);
      const env = this.roomLight(r, 0.35);
      const L = normalize(vec3(0.34, 0.3, -0.89)), H = normalize(L.sub(v)), th = dot(T, H);
      const sheen = pow(max(th.mul(th).oneMinus(), 0), 90).mul(max(dot(n, L).add(0.25), 0));
      // A record is a diffraction grating: colours fan out across the grooves with the angle.
      const g1 = dot(across1, H).mul(5.5), rainbow = cos(vec3(0, 0.33, 0.67).add(g1).mul(6.283)).mul(0.5).add(0.5);
      const diff = max(dot(n, L), 0).mul(0.55).add(max(n.y, 0).mul(0.12)).add(0.05);
      const lamp = vec3(1.0, 0.72, 0.42);
      const c = P.xyz.mul(diff).mul(lamp).mul(1.7).add(env.mul(mix(vec3(F), P.xyz.mul(1.1), metal)))
        .add(lamp.mul(sheen).mul(mix(vec3(0.22), P.xyz, metal))).add(rainbow.mul(sheen).mul(C.w.mul(0.5).add(0.12)).mul(metal.mul(0.7).oneMinus())).toVar();
      // How the engraving is lit: dim ahead, bright as the needle reads it, then glowing out behind.
      const since = d.negate().div(V), read = select(since.lessThan(0), float(0.3).add(exp(since.mul(5)).mul(0.25)), exp(since.mul(-1.6)).mul(2.6).add(0.25)).mul(mine);
      const line = (h: any, wide: any, lvl: any) => { const x = abs(wall.sub(h)).mul(A.z.add(A.y).mul(0.75)), px = fwidth(wall).mul(A.z.add(A.y).mul(0.75)); return smoothstep(wide.add(px), wide.mul(0.35), x).mul(min(wide.div(px.add(0.01)), 1)).mul(lvl); };
      const left = q.lessThan(0), tuneC = cos(vec3(0.0, 0.33, 0.6).add(B.z.mul(0.75)).add(0.02).mul(6.283)).mul(0.5).add(0.56);
      const tune = line(B.z.mul(0.62).add(0.26), float(0.12).add(B.w.mul(0.16)), smoothstep(0.02, 0.3, B.w)).mul(select(left, 1, 0)).mul(onWall);
      const low = line(float(0.52), float(0.13).add(C.z.mul(0.14)), smoothstep(0.05, 0.4, C.z)).mul(select(left, 0, 1)).mul(onWall);
      c.addAssign(pow(tuneC, 1.6).mul(tune).mul(read).mul(1.25));
      c.addAssign(vec3(1.0, 0.3, 0.03).mul(low).mul(read).mul(0.62));
      // The kick's ridge catches the lamp; the snare's crack is ragged.
      c.addAssign(vec3(1.0, 0.62, 0.3).mul(pow(A.w, 2)).mul(smoothstep(0.62, 0.1, wall)).mul(onWall).mul(read).mul(0.6));
      const zig = (f1: number, a1: number) => abs(fract(wall.mul(f1).add(kk.mul(0.37))).sub(0.5)).sub(0.25).mul(a1), crack = this.at(t.add(zig(3, 0.05)).add(zig(7.3, 0.035)).add(zig(17, 0.014)), 2).x;
      c.addAssign(vec3(0.55, 0.82, 1.0).mul(smoothstep(0.62, 0.86, crack)).mul(onWall).mul(smoothstep(0.15, 0.4, wall)).mul(read).mul(0.7));
      // The needle's own glow on the vinyl round it.
      const tip = p0.sub(vec3(A.x, A.z.negate(), -NEEDLE));
      c.addAssign(vec3(0.55, 0.8, 1.0).mul(exp(dot(tip, tip).mul(-0.09))).mul(G.kick.mul(0.9).add(0.25)).mul(G.play));
      return mix(this.roomLight(normalize(vec3(v.x, 0.02, v.z)), 1).mul(0.5), c, exp(max(length(wp).sub(60), 0).mul(-0.0065)));
    })();
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false;
    return mesh;
  }

  // ------------------------------------------------------------------ the room
  /** The listening room, seen in a direction: a lamp low ahead, a window on the left, warm dark everywhere else. */
  private roomLight(dir: any, soft: any) {
    const lampAt = normalize(vec3(0.34, 0.3, -0.89)), c = max(dot(dir, lampAt), 0), up = dir.y;
    const base = mix(vec3(0.03, 0.017, 0.012), vec3(0.012, 0.012, 0.028), smoothstep(-0.1, 0.8, up));
    const glow = vec3(1.0, 0.55, 0.24).mul(pow(c, 5).mul(0.1).add(pow(c, 40).mul(0.35)).add(smoothstep(0.985, 0.995, c).mul(soft).mul(2)));
    const w = normalize(vec3(-0.8, 0.38, -0.55)), win = pow(max(dot(dir, w), 0), 24);
    return base.add(glow.mul(this.G.lamp)).add(vec3(0.16, 0.28, 0.6).mul(win).mul(0.5));
  }

  private room() {
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, fog: false, depthWrite: false });
    m.colorNode = Fn(() => {
      const dir = normalize(positionWorld.sub(cameraPosition)).toVar(), az = atan(dir.x, dir.z.negate()).mul(57.296), el = asin(clamp(dir.y, -1, 1)).mul(57.296);
      const c = this.roomLight(dir, 0).toVar(), px = fwidth(el).max(0.02);
      const fill = (sd: any) => smoothstep(px, px.negate(), sd);
      const box = (x: any, y: any, w: number, h: number, r: number) => { const p = max(vec2(abs(x).sub(w - r), abs(y).sub(h - r)), 0); return length(p).sub(r); };
      // Wallpaper, just there.
      const px2 = fract(vec2(az.div(9), el.div(9).add(floor(az.div(9)).mul(0.5)))).sub(0.5);
      c.mulAssign(smoothstep(0.2, 0.16, abs(px2.x).add(abs(px2.y))).mul(0.16).add(1));
      // The window: four panes of blue night, with a moon in one of them.
      const wx = az.add(56), wy = el.sub(25), pane = fill(box(abs(wx).sub(6.2), abs(wy).sub(7.6), 5.4, 6.8, 0.4));
      c.assign(mix(c, mix(vec3(0.05, 0.09, 0.22), vec3(0.12, 0.2, 0.42), smoothstep(12, -14, wy)).add(vec3(0.95, 0.93, 0.8).mul(fill(length(vec2(wx.sub(7), wy.sub(8))).sub(2.1)))), pane));
      // The lamp: a pleated shade on a tall stand, light pooling out of the top and bottom.
      const lx = az.sub(20.9), ly = el.sub(17.4), shade = max(abs(lx).sub(float(6.6).sub(ly.mul(0.42))), abs(ly).sub(5.2));
      const pleat = cos(lx.div(float(6.6).sub(ly.mul(0.42))).clamp(-1, 1).asin().mul(26)).mul(0.1).add(0.95);
      c.assign(mix(c, vec3(0.05, 0.03, 0.02), fill(max(abs(lx).sub(0.35), abs(el.sub(6)).sub(7)))));
      c.assign(mix(c, vec3(1.0, 0.56, 0.22).mul(pleat).mul(float(1.5).sub(abs(ly.add(1.5)).mul(0.11))).mul(this.G.lamp), fill(shade)));
      // Furniture as far hills: a sofa, a plant, and a cat along the top of the sofa. It opens an eye on the drop.
      const dark = vec3(0.02, 0.011, 0.012), sx = az.add(8);
      const sofa = min(min(box(sx, el.sub(1), 25, 5.6, 2.5), box(abs(sx).sub(24.5), el.sub(1.5), 4, 6.8, 2.8)), 99);
      const cx = az.add(16), cy = el.sub(7.6), body = min(length(vec2(cx.mul(0.42), cy)).sub(2.6), min(length(vec2(cx.sub(6.6), cy.sub(0.6))).sub(1.9), min(
        max(abs(cx.sub(5.5)).add(cy.sub(3.2).mul(0.6)).sub(0.75), cy.sub(1.5).negate()), max(abs(cx.sub(7.7)).add(cy.sub(3.2).mul(0.6)).sub(0.75), cy.sub(1.5).negate()))));
      const breath = body.sub(sin(U.showTime.mul(1.1)).mul(0.08));
      c.assign(mix(c, dark, fill(breath)));
      const ey = cy.sub(0.75), eye = length(vec2(abs(cx.sub(6.7)).sub(0.72), ey.div(this.G.cat.mul(0.9).add(0.08)))).sub(0.4);
      c.assign(mix(c, vec3(0.75, 1.0, 0.3).mul(this.G.cat.mul(1.4).add(0.05)), fill(eye).mul(smoothstep(0.02, 0.1, this.G.cat))));
      c.assign(mix(c, dark.mul(1.4), fill(sofa)));
      const qx = az.sub(47), leaf = min(min(length(vec2(qx.add(el.sub(8).mul(0.5)), el.sub(13).mul(0.3))).sub(1.7), length(vec2(qx.sub(el.sub(8).mul(0.6)), el.sub(12).mul(0.35))).sub(1.7)), length(vec2(qx, el.sub(16).mul(0.25))).sub(1.6));
      c.assign(mix(c, dark, fill(min(leaf, box(qx, el.sub(2), 3, 4.5, 0.6)))));
      // Behind you: the pair of loudspeakers this is all coming out of, their cones moving with the bass and the kick.
      const back = select(az.greaterThan(0), az.sub(180), az.add(180)).negate(), bx = abs(back).sub(31), by = el.sub(14);
      const wood = mix(vec3(0.075, 0.034, 0.016), vec3(0.11, 0.055, 0.026), sin(by.mul(0.9).add(sin(bx.mul(0.35).add(by.mul(0.16))).mul(3))).mul(0.5).add(0.5));
      c.assign(mix(c, wood.mul(float(1.1).sub(abs(bx).mul(0.03))), fill(box(bx, by, 12.5, 21, 0.8)).mul(step(90, abs(az)))));
      const cone = (y: number, r: number, push: any) => {
        const p = vec2(bx, by.sub(y)), l = length(p), rim = fill(abs(l.sub(r)).sub(0.45)), u = l.div(r), dish = fill(l.sub(r));
        const k = push.mul(0.14).add(1), paper = vec3(0.035, 0.034, 0.038).mul(float(0.5).add(u.mul(1.3))).mul(sin(u.mul(42).div(k)).mul(0.12).add(1)).mul(p.y.div(r).mul(-0.5).add(1.1));
        const cap = l.sub(float(r * 0.3).mul(k)), capC = vec3(0.09, 0.085, 0.09).mul(float(1.3).sub(length(p.sub(vec2(-r * 0.09, r * 0.1))).div(r * 0.36))).add(vec3(1.0, 0.5, 0.2).mul(push).mul(0.1));
        c.assign(mix(c, paper, dish.mul(step(90, abs(az))))); c.assign(mix(c, capC.max(0.01), fill(cap).mul(step(90, abs(az))))); c.assign(mix(c, vec3(0.2, 0.19, 0.19), rim.mul(step(90, abs(az)))));
      };
      cone(-8.5, 9.6, this.G.boom); cone(7.5, 4.6, this.G.kick.mul(0.8)); cone(15.5, 2.3, U.hat);
      return c;
    })();
    const dome = new THREE.Mesh(new THREE.SphereGeometry(1500, 48, 24), m);
    dome.renderOrder = -10; dome.frustumCulled = false;
    return dome;
  }

  /** The paper label in the middle of the record, far to the right, and the spindle standing on it like a lighthouse. */
  private middle() {
    const grp = new THREE.Group(), m = new THREE.MeshBasicNodeMaterial({ fog: false }), p = uv().sub(0.5).mul(2);
    const r = length(p), ring = smoothstep(0.012, 0, abs(r.sub(0.93))).add(smoothstep(0.012, 0, abs(r.sub(0.36))));
    m.colorNode = mix(vec3(0.42, 0.075, 0.04), vec3(0.75, 0.5, 0.2), ring.min(1)).mul(0.55);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(RADIUS - 7.5 * PITCH - 6, 96).rotateX(-Math.PI / 2), m);
    disc.position.y = 0.4;
    const pin = new THREE.Mesh(new THREE.CapsuleGeometry(9, 34, 8, 24), this.stuff([0.75, 0.76, 0.8], 1));
    pin.position.y = 20;
    grp.add(disc, pin);
    grp.position.set(RADIUS, 0, 0);
    return grp;
  }

  // ------------------------------------------------------------------ the stylus
  /** A solid thing under the lamp; `metal` 0..1 is how much of the room it mirrors. */
  private stuff(c: number[], metal: number, glow = 0) {
    const m = new THREE.MeshBasicNodeMaterial({ fog: false }), col = vec3(...c), n = normalize(normalWorld), v = normalize(positionWorld.sub(cameraPosition));
    const d = max(dot(n, normalize(vec3(0.34, 0.3, -0.89))), 0).mul(0.8).add(max(n.y, 0).mul(0.25)).add(0.06), r = reflect(v, n), F = pow(max(dot(v, n).negate(), 0).oneMinus(), 4);
    m.colorNode = col.mul(vec3(1.0, 0.78, 0.55)).mul(d).mul(1 - metal * 0.6).add(this.roomLight(r, 0.6).mul(mix(vec3(F.mul(0.5).add(0.05)), col.mul(1.6), metal))).add(col.mul(glow));
    return m;
  }

  private headshell() {
    const s = new THREE.Shape(), R = (a: number, b: number) => new THREE.Vector2(a, b);
    // Seen from above: a tapered slab, narrow at the front, with three slots through it.
    s.setFromPoints([R(-0.75, 4.6), R(0.75, 4.6), R(1.15, 3.6), R(1.25, -1.6), R(0.55, -2.6), R(-0.55, -2.6), R(-1.25, -1.6), R(-1.15, 3.6)]);
    for (const x of [-0.62, 0, 0.62]) { const h = new THREE.Path(); h.setFromPoints([R(x - 0.13, 0.2), R(x + 0.13, 0.2), R(x + 0.13, 2.6), R(x - 0.13, 2.6)]); s.holes.push(h); }
    const slab = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: 0.22, bevelEnabled: true, bevelSize: 0.08, bevelThickness: 0.07, bevelSegments: 3 }).rotateX(-Math.PI / 2), this.stuff([0.5, 0.52, 0.56], 0.8));
    const cart = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.75, 2.9), this.stuff([0.32, 0.03, 0.025], 0.12));
    cart.position.set(0, -0.45, -1.7);
    this.shell.add(slab, cart);
    const steel = this.stuff([0.8, 0.8, 0.84], 1), hex = new THREE.CylinderGeometry(0.27, 0.27, 0.32, 6);
    for (const x of [-0.62, 0.62]) { const b = new THREE.Mesh(hex, steel); b.position.set(x, 0.42, -2.9); this.shell.add(b); }
    // Four wires loop back to the arm, in the colours they always are.
    [[0.75, 0.05, 0.04], [0.8, 0.78, 0.72], [0.04, 0.5, 0.12], [0.05, 0.16, 0.75]].forEach((c, i) => {
      const x = (i - 1.5) * 0.36, w = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(x, -0.25, -0.3), new THREE.Vector3(x * 1.3, 0.2, 0.7), new THREE.Vector3(x * 1.5, 0.75, 1.9), new THREE.Vector3(x * 0.6, 0.35, 3.4)]), 24, 0.05, 6), this.stuff(c, 0.05));
      this.shell.add(w);
    });
    // The arm itself runs back over your head into the dark, like the girder of a bridge.
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 260, 48).rotateX(Math.PI / 2), steel);
    arm.position.set(0, 0.1, 134.4);
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.85, 0.9, 20).rotateX(Math.PI / 2), this.stuff([0.12, 0.12, 0.14], 0.7));
    collar.position.set(0, 0.1, 4.6);
    // It turns on a pillar as big as a gasworks, off behind you, with a chrome weight on the end.
    const pivot = new THREE.Mesh(new THREE.CylinderGeometry(9, 11, 60, 48), this.stuff([0.4, 0.41, 0.45], 0.85)), weight = new THREE.Mesh(new THREE.CylinderGeometry(4.4, 4.4, 9, 40).rotateX(Math.PI / 2), steel);
    pivot.position.set(0, -31, 236); weight.position.set(0, 0.1, 218);
    this.shell.add(arm, collar, pivot, weight);
    // The cantilever and the diamond, at the tip: y = 0 is where it touches.
    const dia = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.9, 4).rotateX(Math.PI), this.stuff([0.55, 0.85, 1.0], 0.9, 1.4));
    dia.position.y = 0.46;
    this.rod = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.15, 1, 12).rotateX(-Math.PI / 2), steel);
    this.tip.add(dia);
    this.world.add(this.rod);
  }
  private rod!: THREE.Mesh;

  // ------------------------------------------------------------------ chips, sparks, dust
  private makeChips() {
    const N = 420, g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.2, 0, 0.6, -0.35, 0.12, 0.1, 0.55, 0.05, -0.5, -0.2, 0, 0.1, 0.55, 0.05, -0.62, 0.3, -0.12], 3));
    g.computeVertexNormals();
    this.chipT = new THREE.InstancedBufferAttribute(new Float32Array(N * 4).fill(-99), 4); this.chipT.setUsage(THREE.DynamicDrawUsage);
    this.chipV = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4); this.chipV.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aFrom', this.chipT); g.setAttribute('aGo', this.chipV);
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, fog: false }), F = attribute('aFrom', 'vec4'), W = attribute('aGo', 'vec4');
    const age = this.G.now.sub(F.w), live = step(0, age).mul(step(age, 1.6)), a = age.mul(W.w), c = cos(a), s = sin(a), p = positionGeometry;
    const q = vec3(p.x.mul(c).sub(p.y.mul(s)), p.x.mul(s).add(p.y.mul(c)), p.z).toVar(), r = vec3(q.x, q.y.mul(c).sub(q.z.mul(s)), q.y.mul(s).add(q.z.mul(c)));
    m.positionNode = r.mul(live).mul(hash(F.w.mul(77).add(W.x)).mul(0.4).add(0.16)).add(F.xyz).add(W.xyz.mul(age)).add(vec3(0, age.mul(age).mul(-11), 0));
    const press = varying(this.at(F.w, 3), 'cP');
    m.colorNode = Fn(() => {
      const n = normalize(cross(positionWorld.dFdx(), positionWorld.dFdy())), v = normalize(positionWorld.sub(cameraPosition));
      return press.xyz.mul(1.5).add(this.roomLight(reflect(v, n), 1).mul(1.6)).add(0.02).add(vec3(1.0, 0.7, 0.4).mul(pow(abs(dot(n, normalize(vec3(0.34, 0.3, 0.89)))), 8)).mul(0.9));
    })();
    const mesh = new THREE.InstancedMesh(g, m, N), I = new THREE.Matrix4();
    for (let i = 0; i < N; i++) mesh.setMatrixAt(i, I);
    mesh.frustumCulled = false;
    return mesh;
  }
  private chip(t: number, x: number, y: number, vx: number, vy: number) {
    const i = this.chipAt++ % (this.chipT.count), r = Math.random;
    this.chipT.setXYZW(i, x, y, -NEEDLE + (r() - 0.5) * 1.5, t);
    this.chipV.setXYZW(i, vx * (0.4 + r()), vy * (0.5 + r() * 0.8), 3 + r() * 6, (r() - 0.5) * 22);
  }

  private makeSpark() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(9 * 6 * 3), 3));
    const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 2.6, 4), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false; mesh.visible = false; mesh.userData.t = -9;
    return mesh;
  }
  private zap(mesh: THREE.Mesh, t: number, from: THREE.Vector3, to: THREE.Vector3, w: number) {
    const P = mesh.geometry.attributes.position as THREE.BufferAttribute, pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 9; i++) pts.push(new THREE.Vector3().lerpVectors(from, to, i / 9).add(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(i % 9 ? 0.7 : 0)));
    for (let i = 0, v = 0; i < 9; i++) {
      const a = pts[i], b = pts[i + 1], dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1, nx = (-dy / l) * w, ny = (dx / l) * w;
      for (const [p, s] of [[a, 1], [a, -1], [b, 1], [b, 1], [a, -1], [b, -1]] as const) P.setXYZ(v++, p.x + nx * s, p.y + ny * s, p.z);
    }
    P.needsUpdate = true; mesh.userData.t = t; mesh.visible = true;
  }

  private makeDust() {
    // Fluff: a tangle of short bent fibres.
    const g = new THREE.TorusGeometry(1, 0.02, 3, 9, 2.6), pos: number[] = [], M = new THREE.Matrix4(), p = new THREE.Vector3(), src = g.toNonIndexed().attributes.position;
    let seed = 7; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 64; i++) {
      M.compose(new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(0.9), new THREE.Quaternion().setFromEuler(new THREE.Euler(r() * 6, r() * 6, r() * 6)), new THREE.Vector3().setScalar(0.4 + r() * 0.75));
      for (let j = 0; j < src.count; j++) { p.fromBufferAttribute(src, j).applyMatrix4(M); pos.push(p.x, p.y + 0.8, p.z); }
    }
    const b = new THREE.BufferGeometry(); b.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); b.computeVertexNormals();
    const mesh = new THREE.InstancedMesh(b, this.stuff([0.36, 0.33, 0.33], 0), 48);
    mesh.count = 0; mesh.frustumCulled = false;
    return mesh;
  }
  private makeHair() {
    const c = new THREE.CatmullRomCurve3([[-34, 0.1, 4], [-22, 4.5, 1], [-6, 10.5, -1], [9, 9, 2], [20, 3.4, -2], [30, 0.2, 5], [44, 0.5, 2]].map(p => new THREE.Vector3(...p)));
    const m = new THREE.Mesh(new THREE.TubeGeometry(c, 90, 0.2, 8), this.stuff([0.2, 0.1, 0.05], 0.3));
    m.frustumCulled = false; m.visible = false;
    return m;
  }

  // ------------------------------------------------------------------ the record as a card
  private canvas = document.createElement('canvas');
  private text = { kind: 'landing', name: '', line2: '', status: '', p: null as number | null };
  private shown = 0;
  private sleeve() {
    this.canvas.width = this.canvas.height = 1024;
    const tex = new THREE.CanvasTexture(this.canvas);
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    const mesh = new THREE.Mesh(new THREE.CircleGeometry(12, 96), new THREE.MeshBasicMaterial({ map: tex, transparent: true, fog: false }));
    mesh.position.set(0, 1, -30); mesh.renderOrder = 6;
    return mesh;
  }
  card(kind: 'landing' | 'title' | 'end', info: CardInfo): boolean {
    const plain = kind === 'landing' && info.name === 'Gondryator';
    const t = this.score.track, end = kind === 'end';
    this.text = { kind, name: plain ? 'The Needle' : end ? t.title || 'Side one' : info.name, line2: plain ? 'Drop a music file' : end ? t.artist || 'Side one' : info.line2, status: '', p: null };
    this.draw();
    return true;
  }
  setWaiting(text: string, progress: number | null = null) {
    const status = text === 'Waiting for a clear line' ? 'Cleaning the stylus' : text.replace('Departs in', 'Needle down in').replace('Departing', 'Needle down');
    const p = progress === null ? null : Math.round(progress * 60) / 60;
    if (status === this.text.status && p === this.text.p) return;
    this.text.status = status; this.text.p = p;
    this.draw();
  }
  private draw() {
    const g = this.canvas.getContext('2d')!, { kind, name, line2, status, p } = this.text, D = this.score.track.durationSec, C = 512;
    g.clearRect(0, 0, 1024, 1024);
    g.fillStyle = '#0b0b0e'; g.beginPath(); g.arc(C, C, 510, 0, 7); g.fill();
    // At the end the rings are the song: as bright as it was loud, in the colours it was pressed in, first note outermost.
    for (let r = 500; r > 262; r -= 2) {
      const t = ((500 - r) / 238) * D, e = kind === 'end' ? sampleEnvelope(this.score.envelopes.mix, t) : 0.12 + 0.06 * Math.sin(r * 1.7), c = kind === 'end' ? PRESS[this.press(t)] : PRESS.black;
      const k = 40 + e * 190, m = Math.max(c[0], c[1], c[2]), h = (x: number) => Math.round(k * (0.35 + 0.65 * Math.sqrt(x / m)));
      g.strokeStyle = `rgb(${h(c[0])},${h(c[1])},${h(c[2])})`; g.lineWidth = 1; g.beginPath(); g.arc(C, C, r, 0, 7); g.stroke();
    }
    const sh = g.createConicGradient(0.6, C, C);
    for (let i = 0; i <= 8; i++) sh.addColorStop(i / 8, i % 4 === 1 ? 'rgba(255,214,160,0.3)' : 'rgba(255,214,160,0)');
    g.fillStyle = sh; g.beginPath(); g.arc(C, C, 508, 0, 7); g.fill();
    if (p !== null || status) { g.strokeStyle = '#ffc56a'; g.lineWidth = 8; g.beginPath(); g.arc(C, C, 272, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (p ?? 1)); g.stroke(); }
    g.fillStyle = '#c8402e'; g.beginPath(); g.arc(C, C, 256, 0, 7); g.fill();
    g.strokeStyle = '#f0d9a8'; g.lineWidth = 3; g.beginPath(); g.arc(C, C, 244, 0, 7); g.stroke();
    g.fillStyle = '#f7e8c6'; g.textAlign = 'center'; g.textBaseline = 'middle';
    // The title, on one line or two.
    const words = name.split(' '), lines = name.length > 16 && words.length > 1 ? (() => { let k = 1, best = 1e9; for (let i = 1; i < words.length; i++) { const d = Math.abs(words.slice(0, i).join(' ').length - words.slice(i).join(' ').length); if (d < best) { best = d; k = i; } } return [words.slice(0, k).join(' '), words.slice(k).join(' ')]; })() : [name];
    let size = 62;
    do { g.font = `800 ${size}px Georgia, serif`; size -= 2; } while (size > 20 && lines.some(l => g.measureText(l).width > 360));
    lines.forEach((l, i) => g.fillText(l, C, C - 104 + (i - (lines.length - 1) / 2) * size * 1.12, 400));
    g.font = '400 27px Georgia, serif'; g.fillText(line2, C, C + 62, 420);
    if (status) { g.font = '700 26px ui-monospace, Menlo, monospace'; g.fillStyle = '#ffe08a'; g.fillText(status.toUpperCase(), C, C + 122, 380); }
    else { g.font = 'italic 24px Georgia, serif'; g.fillText('33⅓ rpm', C, C + 122); }
    g.fillStyle = '#1a1410'; g.beginPath(); g.arc(C, C, 17, 0, 7); g.fill();
    g.strokeStyle = '#d8d8de'; g.lineWidth = 5; g.stroke();
    (this.label.material as THREE.MeshBasicMaterial).map!.needsUpdate = true;
  }

  // ------------------------------------------------------------------ every frame
  /** Where on the record we are, in seconds of groove: the platter spins up through the run-in, and down at the end. */
  private spun(s: number, running: boolean) {
    if (!running || s < -RUN_IN) return -RUN_IN / 2;
    const D = this.score.track.durationSec || 1e9;
    if (s < 0) return -RUN_IN / 2 + ((s + RUN_IN) ** 2) / (2 * RUN_IN);
    if (s > D) { const u = Math.min(s - D, 7); return D + u - (u * u) / 14; }
    return s;
  }

  update(s: number, dt: number, _gaze: GazeSource, frontier: number, running: boolean) {
    const G = this.G, D = this.score.track.durationSec || 1e9, now = this.spun(s, running);
    this.read();
    this.roll(now, running || this.score.final ? frontier : Math.min(frontier, this.score.frontierSec));
    G.now.value = now;
    if (Math.abs(s - this.last) > 1) this.hitAt = -1;
    const jump = this.hitAt < 0;
    this.last = s;
    // The rider: high over a still record at first, down into the groove as the music starts, up and away at the end.
    const here = this.shape(now), down = running ? smooth((s + RUN_IN) / RUN_IN) : 0, away = running ? smooth((s - D - 0.5) / 5) : 0;
    const ride = here.up - here.d, y = lerp(lerp(15, ride, down), 24, away), j = Groove.before(this.bass, now + 0.14), x0 = this.bass[j - 1]?.x ?? 0, x1 = this.bass[j]?.x ?? 0;
    const nx = running && j >= 0 ? lerp(x0, x1, smooth((now + 0.14 - this.bass[j].t) / 0.14)) * Math.min(1, here.d / 4) : 0;
    this.camY = y;
    this.camX = jump ? nx * 0.5 : this.camX + (nx * 0.5 - this.camX) * (1 - Math.exp(-dt / 0.35));
    const kick = running && s >= 0 ? this.ridge(now) : 0;
    this.bump = jump ? 0 : this.bump + (kick * 0.3 - this.bump) * (1 - Math.exp(-dt / 0.06));
    // Head height over the needle's groove; the bend is measured from where you sit.
    this.world.position.set(-this.camX, -this.camY - this.bump, 0);
    G.cam.value.set(this.camX, this.camY + this.bump, 0);
    // The stylus: the diamond in the groove, the shell riding over it on its spring.
    const lift = (1 - down) * 7 + away * 9, tx = nx + NEEDLE * NEEDLE * BEND, ty = -here.d + kick * 0.75 * Math.min(1, here.d / 2) + lift;
    this.tip.position.set(tx, ty, -NEEDLE);
    const sy = -here.d + 2.5 + lift + this.bump * 0.8;
    this.shell.position.set(lerp(this.camX, nx, 0.5), sy, -NEEDLE + 7.6);
    this.shell.rotation.set(0, (this.shell.position.x - tx) * 0.12, (nx - this.camX) * -0.05);
    this.shell.visible = true;
    const a = new THREE.Vector3(this.shell.position.x, sy - 0.55, -NEEDLE + 4.7), b = new THREE.Vector3(tx, ty + 0.55, -NEEDLE + 0.05);
    this.rod.position.lerpVectors(a, b, 0.5); this.rod.scale.z = a.distanceTo(b); this.rod.lookAt(this.world.localToWorld(a.clone()));
    G.boom.value = running && s >= 0 ? Math.min(1, sampleEnvelope(this.score.envelopes.bass, now) * 0.9 + G.kick.value * 0.4) : 0;
    G.kick.value = Math.max(kick, G.kick.value * Math.exp(-dt / 0.14)); G.play.value = down * (1 - away);
    if (running && s >= 0) this.strike(now, here, nx);
    for (const z of this.sparks) { const u = now - z.userData.t; z.visible = u >= 0 && u < 0.09; (z.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - u / 0.09); }
    this.litter(now, running);
    // The cat opens an eye as each drop lands, and goes back to sleep.
    let cat = 0;
    for (const m of this.score.moments ?? []) if (m.kind === 'drop' && s > m.t - 0.1 && s < m.t + 5) cat = smooth((s - m.t + 0.1) / 0.25) * (1 - smooth((s - m.t - 3.5) / 1.4));
    G.cat.value = cat;
    // The record as a card: standing ahead while we wait, sinking flat as the needle drops; back at the end, with the song on it.
    const show = Math.max(1 - smooth((s + RUN_IN) / 2.2) * (running ? 1 : 0), running ? smooth((s - D - 1.2) / 2.5) : 0);
    this.shown = show;
    this.label.visible = show > 0.001;
    this.label.position.set(0, 1.5 - (1 - show) * 17, -30 - (1 - show) * 10);
    this.label.rotation.set(-(1 - show) * 1.45, 0, 0);
    this.vinyl.geometry.setDrawRange(0, QUALITY.level >= 2 ? Infinity : this.vinyl.geometry.index!.count * 0.55);
    this.activeCount = this.dust.count + (this.hair.visible ? 1 : 0) + 8;
  }

  /** The kick's ridge under the needle now, 0..1. */
  private ridge(t: number) {
    let m = 0;
    for (let k = Groove.before(this.hits, t + 0.12); k >= 0 && this.hits[k].t > t - 0.12; k--) if (this.hits[k].kind === 'kick') m = Math.max(m, (0.4 + 0.6 * this.hits[k].vel) * Math.exp(-((((this.hits[k].t - t) * HZ) / 1.5) ** 2)));
    return m;
  }

  private strike(t: number, sh: Shape, x: number) {
    if (this.hitAt < 0) this.hitAt = Groove.before(this.hits, t) + 1;
    let fresh = false;
    for (; this.hitAt < this.hits.length && this.hits[this.hitAt].t <= t; this.hitAt++) {
      const e = this.hits[this.hitAt];
      this.metric.total++; this.metric.hits++;
      if (e.kind === 'snare') {
        for (let i = 0, n = fewer(20 + 16 * e.vel); i < n; i++) { const sd = i % 2 ? 1 : -1, h = Math.random(); this.chip(e.t, x + sd * sh.w * (0.35 + 0.6 * h), -sh.d * (1 - h) * 0.9, -sd * 3 + (Math.random() - 0.5) * 7, 8 + 4 * e.vel); }
        fresh = true;
      } else if (e.kind === 'hat') {
        const sd = this.hitAt % 2 ? 1 : -1, h = 0.45 + Math.random() * 0.4;
        this.zap(this.sparks[this.hitAt % 4], e.t, new THREE.Vector3(x + 0.13, -sh.d + 0.5, -NEEDLE), new THREE.Vector3(x + sd * sh.w * h, -sh.d * (1 - h), -NEEDLE - 1), 0.03 + 0.03 * e.vel);
      }
    }
    // Each drop throws up a great fan of the new pressing.
    for (const m of this.score.moments ?? []) if (m.kind === 'drop' && m.t <= t && m.t > t - 0.1 && this.dropped !== m.t) {
      this.dropped = m.t;
      for (let i = 0, n = fewer(170); i < n; i++) { const sd = i % 2 ? 1 : -1; this.chip(m.t, x + sd * sh.w * Math.random(), -sh.d * Math.random(), sd * 9 * Math.random(), 17); }
      fresh = true;
    }
    if (fresh) { this.chipT.needsUpdate = true; this.chipV.needsUpdate = true; }
  }
  private dropped = -1;

  /** Breakdowns: nearly flat vinyl, and what has settled on it. A ball of fluff passes on every beat, and one long hair. */
  private litter(now: number, running: boolean) {
    const M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    let n = 0;
    this.hair.visible = false;
    if (running) for (const sec of this.score.sections) {
      if (sec.t > now + 14) break;
      const end = this.score.sections[this.score.sections.indexOf(sec) + 1]?.t ?? this.score.track.durationSec;
      if (sec.label !== 'breakdown' || end < now - 2.5) continue;
      for (const b of this.score.beats) {
        if (b.t < Math.max(sec.t + 0.2, now - 2.5) || b.t > Math.min(end - 0.6, now + 14) || n >= 48) continue;
        const h = Math.abs(Math.sin(b.t * 91.7) * 437.58) % 1, h2 = (h * 61.7) % 1, d = (b.t - now) * V + NEEDLE, size = b.downbeat ? 2.2 + h * 1.6 : 0.6 + h * 1.1;
        const x = (b.beat % 2 ? 1 : -1) * (12 + h2 * 9) + d * Math.abs(d) * BEND;
        M.compose(new THREE.Vector3(x, -0.2, -d), q.setFromEuler(e.set(0, h * 6.28 + Math.sin(now * 0.6 + h * 9) * 0.15, 0)), new THREE.Vector3(size, size * 0.8, size));
        this.dust.setMatrixAt(n++, M);
      }
      // The hair arches over the line on the downbeat nearest the middle.
      const mid = (sec.t + end) / 2, down = this.score.beats.filter(b => b.downbeat && b.t > sec.t && b.t < end).sort((p, r) => Math.abs(p.t - mid) - Math.abs(r.t - mid))[0];
      if (down && !this.hair.visible) { const d = (down.t - now) * V + NEEDLE; this.hair.visible = d > -40 && d < 330; this.hair.position.set(d * Math.abs(d) * BEND, 0, -d); }
    }
    this.dust.count = n;
    if (n) this.dust.instanceMatrix.needsUpdate = true;
  }
}
