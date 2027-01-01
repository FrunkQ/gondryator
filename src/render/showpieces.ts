// @ts-nocheck -- TSL node typings are too strict for swizzles and number arguments.
// Showpieces: small worlds made of nothing but arithmetic, in the tradition of the one-page shaders people share.
//
// Each is written once, as an answer to one question: looking from `ro` along `rd`, what colour is it? That is all a
// headset needs to stand it in a room (each eye asks from its own place, so it has true depth: vr/src/solos.ts), and all
// a flat screen needs to hang it in front of you (ask from one place for every pixel). So there is one definition, and
// it is up to whoever draws it where the questions come from. Nothing here knows about headsets, pages or cameras.
//
//   the jelly     seven lobes of something soft, one to each pair of notes, that swell and run together as they sound
//   the lantern   a carved ball of endless passages, lit from the middle; each kick sends a shell of light out through it
//   the puzzle    a box that folds into smaller boxes: it turns itself to a new answer on every phrase, and opens for a drop
//   the jar       a thunderstorm you could put on a shelf: its lightning is the snare, its glow the tune
//   the windows   five round windows hung in the air, each with somewhere else behind it that goes on for ever
//
// All are made to be comfortable: the outline of each stays where it is, and nothing flows towards you.
// They write only TSL that both WebGPU and WebGL2 can run. (The website doesn't show them yet.)
import {
  Fn, If, Loop, Break, vec2, vec3, vec4, float, int, mix, max, min, abs, exp, log, pow, dot, cross, sin, cos, floor, fract, sqrt, length, normalize, reflect, smoothstep, step, select, clamp, mod,
} from 'three/tsl';
import { softSharp } from './noise';

/** What a showpiece may know of the music. All are nodes. */
export interface Hears {
  /** The twelve note names' loudness now: `note(i)`. */ note: (i: any) => any;
  /** A clock that never jumps (seconds). */ t: any;
  kick: any; snare: any; bass: any;
  /** Seconds since each of the last four kicks (vec4). */ kicks: any;
  /** The last four snares' places in the jar (xyz), and how bright each still is (w): `flash(i)`. */ flash: (i: any) => any;
  /** How far through its turns the puzzle is (whole numbers land on phrases). */ turns: any;
  /** 0 shut .. 1 open: closes up before a drop and opens on it. */ open: any;
  /** 0..1, chosen afresh each time it comes on. */ seed: any;
  /** A colour of the scene's palette. */ paint: (x: any) => any;
}
export interface Showpiece {
  name: string;
  /** The parts of a song it suits. */ suits: string[];
  /** In a room: how far off, and its radius (metres). */ far: number; big: number;
  /**
   * Light (rgb) and how solid it is (a), looking from `ro` along `rd` (unit length); everything is inside a ball of
   * radius 1 round the origin, which the ray enters at `t0` and leaves at `t1`. `px`: how wide a dot is, per unit of distance.
   */
  see: (ro: any, rd: any, t0: any, t1: any, px: any, H: Hears) => any;
}

const TAU = Math.PI * 2;
const spin = (p: any, a: any) => { const c = cos(a), s = sin(a); return vec2(p.x.mul(c).sub(p.y.mul(s)), p.x.mul(s).add(p.y.mul(c))); };
const melt = (a: any, b: any, k: number) => { const h = max(float(k).sub(abs(a.sub(b))), 0).div(k); return min(a, b).sub(h.mul(h).mul(k * 0.25)); };
const LAMP = normalize(vec3(0.35, 0.82, 0.45));

/** March `map` and give (distance, how much of the dot is covered). */
const march = (map: (p: any) => any, ro: any, rd: any, t0: any, t1: any, px: any, steps: number, careful = 1) => {
  const t = t0.toVar(), nearest = float(1e3).toVar(), at = t0.toVar(), hit = float(0).toVar();
  Loop(steps, () => {
    const d = map(ro.add(rd.mul(t))).toVar(), wide = t.mul(px);
    If(d.div(wide).lessThan(nearest), () => { nearest.assign(d.div(wide)); at.assign(t); });
    If(d.lessThan(wide.mul(0.5)), () => { hit.assign(1); Break(); });
    t.addAssign(d.mul(careful)); If(t.greaterThan(t1), () => { Break(); });
  });
  return { t: select(hit.greaterThan(0.5), t, at).toVar(), cover: select(hit.greaterThan(0.5), 1, smoothstep(1.6, 0.4, nearest)).toVar() };
};
const slope = (map: (p: any) => any, p: any, e = 0.002) => {
  const a = vec3(1, -1, -1), b = vec3(-1, -1, 1), c = vec3(-1, 1, -1), d = vec3(1, 1, 1);
  return normalize(a.mul(map(p.add(a.mul(e)))).add(b.mul(map(p.add(b.mul(e))))).add(c.mul(map(p.add(c.mul(e))))).add(d.mul(map(p.add(d.mul(e))))));
};

const jelly: Showpiece = {
  name: 'the jelly', suits: ['verse', 'chorus', 'breakdown'], far: 9, big: 4.8,
  see: (ro, rd, t0, t1, px, H) => {
    const lobes = Array.from({ length: 7 }, (_, i) => {
      const a = i * 2.39996, w = H.t.mul(0.21 + i * 0.031).add(i * 1.9).add(H.seed.mul(6)), loud = i < 6 ? max(H.note(i * 2), H.note(i * 2 + 1)) : H.bass;
      const at = i < 6 ? vec3(Math.cos(a) * 0.4, (i / 5 - 0.5) * 0.72, Math.sin(a) * 0.4).add(vec3(sin(w), sin(w.mul(1.3)), cos(w.mul(0.9))).mul(0.15)) : vec3(0, sin(w).mul(0.1), 0);
      return { at: at.toVar(), r: loud.mul(i < 6 ? 0.13 : 0.1).add(i < 6 ? 0.15 : 0.26).toVar(), loud: loud.toVar() };
    });
    const map = (p: any) => { let d = null; for (const l of lobes) { const x = length(p.sub(l.at)).sub(l.r); d = d ? melt(d, x, 0.3) : x; } return d.add(sin(p.x.mul(11).add(H.t)).mul(sin(p.y.mul(13).sub(H.t.mul(0.8)))).mul(sin(p.z.mul(12).add(H.t.mul(0.6)))).mul(H.kick.mul(0.012).add(0.006))); };
    const m = march(map, ro, rd, t0, t1, px, 44, 0.9), p = ro.add(rd.mul(m.t)).toVar(), out = vec4(0).toVar();
    If(m.cover.greaterThan(0.001), () => {
      const n = slope(map, p).toVar(), face = abs(dot(n, rd)).toVar(), r = reflect(rd, n).toVar();
      // Light from the lobe nearest, seen through the skin, and how thick it is from here.
      const inner = vec3(0).toVar(); lobes.forEach((l, i) => { const q = p.sub(l.at), near = exp(dot(q, q).mul(-9)); inner.addAssign(H.paint(H.seed.add(i * 0.085)).mul(near).mul(l.loud.mul(3.6).add(0.3))); });
      const thick = map(p.add(rd.mul(0.16))).negate().max(0).mul(5).min(1);
      // A soap film's colours go by the angle you see it at; and a room's worth of soft lamps to shine in it.
      const film = H.paint(face.mul(1.1).add(n.y.mul(0.25)).add(H.seed).add(0.35)), strip = smoothstep(0.55, 0.9, sin(r.y.mul(7).add(r.x.mul(2))).mul(0.5).add(0.5)).mul(smoothstep(-0.1, 0.6, r.y));
      const edge = pow(face.oneMinus(), 3);
      out.assign(vec4(inner.mul(thick.mul(0.7).add(0.45)).add(film.mul(edge.mul(0.9).add(0.07))).add(film.add(0.3).mul(strip).mul(0.38)).add(pow(max(dot(r, LAMP), 0), 90).mul(2.2)), 1).mul(m.cover));
    });
    return out;
  },
};

const lantern: Showpiece = {
  name: 'the lantern', suits: ['intro', 'verse', 'chorus', 'drop'], far: 10, big: 3.8,
  see: (ro, rd, t0, t1, px, H) => {
    const K = 8.5, turn = H.t.mul(0.07).add(H.seed.mul(6));
    const into = (p: any) => { const q = spin(p.xz, turn); return vec3(q.x, p.y, q.y); };
    const map = (p: any) => {
      const q = into(p).mul(K), g = dot(sin(q), cos(q.zxy)), r = length(p);
      return max(max(abs(g).sub(mix(0.42, 0.2, H.open)).div(K * 1.55), r.sub(0.97)), float(0.3).sub(r));
    };
    const heart = length(cross(ro, rd)), m = march(map, ro, rd, t0, t1, px.mul(1.5), 38, 1.1), p = ro.add(rd.mul(m.t)).toVar(), r = length(p).toVar();
    // The shells of light on their way out: one to a kick, gone by the time they reach the skin.
    const shells = (x: any) => { let s = float(0); for (const c of ['x', 'y', 'z', 'w']) { const age = H.kicks[c]; s = s.add(exp(abs(x.sub(age.mul(1.5).add(0.12))).mul(-15)).mul(exp(age.mul(-2.6)))); } return s; };
    const out = vec4(0).toVar();
    If(m.cover.greaterThan(0.001), () => {
      const n = slope(map, p).toVar(), q = p.div(r), inward = max(dot(n, q.negate()), 0), ring = int(clamp(q.y.mul(0.5).add(0.5), 0, 0.999).mul(12)), note = H.note(ring);
      const warm = H.paint(r.mul(0.45).add(H.seed)), cold = H.paint(r.mul(0.3).add(H.seed).add(0.45));
      const c = warm.mul(inward.mul(0.8).add(0.16)).div(r.mul(r).mul(1.9).add(0.16)).mul(H.bass.mul(1.1).add(0.85))
        .add(mix(warm, vec3(1), 0.35).mul(shells(r)).mul(2.1)).add(cold.mul(note.mul(smoothstep(0.5, 1, r)).mul(1.1)))
        .add(cold.mul(max(dot(n, LAMP), 0).mul(0.16).add(pow(abs(dot(n, rd)).oneMinus(), 3).mul(0.25))));
      out.assign(vec4(c, 1).mul(m.cover));
    });
    // The lamp in the middle, glowing through every gap that leads to it.
    const clear = select(m.cover.greaterThan(0.5), smoothstep(-0.25, 0.1, dot(p, rd)), 1);
    return out.add(vec4(mix(H.paint(H.seed), vec3(1), 0.5).mul(exp(heart.mul(-7)).mul(H.bass.mul(1.3).add(H.kick.mul(1.5)).add(0.5))).mul(clear), 0));
  },
};

const puzzle: Showpiece = {
  name: 'the puzzle', suits: ['verse', 'chorus', 'drop', 'outro'], far: 11, big: 4.2,
  see: (ro, rd, t0, t1, px, H) => {
    // Turned a little more at every phrase, and folded about the middle four times over.
    const a1 = H.turns.mul(Math.PI / 4).add(0.5), a2 = H.turns.mul(Math.PI / 6).add(H.seed.mul(3)), gap = H.open.mul(0.19).add(0.16).add(H.kick.mul(0.012));
    const c1 = cos(a1).toVar(), s1 = sin(a1).toVar(), c2 = cos(a2).toVar(), s2 = sin(a2).toVar(), G = gap.toVar(), A = H.t.mul(0.16).toVar();
    const S = 1.16, fold = (p0: any) => {
      const r0 = spin(p0.xz.mul(S), A), p = vec3(r0.x, p0.y.mul(S), r0.y).toVar(), id = float(0).toVar(); let s = 1;
      for (let i = 0; i < 4; i++) {
        id.addAssign(step(p.x, 0).add(step(p.y, 0).mul(2)).add(step(p.z, 0).mul(4)).mul(i * 1.7 + 1));
        p.assign(abs(p).sub(vec3(G, G.mul(1.05), G.mul(0.95)).mul(s)));
        p.assign(i % 2 ? vec3(p.x.mul(c2).sub(p.z.mul(s2)), p.y, p.x.mul(s2).add(p.z.mul(c2))) : vec3(p.x.mul(c1).sub(p.y.mul(s1)), p.x.mul(s1).add(p.y.mul(c1)), p.z)); s *= 0.56;
      }
      return { p, id };
    };
    const box = (p: any) => { const q = abs(p).sub(0.052); return length(max(q, 0)).add(min(max(q.x, max(q.y, q.z)), 0)).sub(0.008); };
    const map = (p: any) => box(fold(p).p).div(S);
    const m = march(map, ro, rd, t0, t1, px.mul(1.6), 34, 1), p = ro.add(rd.mul(m.t)).toVar(), out = vec4(0).toVar();
    If(m.cover.greaterThan(0.001), () => {
      const n = slope(map, p, 0.0015).toVar(), f = fold(p), which = mod(floor(f.id), 12), loud = H.note(int(which)).toVar(), q = abs(f.p).div(0.06);
      // Light along the edges of every small box (the two biggest of its three sides both near the rim).
      const mid = q.x.add(q.y).add(q.z).sub(max(q.x, max(q.y, q.z))).sub(min(q.x, min(q.y, q.z))), line = smoothstep(0.72, 0.95, mid);
      const shade = clamp(map(p.add(n.mul(0.06))).div(0.06), 0, 1) , col = H.paint(which.mul(0.05).add(H.seed));
      const lit = max(dot(n, LAMP), 0).mul(0.5).add(n.y.mul(0.1)).add(0.17), r = reflect(rd, n);
      out.assign(vec4(col.mul(lit).mul(shade).mul(1.5).add(col.mul(loud).mul(line.mul(2.4).add(0.5))).add(H.paint(which.mul(0.05).add(H.seed).add(0.4)).mul(line).mul(H.kick.mul(1.2).add(0.4))).add(pow(max(dot(r, LAMP), 0), 40).mul(shade).mul(0.8)), 1).mul(m.cover));
    });
    return out;
  },
};

const jar: Showpiece = {
  name: 'the jar', suits: ['intro', 'breakdown', 'verse', 'outro'], far: 8, big: 3,
  see: (ro, rd, t0, t1, px, H) => {
    const N = 26, dt = t1.sub(t0).div(N).toVar(), sum = vec3(0).toVar(), thru = float(1).toVar(), t = t0.add(dt.mul(0.5)).toVar(), drift = H.t.mul(0.012);
    const tune = Array.from({ length: 4 }, (_, i) => max(H.note(i), max(H.note(i + 4), H.note(i + 8))).toVar());
    Loop(N, () => {
      const p = ro.add(rd.mul(t)).toVar(), r = length(p);
      // Two looks at a flat cloud, crossed, make a solid one; a finer pair frays its edges.
      const a = softSharp(p.xy.mul(0.34).add(vec2(drift, H.seed))).r, b = softSharp(p.zy.mul(0.31).add(vec2(H.seed, drift.negate()))).g, c = softSharp(p.xz.mul(0.95).add(drift.mul(2))).r;
      const body = a.add(b).mul(0.5).add(c.sub(0.5).mul(0.42)).add(0.2).sub(dot(p, p).mul(0.36)), d = smoothstep(0.48, 0.72, body).mul(smoothstep(0.96, 0.78, r)).toVar();
      If(d.greaterThan(0.004), () => {
        const light = vec3(0.012, 0.016, 0.03).add(H.paint(H.seed.add(0.5)).mul(p.y.mul(0.8).add(0.6)).mul(0.34)).toVar();
        for (let i = 0; i < 4; i++) { const f = H.flash(i), q = p.sub(f.xyz); light.addAssign(vec3(0.75, 0.85, 1.2).mul(f.w).div(dot(q, q).mul(22).add(0.16))); }
        tune.forEach((v, i) => { const q = p.sub(vec3(Math.cos(i * 1.57 + 0.4) * 0.45, (i - 1.5) * 0.22, Math.sin(i * 1.57 + 0.4) * 0.45)); light.addAssign(H.paint(H.seed.add(i * 0.14)).mul(v).mul(0.85).div(dot(q, q).mul(16).add(0.22))); });
        const k = exp(d.mul(dt).mul(-17)); sum.addAssign(light.mul(thru).mul(k.oneMinus()).mul(1.6)); thru.mulAssign(k);
      });
      t.addAssign(dt); If(thru.lessThan(0.02), () => { Break(); });
    });
    // The glass: nearly nothing straight on, and a bright line where you look along it.
    const g = ro.add(rd.mul(t0)), n = normalize(g), face = abs(dot(n, rd)), r = reflect(rd, n), pane = smoothstep(0.93, 0.97, sin(r.x.mul(3).add(r.z.mul(2)))).mul(smoothstep(0.1, 0.5, r.y)), soft = smoothstep(0, 0.12, face);
    return vec4(sum.add(H.paint(H.seed.add(0.2)).mul(0.6).add(0.3).mul(pow(face.oneMinus(), 4).mul(0.6).add(pane.mul(0.22)).add(0.008)).mul(soft)), thru.oneMinus());
  },
};

export const SHOWPIECES: Showpiece[] = [jelly, lantern, puzzle, jar];

/**
 * What is behind round window number `which` (0, 1 or 2 kinds), looking from `ro` along `rd`; the window is the circle of
 * radius 1 at z = 0, and behind it is -z. None of it moves except its light.
 */
export const beyond = (ro: any, rd: any, which: any, H: Hears) => {
  const out = vec3(0).toVar(), t = ro.z.div(rd.z.negate()).toVar(), t0 = t.toVar(), glow = vec3(0).toVar();
  const halls = (p: any) => {   // Columns for ever, on a floor like a mirror
    const c = floor(p.xz.div(1.5)), q = fract(p.xz.div(1.5)).sub(0.5).mul(1.5), flute = sin(p.y.mul(9)).mul(0.012);
    return { d: min(length(q).sub(0.13).add(flute), float(1.9).sub(abs(p.y.sub(0.55)))), c };
  };
  const beads = (p: any) => { const c = floor(p.div(1.3)), q = fract(p.div(1.3)).sub(0.5).mul(1.3); return { d: length(q).sub(0.19), c: c.xz.add(c.y.mul(vec2(3, 5))) }; };
  const steps = (p: any) => {   // Blocks like a city seen from a balcony, each as tall as its note is loud
    const c = floor(p.xz.div(0.9)), q = abs(fract(p.xz.div(0.9)).sub(0.5)).mul(0.9).sub(0.31), k = fract(sin(dot(c, vec2(12.9898, 78.233))).mul(43758.5453)), h = H.note(int(k.mul(11.99))).mul(0.75).add(k.mul(0.9)).sub(1.45);
    const a = max(q.x, q.y), b = p.y.sub(h), d = length(max(vec2(a, b), 0)).add(min(max(a, b), 0));
    return { d: min(d, max(float(0.19).sub(a), p.y.sub(0.25))), c }; // (never a step past the next block, which may be taller)
  };
  const lamp = (c: any) => H.note(int(mod(abs(c.x.mul(5).add(c.y.mul(7))), 12)));
  const go = (world: any, n: number, far: number, tint: number, careful: number) => {
    const hit = float(0).toVar();
    Loop(n, () => {
      const w = world(ro.add(rd.mul(t))), d = w.d.toVar(); If(d.lessThan(t.mul(0.003)), () => { hit.assign(1); Break(); });
      glow.addAssign(H.paint(H.seed.add(tint).add(w.c.x.mul(0.07))).mul(lamp(w.c)).mul(exp(d.mul(-9))).mul(0.05).mul(exp(t.sub(t0).mul(-0.13))));
      t.addAssign(max(d.mul(careful), 0.004)); If(t.sub(t0).greaterThan(far), () => { Break(); });
    });
    const p = ro.add(rd.mul(t)).toVar(), w = world(p), e = 0.004, n_ = normalize(vec3(world(p.add(vec3(e, 0, 0))).d, world(p.add(vec3(0, e, 0))).d, world(p.add(vec3(0, 0, e))).d).sub(w.d)), v = lamp(w.c);
    const col = H.paint(H.seed.add(tint).add(w.c.x.mul(0.07)).add(p.y.mul(0.06))), mist = exp(t.sub(t0).mul(-0.17)), back = H.paint(H.seed.add(tint).add(0.45)).mul(rd.y.mul(0.3).add(0.3)).mul(H.bass.mul(0.35).add(0.12));
    out.assign(mix(back, col.mul(max(dot(n_, LAMP), 0).mul(0.3).add(0.06).add(v.mul(0.9))).add(pow(abs(dot(n_, rd)).oneMinus(), 3).mul(0.2)), mist.mul(hit)).add(glow));
  };
  If(which.lessThan(0.5), () => { go(halls, 40, 22, 0, 0.9); }).ElseIf(which.lessThan(1.5), () => { go(beads, 36, 20, 0.25, 0.95); }).Else(() => { go(steps, 52, 20, 0.5, 0.95); });
  return out;
};
