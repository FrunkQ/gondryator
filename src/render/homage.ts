// @ts-nocheck -- TSL node typings are too strict for swizzles and number arguments.
// Solos: one big idea at a time, on a dark stage. Each is a love letter to somebody who made music
// visible before us, and each does the one thing none of them could: it knows what comes next.
//
//   the clock         John Whitney's differential dynamics. His patterns resolved when the arithmetic
//                     said so; here the arithmetic is bent so they lock when the phrase turns over.
//   tomorrow          the demoscene's tunnel, and the slit-scan before it. The wall is the rest of the
//                     song: the drop is a bright gate far down the shaft, and you pass it on the beat.
//   phosphor          oscilloscope music. The figure is the chord that is sounding, and its slow tumble
//                     comes to rest, perfectly in tune, on the phrase.
//   veils             Thomas Wilfred's Lumia: slow light with no object in it. A sheet bent by a smooth
//                     hill, bright where it folds; a whole breakdown long, coming to focus as it ends.
//   the appointment   the magnet-and-dust players of the iTunes years. Dust that knows where it must be
//                     and when: a handful becomes each note as it sounds, all of it one form on the drop.
//   flame             Scott Draves's fractal flames. Grown from the song's own notes: folded up to a
//                     knot, and unfolded by the drop.
//   the hand          Jeff Minter's Psychedelia: a hand on a joystick, a pattern in mirrors. The melody
//                     has the stick, and it knows the tune, so it glides to each note before it plays.
//
// Each has a small material of its own, built when first shown, so none of them makes the big sky shader
// any bigger. They stand on a stage that turns to follow your gaze, lazily.

import * as THREE from 'three/webgpu';
import {
  Fn, If, Loop, uniform, uniformArray, attribute, instanceIndex, vertexIndex, varying, varyingProperty, positionGeometry, vec2, vec3, vec4, mat3, float, int, uint, mix, max, min, abs, exp, pow, dot, sin, cos, atan, sqrt,
  length, normalize, smoothstep, step, clamp, fract, floor, hash, texture, fwidth, select, mod, cameraProjectionMatrix, modelViewMatrix, log,
} from 'three/tsl';
import { sampleEnvelope, sectionAt, type Score, type ScoreEvent } from '../score/types';
import { QUALITY } from './quality';
import { U } from './shaders';

export const SOLOS = ['the clock', 'tomorrow', 'phosphor', 'veils', 'the appointment', 'flame', 'the hand'] as const;
export type Solo = (typeof SOLOS)[number];

/** How far off the stage stands. */
const R = 100;
const TAU = Math.PI * 2;
const smoother = (x: number) => { x = Math.min(1, Math.max(0, x)); return x * x * x * (x * (x * 6 - 15) + 10); };

interface Lift { t: number; size: number }
/** What a solo is told each frame. */
export interface Now { s: number; dt: number; score: Score; frontier: number; running: boolean; lifts: Lift[]; notes: ArrayLike<number>; kick: number; bass: number; pads: number }

/** A quad drawn n times; the shader decides where each goes. */
function swarm(n: number, quad = true): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(quad ? [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0] : [0, 0, 0], 3));
  g.instanceCount = n;
  return g;
}

export class Stage {
  readonly group = new THREE.Group();
  private light = SOLOS.map(() => uniform(0));
  private want = -1;
  private made: ({ mesh: THREE.Object3D; update: (n: Now) => void } | null)[] = SOLOS.map(() => null);
  private seed = uniform(0.5);
  private seedN = 0;
  private kick = uniform(0);
  private bass = uniform(0);
  private now = uniform(0);
  private pitch = uniformArray(Array.from({ length: 12 }, () => new THREE.Vector4()));

  /** `V`: the visualiser's uniforms (its palette is the solo's palette). */
  constructor(private V: any) { this.group.visible = false; }

  /** Which solo is on, or null. */
  show(name: Solo | null, seed = 0) {
    this.want = name === null ? -1 : SOLOS.indexOf(name);
    if (this.want >= 0) { this.seed.value = seed; this.seedN = Math.floor(seed * 1e6); }
  }
  get showing(): Solo | null { return this.want < 0 ? null : SOLOS[this.want]; }

  /** Every solo's mesh, for building the shaders ahead. */
  prepare(): THREE.Object3D[] { return SOLOS.map((_, i) => this.get(i).mesh); }

  private get(i: number) {
    if (!this.made[i]) {
      const m = this.made[i] = [() => this.clock(), () => this.tomorrow(), () => this.phosphor(), () => this.veils(), () => this.appointment(), () => this.flame(), () => this.hand()][i]();
      m.mesh.traverse(o => { o.frustumCulled = false; o.renderOrder = 2 + i; });
      m.mesh.visible = false;
      this.group.add(m.mesh);
    }
    return this.made[i]!;
  }

  private look = new THREE.Quaternion();
  private e = new THREE.Euler(0, 0, 0, 'YXZ');
  update(n: Now, camera: THREE.Camera, light: number) {
    // The stage follows your gaze, lazily: glance away and it stays, look away and it comes.
    camera.getWorldQuaternion(this.look);
    this.e.setFromQuaternion(this.look); this.e.z = 0;
    this.look.setFromEuler(this.e);
    if (!this.group.visible) this.group.quaternion.copy(this.look); else this.group.quaternion.slerp(this.look, 1 - Math.exp(-n.dt / 0.7));
    this.kick.value = n.kick; this.bass.value += (n.bass - this.bass.value) * (1 - Math.exp(-n.dt / 0.1)); this.now.value = n.s;
    for (let i = 0; i < 12; i++) this.pitch.array[i].x = n.notes[i];
    let any = false;
    for (let i = 0; i < SOLOS.length; i++) {
      const l = this.light[i], to = i === this.want ? light : 0;
      l.value += (to - l.value) * (1 - Math.exp(-n.dt / (to > l.value ? 0.12 : 0.3)));
      if (i !== this.want && !this.made[i]) continue;
      const on = l.value > 0.004 || i === this.want, m = this.get(i);
      m.mesh.visible = on; any ||= on;
      if (on) m.update(n);
    }
    this.group.visible = any;
  }

  private paint = (t: any) => max(this.V.pa.add(this.V.pb.mul(cos(this.V.pc.mul(t).add(this.V.pd).mul(TAU)))), 0.0);
  private glow(): THREE.MeshBasicNodeMaterial {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide, fog: false });
    m.blending = THREE.AdditiveBlending;
    return m;
  }
  private mesh(g: THREE.BufferGeometry, m: THREE.Material) { return new THREE.Mesh(g, m); }

  // ------------------------------------------------------------------ the clock
  private clock() {
    const N = 120, phi = uniform(0), speed = uniform(0), m = this.glow(), flare = uniform(0);
    const n = float(instanceIndex).add(1), k = n.div(N);
    const lit = this.pitch.element(instanceIndex.mod(uint(12))).x;
    const r = float(1).sub(k).mul(0.82).add(0.05);
    const a = varying(lit.mul(1.0), 'vLit');
    m.positionNode = Fn(() => {
      const at = n.mul(phi).fract().mul(TAU).add(0.25 * TAU).add(this.now.mul(0.02));
      // Each dot is drawn out along the arc it has just travelled.
      const len = clamp(n.mul(speed).mul(TAU).mul(0.05), 0, 0.5), size = float(0.009).add(k.oneMinus().mul(0.012)).mul(this.kick.mul(0.35).add(1).add(lit.mul(0.9)));
      const th = at.sub(positionGeometry.x.mul(0.5).add(0.5).mul(len));
      const out = r.add(flare.mul(k).mul(0.7));
      const er = vec2(cos(th), sin(th)), ea = vec2(sin(th).negate(), cos(th));
      const p = er.mul(out.add(positionGeometry.y.mul(size))).add(ea.mul(positionGeometry.x.mul(size)));
      return vec3(p, -1).mul(R);
    })();
    const v = varying(positionGeometry.xy, 'vQ'), kk = varying(k, 'vK');
    m.colorNode = this.paint(kk.mul(0.55).add(this.seed)).mul(smoothstep(1, 0.1, length(v))).mul(a.mul(2.2).add(0.4)).add(vec3(1).mul(smoothstep(0.4, 0, length(v))).mul(a).mul(0.8)).mul(this.light[0]).mul(1.1);
    // Where each phrase leaves the pattern: at p/q the dots stand in q arms, on a drop all in one line.
    const REST = [1 / 4, 1 / 3, 2 / 5, 1 / 2, 3 / 5, 2 / 3, 3 / 4, 5 / 6];
    let stops: { t: number; v: number }[] = [], key = '';
    const build = (n: Now) => {
      const k2 = `${n.score.phrases.length}/${n.lifts.length}`;
      if (k2 === key) return;
      key = k2; stops = [];
      const marks = [...n.score.phrases.map(p => ({ t: p.t, one: false })), ...n.lifts.filter(l => l.size > 0.5).map(l => ({ t: l.t, one: true }))].sort((a, b) => a.t - b.t);
      let v = 0;
      for (const q of marks) {
        const last = stops[stops.length - 1];
        if (last && q.t - last.t < 1.2) { if (q.one) last.v = v = Math.ceil(last.v - 1e-6); continue; }
        const f = v - Math.floor(v), next = REST.find(x => x > f + 0.01);
        v = q.one ? Math.floor(v) + 1 : Math.floor(v) + (next ?? 1 + REST[0]);
        stops.push({ t: q.t, v });
      }
    };
    const at = (s: number) => {
      let i = 0; while (i < stops.length && stops[i].t <= s) i++;
      const a = stops[i - 1] ?? { t: 0, v: 0 }, b = stops[i] ?? { t: a.t + 8, v: a.v + 0.25 };
      return a.v + (b.v - a.v) * smoother((s - a.t) / (b.t - a.t));
    };
    return { mesh: this.mesh(swarm(N), m), update: (n: Now) => {
      build(n);
      phi.value = at(n.s) % 1; speed.value = (at(n.s) - at(n.s - 1 / 60)) * 60;
      const last = n.lifts.filter(l => l.t <= n.s && l.size > 0.5).pop();
      flare.value = last ? Math.exp(-(n.s - last.t) / 0.5) : 0;
    } };
  }

  // ------------------------------------------------------------------ tomorrow
  private tomorrow() {
    const W = 1024, HZ = 20, SPAN = W / HZ, data = new Uint8Array(W * 2 * 4);
    const tex = new THREE.DataTexture(data, W, 2);
    tex.wrapS = THREE.RepeatWrapping; tex.magFilter = tex.minFilter = THREE.LinearFilter;
    const beat = uniform(0.5), beatT = uniform(0), known = uniform(0), gates = uniformArray(Array.from({ length: 4 }, () => new THREE.Vector4(-99, 0, 0, 0)));
    const m = this.glow();
    m.blending = THREE.NormalBlending;
    m.positionNode = vec3(positionGeometry.xy.mul(3.2), -1).mul(R);
    m.colorNode = Fn(() => {
      const q = positionGeometry.xy.mul(3.2).toVar();
      // The shaft bends a little, and more the further off, so you see round into it.
      const r0 = length(q).max(0.02), bend = vec2(sin(this.now.mul(0.21)), cos(this.now.mul(0.17))).mul(0.16);
      q.subAssign(bend.mul(exp(r0.mul(-2.2)))); 
      const r = length(q).max(0.012).toVar(), a = atan(q.y, q.x).toVar();
      // A ring at radius r is the music (D/r - z0)/v seconds from now: it passes the edge as it sounds.
      const D = 0.62, v = 0.5, z0 = D / 0.95;
      const when = (rr: any) => float(D).div(rr).sub(z0).div(v);
      const at = (t: any, row: number) => texture(tex, vec2(this.now.add(t).div(SPAN), row)).level(0);
      const rough = at(when(r), 0.25);
      const t = when(r.div(rough.g.mul(cos(a.mul(3).add(this.now.mul(0.3)))).mul(0.22).add(1))).toVar();
      const f = at(t, 0.25).toVar(), g = at(t, 0.75).toVar(), T = this.now.add(t);
      const wide = fwidth(when(length(q))).max(1e-4);
      const near = smoothstep(0.55, 0.12, wide.div(beat));             // no detail finer than a pixel
      const twist = a.div(TAU).add(t.mul(0.018)).mul(16), bars = T.sub(beatT).div(beat);
      const px = abs(fract(twist).sub(0.5)).mul(2), py = abs(fract(bars).sub(0.5)).mul(2);
      const joint = smoothstep(1, 0.9, px).mul(smoothstep(1, 0.86, py));
      const cell = hash(floor(twist).mod(16).add(16).mod(16).add(floor(bars).mul(37)).add(4000));
      const hue = g.r.add(this.seed);
      // Panels light with the drums, and the kicks are bright hoops coming at you.
      const on = step(cell, f.r.mul(0.9)).mul(near).add(near.oneMinus().mul(f.r).mul(0.5));
      const wall = this.paint(hue).mul(on.mul(joint).mul(0.6).add(0.03)).mul(f.b.mul(0.9).add(0.25));
      const hoop = this.paint(hue.add(0.35)).mul(g.g).mul(1.6).mul(smoothstep(0.7, 1, py).mul(near).add(near.oneMinus().mul(0.3)));
      // The tune: a bright thread along the wall, as far round as the note is high.
      const turn = f.a.mul(1.15).sub(0.33).mul(TAU), da = abs(mod(a.sub(turn).add(Math.PI), TAU).sub(Math.PI));
      const thread = exp(da.mul(da).mul(-260)).add(exp(da.mul(da).mul(-24)).mul(0.16)).mul(smoothstep(0.05, 0.12, f.a));
      const c = wall.add(hoop).add(mix(vec3(1), this.paint(hue.add(0.6)), 0.8).mul(thread).mul(1.1)).toVar();
      // Drops ahead: gates of light, bigger for bigger ones.
      for (let i = 0; i < 4; i++) {
        const G = gates.element(i), w = max(float(0.05), wide.mul(1.2)), x = T.sub(G.x).div(w);
        c.addAssign(mix(vec3(1), this.paint(G.z), 0.45).mul(exp(x.mul(x).negate()).mul(3.5).add(exp(abs(T.sub(G.x)).mul(-1.6)).mul(0.3))).mul(G.y));
      }
      // Nearer is brighter up to the lip, where it sweeps past; past the known song, the dark.
      const fade = exp(t.max(0).mul(-0.075)).mul(smoothstep(-0.55, 0.05, t)).mul(smoothstep(known, known.sub(1.5), T));
      return c.mul(fade).mul(this.kick.mul(0.25).add(1)).mul(this.light[1]);
    })();
    m.opacityNode = this.light[1].clamp(0, 1);
    let upTo = -1, hue = 0, hueOf = new Map<number, number>(), ptr = 0;
    return { mesh: this.mesh(new THREE.PlaneGeometry(2, 2), m), update: (n: Now) => {
      const sc = n.score, env = sc.envelopes, first = Math.floor(n.s * HZ) - 20, end = Math.floor(Math.min(n.frontier, sc.track.durationSec, n.s + SPAN - 4) * HZ);
      if (upTo < first || upTo > end + 40) upTo = first;
      let changed = false;
      for (; upTo < end; upTo++) {
        const t = upTo / HZ, o = (((upTo % W) + W) % W) * 4, sec = sectionAt(sc, t).section, lead = sampleEnvelope(env.leadPitch, t);
        data[o] = 255 * Math.min(1, sampleEnvelope(env.drums, t)); data[o + 1] = 255 * Math.min(1, sampleEnvelope(env.bass, t));
        data[o + 2] = 255 * Math.min(1, sampleEnvelope(env.mix, t)); data[o + 3] = lead > 0 ? Math.max(40, Math.min(255, (lead - 40) * 4.4)) : 0;
        const g = sec?.group ?? 0;
        data[W * 4 + o] = 255 * ((g * 0.27) % 1); data[W * 4 + o + 1] = 0; data[W * 4 + o + 3] = 255;
        changed = true;
      }
      if (changed) {
        while (ptr > 0 && sc.events[Math.min(ptr, sc.events.length - 1)]?.t > first / HZ) ptr--;
        for (; ptr < sc.events.length && sc.events[ptr].t < end / HZ; ptr++) {
          const e = sc.events[ptr];
          if (e.kind === 'kick' && e.t * HZ >= first) data[W * 4 + (Math.round(e.t * HZ) % W) * 4 + 1] = 255 * Math.min(1, 0.4 + e.vel * 0.6);
        }
        tex.needsUpdate = true;
      }
      const b = sc.beats; let i = 0, hi = b.length;
      while (i < hi) { const mid = (i + hi) >> 1; if (b[mid].t <= n.s) i = mid + 1; else hi = mid; }
      if (i > 0 && b[i]) { beat.value = b[i].t - b[i - 1].t; beatT.value = b[i - 1].t; }
      known.value = Math.min(n.frontier, sc.track.durationSec);
      const next = n.lifts.filter(l => l.t > n.s - 1).slice(0, 4);
      for (let k = 0; k < 4; k++) gates.array[k].set(next[k]?.t ?? -99, next[k]?.size ?? 0, k * 0.21, 0);
    } };
  }

  // ------------------------------------------------------------------ phosphor
  private phosphor() {
    const N = 1400, m = this.glow(), A = uniform(new THREE.Vector4(1, 1, 0, 0)), B = uniform(new THREE.Vector4(1, 1, 0, 0)), swap = uniform(0), ph = uniform(0), wob = uniform(0), size = uniform(0.6);
    // Two figures (the chord that was, the chord that is) fade over, drawn as one closed line.
    const point = Fn(([i]: any) => {
      const u = i.div(N).mul(TAU);
      const fig = (F: any) => {
        const x = sin(u.mul(F.x).add(ph)).mul(0.62).add(sin(u.mul(F.z).add(ph.mul(2))).mul(0.3)), y = sin(u.mul(F.y)).mul(0.62).add(cos(u.mul(F.w)).mul(0.3));
        const z = sin(u.mul(F.x.add(F.y)).add(ph)).mul(0.45);
        const c = cos(ph.mul(0.5)), s = sin(ph.mul(0.5));
        return vec3(x.mul(c).add(z.mul(s)).mul(1.25), y, z.mul(c).sub(x.mul(s)));
      };
      const p = mix(fig(A), fig(B), swap).toVar();
      p.xy.mulAssign(float(1).add(p.z.mul(0.35)).mul(size));
      p.addAssign(vec3(normalize(p.xy.add(1e-4)).mul(sin(u.mul(48).add(U.showTime.mul(9))).mul(wob).mul(0.05)), 0));
      return p.xy;
    });
    const i = float(instanceIndex);
    const p0 = varying(point(i), 'vP0'), p1 = varying(point(i.add(1)), 'vP1');
    const S = 0.03;
    const where = varyingProperty('vec2', 'vWh');
    m.positionNode = Fn(() => {
      const a = point(i), b = point(i.add(1)), d = b.sub(a), l = length(d).max(1e-4), t = d.div(l), nn = vec2(t.y.negate(), t.x);
      const p = mix(a, b, positionGeometry.x.mul(0.5).add(0.5)).add(t.mul(positionGeometry.x.mul(S))).add(nn.mul(positionGeometry.y.mul(S)));
      where.assign(p);
      return vec3(p, -1).mul(R);
    })();
    m.colorNode = Fn(() => {
      // The beam: a dot of light, spread along the way it went. Quick strokes are dim, slow corners burn.
      const d = p1.sub(p0), l = length(d).max(1e-4), t = d.div(l), o = where.sub(p0), along = dot(o, t), across = dot(o, vec2(t.y.negate(), t.x));
      const beam = (g: number) => {
        const erf = (x: any) => { const y = x.mul(1.128); return y.div(sqrt(y.mul(y).add(1))); };
        return exp(across.mul(across).div(-2 * g * g)).mul(erf(along.div(g * 1.414)).sub(erf(along.sub(l).div(g * 1.414)))).div(l).mul(0.5);
      };
      const hot = beam(0.0022).mul(0.0065), halo = beam(0.011).mul(0.0022), edge = smoothstep(1, 0.7, abs(positionGeometry.y));
      const c = this.paint(this.seed.mul(0.4));
      return c.mul(hot.mul(2.6).add(halo.mul(1.4))).add(vec3(1).mul(hot.mul(hot)).mul(0.22)).mul(edge).mul(this.kick.mul(0.7).add(0.9)).mul(this.light[2]);
    })();
    // Intervals as the whole-number ratios the ear hears in them.
    const RATIO = [[1, 1], [15, 16], [8, 9], [5, 6], [4, 5], [3, 4], [5, 7], [2, 3], [5, 8], [3, 5], [4, 7], [8, 15]];
    let last = '';
    return { mesh: this.mesh(swarm(N), m), update: (n: Now) => {
      const ev = n.score.events, held: number[] = [];
      let i = 0, hi = ev.length; while (i < hi) { const mid = (i + hi) >> 1; if (ev[mid].t <= n.s) i = mid + 1; else hi = mid; }
      for (let k = Math.max(0, i - 60); k < i && held.length < 4; k++) { const e = ev[k]; if (e.kind === 'note' && e.pitch !== null && e.t + Math.max(0.3, e.dur) > n.s) held.push(Math.round(e.pitch)); }
      held.sort((a, b) => a - b);
      if (held.length > 1) {
        const f = RATIO[(held[1] - held[0]) % 12], g = RATIO[((held[2] ?? held[1] + 7) - held[0]) % 12], key = `${f}${g}`;
        if (key !== last && swap.value > 0.98) { last = key; A.value.copy(B.value); B.value.set(f[0], f[1], g[0] * 2, g[1] * 2); swap.value = 0; }
      }
      swap.value += (1 - swap.value) * (1 - Math.exp(-n.dt / 0.12)); if (swap.value > 0.985) swap.value = 1;
      const P = n.score.phrases; let k = 0; while (k < P.length && P[k].t <= n.s) k++;
      const a = P[k - 1]?.t ?? 0, b = P[k]?.t ?? a + 8;
      ph.value = -TAU * (1 - smoother((n.s - a) / (b - a))) + Math.PI / 4;
      const lead = sampleEnvelope(n.score.envelopes.leadPitch, n.s);
      wob.value += ((lead > 0 ? 1 : 0.1) - wob.value) * (1 - Math.exp(-n.dt / 0.1));
      size.value = 0.72 + 0.12 * n.bass + 0.06 * n.kick;
    } };
  }

  // ------------------------------------------------------------------ veils
  private veils() {
    const fold = uniform(0.4), turn = uniform(0), m = this.glow(), focus = uniform(0);
    const g = new THREE.InstancedBufferGeometry(), pl = new THREE.PlaneGeometry(2, 2, 260, 150);
    g.index = pl.index; g.setAttribute('position', pl.getAttribute('position')); g.instanceCount = 3;
    const light = varyingProperty('float', 'vLight'), tone = varyingProperty('float', 'vTone');
    m.positionNode = Fn(() => {
      const id = float(instanceIndex), s = positionGeometry.xy.mul(vec2(2.1, 1.35)).toVar();
      const gx = float(0).toVar(), gy = float(0).toVar(), xx = float(0).toVar(), yy = float(0).toVar(), xy = float(0).toVar(), hill = float(0).toVar();
      // A smooth hill made of slow waves, with its slopes and curvatures worked out exactly.
      const waves = [[1.3, 0.7, 0.10, 0.5], [-0.8, 1.7, -0.13, 0.34], [2.3, -1.2, 0.09, 0.17], [-1.9, -2.5, 0.16, 0.11], [3.6, 1.1, -0.2, 0.055]];
      waves.forEach(([kx, ky, w, amp], i) => {
        const c = cos(turn.mul(i % 2 ? 0.3 : -0.4).add(id.mul(1.9 + i))), sn = sin(turn.mul(i % 2 ? 0.3 : -0.4).add(id.mul(1.9 + i)));
        const ax = c.mul(kx).sub(sn.mul(ky)), ay = sn.mul(kx).add(c.mul(ky));
        const th = s.x.mul(ax).add(s.y.mul(ay)).add(U.showTime.mul(w)).add(this.seed.mul(20 + i * 7)), S = sin(th).mul(amp), C = cos(th).mul(amp);
        hill.addAssign(S); gx.addAssign(C.mul(ax)); gy.addAssign(C.mul(ay));
        xx.subAssign(S.mul(ax).mul(ax)); yy.subAssign(S.mul(ay).mul(ay)); xy.subAssign(S.mul(ax).mul(ay));
      });
      // Coming to focus: the hill becomes a lens over your gaze.
      const lens = focus.mul(0.8), A = fold.mul(id.mul(0.22).add(0.75)).mul(focus.oneMinus().mul(0.7).add(0.3));
      const X = s.x.add(A.mul(gx)).sub(lens.mul(s.x)), Y = s.y.add(A.mul(gy)).sub(lens.mul(s.y));
      const det = A.mul(xx).add(1).sub(lens).mul(A.mul(yy).add(1).sub(lens)).sub(A.mul(xy).mul(A.mul(xy)));
      light.assign(float(1).div(abs(det).max(0.045)));
      tone.assign(hill.mul(0.16).add(id.mul(0.13)).add(this.seed));
      const rim = smoothstep(1, 0.55, max(abs(positionGeometry.x), abs(positionGeometry.y)));
      light.mulAssign(rim);
      return vec3(X, Y, id.mul(-0.02).sub(1)).mul(R);
    })();
    m.colorNode = this.paint(tone).mul(light.mul(0.05).add(pow(light.mul(0.075), 2).mul(0.5)).min(3)).mul(this.kick.mul(0.25).add(1)).mul(this.light[3]);
    return { mesh: this.mesh(g, m), update: (n: Now) => {
      fold.value += (0.35 + 0.55 * n.pads + 0.2 * n.bass - fold.value) * (1 - Math.exp(-n.dt / 2.5));
      turn.value += n.dt * (0.12 + 0.1 * n.pads);
      const next = n.lifts.find(l => l.t > n.s), left = next ? next.t - n.s : 99;
      const f = left < 2.4 ? smoother(1 - left / 2.4) : 0;
      focus.value = f > focus.value ? f : focus.value * Math.exp(-n.dt / 0.5);
    } };
  }

  // ------------------------------------------------------------------ the appointment
  private appointment() {
    const N = 48000, CALLS = 16, m = this.glow();
    const calls = uniformArray(Array.from({ length: CALLS }, () => new THREE.Vector4(0, 0, -99, 0)));
    const drop = uniform(-99), form = uniform(0), spin = uniform(0);
    const id = float(instanceIndex), h1 = hash(instanceIndex), h2 = hash(instanceIndex.add(uint(77777))), h3 = hash(instanceIndex.add(uint(155555))), h4 = hash(instanceIndex.add(uint(200003)));
    const warm = varyingProperty('float', 'vWarm'), hue = varyingProperty('float', 'vHue');
    m.positionNode = Fn(() => {
      const t = U.showTime;
      // Adrift: on slow loops round the twelve notes, which pull harder while they sound.
      const c = instanceIndex.mod(uint(12)), act = this.pitch.element(c).x;
      const ca = float(c).div(12).mul(TAU).add(t.mul(0.05));
      const home = vec3(cos(ca).mul(0.75), sin(ca).mul(0.45), sin(ca.mul(2)).mul(0.3));
      const wide = pow(h1, 0.6).mul(act.oneMinus().mul(0.42).add(0.2)), w = t.mul(h2.mul(0.5).add(0.25)).add(h3.mul(TAU));
      const p = home.add(vec3(cos(w).mul(wide), sin(w.mul(1.31).add(h4.mul(6))).mul(wide), sin(w.mul(0.77)).mul(wide))).toVar();
      const speed = float(0).toVar();
      // Called: a sixteenth of the dust sets off for each coming note, and is there as it sounds: the
      // smoothest way there is to arrive at rest at a given time. Then it bursts and drifts home.
      const call = calls.element(instanceIndex.div(uint(12)).mod(uint(CALLS)));
      const u = this.now.sub(call.z.sub(1.15)).div(1.15).clamp(0, 1), go = u.mul(u).mul(u.mul(-2).add(3));
      const after = this.now.sub(call.z).max(0), ring = h1.mul(TAU), away = smoothstep(0.5, 2.4, after);
      const size = float(0.05).add(after.mul(0.28).div(after.mul(0.8).add(1))).add(h2.mul(0.02));
      const petals = cos(ring.mul(5)).mul(0.25).add(1);
      const seat = vec3(call.x.add(cos(ring).mul(size).mul(petals)), call.y.add(sin(ring).mul(size).mul(petals)), h3.sub(0.5).mul(0.05));
      p.assign(mix(p, seat, go.mul(away.oneMinus())));
      speed.assign(go.mul(away.oneMinus()));
      // The drop: all of it, one form, complete on the beat.
      const v = this.now.sub(drop.sub(4)).div(4).clamp(0, 1), all = smoothstep(h4.mul(0.55), h4.mul(0.4).add(0.6), v);
      const since = this.now.sub(drop).max(0), gone = smoothstep(2.5, 7, since);
      const y = h1.mul(2).sub(1), la = h2.mul(TAU), rr = sqrt(float(1).sub(y.mul(y)));
      const ball = vec3(rr.mul(cos(la)), y, rr.mul(sin(la))), tube = h1.mul(TAU);
      const knot = la.mul(2), kr = cos(la.mul(3)).mul(0.38).add(0.72);
      const torus = vec3(cos(knot).mul(kr), sin(knot).mul(kr), sin(la.mul(3)).mul(0.4)).add(vec3(cos(tube), sin(tube), cos(tube.add(la))).mul(0.075));
      const star = ball.mul(pow(abs(sin(la.mul(2.5)).mul(rr)), 3).mul(0.9).add(0.35));
      const f0 = select(form.lessThan(0.5), torus, select(form.lessThan(1.5), ball.mul(sin(y.mul(18).add(t)).mul(0.05).add(0.62)), star)).toVar();
      const cs = cos(spin), sn = sin(spin);
      const f = vec3(f0.x.mul(cs).add(f0.z.mul(sn)), f0.y, f0.z.mul(cs).sub(f0.x.mul(sn))).mul(this.kick.mul(0.07).add(0.95)).mul(since.mul(0.05).add(1));
      p.assign(mix(p, f, all.mul(gone.oneMinus())));
      speed.assign(max(speed, all.mul(gone.oneMinus())));
      warm.assign(speed.mul(0.8).add(act.mul(0.4)).add(exp(since.mul(-2.5)).mul(step(0.001, since)).mul(1.5)).add(exp(after.mul(-5)).mul(step(0.0001, after)).mul(1.6)));
      hue.assign(float(c).div(12).mul(0.35).add(all.mul(y).mul(0.2)).add(this.seed));
      const deep = p.z.mul(0.4).add(1), s = float(0.0022).add(h3.mul(0.0022)).mul(deep.mul(0.6).add(0.4)).mul(warm.mul(0.3).add(1));
      return vec3(p.xy.mul(deep).add(positionGeometry.xy.mul(s)), -1).mul(R);
    })();
    const q = varying(positionGeometry.xy, 'vQ');
    m.colorNode = mix(this.paint(hue), this.paint(hue.add(0.3)).add(0.25), warm.clamp(0, 1).mul(0.7)).mul(smoothstep(1, 0, length(q))).mul(warm.mul(0.5).add(0.22)).mul(this.light[4]);
    const g = swarm(N);
    let slot = 0, seen = -1;
    return { mesh: this.mesh(g, m), update: (n: Now) => {
      g.instanceCount = Math.round(N * [0.25, 0.45, 0.75, 1][QUALITY.level]);
      if (n.s < seen - 2 || n.s > seen + 0.5) { seen = n.s; for (const c of calls.array) c.z = -99; }
      const until = Math.min(n.s + 1.15, n.frontier), ev = n.score.events;
      let i = 0, hi = ev.length; while (i < hi) { const mid = (i + hi) >> 1; if (ev[mid].t <= seen) i = mid + 1; else hi = mid; }
      for (; i < ev.length && ev[i].t <= until; i++) {
        const e = ev[i];
        if (e.kind !== 'note' || e.pitch === null || e.stem === 'bass') continue;
        const x = Math.sin(e.pitch * 2.39 + this.seedN) * 0.95, c = calls.array[slot++ % CALLS];
        c.set(x, THREE.MathUtils.clamp((e.pitch - 66) * 0.026, -0.5, 0.5), e.t, 0);
      }
      seen = Math.max(seen, until);
      const next = n.lifts.find(l => l.size > 0.45 && l.t > n.s - 7 && (l.t > n.s ? l.t - n.s < 4 : true));
      const to = next?.t ?? -99;
      if (to !== drop.value) { drop.value = to; form.value = Math.floor(Math.abs(Math.sin(to * 12.9 + this.seedN)) * 3); }
      spin.value += n.dt * (0.35 + n.kick * 1.6);
    } };
  }

  // ------------------------------------------------------------------ flame
  private flame() {
    const N = 220000, m = new THREE.PointsNodeMaterial({ transparent: true, depthWrite: false, depthTest: false, fog: false });
    m.blending = THREE.AdditiveBlending;
    const A = uniformArray(Array.from({ length: 4 }, () => new THREE.Vector4())), B = uniformArray(Array.from({ length: 4 }, () => new THREE.Vector4()));
    const open = uniform(1), petals = uniform(5);
    const tone = varyingProperty('float', 'vTone'), lit = varyingProperty('float', 'vLit');
    m.positionNode = Fn(() => {
      const id = uint(vertexIndex), p = vec2(hash(id), hash(id.add(uint(300007)))).mul(2).sub(1).toVar(), c = hash(id.add(uint(600011))).toVar(), r2 = float(0).toVar();
      const act = float(0).toVar();
      for (let i = 0; i < 13; i++) {
        const j = int(hash(id.add(uint(i * 230003 + 11))).mul(4)).toVar();
        const a = A.element(j), b = B.element(j);
        const q = vec2(a.x.mul(p.x).add(a.y.mul(p.y)).add(b.x), a.z.mul(p.x).add(a.w.mul(p.y)).add(b.y)).toVar();
        r2.assign(dot(q, q));
        // Four ways to bend the plane: a sine, a swirl, an inversion, and our own petals.
        const sine = sin(q.mul(1.5)), sw = vec2(q.x.mul(sin(r2)).sub(q.y.mul(cos(r2))), q.x.mul(cos(r2)).add(q.y.mul(sin(r2))));
        const inv = q.div(r2.add(0.18)).mul(0.8), pet = q.mul(cos(atan(q.y, q.x).mul(petals)).mul(0.45).add(1));
        const v = select(j.equal(0), sine, select(j.equal(1), sw, select(j.equal(2), inv, pet)));
        p.assign(mix(q.mul(0.45), v, open));
        c.assign(mix(c, float(j).div(3), 0.45));
        act.assign(mix(act, b.z, 0.35));
      }
      tone.assign(c); lit.assign(act);
      return vec3(p.mul(0.72), -1).mul(R);
    })();
    m.colorNode = this.paint(tone.mul(0.6).add(this.seed)).mul(lit.mul(1.5).add(0.45)).mul(open.mul(open).mul(0.42).add(0.12)).mul(this.kick.mul(0.35).add(1)).mul(this.light[5]);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(N * 3), 3));
    const mesh = new THREE.Points(g, m);
    let t = 0;
    const act = [0, 0, 0, 0];
    return { mesh, update: (n: Now) => {
      g.setDrawRange(0, Math.round(N * [0.2, 0.4, 0.7, 1][QUALITY.level]));
      t += n.dt * (0.1 + 0.25 * n.bass);
      const h = (k: number) => { const x = Math.sin(k * 12.9898 + this.seedN * 0.61) * 43758.5453; return x - Math.floor(x); };
      for (let j = 0; j < 4; j++) {
        // Each of the four lights with its own three notes of the scale.
        const a = Math.max(n.notes[j], n.notes[j + 4], n.notes[j + 8]); act[j] = Math.max(a, act[j] * Math.exp(-n.dt / 0.3));
        const th = h(j) * TAU + t * (j % 2 ? 1 : -1) * (0.5 + h(j + 9)), k = 0.62 + 0.3 * h(j + 20), sk = 0.75 + 0.5 * h(j + 30);
        A.array[j].set(Math.cos(th) * k, -Math.sin(th) * k * sk, Math.sin(th) * k, Math.cos(th) * k * sk);
        const w = t * 0.7 + j * 1.7;
        B.array[j].set((h(j + 40) - 0.5) * 1.5 + Math.sin(w) * 0.18, (h(j + 50) - 0.5) * 1.1 + Math.cos(w * 0.9) * 0.18, act[j], 0);
      }
      petals.value = 3 + Math.floor(h(77) * 5);
      const next = n.lifts.find(l => l.t > n.s), left = next ? next.t - n.s : 99;
      const to = left < 6 ? 0.25 + 0.6 * (left / 6) ** 0.7 : 1; // (folds as the drop nears, opens on it)
      open.value += (to - open.value) * (1 - Math.exp(-n.dt / (to > open.value ? 0.14 : 0.5)));
    } };
  }

  // ------------------------------------------------------------------ the hand
  private hand() {
    const STAMPS = 40, LEVELS = 7, CELLS = 12, MIRRORS = 8, m = this.glow();
    const stamps = uniformArray(Array.from({ length: STAMPS }, () => new THREE.Vector4(0, 0, -99, 0))), folds = uniform(4), run = uniform(0);
    const id = instanceIndex, cell = id.mod(uint(CELLS)), rest = id.div(uint(CELLS)), lev = rest.mod(uint(LEVELS)), rest2 = rest.div(uint(LEVELS)), mir = rest2.mod(uint(MIRRORS)), st = rest2.div(uint(MIRRORS));
    const S = stamps.element(st), age = this.now.sub(S.z), L = float(lev);
    const step7 = varying(L, 'vL'), dim = varyingProperty('float', 'vDim'), hue = varying(S.w, 'vHue');
    m.positionNode = Fn(() => {
      // A pattern of seven levels, one opening out of the last: cells on a rose.
      const a = float(cell).div(CELLS).mul(TAU).add(L.mul(0.13)), k = floor(S.w.mul(5)).add(2);
      const rad = L.mul(0.034).mul(abs(cos(a.mul(k).mul(0.5))).mul(0.75).add(0.35));
      const at = S.xy.add(vec2(cos(a), sin(a)).mul(rad)).toVar();
      // In mirrors: round the gaze, every other one flipped.
      const f = float(mir), turn = f.div(2).floor().mul(TAU).div(folds.div(2).max(1));
      at.assign(vec2(at.x.mul(select(f.mod(2).lessThan(0.5), float(1), float(-1))), at.y));
      at.assign(vec2(at.x.mul(cos(turn)).sub(at.y.mul(sin(turn))), at.x.mul(sin(turn)).add(at.y.mul(cos(turn)))));
      // On a coarse grid, for the sake of 1984.
      const G = 0.0165; at.assign(at.div(G).round().mul(G));
      const born = L.mul(0.06), alive = step(born, age).mul(smoothstep(born.add(1.5), born.add(0.9), age)).mul(step(f, folds.sub(0.5)));
      dim.assign(smoothstep(born.add(1.5), born.add(0.2), age));
      return vec3(at.add(positionGeometry.xy.mul(G * 0.46).mul(alive)), -1).mul(R);
    })();
    // The colours run through the shapes while the shapes stand still.
    const c = fract(step7.add(floor(run)).div(7));
    m.colorNode = mix(this.paint(c.mul(0.5).add(hue.mul(0.3)).add(this.seed)), vec3(1.1), step(0.85, c)).mul(step(0.08, c)).mul(dim.mul(0.7).add(0.06)).mul(this.light[6]);
    const g = swarm(STAMPS * MIRRORS * LEVELS * CELLS);
    let slot = 0, seen = -1, px = 0.4, py = 0, pt = -1, trail = 0;
    const where = (e: ScoreEvent) => { const a = (e.pitch ?? 60) * 0.7 + this.seedN % 7; return [0.5 + 0.38 * Math.sin(a), THREE.MathUtils.clamp(((e.pitch ?? 66) - 66) * 0.024, -0.42, 0.42)]; };
    const put = (x: number, y: number, t: number, h: number) => { stamps.array[slot++ % STAMPS].set(x, y, t, h); };
    return { mesh: this.mesh(g, m), update: (n: Now) => {
      if (n.s < seen - 0.1 || n.s > seen + 0.5) { seen = n.s; for (const c of stamps.array) c.z = -99; }
      const ev = n.score.events, lead = (e: ScoreEvent) => e.kind === 'note' && e.pitch !== null && e.stem !== 'bass';
      let i = 0, hi = ev.length; while (i < hi) { const mid = (i + hi) >> 1; if (ev[mid].t <= seen) i = mid + 1; else hi = mid; }
      for (; i < ev.length && ev[i].t <= n.s; i++) if (lead(ev[i])) { [px, py] = where(ev[i]); pt = ev[i].t; put(px, py, pt, 0.2 + ((ev[i].pitch! % 12) / 12) * 0.8); }
      // On the way to the next note: a light touch every sixteenth of a second or so.
      let k = i; while (k < ev.length && k < i + 40 && !lead(ev[k])) k++;
      const nx = ev[k];
      if (nx && nx.t < n.frontier && nx.t - n.s < 1.5 && n.s - trail > 0.11) {
        const [tx, ty] = where(nx), u = smoother((n.s - pt) / Math.max(0.05, nx.t - pt));
        if (n.s > pt + 0.08) put(px + (tx - px) * u, py + (ty - py) * u, n.s, 0.05);
        trail = n.s;
      }
      if (trail > n.s) trail = n.s;
      seen = n.s;
      const next = n.lifts.find(l => l.t > n.s), left = next ? next.t - n.s : 99;
      folds.value = left < 2 ? 8 : left < 6 ? 6 : 4;
      run.value += n.dt * (8 + 10 * n.bass);
    } };
  }
}
