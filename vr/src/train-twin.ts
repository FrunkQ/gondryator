// Two eyes for the work of one. three.js goes through every object again for the second eye, though all that differs is where the
// eye is. So the first eye's drawing commands are kept (a render bundle) and played again for the second, once the few numbers
// that say where the eye is have been changed in the card's memory. Both eyes see the same moment and the same order of things.
import * as THREE from 'three/webgpu';

const KNOWN: Partial<Record<string, (c: THREE.Camera & { near: number; far: number }, o: THREE.Object3D) => ArrayLike<number>>> = {
  cameraProjectionMatrix: c => c.projectionMatrix.elements, cameraProjectionMatrixInverse: c => c.projectionMatrixInverse.elements,
  cameraViewMatrix: c => c.matrixWorldInverse.elements, cameraWorldMatrix: c => c.matrixWorld.elements,
  cameraPosition: c => v.setFromMatrixPosition(c.matrixWorld).toArray(), cameraNear: c => [c.near], cameraFar: c => [c.far],
  exactView: (c, o) => m4.multiplyMatrices(c.matrixWorldInverse, o.matrixWorld).elements, // (train-fast.ts: the carriage)
};
const v = new THREE.Vector3(), m4 = new THREE.Matrix4();
interface Spot { b: any; o: THREE.Object3D; u: any; of: NonNullable<(typeof KNOWN)[string]> }
interface Stage { bundle: any; copy?: { texture: any; rect: { x: number; y: number; z: number; w: number }; mips: boolean } }

export class Twin {
  private on: THREE.RenderTarget | null = null; private context: any = null; private pass: any = null; private first: any = null;
  private stages: Stage[] = []; private used = new Map<any, THREE.Object3D>(); private known = new WeakMap<any, Spot[]>();
  private back: any; private seen = new THREE.Matrix4(); private near = new THREE.Frustum(); private wide = false; private undo: () => void;

  constructor(private renderer: THREE.WebGPURenderer) {
    const back = this.back = renderer.backend as any, { beginRender, finishRender, _draw, copyFramebufferToTexture } = back, me = this;
    back.beginRender = function (c: any) {
      beginRender.call(this, c);
      if (!me.on || c.renderTarget !== me.on || me.context) return;
      const d = this.get(c), a = d.descriptor.colorAttachments[0], z = d.descriptor.depthStencilAttachment;
      me.context = c; me.stages = []; me.used.clear();
      me.first = { a: { view: a.view, clearValue: { ...a.clearValue }, loadOp: a.loadOp, storeOp: a.storeOp }, z: { view: z.view, depthClearValue: z.depthClearValue, depthLoadOp: z.depthLoadOp, depthStoreOp: z.depthStoreOp } };
      me.record(d);
    };
    back._draw = function (o: any, ...a: any[]) {
      if (me.context && o.context === me.context) for (const g of o.getBindings()) if (!me.used.has(g)) me.used.set(g, o.object);
      return _draw.call(this, o, ...a);
    };
    back.copyFramebufferToTexture = function (texture: any, c: any, r: any) {
      if (c !== me.context) return copyFramebufferToTexture.call(this, texture, c, r);
      const d = this.get(c); me.play(d, { texture, rect: { x: r.x, y: r.y, z: r.z, w: r.w }, mips: texture.generateMipmaps });
      copyFramebufferToTexture.call(this, texture, c, r); me.record(d);
    };
    back.finishRender = function (c: any) { if (c === me.context) me.play(this.get(c)); return finishRender.call(this, c); };
    // (An object at the edge may be in sight of one eye only: it is drawn for both.)
    const F = THREE.Frustum.prototype as any, { setFromProjectionMatrix, intersectsObject } = F;
    F.setFromProjectionMatrix = function (m: THREE.Matrix4, ...a: any[]) { if (this !== me.near) this.twin = me.wide && m.equals(me.seen) ? me.near : null; return setFromProjectionMatrix.call(this, m, ...a); };
    F.intersectsObject = function (o: any) { return intersectsObject.call(this, o) || (!!this.twin && intersectsObject.call(this.twin, o)); };
    this.undo = () => { Object.assign(back, { beginRender, finishRender, _draw, copyFramebufferToTexture }); Object.assign(F, { setFromProjectionMatrix, intersectsObject }); };
  }
  dispose() { this.undo(); }

  private record(d: any) { this.pass = d.currentPass; d.currentPass = this.back.pipelineUtils.createBundleEncoder(this.context, 'twin'); this.back._resetRenderContextData(d); }
  private play(d: any, copy?: Stage['copy']) { const bundle = d.currentPass.finish(); this.pass.executeBundles([bundle]); d.currentPass = this.pass; this.stages.push({ bundle, copy }); }

  /** Draw the scene for both eyes. Their pictures must be alike in size, samples and viewport. */
  render(scene: THREE.Scene, eyes: { rt: THREE.RenderTarget; cam: THREE.PerspectiveCamera }[]) {
    const { renderer, back } = this, [A, B] = eyes, device = back.device;
    for (const { cam } of eyes) { cam.updateMatrixWorld(); cam.matrixWorldInverse.copy(cam.matrixWorld).invert(); }
    this.near.setFromProjectionMatrix(m4.multiplyMatrices(B.cam.projectionMatrix, B.cam.matrixWorldInverse), THREE.WebGPUCoordinateSystem);
    this.seen.multiplyMatrices(A.cam.projectionMatrix, A.cam.matrixWorldInverse);
    this.on = A.rt; this.context = null; this.wide = true;
    try { renderer.setRenderTarget(A.rt); renderer.render(scene, A.cam); } finally { this.on = null; this.wide = false; }
    const c = this.context; this.context = null; if (!c) return;
    // Move the eye. (Kept in three's own copies too, so that it knows what the card has.)
    for (const [g, o] of this.used) {
      let spots = this.known.get(g);
      if (!spots) {
        spots = [];
        for (const b of g.bindings) for (const u of b.uniforms ?? []) { const of = KNOWN[u.name]; if (of) spots.push({ b, o, u, of }); else if (/^camera/.test(u.name ?? '')) console.warn(`train-twin.ts doesn't know ${u.name}: wrong in the right eye`); }
        this.known.set(g, spots);
      }
      let from = Infinity, to = 0;
      for (let i = 0; i < spots.length; i++) {
        const { b, u, of } = spots[i], x = of(B.cam, o), at = u.offset, values = b.values;
        for (let k = 0; k < x.length; k++) b.buffer[at + k] = values[at + k] = x[k];
        from = Math.min(from, at); to = Math.max(to, at + x.length);
        if (spots[i + 1]?.b !== b) { device.queue.writeBuffer(back.get(b).buffer, from * 4, b.buffer, from, to - from); from = Infinity; to = 0; }
      }
    }
    const into = back.get(B.rt.texture).texture, { a, z } = this.first, view = into.createView(), encoder = device.createCommandEncoder(), p = c.viewportValue, s = c.scissorValue;
    this.stages.forEach(({ bundle, copy }, i) => {
      const pass = encoder.beginRenderPass({ colorAttachments: [{ ...a, resolveTarget: view, loadOp: i ? 'load' : a.loadOp }], depthStencilAttachment: { ...z, depthLoadOp: i ? 'load' : z.depthLoadOp } });
      if (c.viewport) pass.setViewport(p.x, p.y, p.width, p.height, p.minDepth, p.maxDepth);
      if (c.scissor) pass.setScissorRect(s.x, s.y, s.width, s.height);
      pass.executeBundles([bundle]); pass.end();
      if (copy) back._copyFramebufferToTexture(encoder, copy.texture, into, back.get(copy.texture).texture, copy.rect, 0, copy.mips);
    });
    device.queue.submit([encoder.finish()]); this.stages = []; this.used.clear();
  }
}
