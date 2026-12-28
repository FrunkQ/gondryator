// The other window. A second pass-by spawner, mirrored to the far side of the carriage, plays the
// same score into invented worlds that alternate by section (see packs/other-side.ts). Each new world
// arrives like a page turning (spawner.ts `pageTurn`, render/farworld.ts): a clean edge sweeps across
// the window in the beat before its section. Space has stars all the way down; the pop-up book has a
// paper sky and floor.
// On breakdowns and drops the disco takes over: the Minterator's backdrops (render/visualiser.ts)
// fill that side of the sky and the floor, on the same score, while the scenery keeps passing in
// trippy paint. The intro and the last stretch stay the ride itself.
// Only ever on the far side: the main window never sees any of it.

import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { Spawner, type GazeSource } from './spawner';
import { Pools } from './pool';
import { makeShipyardMaterial } from './shipyard';
import { makeSceneryMaterial, makeLeafMaterial, makeSpaceMaterial, U } from './shaders';
import { FAR, PAPER, SWEEP, makePaperSky, makePaperFloor, Region } from './farworld';
import { BURST, makeCraftSky, makeCraftFloor, makeFlatCraft, makeKraft } from './craft';
import { craftOf } from './models-craft';
import { AIR } from './sky';
import type { Pack } from '../packs/types';
import type { CameraRig } from './rig';
import { sectionAt, type Score } from '../score/types';
import { Visualiser } from './visualiser';

/** The viewer's gaze seen from the mirrored side: facing +z is facing the other window. */
class MirroredGaze implements GazeSource {
  constructor(private g: GazeSource, private limit: number) {}
  private map(y: number) { const m = Math.PI - y; return m > Math.PI ? m - 2 * Math.PI : m; }
  get yaw() { const y = this.map(this.g.yaw); return Math.max(-this.limit, Math.min(this.limit, y)); }
  get pitch() { return this.g.pitch; }
  get yawVel() { return Math.abs(this.map(this.g.yaw)) < this.limit ? -this.g.yawVel : 0; }
  predictYaw(a: number) { const y = this.map(this.g.predictYaw(a)); return Math.max(-this.limit, Math.min(this.limit, y)); }
}

/** The main window's gaze, held still while the viewer is looking out of the other side. */
export class ClampedGaze implements GazeSource {
  constructor(private g: GazeSource, public limit: number) {}
  get yaw() { return Math.max(-this.limit, Math.min(this.limit, this.g.yaw)); }
  get pitch() { return this.g.pitch; }
  get yawVel() { return Math.abs(this.g.yaw) < this.limit ? this.g.yawVel : 0; }
  predictYaw(a: number) { return Math.max(-this.limit, Math.min(this.limit, this.g.predictYaw(a))); }
}

export class OtherSide {
  readonly group = new THREE.Group();
  spawner: Spawner;
  private space: THREE.Mesh;
  /** The hand-made worlds this ride has, each with its share of the view, its sky and its floor. */
  private crafts: { name: string; region: Region; meshes: THREE.Mesh[] }[] = [];
  private crafted = new Map<string, THREE.Material>();
  /** 0..1: this world's colours are its own (no looks, no paint). */
  calm = 0;
  private trip = uniform(0);
  private material: THREE.Material;
  private gaze: MirroredGaze | null = null;
  private disco: Visualiser;
  private discoReveal = uniform(0);
  private discoFloor: THREE.Mesh | null = null;
  private discoAlways = false;

  /** `minTrip` > 0: a permanently psychedelic version of the world (the starship's other side). */
  constructor(private pack: Pack, private rig: CameraRig, private score: Score, camera: THREE.PerspectiveCamera, private minTrip = 0) {
    // ?side=provence (or cosmos) pins the far window's world; ?side=disco keeps the disco on.
    const side = new URLSearchParams(location.search).get('side');
    if (side && pack.themes.some(t => t.name === side)) this.pack = pack = { ...pack, themeCycle: [side as any], themeBySection: {} };
    // ?side=made goes through the hand-made worlds only.
    if (side === 'made' && pack.ownMoments) this.pack = pack = { ...pack, themeCycle: [...pack.ownMoments], themeBySection: {} };
    this.discoAlways = side === 'disco';
    // Its own copy of the scenery material: in space the paint is always a little psychedelic.
    this.material = pack.vehicle === 'ship' ? makeShipyardMaterial(this.trip) : makeSceneryMaterial({ trip: this.trip });
    (this.material as any).side = THREE.DoubleSide; // the mirror flips triangle winding
    const wears = (model: string) => {
      const kind = craftOf(model);
      if (kind && !this.crafted.has(kind)) this.crafted.set(kind, kind === 'kraft' ? makeKraft() : makeFlatCraft());
      return kind ? this.crafted.get(kind)! : null;
    };
    this.spawner = new Spawner(this.forSong(score), rig, score, camera, this.material, new Pools(200, this.material, makeLeafMaterial({ trip: this.trip }), wears));
    this.spawner.group.scale.z = -1;
    this.group.add(this.spawner.group);
    // Space: half a sphere of stars, right down to below the rails (the ground opens to show it).
    const half = new THREE.SphereGeometry(2400, 48, 24, 0, Math.PI); // (phi 0..π is the +z half)
    this.space = new THREE.Mesh(half, makeSpaceMaterial());
    this.group.add(this.space);
    for (const name of ['paper', 'crayon', 'comic', 'kraft']) {
      if (!pack.themes.some(t => t.name === name) || !this.pack.themeCycle.includes(name)) continue;
      const region = name === 'paper' ? FAR.book : new Region();
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(4800, 2400).rotateX(-Math.PI / 2).translate(0, 0.12, 1200 + 3.3), name === 'paper' ? makePaperFloor() : makeCraftFloor(name, region));
      floor.receiveShadow = true;
      const meshes = [new THREE.Mesh(half, name === 'paper' ? makePaperSky() : makeCraftSky(name, region)), floor];
      this.crafts.push({ name, region, meshes });
      this.group.add(...meshes);
    }
    for (const m of [this.space, ...this.crafts.flatMap(c => c.meshes)]) { m.frustumCulled = false; m.renderOrder = -6; }
    this.disco = this.makeDisco(score, camera);
  }

  /** The order of the worlds for this song: its own shuffle of the hand-made ones, taking turns with the others. */
  private forSong(score: Score): Pack {
    const own = this.pack.ownMoments ?? [], made = this.pack.themeCycle.filter(t => own.includes(t)), rest = this.pack.themeCycle.filter(t => !own.includes(t));
    if (made.length < 2 || !rest.length) return this.pack;
    let h = 7;
    for (const c of score.track.hash) h = (h * 31 + c.charCodeAt(0)) % 2147483647;
    for (let i = made.length - 1; i > 0; i--) { h = (h * 48271) % 2147483647; const j = h % (i + 1); [made[i], made[j]] = [made[j], made[i]]; }
    return { ...this.pack, themeCycle: made.flatMap((m, i) => [m, rest[i % rest.length]]) };
  }

  /** The disco: a Minterator show on the far half of the sky (and a floor wearing it, on the train). */
  private makeDisco(score: Score, camera: THREE.PerspectiveCamera) {
    const v = new Visualiser(this.pack, score, camera, { reveal: this.discoReveal });
    this.group.add(v.group);
    if (this.pack.vehicle !== 'ship') {
      if (!this.discoFloor) {
        this.discoFloor = new THREE.Mesh(new THREE.PlaneGeometry(4800, 2400).rotateX(-Math.PI / 2).translate(0, 0.14, 1200 + 3.3), v.farFloorMaterial());
        this.discoFloor.frustumCulled = false;
        this.discoFloor.renderOrder = -5;
        this.group.add(this.discoFloor);
      } else this.discoFloor.material = v.farFloorMaterial();
    }
    return v;
  }

  /**
   * Is the far side a disco at time s? Only on the song's big moments: breakdowns and drops (as
   * sections, or as a break or drop the parser marked), never in the intro or the last stretch, so
   * the ride starts and ends as itself.
   */
  private discoAt(s: number) {
    if (this.pack.farTakeover === false) return false;
    if (this.discoAlways) return true;
    const sc = this.score;
    const { section: sec, index } = sectionAt(sc, s);
    if (!sec || sec.label === 'intro' || sec.label === 'outro' || index === 0) return false;
    if (sc.final && s > sc.track.durationSec - 15) return false;
    if (this.pack.ownMoments?.includes(this.spawner.themeAt(s))) return false;
    if (sec.label === 'breakdown' || sec.label === 'drop') return true;
    for (const m of sc.moments ?? []) {
      if (m.t > s) break;
      if (m.kind === 'drop' && s < m.t + 8) return true;
      if (m.kind === 'break' && s < m.t + Math.max(4, m.dur ?? 0)) return true;
    }
    return false;
  }

  setScore(score: Score, camera: THREE.PerspectiveCamera) {
    this.score = score;
    this.group.remove(this.spawner.group);
    this.spawner.reset(-1e9);
    this.spawner = new Spawner(this.forSong(score), this.rig, score, camera, this.material, this.spawner.pools);
    this.spawner.group.scale.z = -1;
    this.group.add(this.spawner.group);
    this.spawner.refreshLeads();
    this.group.remove(this.disco.group);
    this.disco = this.makeDisco(score, camera);
  }

  /** Objects hidden until the train leaves for space (for shader warm-up). */
  get hidden(): THREE.Object3D[] { return [this.space, ...this.crafts.flatMap(c => c.meshes), ...(this.pack.farTakeover === false ? [] : [...this.disco.meshes, ...(this.discoFloor ? [this.discoFloor] : [])])]; }

  reset(s: number) { this.spawner.reset(s); this.disco.reset(s); }

  update(s: number, dt: number, gaze: GazeSource, frontier: number, running: boolean, trainX: number) {
    this.gaze ??= new MirroredGaze(gaze, THREE.MathUtils.degToRad(this.pack.rig.maxYaw));
    this.spawner.update(s, dt, this.gaze, frontier, running);
    const theme = running ? this.spawner.themeAt(s) : '', turn = this.spawner.pageAt(s, frontier);
    // The edge between the worlds crosses the window in the beat before the section, from ahead.
    const edge = turn ? SWEEP - 2 * SWEEP * turn.k : 0;
    const share = (r: Region, name: string) => {
      const now = running && theme === name, next = running && !!turn && turn.theme === name;
      r.from.value = now ? -SWEEP : next ? edge : SWEEP;
      r.to.value = now && turn && !next ? edge : now || next ? SWEEP : -SWEEP;
      return THREE.MathUtils.clamp(r.share, 0, 1);
    };
    const open = share(FAR.open, 'cosmos');
    let book = 0;
    for (const c of this.crafts) {
      const part = share(c.region, c.name);
      book += part;
      for (const m of c.meshes) { m.visible = part > 0.001; m.position.x = trainX; }
    }
    book = Math.min(1, book);
    this.space.visible = open > 0.001;
    this.space.position.x = trainX;
    // The disco paints the passing scenery too: the trippy surfaces, in the show's colours.
    this.trip.value = Math.max(U.trip.value, U.tripFar.value, open * 0.3, this.discoReveal.value * 0.6, this.minTrip);
    this.calm = Math.max(book, open * 0.75) * (1 - this.discoReveal.value);
    AIR.clear.value = Math.max(open, book);
    if (book > 0) this.colourIn(s);
    // The disco fades in and out with its parts of the song; it only runs while it shows.
    // It fades in over the second before the break or drop, so it is full on the beat.
    const disco = running && this.discoAt(s + 1.2), k = 1 - Math.exp(-dt / 0.45);
    this.discoReveal.value += ((disco ? 1.05 : -0.05) - this.discoReveal.value) * k;
    this.discoReveal.value = Math.max(0, Math.min(1, this.discoReveal.value));
    const on = this.discoReveal.value > 0.01;
    this.disco.group.visible = on;
    if (this.discoFloor) { this.discoFloor.visible = on; this.discoFloor.position.x = trainX; }
    if (on || disco) this.disco.update(s, dt, gaze, frontier, running);
  }

  /**
   * The pop-up book's breakdown is drawn in pencil: the colour drains away in its first bar, creeps
   * back as the music gathers itself, and floods in on the hit that ends it. After a drop, a paper sun.
   */
  private colourIn(s: number) {
    const { section: sec, index } = sectionAt(this.score, s), next = this.score.sections[index + 1];
    let ink = 1, sun = 0.35;
    if (sec?.label === 'breakdown') {
      const through = next ? THREE.MathUtils.clamp((s - sec.t) / Math.max(1, next.t - sec.t), 0, 1) : 0.5;
      ink = Math.max(1 - (s - sec.t) / 1.6, 0.45 * through ** 3, 0.03); sun = 0;
    } else if (sec?.label === 'drop') { const r = THREE.MathUtils.clamp((s - sec.t) / 4, 0, 1); sun = r * (2 - r); }
    BURST.value = sec?.label === 'drop' ? THREE.MathUtils.clamp((s - sec.t) / 0.5, 0, 1) * (1 - THREE.MathUtils.smoothstep(s, sec.t + 8, sec.t + 10)) : 0;
    PAPER.ink.value = Math.min(1, ink);
    PAPER.sun.value = sun;
    PAPER.lamp.value = 0.05 + 0.3 * U.night.value;
  }

  dispose() { FAR.open.from.value = FAR.book.from.value = SWEEP; AIR.clear.value = 0; this.spawner.reset(-1e9); }
}
