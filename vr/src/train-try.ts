// The train without a headset, for checking it (try-train.mjs builds and runs this):
//   --shots 30,90@180,60@0/-35  pictures of those moments (@yaw/pitch, or --yaw and --pitch for all), both eyes, in shots/
//   --bench                     how long a frame takes, all through the song
//   --check  with --shots: is the quick way of drawing two eyes (train-twin.ts) the same as the plain one?
//   --costs 53,344            what each thing in the scene costs, by leaving it out
//   --soft  Windows' software renderer, without the graphics card (small pictures only); --apart  each eye drawn from the start; --null  draws nothing
//   --size 2000  --part 0.7  --noother  --plain (no shadows)
import './shims';
import { acceptCanvases } from './shims';
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { create } from 'webgpu';
import { createCanvas } from '@napi-rs/canvas';
import * as THREE from 'three/webgpu';
import '../../src/render/models-paper';
import { buildTogether, tuneRenderer } from '../../src/render/three-tuning';
import { QUALITY, setQualityLevel } from '../../src/render/quality';
import { RUN_UP, TrainRide } from './train';
import { Song } from './song';

const args = process.argv.slice(2), VALUED = ['--shots', '--yaw', '--size', '--part', '--level', '--out', '--pitch', '--costs'];
const flag = (n: string) => args.includes(n), value = (n: string) => { const i = args.indexOf(n); return i < 0 ? undefined : args[i + 1]; };
const file = args.find((a, i) => !a.startsWith('--') && !VALUED.includes(args[i - 1]));
const say = console.log, tick = () => new Promise<void>(r => setImmediate(r)), rad = THREE.MathUtils.degToRad;

async function main() {
  const xr = createRequire(import.meta.url)('../native/gondryator-xr.node'), o = xr.open(true);
  if (o.problem) throw new Error(o.problem);
  // (--null: a graphics device that draws nothing, to time the processor's part without needing the card.)
  const gpu = create(flag('--null') ? ['backend=null'] : ['backend=d3d12', 'adapter=' + (flag('--soft') ? 'Microsoft Basic Render Driver' : o.adapter)]); (globalThis as any).dawnGpu = gpu;
  const adapter = (await gpu.requestAdapter(flag('--soft') ? {} : { powerPreference: 'high-performance' }))!;
  const device: any = await adapter.requestDevice({ requiredFeatures: [...adapter.features] as any, requiredLimits: { maxStorageBuffersPerShaderStage: 8 } });
  say(`Drawing on ${flag('--soft') ? 'the processor' : o.adapter}`);
  const seen = new Set<string>(); device.onuncapturederror = (e: any) => { const m = String(e.error.message).slice(0, 900); if (!seen.has(m)) { seen.add(m); say('Dawn: ' + m); } };
  acceptCanvases(device);
  const G = globalThis as any, w = Number(value('--size') ?? 2000), h = w, part = Number(value('--part') ?? 1);
  const both = device.createTexture({ size: [w * 2, h], format: 'rgba8unorm', usage: G.GPUTextureUsage.RENDER_ATTACHMENT | G.GPUTextureUsage.COPY_SRC }), out = both.createView();
  const canvas: any = { width: 16, height: 16, style: {}, addEventListener() {}, removeEventListener() {}, getContext: () => ({ configure() {}, getCurrentTexture: () => both }) };
  const renderer = new THREE.WebGPURenderer({ canvas, device, antialias: false } as any);
  await renderer.init(); tuneRenderer(renderer); buildTogether(renderer);
  const eyes = [0, 1].map(() => {
    const rt = new THREE.RenderTarget(w, h, { type: THREE.HalfFloatType, samples: 4, depthBuffer: true }), cam = new THREE.PerspectiveCamera();
    cam.coordinateSystem = THREE.WebGPUCoordinateSystem; renderer.initRenderTarget(rt); return { rt, cam };
  });
  if (value('--level')) setQualityLevel(Number(value('--level')));
  const song = await Song.open(file); await song.heard;
  const score = song.score, T0 = performance.now();
  const ride = new TrainRide(renderer, eyes, w, h, score);
  await ride.init(score.track.title, score.track.artist, !flag('--noother'));
  ride.apart = flag('--apart');
  if (flag('--plain')) (ride.world as any).sun.castShadow = false;

  const room = new THREE.Matrix4(), head = new THREE.Vector3(), t = Math.tan(0.87), ALL = [Number(value('--yaw') ?? 0), Number(value('--pitch') ?? 0)]; let YAW = rad(ALL[0]), PITCH = rad(ALL[1]);
  const views = (yaw: number) => {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(PITCH, -yaw, 0, 'YXZ')), eye = (d: number) => [d * Math.cos(yaw), 0, d * Math.sin(yaw), q.x, q.y, q.z, q.w, -t, t, t, -t];
    return { eyes: [...eye(-0.032), ...eye(0.032)] };
  };
  const look = { yaw: YAW, pitch: PITCH }, rest = { yaw: YAW, pitch: 0 };
  const face = (yaw: number, pitch: number) => { look.yaw = rest.yaw = YAW = rad(yaw); look.pitch = PITCH = rad(pitch); };
  ride.update(-RUN_UP - 1, 1 / 90, look, rest, head);

  let frames = 0;
  while (ride.left > 0 && performance.now() - T0 < 240000) { ride.update(-RUN_UP - 1, 1 / 90, look, rest, head); ride.draw(views(YAW), part, out, room); frames++; await tick(); if (frames % 20 === 0) await device.queue.onSubmittedWorkDone(); }
  say(`Ready after ${((performance.now() - T0) / 1000).toFixed(1)} s, ${ride.left} left to build; detail ${QUALITY.level}`);
  const go = async (from: number, to: number, each?: () => Promise<void>) => {
    ride.reset(from); let n = 0;
    for (let s = from; s < to; s += 1 / 90) { ride.update(s, 1 / 90, look, rest, head); if (each) await each(); else if (n++ % 30 === 0) { ride.draw(views(YAW), part, out, room); await tick(); } }
  };
  if (flag('--count')) {
    await go(50, 53); const q = device.queue, real = q.writeBuffer.bind(q), sizes: Record<string, number> = {}; let writes = 0; const R = renderer as any, one = R.render; let renders: string[] = []; R.render = function (sc: any, c: any) { renders.push(`${sc.type}${sc.children?.length ?? ''} ${this._renderTarget?.texture?.name || this._renderTarget?.width}`); return one.call(this, sc, c); };
    q.writeBuffer = (b: any, ...a: any[]) => { writes++; const k = `${b.label || '?'} ${b.size}`.slice(0, 60); sizes[k] = (sizes[k] ?? 0) + 1; return (real as any)(b, ...a); };
    for (let i = 1; i <= 4; i++) { ride.update(53 + i / 90, 1 / 90, look, rest, head); ride.draw(views(YAW), part, out, room); } q.writeBuffer = real; R.render = one; say('Renders in four frames', renders.length, [...new Set(renders)].slice(0, 12));
    say(`Parcels to the card a frame: ${writes / 4}`, Object.entries(sizes).sort((a, b) => b[1] - a[1]).slice(0, 14)); const n: Record<string, number> = {}; let all = 0, tris = 0;
    const big: [number, string][] = [];
    ride.world.scene.traverseVisible((m: any) => {
      if (!m.isMesh && !m.isPoints && !m.isLine) return; all++; const g = m.geometry, k = g.instanceCount ?? 1, each = Math.min(g.index?.count ?? g.attributes.position.count, g.drawRange.count) / 3, t = each * (Number.isFinite(k) ? k : m.count ?? 1), id = m.castShadow ? 'casts' : 'plain';
      tris += t; n[id] = (n[id] ?? 0) + 1; n[id + ' triangles'] = (n[id + ' triangles'] ?? 0) + t; let name = '', p = m; while (p && !name) { name = p.name; p = p.parent; }
      big.push([t, `${name || '?'} / ${m.material.name || m.material.type} ${Math.round(each)} x ${Number.isFinite(k) ? k : m.count ?? 1} ${id}`]);
    });
    say(`Meshes in sight ${all}`, n, `${(tris / 1e6).toFixed(2)} million triangles`); for (const [t, x] of big.sort((a, b) => b[0] - a[0]).slice(0, 32)) say(`  ${(t / 1000).toFixed(0)}k ${x}`);
  }
  const C = ride.world.crossing as any, spans = (l: any[]) => l.map(c => `${c.a.toFixed(0)}-${c.b.toFixed(0)}`).join(', ') || 'none';
  const bench = async () => {
    const all: number[] = [], D = score.track.durationSec;
    for (let at = 5; at < D - 2; at += Math.max(10, D / (flag('--shots') ? 8 : flag('--quick') || value('--costs') ? 4 : 24))) {
      await go(at - 1, at); const ms: number[] = [], js: number[] = [];
      for (let i = 0, s = at; i < 100; i++, s += 1 / 90) {
        const t0 = performance.now(); ride.update(s, 1 / 90, look, rest, head); ride.draw(views(YAW), part, out, room); const t1 = performance.now();
        await device.queue.onSubmittedWorkDone(); if (i > 15) { ms.push(performance.now() - t0); js.push(t1 - t0); }
      }
      const mid = (a: number[], f = 0.5) => a.slice().sort((x, y) => x - y)[Math.floor(a.length * f)];
      all.push(...ms); say(`  ${at.toFixed(0)} s (${ride.spawner.themeAt(at)}): ${mid(ms).toFixed(1)} ms, slowest tenth ${mid(ms, 0.9).toFixed(1)}; of it my part ${mid(js).toFixed(1)}`);
    }
    all.sort((a, b) => a - b); say(`At ${Math.round(w * part)} an eye: middle ${all[all.length >> 1].toFixed(1)} ms, slowest tenth ${all[Math.floor(all.length * 0.9)].toFixed(1)}. (90 Hz allows 11.1, 120 Hz 8.3.)`);
  };
  // What each thing costs: the same moment over and over, with one thing left out at a time, turn about (so that whatever else the PC is doing falls on all alike).
  const costs = async (at: number) => {
    await go(at - 3, at); const W = ride.world as any, crowns: any[] = []; W.scene.traverse((m: any) => { if (m.userData.instances?.sprays) crowns.push(...m.children); });
    const top = [...W.scene.children, ...W.train.children].filter((x: any) => x !== W.train && x.visible && !x.isLight), what = (x: any) => { let m = 0, t = 0, n = x.name; x.traverseVisible((y: any) => { if (!y.isMesh) return; m++; const g = y.geometry, c = g.instanceCount ?? y.count ?? 1; n ||= y.name || y.material.name; t += Math.min(g.index?.count ?? g.attributes.position.count, g.drawRange.count) / 3 * (Number.isFinite(c) ? c : 1); }); return { m, t, n: `${n || x.type} #${W.scene.children.indexOf(x)}` }; };
    type Case = { name: string; hide?: any[]; part?: number; still?: boolean; total: number[]; js: number[] };
    const cases: Case[] = [{ name: 'everything' }, { name: 'half the width and height', part: 0.5 }, { name: 'without drawing shadows', still: true }, { name: 'without leaves', hide: crowns }, { name: 'nothing at all', hide: top }].map(c => ({ ...c, total: [], js: [] }));
    for (const x of top) { const { m, t, n } = what(x); if (m) cases.push({ name: `without ${n} (${m} meshes, ${(t / 1000).toFixed(0)}k)`, hide: [x], total: [], js: [] }); }
    const sun = W.sun as THREE.DirectionalLight, every = ride.shadeEvery; let s = at; say(`At ${at} s, ${cases.length} cases`);
    for (let round = 0; round < 5; round++) for (const c of cases) for (let i = 0; i < 6; i++) {
      s += 1 / 900; ride.update(s, 1 / 900, look, rest, head); await device.queue.onSubmittedWorkDone();
      const was = (c.hide ?? []).map(x => x.visible); c.hide?.forEach(x => { x.visible = false; }); ride.shadeEvery = c.still ? 1e9 : 1;
      const t0 = performance.now(); ride.draw(views(YAW), part * (c.part ?? 1), out, room); const t1 = performance.now(); await device.queue.onSubmittedWorkDone(); if (i > 1) { c.total.push(performance.now() - t0); c.js.push(t1 - t0); }
      c.hide?.forEach((x, k) => { x.visible = was[k]; }); sun.shadow.needsUpdate = false;
    }
    ride.shadeEvery = every; const mid = (a: number[]) => a.slice().sort((x, y) => x - y)[a.length >> 1], [T, J] = [mid(cases[0].total), mid(cases[0].js)];
    say(`  everything, with fresh shadows: ${T.toFixed(1)} ms, of it my part ${J.toFixed(1)}`);
    for (const c of cases.slice(1).sort((a, b) => mid(a.total) - mid(b.total))) say(`  ${(T - mid(c.total)).toFixed(1).padStart(5)} ms saved (my part ${(J - mid(c.js)).toFixed(1)}): ${c.name}`);
  };
  if (value('--costs')) { for (const at of value('--costs')!.split(',')) await costs(Number(at)); for (const x of [false, true, false, true]) { ride.apart = x; say(x ? 'Each eye from the start:' : 'Both eyes at once:'); await bench(); } return; }
  if (!flag('--shots') && flag('--bench')) return bench();
  mkdirSync(new URL('../shots/', import.meta.url), { recursive: true });
  for (const one of (value('--shots') ?? '30').split(',')) {
    const [when, way] = one.split('@'), at = Number(when), [y, up] = way ? way.split('/').map(Number) : ALL; face(y, up ?? 0);
    await go(at - 6, at);
    const grab = async (apart: boolean) => {
      ride.apart = apart; if (flag('--check')) ride.shadeEvery = 1; ride.draw(views(YAW), part, out, room);
      const row = Math.ceil((w * 8) / 256) * 256, buf = device.createBuffer({ size: row * h, usage: G.GPUBufferUsage.COPY_DST | G.GPUBufferUsage.MAP_READ }), e = device.createCommandEncoder();
      e.copyTextureToBuffer({ texture: both }, { buffer: buf, bytesPerRow: row }, [w * 2, h]); device.queue.submit([e.finish()]); await buf.mapAsync(G.GPUMapMode.READ);
      const px = new Uint8Array(buf.getMappedRange()), to = new Uint8ClampedArray(w * h * 8); for (let y = 0; y < h; y++) to.set(px.subarray(y * row, y * row + w * 8), y * w * 8); return to;
    };
    if (flag('--check')) {
      // The same instant drawn the plain way, the quick way and the plain way again: the first and last say how alike two drawings can be.
      const [a, b, c] = [await grab(true), await grab(false), await grab(true)], far = (p: Uint8ClampedArray, q: Uint8ClampedArray, eye: number) => { let most = 0, over = 0; for (let i = 0; i < p.length; i++) if (((i >> 2) % (w * 2) < w ? 0 : 1) === eye) { const d = Math.abs(p[i] - q[i]); if (d > most) most = d; if (d > 2) over++; } return `most ${most}, over 2 in ${over}`; };
      for (const k of [0, 1]) say(`${one} ${k ? 'right' : 'left'} eye: quick against plain: ${far(a, b, k)}; plain against plain: ${far(a, c, k)}`);
    }
    const px = await grab(flag('--apart')), c = createCanvas(w * 2, h), g = c.getContext('2d'), im = g.createImageData(w * 2, h); im.data.set(px);
    g.putImageData(im, 0, 0);
    const name = `train-${value('--out') ?? 'now'}-${at}s${way ? `-${way.replace('/', '_')}` : ''}.png`; writeFileSync(new URL(`../shots/${name}`, import.meta.url), c.toBuffer('image/png')); say(`shots/${name}`);
  }
  say(`Lakes ${spans(C.list)}; rivers ${spans(C.rivers)}; tunnel ${C.bore ? spans([C.bore]) : 'none'}`);
  if (flag('--bench')) { face(0, 0); for (const l of [3, 2, 1]) { setQualityLevel(l); say(`Detail ${l}:`); await bench(); } }
}
setInterval(() => {}, 4);
main().then(() => process.exit(0), e => { say(String(e?.stack ?? e)); process.exit(1); });
