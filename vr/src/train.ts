// The Star Guitar train in a headset: the website's own carriage, scenery, sky and scheduler, drawn for two eyes. Nothing in
// src/ is changed for it. The website draws through a picture-effects pipeline; here that one step is swapped for "draw each
// eye", and everything before it (building shaders, painting clouds, placing scenery) goes on as it does there.
//
// For comfort the carriage is your fixed world: it never tips, sways or bobs, and the run-up to speed is long and even.
import * as THREE from 'three/webgpu';
import '../../src/render/models-paper'; // (first, as in main.ts)
import { TRAIN_VR, OTHER_VR } from './train-pack';
import { World } from '../../src/render/world';
import { makeRig, type CameraRig } from '../../src/render/rig';
import { Spawner } from '../../src/render/spawner';
import { ClampedGaze, OtherSide } from '../../src/render/otherside';
import { FxDirector } from '../../src/render/fx';
import { SkyLife } from '../../src/render/flock';
import { U } from '../../src/render/shaders';
import type { Score } from '../../src/score/types';
import { SettledGaze } from '../../src/ui/eyes';
import { Glass } from './glass';
import { HeadGaze } from './train-gaze';
import { Twin } from './train-twin';
import { oneParcel, placeExactly, shareValues } from './train-fast';

/** Seconds from standing at the name board to full speed: twice the website's, as your whole view pulls away here. */
export const RUN_UP = 8;
/** How fast scenery off to the side may slide to where your eyes have moved (spawner.ts). */
export const ASIDE = 0.25;
const LIMIT = THREE.MathUtils.degToRad(TRAIN_VR.rig.maxYaw);

export interface Eye { rt: THREE.RenderTarget; cam: THREE.PerspectiveCamera }
/** A frame of the headset's: 11 numbers an eye (place, turn, and the picture's left, right, up and down). */
export interface Views { eyes: number[] }

export class TrainRide {
  readonly pack = TRAIN_VR;
  readonly world = new World(TRAIN_VR);
  readonly rig: CameraRig = makeRig(TRAIN_VR.rig);
  readonly gaze = new HeadGaze(TRAIN_VR.window!);
  spawner!: Spawner;
  /** Where the eyes have settled, found from the plain gaze. (Steadied first, as the Minterator's is, it trails behind eyes
   * that chase the scenery: 2.3 degrees off on average and 13 ms late, where this is 0.3 and 2. `try-train.mjs --eyes`.) */
  readonly settled = new SettledGaze();
  private main = new ClampedGaze(this.gaze, LIMIT);
  private other: OtherSide | null = null;
  private fx = new FxDirector(TRAIN_VR.fx?.cycle ?? ['clean'], TRAIN_VR.fx?.bySection, TRAIN_VR.palettes, TRAIN_VR.fx?.burst, TRAIN_VR.fx?.warp);
  private sky = new SkyLife(false);
  private glass!: Glass;
  private ended = false;
  private now: { f: Views; part: number; out: any; faceInv: THREE.Matrix4 } | null = null;

  constructor(private renderer: THREE.WebGPURenderer, private eyes: Eye[], private w: number, private h: number, readonly score: Score) {}

  async init(title: string, artist: string, withOther = true) {
    const { world, rig, renderer } = this, g = globalThis as any;
    g.devicePixelRatio ??= 1;
    this.undo = shareValues(); oneParcel(renderer); this.twin = new Twin(renderer);
    await world.init(renderer.domElement as HTMLCanvasElement, false, renderer);
    (renderer.domElement as any).height = this.h; // (the wires ask how big a pixel is)
    placeExactly((world as any).carriage.group);
    const cam = world.camera;
    cam.coordinateSystem = THREE.WebGPUCoordinateSystem; cam.fov = 105; cam.aspect = this.w / this.h; cam.updateProjectionMatrix();
    for (const e of this.eyes) { e.cam.near = 0.05; e.cam.far = 4000; }
    // One set of shadows does for both eyes.
    const sun = (world as any).sun as THREE.DirectionalLight; sun.shadow.autoUpdate = false;
    world.scene.add(this.sky.group);
    rig.setAspect(16 / 9); // (where a note lands with no eyes to go by: as at the website's window)
    world.addCrossing(rig);
    world.themeForX = x => { const t = rig.timeAtTravel(x); return t < 0 || !this.spawner ? this.pack.themeCycle[0] : this.spawner.themeAt(t); };
    rig.attachScore(this.score);
    const ride = this.spawner = new Spawner(this.pack, rig, this.score, cam);
    world.scene.add(ride.group);
    world.poles = () => ride.poles(); world.lamps = x => ride.lamps(x); world.wallLamps = s => ride.wallLamps(s); world.afloat = x => ride.afloat(x);
    ride.setCrossing(world.crossing);
    ride.aside = ASIDE; ride.keepOff = (x, d) => d < 24 && !!world.branches?.covers(x, d, 0.9);
    if (withOther) { this.other = new OtherSide(OTHER_VR, rig, this.score, cam, 0); world.scene.add(this.other.group); this.other.spawner.refreshLeads(); }
    this.fx.setScore(this.score); world.setScore(this.score); this.fx.split = true;
    ride.refreshLeads();
    // Standing at the song's name board, ready to go.
    rig.depart(-1000);
    const x = rig.titleTravel(0) + 8.2 * Math.tan(THREE.MathUtils.degToRad(this.pack.rig.startYaw ?? 0));
    world.stationBoard(x, { name: title, line2: artist }, { trackside: true });
    world.setDeparture('Waiting for a clear line');

    const back = renderer.backend as any, tex = (rt: THREE.RenderTarget) => back.get(rt.texture).texture, G = globalThis as any;
    const dark = back.device.createTexture({ size: [1, 1], format: 'rgba16float', usage: G.GPUTextureUsage.TEXTURE_BINDING });
    this.glass = new Glass(back.device, this.eyes.map(e => tex(e.rt)), dark, this.w, this.h); this.glass.glow = 0.12;
    // The picture-effects pipeline, as the world knows it: what to build shaders for, and how to draw.
    (world as any).pipeline = { scenePass: { renderTarget: this.eyes[0].rt, getMRT: () => null }, render: () => this.both(), dispose() {} };
    world.warmup(this.other?.hidden ?? []);
    rig.go(0, RUN_UP); this.reset(-RUN_UP - 1);
  }

  private undo = () => {};
  close() { this.twin?.dispose(); this.undo(); this.world.dispose(); }
  /** What is still being built (0: ready to go). */
  get left() { return this.world.opened ? this.world.warmPending : this.world.warmPending + this.world.openLeft + 1; }
  sign(text: string, done: number | null = null) { this.world.setDeparture(text, done); }

  reset(s: number) { this.spawner.reset(s); this.other?.reset(s); this.world.invalidateGround(); this.ended = false; }

  /** One frame of the ride. `s`: where the song is (before -RUN_UP the train stands at the board). `look`: the head's
   * direction; `eyes`: where the tracker points now, null in a blink or without one; `head`: its place in the carriage. */
  update(s: number, dt: number, look: { yaw: number; pitch: number }, eyes: { yaw: number; pitch: number } | null, head: THREE.Vector3) {
    const { world, rig, gaze, score } = this, D = score.track.durationSec, running = s >= -RUN_UP;
    this.settled.feed(eyes, dt);
    gaze.feed(look.yaw, look.pitch, this.settled.w > 0 ? this.settled : null, head.x, head.z, dt);
    world.camera.position.copy(head);
    world.eye = this.main.eye ?? null;
    world.update(s, rig, gaze.yaw, gaze.pitch, true);
    // (Drops left over from the last rain look wrong so close to, under a blue sky, and looking through them means copying the whole picture.)
    const wet = world.weather?.at(s); if (wet && wet.cloud < 0.01 && wet.rain < 0.01) (world as any).carriage.rain.visible = false;
    world.camera.rotation.set(look.pitch, -look.yaw, 0);
    world.warmTogether = running ? 2 : 12;
    world.setTimeOfDay(THREE.MathUtils.clamp(s / D, 0, 1), running ? s : -1);
    world.train.updateMatrixWorld(true);
    const frontier = score.final ? Infinity : score.frontierSec;
    if (score.final && !this.ended) {
      this.ended = true;
      world.warmup([world.stationBoard(rig.travel(D + 9), { name: 'Terminus', line2: [score.track.title, score.track.artist].filter(Boolean).join(' - '), line3: this.pack.credits }, { end: true })]);
    }
    this.spawner.update(s, dt, this.main, frontier, running);
    this.other?.update(s, dt, gaze, frontier, running, world.train.position.x);
    this.sky.update(s, dt, score, running, world.train.position, U.energy.value);
    this.fx.view.yaw = gaze.yaw; this.fx.view.tanH = 1.3;
    this.fx.glass = world.weather ? world.weather.at(s).glass : null;
    this.fx.dry = !!world.crossing?.list.some(c => s > c.a - 6 && s < c.b + 12);
    this.fx.calm = this.other?.calm ?? 0;
    this.fx.update(s, dt, running, world.night, 1);
    // Only the side you can see is drawn; both go on being laid out, ready for when you turn.
    const y = Math.abs(gaze.yaw);
    this.spawner.group.visible = y < 2.6;
    if (this.other) this.other.group.visible = y > 0.45;
  }

  /** Draw both eyes into `out`, `part` of each picture's width and height; `faceInv` takes the room to the carriage. */
  draw(f: Views, part: number, out: any, faceInv: THREE.Matrix4) { this.now = { f, part, out, faceInv }; this.world.render(); }

  shadeEvery = 2; private shade = 0;
  /** Draw each eye from the start, as three.js would (to check the quicker way against). */
  apart = false; private twin: Twin | null = null;
  private m4 = new THREE.Matrix4(); private q = new THREE.Quaternion(); private p = new THREE.Vector3(); private one = new THREE.Vector3(1, 1, 1);
  private both() {
    const { renderer, world, m4, q, p } = this, { f, part, out, faceInv } = this.now!;
    const nf = (renderer as any)._nodes.nodeFrame; nf.update(); (renderer.info as any).frame = nf.frameId;
    // (The shadows lie still on the land, so they needn't be drawn afresh for every frame.)
    if (this.shade++ % this.shadeEvery === 0) ((world as any).sun as THREE.DirectionalLight).shadow.needsUpdate = true;
    for (let k = 0; k < 2; k++) {
      const e = f.eyes.slice(k * 11, k * 11 + 11), { rt, cam } = this.eyes[k], n = cam.near;
      m4.compose(p.set(e[0], e[1], e[2]), q.set(e[3], e[4], e[5], e[6]), this.one).premultiply(faceInv).premultiply(world.head.matrixWorld).decompose(cam.position, cam.quaternion, cam.scale);
      cam.projectionMatrix.makePerspective(e[7] * n, e[8] * n, e[9] * n, e[10] * n, n, cam.far, THREE.WebGPUCoordinateSystem);
      cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
      rt.viewport.set(0, 0, Math.round(this.w * part), Math.round(this.h * part));
      if (this.apart) { renderer.setRenderTarget(rt); renderer.render(world.scene, cam); }
    }
    if (!this.apart) this.twin!.render(world.scene, this.eyes);
    renderer.setRenderTarget(null);
    this.glass.exposure = renderer.toneMappingExposure;
    const flat = [0, 0, 0, 0, 0, 0, 0, 0, 1];
    this.glass.draw(out, part, [flat, flat], [flat, flat]);
  }
}
