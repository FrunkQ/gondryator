// From the light in each eye's picture to what the headset shows: a soft glow round anything bright, the site's own
// film curve (ACES, as three.js does it), sRGB, and a little noise so that dark skies don't show bands.
// The sky is drawn once for both eyes (it is too far off for them to see it differently) and laid under each here:
// glowing things are light added on top of it; solid ones (alpha 1 in the eye's picture) hide it.
// Written straight in WebGPU: it draws into the texture the native side hands to OpenXR.

import type { Rain } from './payoffs';
import { FAR, HALF, Visor } from './visor';
import type { Wash } from './wash';

const WGSL = /* wgsl */`
struct K { part: vec2f, texel: vec2f, exposure: f32, glow: f32, seed: f32, gather: f32, sky: mat3x3f, world: mat3x3f, wash: vec4f, ca: vec4f, cb: vec4f,
  // The water on the glass and the rainbow (payoffs.ts): where this eye finds the glass; how much water, how strong its colours, how much rainbow, how far
  // round; which way the sun is, and how dull the day; how far across its picture a tangent of 1 is; and how loud the rainbow's seven bands are.
  visor: mat3x3f, rain: vec4f, sun: vec4f, lens: vec4f, low: vec4f, high: vec4f };
@group(0) @binding(0) var<uniform> k: K;
@group(0) @binding(1) var s: sampler;
@group(0) @binding(2) var a: texture_2d<f32>;
@group(0) @binding(3) var b: texture_2d<f32>;
@group(0) @binding(4) var c: texture_2d<f32>;
@group(0) @binding(5) var d: texture_2d<f32>;
@group(0) @binding(6) var skyT: texture_2d<f32>;
@group(0) @binding(7) var wet: texture_2d<f32>;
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
// Colour over everything (wash.ts): x is the finished light, 0 to 1, and d the real direction it comes from.
fn wash(x: vec3f, d: vec3f) -> vec3f {
  let l = dot(x, vec3f(0.2126, 0.7152, 0.0722)); let t = k.wash.z; let a = k.ca.rgb; let b = k.cb.rgb; var y = x;
  let f = sin(d.x * 3.3 + sin(d.y * 2.7 + t * 0.23) * 1.5) + sin(d.y * 3.9 + sin(d.z * 2.9 - t * 0.19) * 1.6) + sin(d.z * 3.1 + sin(d.x * 2.4 + t * 0.27) * 1.4);
  switch i32(k.wash.x) {
    case 1: { y = mix(a, b, smoothstep(0.08, 0.55, l)) * (l * 1.9 + 0.003) + vec3f(smoothstep(0.75, 1.0, l) * 0.35); }
    case 2: { let e = smoothstep(-0.12, 0.12, f); let c = mix(a, b, e) * 1.25 + 0.12; let rim = 1.0 - 0.55 * exp(-f * f * 90.0); y = (x * c * 1.5 + c * (0.007 + 0.005 * sin(f * 2.0))) * rim; }
    case 3: { y = (0.5 + 0.5 * cos(6.2832 * (l * 1.1 + f * 0.12 + vec3f(0.0, 0.33, 0.67)))) * (0.25 + l) * smoothstep(0.0, 0.12, l); }
    case 4: { let h = pow(l, 0.7); y = mix(mix(vec3f(0.005, 0.0, 0.05), vec3f(0.45, 0.0, 0.5), smoothstep(0.0, 0.35, h)), mix(vec3f(0.95, 0.25, 0.03), vec3f(1.0, 0.95, 0.6), smoothstep(0.6, 1.0, h)), smoothstep(0.3, 0.65, h)); }
    case 5: { let c = x / max(max(x.r, max(x.g, x.b)), 0.001); let n = a / max(max(a.r, max(a.g, a.b)), 0.001); y = mix(vec3f(l), x * 1.15, smoothstep(0.95, 0.45, distance(c, n))); }
    case 6: { y = mix(x, x * (1.0 - x) * 3.2, smoothstep(0.1, 0.5, max(x.r, max(x.g, x.b)))); }
    case 7: { let c = mix(a, b, smoothstep(-0.15, 0.75, d.y)); y = x * mix(vec3f(1.0), c * 1.9, 0.7) + c * (0.004 + 0.035 * exp(-abs(d.y) * 6.0)) * (1.0 - l); }
    default: {}
  }
  return clamp(mix(x, y, k.wash.y), vec3f(0.0), vec3f(1.0));
}
// The colours of light, 0 red to 1 violet.
fn spectrum(t: f32) -> vec3f {
  let b = vec3f(t - 0.1, t - 0.45, t - 0.78) / vec3f(0.24, 0.2, 0.2);
  var c = exp(-b * b); c.r += 0.45 * exp(-pow((t - 1.0) / 0.14, 2.0)); c.g += 0.3 * exp(-pow((t - 0.27) / 0.12, 2.0));
  return mix(vec3f(dot(c, vec3f(0.33))), c, 0.86) * smoothstep(-0.2, 0.14, t) * smoothstep(1.2, 0.82, t);
}
fn band(t: f32) -> f32 { let x = clamp(t, 0.0, 1.0) * 6.0; var b = array<f32, 8>(k.low.x, k.low.y, k.low.z, k.low.w, k.high.x, k.high.y, k.high.z, k.high.z); let i = u32(x); return mix(b[i], b[i + 1u], fract(x)); }
// What is seen through a drop: the world behind, small and upside down, and the sun's light broken up by where the drop is.
fn through(x: vec3f, uv: vec2f) -> vec3f {
  let p = k.visor * vec3f(uv, 1.0); let c = p.xy / p.z;
  let m = textureSampleLevel(wet, s, vec2f(c.x, -c.y) * ${(0.5 / HALF).toFixed(4)} + 0.5, 0.0);
  if (m.a < 0.01) { return x; }
  let q = m.rg / m.a; let rim = m.b / m.a; let o = q * k.lens.xy; let at1 = uv + o;
  var y = (at(a, at1) + sky(at1) * past(at1)) * 0.7 + vec3f(at(b, uv + o * 0.9).r, at(b, at1).g, at(b, uv + o * 1.12).b) * 0.9;
  y *= 1.0 - 0.62 * rim;
  // (A skin of light from all round, and the sky's shine along its top.)
  y += at(d, uv) * (0.15 + 0.5 * rim) + vec3f(0.5, 0.6, 0.75) * (0.02 + 0.3 * pow(max(-q.y, 0.0) / max(length(q), 0.001), 5.0) * rim * (1.0 - rim) * 2.0);
  let th = acos(clamp(dot(normalize(k.world * vec3f(at1, 1.0)), k.sun.xyz), -1.0, 1.0));
  y += spectrum(fract(th * 1.35 + 0.1)) * k.rain.y * (0.1 + 0.55 * rim * (1.0 - rim) * 4.0 * 0.5 + 0.35 * exp(-th * 1.4));
  return mix(x, y, m.a * k.rain.x);
}
// The rainbow round the sun, and its fainter twin, turned inside out: x is the finished light and e its real direction.
fn rainbow(x: vec3f, e: vec3f, open: f32) -> vec3f {
  let th = acos(clamp(dot(e, k.sun.xyz), -1.0, 1.0)); let up = normalize(vec3f(0.0, 1.0, 0.0) - k.sun.xyz * k.sun.y);
  let turn = acos(clamp(dot(normalize(e - k.sun.xyz * dot(e, k.sun.xyz) + 1e-5), up), -1.0, 1.0)) / 3.14159;
  // (Drawn in from its two feet, to meet at the top.)
  let there = smoothstep(0.0, 0.16, turn - 1.0 + k.rain.w * 1.2) * mix(0.22, 1.0, smoothstep(-0.07, 0.03, e.y)) * k.rain.z * open;
  let t1 = (0.675 - th) / 0.115; let t2 = (th - 0.84) / 0.15;
  let c = spectrum(t1) * (0.4 + 0.5 * band(t1)) + spectrum(t2) * (0.16 + 0.2 * band(t2));
  let between = smoothstep(0.66, 0.7, th) * smoothstep(0.87, 0.83, th); let inside = smoothstep(0.58, 0.5, th);
  let y = x * (1.0 - 0.3 * between * there) + vec3f(0.02, 0.018, 0.014) * smoothstep(0.1, 0.56, th) * inside * there;
  return 1.0 - (1.0 - min(y, vec3f(1.0))) * (1.0 - min(c * there, vec3f(0.95)));
}
@fragment fn show(v: V) -> @location(0) vec4f {
  let g = soft(b, v.uv, vec2f(4.0) * k.texel / k.part) * 0.5 + soft(c, v.uv, vec2f(8.0) * k.texel / k.part) * 0.3 + soft(d, v.uv, vec2f(16.0) * k.texel / k.part) * 0.3;
  var lit = at(a, v.uv) + sky(v.uv) * past(v.uv) + g * k.glow;
  if (k.rain.x > 0.0) { lit = through(lit, v.uv); }
  var x = aces(lit * (1.0 - k.sun.w));
  if (k.wash.y > 0.0) { x = wash(x, normalize(k.world * vec3f(v.uv, 1.0))); }
  if (k.rain.z > 0.0) { x = rainbow(x, normalize(k.world * vec3f(v.uv, 1.0)), 0.25 + 0.75 * past(v.uv)); }
  let e = select(1.055 * pow(max(x, vec3f(0.0031308)), vec3f(1.0 / 2.4)) - 0.055, x * 12.92, x < vec3f(0.0031308));
  let n = fract(52.9829189 * fract(dot(v.at.xy + k.seed * 5.588238, vec2f(0.06711056, 0.00583715)))) - 0.5;
  return vec4f(e + n / 255.0, 1.0);
}`;

/** How an eye sees the visor, `e` (right, up, in metres) from the middle of the head, given the directions of its picture by columns. */
export const seen = (m: number[], e: { x: number; y: number }) => [0, 3, 6].flatMap(c => [m[c] - m[c + 2] * (e.x / FAR), m[c + 1] - m[c + 2] * (e.y / FAR), -m[c + 2]]);
const pad = (m: number[]) => [m[0], m[1], m[2], 0, m[3], m[4], m[5], 0, m[6], m[7], m[8], 0];

export class Glass {
  private down: any; private show: any; private sampler: any;
  private eyes: { bufs: any[]; views: any[]; groups: any[] }[] = [];
  private n = 0;
  /** The colour over everything, if any. */
  wash: Wash | null = null;
  /** The water on it, if any. */
  rain: Rain | null = null; private visor: Visor;
  exposure = 0.95;
  glow = 0.55;

  /** `eyes`: each eye's picture, and `sky` the one behind both (GPUTextures of light); `w` by `h` its full size. */
  constructor(private dev: any, eyes: any[], sky: any, private w: number, private h: number, format = 'rgba8unorm') {
    const G = globalThis as any, m = dev.createShaderModule({ code: WGSL });
    const layout = dev.createBindGroupLayout({ entries: [
      { binding: 0, visibility: G.GPUShaderStage.FRAGMENT, buffer: {} }, { binding: 1, visibility: G.GPUShaderStage.FRAGMENT, sampler: {} },
      ...[2, 3, 4, 5, 6, 7].map(b => ({ binding: b, visibility: G.GPUShaderStage.FRAGMENT, texture: {} }))] });
    this.visor = new Visor(dev);
    const pl = dev.createPipelineLayout({ bindGroupLayouts: [layout] });
    const make = (entryPoint: string, format: string) => dev.createRenderPipeline({ layout: pl, vertex: { module: m, entryPoint: 'vs' }, fragment: { module: m, entryPoint, targets: [{ format }] } });
    this.down = make('down', 'rgba16float'); this.show = make('show', format);
    this.sampler = dev.createSampler({ magFilter: 'linear', minFilter: 'linear' });
    for (const eye of eyes) {
      const small = [4, 8, 16].map(q => dev.createTexture({ size: [Math.ceil(w / q), Math.ceil(h / q)], format: 'rgba16float', usage: G.GPUTextureUsage.RENDER_ATTACHMENT | G.GPUTextureUsage.TEXTURE_BINDING }));
      const views = [eye, ...small].map(t => t.createView()), bufs = [0, 1, 2, 3].map(() => dev.createBuffer({ size: 304, usage: G.GPUBufferUsage.UNIFORM | G.GPUBufferUsage.COPY_DST }));
      const dim = (dev.createTexture({ size: [1, 1], format: 'rgba16float', usage: G.GPUTextureUsage.TEXTURE_BINDING })).createView();
      const group = (buf: any, v: any[]) => dev.createBindGroup({ layout, entries: [{ binding: 0, resource: { buffer: buf } }, { binding: 1, resource: this.sampler }, ...[...v, sky.createView(), this.visor.view].map((x, i) => ({ binding: 2 + i, resource: x }))] });
      this.eyes.push({ bufs, views, groups: [group(bufs[0], [views[0], dim, dim, dim]), group(bufs[1], [views[1], dim, dim, dim]), group(bufs[2], [views[2], dim, dim, dim]), group(bufs[3], views)] });
    }
  }

  /** Both eyes, side by side, into `out` (a view); `part` is how much of each eye's picture was drawn; `sky` where each eye finds the sky (a 3 x 3, by columns), `world` its real direction, and `glass` how it sees the visor (`seen`, a 3 x 3) and how far a tangent goes (`lens`). */
  draw(out: any, part: number, sky: number[][], world: number[][], /** Needed only while it rains. */ glass: { seen: number[]; lens: number[] }[] = []) {
    const { dev, w, h } = this, enc = dev.createCommandEncoder(), R = this.rain?.showing ? this.rain : null;
    this.visor.draw(enc, R?.drops ?? []); const water = (k: number) => R ? [...pad(glass[k].seen), R.amount, R.colours, R.bow < 0.004 ? 0 : R.bow, R.drawn, ...R.sun.toArray(), R.dull, ...glass[k].lens, 0, 0, ...R.bands, 0] : new Array(32).fill(0);
    this.n = (this.n + 1) % 64; const W = this.wash, tint = W ? [W.kind, W.amount, W.t, 0, ...W.a, 0, ...W.b, 0] : new Array(12).fill(0);
    this.eyes.forEach((e, k) => {
      [1, 4, 8].forEach((q, i) => {
        dev.queue.writeBuffer(e.bufs[i], 0, new Float32Array([part, part, q / w, q / h, this.exposure, this.glow, this.n, i ? 0 : 1, ...pad(sky[k]), ...pad(world[k]), ...tint, ...new Array(32).fill(0)]));
        const p = enc.beginRenderPass({ colorAttachments: [{ view: e.views[i + 1], loadOp: 'clear', storeOp: 'store' }] });
        p.setViewport(0, 0, Math.max(1, Math.ceil(w / [4, 8, 16][i]) * part), Math.max(1, Math.ceil(h / [4, 8, 16][i]) * part), 0, 1);
        p.setPipeline(this.down); p.setBindGroup(0, e.groups[i]); p.draw(3); p.end();
      });
      dev.queue.writeBuffer(e.bufs[3], 0, new Float32Array([part, part, 1 / w, 1 / h, this.exposure, this.glow, this.n, 0, ...pad(sky[k]), ...pad(world[k]), ...tint, ...water(k)]));
      const p = enc.beginRenderPass({ colorAttachments: [{ view: out, loadOp: k ? 'load' : 'clear', storeOp: 'store' }] });
      p.setViewport(k * w, 0, w, h, 0, 1);
      p.setPipeline(this.show); p.setBindGroup(0, e.groups[3]); p.draw(3); p.end();
    });
    dev.queue.submit([enc.finish()]);
  }
}
