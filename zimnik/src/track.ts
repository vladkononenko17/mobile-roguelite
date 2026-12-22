// Deterministic winter road. The centre line is a graph x(s) over the station s,
// built sector by sector from a seed, so any point can be regenerated on demand.
// Pure module: no DOM, no three.js (it is exercised by tests/zimnik.test.mjs).

export type Mode = "rally" | "sprint" | "autumn";

export interface Bend {
  a: number; b: number;       // station range
  from: number; to: number;   // road slope dx/ds before and after
  dir: number;                // +1 turns right, -1 turns left
  radius: number;
  advice: number;             // suggested speed, km/h
  tight: boolean;
  tilt: number;               // signed bank angle
}
export interface Sector {
  i: number; start: number;
  bends: Bend[];
  x: Float64Array; k: Float64Array; y: Float64Array; g: Float64Array; m: Float64Array;
  glade: { a: number; b: number; side: number; depth: number } | null;
}
export interface Lamp { id: number; s: number; x: number; side: number; warm: boolean; on: boolean; flicker: boolean; power: number; hidden?: boolean }
export interface Tree { id: number; s: number; off: number; r: number; h: number; rot: number; kind: number; soft?: boolean }
export interface Marker { id: number; s: number; off: number; side: number; chevron: number }

export const HALF_ROAD = 4.75;
export const SECTOR = 640;
export const SPRINT_LENGTH = 2500;
const LAMP_STEP = 47;
const MARKER_STEP = 24;
const CELL = 8;

export function hash(seed: number, a: number, b = 0): number {
  let h = (seed ^ Math.imul(a + 0x51ed, 0x9e3779b1) ^ Math.imul(b + 0x2f0b, 0x85ebca77)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}
export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const step01 = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const ease = (t: number) => t * t * t * (10 + t * (6 * t - 15));
export const easeRate = (t: number) => 30 * t * t * (1 - t) * (1 - t);

export class Track {
  readonly seed: number;
  readonly mode: Mode;
  private sectors: Sector[] = [];

  constructor(seed: number, mode: Mode) {
    this.seed = seed >>> 0;
    this.mode = mode;
  }

  /** Sectors chain from the first one, because each starts where the previous ended. */
  sector(i: number): Sector {
    i = Math.max(0, i);
    while (this.sectors.length <= i) this.sectors.push(this.build(this.sectors.length));
    return this.sectors[i];
  }

  protected build(i: number): Sector {
    let salt = 100;
    const rnd = () => hash(this.seed, i, salt++);
    const prev = this.sectors[i - 1];
    const start = i * SECTOR;
    const x0 = prev ? prev.x[SECTOR] : 0, y0 = prev ? prev.y[SECTOR] : 0, m0 = prev ? prev.m[SECTOR] : 0;

    // Bends: slopes alternate around the general heading, sometimes tightening twice the same way.
    const bends: Bend[] = [];
    let at = start + (i === 0 ? 70 : 14 + rnd() * 34);
    let slope = 0, side = rnd() < 0.5 ? 1 : -1;
    const straightEnd = rnd() < 0.25 ? 150 : 24;      // now and then a long flat-out run
    const end = start + SECTOR - straightEnd;
    // Pull the road back towards x = 0 so long rallies do not wander off for ever.
    const pull = clamp(-x0 / 900, -0.16, 0.16);
    while (at < end - 80) {
      const room = end - at;
      const last = room < 175;
      const len = last ? Math.min(room - 6, 78 + rnd() * 34) : 60 + rnd() * 52;
      let to = last ? 0 : side * (0.24 + rnd() * 0.24) + pull;
      if (!last && rnd() < 0.16) to = slope * 0.35;   // a gentle kink instead of a full reversal
      const change = to - slope;
      if (Math.abs(change) > 0.05) {
        const mid = (to + slope) / 2;
        const radius = (len * Math.pow(1 + mid * mid, 1.5)) / (1.66 * Math.abs(change));
        const advice = clamp(Math.round((6.6 * Math.sqrt(radius)) / 5) * 5, 45, 105);
        const bank = rnd();
        bends.push({
          a: at, b: at + len, from: slope, to, dir: Math.sign(change), radius, advice, tight: radius < 100,
          tilt: bank < 0.35 && radius >= 100 ? 0 : -Math.sign(change) * (0.03 + 0.055 * bank),
        });
      }
      slope = to;
      side = -side;
      at += len + (last ? 0 : 8 + rnd() * rnd() * 70);
      if (last) break;
    }
    if (slope !== 0) {
      // Always leave the sector straight: the next one assumes slope 0.
      const len = Math.min(90, start + SECTOR - 4 - at);
      const radius = len / (1.66 * Math.abs(slope));
      bends.push({ a: at, b: at + len, from: slope, to: 0, dir: -Math.sign(slope), radius,
        advice: clamp(Math.round((6.6 * Math.sqrt(radius)) / 5) * 5, 45, 105), tight: radius < 100, tilt: 0 });
    }

    // Hills: smooth steps between a handful of heights.
    const tall = i > 0 && rnd() < 0.42;
    const y1 = (hash(this.seed, i, 7) - 0.5) * 12;
    const flip = rnd() < 0.5 ? 1 : -1;
    const knots: [number, number][] = tall
      ? [[0, y0], [SECTOR * (0.42 + rnd() * 0.16), Math.max(y0, y1) + 13 + rnd() * 8], [SECTOR, y1]]
      : [[0, y0], [SECTOR * 0.3 + rnd() * 60, y0 + flip * (3 + rnd() * 4.5)], [SECTOR * 0.65 + rnd() * 60, y1 - flip * (3 + rnd() * 4.5)], [SECTOR, y1]];

    const n = SECTOR + 1;
    const x = new Float64Array(n), k = new Float64Array(n), y = new Float64Array(n), g = new Float64Array(n), m = new Float64Array(n);
    x[0] = x0; m[0] = m0;
    let bi = 0, ki = 0;
    for (let j = 0; j < n; j++) {
      const s = start + j;
      while (bi < bends.length && s >= bends[bi].b) bi++;
      const b = bends[bi];
      k[j] = !b ? 0 : s <= b.a ? b.from : lerp(b.from, b.to, ease((s - b.a) / (b.b - b.a)));
      while (ki < knots.length - 2 && j > knots[ki + 1][0]) ki++;
      const [ka, ya] = knots[ki], [kb, yb] = knots[ki + 1];
      const t = clamp((j - ka) / (kb - ka), 0, 1);
      y[j] = lerp(ya, yb, ease(t));
      g[j] = ((yb - ya) * easeRate(t)) / (kb - ka);
      if (j) {
        x[j] = x[j - 1] + (k[j] + k[j - 1]) / 2;
        m[j] = m[j - 1] + Math.hypot(1, x[j] - x[j - 1], y[j] - y[j - 1]);
      }
    }
    const open = i > 0 && rnd() < 0.45;
    const ga = start + 120 + rnd() * 200;
    return {
      i, start, bends, x, k, y, g, m,
      glade: open ? { a: ga, b: ga + 120 + rnd() * 170, side: rnd() < 0.3 ? 0 : rnd() < 0.5 ? -1 : 1, depth: 14 + rnd() * 26 } : null,
    };
  }

  protected at(s: number) { const q = this.sector(Math.floor(Math.max(0, s) / SECTOR)); return q; }

  /** Cubic Hermite between one-metre samples keeps both position and heading continuous. */
  private curve(s: number, v: "x" | "y", d: "k" | "g"): number {
    if (s <= 0) return this.sector(0)[v][0];
    const q = this.at(s), u = s - q.start, j = Math.min(SECTOR - 1, Math.floor(u)), t = u - j;
    const a = q[v][j], b = q[v][j + 1], da = q[d][j], db = q[d][j + 1];
    const t2 = t * t, t3 = t2 * t;
    return a * (2 * t3 - 3 * t2 + 1) + da * (t3 - 2 * t2 + t) + b * (3 * t2 - 2 * t3) + db * (t3 - t2);
  }
  private linear(s: number, v: "k" | "g" | "m"): number {
    if (s <= 0) return v === "m" ? s : 0;
    const q = this.at(s), u = s - q.start, j = Math.min(SECTOR - 1, Math.floor(u));
    return lerp(q[v][j], q[v][j + 1], u - j);
  }
  x(s: number) { return this.curve(s, "x", "k"); }
  slope(s: number) { return this.linear(s, "k"); }
  height(s: number) { return this.curve(s, "y", "g"); }
  grade(s: number) { return this.linear(s, "g"); }
  metres(s: number) { return this.linear(s, "m"); }
  station(metres: number) {
    if (metres <= 0) return metres;
    let i = 0;
    while (this.sector(i).m[SECTOR] < metres) i++;
    const q = this.sector(i);
    let lo = 0, hi = SECTOR;
    while (lo + 1 < hi) { const c = (lo + hi) >> 1; if (q.m[c] <= metres) lo = c; else hi = c; }
    return q.start + lo + (metres - q.m[lo]) / (q.m[hi] - q.m[lo]);
  }
  bendAt(s: number): Bend | null {
    for (const b of this.at(s).bends) { if (s < b.a) return null; if (s <= b.b) return b; }
    return null;
  }
  /** The next bend worth a pace note. */
  nextBend(s: number, within = 170): Bend | null {
    const i = Math.floor(Math.max(0, s) / SECTOR);
    for (const q of [this.sector(i), this.sector(i + 1)])
      for (const b of q.bends) { if (b.b - (b.b - b.a) * 0.45 > s && b.advice < 100) return b.a - s < within ? b : null; }
    return null;
  }
  tilt(s: number) {
    const b = this.bendAt(s);
    if (!b || !b.tilt) return 0;
    const t = (s - b.a) / (b.b - b.a);
    return b.tilt * ease(clamp(Math.min(t / 0.45, (1 - t) / 0.45), 0, 1));
  }
  /** Tight corners are ploughed wider on the outside. */
  edge(s: number, side: number) {
    const b = this.bendAt(s);
    if (!b || side === b.dir) return HALF_ROAD;
    const t = (s - b.a) / (b.b - b.a);
    return HALF_ROAD + (b.tight ? 2.3 : 1.1) * ease(clamp(Math.min(t / 0.4, (1 - t) / 0.35), 0, 1));
  }
  /** Extra clear ground beyond the snow bank. */
  clearing(s: number, side: number) {
    const g = this.at(s).glade;
    if (!g || (g.side && g.side !== side) || s <= g.a || s >= g.b) return 0;
    const t = (s - g.a) / (g.b - g.a);
    return g.depth * ease(clamp(Math.min(t, 1 - t) / 0.3, 0, 1));
  }

  // --- small terrain noise, periodic neither in s nor offset ---
  private lattice(i: number, j: number) { return hash(this.seed ^ 0x7717, i, j); }
  noise(u: number, v: number) {
    const i = Math.floor(u), j = Math.floor(v);
    let a = u - i, b = v - j; a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b);
    return lerp(lerp(this.lattice(i, j), this.lattice(i + 1, j), a), lerp(this.lattice(i, j + 1), this.lattice(i + 1, j + 1), a), b);
  }
  /** Height of the snow above the banked road plane at a lateral offset. */
  relief(s: number, off: number) {
    const side = off < 0 ? -1 : 1, d = Math.abs(off), edge = this.edge(s, side), over = d - edge;
    const rut = Math.exp(-(((d - 0.8) / 0.27) ** 2));
    let h = -0.026 * rut + 0.018 * (this.noise(s * 0.55, off * 1.3) - 0.5) + 0.02 * step01(1.6, 3.4, d);
    if (over > -1.3) {
      const lump = this.noise(s * 0.42 + side * 91, off * 0.8) * 0.6 + this.noise(s * 1.35, off * 1.9 + 40) * 0.4;
      const crest = 0.36 + 0.42 * this.noise(s * 0.045, side * 13 + 5);
      const up = step01(-1.0, 0.85, over), down = step01(1.1, 3.6, over);
      h += crest * up * (1 - 0.55 * down) * (0.72 + 0.56 * lump);
      if (over > 1.5) h += step01(1.5, 9, over) * (this.noise(s * 0.07, off * 0.09) * 1.5 - 0.35) + 0.05 * lump;
    }
    return h;
  }
  /** World height of the ground. Banking fades out into the forest. */
  ground(s: number, off: number) {
    const reach = Math.abs(off) <= 7 ? off : Math.sign(off) * (7 + 4 * Math.tanh((Math.abs(off) - 7) / 4));
    return this.height(s) + reach * this.tilt(s) + this.relief(s, off);
  }

  lamp(id: number): Lamp {
    const s = 26 + id * LAMP_STEP + (hash(this.seed, id, 31) - 0.5) * 7;
    const block = Math.floor(id / 7), kind = hash(this.seed, block, 32);
    const side = hash(this.seed, Math.floor(id / 3), 33) < 0.5 ? -1 : 1;
    const dead = id > 2 && hash(this.seed, id, 34) < (kind > 0.8 ? 0.72 : 0.1);
    return {
      id, s, side, x: this.x(s) + side * (this.edge(s, side) + 2.1),
      warm: hash(this.seed, block, 35) < 0.46, on: !dead,
      flicker: hash(this.seed, id, 36) < 0.07, power: 0.85 + 0.3 * hash(this.seed, id, 37),
    };
  }
  lampIndex(s: number) { return Math.round((s - 26) / LAMP_STEP); }

  marker(id: number): Marker[] {
    const s = 12 + id * MARKER_STEP, b = this.bendAt(s), out: Marker[] = [];
    for (const side of [-1, 1]) {
      const sharp = !!b && b.advice <= 70 && side !== b.dir;
      if (hash(this.seed, id, 41 + side) < 0.12 && !sharp) continue;
      out.push({ id: id * 2 + (side > 0 ? 1 : 0), s, side, off: side * (this.edge(s, side) + 0.62), chevron: sharp ? b!.dir : 0 });
    }
    return out;
  }
  markerIndex(s: number) { return Math.floor((s - 12) / MARKER_STEP); }

  /** The ground as drawn; the driven surface can differ, e.g. a ferry deck over water. */
  bed(s: number, off: number) { return this.relief(s, off); }

  /** Trees that stand in one eight-metre slice of the forest. */
  trees(cell: number): Tree[] {
    const out: Tree[] = [];
    if (cell < -6) return out;
    for (const side of [-1, 1]) {
      const n = 9;
      for (let j = 0; j < n; j++) {
        const id = (cell + 8) * 32 + (side > 0 ? 16 : 0) + j, r = (q: number) => hash(this.seed, id, 60 + q);
        const s = cell * CELL + r(0) * CELL;
        const band = (j + r(1)) / n;
        const first = this.edge(s, side) + 3.3 + this.clearing(s, side);
        const off = side * (first + band * band * 34);
        if (r(2) < 0.13) continue;
        const pine = r(3) < 0.3;
        out.push({ id, s, off, r: pine ? 0.17 + 0.07 * r(4) : 0.14 + 0.08 * r(4), h: pine ? 15 + 6 * r(5) : 8.5 + 9 * r(5), rot: r(6) * 6.283, kind: pine ? 2 : r(7) < 0.5 ? 0 : 1 });
      }
    }
    return out;
  }
  treeCell(s: number) { return Math.floor(s / CELL); }
}
