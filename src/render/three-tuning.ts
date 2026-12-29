// Three habits of three.js that made shaders slow to build, put right from outside (no patched copy to keep up).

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
