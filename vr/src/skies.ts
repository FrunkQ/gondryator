// The show's sky paintings that have a solid form (src/render/solid-forms.ts), stood round whatever place you are in: when
// the show turns one of those elements on, the painted one is left out and the real one comes up instead.
// (The forms you stand inside are places of their own: places.ts.)
import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { FORMS, type Forms, type Scene3 } from '../../src/render/solid-forms';

const SKY = FORMS.filter(f => f.where === 'sky');
/** Where the shader keeps an element's weight (Visualiser.V): four to a vector. */
const slot = (e: number) => [`E${e >> 2}`, 'xyzw'[e % 4]];

export class Skies {
  readonly group = new THREE.Group();
  private made: { element: number; name: string; on: any; meshes: THREE.Mesh[] }[];
  constructor(forms: Forms, scene: Scene3) {
    this.made = SKY.map(f => { const on = uniform(0), meshes = forms.make(f, on); this.group.add(...meshes); return { element: f.element, name: f.name, on, meshes }; });
  }
  get meshes() { return this.group.children; }

  /** `room`: how much of the sky is free for them, 0 to 1. `back`: those that belong to this place (names, with + between), whatever the show calls for. Gives how strongly one is showing. */
  update(dt: number, V: any, weights: ArrayLike<number>, room: number, back: string, warming: boolean) {
    let most = 0;
    for (const m of this.made) {
      const [e, c] = slot(m.element), to = back.split('+').includes(m.name) ? 1 : m.name === 'galaxy' && back.includes('stars below') ? 0 /* (something else has that sky) */ : Math.min(1, weights[m.element] ?? 0) * room, on = m.on; if (m.element >= 0) V[e].value[c] = 0;
      on.value += (to - on.value) * (1 - Math.exp(-dt / 0.25)); if (to < 0.01 && on.value < 0.01) on.value = 0;
      for (const x of m.meshes) x.visible = warming || on.value > 0;
      most = Math.max(most, on.value);
    }
    return most;
  }
  /** Turn these painted elements down, for when something real fills the view. */
  static hush(V: any, elements: Iterable<number>, by: number) { if (by > 0) for (const e of elements) { const [v, c] = slot(e); V[v].value[c] *= by > 0.98 ? 0 : 1 - by; } }
}
