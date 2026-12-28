// @ts-nocheck -- TSL node typings are too strict for swizzles and number arguments.
// The rooms the record player stands in. Each new part of the song has a room of its own, and a part that comes
// back brings its room back. As a part ends, the room curls up into a ball and spins off into infinity, gone on the
// first beat of the next one. In a breakdown there is no room: the Minterator is all round you, and the next room
// comes spinning in out of the distance to swallow you exactly on the drop.
//
// How it curls: the view is a sphere, so its directions are flattened onto a plane (a stereographic projection about
// a point ahead), turned and scaled there, and folded back. The whole room fits in a disc that shrinks to nothing.

import * as THREE from 'three/webgpu';
import {
  Fn, If, uniform, positionWorld, cameraPosition, vec2, vec3, vec4, float, mix, max, min, abs, exp, pow, dot, cross, sin, cos, atan, asin,
  normalize, length, smoothstep, step, sign, fract, floor, hash, fwidth, clamp, select, mx_noise_float,
} from 'three/tsl';
import type { Pack } from '../packs/types';
import type { Score, Section } from '../score/types';
import type { GazeSource } from './spawner';
import { QUALITY } from './quality';
import { U } from './shaders';
import { Visualiser } from './visualiser';

/** Where every room keeps its main light, so the shine on the record stays put as the rooms change. */
export const LAMP = new THREE.Vector3(0.34, 0.3, -0.89).normalize();
/** Where a room spins off to: ahead and up, over the oncoming groove. */
const FAR = new THREE.Vector3(-0.16, 0.36, -1).normalize();
/** Seconds a room takes to go. */
const GO = 1.9;
const LOUNGE = 0, CLUB = 1, GLASS = 2, ORBIT = 3, NOWHERE = 4, ADRIFT = 5;
/** What each room throws on the record: low and high walls, the lamp's glow, the window's, and the key light. */
const LIGHT = [
  { lo: [0.03, 0.017, 0.012], hi: [0.012, 0.012, 0.028], lamp: [1.0, 0.55, 0.24], win: [0.08, 0.14, 0.3], key: [1.0, 0.72, 0.42] },
  { lo: [0.03, 0.006, 0.05], hi: [0.004, 0.012, 0.05], lamp: [0.75, 0.7, 1.0], win: [0.5, 0.03, 0.34], key: [0.82, 0.62, 1.0] },
  { lo: [0.22, 0.105, 0.055], hi: [0.05, 0.1, 0.2], lamp: [1.0, 0.6, 0.3], win: [0.1, 0.16, 0.24], key: [1.0, 0.76, 0.54] },
  { lo: [0.05, 0.055, 0.065], hi: [0.012, 0.013, 0.018], lamp: [0.9, 0.95, 1.0], win: [0.1, 0.32, 0.6], key: [0.92, 0.96, 1.0] },
  { lo: [0.05, 0.02, 0.09], hi: [0.02, 0.05, 0.09], lamp: [0.3, 0.3, 0.4], win: [0.2, 0.1, 0.3], key: [0.5, 0.48, 0.6] },
];
const smooth = (x: number) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };

export class Rooms {
  readonly group = new THREE.Group();
  /** How far the cat has an eye open, how hard the speakers are working, and the kick. */
  readonly cat = uniform(0); readonly boom = uniform(0); readonly kick = uniform(0);
  /** The colour of the light the record and the arm stand in. */
  readonly key = uniform(new THREE.Vector3(...LIGHT[0].key));
  private L = { lo: uniform(new THREE.Vector3()), hi: uniform(new THREE.Vector3()), lamp: uniform(new THREE.Vector3()), win: uniform(new THREE.Vector3()) };
  /** The room behind, the one curled up in front of it (-1: none), how tightly it is curled, and how far it has turned. */
  private back = uniform(0); private ball = uniform(-1); private curl = uniform(0); private turn = uniform(0);
  private reveal = uniform(0);
  private show: Visualiser | null = null;
  private pin: number;

  constructor(private pack: Pack, private score: Score, private camera: THREE.PerspectiveCamera) {
    // `?room=club` stays in one of them.
    this.pin = ['lounge', 'club', 'glasshouse', 'orbit', 'nowhere'].indexOf(new URLSearchParams(location.search).get('room') ?? '');
    this.group.add(this.dome());
    this.setScore(score);
  }

  setScore(score: Score) {
    this.score = score;
    if (this.show) this.group.remove(this.show.group);
    this.show = new Visualiser(this.pack, score, this.camera, { reveal: this.reveal, round: true });
    this.show.group.scale.setScalar(3.4);
    this.show.group.visible = false;
    this.group.add(this.show.group);
  }
  /** Built ahead, though nobody can see it yet. */
  get hidden(): THREE.Object3D[] { return this.show ? this.show.meshes : []; }

  // ------------------------------------------------------------------ which room, when
  private roomOf(i: number): number {
    if (this.pin >= 0) return this.pin;
    const S = this.score.sections, sec = S[i];
    if (!sec || i === 0) return LOUNGE;
    if (sec.label === 'breakdown') return NOWHERE;
    if (sec.label === 'outro' && i === S.length - 1) return LOUNGE;
    // Rooms go to parts in the order they first turn up.
    const seen: string[] = [];
    for (let j = 1; j <= i; j++) {
      if (S[j].label === 'breakdown') continue;
      const g = Rooms.part(S[j]);
      if (!seen.includes(g)) seen.push(g);
    }
    return [CLUB, GLASS, ORBIT, LOUNGE][seen.indexOf(Rooms.part(sec)) % 4];
  }
  /** (A drop is never just the chorus again.) */
  private static part(s: Section) { return `${s.group ?? s.label}${s.label === 'drop' ? ' drop' : ''}`; }

  update(s: number, dt: number, gaze: GazeSource, frontier: number, running: boolean) {
    const S = this.score.sections;
    let i = 0;
    if (running) while (i + 1 < S.length && S[i + 1].t <= s) i++;
    const here = running ? this.roomOf(i) : this.pin >= 0 ? this.pin : LOUNGE, next = running && S[i + 1] ? this.roomOf(i + 1) : here;
    const p = here === next || !running ? 0 : Math.max(0, 1 - (S[i + 1].t - s) / GO);
    let mix = 0;
    if (p > 0) {
      // Out of nowhere, a room comes in; otherwise the one you are in goes.
      const coming = here === NOWHERE, k = coming ? 1 - p : p;
      this.back.value = coming ? NOWHERE : next; this.ball.value = coming ? next : here;
      this.curl.value = coming ? 6.8 * k ** 0.7 : 6.8 * k ** 1.7; this.turn.value = (coming ? -1 : 1) * 9 * k ** 1.7;
      mix = coming ? smooth((p - 0.55) / 0.45) : smooth(p / 0.6);
    } else { this.back.value = here; this.ball.value = -1; this.curl.value = 0; }
    const a = LIGHT[here], b = LIGHT[next], put = (u: any, x: number[], y: number[]) => u.value.set(x[0] + (y[0] - x[0]) * mix, x[1] + (y[1] - x[1]) * mix, x[2] + (y[2] - x[2]) * mix);
    put(this.L.lo, a.lo, b.lo); put(this.L.hi, a.hi, b.hi); put(this.L.lamp, a.lamp, b.lamp); put(this.L.win, a.win, b.win); put(this.key, a.key, b.key);
    // The Minterator only works while you can see it (a light machine drifts through plain colour instead: paint()).
    const seen = this.back.value === NOWHERE && QUALITY.level >= 1;
    this.reveal.value = seen ? 1 : 0;
    if (this.back.value === NOWHERE && !seen) this.back.value = ADRIFT;
    if (this.show) {
      this.show.group.visible = seen;
      if (seen) this.show.update(s, dt, gaze, frontier, running);
    }
  }

  // ------------------------------------------------------------------ what the vinyl and the steel mirror
  /** The room seen in a direction, softly: a lamp low ahead, a window on the left, and the walls. */
  light(dir: any, soft: any) {
    const L = this.L, c = max(dot(dir, vec3(LAMP.x, LAMP.y, LAMP.z)), 0);
    const base = mix(L.lo, L.hi, smoothstep(-0.1, 0.8, dir.y));
    const glow = L.lamp.mul(pow(c, 5).mul(0.1).add(pow(c, 40).mul(0.35)).add(smoothstep(0.985, 0.995, c).mul(soft).mul(2)));
    return base.add(glow).add(L.win.mul(pow(max(dot(dir, normalize(vec3(-0.8, 0.38, -0.55))), 0), 24)));
  }

  // ------------------------------------------------------------------ painting them
  private dome() {
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, fog: false, depthWrite: false, transparent: true });
    const out = Fn(() => {
      const dir = normalize(positionWorld.sub(cameraPosition)).toVar();
      // The plane the view is flattened onto: x and y across, and z the way the room goes.
      const F = vec3(FAR.x, FAR.y, FAR.z), X = normalize(cross(F, vec3(0, 1, 0))), Y = cross(X, F);
      const flat = vec2(dot(dir, X), dot(dir, Y)).div(dot(dir, F).add(1.0001)).toVar();
      const c = cos(this.turn), s = sin(this.turn), big = exp(this.curl);
      const q = vec2(flat.x.mul(c).sub(flat.y.mul(s)), flat.x.mul(s).add(flat.y.mul(c))).mul(big).toVar(), r2 = dot(q, q), r = r2.sqrt();
      const bent = X.mul(q.x).add(Y.mul(q.y)).mul(2).add(F.mul(r2.oneMinus())).div(r2.add(1)).toVar();
      const pxA = length(fwidth(dir)).mul(40).max(0.02).toVar(), pxB = length(fwidth(bent)).mul(40).max(0.02).toVar();
      // The ball's edge starts right behind you and closes in.
      const edge = mix(float(60), float(2.4), smoothstep(0, 1.1, this.curl)), soft = fwidth(r).add(edge.mul(0.02));
      const inside = smoothstep(edge.add(soft), edge.sub(soft), r).mul(step(-0.5, this.ball)).toVar();
      const col = vec4(0).toVar();
      If(abs(this.back.sub(NOWHERE)).greaterThan(0.5).and(inside.lessThan(0.999)), () => { col.assign(vec4(this.paint(this.back, dir, pxA), 1)); });
      If(inside.greaterThan(0.001), () => {
        const rim = smoothstep(edge.mul(0.5), edge, r), b = this.paint(this.ball, bent, pxB).mul(rim.mul(0.8).oneMinus()).add(this.key.mul(pow(rim, 9)).mul(1.5));
        // (Far off it is a star: brighter as it shrinks, so it never just winks out.)
        const star = smoothstep(4.6, 6.8, this.curl);
        col.assign(vec4(mix(col.xyz, b.add(star.mul(1.6)), inside), max(col.w, inside)));
      });
      return col;
    })();
    m.colorNode = out.xyz; m.opacityNode = out.w;
    const dome = new THREE.Mesh(new THREE.SphereGeometry(1500, 48, 24), m);
    dome.renderOrder = -5; dome.frustumCulled = false;
    return dome;
  }

  private paint(id: any, dir: any, px: any) {
    const c = vec3(0).toVar(), az = atan(dir.x, dir.z.negate()).mul(57.296).toVar(), el = asin(clamp(dir.y, -1, 1)).mul(57.296).toVar();
    If(id.lessThan(0.5), () => { this.lounge(c, dir, az, el, px); })
      .ElseIf(id.lessThan(1.5), () => { this.club(c, dir, az, el, px); })
      .ElseIf(id.lessThan(2.5), () => { this.glasshouse(c, dir, az, el, px); })
      .ElseIf(id.lessThan(3.5), () => { this.orbit(c, dir, az, el, px); })
      .Else(() => {
        // Bands of colour folding slowly through each other, which cost next to nothing.
        const t = U.showTime.mul(0.25), a = sin(dir.x.mul(3).add(t)).add(sin(dir.y.mul(4).sub(t.mul(1.3)))).add(sin(dir.z.mul(3).add(dir.x.mul(2)).add(t.mul(0.7)))), b = a.add(sin(a.mul(2.2).add(dir.y.mul(5)))).mul(0.32);
        c.assign(cos(vec3(0.0, 0.3, 0.55).add(b).add(U.hue).mul(6.283)).mul(0.5).add(0.5).pow(1.6).mul(this.kick.mul(0.15).add(0.5)).mul(smoothstep(0, 0.12, abs(fract(b.mul(4)).sub(0.5))).mul(0.8).add(0.2)));
      });
    return c;
  }

  /** The cat, at rest at the origin, facing right. `y` is up from its paws. */
  private drawCat(c: any, x: any, y: any, fill: any, dark: any) {
    const body = min(length(vec2(x.mul(0.42), y)).sub(2.6), min(length(vec2(x.sub(6.6), y.sub(0.6))).sub(1.9), min(
      max(abs(x.sub(5.5)).add(y.sub(3.2).mul(0.6)).sub(0.75), y.sub(1.5).negate()), max(abs(x.sub(7.7)).add(y.sub(3.2).mul(0.6)).sub(0.75), y.sub(1.5).negate()))));
    c.assign(mix(c, dark, fill(body.sub(sin(U.showTime.mul(1.1)).mul(0.08)))));
    const eye = length(vec2(abs(x.sub(6.7)).sub(0.72), y.sub(0.75).div(this.cat.mul(0.9).add(0.08)))).sub(0.4);
    c.assign(mix(c, vec3(0.75, 1.0, 0.3).mul(this.cat.mul(1.4).add(0.05)), fill(eye).mul(smoothstep(0.02, 0.1, this.cat))));
  }

  /** The listening room: a lamp, a blue night in the window, a sofa with a cat on it, and the loudspeakers behind you. */
  private lounge(c: any, dir: any, az: any, el: any, px: any) {
    const fill = (sd: any) => smoothstep(px, px.negate(), sd);
    const box = (x: any, y: any, w: number, h: number, r: number) => { const p = max(vec2(abs(x).sub(w - r), abs(y).sub(h - r)), 0); return length(p).sub(r); };
    const V3 = (a: number[]) => vec3(...(a as [number, number, number])), l = LIGHT[LOUNGE], k = max(dot(dir, vec3(LAMP.x, LAMP.y, LAMP.z)), 0);
    c.assign(mix(V3(l.lo), V3(l.hi), smoothstep(-0.1, 0.8, dir.y)).add(V3(l.lamp).mul(pow(k, 5).mul(0.1).add(pow(k, 40).mul(0.35)))).add(V3(l.win).mul(pow(max(dot(dir, normalize(vec3(-0.8, 0.38, -0.55))), 0), 24))));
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
    c.assign(mix(c, vec3(1.0, 0.56, 0.22).mul(pleat).mul(float(1.5).sub(abs(ly.add(1.5)).mul(0.11))), fill(shade)));
    // Furniture as far hills: a sofa, a plant, and a cat along the top of the sofa. It opens an eye on the drop.
    const dark = vec3(0.02, 0.011, 0.012), sx = az.add(8);
    const sofa = min(min(box(sx, el.sub(1), 25, 5.6, 2.5), box(abs(sx).sub(24.5), el.sub(1.5), 4, 6.8, 2.8)), 99);
    this.drawCat(c, az.add(16), el.sub(7.6), fill, dark);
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
    cone(-8.5, 9.6, this.boom); cone(7.5, 4.6, this.kick.mul(0.8)); cone(15.5, 2.3, U.hat);
  }

  /** The club: a mirror ball, coloured beams in the haze, a wall of lights playing the bands, and the crowd. */
  private club(c: any, dir: any, az: any, el: any, px: any) {
    const fill = (sd: any) => smoothstep(px, px.negate(), sd), t = U.showTime, pink = vec3(1.0, 0.08, 0.5), cyan = vec3(0.05, 0.6, 1.0);
    c.assign(mix(vec3(0.05, 0.008, 0.07), vec3(0.004, 0.008, 0.03), smoothstep(-5, 60, el)));
    // The wall of lights, ahead and behind: columns as high as the sound is loud, like the front of an amplifier.
    const col = floor(az.div(4)), lx = fract(az.div(4)).sub(0.5), row = floor(el.div(2.6)), ly = fract(el.div(2.6)).sub(0.5), n = hash(col.add(200));
    const high = this.boom.mul(5).mul(n.mul(0.6).add(0.4)).add(this.kick.mul(2.5)).add(U.hat.mul(n).mul(2)).add(sin(t.mul(2).add(n.mul(20))).mul(0.8)).add(3.5);
    const lit = smoothstep(high.add(0.5), high.sub(0.5), row.sub(2)).mul(0.92).add(0.035), dot1 = smoothstep(0.42, 0.3, max(abs(lx), abs(ly))), wall = smoothstep(4, 5, el).mul(smoothstep(37, 35, el));
    c.addAssign(mix(cyan, pink, smoothstep(6, 26, el)).mul(dot1).mul(lit).mul(wall).mul(0.42));
    // Beams swing down from the rig.
    for (let i = 0; i < 7; i++) {
      const at = i * 51.4 - 160, sway = sin(t.mul(0.5 + (i % 3) * 0.13).add(i * 1.9)).mul(26), ax = fract(az.sub(at).add(180).div(360)).mul(360).sub(180), down = float(58).sub(el);
      const w = down.mul(0.09).add(0.7), d = abs(ax.sub(sway.mul(down.div(58)))).div(w), on = step(0, down).mul(smoothstep(-14, 12, el)).mul(exp(down.mul(-0.028)));
      c.addAssign(mix(pink, i % 2 ? cyan : vec3(0.55, 0.12, 1.0), i % 3 ? 1 : 0).mul(exp(d.mul(d).negate())).mul(on).mul(this.kick.mul(0.25).add(0.42)));
    }
    // The mirror ball hangs where the lamp was, and throws its spots all round the room.
    const bx = az.sub(20.9), by = el.sub(17.4), R = 5.6, br = length(vec2(bx, by)), ball = fill(br.sub(R)), nz = max(float(1).sub(br.mul(br).div(R * R)), 0).sqrt();
    const lat = asin(clamp(by.div(R), -1, 1)), lon = atan(bx, nz.mul(R)).add(t.mul(0.5)), tile = vec2(lon.mul(5.5), lat.mul(7)), id = floor(tile), glint = pow(hash(id.x.mul(17).add(id.y.mul(131)).add(floor(t.mul(3)))), 5);
    const grout = smoothstep(0.5, 0.4, max(abs(fract(tile.x).sub(0.5)), abs(fract(tile.y).sub(0.5))));
    const sx = az.add(t.mul(9)).div(11), sy = el.div(8), si = floor(vec2(sx.add(floor(sy).mul(0.37)), sy)), sp = vec2(fract(sx.add(floor(sy).mul(0.37))), fract(sy)).sub(0.5);
    c.addAssign(vec3(0.75, 0.8, 1.0).mul(smoothstep(0.13, 0.07, length(sp.sub(vec2(hash(si.x.mul(7).add(si.y.mul(57)).add(900)).sub(0.5).mul(0.5), 0))))).mul(0.2).mul(smoothstep(80, 55, abs(el))));
    c.assign(mix(c, vec3(0.012), fill(max(abs(bx).sub(0.12), by.negate()))));
    c.assign(mix(c, mix(vec3(0.08, 0.07, 0.12), vec3(1.5, 1.45, 1.7), glint.add(smoothstep(4.6, 0.5, length(vec2(bx.add(1.6), by.sub(2)))).mul(0.4))).mul(grout.mul(0.8).add(0.2)), ball));
    c.addAssign(vec3(0.5, 0.45, 0.8).mul(exp(br.mul(-0.16))).mul(0.3));
    // The crowd: two rows, arms up, bouncing on the kick.
    for (const [w, h, sh, k] of [[5.2, 3.2, 0, 0.5], [7.4, 1.2, 0.43, 1]] as const) {
      const cx = az.div(w).add(sh), ci = floor(cx), u = fract(cx).sub(0.5).mul(w), nn = hash(ci.add(400 + sh * 100)), hop = this.kick.mul(nn.mul(0.8).add(0.5)), y = el.sub(h).sub(nn.mul(1.6)).sub(hop);
      const head = length(vec2(u, y.sub(1.2))).sub(1.05), body = max(abs(u).sub(1.75), y.add(0.4)), wave = sin(t.mul(3).add(nn.mul(30))).mul(0.5), arm = max(abs(abs(u).sub(1.7).sub(y.mul(0.1)).add(wave.mul(y).mul(0.12))).sub(0.36), max(y.sub(4.4), y.add(1).negate()));
      c.assign(mix(c, mix(vec3(0.07, 0.012, 0.075), vec3(0.008, 0.004, 0.012), k), fill(min(min(head, body), select(nn.greaterThan(0.45), arm, 9)))));
    }
  }

  /** The glasshouse: first sun through the iron and the glass, over ferns as tall as houses. */
  private glasshouse(c: any, dir: any, az: any, el: any, px: any) {
    const fill = (sd: any) => smoothstep(px, px.negate(), sd), k = max(dot(dir, vec3(LAMP.x, LAMP.y, LAMP.z)), 0), e = el.div(90);
    c.assign(mix(mix(vec3(1.0, 0.42, 0.16), vec3(0.55, 0.3, 0.36), smoothstep(0, 0.22, e)), vec3(0.06, 0.16, 0.4), smoothstep(0.1, 0.8, e)));
    // Long thin clouds, lit from underneath.
    const cl = mx_noise_float(vec3(dir.x.mul(2.2), dir.y.mul(11), dir.z.mul(2.2)).add(U.showTime.mul(0.01))).add(mx_noise_float(vec3(dir.x.mul(6), dir.y.mul(26), dir.z.mul(6))).mul(0.5));
    c.assign(mix(c, mix(vec3(1.0, 0.45, 0.26), vec3(0.42, 0.32, 0.45), smoothstep(0.1, 0.6, e)), smoothstep(0.05, 0.6, cl).mul(0.6)));
    c.addAssign(vec3(1.0, 0.62, 0.3).mul(pow(k, 14).mul(0.45).add(pow(k, 180).mul(0.8)).add(smoothstep(0.9982, 0.9988, k).mul(3))));
    // Condensation low on the panes.
    const pane = floor(az.div(12)).add(floor(el.div(15)).mul(37)), pn = hash(pane.add(3000));
    c.assign(mix(c, vec3(0.7, 0.55, 0.5), smoothstep(30, 4, el).mul(0.12).mul(pn)));
    c.mulAssign(pn.mul(0.14).add(0.9));
    // Iron: ribs that run up to meet overhead, and hoops round the dome. The ribs are lit along one edge.
    const up = cos(el.mul(0.01745)).max(0.05), rib = (every: number, w: number) => { const x = fract(az.div(every)).sub(0.5).mul(every).mul(up); return [abs(x).sub(w), x]; };
    const [r1, x1] = rib(36, 0.85), [r2] = rib(12, 0.28), hoop = min(abs(el.sub(15)).sub(0.3), min(abs(el.sub(30)).sub(0.3), min(abs(el.sub(45)).sub(0.7), abs(el.sub(62)).sub(0.3))));
    const iron = vec3(0.05, 0.085, 0.075), above = step(3, el);
    c.assign(mix(c, iron, fill(min(max(r2, el.sub(62)), hoop)).mul(above)));
    c.assign(mix(c, mix(iron, vec3(1.0, 0.6, 0.35), smoothstep(0.3, 0.8, x1.mul(sign(az.sub(20.9))).negate()).mul(0.6)), fill(r1).mul(above)));
    // Two banks of palms against the light, the nearer one darker, and a hedge of ferns at their feet.
    for (const [w, h, sh, tone] of [[31, 17, 0.2, 0], [47, 12, 0.62, 1]] as const) {
      const gx = az.div(w).add(sh), gi = floor(gx), n = hash(gi.add(700 + tone * 90)), n2 = hash(gi.add(1700 + tone * 90)), lean = n2.sub(0.5).mul(5), top = n.mul(8).add(h);
      const x = fract(gx).sub(0.5).mul(w).sub(lean.mul(smoothstep(0, 1, el.div(top)))), y = el.sub(top), side = abs(x), R = w * 0.43;
      // Each frond arches out and droops, and is a comb of thin leaflets.
      let palm: any = max(side.sub(float(0.5).add(max(y.negate(), 0).mul(0.02))), y);
      for (let i = 0; i < 4; i++) {
        const R1 = R * (1 - i * 0.13), u = side.add(sign(x).mul(n2.sub(0.5)).mul(i % 2 ? 1.6 : -1.6)).div(R1), sway = sin(U.showTime.mul(0.7).add(n.mul(9)).add(i)).mul(0.05);
        const y0 = u.mul(float(1.15 - i * 0.42).add(sway)).sub(u.mul(u).mul(1.25 - i * 0.12)).mul(R1), v = y.sub(y0), fat = sin(clamp(u, 0, 1).pow(0.7).mul(3.1416)).mul(1.9 + tone * 0.7);
        const comb = abs(fract(u.mul(15).add(v.mul(0.16)).add(i * 0.3)).sub(0.5)).mul(2.1).oneMinus().mul(0.5).add(0.5);
        palm = min(palm, max(max(v.sub(fat.mul(0.28)), v.negate().sub(fat.mul(comb))), u.sub(1)).mul(0.6));
      }
      const fern = el.sub(mx_noise_float(vec2(az.mul(0.12), tone * 9)).mul(3).add(abs(fract(az.div(tone ? 1.7 : 1.1).add(el.mul(0.12))).sub(0.5)).mul(2.4)).add(4.4 - tone * 1.6));
      const through = pow(k, 6), leaf = mix(vec3(0.075, 0.12, 0.07), vec3(0.012, 0.028, 0.02), tone).add(vec3(0.75, 0.42, 0.07).mul(through).mul(tone ? 0.12 : 0.5));
      c.assign(mix(c, leaf, fill(min(palm, fern))));
    }
    // Mist on the floor.
    c.assign(mix(c, vec3(0.85, 0.52, 0.36), exp(abs(el.sub(1)).mul(-0.4)).mul(0.28)));
  }

  /** In orbit: a quilted cabin with big round-cornered windows, a blue planet turning underneath, and the cat, adrift. */
  private orbit(c: any, dir: any, az: any, el: any, px: any) {
    const fill = (sd: any) => smoothstep(px, px.negate(), sd), k = max(dot(dir, vec3(LAMP.x, LAMP.y, LAMP.z)), 0), t = U.showTime;
    // Stars.
    const g = vec2(az.mul(cos(el.mul(0.01745))), el).div(1.7), gi = floor(g), h = hash(gi.x.mul(13).add(gi.y.mul(311)).add(9000)), h2 = hash(gi.x.mul(71).add(gi.y.mul(17)).add(5000));
    const star = smoothstep(px.mul(0.7).add(0.07), 0, length(fract(g).sub(0.5).sub(vec2(h2.sub(0.5), h.sub(0.5)).mul(0.7))).mul(1.7)).mul(step(0.62, h));
    c.assign(vec3(0.002, 0.003, 0.008).add(mix(vec3(1.0, 0.8, 0.6), vec3(0.7, 0.85, 1.0), h2).mul(star).mul(h2.mul(1.2).add(0.2))));
    // The planet: day on the side towards the sun, a thin bright line of air, and lights on the dark side.
    const P = normalize(vec3(-0.62, -0.42, -0.66)), pd = dot(dir, P), sinR = 0.83, a = pd.clamp(-1, 1).acos(), edge = 0.98;
    const u = a.sin().div(sinR).min(1), out = normalize(dir.sub(P.mul(pd)).add(1e-5)), N = out.mul(u).sub(P.mul(u.mul(u).oneMinus().max(0).sqrt())).toVar(), sunL = normalize(vec3(0.7, 0.55, 0.25));
    const spin = t.mul(0.012), nx = N.x.mul(cos(spin)).sub(N.z.mul(sin(spin))), nz = N.x.mul(sin(spin)).add(N.z.mul(cos(spin))), Q = vec3(nx, N.y, nz);
    const land = smoothstep(0.02, 0.1, mx_noise_float(Q.mul(2.6)).add(mx_noise_float(Q.mul(7)).mul(0.45)).add(mx_noise_float(Q.mul(19)).mul(0.18))), sw = mx_noise_float(Q.mul(4).add(7)), cloud = smoothstep(0.0, 0.5, mx_noise_float(Q.mul(vec3(5, 9, 5)).add(sw.mul(0.9)).add(3)).add(mx_noise_float(Q.mul(23).add(sw)).mul(0.35)));
    const day = smoothstep(-0.12, 0.35, dot(N, sunL)), city = land.mul(smoothstep(0.35, 0.6, mx_noise_float(Q.mul(44)))).mul(day.oneMinus()).mul(cloud.oneMinus());
    const ground = mix(mix(vec3(0.012, 0.075, 0.2), mix(vec3(0.07, 0.15, 0.05), vec3(0.33, 0.24, 0.12), smoothstep(-0.2, 0.3, sw)), land), vec3(0.8, 0.84, 0.9), cloud.mul(0.85));
    const planet = ground.mul(day.mul(1.15).add(0.008)).add(vec3(1.0, 0.58, 0.2).mul(city).mul(0.7)).add(vec3(0.16, 0.42, 0.95).mul(pow(u, 6)).mul(day).mul(0.8));
    const air = a.sub(edge).mul(57.3);
    c.assign(mix(c, planet, smoothstep(px, px.negate(), air)));
    c.addAssign(vec3(0.2, 0.5, 1.0).mul(exp(max(air, 0).mul(-0.75))).mul(step(0, air)).mul(smoothstep(-0.25, 0.4, dot(out, sunL))).mul(1.1));
    // The sun, where the lamp was.
    c.addAssign(vec3(1.0, 0.96, 0.9).mul(smoothstep(0.9985, 0.999, k).mul(4).add(pow(k, 260).mul(0.9)).add(pow(k, 24).mul(0.09))));
    // The cabin: quilted white panels, with a window in each and a strip of light over them.
    const W = 60, wi = floor(az.add(30).div(W)), wx = fract(az.add(30).div(W)).sub(0.5).mul(W), wy = el.sub(21), rr = 9, qb = max(vec2(abs(wx).sub(26.2 - rr), abs(wy).sub(19.5 - rr)), 0), win = length(qb).sub(rr);
    const quilt = vec2(fract(az.div(7.5)).sub(0.5), fract(el.div(7.5)).sub(0.5)), puff = float(1).sub(pow(max(abs(quilt.x), abs(quilt.y)).mul(2), 6).mul(0.55)), facing = max(dot(dir, normalize(vec3(-LAMP.x, 0.1, -LAMP.z))), 0);
    const wallC = vec3(0.105, 0.11, 0.125).mul(puff).mul(facing.mul(1.5).add(0.45)).add(vec3(0.03, 0.09, 0.17).mul(smoothstep(30, -10, el)).mul(0.5)).add(vec3(0.55, 0.75, 1.0).mul(smoothstep(0.5, 0.2, abs(el.sub(46)))).mul(this.kick.mul(0.5).add(0.55)));
    c.assign(mix(c, wallC, smoothstep(px.negate(), px, win)));
    c.assign(mix(c, vec3(0.03, 0.032, 0.038).add(vec3(0.5, 0.55, 0.62).mul(smoothstep(0.35, 0, abs(win.sub(0.9))).mul(0.5))), fill(abs(win.sub(0.9)).sub(1.1))));
    // The cat, tumbling slowly in front of the middle window.
    const cx = az.add(13), cy = el.sub(27).sub(sin(t.mul(0.4)).mul(1.5)), turn = t.mul(0.16).add(2.4), kx = cx.mul(cos(turn)).add(cy.mul(sin(turn))), ky = cy.mul(cos(turn)).sub(cx.mul(sin(turn)));
    this.drawCat(c, kx.add(2.5), ky, fill, vec3(0.022, 0.018, 0.024).add(vec3(0.1, 0.12, 0.16).mul(smoothstep(0.5, 3, ky))));
    c.assign(mix(c, vec3(0.022, 0.018, 0.024), fill(max(length(vec2(kx.add(8.2), ky.sub(1.6).mul(0.8))).sub(2.9).abs().sub(0.42), kx.add(7.4)))));
  }
}
