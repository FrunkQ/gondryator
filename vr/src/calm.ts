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
import { abs, atan, cos, exp, length, log, positionGeometry, pow, sin, smoothstep, vec2, vec3 } from 'three/tsl';
import { makeSpriteMaterial } from '../../src/render/shaders';
import { ELEMENTS, Visualiser } from '../../src/render/visualiser';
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
import { PLACES } from './places';
import { Blast } from './blast';
import { CRACK } from './crack';
import { SWARM } from './fireflies';
import { ATOM, Payoffs, RAIN } from './payoffs';
import { AFTER, ENDINGS, Endings, type Ending } from './endings';
import { suits } from './grades';
import { Shape, type Now, type Stage } from './shape';
import { Skies } from './skies';
import { Wash } from './wash';
import { SOLOS, Solos, type Solo } from './solos';

/** Elements of the show that break the rules (indices into ELEMENTS): see each one's reason. */
const OUT = new Map<number, string>([
  [43, 'the small atom: there is a better one now, which comes before the cloud (payoffs.ts)'],
  [3, 'stars streaming past'], [4, 'rings flung out of one point'], [7, 'a floor streaming towards you'], [10, 'the whole sky swelling'],
  [16, 'the whole sky zooming'], [22, 'falling down a tunnel'], [23, 'some of its bars are rings round one point'], [26, 'the whole view turning'],
  [28, 'rings filling the view'], [30, 'a ripple out of one point'], [36, 'the whole view spinning and zooming'],
  [37, 'the whole view falling'], [41, 'its spots sweep the room: solos.ts has one that does not'],
  // And these are places to stand in now (places.ts), not paintings.
  [27, 'the stained glass'], [33, 'the truchet'], [46, 'the LED wall'], [48, 'the LED wall has its bars'],
]);
/** The places that take longest to draw. */
const DEAR = /reef|neon city|city above|kaleidoscope with the tumble/;
/** What paints the whole sky: not behind a solo, which wants the dark. */
const PAINT = new Set([0, 14, 15, 25, 27, 33, 34, 35, 44, 45, 46, 48]);
/** Everything painted on the sky. */
const DOME = Array.from({ length: 51 }, (_, i) => i);
const HEAVY = new Set<string>(SHOWPIECES.map(p => p.name));
const allowed = (e: number) => !OUT.has(e);

/** Stages it can rain on, and the places that have a sun of their own (which way it is). */
const OPEN: Stage[] = ['floor', 'horizon', 'circuit', 'city', 'space'];
const DAMP: Stage[] = ['floor', 'horizon', 'circuit', 'city'], SUNS: Record<string, THREE.Vector3> = { 'the desert': new THREE.Vector3(-0.66, 0.36, -0.42) };

export const TESTS = ['the show', 'test 1: bursts everywhere', 'test 2: the same bursts, one centre', 'test 3: one centre, with fixed stars', 'eye check'] as const;

/** Where you look: the head, and the eyes once settled (radians; right and up are positive). */
export interface Look { yaw: number; pitch: number; eye: { yaw: number; pitch: number; w: number } | null; raw: { yaw: number; pitch: number } | null; /** The head tipped to one side. */ roll?: number }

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

/** What the notes become when they are not solid things. A small galaxy, seen from above: two arms winding out of a bright heart. */
function wheel() {
  const m: any = makeSpriteMaterial('flat'), p: any = positionGeometry.xy, r: any = length(p), a: any = atan(p.y, p.x), arms = cos(a.mul(2).add(log(r.add(0.06)).mul(5))).mul(0.5).add(0.5), grain = sin(p.x.mul(61).add(sin(p.y.mul(47)).mul(2))).mul(sin(p.y.mul(53).add(sin(p.x.mul(39)).mul(2)))).mul(0.35).add(0.75);
  m.colorNode = vec3(1).mul(pow(arms, 2.5).mul(exp(r.mul(-2.6))).mul(grain).mul(1.5).add(exp(r.mul(r).mul(-60)).mul(1.6)).add(exp(r.mul(-5)).mul(0.3)).mul(smoothstep(1, 0.7, r)));
  return m;
}
/** A paper lantern: lit from inside, ribbed, with a brighter foot. */
function lantern() {
  const m: any = makeSpriteMaterial('flat'), p: any = positionGeometry.xy, x = p.x.mul(1.25), y = p.y, edge = pow(abs(x), 2.4).add(pow(abs(y), 3.2)), body = smoothstep(1, 0.9, edge), rib = pow(abs(sin(y.mul(15))), 0.35).mul(0.35).add(0.65), fire = exp(length(vec2(x.mul(1.3), y.add(0.45))).mul(-2.6));
  m.colorNode = vec3(1).mul(body.mul(rib).mul(fire.mul(1.7).add(0.16)));
  return m;
}
/** A thin beam of light standing on the floor (its foot is its middle). */
function beam() {
  const m: any = makeSpriteMaterial('flat'), x: any = positionGeometry.x.div(0.09), y: any = positionGeometry.y.div(7).clamp(0, 1);
  m.colorNode = vec3(1).mul(exp(x.mul(x).mul(-9)).add(exp(x.mul(x).mul(-90)).mul(0.8)).mul(pow(y.oneMinus(), 1.6)).mul(smoothstep(0, 0.01, y)));
  return m;
}
/** Paintings that look well with open ground in front of them: lightning, ribbons, the sun, oil, a wave, blobs, fireworks. */
const BEHIND = [5, 24, 44, 11, 25, 45, 2, 21];
/** Figures made of dots. */
const DOTS = [49, 50];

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
  readonly openings: Openings; private kicked = 0; private drawn = 0; private bassed = 0;

  /** What the song makes of it all: where we are, and how much goes on (shape.ts). */
  readonly shape: Shape; now!: Now; private acted: number | null = null; private scenes = 0; private trimmed = -99; private shells = 0;
  /** How much goes on at this moment, 0 to 1: what you chose, by what the song wants. */
  get amount() { return this.detail * (0.1 + 0.9 * this.now.level); }
  /** Is this a place, or a moment, for plain solid shapes in numbers? */
  get solids() { const p = PLACES[this.fill.place]; return !!p.solid || this.now.level > 0.85; }
  /** What comes after the last note, if it has. */
  readonly endings = new Endings(this.fill.scene3); get ending(): Ending | null { return this.now.act.role === 'tail' && this.mode === 0 ? this.shape.ending as Ending : null; }
  readonly blast = new Blast(this.fill.scene3); /** The one big scene of this part of the song, if it has one. */ get scene() { return this.mode === 0 && !this.pin && !this.warming ? this.now.act.scene : null; }
  /** What is set up and pays off: the rain and its rainbow, the atom and its cloud. */
  readonly payoffs = new Payoffs();
  private wheels: any; private lanterns: any; private beams: any;

  constructor(private score: Score) {
    this.shape = new Shape(score, PLACES, 1, { ...AFTER, [ATOM]: 'still water' }); if (process.env.END) this.shape.end = ENDINGS.find(e => e.endsWith(process.env.END!)) ?? null; // (END=llama, ball, lamp, set, film, cassette or stars)
    this.shape.families = [{ name: ATOM, seeds: 3, at: process.env.PAY === 'atom' ? 'drop' : process.env.PAY === 'last' ? 'last note' : 'either' }, { name: RAIN, seeds: 2, at: 'drop', subtle: true, times: 2, winds: 20, stages: DAMP }, { name: CRACK, seeds: 3, at: 'drop', subtle: true, times: 1, winds: 13, stages: OPEN }, { name: SWARM, seeds: 3, at: 'drop', subtle: true, times: 2, winds: 9, stages: ['horizon', 'circuit', 'city', 'space'] }]; if (['atom', 'last'].includes(process.env.PAY!)) this.shape.pay = ATOM; if (process.env.PAY === 'crack') this.shape.pay = CRACK; if (process.env.PAY === 'flies') this.shape.pay = SWARM; // (PAY=atom holds the atom with its cloud on a drop, PAY=last on the last note, PAY=rain starts the rain at once)
    this.shape.hold = (process.env.STAGE as any) ?? null; this.now = this.shape.at(0); // (STAGE=space holds one stage)
    // The show thinks a camera sits at the middle of the room: yours are drawn from where your eyes really are.
    this.cam = new THREE.PerspectiveCamera();
    const vis: any = this.vis = new Visualiser(MINTERATOR, score, this.cam);
    this.V = vis.V;
    this.fx.setScore(score);
    vis.group.remove(vis.stage.group); vis.stage = null; // (its solos are flat: ours stand in the room)
    vis.planned = true;                                 // (the curtains are drawn on the finished picture, which a headset can't use)
    this.solos = new Solos(this.V); this.openings = new Openings(this.solos.hears); this.openings.only = (process.env.OPENING as any) ?? null; // (OPENING=mirror holds one kind, for trying it out)
    this.group.add(this.solos.group); if (process.env.PLACE) { const p = process.env.PLACE, i = PLACES.findIndex(x => x.name === p || x.name === `the ${p}`); this.fill.only = i < 0 ? Number(p) || 0 : i; } // (PLACE=meadow, or a number, holds one place)
    vis.castSolo = (s: number) => this.cast(s); vis.pickInk = () => null;
    // (Its own last scene would come in the middle of our finale. Ours ends on the last note: see `ending`.)
    vis.startOutro = () => { vis.outroOn = true; };
    const orchestrate = vis.orchestrate, applyScene = vis.applyScene;
    vis.orchestrate = (s: number, suits: (e: number) => boolean = () => true) => orchestrate.call(vis, s, (e: number) => allowed(e) && this.affords(e) && suits(e));
    vis.applyScene = (sc: any) => applyScene.call(vis, this.calm(sc));
    vis.applyScene(vis.makeScene());
    this.group.add(vis.group);
    this.sky.add(vis.dome, this.payoffs.rain.light); vis.dome.frustumCulled = false;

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
    this.wheels = new Pool(new THREE.PlaneGeometry(2, 2), wheel(), 48); this.lanterns = new Pool(new THREE.PlaneGeometry(2, 2), lantern(), 48); this.beams = new Pool(new THREE.PlaneGeometry(0.18, 7).translate(0, 3.5, 0), beam(), 40);
    this.deepen(this.wheels, 9, 90, 1); this.deepen(this.lanterns, 5, 60, 0); this.deepen(this.beams, 5, 40, 0);
    for (const k of this.kicks) this.deepen(k, 5, 70, 0.8); this.deepen(this.motes, 6, 6, 0); this.deepen(this.sparks, 6, 6, 0);
    // (three.js draws see-through shapes with two sides twice, back then front. These are flat and only add light: once is the same.)
    for (const p of [...vis.pools, ...this.kicks, ...this.voices, this.motes, this.sparks]) addsLight(p.mesh.material);
    this.group.add(this.endings.group, this.blast.group, this.payoffs.atom.group, this.payoffs.crack.group, this.payoffs.flies.group, this.fill.group, this.skies.group, this.room.group, this.openings.mesh, ...this.kicks.map(k => k.mesh), ...this.voices.map(v => v.mesh), this.motes.mesh, this.sparks.mesh);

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
  private get voices(): any[] { return [this.wheels, this.lanterns, this.beams]; }

  /** Everything with a shader, for building them ahead. */
  get meshes(): THREE.Object3D[] { return [...this.vis.meshes, this.openings.mesh, ...this.kicks.map(k => k.mesh), ...this.voices.map(v => v.mesh), this.motes.mesh, this.sparks.mesh, ...this.room.meshes, ...this.fill.all, ...this.skies.meshes, ...this.endings.meshes, ...this.blast.meshes, ...this.payoffs.atom.meshes, ...this.payoffs.crack.meshes, ...this.payoffs.flies.meshes, this.stars, this.floor, this.spot, this.settled]; }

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
    if (this.payoffs.crack.views(renderer, scene, this.sky, this.group, this.fill, this.warming) && !this.warming) return;
    const turn = this.drawn++ % 3;
    if (this.warming || turn) this.openings.views(renderer, scene, this.sky, this.drawn, this.warming);
    if (this.warming || (!turn && AROUND.wanted)) AROUND.draw(renderer, scene, this.sky, this.warming);
  } }

  /** A scene, held to the rules. */
  private calm(sc: any) {
    const held = this.pinSolo && SOLOS.find(x => x.endsWith(this.pinSolo!)), solo: Solo | null = held || (this.pin ? null : SOLOS.includes(sc.solo) ? sc.solo : null);
    let els: number[] = (this.pin ?? sc.elements).filter((e: number) => this.pin || (allowed(e) && this.affords(e) && !(solo && (Room.figure(e) || PAINT.has(e)))));
    if (!els.length) els = solo ? [12] : [0, 12];
    if (!this.pin) els = this.fixed ?? this.suit(els, solo);
    this.solos.show(solo, this.vis?.rand?.() ?? 0.5, this.at.yaw + (Math.random() < 0.5 ? -1 : 1) * (0.18 + Math.random() * 0.2), this.at.pitch); // (a little to one side: near enough to be seen, and the very middle is not theirs to fill)
    // (The bass either rings round several centres or lifts the light: never one ring out of your gaze, nor a road.)
    const bassMode = els.includes(8) ? [2, 6] : [4, 1];
    return { ...sc, elements: els, solo, own: solo ? sc.own : undefined, ink: null, look: 'clean', weave: NO_WEAVE, tilt: [0, 0, 0], bassMode,
      shape: [sc.shape[0], 0, sc.shape[2], Math.min(sc.shape[3], 0.3)], mixes: [Math.min(1, sc.mixes[0] + 0.3), 0, 0, sc.mixes[3]], fold: [0, sc.fold[1], sc.fold[2], sc.fold[3]],
      poly: [sc.poly[0], Math.min(1, sc.poly[1]), Math.max(-0.4, Math.min(0.4, sc.poly[2])), sc.poly[3]] };
  }

  /** How many of the show's elements there is room for now. */
  private get room_() { return this.now.act.role === 'tail' || this.now.act.scene ? 1 : Math.max(1, Math.round(0.6 + this.amount * 5)); }
  /** A scene's elements, to suit where we are: fewer when the song is quiet, the dotted figures more often, and on open ground a painting for the far sky. */
  private suit(els: number[], solo: Solo | null) {
    const n = this.room_, k = this.scenes++, place = PLACES[this.fill.place]; els = els.slice();
    const first = (e: number) => { els = [e, ...els.filter(x => x !== e && !(PAINT.has(x) && PAINT.has(e)))]; };
    const { role, bare, theme, take } = this.now.act; if ((role === 'tail' && this.ending !== 'the stars') || this.now.act.scene) return [39]; // (fireflies, which come with the hats: there are none now)
    if (bare || role === 'tail') return [31]; // (the galaxy, which stands behind it already: so nothing at all in front)
    // What suits the level it will be (each has a grade, grades.ts); in place of what does not, something that does and has not been lately.
    const level = this.now.level, fit = (e: number) => suits(ELEMENTS[e].name, level);
    // A part that comes back has the effects it had, and one more each time; and the song keeps to a handful until its finale.
    const core = this.cores.get(theme), full = role !== 'finale' && this.book.size >= 9, fresh = (e: number) => this.book.has(e) ? 0.15 : full ? -2 : this.past.has(e) ? -0.4 : 0;
    if (core) els = [...core.els, ...els.filter(e => !core.els.includes(e))];
    els = els.filter(e => (fit(e) > 0.4 || (core?.els.includes(e) && fit(e) > 0.1)) && (this.book.has(e) || !full));
    for (const e of ELEMENTS.map((_, e) => ({ e, k: fit(e) - (this.lately.includes(e) ? 0.4 : 0) + fresh(e) + Math.random() * 0.5 })).filter(x => allowed(x.e) && this.affords(x.e) && fit(x.e) > 0.6).sort((a, b) => b.k - a.k).map(x => x.e)) if (els.length < n && !els.includes(e) && !(PAINT.has(e) && (solo || place.round || els.some(x => PAINT.has(x))))) els.push(e);
    if (!core && !solo && k % 3 === 1 && !els.some(e => DOTS.includes(e)) && n > 1) first(DOTS[Math.floor(k / 3) % 2]);
    if (!place.round && (place.stage === 'horizon' || place.stage === 'city') && !solo && !core) { const B = BEHIND.filter(e => fit(e) > 0.6 && (!full || this.book.has(e))); if (B.length) first(B[(k * 3) % B.length]); }
    // (An atom is coming: no other figure made of dots beside it.)
    if (this.shape.visits.some(v => v.name === ATOM && !v.big && v.hit === this.now.act.a)) els = els.filter(e => !Room.figure(e));
    const alone = this.payoffs.flies.holds(this.now.act.a); if (alone) els = els.filter(e => !Room.figure(e));
    els = els.slice(0, alone ? Math.min(n, 2) : n);
    // (What it has in its first showing is what it is known by; each time round it takes one more with it.)
    if (!this.pin && !this.warming && role !== 'finale') { for (const e of els) this.book.add(e); if (!core) this.cores.set(theme, { els: els.slice(0, 3), take }); else if (take > core.take || core.els.length < 2) { core.take = take; const more = els.find(e => !core.els.includes(e)); if (more !== undefined) core.els.push(more); } }
    this.lately = [...els, ...this.lately].slice(0, 12); return els;
  }
  /** The elements in step with the song between scenes: one more as it climbs, one fewer as it sinks. */
  private trim(s: number) {
    const v = this.vis, cur = v.current; if (!cur || this.pin || cur.solo || s - this.trimmed < 2.5 || this.now.act.bare || this.now.act.scene || this.now.act.role === 'tail') return;
    const n = this.room_, have = cur.elements.length; if (Math.abs(n - have) < 1) return;
    this.trimmed = s; const more = n > have ? v.orchestrate(s, (e: number) => e > 0 && !cur.elements.includes(e) && suits(ELEMENTS[e].name, this.now.level) > 0.5 && !((this.payoffs.atom.showing || this.payoffs.flies.holds(s)) && Room.figure(e)) && (this.book.size < 9 || this.book.has(e) || this.now.act.role === 'finale')).filter((e: number) => e > 0 && !cur.elements.includes(e) && !(PAINT.has(e) && cur.elements.some((x: number) => PAINT.has(x)))) : [];
    const els = n > have ? [...cur.elements, ...more.slice(0, 1)] : cur.elements.slice(0, have - 1); if (els.length === have) return;
    this.scenes--; this.fixed = els; v.applyScene(cur); this.fixed = null;
  }
  /** The dearest element of those left (2.2 ms at full size) stays out of the places that already take about 8 of a frame's 11. */
  private affords(e: number) { return e !== 29 || !DEAR.test(this.fill.name); }
  private fixed: number[] | null = null; private lately: number[] = [];
  /** Each theme's effects (shape.ts says what the themes are), all that this song has used, and what the last one did. */
  private cores = new Map<string, { els: number[]; take: number }>(); private book = new Set<number>(); private past = new Set<number>();

  /** The guest of this act (shape.ts), while it is here. */
  private cast(s: number): Solo | null {
    if (this.ending === 'the ball') return 'the ball'; if (this.payoffs.flies.holds(s)) return null; // (the animal has the sky to itself)
    const { guest, from, to } = this.now.act; if (!guest || s < from - 0.05 || s > to || this.pin) return null;
    // (The showpieces are the heaviest things here: with the detail low, the globe of beads instead.)
    return (this.detail > 0.4 || !HEAVY.has(guest) ? guest : 'the clock') as Solo;
  }
  /** A new act: another place, and a scene to go with it. And the guest comes and goes at its own times. */
  private story(s: number, running: boolean) {
    const v = this.vis, { act } = this.now, held = this.pin || this.pinSolo; if (!running) return;
    if (this.acted !== act.a) {
      const first = this.acted === null; this.acted = act.a; this.fill.go(act.place, act.back, s);
      if (!held) { v.newScene(s, 'verse', `act/${act.theme}`, false); if (first) v.V.crash.value = 0; }
    } else if (!held && (v.current?.solo ?? null) !== this.cast(s) && s - v.lastSceneAt > 1) {
      if (this.cast(s)) v.applyScene(v.withSolo(v.current, this.cast(s))); else v.applyScene({ ...(v.current.own ?? v.current), solo: null, own: undefined, palette: v.current.palette });
    }
    this.trim(s);
  }
  /** Another song: back to the beginning. */
  again(seed: number) { this.shape.reset(seed); this.past = this.book; this.book = new Set(); this.cores.clear(); this.payoffs.reset(); this.acted = null; this.scenes = 0; this.trimmed = -99; this.gathered = -1; this.now = this.shape.at(0); this.fill.go(this.now.act.place, this.now.act.back, 0); }
  get showing(): string[] { return [`in ${this.fill.name}`, ...this.payoffs.showing, ...(this.wash.name ? [`washed in ${this.wash.name}`] : []), ...(this.solos.showing ? [this.solos.showing.toUpperCase()] : []), ...this.vis.showing]; }
  /** A fair moment to put words up: no drop just gone or nearly here. */
  quiet(s: number) { return !this.vis.lifts.some((l: any) => l.size > 0.45 && l.t > s - 2 && l.t < s + 4); }

  setMode(m: number, s: number) {
    this.mode = ((m % TESTS.length) + TESTS.length) % TESTS.length;
    this.modeAt = s;
    this.anchor = { yaw: this.at.yaw, pitch: Math.max(-0.2, Math.min(0.2, this.at.pitch)) };
    for (const p of [...this.vis.pools, ...this.kicks, ...this.voices, this.motes, this.sparks, this.openings, ...this.room.things]) p.clear();
  }

  update(s: number, dt: number, look: Look, running: boolean) {
    const { vis, V, score } = this, frontier = score.final ? Infinity : score.frontierSec, eye = look.eye, w = eye?.w ?? 0;
    const turn = eye ? Math.atan2(Math.sin(eye.yaw - look.yaw), Math.cos(eye.yaw - look.yaw)) : 0;
    this.at = { yaw: look.yaw + turn * w, pitch: eye ? mix(look.pitch, eye.pitch, w) : look.pitch };
    if (s < this.lastS - 0.05 || s > this.lastS + 1) {
      this.ptr = 0; while (this.ptr < score.events.length && score.events[this.ptr].t <= s) this.ptr++;
      this.liftPtr = 0; this.gathered = -1; this.acted = null; this.trimmed = -99; this.shells = 0;
    }
    this.lastS = s; this.now = this.shape.at(s); if (this.warming) this.now = { ...this.now, level: 1, light: 1 }; const dark = this.now.light;
    this.fx.update(s, dt, running, 0, 1);
    this.cam.rotation.set(look.pitch, -look.yaw, 0, 'YXZ'); this.cam.updateMatrixWorld();
    const show = this.mode === 0;
    vis.group.visible = vis.dome.visible = this.fill.group.visible = this.skies.group.visible = this.room.group.visible = this.solos.group.visible = show;
    if (show) {
      const yaw = look.yaw; this.story(s, running);
      vis.update(s, dt, { yaw, pitch: look.pitch, yawVel: 0, predictYaw: () => yaw, eye }, frontier, running);
      if (vis.takeCrash()) this.anchor = { yaw: this.at.yaw, pitch: Math.max(-0.25, Math.min(0.35, this.at.pitch)) }, this.roomHue = vis.palHue().hue, this.room.place(this.at.yaw, this.at.pitch);
      // What the show wrote for this frame, put right.
      V.gaze.value.copy(toward(this.anchor.yaw, this.anchor.pitch)); V.gazeAz.value = Math.atan2(Math.sin(this.anchor.yaw), Math.cos(this.anchor.yaw));
      V.steady.value = 1; V.releaseT.value = 99; V.tilt.value.set(0, 0, 0); V.fold.value.x = 0; V.shape.value.y = 0; V.mixes.value.y = V.mixes.value.z = 0;
      V.crash.value = Math.min(V.crash.value, 0.45);
      if (V.demo.value.x !== 0 && V.demo.value.x !== 2 && V.demo.value.x !== 5) V.demo.value.x = [0, 2, 5][Math.floor(V.demo.value.x) % 3];
      V.dim.value = Math.max(V.dim.value, 0.5 * this.room.update(s, dt, V, vis.weights, this.roomHue, this.warming));
      const solo = this.solos.update({ s, dt, score, frontier, lifts: vis.lifts, notes: vis.noteAct, hue: this.roomHue, light: running || this.warming ? 0.75 + vis.arcLvl * 0.4 : 0.4, warming: this.warming, rest: this.ending === 'the ball' ? Math.min(1, Math.max(0.001, (s - this.shape.bow) / (this.shape.close - 1 - this.shape.bow))) : 0 });
      V.dim.value = Math.max(V.dim.value, solo * 0.4);
      this.fill.detail = this.warming ? 1 : this.amount; this.fill.most = this.detail; this.fill.level = this.now.level; this.fill.update(s, dt, score, running ? frontier : 0, this.roomHue, (running || this.warming ? 0.7 + this.now.level * 0.45 : 0.4) * dark, this.warming, this.at, vis.lifts);
      // (The explosion has the sky to itself: what hangs there goes in the last moments before it, not after.)
      const soon = this.shape.visits.find(v => v.name === ATOM && v.big && s < v.hit && s > v.hit - 2.2); this.clearing = !!soon; if (soon) for (const f of this.wheels.items) if (f) f.life = Math.min(f.life, soon.hit - f.t0);
      const round = this.fill.round; this.skies.update(dt, V, vis.weights, (soon || this.scene === ATOM || (this.ending as string) === ATOM ? 0 : 1 - round) * (this.fill.wet ? 1 : this.fill.floor), soon && s > soon.hit - 1.5 ? '' : this.fill.back, this.warming); if (!this.pin) { Skies.hush(V, DOME, round); vis.dome.visible = round < 0.98 || this.warming; } // (inside one of the show's own backgrounds, nothing is painted behind it, and the card has that much less to do)
      this.wash.want = this.ending || this.scene ? 'none' : (process.env.WASH as any) ?? null; this.wash.update(s, running ? dt : 0, score, this.roomHue);
      U.kick.value *= 0.3;
    }
    const { act } = this.now, mid = this.scene && this.scene !== 'the blast' ? this.scene as Ending : null;
    this.endings.update(show ? mid ?? this.ending : null, s, dt, mid ? act.a : this.shape.bow, mid ? act.b : this.shape.close, this.at.yaw, this.warming);
    // (It goes up where the last atom hung, unless you have turned away from that since. It may also be on the song's last note.)
    const hung = this.payoffs.atom.yaw, there = hung !== null && Math.abs(Math.atan2(Math.sin(hung - this.at.yaw), Math.cos(hung - this.at.yaw))) < 0.9 ? hung : this.at.yaw, bow = show && this.ending === ATOM as string;
    this.blast.update(show && this.scene === ATOM ? act.a : bow ? this.shape.bow : null, bow ? this.shape.close : act.b, s, score, there, this.warming);
    const stand = PLACES[this.fill.place]; this.payoffs.update({ s, dt, score, shape: this.shape, look, hue: this.roomHue, light: dark, show, running, warming: this.warming, empty: act.bare || !!act.scene || act.role === 'tail',
      dry: act.bare || !!act.scene || act.role === 'finale' || act.role === 'tail' || !DAMP.includes(stand.stage), lamp: SUNS[stand.name] ?? null, high: stand.stage === 'city' ? 0.72 : 0.42, floor: this.fill.floor, other: () => { const P = PLACES.map((_, i) => i).filter(i => i !== this.fill.place && OPEN.includes(PLACES[i].stage) && !PLACES[i].only), place = P[Math.floor(Math.random() * P.length)]; return { place, back: PLACES[place].backs?.[0] ?? '' }; } });
    if (running) this.notes(s, frontier, show);
    // (The glass has just broken: what is behind it is there already.)
    const { crack } = this.payoffs; if (crack.breaks(s) && crack.next) { if (this.fill.place !== crack.next.place) this.fill.go(crack.next.place, crack.next.back, s); this.fill.snap(); }
    if (show && running) this.gather(s);
    const light = (show ? 0.7 + this.now.level * 0.5 : 1) * dark;
    for (const k of this.kicks) k.update(s, light);
    for (const v of this.voices) v.update(s, light);
    this.openings.update(s, score.beats, this.at.yaw, show ? light : 0, this.warming); this.motes.update(s, light); this.sparks.update(s, light * 0.8);
    const stars = this.mode === 3 ? 1 : this.mode === 1 || this.mode === 2 ? 0 : (1 - 0.78 * this.fill.floor) * dark;
    // (An empty pool still costs a draw for each eye.)
    for (const p of [...vis.pools, ...this.kicks, ...this.voices, this.motes, this.sparks]) p.mesh.visible = this.warming || p.items.some(Boolean);
    this.starLight.opacity += (stars - this.starLight.opacity) * (1 - Math.exp(-dt / 0.4));
    const ground = show ? 0.55 * this.fill.floor * (1 - this.fill.water) : this.mode === 3 ? 0.8 : 0;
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
        if (this.now.act.bare || this.now.act.scene || this.now.act.role === 'tail') continue;
        const much = this.amount, n = this.kicked++, side = (r() < 0.5 ? -1 : 1) * (0.45 + r() * 1.1), hue = this.vis.palHue().hue;
        // (Every fourth kick opens something worth looking into, where you will see it but not in the very middle; two in eight an outline, further out. The floor has all of them.)
        if (n % 4 === 0 && much > 0.2 && this.openings.count < (much > 0.7 ? 3 : much > 0.45 ? 2 : 1)) this.openings.add(e.t, 3.5 + r() * 3, a.yaw, a.pitch, this.solos.where, this.detail > 0.4);
        else if (much > 0.35 && (n % 8 === 3 || n % 8 === 6)) this.kicks[(n >> 1) % 4].add({ t0: e.t, life: 0.85, pop: 0.3, fadeOut: 0.7, grow: 0.35, wobble: 0, spin: (r() - 0.5) * 1.2, vAz: 0, vEl: 0,
          az: a.yaw + side, el: 0.15 + (r() - 0.5) * 1.1, size: (4 + r() * 5) * (0.6 + e.vel * 0.5), hue, sat: 0.7, vel: 0.35 + e.vel * 0.5 });
      } else if (this.mode < 4) for (let i = 0; i < 3; i++) {
        const own = this.mode === 1;
        this.burst(e.t + i * 0.09, own ? a.yaw + (r() - 0.5) * 2.4 : this.anchor.yaw, own ? (r() - 0.5) * 1.3 : this.anchor.pitch, r(), 18, 0.42);
      }
    }
  }

  /**
   * A note, as a thing of its own. Where solid shapes belong (`solids`) they come in numbers: the tune in gems, high notes
   * high, the bass in hoops that stand on the ground. Anywhere else a note is a small galaxy opening in space, a paper
   * lantern over open country, or a beam of light out of the floor, and now and then a gem.
   */
  private drop(t: number, pitch: number, vel: number, dur: number, bass: boolean) {
    const { room, at } = this, r = Math.random, on = this.vis.target as Float32Array, stay = Math.min(5, 0.5 + dur * 1.2);
    const much = this.amount, solid = this.solids; if ((this.now.act.role === 'tail' && this.ending !== 'the stars') || this.scene === 'the blast') return; if (this.now.act.bare || this.now.act.scene || this.now.act.role === 'tail') { if (!bass && r() < 0.6) this.voice(t, pitch, vel, stay); return; }
    if (!solid && r() > (bass ? 0.06 : 0.1) * much) { if (!bass && !(on[12] > 0 && r() < 0.5) && r() < 0.3 + much * 0.5) this.voice(t, pitch, vel, stay); return; }
    if (r() > (bass ? 0.35 + much * 0.4 : 0.3 + much * 0.45) || (bass ? on[17] > 0 : on[12] > 0 && r() < 0.5)) return; // (the bubbles or the flowers have it)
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

  private clearing = false;
  private voice(t: number, pitch: number, vel: number, stay: number) {
    if (this.clearing) return;
    const r = Math.random, { at } = this, stage = PLACES[this.fill.place].stage, hue = this.vis.palHue().hue, yaw = at.yaw + (r() - 0.5) * 2.4, el = Math.max(-0.1, Math.min(0.95, ((pitch - 60) / 30) * 0.6 + 0.1 + (r() - 0.5) * 0.25));
    const sp = { t0: t, pop: 0.3, grow: 0, wobble: 0, vAz: 0, vEl: 0, spin: 0, az: yaw, el, hue, sat: 0.7, vel };
    if (stage === 'sea') return; // (no galaxies nor lanterns in the sea)
    if (stage === 'space' || (stage === 'circuit' && r() < 0.4) || (stage === 'inside' && r() < 0.5)) {
      // (None in front of the planet and its rings: those go as far below as they were above.)
      let up = stage === 'space' ? el - 0.25 + (r() - 0.5) * 0.9 : el; const off = Math.atan2(Math.sin(yaw - 0.43), Math.cos(yaw - 0.43)); if (this.fill.back.includes('planets') && Math.hypot(off * Math.cos(up), up - 0.48) < 0.68) up = -0.28 - r() * 0.5;
      this.wheels.add({ ...sp, el: up, life: 2.5 + stay, fadeOut: 2, size: 4 + r() * 5 + vel * 2, spin: (r() < 0.5 ? -1 : 1) * (0.35 + r() * 0.5), hue: hue + r() * 0.3, sat: 0.55 });
    } else if (stage === 'floor' || stage === 'circuit') { const d = 5 * Math.pow(8, r()); this.beams.add({ ...sp, d, el: Math.asin(FLOOR / d), life: 0.5 + stay * 0.6, pop: 0.12, fadeOut: 0.5 + stay * 0.3, size: (60 / d) * (0.5 + 0.9 * Math.max(0.1, Math.min(1, (pitch - 40) / 50))) * Math.pow(d / 5, 0.4), hue: hue + ((pitch % 12) / 12) * 0.3, sat: 0.85 }); }
    else this.lanterns.add({ ...sp, el: Math.max(0.02, el * 0.7), life: 3 + stay, fadeOut: 1.6, size: 1.5 + r() * 1.5 + vel, vEl: 0.012 + r() * 0.012, wobble: 0.003, hue: 0.04 + r() * 0.07 + (r() < 0.25 ? 0.5 : 0), sat: 0.8 });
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
    // The finale has its fireworks (fireworks.ts). In the mirrors after it, a small ball of sparks bursts on every beat instead; and the last note is the biggest of all.
    const { shape } = this, B = this.score.beats; if (s < shape.finale - 1) this.shells = 0;
    if (s > shape.finale - 0.3) for (; this.shells < B.length && B[this.shells].t < s + 0.3; this.shells++) { const t = B[this.shells].t; if (t < s - 0.1 || t > shape.bow - 0.2 || this.fill.back.includes('fireworks')) continue; const r = Math.random; this.burst(t, this.at.yaw + (r() - 0.5) * 2.6, 0.2 + r() * 0.6, this.vis.palHue().hue + r() * 0.4, this.detail > 0.4 ? 12 : 8, 0.24 + r() * 0.16, 16 * Math.pow(5, r()), true); }
    const l = shape.bow > s - 0.1 && shape.bow - s < 2.6 ? { t: shape.bow, size: 1 } : lifts[this.liftPtr];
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
