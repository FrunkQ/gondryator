// What makes the train quick enough for two eyes. Nearly all of its time went on handing the graphics card small parcels of
// numbers, one for every object and eye, most of them the same numbers again: the light, the beat, the rain.
import * as THREE from 'three/webgpu';
import { cameraProjectionMatrix, positionLocal, renderGroup, uniform, vec4 } from 'three/tsl';
import * as shaders from '../../src/render/shaders';
import * as sky from '../../src/render/sky';
import * as weather from '../../src/render/weather';
import * as crossing from '../../src/render/crossing';
import * as tunnel from '../../src/render/tunnel';
import * as carriage from '../../src/render/carriage';
import * as farworld from '../../src/render/farworld';
import * as craft from '../../src/render/craft';
import * as space from '../../src/render/space';

/** What every object shares (the same for a whole picture) is sent once a picture instead of once an object. Only for shaders
 * built from now on; gives back a way to undo it. */
export function shareValues(): () => void {
  const undo: (() => void)[] = [], seen = new Set<unknown>();
  const visit = (v: any, deep: number) => {
    if (!v || typeof v !== 'object' || seen.has(v)) return; seen.add(v);
    if (v.isUniformNode) { if (v.updateType === 'none') { const was = v.groupNode; v.setGroup(renderGroup); undo.push(() => v.setGroup(was)); } return; }
    if (deep && Object.getPrototypeOf(v) === Object.prototype) for (const x of Object.values(v)) visit(x, deep - 1);
  };
  for (const m of [shaders, sky, weather, crossing, tunnel, carriage, farworld, craft, space]) for (const v of Object.values(m)) visit(v, 2);
  return () => { for (const u of undo) u(); };
}

/** Kilometres down the line the card's numbers are only good to a millimetre. That can't be seen in the scenery, but the
 * carriage is at arm's length: this one thing is placed by the processor, which has digits to spare. */
export function placeExactly(root: THREE.Object3D) {
  const exact = (uniform as any)('mat4').setName('exactView').onObjectUpdate(({ object, camera }: any) => object.modelViewMatrix.multiplyMatrices(camera.matrixWorldInverse, object.matrixWorld)); // (named, for train-twin.ts)
  root.traverse((m: any) => { if (m.isMesh && m.material?.isNodeMaterial && !m.material.positionNode) m.material.vertexNode = (cameraProjectionMatrix as any).mul(exact.mul(vec4(positionLocal as any, 1))); });
}

/** When several numbers of one parcel change, three.js sends each by itself. A call costs far more than the few bytes between
 * them, so they go in one piece. */
export function oneParcel(renderer: THREE.WebGPURenderer) {
  const utils = (renderer.backend as any).bindingUtils, send = utils.updateBinding;
  utils.updateBinding = function (b: any) {
    const r = b.updateRanges;
    if (r.length < 2) return send.call(this, b);
    let from = Infinity, to = 0; for (const x of r) { from = Math.min(from, x.start); to = Math.max(to, x.start + x.count); }
    const a = b.buffer, typed = ArrayBuffer.isView(a) && !(a instanceof DataView), unit = typed ? (a as any).BYTES_PER_ELEMENT : 1, k = typed ? 1 : a.BYTES_PER_ELEMENT;
    this.backend.device.queue.writeBuffer(this.backend.get(b).buffer, from * k * unit, a, from * k, (to - from) * k);
  };
}
