// How much goes on at once: one setting, from calm to everything. Chosen on the song wall by looking at it, or with D in
// the window, and remembered. The show reads it every frame, so it can change in the middle of a song.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

export const LEVELS = ['calm', 'light', 'medium', 'busy', 'everything'] as const;

export class Detail {
  /** Which of LEVELS. */
  level: number = LEVELS.length - 1;
  /** `file`: where to remember it, or null. `fixed`: hold this level, and remember nothing (for checks). */
  constructor(private file: URL | null, private say: (x: string) => void, fixed?: number) {
    if (fixed !== undefined) { this.file = null; this.level = this.fair(fixed); return; }
    try { if (file && existsSync(file)) this.level = this.fair(JSON.parse(readFileSync(file, 'utf8')).level); } catch { /* a spoilt file: everything */ }
  }
  private fair(x: unknown) { return typeof x === 'number' && Number.isFinite(x) ? Math.max(0, Math.min(LEVELS.length - 1, Math.round(x))) : LEVELS.length - 1; }
  /** 0 (calm) to 1 (everything). */
  get amount() { return this.level / (LEVELS.length - 1); }
  get name() { return LEVELS[this.level]; }
  set(level: number) {
    level = this.fair(level); if (level === this.level) return;
    this.level = level; this.say(`Detail: ${this.name}`);
    try { if (this.file) writeFileSync(this.file, JSON.stringify({ level })); } catch { /* not worth stopping the show for */ }
  }
  /** The next one up, and from the top back to calm. */
  step() { this.set((this.level + 1) % LEVELS.length); }
}
