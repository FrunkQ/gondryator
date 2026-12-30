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
import { makeSpriteMaterial } from '../../src/render/shaders';
import { Visualiser } from '../../src/render/visualiser';
import { FxDirector } from '../../src/render/fx';
import { U } from '../../src/render/shaders';
import { NO_WEAVE } from '../../src/render/loom';
import { MINTERATOR } from '../../src/packs/minterator';
import { sectionAt, type Score } from '../../src/score/types';

/** Elements of the show that break the rules (indices into ELEMENTS): see each one's reason. */
const OUT = new Map<number, string>([
  [3, 'stars streaming past'], [4, 'rings flung out of one point'], [7, 'a floor streaming towards you'], [10, 'the whole sky swelling'],
  [16, 'the whole sky zooming'], [22, 'falling down a tunnel'], [23, 'some of its bars are rings round one point'], [26, 'the whole view turning'],
  [28, 'rings filling the view'], [30, 'a ripple out of one point'], [31, 'a spiral turning the sky'], [36, 'the whole view spinning and zooming'],
  [37, 'the whole view falling'], [41, 'its spots sweep the room: to come back slowed'],
]);
const allowed = (e: number) => !OUT.has(e);

export const TESTS = ['the show', 'test 1: bursts everywhere', 'test 2: the same bursts, one centre', 'test 3: one centre, with fixed stars', 'eye check'] as const;

/** Where you look: the head, and the eyes once settled (radians; right and up are positive). */
export interface Look { yaw: number; pitch: number; eye: { yaw: number; pitch: number; w: number } | null; raw: { yaw: number; pitch: number } | null }

const AHEAD = 0.35; // (as visualiser.ts PREROLL: things may start opening this long before their note)
const toward = (yaw: number, pitch: number, r = 1) => new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(r);
const mix = (a: number, b: number, k: number) => a + (b - a) * k;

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
  private kicks: any; private motes: any; private sparks: any;
  private stars: THREE.InstancedMesh; private starLight: THREE.MeshBasicMaterial;
  private spot: THREE.Mesh; private settled: THREE.Mesh;
  private anchor = { yaw: 0, pitch: 0 };
  private at = { yaw: 0, pitch: 0 };
  private ptr = 0; private liftPtr = 0; private lastS = -1e9;
  private points: { yaw: number; pitch: number }[] = [];
  private gathered = -1;
  /** Hold these elements on (for trying one out), or null. */
  pin: number[] | null = null;

  constructor(private score: Score) {
    // The show thinks a camera sits at the middle of the room: yours are drawn from where your eyes really are.
    this.cam = new THREE.PerspectiveCamera();
    const vis: any = this.vis = new Visualiser(MINTERATOR, score, this.cam);
    this.V = vis.V;
    this.fx.setScore(score);
    vis.group.remove(vis.stage.group); vis.stage = null; // (the solos, for later: some zoom)
    vis.planned = true;                                 // (the curtains are drawn on the finished picture, which a headset can't use)
    vis.castSolo = () => null; vis.pickInk = () => null;
    const orchestrate = vis.orchestrate, applyScene = vis.applyScene;
    vis.orchestrate = (s: number, suits: (e: number) => boolean = () => true) => orchestrate.call(vis, s, (e: number) => allowed(e) && suits(e));
    vis.applyScene = (sc: any) => applyScene.call(vis, this.calm(sc));
    vis.applyScene(vis.makeScene());
    this.group.add(vis.group);
    this.sky.add(vis.dome); vis.dome.frustumCulled = false;

    // Real depth: each kind of thing hangs at its own distance, from arm's length to across a hall.
    const far: [string, number][] = [['flowers', 5], ['bubbles', 3.5], ['bursts', 9], ['confetti', 2.6], ['flakes', 12], ['comets', 14], ['fireflies', 1.8], ['petals', 3], ['rings', 6], ['stars', 7], ['frost', 6]];
    for (const [name, d] of far) vis[name].mesh.scale.setScalar(d / 60);
    for (const p of vis.camels) p.mesh.scale.setScalar(8 / 60);
    // New things open round your eyes, up and down as well as side to side.
    for (const p of vis.pools) { const add = p.add; p.add = (sp: any) => { sp.el += this.at.pitch * 0.6; add.call(p, sp); }; }
    const Pool = vis.flowers.constructor;
    const diamond = vis.confetti.mesh.geometry;
    this.kicks = new Pool(new THREE.RingGeometry(0.93, 1, 64, 1), makeSpriteMaterial('flat'), 48); this.kicks.mesh.scale.setScalar(8 / 60);
    this.motes = new Pool(new THREE.CircleGeometry(1, 12), makeSpriteMaterial('spike'), 700); this.motes.mesh.scale.setScalar(5 / 60);
    this.sparks = new Pool(diamond, makeSpriteMaterial('flat'), 3000); this.sparks.mesh.scale.setScalar(6 / 60);
    // (three.js draws see-through shapes with two sides twice, back then front. These are flat and only add light: once is the same.)
    for (const p of [...vis.pools, this.kicks, this.motes, this.sparks]) p.mesh.material.forceSinglePass = true;
    this.group.add(this.kicks.mesh, this.motes.mesh, this.sparks.mesh);

    // The stars that belong to your room.
    this.starLight = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.stars = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 8), this.starLight, 700);
    this.stars.frustumCulled = false; this.stars.renderOrder = -5;
    const m = new THREE.Object3D(), c = new THREE.Color();
    for (let i = 0; i < 700; i++) {
      const y = 1 - (2 * (i + 0.5)) / 700, a = i * 2.39996 + Math.sin(i * 91.7) * 0.6, r = Math.sqrt(1 - y * y), k = Math.abs(Math.sin(i * 12.9898) * 43758.5) % 1;
      m.position.set(Math.cos(a) * r, y, Math.sin(a) * r).multiplyScalar(40); m.lookAt(0, 0, 0); m.scale.setScalar(0.06 + 0.09 * k * k); m.updateMatrix();
      this.stars.setMatrixAt(i, m.matrix); this.stars.setColorAt(i, c.setHSL(0.6 - 0.5 * (k > 0.8 ? 1 : 0), 0.3, 0.5 + 0.4 * k));
    }
    this.group.add(this.stars);
    const dot = (r0: number, r1: number, color: number) => { const x = new THREE.Mesh(new THREE.RingGeometry(r0, r1, 40), new THREE.MeshBasicMaterial({ color, transparent: true, depthTest: false })); x.renderOrder = 20; x.frustumCulled = false; this.group.add(x); return x; };
    this.spot = dot(0, 0.03, 0xffe08a); this.settled = dot(0.16, 0.18, 0x66ccff);
  }
  private cam: THREE.PerspectiveCamera;

  /** Everything with a shader, for building them ahead. */
  get meshes(): THREE.Object3D[] { return [...this.vis.meshes, this.kicks.mesh, this.motes.mesh, this.sparks.mesh, this.stars, this.spot, this.settled]; }

  /** A scene, held to the rules. */
  private calm(sc: any) {
    let els: number[] = (this.pin ?? sc.elements).filter((e: number) => this.pin || allowed(e));
    if (!els.length) els = [0, 12];
    // (The bass either rings round several centres or lifts the light: never one ring out of your gaze, nor a road.)
    const bassMode = els.includes(8) ? [2, 6] : [4, 1];
    return { ...sc, elements: els, solo: null, own: undefined, ink: null, look: 'clean', weave: NO_WEAVE, tilt: [0, 0, 0], bassMode,
      shape: [sc.shape[0], 0, sc.shape[2], Math.min(sc.shape[3], 0.3)], mixes: [Math.min(1, sc.mixes[0] + 0.3), 0, 0, sc.mixes[3]], fold: [0, sc.fold[1], sc.fold[2], sc.fold[3]],
      poly: [sc.poly[0], Math.min(1, sc.poly[1]), Math.max(-0.4, Math.min(0.4, sc.poly[2])), sc.poly[3]] };
  }

  setMode(m: number, s: number) {
    this.mode = ((m % TESTS.length) + TESTS.length) % TESTS.length;
    this.modeAt = s;
    this.anchor = { yaw: this.at.yaw, pitch: Math.max(-0.2, Math.min(0.2, this.at.pitch)) };
    for (const p of [...this.vis.pools, this.kicks, this.motes, this.sparks]) p.clear();
  }

  update(s: number, dt: number, look: Look, running: boolean) {
    const { vis, V, score } = this, frontier = score.final ? Infinity : score.frontierSec, eye = look.eye, w = eye?.w ?? 0;
    const turn = eye ? Math.atan2(Math.sin(eye.yaw - look.yaw), Math.cos(eye.yaw - look.yaw)) : 0;
    this.at = { yaw: look.yaw + turn * w, pitch: eye ? mix(look.pitch, eye.pitch, w) : look.pitch };
    if (s < this.lastS - 0.05 || s > this.lastS + 1) {
      this.ptr = 0; while (this.ptr < score.events.length && score.events[this.ptr].t <= s) this.ptr++;
      this.liftPtr = 0; this.gathered = -1;
    }
    this.lastS = s;
    this.fx.update(s, dt, running, 0, 1);
    this.cam.rotation.set(look.pitch, -look.yaw, 0, 'YXZ'); this.cam.updateMatrixWorld();
    const show = this.mode === 0;
    vis.group.visible = vis.dome.visible = show;
    if (show) {
      const yaw = look.yaw;
      vis.update(s, dt, { yaw, pitch: look.pitch, yawVel: 0, predictYaw: () => yaw, eye }, frontier, running);
      if (vis.takeCrash()) this.anchor = { yaw: this.at.yaw, pitch: Math.max(-0.25, Math.min(0.35, this.at.pitch)) };
      // What the show wrote for this frame, put right.
      V.gaze.value.copy(toward(this.anchor.yaw, this.anchor.pitch)); V.gazeAz.value = Math.atan2(Math.sin(this.anchor.yaw), Math.cos(this.anchor.yaw));
      V.steady.value = 1; V.releaseT.value = 99; V.tilt.value.set(0, 0, 0); V.fold.value.x = 0; V.shape.value.y = 0; V.mixes.value.y = V.mixes.value.z = 0;
      V.crash.value = Math.min(V.crash.value, 0.45);
      if (V.demo.value.x !== 0 && V.demo.value.x !== 2 && V.demo.value.x !== 5) V.demo.value.x = [0, 2, 5][Math.floor(V.demo.value.x) % 3];
      U.kick.value *= 0.3;
    }
    if (running) this.notes(s, frontier, show);
    if (show && running) this.gather(s);
    const light = show ? 0.75 + vis.arcLvl * 0.5 : 1;
    this.kicks.update(s, light); this.motes.update(s, light); this.sparks.update(s, light * 0.8);
    const stars = this.mode === 3 ? 1 : this.mode === 1 || this.mode === 2 ? 0 : 0.22;
    // (An empty pool still costs a draw for each eye.)
    for (const p of [...vis.pools, this.kicks, this.motes, this.sparks]) p.mesh.visible = this.warming || p.items.some(Boolean);
    this.starLight.opacity += (stars - this.starLight.opacity) * (1 - Math.exp(-dt / 0.4));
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
      if (s - e.t > 0.3 || (e.kind !== 'kick' && e.kind !== 'snare')) continue;
      if (show) {
        if (e.kind !== 'kick') continue;
        const energy = sectionAt(this.score, e.t).section?.energy ?? 0.5, n = energy > 0.6 ? 2 : 1, hue = this.vis.palHue().hue;
        for (let i = 0; i < n; i++) this.kicks.add({ t0: e.t, life: 0.85, pop: 0.3, fadeOut: 0.7, grow: 0.35, wobble: 0, spin: 0, vAz: 0, vEl: 0,
          az: a.yaw + (r() - 0.5) * 1.5, el: a.pitch * 0.8 + (r() - 0.5) * 0.9, size: (4 + r() * 5) * (0.6 + e.vel * 0.5), hue, sat: 0.7, vel: 0.35 + e.vel * 0.5 });
      } else if (this.mode < 4) for (let i = 0; i < 3; i++) {
        const own = this.mode === 1;
        this.burst(e.t + i * 0.09, own ? a.yaw + (r() - 0.5) * 2.4 : this.anchor.yaw, own ? (r() - 0.5) * 1.3 : this.anchor.pitch, r(), 18, 0.42);
      }
    }
  }

  /** Two rings of sparks flying out from one place. */
  private burst(t: number, az: number, el: number, hue: number, n: number, speed: number) {
    for (let ring = 0; ring < 2; ring++) for (let i = 0; i < n; i++) {
      const th = Math.random() * 0.2 + (i / n) * Math.PI * 2 + ring * 0.2, v = speed * (ring ? 0.55 : 1);
      this.sparks.add({ t0: t, life: 1.9, pop: 0.05, fadeOut: 1.1, grow: 0, wobble: 0, az, el, vAz: (Math.cos(th) * v) / Math.max(0.35, Math.cos(el)), vEl: Math.sin(th) * v,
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
    this.points = Array.from({ length: n }, (_, i) => ({ yaw: this.at.yaw + (i / n) * Math.PI * 2 + (r() - 0.5) * 0.4, pitch: (r() - 0.35) * 1.1 }));
    for (const p of this.points) {
      const hue = this.vis.palHue().hue;
      for (let i = 0; i < 26; i++) {
        const t0 = Math.max(s, l.t - 2.3 + r() * 1.5), left = l.t - t0, th = r() * Math.PI * 2, d = 0.18 + r() * 0.3;
        const az = (Math.cos(th) * d) / Math.max(0.35, Math.cos(p.pitch)), el = Math.sin(th) * d;
        if (left > 0.15) this.motes.add({ t0, life: left, pop: 0.1, fadeOut: 0.05, grow: 0, wobble: 0, az: p.yaw + az, el: p.pitch + el, vAz: -az / left, vEl: -el / left, size: 0.45, spin: 0, hue, sat: 0.8, vel: 0.5 });
      }
      this.burst(l.t, p.yaw, p.pitch, hue, 16, 0.3 + l.size * 0.25);
    }
  }
}
