// The Minterator for a headset: as busy as you like, and never the feeling of travelling.
//
// What makes people ill is the whole view streaming, swelling or turning as one, because that is what moving through
// the world looks like. Lots of things each doing their own thing, in their own place, does not. So this wraps the
// show the website uses (src/render/visualiser.ts, not changed) and holds it to a few rules:
//
//   - nothing that flows out of, or into, one point for the whole view: no tunnels, starfields or zooms
//   - the sky never leans, turns or swirls, and never pumps as one on the kick; a kick opens rings instead, each
//     with its own centre, that fade where they are
//   - what is drawn in the sky holds still while your eyes move, and only takes a new place under a scene change;
//     your eyes choose where the *new* things open
//   - before a drop, sparks gather to points all round you and burst there; the view itself never pulls in and out
//   - behind it all, faint stars fixed to your real room, so there is always something true to hold on to
import * as THREE from 'three/webgpu';
import { cos, exp, length, positionGeometry, pow, sin, smoothstep, vec2, vec3 } from 'three/tsl';
import { makeSpriteMaterial } from '../../src/render/shaders';
import { Visualiser } from '../../src/render/visualiser';
import { FxDirector } from '../../src/render/fx';
import { U } from '../../src/render/shaders';
import { NO_WEAVE } from '../../src/render/loom';
import { MINTERATOR } from '../../src/packs/minterator';
import { SHOWPIECES } from '../../src/render/showpieces';
import { sectionAt, type Score } from '../../src/score/types';
import { Fill } from './fill';
import { Openings } from './openings';
import { FLOOR, Room, addsLight } from './room';
import { AROUND } from './skins';
import { Skies } from './skies';
import { Wash } from './wash';
import { SOLOS, SOLO_FOR, Solos, type Solo } from './solos';

/** Elements of the show that break the rules (indices into ELEMENTS): see each one's reason. */
const OUT = new Map<number, string>([
  [3, 'stars streaming past'], [4, 'rings flung out of one point'], [7, 'a floor streaming towards you'], [10, 'the whole sky swelling'],
  [16, 'the whole sky zooming'], [22, 'falling down a tunnel'], [23, 'some of its bars are rings round one point'], [26, 'the whole view turning'],
  [28, 'rings filling the view'], [30, 'a ripple out of one point'], [36, 'the whole view spinning and zooming'],
  [37, 'the whole view falling'], [41, 'its spots sweep the room: solos.ts has one that does not'],
  // And these are places to stand in now (places.ts), not paintings.
  [27, 'the stained glass'], [33, 'the truchet'], [46, 'the LED wall'], [48, 'the LED wall has its bars'],
]);
/** What paints the whole sky: not behind a solo, which wants the dark. */
const PAINT = new Set([0, 14, 15, 25, 27, 33, 34, 35, 44, 45, 46, 48]);
/** Everything painted on the sky. */
const DOME = Array.from({ length: 51 }, (_, i) => i);
const HEAVY = new Set<string>(SHOWPIECES.map(p => p.name));
const allowed = (e: number) => !OUT.has(e);

export const TESTS = ['the show', 'test 1: bursts everywhere', 'test 2: the same bursts, one centre', 'test 3: one centre, with fixed stars', 'eye check'] as const;

/** Where you look: the head, and the eyes once settled (radians; right and up are positive). */
export interface Look { yaw: number; pitch: number; eye: { yaw: number; pitch: number; w: number } | null; raw: { yaw: number; pitch: number } | null }

const AHEAD = 0.35; // (as visualiser.ts PREROLL: things may start opening this long before their note)
const toward = (yaw: number, pitch: number, r = 1) => new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(r);
const mix = (a: number, b: number, k: number) => a + (b - a) * k;

/** A soap bubble, as a disc that faces you: nothing in the middle, bright at the rim, a skin that swims. */
function soap() {
  const m: any = makeSpriteMaterial('flat'), p: any = positionGeometry.xy, r = length(p), swim = sin(p.x.mul(5).add(sin(p.y.mul(7).add(U.showTime)).mul(1.3)).add(r.mul(9)).sub((U.showTime as any).mul(0.7)));
  const skin = (cos(vec3(0, 2.1, 4.2).add(swim.mul(1.6)).add(r.mul(5))) as any).mul(0.5).add(0.6), rim = (pow(r, 5) as any).mul(0.75).add(smoothstep(0.93, 0.98, r)).mul(smoothstep(1, 0.985, r)), at = (x: number, y: number, k: number) => exp((length(p.sub(vec2(x, y))) as any).mul(-k));
  m.colorNode = skin.mul((rim as any).add(0.035)).add(at(-0.42, 0.48, 11)).add(at(0.5, -0.5, 16).mul(0.4));
  return m;
}

export class CalmShow {
  readonly group = new THREE.Group();
  /** The sky, by itself: it is drawn once for both eyes. */
  readonly sky = new THREE.Scene();
  readonly vis: any;
  private fx = new FxDirector(MINTERATOR.fx!.cycle as any);
  mode = 0;
  /** Draw even what is empty (to have it all drawn once before the music starts). */
  warming = false;
  private modeAt = 0;
  private V: any;
  /** Outlines that open on a kick: three sides, four, five, six. */
  private kicks!: any[]; private motes: any; private sparks: any;
  private stars: THREE.InstancedMesh; private starLight: THREE.MeshBasicMaterial;
  private floor: THREE.InstancedMesh; private ground!: THREE.Mesh; private floorLight: THREE.MeshBasicMaterial;
  /** What is solid. */
  readonly room = new Room(); private roomHue = 0.6;
  /** What is always there: the towers, the crowd, the lamps, the shiny floor. */
  readonly fill = new Fill();
  /** The sky's paintings that are real things here. */
  readonly skies = new Skies(this.fill.forms, this.fill.scene3);
  /** Colour over the finished picture (main.ts hands it to glass.ts). */
  readonly wash = new Wash();
  private spot: THREE.Mesh; private settled: THREE.Mesh;
  private anchor = { yaw: 0, pitch: 0 };
  private at = { yaw: 0, pitch: 0 };
  private ptr = 0; private liftPtr = 0; private lastS = -1e9;
  private points: { yaw: number; pitch: number; d: number }[] = [];
  private gathered = -1;
  /** Hold these elements on (for trying one out), or null. */
  pin: number[] | null = null;
  /** Hold this solo on, or null. */
  pinSolo: string | null = null;
  /** How much goes on at once, 0 (calm) to 1 (everything): detail.ts. */
  detail = 1;
  readonly solos: Solos;
  /** Shapes with something to see in the middle. */
  readonly openings: Openings; private kicked = 0; private drawn = 0; private bassed = 0; private moved = -99;

  constructor(private score: Score) {
    // The show thinks a camera sits at the middle of the room: yours are drawn from where your eyes really are.
    this.cam = new THREE.PerspectiveCamera();
    const vis: any = this.vis = new Visualiser(MINTERATOR, score, this.cam);
    this.V = vis.V;
    this.fx.setScore(score);
    vis.group.remove(vis.stage.group); vis.stage = null; // (its solos are flat: ours stand in the room)
    vis.planned = true;                                 // (the curtains are drawn on the finished picture, which a headset can't use)
    this.solos = new Solos(this.V); this.openings = new Openings(this.solos.hears); this.openings.only = (process.env.OPENING as any) ?? null; // (OPENING=mirror holds one kind, for trying it out)
    this.group.add(this.solos.group); if (process.env.PLACE) this.fill.only = Number(process.env.PLACE); // (PLACE=0 upwards holds one place)
    vis.castSolo = (s: number, label: string) => this.cast(s, label); vis.pickInk = () => null;
    const orchestrate = vis.orchestrate, applyScene = vis.applyScene;
    vis.orchestrate = (s: number, suits: (e: number) => boolean = () => true) => orchestrate.call(vis, s, (e: number) => allowed(e) && suits(e));
    vis.applyScene = (sc: any) => applyScene.call(vis, this.calm(sc));
    vis.applyScene(vis.makeScene());
    this.group.add(vis.group);
    this.sky.add(vis.dome); vis.dome.frustumCulled = false;

    // Real depth: every single thing opens at a distance of its own, between these (in metres, by kind).
    const reach: [string, number, number][] = [['flowers', 3, 60], ['bubbles', 2, 25], ['bursts', 8, 90], ['confetti', 2, 14], ['flakes', 8, 80], ['comets', 15, 120], ['fireflies', 1.5, 20], ['petals', 2, 18], ['rings', 5, 60], ['stars', 4, 70], ['frost', 4, 60]];
    for (const [name, near, far] of reach) this.deepen(vis[name], near, far);
    for (const p of vis.camels) this.deepen(p, 24, 24, 0);
    // New things open round your eyes, up and down as well as side to side.
    for (const p of vis.pools) { const add = p.add; p.add = (sp: any) => { sp.el += this.at.pitch * 0.6; add.call(p, sp); }; }
    const Pool = vis.flowers.constructor;
    const diamond = vis.confetti.mesh.geometry;
    this.kicks = [3, 4, 5, 6].map(n => new Pool(new THREE.RingGeometry(0.93, 1, n, 1), makeSpriteMaterial('flat'), 12));
    // (The bass's bubbles are bubbles: a skin with colours sliding in it and a window's shine, not a hoop.)
    vis.bubbles.mesh.geometry = new THREE.CircleGeometry(1, 48); vis.bubbles.mesh.material = soap();
    const blow = vis.bubbles.add; let blown = 0; vis.bubbles.add = (sp: any) => { if (blown++ % 2) return; const off = Math.atan2(Math.sin(sp.az - this.at.yaw), Math.cos(sp.az - this.at.yaw)); if (Math.abs(off) < 0.45) sp.az += off < 0 ? -0.5 : 0.5; blow.call(vis.bubbles, sp); };
    this.motes = new Pool(new THREE.CircleGeometry(1, 12), makeSpriteMaterial('spike'), 700);
    this.sparks = new Pool(diamond, makeSpriteMaterial('flat'), 3000);
    for (const k of this.kicks) this.deepen(k, 5, 70, 0.8); this.deepen(this.motes, 6, 6, 0); this.deepen(this.sparks, 6, 6, 0);
    // (three.js draws see-through shapes with two sides twice, back then front. These are flat and only add light: once is the same.)
    for (const p of [...vis.pools, ...this.kicks, this.motes, this.sparks]) addsLight(p.mesh.material);
    this.group.add(this.fill.group, this.skies.group, this.room.group, this.openings.mesh, ...this.kicks.map(k => k.mesh), this.motes.mesh, this.sparks.mesh);

    // The stars that belong to your room.
    this.starLight = addsLight(new THREE.MeshBasicMaterial({ color: 0xffffff }));
    this.stars = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 8), this.starLight, 700);
    this.stars.frustumCulled = false; this.stars.renderOrder = -5;
    const m = new THREE.Object3D(), c = new THREE.Color();
    for (let i = 0; i < 700; i++) {
      const y = 1 - (i + 0.5) / 700, a = i * 2.39996 + Math.sin(i * 91.7) * 0.6, r = Math.sqrt(1 - y * y), k = Math.abs(Math.sin(i * 12.9898) * 43758.5) % 1;
      m.position.set(Math.cos(a) * r, y, Math.sin(a) * r).multiplyScalar(380); m.lookAt(0, 0, 0); m.scale.setScalar(0.35 + 0.7 * k * k); m.updateMatrix();
      this.stars.setMatrixAt(i, m.matrix); this.stars.setColorAt(i, c.setHSL(0.6 - 0.5 * (k > 0.8 ? 1 : 0), 0.3, 0.5 + 0.4 * k));
    }
    this.group.add(this.stars);
    // And its floor: small lights on a fixed grid, close together near you, out to where the ground meets the sky.
    const spots: [number, number][] = [];
    for (let x = -20; x <= 20; x++) for (let z = -20; z <= 20; z++) spots.push([x * 1.5, z * 1.5]);
    for (let x = -24; x <= 24; x++) for (let z = -24; z <= 24; z++) if (Math.max(Math.abs(x), Math.abs(z)) > 3) spots.push([x * 9, z * 9]);
    this.floorLight = addsLight(new THREE.MeshBasicMaterial({ color: 0x9fc4ff }));
    this.floor = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 8).rotateX(-Math.PI / 2), this.floorLight, spots.length);
    this.floor.frustumCulled = false; this.floor.renderOrder = -4;
    spots.forEach(([x, z], i) => { const d = Math.hypot(x, z); this.floor.setMatrixAt(i, m.matrix.makeScale(0.014 + d * 0.0016, 1, 0.014 + d * 0.004).setPosition(x, FLOOR, z)); this.floor.setColorAt(i, c.setScalar(0.7 / (1 + d * 0.012))); });
    this.group.add(this.floor);
    // (Under the lights, a dark shiny floor (fill.ts): a ground, and a horizon that never moves.)
    this.ground = this.fill.ground;
    const dot = (r0: number, r1: number, color: number) => { const x = new THREE.Mesh(new THREE.RingGeometry(r0, r1, 40), new THREE.MeshBasicMaterial({ color, transparent: true, depthTest: false })); x.renderOrder = 20; x.frustumCulled = false; this.group.add(x); return x; };
    this.spot = dot(0, 0.03, 0xffe08a); this.settled = dot(0.16, 0.18, 0x66ccff);
  }
  private cam: THREE.PerspectiveCamera;

  /** Everything with a shader, for building them ahead. */
  get meshes(): THREE.Object3D[] { return [...this.vis.meshes, this.openings.mesh, ...this.kicks.map(k => k.mesh), this.motes.mesh, this.sparks.mesh, ...this.room.meshes, ...this.fill.all, ...this.skies.meshes, this.stars, this.floor, this.spot, this.settled]; }

  /**
   * Give everything a pool throws up a distance of its own, `near` to `far` metres (evenly by doublings, so there is as
   * much close by as far off), a size to suit (far things look smaller, though not by as much as they should, or they
   * would be lost), and a lean, so that it is seen from an angle like a real thing. It still opens in the same direction,
   * at the same moment. A sprite may bring its own distance `d`, and `vD`, metres a second away from you.
   */
  private deepen(pool: any, near: number, far: number, lean = 1) {
    const add = pool.add, update = pool.update, usual = Math.sqrt(near * far), r = Math.random;
    pool.add = (sp: any) => {
      let d = sp.d ?? near * Math.pow(far / near, r());
      if (sp.d === undefined) { const low = Math.sin(sp.el); if (low < -0.02) d = Math.max(near * 0.8, Math.min(d, FLOOR / low)); } // (what is low is near: it stands on the ground, not under it)
      add.call(pool, { ...sp, d, vD: sp.vD ?? 0, big: sp.d ? 1 : Math.max(0.45, Math.min(1.7, Math.pow(usual / d, 0.35))), la: (r() - 0.5) * 1.9 * lean, lb: (r() - 0.5) * 1.9 * lean, lt: (r() - 0.5) * 1.4 * lean });
    };
    pool.update = (s: number, light: number) => {
      update.call(pool, s, light);
      const a = pool.mesh.instanceMatrix.array as Float32Array;
      pool.items.forEach((f: any, i: number) => {
        if (!f || s < f.t0) return;
        const o = i * 16, age = s - f.t0, k = Math.max(0.6, f.d + f.vD * age) / 60, z = k * f.big;
        const nx = a[o + 12] / 60, ny = a[o + 13] / 60, nz = a[o + 14] / 60;
        for (const [q, w] of [[0, f.la + f.lt * age], [4, f.lb]]) {
          const c = Math.cos(w) * z, t = Math.sin(w) * z * Math.hypot(a[o + q], a[o + q + 1], a[o + q + 2]);
          a[o + q] = a[o + q] * c + nx * t; a[o + q + 1] = a[o + q + 1] * c + ny * t; a[o + q + 2] = a[o + q + 2] * c + nz * t;
        }
        a[o + 12] *= k; a[o + 13] *= k; a[o + 14] *= k;
      });
    };
  }

  /** Called before the eyes are drawn: what the mirrors show. */
  views(renderer: any, scene: THREE.Object3D) { if (this.group.visible && (this.mode === 0 || this.warming)) {
    // (Never more than one small picture a frame: two for what the openings show, then one for what the mirrors and the glass do.)
    const turn = this.drawn++ % 3;
    if (this.warming || turn) this.openings.views(renderer, scene, this.sky, this.drawn, this.warming);
    if (this.warming || (!turn && AROUND.wanted)) AROUND.draw(renderer, scene, this.sky, this.warming);
  } }

  /** A scene, held to the rules. */
  private calm(sc: any) {
    const held = this.pinSolo && SOLOS.find(x => x.endsWith(this.pinSolo!)), solo: Solo | null = held || (this.pin ? null : SOLOS.includes(sc.solo) ? sc.solo : null);
    let els: number[] = (this.pin ?? sc.elements).filter((e: number) => this.pin || (allowed(e) && !(solo && (Room.figure(e) || PAINT.has(e)))));
    if (!els.length) els = solo ? [12] : [0, 12];
    if (!this.pin) els = els.slice(0, 2 + Math.round(this.detail * 6));
    this.solos.show(solo, this.vis?.rand?.() ?? 0.5, this.at.yaw + (Math.random() < 0.5 ? -1 : 1) * (0.35 + Math.random() * 0.25), this.at.pitch); // (to one side: the middle of your view is not theirs to fill)
    // (The bass either rings round several centres or lifts the light: never one ring out of your gaze, nor a road.)
    const bassMode = els.includes(8) ? [2, 6] : [4, 1];
    return { ...sc, elements: els, solo, own: solo ? sc.own : undefined, ink: null, look: 'clean', weave: NO_WEAVE, tilt: [0, 0, 0], bassMode,
      shape: [sc.shape[0], 0, sc.shape[2], Math.min(sc.shape[3], 0.3)], mixes: [Math.min(1, sc.mixes[0] + 0.3), 0, 0, sc.mixes[3]], fold: [0, sc.fold[1], sc.fold[2], sc.fold[3]],
      poly: [sc.poly[0], Math.min(1, sc.poly[1]), Math.max(-0.4, Math.min(0.4, sc.poly[2])), sc.poly[3]] };
  }

  /** Every so often one big idea leads for a phrase or two: whichever suits this part and has rested longest. (As the website's castSolo, more often, from our own.) */
  private cast(s: number, label: string): Solo | null {
    const v = this.vis, on = v.current?.solo as Solo | null, landed = v.lifts.some((l: any) => Math.abs(l.t - s) < 0.6);
    if (landed && on === 'the appointment' && s - v.soloAt < 22) return on; // (it stays for the drop it has been getting ready for)
    if (on || s - v.soloOff < 12 || v.rand() > 0.72) return null;
    const next = v.lifts.find((l: any) => l.t > s + 2 && l.size > 0.45), left = next ? next.t - s : 99;
    const from = left > 6 && left < 20 && v.rand() < 0.5 ? ['the appointment', 'flame'] as Solo[] : SOLO_FOR[label] ?? SOLO_FOR.verse;
    // (The showpieces are the heaviest things here: not with the detail low.)
    const fair = this.detail > 0.4 ? from : from.filter(x => !HEAVY.has(x)); if (!fair.length) return null;
    return fair.slice().sort((a, b) => (v.soloUsed.get(a) ?? -1) - (v.soloUsed.get(b) ?? -1))[0];
  }
  get showing(): string[] { return [`in ${this.fill.name}`, ...(this.wash.name ? [`washed in ${this.wash.name}`] : []), ...(this.solos.showing ? [this.solos.showing.toUpperCase()] : []), ...this.vis.showing]; }
  /** A fair moment to put words up: no drop just gone or nearly here. */
  quiet(s: number) { return !this.vis.lifts.some((l: any) => l.size > 0.45 && l.t > s - 2 && l.t < s + 4); }

  setMode(m: number, s: number) {
    this.mode = ((m % TESTS.length) + TESTS.length) % TESTS.length;
    this.modeAt = s;
    this.anchor = { yaw: this.at.yaw, pitch: Math.max(-0.2, Math.min(0.2, this.at.pitch)) };
    for (const p of [...this.vis.pools, ...this.kicks, this.motes, this.sparks, this.openings, ...this.room.things]) p.clear();
  }

  update(s: number, dt: number, look: Look, running: boolean) {
    const { vis, V, score } = this, frontier = score.final ? Infinity : score.frontierSec, eye = look.eye, w = eye?.w ?? 0;
    const turn = eye ? Math.atan2(Math.sin(eye.yaw - look.yaw), Math.cos(eye.yaw - look.yaw)) : 0;
    this.at = { yaw: look.yaw + turn * w, pitch: eye ? mix(look.pitch, eye.pitch, w) : look.pitch };
    if (s < this.lastS - 0.05 || s > this.lastS + 1) {
      this.ptr = 0; while (this.ptr < score.events.length && score.events[this.ptr].t <= s) this.ptr++;
      this.liftPtr = 0; this.gathered = -1;
    }
    this.lastS = s; if (s < this.moved) this.moved = -99;
    this.fx.update(s, dt, running, 0, 1);
    this.cam.rotation.set(look.pitch, -look.yaw, 0, 'YXZ'); this.cam.updateMatrixWorld();
    const show = this.mode === 0;
    vis.group.visible = vis.dome.visible = this.fill.group.visible = this.skies.group.visible = this.room.group.visible = this.solos.group.visible = show;
    if (show) {
      const yaw = look.yaw;
      vis.update(s, dt, { yaw, pitch: look.pitch, yawVel: 0, predictYaw: () => yaw, eye }, frontier, running);
      if (vis.takeCrash()) this.anchor = { yaw: this.at.yaw, pitch: Math.max(-0.25, Math.min(0.35, this.at.pitch)) }, this.roomHue = vis.palHue().hue, this.room.place(this.at.yaw, this.at.pitch), s - this.moved > 7 && (this.moved = s, this.fill.move(s, sectionAt(score, s).section?.energy ?? 0.5));
      // What the show wrote for this frame, put right.
      V.gaze.value.copy(toward(this.anchor.yaw, this.anchor.pitch)); V.gazeAz.value = Math.atan2(Math.sin(this.anchor.yaw), Math.cos(this.anchor.yaw));
      V.steady.value = 1; V.releaseT.value = 99; V.tilt.value.set(0, 0, 0); V.fold.value.x = 0; V.shape.value.y = 0; V.mixes.value.y = V.mixes.value.z = 0;
      V.crash.value = Math.min(V.crash.value, 0.45);
      if (V.demo.value.x !== 0 && V.demo.value.x !== 2 && V.demo.value.x !== 5) V.demo.value.x = [0, 2, 5][Math.floor(V.demo.value.x) % 3];
      V.dim.value = Math.max(V.dim.value, 0.5 * this.room.update(s, dt, V, vis.weights, this.roomHue, this.warming));
      const solo = this.solos.update({ s, dt, score, frontier, lifts: vis.lifts, notes: vis.noteAct, hue: this.roomHue, light: running || this.warming ? 0.75 + vis.arcLvl * 0.4 : 0.4, warming: this.warming });
      V.dim.value = Math.max(V.dim.value, solo * 0.4);
      this.fill.detail = this.detail; this.fill.update(s, dt, score, running ? frontier : 0, this.roomHue, running || this.warming ? 0.75 + vis.arcLvl * 0.4 : 0.4, this.warming, this.at, vis.lifts);
      const round = this.fill.round; this.skies.update(dt, V, vis.weights, (1 - round) * this.fill.floor, this.fill.back, this.warming); if (!this.pin) { Skies.hush(V, DOME, round); vis.dome.visible = round < 0.98 || this.warming; } // (inside one of the show's own backgrounds, nothing is painted behind it, and the card has that much less to do)
      this.wash.update(s, running ? dt : 0, score, this.roomHue);
      U.kick.value *= 0.3;
    }
    if (running) this.notes(s, frontier, show);
    if (show && running) this.gather(s);
    const light = show ? 0.75 + vis.arcLvl * 0.5 : 1;
    for (const k of this.kicks) k.update(s, light);
    this.openings.update(s, score.beats, this.at.yaw, show ? light : 0, this.warming); this.motes.update(s, light); this.sparks.update(s, light * 0.8);
    const stars = this.mode === 3 ? 1 : this.mode === 1 || this.mode === 2 ? 0 : 1 - 0.78 * this.fill.floor;
    // (An empty pool still costs a draw for each eye.)
    for (const p of [...vis.pools, ...this.kicks, this.motes, this.sparks]) p.mesh.visible = this.warming || p.items.some(Boolean);
    this.starLight.opacity += (stars - this.starLight.opacity) * (1 - Math.exp(-dt / 0.4));
    const ground = show ? 0.55 * this.fill.floor : this.mode === 3 ? 0.8 : 0;
    this.floorLight.opacity += (ground - this.floorLight.opacity) * (1 - Math.exp(-dt / 0.4)); this.floor.visible = this.warming || this.floorLight.opacity > 0.01; 
    this.stars.visible = this.warming || this.starLight.opacity > 0.01;
    const check = this.mode === 4;
    this.spot.visible = check && !!look.raw; this.settled.visible = check && !!eye && w > 0.01;
    if (look.raw) { this.spot.position.copy(toward(look.raw.yaw, look.raw.pitch, 4)); this.spot.lookAt(0, 0, 0); }
    if (eye) { this.settled.position.copy(toward(eye.yaw, eye.pitch, 4)); this.settled.lookAt(0, 0, 0); }
  }

  /** The kicks' rings, and in the tests, the bursts. */
  private notes(s: number, frontier: number, show: boolean) {
    const ev = this.score.events, r = Math.random, a = this.at;
    while (this.ptr < ev.length && ev[this.ptr].t <= s + AHEAD && ev[this.ptr].t < frontier) {
      const e = ev[this.ptr++];
      if (s - e.t > 0.3 || (show ? e.kind !== 'kick' && e.kind !== 'note' : e.kind !== 'kick' && e.kind !== 'snare')) continue;
      if (show) {
        if (e.kind === 'note') { if (e.pitch !== null) this.drop(e.t, e.pitch, e.vel, e.dur, e.stem === 'bass'); continue; }
        const energy = sectionAt(this.score, e.t).section?.energy ?? 0.5, n = this.kicked++, side = (r() < 0.5 ? -1 : 1) * (0.45 + r() * 1.1), hue = this.vis.palHue().hue;
        // (Every fourth kick opens something worth looking into, where you will see it but not in the very middle; two in eight an outline, further out. The floor has all of them.)
        if (n % 4 === 0 && this.detail > 0.2 && this.openings.count < (this.detail > 0.6 ? (energy > 0.55 ? 3 : 2) : this.detail > 0.4 ? 2 : 1)) this.openings.add(e.t, 3.5 + r() * 3, a.yaw, a.pitch, this.solos.where, this.detail > 0.4);
        else if (n % 8 === 3 || n % 8 === 6) this.kicks[(n >> 1) % 4].add({ t0: e.t, life: 0.85, pop: 0.3, fadeOut: 0.7, grow: 0.35, wobble: 0, spin: (r() - 0.5) * 1.2, vAz: 0, vEl: 0,
          az: a.yaw + side, el: 0.15 + (r() - 0.5) * 1.1, size: (4 + r() * 5) * (0.6 + e.vel * 0.5), hue, sat: 0.7, vel: 0.35 + e.vel * 0.5 });
      } else if (this.mode < 4) for (let i = 0; i < 3; i++) {
        const own = this.mode === 1;
        this.burst(e.t + i * 0.09, own ? a.yaw + (r() - 0.5) * 2.4 : this.anchor.yaw, own ? (r() - 0.5) * 1.3 : this.anchor.pitch, r(), 18, 0.42);
      }
    }
  }

  /** A note, as something solid: the tune in gems, high notes high; the bass in hoops that stand on the ground. */
  private drop(t: number, pitch: number, vel: number, dur: number, bass: boolean) {
    const { room, at } = this, r = Math.random, on = this.vis.target as Float32Array, stay = Math.min(5, 0.5 + dur * 1.2);
    if (r() > (bass ? 0.35 + this.detail * 0.4 : 0.25 + this.detail * 0.35) || (bass ? on[17] > 0 : on[12] > 0 && r() < 0.5)) return; // (the bubbles or the flowers have it)
    const axis = new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize(), turn = r() * 6, hue = this.vis.palHue().hue;
    if (bass) {
      const d = 6 * Math.pow(10, r()), yaw = at.yaw + (r() - 0.5) * 2.4, size = 0.22 * Math.pow(d, 0.8) * (0.7 + vel * 0.5);
      room.bass[this.bassed++ % 4].add({ t0: t, stay, at: new THREE.Vector3(Math.sin(yaw) * d, FLOOR + size * 1.2, -Math.cos(yaw) * d), size, axis, turn, spin: 0.8, hue, sat: 0.75, light: 1.1 });
      return;
    }
    const d = 2.2 * Math.pow(22, r()), yaw = at.yaw + (r() - 0.5) * 2.2, el = Math.max(-0.2, Math.min(0.7, ((pitch - 62) / 30) * 0.6 + (r() - 0.5) * 0.2)), size = 0.07 * Math.pow(d, 0.8) * (0.7 + vel * 0.6);
    const where = toward(yaw, el, d); where.y = Math.max(FLOOR + size * 1.4, where.y);
    (r() < 0.5 ? room.gems : room.shards).add({ t0: t, stay, at: where, size, axis, turn, spin: 0.6 + r() * 1.2, hue, sat: 0.85, light: 1.2 });
  }

  /** Two rings of sparks flying out from one place (`d` metres off), or a whole ball of them. */
  private burst(t: number, az: number, el: number, hue: number, n: number, speed: number, d = 6, ball = false) {
    if (ball) {
      for (let i = 0; i < n * 3; i++) {
        const z = 1 - (2 * (i + 0.5)) / (n * 3), a = i * 2.39996, q = Math.sqrt(1 - z * z), v = speed * (0.85 + Math.random() * 0.15);
        this.sparks.add({ t0: t, life: 2.1, pop: 0.05, fadeOut: 1.2, grow: 0, wobble: 0, az, el, vAz: (Math.cos(a) * q * v) / Math.max(0.35, Math.cos(el)), vEl: Math.sin(a) * q * v, d, vD: z * v * d * 0.8,
          size: 0.5, spin: (Math.random() - 0.5) * 10, hue: hue + (i % 3) * 0.05, sat: 0.9, vel: 0.8 });
      }
      return;
    }
    for (let ring = 0; ring < 2; ring++) for (let i = 0; i < n; i++) {
      const th = Math.random() * 0.2 + (i / n) * Math.PI * 2 + ring * 0.2, v = speed * (ring ? 0.55 : 1);
      this.sparks.add({ t0: t, life: 1.9, pop: 0.05, fadeOut: 1.1, grow: 0, wobble: 0, az, el, vAz: (Math.cos(th) * v) / Math.max(0.35, Math.cos(el)), vEl: Math.sin(th) * v, d,
        size: 0.55, spin: (Math.random() - 0.5) * 10, hue: hue + ring * 0.08, sat: 0.9, vel: 0.7 });
    }
  }

  /** Before a drop, sparks gather at places all round you; on the drop each place bursts. */
  private gather(s: number) {
    const lifts = this.vis.lifts as { t: number; size: number }[];
    if (this.liftPtr > lifts.length) this.liftPtr = 0;
    while (this.liftPtr < lifts.length && lifts[this.liftPtr].t < s - 0.1) this.liftPtr++;
    while (this.liftPtr > 0 && lifts[this.liftPtr - 1].t >= s) this.liftPtr--;
    const l = lifts[this.liftPtr];
    if (!l || l.size < 0.45 || l.t - s > 2.4 || this.gathered === l.t) return;
    this.gathered = l.t;
    const n = 5 + Math.round(l.size * 6), r = Math.random;
    this.points = Array.from({ length: n }, (_, i) => ({ yaw: this.at.yaw + (i / n) * Math.PI * 2 + (r() - 0.5) * 0.4, pitch: -0.05 + r() * 0.8, d: 9 * Math.pow(9, r()) }));
    for (const p of this.points) {
      const hue = this.vis.palHue().hue;
      for (let i = 0; i < 26; i++) {
        const t0 = Math.max(s, l.t - 2.3 + r() * 1.5), left = l.t - t0, th = r() * Math.PI * 2, d = 0.18 + r() * 0.3;
        const az = (Math.cos(th) * d) / Math.max(0.35, Math.cos(p.pitch)), el = Math.sin(th) * d;
        if (left > 0.15) this.motes.add({ t0, life: left, pop: 0.1, fadeOut: 0.05, grow: 0, wobble: 0, az: p.yaw + az, el: p.pitch + el, vAz: -az / left, vEl: -el / left, d: p.d, size: 0.45, spin: 0, hue, sat: 0.8, vel: 0.5 });
      }
      this.burst(l.t, p.yaw, p.pitch, hue, 20, 0.22 + l.size * 0.2, p.d, true);
    }
  }
}
