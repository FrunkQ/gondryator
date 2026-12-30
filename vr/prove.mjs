// Does Dawn's picture really reach Direct3D? Draws a different colour each frame and reads it back from our side.
import { createRequire } from 'node:module';
const xr = createRequire(import.meta.url)('./native/gondryator-xr.node');
const o = xr.open(true); console.log(o);
const { create, globals } = await import('webgpu'); Object.assign(globalThis, globals);
const gpu = create(['backend=d3d12', 'adapter=' + o.adapter]);
const ad = await gpu.requestAdapter(); console.log(ad.info.vendor, ad.info.architecture, ad.info.description, 'timestamps', ad.features.has('timestamp-query'));
const dev = await ad.requestDevice(); dev.onuncapturederror = e => console.log('DAWN', e.error.message);
const [w, h] = [4242, 2122];
xr.expect(w, h);
const tex = dev.createTexture({ size: [w, h], format: 'rgba8unorm', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
const n = xr.caught(); console.log('caught', n);
let bad = 0;
for (let i = 0; i < 40; i++) {
  const c = [i * 5, 255 - i * 5, (i * 37) % 256, 255];
  const e = dev.createCommandEncoder();
  e.beginRenderPass({ colorAttachments: [{ view: tex.createView(), loadOp: 'clear', storeOp: 'store', clearValue: c.map(v => v / 255) }] }).end();
  dev.queue.submit([e.finish()]);
  const got = xr.probe(n, 4000, 2000);
  if (got.some((v, k) => Math.abs(v - c[k]) > 1)) { bad++; console.log(i, 'wanted', c, 'got', got); }
}
console.log(bad ? `FAILED ${bad} of 40` : 'all 40 frames crossed over correctly');
await dev.queue.onSubmittedWorkDone(); xr.close(); process.exit(bad ? 1 : 0);
