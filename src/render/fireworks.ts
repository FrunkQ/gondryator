// @ts-nocheck -- TSL node typings are too strict for swizzles and number arguments.
// Fireworks, in three dimensions: a display all round you, a hundred and more metres off, that plays the song.
//
// Nothing here is a picture of a firework. A shell is one line of numbers (where, when, which kind, how big, which colours,
// its own seed), and the card works out from it where each of its stars is at any moment: thrown out, slowed by the air,
// pulled down. So a star's trail is simply where it was a moment ago, and a shell costs the same however it looks.
//
// Who plays what: the song's big moments, its snares and its bar lines burst shells high up (their rockets leave early, and
// burst on the hit: cues.ts); each kick throws up a pair of fans of sparks from the ground, a long way apart; and each note
// of the tune is a small shell, as high as the note is. Each part of a song keeps its own kinds of shell, and brings them
// back bigger each time it returns. Every burst has its own centre, far off, so that the view as a whole never rushes at you.
import * as THREE from 'three/webgpu';
import {
  Fn, attribute, uniformArray, uniform, varying, positionGeometry, cameraPosition, cameraWorldMatrix, vec2, vec3, vec4, float, int, mix, max, abs, exp, pow, dot, cross, sin, cos, floor, fract,
  length, normalize, smoothstep, step, select, hash,
} from 'three/tsl';
import { soft } from './noise';
import { copies, glowing, type Forms, type Scene3 } from './solid-forms';
import { fireworkCues } from './cues';
import { sectionAt, type Score } from '../score/types';

/** Shells at once, and stars in each. */
const SHELLS = 36, STARS = 300, RISE = 1.35, TAU = Math.PI * 2;
/** The kinds of shell. How fast the air slows its stars, how hard they fall (m/s2), how long they live (s), how long their trails are (s); then how golden it is, whether it changes colour, how much it crackles at the end, and how hard its stars twinkle. */
const KINDS: Record<string, [number, number, number, number, number, number, number, number]> = {
  peony: [1.9, 6, 2.7, 0.16, 0, 1, 0, 0], chrysanthemum: [1.5, 5, 2.7, 0.55, 0.1, 1, 0, 0.2], willow: [0.95, 6.5, 4.6, 1.15, 1, 0, 0.15, 0.7], palm: [1.3, 8, 2.9, 0.6, 0.75, 0, 0.3, 0.3],
  saturn: [1.8, 4.5, 2.9, 0.24, 0, 0, 0, 0], crossette: [1.6, 5, 2.3, 0.3, 0.15, 0, 0.4, 0], salvo: [1.6, 5, 3.3, 0.3, 0, 1, 0, 0], blossom: [1.7, 4, 3.2, 0.3, 0, 1, 0, 0.1],
  bees: [1.5, 3, 2.9, 0.34, 0.35, 0, 0, 0.3], crown: [0.7, 7, 6.2, 1.9, 1, 0, 0.25, 0.9], crackle: [1.7, 5, 3.4, 0.2, 0.5, 0, 1, 0.2], mine: [1.5, 11, 1.5, 0.22, 0.25, 0, 0, 0.3],
};
const NAMES = Object.keys(KINDS), kindOf = (n: string) => NAMES.indexOf(n);
/** What the parts of a song choose between: three kinds each. */
const SETS = [['peony', 'saturn', 'chrysanthemum'], ['blossom', 'crossette', 'peony'], ['palm', 'crackle', 'chrysanthemum'], ['saturn', 'bees', 'blossom'], ['crossette', 'palm', 'willow']];
const roll = (k: number) => { const x = Math.sin(k * 127.1 + 3.7) * 43758.5453; return x - Math.floor(x); };

export class Shells {
  /** Where it bursts (m), and how long ago (s; below 0, its rocket is on its way). */ at = uniformArray(Array.from({ length: SHELLS }, () => new THREE.Vector4(0, -900, 0, 99)));
  /** Its kind, how far it throws (m), its colour, its own number. */ is = uniformArray(Array.from({ length: SHELLS }, () => new THREE.Vector4()));
  /** How long until its stars burst again (s), how bright it is, whether it has a rocket. */ has = uniformArray(Array.from({ length: SHELLS }, () => new THREE.Vector4(0.5, 1, 1, 0)));
  /** The way you look (radians): half of them go up there. */ yaw = 0;
  private big = 0; private small = 0; private until = -1; private ptr = 0; private last = -1e9; private n = 0; private lastNote = -9; private lastKick = -9;
  /** Hold to one kind (for trying it out). */ only: string | null = null;

  /** Light the fuse of one. The last third of the places are kept for the small ones, so that a run of notes never puts out a big one. */
  private send(s: number, t: number, kind: string, a: number, high: number, far: number, size: number, hue: number, again: number, bright: number, rocket: boolean, small = false) {
    const B = Math.floor(SHELLS * 0.62), i = small ? B + (this.small++ % (SHELLS - B)) : this.big++ % B;
    this.at.array[i].set(Math.sin(a) * far, high, -Math.cos(a) * far, s - t); this.is.array[i].set(kindOf(small ? kind : this.only ?? kind), size, hue, roll(this.n++ + t)); this.has.array[i].set(again, bright, rocket ? 1 : 0, 0);
  }
  /** `hit`: told of each big burst as it happens (which way, how hard), to light up the land. */
  update(s: number, dt: number, score: Score, frontier: number, floor_: number, hit: (a: number, size: number, ago: number) => void) {
    const A = this.at.array, ev = score.events;
    if (s < this.last - 0.05 || s > this.last + 1) { for (const a of A) a.w = 99; this.until = s - 0.01; this.ptr = 0; while (this.ptr < ev.length && ev[this.ptr].t < s) this.ptr++; this.lastNote = this.lastKick = -9; }
    this.last = s;
    for (let i = 0; i < SHELLS; i++) { const a = A[i], was = a.w; a.w += dt; if (was < 0 && a.w >= 0 && this.has.array[i].z > 0) hit(Math.atan2(a.x, -a.z), this.is.array[i].y / 50, a.w); }
    const to = Math.min(s + RISE + 0.1, frontier);
    if (to > this.until + 0.2) {
      for (const c of fireworkCues(score, this.until, to)) {
        const { section } = sectionAt(score, c.t + 0.01), P = score.sections, group = section?.group ?? section?.label ?? 0, times = section ? P.filter(x => x.t <= section.t && (x.group ?? x.label) === group).length : 1, first = P.findIndex(x => (x.group ?? x.label) === group);
        const set = SETS[(Math.max(0, first) + score.sections.length) % SETS.length], grow = 1 + Math.min(4, times - 1) * 0.12, k = Math.round(c.t * 8), beat = score.beats.find(b => b.t > c.t + 0.3)?.t ?? c.t + 0.5, hue = roll(k) * 0.6;
        const drop = c.why === 'drop', many = drop ? 7 : c.shells >= 3 ? 5 : c.shells;
        for (let i = 0; i < many; i++) {
          // (A salvo opens like a hand, the same on the left as on the right, its middle one the biggest.)
          const side = many > 1 ? i - (many - 1) / 2 : 0, wide = many > 1 ? 0.5 : 0, a = this.yaw + (many > 1 ? side * wide : this.n % 2 ? (roll(k + 0.3) - 0.5) * 1.5 : roll(k + 0.7) * TAU), mid = many > 1 && side === 0;
          const kind = drop ? (mid ? 'crown' : Math.abs(side) === 1 ? 'salvo' : Math.abs(side) === 3 ? 'willow' : 'crackle') : many > 1 ? (mid ? (c.why === 'section' ? 'willow' : 'salvo') : set[Math.abs(side) % 3]) : c.why === 'downbeat' ? set[2] : set[k % 2];
          this.send(s, c.t + Math.abs(side) * 0.07, kind, a, floor_ + 105 + (mid ? 50 : roll(k + i) * 55) - Math.abs(side) * 6, 185 + roll(k + i * 3.1) * 55, (mid ? (drop ? 150 : 100) : many > 1 ? 70 : 58 + roll(k + i * 7) * 24) * grow, hue + Math.abs(side) * 0.13, Math.max(0.3, Math.min(0.75, beat - c.t)), 1, true);
        }
      }
      this.until = to;
    }
    for (; this.ptr < ev.length && ev[this.ptr].t <= s + 0.02 && ev[this.ptr].t < frontier; this.ptr++) {
      const e = ev[this.ptr]; if (e.t < s - 0.1) continue;
      if (e.kind === 'kick' && e.t - this.lastKick > 0.3) { this.lastKick = e.t; const a = this.yaw + 0.55 + roll(this.n) * 0.5; for (const x of [a, 2 * this.yaw - a]) this.send(s, e.t, 'mine', x, floor_ - 1, 120, 40 + e.vel * 26, roll(Math.floor(e.t / 4)) * 0.6, 1, 0.75, false, true); }
      else if (e.kind === 'note' && e.stem !== 'bass' && e.pitch !== null && e.t - this.lastNote > 0.21) { this.lastNote = e.t; this.send(s, e.t, 'peony', this.yaw + (((this.n * 0.618) % 1) - 0.5) * 2.6, floor_ + 30 + Math.max(0, Math.min(1, (e.pitch - 45) / 45)) * 85, 205, 15 + e.vel * 12, (e.pitch % 12) / 12, 1, 0.8, false, true); }
    }
  }
}

export function fireworks(F: Forms, S: Scene3, on: any): THREE.Mesh[] {
  const H = F.shells, T1 = uniformArray(NAMES.map(n => new THREE.Vector4(...KINDS[n].slice(0, 4)))), T2 = uniformArray(NAMES.map(n => new THREE.Vector4(...KINDS[n].slice(4)))), gold = vec3(1, 0.6, 0.2), K = (n: string) => kindOf(n);
  const right = cameraWorldMatrix.mul(vec4(1, 0, 0, 0)).xyz, over = cameraWorldMatrix.mul(vec4(0, 1, 0, 0)).xyz;
  const ball = (i: any, n: any) => { const y = float(1).sub(i.add(0.5).mul(2).div(n)), r = y.mul(y).oneMinus().max(0).sqrt(), a = i.mul(2.39996); return vec3(cos(a).mul(r), y, sin(a).mul(r)); };
  const is = (k: any, n: string) => step(abs(k.sub(K(n))), 0.5), gone = (k: any, t: any) => t.max(0).mul(k).negate().exp().oneMinus();

  // ---- The stars. Each is a ribbon from where it is to where it was, always turned to face you.
  const LONG = 5, A: number[] = []; for (let s = 0; s < SHELLS; s++) for (let i = 0; i < STARS; i++) A.push(s, i, roll(i * 1.3 + s), roll(i * 2.7 + s * 5));
  const m = glowing(), a = attribute('aA', 'vec4'), y = positionGeometry.y, x = positionGeometry.x, V = varying(vec2(x, y), 'vU');
  const at = H.at.element(int(a.x)), me = H.is.element(int(a.x)), has = H.has.element(int(a.x)), phys = T1.element(int(me.x)), look = T2.element(int(me.x)), i = a.y, age = at.w, life = phys.z.mul(a.z.mul(0.3).add(0.8));
  /** Where a star is, `t` seconds after the burst. */
  const where = Fn(([t]: any) => {
    const k = me.x, seed = me.w, R = me.y, N = STARS, arm = i.mod(12), rank = floor(i.div(12)).div(N / 12), ring = step(i, 139.5);
    const many = select(k.sub(K('palm')).abs().lessThan(0.5), float(12), select(k.sub(K('salvo')).abs().lessThan(0.5), float(12), select(k.sub(K('crossette')).abs().lessThan(0.5), float(N / 4), float(N)))), which = select(many.lessThan(13), arm, select(many.lessThan(N - 1), floor(i.div(4)), i));
    const d = ball(which, many).toVar(), fast = mix(float(0.94), float(1.04), a.z).toVar(), ang = i.mul(TAU / 140);
    d.assign(mix(d, mix(ball(i, float(N)), vec3(cos(ang), 0, sin(ang)), ring), is(k, 'saturn'))); fast.assign(mix(fast, mix(float(0.42), float(1), ring), is(k, 'saturn')));
    // (A mine throws up, not out; a palm's arms go up a little before they droop; a flower has petals, and no two have the same.)
    d.assign(mix(d, normalize(vec3(d.x.mul(0.42), d.y.abs().add(1.1), d.z.mul(0.42))), is(k, 'mine'))); fast.assign(mix(fast, a.z.mul(0.75).add(0.35), is(k, 'mine')));
    d.y.addAssign(is(k, 'palm').mul(0.28)); fast.assign(mix(fast, rank.mul(0.5).add(0.5), is(k, 'palm'))); fast.assign(mix(fast, a.z.mul(0.35).add(0.68), is(k, 'willow').add(is(k, 'crown'))));
    const petals = floor(seed.mul(4)).add(2), lat = d.y.clamp(-1, 1).asin(), lon = d.z.atan(d.x); fast.assign(mix(fast, sin(lon.mul(petals)).mul(cos(lat.mul(floor(seed.mul(37).mod(3)).mul(2).add(1)))).abs().mul(0.75).add(0.3), is(k, 'blossom')));
    // (A peony keeps a heart of another colour.)
    fast.assign(mix(fast, fast.mul(0.45), is(k, 'peony').mul(step(i.mod(4), 0.5))));
    const p = d.mul(fast).mul(R).mul(gone(phys.x, t)).toVar(), u = normalize(cross(d, vec3(0.31, 0.5, 0.81))), v = cross(d, u);
    // They burst again: a salvo into twelve small ones, a crossette's stars each into a cross.
    const t2 = t.sub(has.x), b2 = gone(float(2.4), t2), q = i.mod(4).mul(TAU / 4).add(floor(i.div(4)));
    p.addAssign(ball(floor(i.div(12)), float(N / 12)).mul(R).mul(0.4).mul(b2).mul(is(k, 'salvo'))); p.addAssign(u.mul(cos(q)).add(v.mul(sin(q))).mul(R).mul(0.34).mul(b2).mul(is(k, 'crossette')));
    const w = t.mul(a.w.mul(5).add(7)).add(a.z.mul(TAU)); p.addAssign(u.mul(cos(w)).add(v.mul(sin(w))).mul(R).mul(0.085).mul(t.min(1)).mul(is(k, 'bees')));
    // Tilted every way: only a ring and a flower would show it.
    const c = seed.mul(23), tilt = is(k, 'saturn').add(is(k, 'blossom')), e = vec3(p.x, p.y.mul(cos(c)).sub(p.z.mul(sin(c))), p.y.mul(sin(c)).add(p.z.mul(cos(c)))), fell = phys.y.mul(t.sub(gone(phys.x, t).div(phys.x))).div(phys.x);
    return mix(p, e, tilt).sub(vec3(0, fell, 0)).add(at.xyz);
  });
  const then = age.sub(y.mul(phys.w).mul(smoothstep(0, 0.6, age))).max(0), here = varying(vec3(0), 'vC'), fade = varying(float(0), 'vF');
  m.positionNode = Fn(() => {
    const p = where(then).toVar(), before = where(then.sub(0.03).max(0)), after = where(then.add(0.03)), go = after.sub(before).add(vec3(0, 1e-4, 0)), eye = p.sub(cameraPosition), far = length(eye), along = normalize(go.sub(eye.mul(dot(go, eye).div(far.mul(far))))), sideways = normalize(cross(along, eye));
    const part = age.div(life), alive = step(0, age).mul(step(part, 1)).mul(step(0.001, on)), wide = far.mul(mix(0.0068, 0.004, y)).mul(mix(float(0.75), float(1), smoothstep(15, 50, me.y))).mul(alive);
    // Its colour. White hot as it bursts, then its own, perhaps another halfway, and at last an ember.
    const own = S.paint(S.hue.add(me.z)), other = S.paint(S.hue.add(me.z).add(0.42)), heart = is(me.x, 'peony').mul(step(i.mod(4), 0.5)).max(is(me.x, 'saturn').mul(step(139.5, i))), inner = smoothstep(0.4, 0.55, part).mul(look.y).max(heart), c = mix(mix(own, other, inner), gold, look.x).toVar();
    c.assign(mix(c, vec3(1, 0.22, 0.04), smoothstep(0.72, 1, part).mul(0.7))); c.assign(mix(c, vec3(1, 0.95, 0.85), exp(age.mul(-6)).mul(0.85)));
    const beat_ = hash(floor(age.mul(17).add(a.w.mul(9))).mul(37).add(i).add(a.x.mul(211))), twinkle = mix(float(1), beat_.mul(beat_).mul(2.4), look.w.mul(smoothstep(0.35, 0.7, part))), spark = step(0.8, hash(floor(age.mul(26)).mul(53).add(i.mul(3)).add(a.x.mul(97)))).mul(smoothstep(0.45, 0.6, part)).mul(look.z);
    // (Before they burst again many fly as one, and would be far too bright.)
    const packed = mix(float(1), mix(float(0.22), float(1), smoothstep(0, 0.16, age.sub(has.x))), is(me.x, 'salvo').max(is(me.x, 'crossette').mul(0.75))), again = exp(age.sub(has.x).max(0).mul(-9)).mul(step(has.x, age)).mul(is(me.x, 'salvo').max(is(me.x, 'crossette')));
    here.assign(c.mul(part.mul(part).mul(part).oneMinus().max(0)).mul(twinkle).mul(2.3).add(vec3(1, 0.93, 0.8).mul(spark.mul(3.4).mul(step(y, 0.3)).add(again.mul(0.8)))).mul(packed).mul(has.y).mul(mix(float(1), smoothstep(0, 0.9, age).mul(0.65).add(0.35), look.x))); fade.assign(pow(y.oneMinus(), 1.6));
    return p.add(sideways.mul(x).mul(wide)).add(along.mul(mix(wide, wide.negate(), y)));
  })();
  m.colorNode = (() => { const d = V.x.mul(V.x), core = exp(d.mul(-11)).mul(1.15).add(exp(d.mul(-3)).mul(0.22)).mul(smoothstep(1, 0.7, abs(V.x))).mul(smoothstep(0, 0.1, V.y)); return here.mul(core).mul(fade).mul(on).mul(S.light); })();
  const strip = new THREE.PlaneGeometry(2, 1, 1, LONG).translate(0, 0.5, 0), stars = new THREE.Mesh(copies(strip, { aA: A }), m);

  // ---- The rockets, going up slower and slower, each dropping sparks.
  const rm = glowing(), ra = attribute('aA', 'vec4'), rt = H.at.element(int(ra.x)), rh = H.has.element(int(ra.x)), rs = H.is.element(int(ra.x)), sd = rs.w;
  const path = (u: any) => { const w = u.clamp(0, 1), k = w.oneMinus(); return mix(vec3(rt.x.mul(0.9), S.floor, rt.z.mul(0.9)), rt.xyz, k.mul(k).oneMinus()).add(vec3(rt.z, 0, rt.x.negate()).mul(sin(w.mul(9).add(sd.mul(40))).mul(0.004).mul(w))); };
  rm.positionNode = Fn(() => { const u = rt.w.div(RISE).add(1), v = u.sub(y.mul(0.34)), p = path(v), go = path(v.add(0.02)).sub(path(v.sub(0.02))).add(vec3(0, 1e-3, 0)), eye = p.sub(cameraPosition), w = length(eye).mul(0.0042).mul(step(0, u)).mul(step(v.sub(1.12), 0)).mul(rh.z).mul(step(0.001, on)); return p.add(normalize(cross(go, eye)).mul(x).mul(w)); })();
  const ru = varying(rt.w.div(RISE).add(1), 'vR'), rk = varying(vec2(sd, rs.z), 'vK'); rm.colorNode = Fn(() => { const d = V.x.mul(V.x), drop = hash(floor(V.y.mul(46).sub(ru.mul(60))).add(900).add(floor(rk.x.mul(700)))), head = smoothstep(0.09, 0, V.y); return mix(gold, S.paint(S.hue.add(rk.y)), 0.25).mul(exp(d.mul(-9)).mul(drop.mul(drop).mul(1.5).add(0.15)).mul(pow(V.y.oneMinus(), 2))).add(vec3(1, 0.9, 0.7).mul(exp(d.mul(-14))).mul(head)).mul(smoothstep(1.1, 0.98, ru)).mul(on).mul(S.light).mul(0.9); })();
  const one: number[] = []; for (let s = 0; s < SHELLS; s++) one.push(s, 0, 0, 0); const rockets = new THREE.Mesh(copies(new THREE.PlaneGeometry(2, 1, 1, 18).translate(0, 0.5, 0), { aA: one }), rm);

  // ---- The flash of each, and its smoke, which hangs there lit by it.
  const fm = glowing(), fa = attribute('aA', 'vec4'), fp = H.at.element(int(fa.x)), fi = H.is.element(int(fa.x)), fh = H.has.element(int(fa.x)), old = varying(fp.w, 'vT'), fk = varying(vec4(fi.z, fi.w, T2.element(int(fi.x)).x, fh.y), 'vK'), fq = varying(positionGeometry.xy.mul(2), 'vQ');
  fm.positionNode = (() => { const live = step(0, fp.w).mul(step(fp.w, 3)).mul(step(0.001, on)), size = fi.y.mul(mix(1.1, 2.1, gone(float(2), fp.w))).mul(live); return fp.xyz.add(vec3(0, fp.w.mul(-1.2), 0)).add(right.mul(positionGeometry.x).add(over.mul(positionGeometry.y)).mul(size)); })();
  fm.colorNode = Fn(() => { const d = length(fq), edge = smoothstep(1, 0.35, d), c = mix(S.paint(S.hue.add(fk.x)), gold, fk.z), puff = soft(fq.mul(0.21).add(fk.y.mul(7)).add(vec2(old.mul(0.006), 0))), smoke = pow(puff.r, 1.5).mul(puff.g.mul(0.8).add(0.3)); return vec3(1, 0.93, 0.82).mul(exp(d.mul(d).mul(-60))).mul(exp(old.mul(-8))).mul(1.6).add(c.mul(exp(d.mul(-3.2))).mul(exp(old.mul(-3.2))).mul(0.34)).add(c.mul(0.8).add(0.05).mul(smoke).mul(exp(old.mul(-0.95))).mul(0.8)).mul(edge).mul(fk.w).mul(on).mul(S.light); })();
  const flashes = new THREE.Mesh(copies(new THREE.PlaneGeometry(1, 1), { aA: one }), fm);
  return [flashes, rockets, stars];
}
