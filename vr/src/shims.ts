// The little of a browser that the effects expect to find round them. Imported before anything else.
import { globals } from 'webgpu';
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';

const g = globalThis as any;
Object.assign(g, globals);
g.self ??= g;
g.window ??= g;
g.location = { search: '', href: 'http://localhost/', pathname: '/' };
g.requestAnimationFrame = () => 0; // (we draw when the headset asks, never on a screen's clock)
// (three.js builds shaders in slices, between frames, and stops to ask after every small step. In the headset each stop costs a
// whole frame, so it only really stops once it has had a few milliseconds.)
const SLICE = 4; let since = 0;
g.scheduler = { yield: () => performance.now() - since < SLICE ? Promise.resolve() : new Promise<void>(r => setImmediate(() => { since = performance.now(); r(); })) };
g.cancelAnimationFrame = () => {};
g.addEventListener ??= () => {};
g.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
g.document = {
  createElement: (tag: string) => { if (tag !== 'canvas') throw new Error(`no <${tag}> here`); return createCanvas(16, 16); },
  createElementNS: (_: string, tag: string) => g.document.createElement(tag),
  addEventListener() {},
};
try { GlobalFonts.setAlias('Segoe UI', 'system-ui'); } catch { /* another font will do */ }

/** Dawn's Node build can't take a canvas as a picture: read it out and hand over the pixels. */
export function acceptCanvases(device: any) {
  device.queue.copyExternalImageToTexture = (from: any, to: any, size: any) => {
    const c = from.source, w = size.width ?? size[0], h = size.height ?? size[1] ?? 1;
    const px = c.getContext('2d').getImageData(0, 0, w, h).data as Uint8ClampedArray, out = new Uint8Array(px.length);
    for (let y = 0; y < h; y++) {
      const row = px.subarray(y * w * 4, (y + 1) * w * 4), at = (from.flipY ? h - 1 - y : y) * w * 4;
      out.set(row, at);
      if (to.premultipliedAlpha) for (let i = at; i < at + w * 4; i += 4) for (let k = 0; k < 3; k++) out[i + k] = out[i + k] * out[i + 3] / 255;
    }
    device.queue.writeTexture({ texture: to.texture, mipLevel: to.mipLevel ?? 0, origin: to.origin ?? [0, 0, 0] }, out, { bytesPerRow: w * 4 }, [w, h]);
  };
}
