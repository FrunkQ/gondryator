// From the light in each eye's picture to what the headset shows: a soft glow round anything bright, the site's own
// film curve (ACES, as three.js does it), sRGB, and a little noise so that dark skies don't show bands.
// The sky is drawn once for both eyes (it is too far off for them to see it differently) and laid under each here:
// glowing things are light added on top of it; solid ones (alpha 1 in the eye's picture) hide it.
// Written straight in WebGPU: it draws into the texture the native side hands to OpenXR.

const WGSL = /* wgsl */`
struct K { part: vec2f, texel: vec2f, exposure: f32, glow: f32, seed: f32, gather: f32, sky: mat3x3f };
@group(0) @binding(0) var<uniform> k: K;
@group(0) @binding(1) var s: sampler;
@group(0) @binding(2) var a: texture_2d<f32>;
@group(0) @binding(3) var b: texture_2d<f32>;
@group(0) @binding(4) var c: texture_2d<f32>;
@group(0) @binding(5) var d: texture_2d<f32>;
@group(0) @binding(6) var skyT: texture_2d<f32>;
struct V { @builtin(position) at: vec4f, @location(0) uv: vec2f };
@vertex fn vs(@builtin(vertex_index) i: u32) -> V {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return V(vec4f(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0, 0.0, 1.0), p);
}
// (Only part of the picture is drawn when the card is short of time: stay inside it.)
fn at(t: texture_2d<f32>, uv: vec2f) -> vec3f { return textureSampleLevel(t, s, clamp(uv * k.part, vec2f(0.0), k.part - k.texel), 0.0).rgb; }
// The sky in the direction this eye sees at uv.
fn sky(uv: vec2f) -> vec3f { let p = k.sky * vec3f(uv, 1.0); return textureSampleLevel(skyT, s, p.xy / p.z, 0.0).rgb; }
// How much of the sky shows past what is in front of it.
fn past(uv: vec2f) -> f32 { return 1.0 - clamp(textureSampleLevel(a, s, clamp(uv * k.part, vec2f(0.0), k.part - k.texel), 0.0).a, 0.0, 1.0); }
fn soft(t: texture_2d<f32>, uv: vec2f, r: vec2f) -> vec3f {
  return at(t, uv) * 0.25
    + (at(t, uv + vec2f(r.x, 0.0)) + at(t, uv - vec2f(r.x, 0.0)) + at(t, uv + vec2f(0.0, r.y)) + at(t, uv - vec2f(0.0, r.y))) * 0.125
    + (at(t, uv + r) + at(t, uv - r) + at(t, uv + vec2f(r.x, -r.y)) + at(t, uv + vec2f(-r.x, r.y))) * 0.0625;
}
@fragment fn down(v: V) -> @location(0) vec4f {
  var x = soft(a, v.uv, k.texel * 2.0 / k.part);
  if (k.gather > 0.5) { let q = 1.0 * k.texel / k.part; x += (sky(v.uv + q) + sky(v.uv - q) + sky(v.uv + vec2f(q.x, -q.y)) + sky(v.uv + vec2f(-q.x, q.y))) * 0.25 * past(v.uv); }
  x = min(x, vec3f(12.0));
  let l = max(x.r, max(x.g, x.b));
  return vec4f(mix(x, x * smoothstep(0.25, 1.1, l), k.gather), 1.0);
}
fn aces(x: vec3f) -> vec3f {
  let c = mat3x3f(0.59719, 0.076, 0.0284, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777) * (x * k.exposure / 0.6);
  let r = (c * (c + 0.0245786) - 0.000090537) / (c * (0.983729 * c + 0.432951) + 0.238081);
  return clamp(mat3x3f(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602) * r, vec3f(0.0), vec3f(1.0));
}
@fragment fn show(v: V) -> @location(0) vec4f {
  let g = soft(b, v.uv, vec2f(4.0) * k.texel / k.part) * 0.5 + soft(c, v.uv, vec2f(8.0) * k.texel / k.part) * 0.3 + soft(d, v.uv, vec2f(16.0) * k.texel / k.part) * 0.3;
  let x = aces(at(a, v.uv) + sky(v.uv) * past(v.uv) + g * k.glow);
  let e = select(1.055 * pow(max(x, vec3f(0.0031308)), vec3f(1.0 / 2.4)) - 0.055, x * 12.92, x < vec3f(0.0031308));
  let n = fract(52.9829189 * fract(dot(v.at.xy + k.seed * 5.588238, vec2f(0.06711056, 0.00583715)))) - 0.5;
  return vec4f(e + n / 255.0, 1.0);
}`;

const pad = (m: number[]) => [m[0], m[1], m[2], 0, m[3], m[4], m[5], 0, m[6], m[7], m[8], 0];

export class Glass {
  private down: any; private show: any; private sampler: any;
  private eyes: { bufs: any[]; views: any[]; groups: any[] }[] = [];
  private n = 0;
  exposure = 0.95;
  glow = 0.55;

  /** `eyes`: each eye's picture, and `sky` the one behind both (GPUTextures of light); `w` by `h` its full size. */
  constructor(private dev: any, eyes: any[], sky: any, private w: number, private h: number, format = 'rgba8unorm') {
    const G = globalThis as any, m = dev.createShaderModule({ code: WGSL });
    const layout = dev.createBindGroupLayout({ entries: [
      { binding: 0, visibility: G.GPUShaderStage.FRAGMENT, buffer: {} }, { binding: 1, visibility: G.GPUShaderStage.FRAGMENT, sampler: {} },
      ...[2, 3, 4, 5, 6].map(b => ({ binding: b, visibility: G.GPUShaderStage.FRAGMENT, texture: {} }))] });
    const pl = dev.createPipelineLayout({ bindGroupLayouts: [layout] });
    const make = (entryPoint: string, format: string) => dev.createRenderPipeline({ layout: pl, vertex: { module: m, entryPoint: 'vs' }, fragment: { module: m, entryPoint, targets: [{ format }] } });
    this.down = make('down', 'rgba16float'); this.show = make('show', format);
    this.sampler = dev.createSampler({ magFilter: 'linear', minFilter: 'linear' });
    for (const eye of eyes) {
      const small = [4, 8, 16].map(q => dev.createTexture({ size: [Math.ceil(w / q), Math.ceil(h / q)], format: 'rgba16float', usage: G.GPUTextureUsage.RENDER_ATTACHMENT | G.GPUTextureUsage.TEXTURE_BINDING }));
      const views = [eye, ...small].map(t => t.createView()), bufs = [0, 1, 2, 3].map(() => dev.createBuffer({ size: 80, usage: G.GPUBufferUsage.UNIFORM | G.GPUBufferUsage.COPY_DST }));
      const dim = (dev.createTexture({ size: [1, 1], format: 'rgba16float', usage: G.GPUTextureUsage.TEXTURE_BINDING })).createView();
      const group = (buf: any, v: any[]) => dev.createBindGroup({ layout, entries: [{ binding: 0, resource: { buffer: buf } }, { binding: 1, resource: this.sampler }, ...[...v, sky.createView()].map((x, i) => ({ binding: 2 + i, resource: x }))] });
      this.eyes.push({ bufs, views, groups: [group(bufs[0], [views[0], dim, dim, dim]), group(bufs[1], [views[1], dim, dim, dim]), group(bufs[2], [views[2], dim, dim, dim]), group(bufs[3], views)] });
    }
  }

  /** Both eyes, side by side, into `out` (a view); `part` is how much of each eye's picture was drawn; `sky` where each eye finds the sky (a 3 x 3, by columns). */
  draw(out: any, part: number, sky: number[][]) {
    const { dev, w, h } = this, enc = dev.createCommandEncoder();
    this.n = (this.n + 1) % 64;
    this.eyes.forEach((e, k) => {
      [1, 4, 8].forEach((q, i) => {
        dev.queue.writeBuffer(e.bufs[i], 0, new Float32Array([part, part, q / w, q / h, this.exposure, this.glow, this.n, i ? 0 : 1, ...pad(sky[k])]));
        const p = enc.beginRenderPass({ colorAttachments: [{ view: e.views[i + 1], loadOp: 'clear', storeOp: 'store' }] });
        p.setViewport(0, 0, Math.max(1, Math.ceil(w / [4, 8, 16][i]) * part), Math.max(1, Math.ceil(h / [4, 8, 16][i]) * part), 0, 1);
        p.setPipeline(this.down); p.setBindGroup(0, e.groups[i]); p.draw(3); p.end();
      });
      dev.queue.writeBuffer(e.bufs[3], 0, new Float32Array([part, part, 1 / w, 1 / h, this.exposure, this.glow, this.n, 0, ...pad(sky[k])]));
      const p = enc.beginRenderPass({ colorAttachments: [{ view: out, loadOp: k ? 'load' : 'clear', storeOp: 'store' }] });
      p.setViewport(k * w, 0, w, h, 0, 1);
      p.setPipeline(this.show); p.setBindGroup(0, e.groups[3]); p.draw(3); p.end();
    });
    dev.queue.submit([enc.finish()]);
  }
}
