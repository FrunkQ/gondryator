// Perform mode (spec section 9): a fixed cast on a round stage acts out the score. One troupe
// per stem; every move is a pure function of show time and the troupe's events, so scrubbing
// and pack switching just work. Pack 2 is an original homage to Michel Gondry's video for
// Daft Punk's "Around the World" (1997): original characters, no likenesses or helmets.

import * as THREE from 'three/webgpu';
import type { Pack, MappingRule } from '../packs/types';
import { gridAt } from '../score/types';
import type { Score, ScoreEvent } from '../score/types';
import type { CameraRig } from './rig';
import type { GazeSource } from './spawner';
import type { CardInfo, ShowDriver } from './driver';
import { abs, exp, floor, fract, hash, materialOpacity, normalView, positionView, positionViewDirection, positionWorld, smoothstep, uv, vec3 } from 'three/tsl';
import { soft } from './noise';
import { crowd, Troupe } from './troupe';
import { makeDanceFloorMaterial, palette, U } from './shaders';

const v3 = new THREE.Vector3();

/** Light in haze: soft at the sides, thinning as it falls, with smoke drifting through it. */
function beamMaterial(color: THREE.Color): THREE.MeshBasicNodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial({ color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
  const along: any = (uv() as any).y, facing: any = (normalView as any).normalize().dot((positionViewDirection as any)).abs();
  const smoke: any = (soft as any)((positionWorld as any).xy.mul(0.06).add((U.showTime as any).mul(0.02))).r;
  m.opacityNode = (materialOpacity as any).mul(facing.pow(2.2)).mul(along.pow(1.6).mul(0.9).add(0.1)).mul(smoke.mul(1.1).add(0.3)).mul((smoothstep as any)(4, 11, (positionView as any).z.negate())); // (none right in front of the camera)
  return m;
}

/** The wall of sound: tubes in sixteen banks. Bass fills the banks from the floor, snares light the middle, hats the tips. */
function wallMaterial(): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ side: THREE.BackSide, roughness: 0.5, metalness: 0.4 });
  const p: any = uv(), V: any = U, N = 192;
  const x = p.x.mul(N), c = floor(x), bank: any = fract(c.div(N / 16)), y = p.y;
  const tube = smoothstep(0.34, 0.2, abs(fract(x).sub(0.5))).mul(smoothstep(0.03, 0.05, y)).mul(smoothstep(0.97, 0.95, y));
  const h: any = hash(c.add(3)), hill: any = bank.sub(0.5).abs().mul(2).oneMinus();
  const level = hill.mul(V.kick.mul(0.5).add(0.12)).add(V.energy.mul(h.mul(0.35).add(0.1))).add(0.04);
  const fill: any = smoothstep(level.add(0.02), level.sub(0.02), y), tip = exp(y.sub(level).abs().mul(-60)).mul(V.hat.mul(1.6).add(0.5)), band = exp(y.sub(0.5).mul(9).pow(2).negate()).mul(V.snare).mul(hill.oneMinus());
  const col: any = (palette as any)(floor(c.div(N / 16)).mul(0.13).add(V.hue)).pow(1.6);
  m.colorNode = vec3(0.02, 0.018, 0.026) as any;
  m.emissiveNode = col.mul(fill.mul(y.mul(1.2).add(0.35)).mul(0.8).add(band.mul(0.9)).add(0.018)).add(vec3(1, 0.95, 0.9).mul(tip).mul(0.6)).mul(tube);
  return m;
}

export class Performer implements ShowDriver {
  readonly group = new THREE.Group();
  metric = { hits: 0, total: 0, recent: [] as boolean[], byLayer: {} as Record<string, [number, number]> };
  steering = true;
  gazeSpawning = true;
  private troupes: Troupe[] = [];
  private byId = new Map<string, Troupe>();
  private consumed = 0;
  private ringMat: THREE.MeshStandardMaterial;
  private glowMat: THREE.MeshStandardMaterial;
  private screenCanvas = document.createElement('canvas');
  private screenTex: THREE.CanvasTexture;
  private probe: THREE.PerspectiveCamera;
  private lastS = -Infinity;
  private kickPtr = 0;
  private kicks: number[] = [];
  private ringColors: THREE.Color[];

  constructor(private pack: Pack, private rig: CameraRig, private score: Score, private camera: THREE.PerspectiveCamera) {
    this.probe = camera.clone();
    const st = pack.stage ?? { floor: '#2a2730', ring: ['#ff5ea8', '#5ee0ff', '#ffd25e'], screen: '#15131c' };
    this.ringColors = st.ring.map(c => new THREE.Color(c));
    // The stage: a white disc with a light ring, a glowing centre, stairs for the climbers.
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(11, 11.4, 0.5, 64), new THREE.MeshStandardMaterial({ color: 0x2a2630, roughness: 0.4 }));
    disc.position.y = 0.25;
    disc.receiveShadow = true;
    this.group.add(disc);
    // Polished floor with tiles that light up on the beat.
    const floor = new THREE.Mesh(new THREE.CircleGeometry(10.95, 64).rotateX(-Math.PI / 2), makeDanceFloorMaterial());
    floor.position.y = 0.505;
    floor.receiveShadow = true;
    this.group.add(floor);
    this.buildRig();
    this.ringMat = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: this.ringColors[0].clone() });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(11.2, 0.12, 8, 96).rotateX(Math.PI / 2), this.ringMat);
    ring.position.y = 0.5;
    this.group.add(ring);
    this.glowMat = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: new THREE.Color(0xffffff) });
    const glow = new THREE.Mesh(new THREE.TorusGeometry(2.2, 0.06, 6, 48).rotateX(-Math.PI / 2), this.glowMat);
    glow.position.y = 0.53;
    this.group.add(glow);
    for (const ts of pack.troupes ?? []) {
      const t = new Troupe(ts, this.group);
      this.troupes.push(t);
      this.byId.set(ts.id, t);
      if (t.stairs) {
        const sm = new THREE.MeshStandardMaterial({ color: 0x24212c, roughness: 0.3, metalness: 0.3 });
        const edgeMat = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: new THREE.Color(ts.accent).multiplyScalar(0.55) });
        const wide = ts.count * 0.95 + 0.8, face = Math.atan2(t.stairs.dir.x, t.stairs.dir.z);
        for (let k = 0; k < 9; k++) {
          const m = new THREE.Mesh(new THREE.BoxGeometry(wide, 0.07, 0.46), sm);
          v3.copy(t.stairs.origin).addScaledVector(t.stairs.dir, k * 0.5 + 0.25);
          m.position.set(v3.x, 0.465 + 0.34 * (k + 1), v3.z);
          m.rotation.y = face;
          m.castShadow = m.receiveShadow = true;
          // A glowing nosing on each tread, front and back.
          for (const e of [0.02, 0.48]) {
            const edge = new THREE.Mesh(new THREE.BoxGeometry(wide, 0.035, 0.03), edgeMat);
            v3.copy(t.stairs.origin).addScaledVector(t.stairs.dir, k * 0.5 + e);
            edge.position.set(v3.x, 0.49 + 0.34 * (k + 1), v3.z);
            edge.rotation.y = face;
            this.group.add(edge);
          }
          this.group.add(m);
        }
        for (const e of [-1, 1]) {
          const rail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.16, Math.hypot(4.5, 3.06)), sm);
          v3.copy(t.stairs.origin).addScaledVector(t.stairs.dir, 2.25).addScaledVector(t.stairs.side, e * (wide / 2 - 0.1));
          rail.position.set(v3.x, 0.5 + 1.62, v3.z);
          rail.rotation.set(-Math.atan2(3.06, 4.5), face, 0, 'YXZ');
          rail.castShadow = true;
          this.group.add(rail);
        }
      }
    }
    // Four-sided screen hanging over the centre: title, then the track, then the credits.
    this.screenCanvas.width = 1024; this.screenCanvas.height = 512;
    this.screenTex = new THREE.CanvasTexture(this.screenCanvas);
    this.screenTex.colorSpace = THREE.SRGBColorSpace;
    const scr = new THREE.MeshBasicMaterial({ map: this.screenTex, toneMapped: false, fog: false });
    const dark = new THREE.MeshStandardMaterial({ color: 0x1a1820 });
    const box = new THREE.Mesh(new THREE.BoxGeometry(6, 3, 6), [scr, scr, dark, dark, scr, scr]);
    box.position.y = 5.45; // (low enough to be in the picture, high enough to dance under)
    box.scale.setScalar(0.68);
    this.group.add(box);
    this.drawScreen({ name: 'Gondryator', line2: '' }, st.screen);
  }

  get activeCount() { return this.troupes.reduce((a, t) => a + t.spec.count, 0); }

  themeAt(t: number) { return this.pack.themeCycle[0] ?? 'stage'; void t; }
  refreshLeads() { this.probe.fov = this.camera.fov; this.probe.aspect = this.camera.aspect; this.probe.updateProjectionMatrix(); }

  card(kind: 'landing' | 'title' | 'end', info: CardInfo) {
    this.drawScreen(info, this.pack.stage?.screen ?? '#15131c', kind === 'end');
    return true;
  }

  private drawScreen(info: CardInfo, bg: string, small = false) {
    const c = this.screenCanvas, g = c.getContext('2d')!;
    g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height);
    g.strokeStyle = '#ffffff22'; g.lineWidth = 2;
    for (let y = 0; y < c.height; y += 6) { g.beginPath(); g.moveTo(0, y); g.lineTo(c.width, y); g.stroke(); }
    g.fillStyle = '#f4f0ff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    const fit = (t: string, size: number, y: number, weight = '700') => {
      let s = size;
      do { g.font = `${weight} ${s}px "Helvetica Neue", Arial, sans-serif`; s -= 4; } while (g.measureText(t).width > c.width - 80 && s > 16);
      g.fillText(t, c.width / 2, y);
    };
    fit(info.name.toUpperCase(), small ? 80 : 120, small ? 120 : 210);
    if (info.line2) fit(info.line2, small ? 44 : 56, small ? 220 : 340, '400');
    if (info.line3) {
      g.font = 'italic 30px Georgia, serif';
      const words = info.line3.split(' ');
      let line = '', y = 320;
      for (const w of words) { if (g.measureText(line + w).width > c.width - 120) { g.fillText(line.trim(), c.width / 2, y); y += 40; line = ''; } line += w + ' '; }
      g.fillText(line.trim(), c.width / 2, y);
    }
    this.screenTex.needsUpdate = true;
  }

  private ingest() {
    const ev = this.score.events;
    for (; this.consumed < ev.length; this.consumed++) {
      const e = ev[this.consumed];
      if (e.kind === 'kick') this.kicks.push(e.t);
      const rule = this.ruleFor(e);
      if (!rule) continue;
      const tr = this.byId.get(rule.layer);
      if (!tr) continue;
      tr.add({ t: e.t, vel: e.vel, pitch: e.pitch ?? 60, role: rule.role ?? 'move', idx: tr.events.length, tier: rule.tier });
    }
  }

  private ruleFor(e: ScoreEvent): MappingRule | null {
    for (const r of this.pack.mapping) {
      const m = r.match;
      if (m.stem && m.stem !== e.stem) continue;
      if (m.kind && m.kind !== e.kind) continue;
      if (m.minDur !== undefined && e.dur < m.minDur) continue;
      if (m.maxDur !== undefined && e.dur > m.maxDur) continue;
      return r;
    }
    return null;
  }

  reset(s: number) {
    for (const t of this.troupes) t.reset(s);
    let lo = 0, hi = this.kicks.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (this.kicks[m] <= s) lo = m + 1; else hi = m; }
    this.kickPtr = lo;
    this.lastS = s;
  }

  update(s: number, dt: number, _gaze: GazeSource, frontier: number, running: boolean) {
    this.ingest();
    // Only perform what the score has committed; idle otherwise.
    const sp = running ? Math.min(s, frontier) : -1;
    const g = gridAt(this.score, sp), beats = g ? g.bar * 4 + g.beat - 1 + g.beatFrac : sp * 2;
    for (const t of this.troupes) t.update(sp, dt, beats);
    // Stage light: section colour on the ring, the centre flashes on kicks.
    while (this.kickPtr < this.kicks.length && this.kicks[this.kickPtr] <= sp) this.kickPtr++;
    const lastKick = this.kickPtr > 0 ? this.kicks[this.kickPtr - 1] : -10;
    const flash = Math.exp(-(sp - lastKick) / 0.12);
    this.glowMat.emissive.setRGB(0.15 + flash, 0.12 + flash * 0.9, 0.2 + flash);
    let secIdx = 0;
    for (let i = 0; i < this.score.sections.length; i++) if (this.score.sections[i].t <= sp) secIdx = i;
    this.ringMat.emissive.lerp(this.ringColors[secIdx % this.ringColors.length], 1 - Math.exp(-dt * 3));
    this.animateRig(sp, dt, flash, secIdx);
    if (running) this.measure(s);
    this.lastS = s;
  }

  private beams: { mesh: THREE.Mesh; mat: THREE.MeshBasicNodeMaterial; spot: THREE.SpotLight | null; base: number; color: THREE.Color }[] = [];
  private ball!: THREE.Mesh;
  private beamSpin = 0;

  /** Lighting rig: a mirror ball over the stage and coloured beams from a ring of moving heads. */
  private buildRig() {
    const ballMat = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.08, flatShading: true });
    this.ball = new THREE.Mesh(new THREE.IcosahedronGeometry(1.1, 3), ballMat);
    this.ball.position.set(0, 12.6, 0);
    this.group.add(this.ball);
    // All round, a wall of light tubes playing the song.
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(36, 36, 16, 96, 1, true).translate(0, 8, 0), wallMaterial());
    this.group.add(wall, crowd());
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 6, 4), new THREE.MeshStandardMaterial({ color: 0x111111 }));
    cord.position.set(0, 16.6, 0);
    this.group.add(cord);
    const N = 8;
    const headMat = new THREE.MeshStandardMaterial({ color: 0x16151a, metalness: 0.6, roughness: 0.4 });
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2;
      const col = this.ringColors[i % this.ringColors.length].clone();
      // A soft additive cone, apex at the lamp, pointing down at the stage.
      const len = 16;
      const geo = new THREE.ConeGeometry(1.1, len, 24, 1, true).translate(0, -len / 2, 0);
      const mat = beamMaterial(col);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(Math.sin(a) * 13, 14, Math.cos(a) * 13);
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.5, 0.6), headMat);
      head.position.copy(mesh.position).setY(14.3);
      this.group.add(head, mesh);
      // Every other beam really lights the stage (no shadows: cheap).
      let spot: THREE.SpotLight | null = null;
      if (i % 2 === 0) {
        spot = new THREE.SpotLight(col, 260, 40, 0.22, 0.6, 1.6);
        spot.position.copy(mesh.position);
        this.group.add(spot, spot.target);
      }
      this.beams.push({ mesh, mat, spot, base: a, color: col });
    }
  }

  private animateRig(s: number, dt: number, flash: number, secIdx: number) {
    this.ball.rotation.y += dt * 0.4;
    this.beamSpin += dt * (0.25 + 1.5 * U.kick.value);
    const tmp = new THREE.Vector3();
    this.beams.forEach((b, i) => {
      // Each beam sweeps a figure-eight over the stage; the pattern changes per section.
      const ph = this.beamSpin * (i % 2 ? 1 : -1) + b.base;
      const mode = secIdx % 3;
      const r = mode === 0 ? 4 + 3 * Math.sin(ph * 0.7) : mode === 1 ? 7 * Math.abs(Math.sin(ph * 0.5)) : 2.5;
      tmp.set(Math.sin(ph) * r, 0.5, Math.cos(ph * (mode === 2 ? 1 : 1.3)) * r);
      b.mesh.lookAt(tmp);
      b.mesh.rotateX(-Math.PI / 2);
      b.mat.opacity = 0.1 + 0.3 * flash + 0.12 * U.energy.value;
      const c = this.ringColors[(i + secIdx) % this.ringColors.length];
      b.mat.color.lerp(c, 1 - Math.exp(-dt * 2));
      if (b.spot) { b.spot.target.position.copy(tmp); b.spot.color.copy(b.mat.color); b.spot.intensity = 45 + 75 * flash; }
    });
    void s;
  }

  /** Section-7 metric for perform mode: is the troupe acting a top-tier event in the central third? */
  private measure(s: number) {
    for (const t of this.troupes) {
      for (let i = t.events.length - 1; i >= 0; i--) {
        const e = t.events[i];
        if (e.t <= this.lastS) break;
        if (e.t > s || e.tier !== 1 || s - e.t > 0.25) continue;
        this.probe.quaternion.copy(this.camera.getWorldQuaternion(new THREE.Quaternion()));
        this.probe.position.copy(this.camera.getWorldPosition(new THREE.Vector3()));
        this.probe.updateMatrixWorld(true);
        // The whole troupe acts each event together, so it counts if any of them is in the centre.
        const hit = t.poses.some(p => {
          v3.set(p.x, p.y + 1.2, p.z).project(this.probe);
          return Math.abs(v3.x) <= 1 / 3 && Math.abs(v3.y) <= 1 && v3.z < 1;
        });
        this.metric.total++; if (hit) this.metric.hits++;
        const bl = (this.metric.byLayer[t.spec.id] ??= [0, 0]); bl[1]++; if (hit) bl[0]++;
        this.metric.recent.push(hit); if (this.metric.recent.length > 64) this.metric.recent.shift();
      }
    }
  }
}
