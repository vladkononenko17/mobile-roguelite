// Automatic resolution. Works on one-second averages, so a single long frame changes nothing, and
// notices when a smaller picture does not help: a phone in battery-saver mode shows 30 frames
// whatever we draw, and blurring the picture there would be for nothing.
export class Pace {
  scale = 1; private sum = 0; private n = 0; private good = 0; private hold = 0; private tried: { ms: number; from: number } | null = null; private misses = 0; private ceiling = 1;
  /** Feed the length of every frame, seconds; returns the scale to draw at. */
  frame(dt: number): number {
    if (dt <= 0 || dt > 0.25) return this.scale;                                       // a tab switch, not a slow frame
    this.sum += dt; this.n++; if (this.sum < 1) return this.scale;
    const ms = this.sum / this.n; this.sum = this.n = 0; if (this.hold > 0) this.hold--;
    if (this.tried) {
      const { ms: before, from } = this.tried; this.tried = null;
      if (ms > before * 0.93) { if (++this.misses >= 2) { this.scale = Math.min(this.ceiling, from + 0.1); this.hold = 40; this.misses = 0; this.good = 0; return this.scale; } } else this.misses = 0;
    }
    if (ms > 1 / 44) { this.good = 0; if (this.hold === 0 && this.scale > 0.5) { this.tried = { ms, from: this.scale }; if (this.up) { this.ceiling = this.scale - 0.1; this.up = false; } this.scale = Math.max(0.5, Math.round((this.scale - 0.1) * 10) / 10); } }
    else if (ms < 1 / 53) { if (++this.good >= 7 && this.scale < this.ceiling) { this.scale = Math.min(this.ceiling, Math.round((this.scale + 0.1) * 10) / 10); this.good = 0; this.up = true; } else if (this.good > 3) this.up = false; }
    return this.scale;
  }
  private up = false;
  reset() { this.scale = this.ceiling = 1; this.sum = this.n = this.good = this.hold = this.misses = 0; this.tried = null; }
}
