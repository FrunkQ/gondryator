// The Minterator in a headset: the website's own effects, run by Node on Dawn (WebGPU), handed to OpenXR by native/.
//
//   node dist/app.mjs                                in the headset: choose a song with your eyes (wall.ts, music.ts)
//   node dist/app.mjs song.mp3                       in the headset, that song straight away (--test: the one for checks)
//   node dist/app.mjs --shots 20,40 [--mode 1]       no headset: pictures of those moments, in shots/
//   node dist/app.mjs --bench [--size 2000]          no headset: how long a frame takes on this card
//   node dist/app.mjs --skycheck [--elements 45]     no headset: is the shared sky where each eye would have drawn it?
//   node dist/app.mjs --bench --compare              ...and how long in each place, and with each background, by itself
//   --train                                          the train instead of the Minterator (or look at its plate over the songs, or press T)
//   --trace lists where the time of every late frame went (with a headset, real or stand-in)
//   --solo flame holds one of the big single ideas on (solos.ts); --hurry 8 asks about your eyes eight times as soon
//   --yaw 90 turns the head that many degrees right for the pictures
//   --ahead 20 plays that many seconds up to each picture instead of 6; LOOK=sun looks at the rain's sun (payoffs.ts) once it is ready
//   --elements 45,12 holds some elements on; --run 20 stops after that many seconds; --from 60 starts there
import './shims';
import { acceptCanvases } from './shims';
import { createRequire } from 'node:module';
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { create } from 'webgpu';
import { createCanvas } from '@napi-rs/canvas';
import * as THREE from 'three/webgpu';
import '../../src/render/models-paper'; // (first: it and shaders.ts need each other, and only this way round works)
import { SettledGaze } from '../../src/ui/eyes';
import { emptyScore, type Score } from '../../src/score/types';
import { buildTogether, tuneRenderer } from '../../src/render/three-tuning';
import { CalmShow, TESTS, type Look } from './calm';
import { Glass, seen as onVisor } from './glass';
import { Lids } from './lids';
import { Music } from './music';
import { Pace } from './pace';
import { Reuse } from './reuse';
import { Sign } from './sign';
import { Song } from './song';
import { Steady } from './steady';
import { Detail } from './detail';
import { MOST, Wall } from './wall';
import { RidePick } from './ride-pick';
import { TrainTrip } from './train-trip';
import { PLACES } from './places';
import { STAGES } from './shape';
import { ELEMENTS } from '../../src/render/visualiser';

const HOME = new URL('..', import.meta.url), here = (p: string) => new URL(p, HOME);
const args = process.argv.slice(2), VALUED = ['--shots', '--mode', '--size', '--elements', '--run', '--from', '--sky', '--sharp', '--solo', '--hurry', '--yaw', '--ahead', '--detail'];
const flag = (n: string) => args.includes(n), value = (n: string) => { const i = args.indexOf(n); return i < 0 ? undefined : args[i + 1]; };
const file = args.find((a, i) => !a.startsWith('--') && !VALUED.includes(args[i - 1]));
const tick = () => new Promise<void>(r => setImmediate(r)), wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
// (Checks keep their own log, so the last real run's is still there to read.)
const LOG = here(process.env.XR_RUNTIME_JSON || flag('--shots') || flag('--bench') || flag('--skycheck') ? 'last-test.log' : 'last-run.log');
writeFileSync(LOG, '');
const say = (x: string) => { console.log(x); appendFileSync(LOG, x + '\n'); };

const xr = createRequire(import.meta.url)('../native/gondryator-xr.node');
const flat = flag('--bench') || flag('--skycheck') || !!value('--shots');
const SHARP = Number(value('--sharp') ?? 2300), WANT_HZ = 120, LEAD = 0.02;

async function main() {
  // The graphics card first, before Dawn: the native side has to be watching when Dawn opens it.
  const o = xr.open(flat);
  if (o.problem) { say(`\n  ${o.problem}\n`); process.exitCode = 2; return; }
  say(flat ? `Drawing on ${o.adapter}, no headset` : `${o.headset} on ${o.runtime}, drawing on ${o.adapter}. Eye tracking: ${o.gaze ? 'yes' : 'not offered (see README.md: the Steam Link setting)'}`);
  const gpu = create(['backend=d3d12', 'adapter=' + o.adapter]);
  // (Held for good. Dawn goes on using this one while shaders are being built, but doesn't keep it from being swept away as
  // no longer needed, and then the program closes by itself.)
  (globalThis as any).dawnGpu = gpu;
  const adapter = await gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) throw new Error('Dawn could not open ' + o.adapter);
  const device: any = await adapter.requestDevice({ requiredFeatures: [...adapter.features] as any, requiredLimits: { maxStorageBuffersPerShaderStage: 8 } });
  const seen = new Set<string>();
  device.onuncapturederror = (e: any) => { const m = String(e.error.message).slice(0, 700); if (!seen.has(m)) { seen.add(m); say('Dawn: ' + m); } };
  acceptCanvases(device);

  // Each eye's picture, and the one texture both go into, side by side (its odd size is how the native side knows it).
  let [w, h] = flat ? [Number(value('--size') ?? 2000), Number(value('--size') ?? 2000)] : xr.eyeSize();
  // (Headsets ask for half as much again as their screens hold, to be on the safe side. The card has better uses for it.)
  const shrink = Math.min(1, SHARP / w, SHARP / h);
  w = Math.round(w * shrink / 2) * 2; h = Math.round(h * shrink / 2) * 2;
  const G = globalThis as any;
  xr.expect(w * 2, h);
  const both = device.createTexture({ size: [w * 2, h], format: 'rgba8unorm', usage: G.GPUTextureUsage.RENDER_ATTACHMENT | G.GPUTextureUsage.COPY_SRC });
  const shown = xr.caught(), out = both.createView();

  const canvas: any = { width: 16, height: 16, style: {}, addEventListener() {}, removeEventListener() {}, getContext: () => ({ configure() {}, getCurrentTexture: () => both }) };
  const renderer = new THREE.WebGPURenderer({ canvas, device, antialias: false } as any);
  await renderer.init();
  tuneRenderer(renderer); buildTogether(renderer);
  renderer.toneMapping = THREE.NoToneMapping;
  const eyes = [0, 1].map(() => {
    const rt = new THREE.RenderTarget(w, h, { type: THREE.HalfFloatType, samples: 4, depthBuffer: true });
    const cam = new THREE.PerspectiveCamera(); cam.near = 0.1; cam.far = 1000; cam.coordinateSystem = THREE.WebGPUCoordinateSystem;
    renderer.initRenderTarget(rt);
    return { rt, cam };
  });
  // The sky's picture takes in what both eyes see together. It is soft stuff, so it needs fewer pixels.
  const SKY = Number(value('--sky') ?? 0.8), skyW = Math.round(w * 1.15 * SKY), skyH = Math.round(h * SKY);
  const skyRT = new THREE.RenderTarget(skyW, skyH, { type: THREE.HalfFloatType, depthBuffer: false }), skyCam = new THREE.PerspectiveCamera();
  skyCam.near = 0.1; skyCam.far = 1000; skyCam.coordinateSystem = THREE.WebGPUCoordinateSystem;
  renderer.initRenderTarget(skyRT);
  const gpuOf = (rt: THREE.RenderTarget) => (renderer.backend as any).get(rt.texture).texture;
  const glass = new Glass(device, eyes.map(e => gpuOf(e.rt)), gpuOf(skyRT), w, h);

  let show: CalmShow | null = null;
  const scene = new THREE.Scene();
  renderer.setClearColor(0x000000, 0); // (nothing there: the sky shows)
  const sign = new Sign(); scene.add(sign.mesh);

  // How the show stands in your room: turned to face you, and centred on your head.
  const face = new THREE.Matrix4(), faceInv = new THREE.Matrix4(), one = new THREE.Vector3(1, 1, 1);
  const nothing = new THREE.Scene(), m3 = new THREE.Matrix3(), m3b = new THREE.Matrix3();
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), eul = new THREE.Euler();
  let faced = false;
  const faceFront = (head: number[]) => {
    q.set(head[3], head[4], head[5], head[6]); eul.setFromQuaternion(q, 'YXZ');
    face.makeRotationY(eul.y).setPosition(head[0], head[1], head[2]); faceInv.copy(face).invert(); faced = true;
  };
  /** Draw both eyes for a frame of the headset's; `part` of each picture's width and height. */
  const draw = (f: any, part: number) => {
    // (three.js sends the sprites' new places to the card once a frame, and only its own animation loop, which we don't use, counts frames.)
    const nf = (renderer as any)._nodes.nodeFrame; nf.update(); (renderer.info as any).frame = nf.frameId;
    if (show) show.payoffs.crack.head.value.set(f.head[0], f.head[1], f.head[2]).applyMatrix4(faceInv);
    if (show?.group.visible) show.views(renderer, scene); // (what its mirrors show)
    for (let k = 0; k < 2; k++) {
      const e = f.eyes.slice(k * 11, k * 11 + 11), { rt, cam } = eyes[k], n = cam.near;
      m4.compose(p.set(e[0], e[1], e[2]), q.set(e[3], e[4], e[5], e[6]), one).premultiply(faceInv).decompose(cam.position, cam.quaternion, cam.scale);
      cam.projectionMatrix.makePerspective(e[7] * n, e[8] * n, e[9] * n, e[10] * n, n, cam.far, THREE.WebGPUCoordinateSystem);
      cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
      rt.viewport.set(0, 0, Math.round(w * part), Math.round(h * part));
      renderer.setRenderTarget(rt); renderer.render(scene, cam);
    }
    // The sky: facing halfway between the eyes, as wide as the two together. Then where each eye finds it: from a place
    // in its own picture (0..1), to a direction, turned to the sky's camera, to a place in the sky's picture.
    skyCam.quaternion.copy(eyes[0].cam.quaternion).slerp(eyes[1].cam.quaternion, 0.5);
    const rays = eyes.map(({ cam }, k) => {
      const [l, r, u, d] = f.eyes.slice(k * 11 + 7, k * 11 + 11);
      return m3.setFromMatrix4(m4.makeRotationFromQuaternion(q.copy(skyCam.quaternion).invert().multiply(cam.quaternion))).multiply(m3b.set(r - l, 0, l, 0, d - u, u, 0, 0, -1)).clone();
    });
    let [l, r, u, d] = [9, -9, -9, 9];
    for (const M of rays) for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const c = p.set(x, y, 1).applyMatrix3(M), tx = -c.x / c.z, ty = -c.y / c.z; l = Math.min(l, tx); r = Math.max(r, tx); u = Math.max(u, ty); d = Math.min(d, ty); }
    const n = skyCam.near;
    skyCam.projectionMatrix.makePerspective(l * n, r * n, u * n, d * n, n, skyCam.far, THREE.WebGPUCoordinateSystem);
    skyCam.projectionMatrixInverse.copy(skyCam.projectionMatrix).invert();
    const k = Math.min(1, part);
    skyRT.viewport.set(0, 0, Math.round(skyW * k), Math.round(skyH * k));
    renderer.setRenderTarget(skyRT); renderer.render(show?.group.visible ? show.sky : nothing, skyCam);
    renderer.setRenderTarget(null);
    const kx = Math.round(skyW * k) / skyW, ky = Math.round(skyH * k) / skyH;
    glass.wash = show?.group.visible ? show.wash : null; glass.rain = show?.group.visible ? show.payoffs.rain : null;
    const mid = new THREE.Vector3().addVectors(eyes[0].cam.position, eyes[1].cam.position).multiplyScalar(0.5), turned = skyCam.quaternion.clone().invert();
    glass.draw(out, part, rays.map(M => m3b.set(kx / (r - l), 0, (kx * l) / (r - l), 0, ky / (d - u), (ky * u) / (d - u), 0, 0, -1).multiply(M).toArray()), eyes.map(({ cam }, k) => { const [l, r, u, d] = f.eyes.slice(k * 11 + 7, k * 11 + 11); return m3.setFromMatrix4(m4.makeRotationFromQuaternion(cam.quaternion)).multiply(m3b.set(r - l, 0, l, 0, d - u, u, 0, 0, -1)).toArray(); }),
      eyes.map(({ cam }, k) => { const [l, r, u, d] = f.eyes.slice(k * 11 + 7, k * 11 + 11); return { seen: onVisor(rays[k].toArray(), p.subVectors(cam.position, mid).applyQuaternion(turned)), lens: [1 / (r - l), 1 / (d - u)] }; }));
  };

  const music = new Music(here(process.env.MUSIC ?? 'music.json'), say), choose = !flat && !file && !flag('--test');
  let song!: Song, title = '';
  const open = async (f?: string) => {
    const s = await Song.open(f); song = s;
    title = [s.score.track.title, s.score.track.artist].filter(Boolean).join(' · ');
    say(`Song: ${title} (${Math.round(s.seconds)} s)`);
  };
  if (!choose) await open(file ?? music.test);
  const settled = new SettledGaze(), pace = new Pace(flat ? null : here(process.env.EYES ?? 'eyes.json'), say, Number(value('--hurry') ?? 1)); scene.add(pace.group);
  const detail = new Detail(flat ? null : here(process.env.DETAIL ?? 'detail.json'), say, value('--detail') === undefined ? undefined : Number(value('--detail')));
  let eyesOn = true, lids: Lids | null = null;
  const steady = new Steady();
  const lookOf = (f: any, dt: number): Look => {
    q.set(f.head[3], f.head[4], f.head[5], f.head[6]); m4.makeRotationFromQuaternion(q).premultiply(faceInv); eul.setFromRotationMatrix(m4, 'YXZ');
    let raw: Look['raw'] = null; const roll = eul.z;
    const g = steady.feed(f.gaze.length ? p.set(f.gaze[0], f.gaze[1], f.gaze[2]).normalize() : null, !!lids?.down, dt);
    if (g) { p.copy(g).transformDirection(faceInv); raw = { yaw: Math.atan2(p.x, -p.z), pitch: Math.asin(Math.max(-1, Math.min(1, p.y))) }; }
    // (Its clock run faster or slower makes it settle sooner or later; a blink is as long as ever.)
    settled.feed(raw, raw ? dt * pace.speed : dt);
    return { yaw: -eul.y, pitch: eul.x, eye: eyesOn ? { yaw: settled.yaw, pitch: settled.pitch, w: settled.w } : null, raw, roll };
  };
  /** Enough of the song heard for the show to begin. */
  const hear = async (x: Song) => { const t = performance.now(); await Promise.race([x.heard, (async () => { while (x.score.frontierSec < Math.min(25, x.seconds)) await wait(20); })()]); say(`Listened ahead in ${Math.round(performance.now() - t)} ms`); };
  const prepare = async (score: Score) => {
    const s = new CalmShow(score); s.shape.tell = say; s.payoffs.rain.say = s.payoffs.crack.say = s.payoffs.flies.say = say;
    if (value('--elements')) s.pin = value('--elements')!.split(',').map(Number);
    s.pinSolo = value('--solo') ?? null; s.detail = detail.amount;
    s.vis.applyScene(s.vis.makeScene());
    s.mode = Number(value('--mode') ?? 0);
    const t1 = performance.now();
    s.group.updateMatrixWorld(true);
    renderer.setRenderTarget(eyes[0].rt);
    const ready = renderer.compileAsync(s.group, eyes[0].cam, scene);
    renderer.setRenderTarget(skyRT);
    // (It takes the renderer's word, not the target's, for whether there is depth: the sky has none.)
    renderer.depth = false; const sky = renderer.compileAsync(s.sky, skyCam); renderer.depth = true;
    renderer.setRenderTarget(null);
    await ready; await sky;
    say(`Built the shaders in ${Math.round(performance.now() - t1)} ms`);
    scene.add(s.group); show = s;
  };

  if (flat) {
    await song.heard; await prepare(song.score);
    await rehearse({ draw, song, show: show!, lookOf, sign, device, both, w, h, faceFront });
    xr.close(); return;
  }

  // ------------------------------------------------------------------ in the headset
  Song.ready();
  const st = xr.start(w * 2, h, WANT_HZ);
  say(`Each eye ${w} x ${h}. Refresh: ${st.hz ? st.hz.toFixed(0) + ' Hz' : 'not told'}${st.rates.length ? ` (it can do ${st.rates.map((r: number) => Math.round(r)).join(', ')})` : ''}`);
  say('Keys in this window: N next test, E eyes on or off, F face forward, G the stage (as the song goes, or one you hold), T the other ride, S choose a song, R rain now, K crack the sky, L fireflies, + and - eye speed, D detail, P play even behind a menu, Q quit.\n');
  lids = new Lids(say);
  const wall = choose ? new Wall(detail) : null;
  // The train (train-trip.ts) is a ride of its own, with its own way of drawing: while there is a trip, the frame is its.
  const ride = new RidePick(flag('--train') || !choose ? null : here('ride.json'), say); if (flag('--train')) ride.at = 1;
  let trip: TrainTrip | null = null, trainAt = 0;
  let choosing = !!wall, songs = false;
  if (wall) {
    scene.add(wall.group); wall.group.add(ride.group);
    for (const f of await music.near(MOST - 1)) await wall.add(f);
    if (wall.size < 4) await wall.add(undefined);
    void music.far(wall.room, f => { void wall.add(f); });
    say('Choose a song in the headset: look at it until the circle closes');
  }
  sign.write(title || 'Choose a song', 'Getting ready');
  let quit = false, next = 0, front = false, anyway = false;
  const keys = process.stdin;
  if (keys.isTTY) { keys.setRawMode(true); keys.resume(); keys.on('data', b => { for (const c of String(b).toLowerCase()) { if (c === 'q' || c === '\u0003') quit = true; if (c === 'n') next++; if (c === 'e') eyesOn = !eyesOn; if (c === 'f') front = true; if (c === 's') songs = true; if (c === 't' && choosing) ride.set(ride.at + 1); if (c === 'r' && show && !trip) { show.payoffs.ask = 'rain'; pace.news = 'Rain'; } if (c === 'k' && show && !trip) { show.payoffs.ask = 'crack'; pace.news = 'The sky cracks'; } if (c === 'l' && show && !trip) { show.payoffs.ask = 'flies'; pace.news = 'Fireflies'; } if (c === 'g' && show) { const x = show.shape, i = x.hold ? STAGES.indexOf(x.hold) : -1; x.hold = STAGES[i + 1] ?? null; pace.news = `Stage: ${x.hold ?? 'as the song goes'}`; } if (c === '+' || c === '=') pace.nudge(1); if (c === '-') pace.nudge(-1); if (c === 'p') anyway = true; if (c === 'd') { detail.step(); pace.news = `Detail: ${detail.name}`; } } }); }
  process.on('SIGINT', () => { quit = true; });
  let preparing: Promise<void> | null = null, failed: unknown = null, playing = false, idle = false, last = 0, left = 0, part = 1, warm = 12, signUntil = Infinity, busyUntil = 0;
  const stats = new Stats(), runFor = Number(value('--run') ?? 0) * 1000, began = performance.now();
  const parts = { think: 0, draw: 0, show: 0 }, late: string[] = [];
  // A menu of the headset's in front (or the headset off): it is not our turn, so hold the music and say why.
  let ours: boolean | null = null, was = '';
  const turn = (f: any) => {
    const now = f.focused || (anyway && f.state === 'draw'), how = f.focused ? 'The headset is showing the app' : f.state === 'draw' ? 'A menu is in front of the app in the headset: close it to go on (or press P here to play anyway)' : f.state === 'skip' ? 'The headset is not showing the app: put it on, and pick this app if a menu is up' : '';
    if (how && how !== was) { say(how); was = how; }
    if (now === ours) return;
    ours = now; stats.skip();
    if (trip) { if (now) trip.carryOn(); else trip.hold(); }
    if (now && !playing) front = true; // (you may have put it on, sat down or turned round since it was last ours)
    if (playing) { if (now) { song.carryOn(); signUntil = 0; } else { song.hold(); sign.write('Close the menu to go on', title); signUntil = Infinity; } }
    else sign.write(now ? title : 'Close the menu to begin', now ? 'Getting ready' : title);
  };
  // While you choose, the show is made ready with no song in it (reuse.ts).
  const blank = emptyScore({ title: '', artist: '', hash: '' } as any, 60);
  let reuse: Reuse | null = null, chosen = false;
  /** Stop this song and put the songs up again. */
  const another = () => {
    song.stop(); (song as any) = undefined; title = ''; playing = false; pace.calmDown();
    show!.group.visible = false; songs = false; choosing = true; wall!.again(); say('Choosing again');
  };
  let ended = performance.now(), toldAt = 0;
  const headAt = new THREE.Vector3();
  for (;;) {
    const a = performance.now(), f = xr.frame(), t0 = performance.now();
    // (--trace: where the time of each late frame went. The frame before this one is the late one, with the gap after it.)
    if (flag('--trace') && last && f.period && t0 - last > f.period * 1500 && playing) late.push(`${((t0 - began) / 1000).toFixed(2)} s: ${(t0 - last).toFixed(1)} ms = think ${parts.think.toFixed(1)}, draw ${parts.draw.toFixed(1)}, show ${parts.show.toFixed(1)}, gap ${(a - ended).toFixed(1)}, wait ${(t0 - a).toFixed(1)}`);
    if (f.state === 'over') break;
    if (failed) throw failed;
    if ((quit || (runFor && t0 - began > runFor)) && !left) { left = t0; xr.leave(); }
    if (left && t0 - left > 4000) break;
    turn(f);
    if (f.state === 'idle') { if (!idle) say('Waiting for the headset to be put on...'); idle = true; await wait(20); last = 0; continue; }
    if (idle) { idle = false; stats.skip(); }
    if (f.state === 'skip') { xr.show(undefined); await tick(); last = 0; continue; }
    const dt = last ? Math.min(0.1, (t0 - last) / 1000) : f.period; last = t0;
    if (pace.asking && f.pressed[2]) { pace.answer(false); f.pressed[2] = false; }
    for (const i of f.pressed.keys()) if (f.pressed[i]) say(`Button: ${['right A', 'left X', 'right B', 'left Y'][i]}`);
    if (!faced || front || (f.pressed[2] && !choosing)) { faceFront(f.head); front = false; }
    if (f.pressed[0]) { if (pace.asking) pace.answer(true); else next++; }
    if (f.pressed[1] && !choosing) { if (pace.asking) pace.answer(false); else eyesOn = !eyesOn; }
    const look = lookOf(f, dt), wall_ = t0 / 1000, blink = lids!.update(f.gaze.length > 0); headAt.set(f.head[0], f.head[1], f.head[2]).applyMatrix4(faceInv);
    if (trip) {
      // (The plain gaze: the train settles it in its own way. Held through nothing: a blink is a blink.)
      const g = eyesOn && f.gaze.length && !lids!.down ? p.set(f.gaze[0], f.gaze[1], f.gaze[2]).normalize().transformDirection(faceInv) : null, t1 = performance.now();
      const gap = t0 - trainAt; trainAt = t0; part = trip.pace.part;
      const over = trip.frame(f, dt, part, look, g ? { yaw: Math.atan2(g.x, -g.z), pitch: Math.asin(Math.max(-1, Math.min(1, g.y))) } : null, headAt, faceInv, !!ours);
      if (!trip.standing) { sign.write(title, trip.wait); sign.face(0); sign.fade(1); draw(f, part); } // (nothing of the railway to see yet)
      next = 0; stats.scenes.add('the train');
      const t2 = performance.now(), behind = xr.show(shown); ended = performance.now(); parts.think = t1 - t0; parts.draw = t2 - t1; parts.show = ended - t2;
      stats.frame(t0, f.period, t2 - t0, !!g, part, behind, false);
      const news = trip.away && ours ? trip.pace.frame(f.period, gap / 1000, (t2 - t0) / 1000) : null; if (news) say(news);
      if (over || ((songs || f.pressed[3]) && wall)) { trip.close(); trip = null; part = 1; songs = false; if (!wall) { quit = true; } else { (song as any) = undefined; title = ''; choosing = wall.group.visible = true; wall.again(); sign.fade(0); say('Choosing again'); } }
      await tick(); continue;
    }
    if (!choosing && ride.id === 'train' && !playing) { trip = new TrainTrip(device, both, out, w, h, song, hear(song), say); xr.show(undefined); await tick(); continue; }
    if (choosing && wall) {
      if (!preparing) { preparing = prepare(blank).then(() => { show!.group.visible = false; reuse = new Reuse(show!, blank); }); preparing.catch(e => { failed = e; }); }
      const press = f.pressed.some(Boolean), seesEyes = eyesOn && look.eye!.w > 0;
      const onRide = !!ours && !wall.busy && ride.update(dt, seesEyes ? look.raw : look, headAt, press); // (at the plates, not at a song)
      const c = ours ? wall.update(dt, eyesOn && !onRide ? look.raw : null, seesEyes || onRide, look, headAt, blink, press && !onRide) : null;
      if (ours && t0 > toldAt) { toldAt = t0 + 3000; const d = (x: number) => Math.round((x * 180) / Math.PI), r = look.raw; say(`  eyes ${r ? `${d(r.yaw)} right, ${d(r.pitch)} up` : 'not seen'}; head ${d(look.yaw)} right, ${d(look.pitch)} up, moved ${headAt.toArray().map(x => x.toFixed(2)).join(' ')} m; looking at ${wall.looking}; lids ${lids!.range}`); }
      if (c) { say(`Chosen: ${c.title}`); open(c.file).then(() => hear(song)).then(() => { chosen = true; }, e => { say(`That song can't be played: ${e.message ?? e}`); wall.spoil(); }); }
      // (The slow first drawing of each thing, out of sight: the wall is drawn over it.)
      if (reuse && warm-- > 0) { const s = show as unknown as CalmShow; s.group.visible = s.warming = true; wall.group.visible = false; s.update(-0.1, dt, look, false); draw(f, part); s.group.visible = s.warming = false; wall.group.visible = true; }
      next = 0; songs = false; stats.restart();
      sign.fade(ours ? 0 : 1); draw(f, part); xr.show(shown); ended = performance.now();
      if (chosen && ride.id === 'train') { chosen = choosing = wall.group.visible = false; await tick(); continue; }
      if (chosen && reuse && warm <= 0) { chosen = choosing = wall.group.visible = false; (reuse as Reuse).take(song); (show as unknown as CalmShow).group.visible = true; sign.face(look.yaw); }
      await tick(); continue;
    }
    if ((songs || f.pressed[3]) && wall && playing) { another(); xr.show(undefined); await tick(); continue; }
    songs = false;
    if (!preparing) { preparing = hear(song).then(() => prepare(song.score)); preparing.catch(e => { failed = e; }); }
    // (A few frames with everything in them first, so the slow first drawing of each thing is over before the music.)
    if (show && !playing && warm-- > 0) { (show as CalmShow).warming = true; (show as CalmShow).update(-0.1, dt, look, false); sign.fade(1); draw(f, part); xr.show(shown); stats.skip(); await tick(); continue; }
    if (show) { (show as CalmShow).warming = false; (show as CalmShow).detail = detail.amount; }
    if (show && !playing && ours) { song.play(Number(value('--from') ?? 0)); playing = true; signUntil = wall_ + 4; busyUntil = t0 + 1500; sign.write(title, eyesOn && look.eye!.w > 0 ? 'following your eyes' : 'following your head'); }
    if (show && playing) {
      let s = song.now() + LEAD;
      // (After the end, a few seconds more for the last of the lights to go out.)
      const over = (show as CalmShow).shape.close + 0.5; // (the last note, and its ending)
      if (s > over && wall) { another(); xr.show(undefined); await tick(); continue; }
      if (s > over) { song.play(0); (show as CalmShow).vis.reset(0); s = -0.1; }
      if (next) { (show as CalmShow).setMode((show as CalmShow).mode + next, s); sign.write(TESTS[(show as CalmShow).mode], (show as CalmShow).mode === 4 ? 'yellow: your eyes now. blue: where they have settled' : 'next: right A'); say(`Now: ${TESTS[(show as CalmShow).mode]}`); sign.face(look.yaw); signUntil = wall_ + 3.5; next = 0; }
      (show as CalmShow).update(s, dt, look, !!ours && s >= 0);
      const c = show as CalmShow;
      if (ours) pace.update(dt, look.raw, eyesOn && c.mode === 0 && look.eye!.w > 0, look, c.quiet(s), headAt);
      if (pace.news) { sign.write(pace.news, ''); sign.face(look.yaw); signUntil = wall_ + 2.5; pace.news = ''; }
      if ((show as CalmShow).mode === 0) stats.scenes.add((show as CalmShow).showing.join(', '));
    } else next = 0;
    sign.fade(signUntil - wall_);
    const t1 = performance.now();
    draw(f, part);
    const t2 = performance.now(), mine = t2 - t0, behind = xr.show(shown);
    ended = performance.now(); parts.think = t1 - t0; parts.draw = t2 - t1; parts.show = ended - t2;
    // The card still busy with the last frame: draw fewer pixels, a little at a time. Never so for a while: draw more.
    // (Not for just any late frame: when it is the processor that was held up, a smaller picture would cost sharpness and save nothing.)
    const verdict = stats.frame(t0, f.period, mine, !!look.raw, part, behind, playing && t0 > busyUntil);
    if (verdict < 0) part = Math.max(0.5, part * 0.9); else if (verdict > 0) part = Math.min(1, part * 1.05);
    await tick();
  }
  if (late.length) say(`${late.length} late frames:\n  ${late.join('\n  ')}`);
  say('Leaving'); lids!.close(); song?.stop(); await Song.close(); say('Sound closed'); // (closing waits for the card: asking Dawn as well can crash)
  xr.close(); say('Headset let go');
}

/** Counts what the headset got, says so every ten seconds, and judges whether the pictures are too big. */
class Stats {
  private last = 0; private from = 0; private n = 0; private late = 0; private js = 0; private worst = 0; private eyes = 0; private busy = 0;
  private wn = 0; private wl = 0; private good = 0; private patience = 4;
  /** What is on show, for the line every ten seconds. */
  scenes = new Set<string>();
  skip() { this.last = 0; }
  restart() { this.last = this.from = this.n = this.late = this.js = this.worst = this.eyes = this.busy = 0; this.scenes.clear(); }
  frame(t: number, period: number, mine: number, eye: boolean, part: number, behind: number, judge: boolean) {
    if (!this.from) this.from = t;
    const missed = this.last && period ? Math.max(0, Math.round((t - this.last) / 1000 / period) - 1) : 0;
    const gap = this.last && period ? (t - this.last) / 1000 / period : 0;
    this.last = t; this.n++; this.late += missed; this.js += mine; this.worst = Math.max(this.worst, mine); if (eye) this.eyes++; if (behind) this.busy++;
    if (t - this.from > 10000) {
      say(`${((this.n * 1000) / (t - this.from)).toFixed(1)} frames a second of ${(1 / period).toFixed(0)}, ${this.late} missed (card behind in ${this.busy}); my part ${(this.js / this.n).toFixed(1)} ms (worst ${this.worst.toFixed(1)}); picture at ${Math.round(part * 100)}%; eyes seen ${Math.round((100 * this.eyes) / this.n)}% of the time${this.scenes.size ? `; showing ${[...this.scenes].join(' / ')}` : ''}`);
      this.scenes.clear(); this.from = t; this.n = this.late = this.js = this.worst = this.eyes = this.busy = 0;
    }
    if (!judge) { this.wn = this.wl = 0; return 0; }
    this.wn++; if (behind > 1 || (behind && gap > 1.3)) this.wl++;
    if (this.wn < 90) return 0;
    const bad = this.wl / this.wn; this.wn = this.wl = 0;
    // (Quick to come back, but slower each time that turned out to be too soon.)
    if (bad > 0.04) { if (this.good < 3) this.patience = Math.min(16, this.patience * 1.5); this.good = 0; return -1; }
    this.good = bad === 0 ? this.good + 1 : 0;
    if (this.good >= this.patience) { this.good = 0; this.patience = Math.max(4, this.patience - 1); return 1; }
    return 0;
  }
}

/** Without a headset: still pictures of some moments, or the time a frame takes. */
async function rehearse(x: any) {
  const { draw, song, show, lookOf, device, both, w, h } = x, G = globalThis as any, t = Math.tan(0.87);
  const frame = (yaw = (Number(value('--yaw') ?? 0) * Math.PI) / 180) => {
    const { sun, light } = show.payoffs.rain; if (process.env.LOOK === 'sun' && light.visible) yaw = Math.atan2(sun.x, -sun.z) - 0.1;
    const q = [0, Math.sin(-yaw / 2), 0, Math.cos(yaw / 2)], eye = (d: number) => [d * Math.cos(yaw), 0, d * Math.sin(yaw), ...q, -t, t, t, -t];
    return { eyes: [...eye(-0.032), ...eye(0.032)], head: [0, 0, 0, ...q], gaze: process.env.LOOK === 'sun' && light.visible ? sun.toArray() : [Math.sin(yaw + 0.1), 0.05, -Math.cos(yaw + 0.1)] };
  };
  x.sign.fade(0); x.faceFront([0, 0, 0, 0, 0, 0, 1]);
  show.warming = true; for (let i = 0; i < 4; i++) { show.update(-0.1, 1 / 120, lookOf(frame(), 1 / 120), false); draw(frame(), 1); } show.warming = false;
  const run = async (from: number, to: number, each?: () => Promise<void> | void) => { show.vis.reset(from); for (let s = from; s < to; s += 1 / 120) { show.update(s, 1 / 120, lookOf(frame(), 1 / 120), true); if (show.payoffs.crack.due) draw(frame(), 1); if (each) await each(); } };
  if (flag('--bench')) {
    if (flag('--compare')) {
      const at = Number(value('--from') ?? 75), time = async (name: string, place: number, els: number[]) => {
        show.fill.only = place; show.pin = els; show.vis.applyScene(show.vis.makeScene()); await run(at - 3, at);
        const t: number[] = []; let n = 0; await run(at, at + 1, async () => { const t0 = performance.now(); draw(frame(), 1); await device.queue.onSubmittedWorkDone(); if (n++ > 20) t.push(performance.now() - t0); });
        t.sort((a, b) => a - b); say(`${t[t.length >> 1].toFixed(2)} ms, slowest tenth ${t[Math.floor(t.length * 0.9)].toFixed(2)}  ${name}`);
      };
      for (let i = 0; i < PLACES.length; i++) await time(PLACES[i].name, i, [12]);
      for (const e of (value('--elements') ?? '9,14,15,31,34,35,0,42,45,50').split(',').map(Number)) await time(`${ELEMENTS[e].name}, in the disco`, 0, [e]);
      return;
    }
    const times: number[] = [], js: number[] = [];
    let n = 0;
    await run(0, song.seconds, async () => {
      if (n++ % 720 >= 120) return; // (a second in every six, frame after frame, so the card runs at its real speed)
      const t0 = performance.now(); draw(frame(), 1); js.push(performance.now() - t0);
      await device.queue.onSubmittedWorkDone(); times.push(performance.now() - t0);
      if (n % 720 === 120) say(`  ${(n / 120).toFixed(0)} s: ${(times.slice(-90).reduce((a, b) => a + b, 0) / 90).toFixed(1)} ms (mine ${(js.slice(-90).reduce((a, b) => a + b, 0) / 90).toFixed(1)})  ${show.showing.join(', ')}`);
    });
    const q = (a: number[], f: number) => a.slice().sort((p, q) => p - q)[Math.floor(a.length * f)].toFixed(1);
    say(`Whole frame at ${w} x ${h} an eye: middle ${q(times, 0.5)} ms, slowest tenth ${q(times, 0.9)} ms, worst ${q(times, 0.999)} ms; of it my part ${q(js, 0.5)} ms. (120 Hz allows 8.3.)`);
    return;
  }
  const pixels = async (): Promise<{ px: Uint8Array; row: number }> => {
    const row = Math.ceil((w * 8) / 256) * 256, buf = device.createBuffer({ size: row * h, usage: G.GPUBufferUsage.COPY_DST | G.GPUBufferUsage.MAP_READ }), e = device.createCommandEncoder();
    e.copyTextureToBuffer({ texture: both }, { buffer: buf, bytesPerRow: row }, [w * 2, h]); device.queue.submit([e.finish()]);
    await buf.mapAsync(G.GPUMapMode.READ);
    const px = new Uint8Array(buf.getMappedRange()).slice(); buf.destroy();
    return { px, row };
  };
  if (flag('--skycheck')) {
    // Eyes tilted out and looking up, with lopsided pictures: the hardest case. Drawn as usual, then with the sky in each eye's own picture.
    await run(29, 35);
    const lean = (d: number, yaw: number) => { const a = -yaw / 2, b = 0.1; return [d, 0, 0, Math.cos(a) * Math.sin(b), Math.sin(a) * Math.cos(b), -Math.sin(a) * Math.sin(b), Math.cos(a) * Math.cos(b)]; };
    const f = { eyes: [...lean(-0.032, 0.2), -1.1, 0.9, 1, -1.05, ...lean(0.032, 0.4), -0.9, 1.1, 1, -1.05] };
    show.spot.visible = false; draw(f, 1); const a = await pixels();
    show.vis.dome.renderOrder = -20; show.group.add(show.vis.dome); draw(f, 1); const b = await pixels();
    for (const eye of [0, 1]) {
      const off = (dx: number, dy: number) => { let sum = 0, n = 0; for (let y = 8; y < h - 8; y += 3) for (let i = 8; i < w - 8; i += 3) for (let c = 0; c < 3; c++) { sum += Math.abs(a.px[y * a.row + (i + eye * w) * 4 + c] - b.px[(y + dy) * b.row + (i + dx + eye * w) * 4 + c]); n++; } return sum / n; };
      say(`${eye ? 'Right' : 'Left'} eye, average difference of 255: in place ${off(0, 0).toFixed(3)}; moved one pixel left ${off(-1, 0).toFixed(3)}, right ${off(1, 0).toFixed(3)}, up ${off(0, -1).toFixed(3)}, down ${off(0, 1).toFixed(3)}`);
    }
    return;
  }
  say(show.shape.story); mkdirSync(here('shots/'), { recursive: true });
  for (const at of value('--shots')!.split(',').map(Number)) {
    await run(Math.max(0, at - Number(value('--ahead') ?? 6)), at);
    draw(frame(), 1); draw(frame(), 1);
    const { px, row } = await pixels(), c = createCanvas(w * 2, h), g = c.getContext('2d'), im = g.createImageData(w * 2, h);
    for (let y = 0; y < h; y++) im.data.set(px.subarray(y * row, y * row + w * 8), y * w * 8);
    g.putImageData(im, 0, 0);
    const name = `shots/${process.env.TAG ?? value('--solo') ?? `mode${show.mode}`}-${at}s.png`; writeFileSync(here(name), c.toBuffer('image/png'));
    say(`${name}  ${show.showing.join(', ')}`);
  }
}

setInterval(() => {}, 4); // (Dawn's work in the background doesn't count as something to wait for: without this Node would leave)
main().then(() => process.exit(), e => { say(String(e?.stack ?? e)); try { xr.close(); } catch { /* it is going anyway */ } process.exit(1); });
