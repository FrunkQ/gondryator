// The glass of the headset itself, with water on it. Each drop is a little lens: what you see in it is the place behind it,
// small and upside down, as in a real one. So the lamps, the lasers and the fireworks are all in the drops without being told.
//
// The drops are drawn once a frame into a small picture of the glass: not how they look, but how far each point of each
// bends the view. glass.ts looks that up for each eye as the last thing it does.
//
// The glass hangs FAR metres in front of you, not at your eyelashes, where no eyes could bring two pictures together.
export const FAR = 1;
/** Half the width of the glass, as a tangent: a little more than any headset shows. */
export const HALF = 1.7;
const SIZE = 1536, MOST = 260;

/** A drop: where on the glass (tangents, right and up), how big, how much of it there is (0..1), how far it is drawn out as it runs, and a number of its own. */
export interface Drop { x: number; y: number; r: number; a: number; long: number; own: number }

const WGSL = /* wgsl */`
struct V { @builtin(position) at: vec4f, @location(0) q: vec2f, @location(1) d: vec4f };
@vertex fn vs(@builtin(vertex_index) i: u32, @location(0) a: vec4f, @location(1) b: vec4f) -> V {
  let q = vec2f(f32(i & 1u), f32(i >> 1u)) * 2.0 - 1.0;
  let p = a.xy + q * vec2f(1.0, 1.0 + b.x) * a.z;
  return V(vec4f(p / ${HALF.toFixed(2)}, 0.0, 1.0), q, vec4f(a.z, a.w, b.x, b.y));
}
@fragment fn fs(v: V) -> @location(0) vec4f {
  // (Never quite round, and drawn to a point at the top when it runs.)
  let p = vec2f(v.q.x / (1.0 - 0.45 * clamp(v.q.y, 0.0, 1.0) * min(v.d.z, 1.0)), v.q.y);
  let t = atan2(p.y, p.x); let l = length(p) * (1.07 + 0.05 * sin(t * 3.0 + v.d.w * 6.3) + 0.03 * sin(t * 5.0 + v.d.w * 17.0));
  let m = smoothstep(1.0, 0.84, l) * v.d.y;
  let bend = -p * (v.d.x * 2.0 + 0.16 + 0.3 * l * l);
  return vec4f(bend * m, smoothstep(0.5, 1.0, l) * m, m);
}`;

export class Visor {
  /** What glass.ts reads: how far the view is bent (times how much drop there is), how near the edge, how much drop. */
  readonly view: any;
  private pipe: any; private buf: any; private data = new Float32Array(MOST * 8); private wet = true;

  constructor(private dev: any) {
    const G = globalThis as any, m = dev.createShaderModule({ code: WGSL }), over = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' };
    this.view = dev.createTexture({ size: [SIZE, SIZE], format: 'rgba16float', usage: G.GPUTextureUsage.RENDER_ATTACHMENT | G.GPUTextureUsage.TEXTURE_BINDING }).createView();
    this.buf = dev.createBuffer({ size: this.data.byteLength, usage: G.GPUBufferUsage.VERTEX | G.GPUBufferUsage.COPY_DST });
    this.pipe = dev.createRenderPipeline({ layout: 'auto', primitive: { topology: 'triangle-strip' },
      vertex: { module: m, entryPoint: 'vs', buffers: [{ arrayStride: 32, stepMode: 'instance', attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x4' }, { shaderLocation: 1, offset: 16, format: 'float32x4' }] }] },
      fragment: { module: m, entryPoint: 'fs', targets: [{ format: 'rgba16float', blend: { color: over, alpha: over } }] } });
  }

  draw(enc: any, drops: readonly Drop[]) {
    const n = Math.min(MOST, drops.length); if (!n && !this.wet) return;
    this.wet = n > 0;
    for (let i = 0; i < n; i++) { const d = drops[i]; this.data.set([d.x, d.y, d.r, d.a, d.long, d.own, 0, 0], i * 8); }
    if (n) this.dev.queue.writeBuffer(this.buf, 0, this.data, 0, n * 8);
    const p = enc.beginRenderPass({ colorAttachments: [{ view: this.view, loadOp: 'clear', clearValue: [0, 0, 0, 0], storeOp: 'store' }] });
    if (n) { p.setPipeline(this.pipe); p.setVertexBuffer(0, this.buf); p.draw(4, n); }
    p.end();
  }
}
