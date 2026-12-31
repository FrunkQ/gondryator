import { createCanvas } from '@napi-rs/canvas';
import * as THREE from 'three/webgpu';

/** A few words hung in front of you. */
export class Sign {
  private c = createCanvas(1024, 256) as any;
  private tex = new THREE.CanvasTexture(this.c);
  readonly mesh: THREE.Mesh;
  /** `wide`: metres across, 3.2 m off. */
  constructor(wide = 2.4) {
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(wide, wide / 4), new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthTest: false, depthWrite: false }));
    this.tex.colorSpace = THREE.SRGBColorSpace; this.mesh.position.set(0, -0.35, -3.2); this.mesh.renderOrder = 10; this.mesh.frustumCulled = false;
  }
  /** Hang it where you are facing. */
  face(yaw: number) { this.mesh.position.set(Math.sin(yaw) * 3.2, -0.35, -Math.cos(yaw) * 3.2); this.mesh.rotation.y = -yaw; }
  write(a: string, b: string) {
    const g = this.c.getContext('2d');
    g.clearRect(0, 0, 1024, 256); g.fillStyle = 'rgba(8, 6, 20, 0.72)'; g.beginPath(); g.roundRect(4, 4, 1016, 248, 60); g.fill(); // (a dark plate, so it reads over anything)
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff4ff';
    let size = 76; do { g.font = `700 ${size}px "Segoe UI"`; size -= 4; } while (g.measureText(a).width > 980 && size > 24);
    g.fillText(a, 512, b ? 95 : 128); g.font = '400 40px "Segoe UI"'; g.fillStyle = '#9fd8ff'; g.fillText(b, 512, 185);
    this.tex.needsUpdate = true;
  }
  fade(left: number) { const o = Math.max(0, Math.min(1, left)); (this.mesh.material as any).opacity = o; this.mesh.visible = o > 0.01; }
}
