// Four habits of three.js that made shaders slow to build, put right from outside (no patched copy to keep up).

import type * as THREE from 'three/webgpu';

export function tuneRenderer(renderer: THREE.WebGPURenderer) {
  const r = renderer as any, make = r.backend.createNodeBuilder;
  // three names each buffer in a shader after a running count of everything made so far, so the same mesh had a
  // different shader on every visit and the browser could never reuse the one it had built. Number them from 0
  // within each shader instead.
  if (make) r.backend.createNodeBuilder = function (...a: unknown[]) {
    const b = make.apply(this, a), was = b.getUniformFromNode, seen = new Map<unknown, string>();
    b.getUniformFromNode = function (node: unknown, type: string, stage: string, name: string | null = null) {
      if (type === 'buffer' && !name) {
        name = seen.get(node) ?? null;
        if (!name) seen.set(node, name = 'NodeBuffer_n' + seen.size);
      }
      return was.call(this, node, type, stage, name);
    };
    // And it lists a shader's functions in the order it happened to meet them, which depends on what was built before.
    // WGSL doesn't mind the order (GLSL does), so sort them.
    if (r.backend.isWebGPUBackend) b.getCodes = function (stage: string) {
      const codes = this.codes[stage] as { code: string }[] | undefined;
      return codes ? codes.map(c => c.code).sort().join('\n') + '\n' : '';
    };
    return b;
  };
  // A shader is written for the targets it draws into, which three reads off the renderer as it goes. Built in slices
  // between frames, one could find the renderer pointing somewhere else by its next slice: it came out with no glow
  // output, and every frame that used it was thrown away. So each keeps to the targets it was asked for, and two
  // shaders for different targets are never taken for the same one.
  const contexts = r._renderContexts, nodes = r._nodes;
  if (contexts && nodes) {
    const get = contexts.get;
    contexts.get = function (target: unknown, ...rest: unknown[]) { const c = get.call(this, target, ...rest); c.drawsInto = target ?? null; return c; };
    nodes.getForRenderCacheKey = (o: any) => o.initialCacheKey + (o.context?.mrt ? '-' + o.context.mrt.id : '');
    r.debug.onNodeBuilderCreated = (b: any, o: any) => {
      const c = o.context, stage = b.setShaderStage, step = b.setBuildStage;
      const hold = () => { if (c?.mrt && r.getMRT() !== c.mrt && c.drawsInto) { r.setRenderTarget(c.drawsInto); r.setMRT(c.mrt); } };
      b.setShaderStage = function (x: unknown) { hold(); return stage.call(this, x); };
      b.setBuildStage = function (x: unknown) { hold(); return step.call(this, x); };
    };
  }
  // To cast a shadow three works out a surface's whole colour, only to use its alpha. A surface marked
  // `userData.solidShadow` has no holes in it, so its shadow needs its shape and nothing more.
  const shadow = r._getShadowNodes;
  if (shadow) r._getShadowNodes = function (m: any) {
    if (!m.userData?.solidShadow || !m.colorNode) return shadow.call(this, m);
    const colour = m.colorNode;
    m.colorNode = null;
    try { return shadow.call(this, m); } finally { m.colorNode = colour; }
  };
}

/** Ahead of time, three builds one shader, waits until the card has it, and only then starts on the next. This lets it write them all straight off and waits for the lot at the end (on many threads, in the driver). */
export function buildTogether(renderer: THREE.WebGPURenderer) {
  const r = renderer as any, pipes = r._pipelines, get = pipes.getForRender, compile = r.compileAsync, pending = new Set<Promise<unknown>>();
  pipes.getForRender = function (o: unknown, promises: Promise<unknown>[] | null = null) {
    const mine: Promise<unknown>[] = [], p = get.call(this, o, promises && mine);
    for (const x of mine) { pending.add(x); void x.finally(() => pending.delete(x)); }
    return p;
  };
  r.compileAsync = async function (...a: unknown[]) { await compile.apply(this, a); await Promise.all(pending); };
}
