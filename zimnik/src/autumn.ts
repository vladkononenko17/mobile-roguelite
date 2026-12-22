// The autumn road: one authored route instead of a random one. Steppe asphalt between poplars,
// a mining village under spoil tips, a dirt track across the fields, a golden wood, and the
// slope down to a river ferry. Pure module, like track.ts.
import { SECTOR, Track, clamp, ease, easeRate, hash, lerp, step01, type Bend, type Lamp, type Marker, type Sector, type Tree } from "./track.ts";
import type { Feel } from "./physics.ts";

/** Stations where the scenery changes, and where the ferry waits. */
export const VILLAGE = [2230, 2920] as const, DIRT = [3060, 4600] as const, WOOD = [4660, 5900] as const;
export const SHORE = 6480, DECK = [6484, 6532] as const, GOAL = 6508;

// Station, length, new heading (dx/ds).
const TURNS: [number, number, number][] = [
  [300, 220, 0.16], [760, 200, -0.1], [1180, 130, 0.22], [1420, 110, -0.12], [1760, 90, 0.3], [1990, 100, 0.02],
  [2330, 80, -0.28], [2480, 80, 0.16], [2700, 90, 0], [2980, 70, -0.36],
  [3130, 80, 0.05], [3290, 70, 0.38], [3420, 70, -0.02], [3560, 64, -0.4], [3690, 70, 0.1], [3850, 80, 0.42], [4000, 64, 0.02], [4140, 64, -0.34], [4260, 90, 0.08], [4420, 70, 0.34], [4540, 80, 0],
  [4700, 90, -0.3], [4860, 90, 0.26], [5040, 80, -0.14], [5200, 100, 0.2], [5370, 70, -0.32], [5510, 80, 0.06], [5680, 80, 0.34], [5830, 90, 0], [6020, 120, -0.12], [6200, 120, 0],
];
const HILLS: [number, number][] = [[0, 0], [300, 4], [640, -3], [980, 9], [1400, 1], [1750, 12], [2100, 4], [2600, 7], [3000, 3], [3350, 9], [3700, 1], [4100, 11], [4500, 5], [4900, 14], [5300, 6], [5650, 12], [5960, 9], [6380, -13], [6470, -14.2], [12000, -14.2]];
export const WATER = -15.1;

/** Rows of trees: from, to, side, offset, spacing, kind (see autumn-trees.ts), chance of a gap. */
const ROWS: [number, number, number, number, number, number, number][] = [
  [120, 720, -1, 9.5, 6.5, 0, 0.08], [380, 480, 1, 10, 7, 0, 0.1], [600, 1010, 1, 9.5, 6.5, 0, 0.06], [1060, 1130, -1, 11, 9, 2, 0.3],
  [1240, 1740, -1, 9.5, 6.5, 0, 0.05], [1240, 1660, 1, 9.5, 6.5, 0, 0.05], [1800, 2140, 1, 12, 8, 1, 0.25], [2280, 2900, 1, 9, 24, 1, 0.3], [2440, 2880, -1, 9, 31, 1, 0.3],
  [3200, 3480, 1, 14, 8, 1, 0.2], [3600, 3900, -1, 12, 9, 2, 0.35], [4080, 4420, 1, 11, 6.5, 0, 0.1], [5960, 6330, -1, 9, 7, 0, 0.1], [5960, 6300, 1, 9, 7, 0, 0.15],
];
/** Windbreaks out in the fields: from, to, side, offset. */
const BELTS: [number, number, number, number][] = [[-200, 900, 1, 150], [200, 1500, -1, 260], [1000, 2100, 1, 330], [1650, 2300, -1, 150], [2900, 3900, -1, 210], [3300, 4500, 1, 170], [3000, 4600, 1, 420], [4000, 4900, -1, 300], [600, 2000, 1, 620], [2600, 4300, -1, 560]];
/** Crops: from, to, side, then ploughed soil and stubble weights; everything else is dry grass. */
const FIELDS: [number, number, number, number, number][] = [
  [-300, 560, 1, 0, 1], [60, 980, -1, 1, 0], [640, 1200, 1, 1, 0], [1050, 2080, -1, 0, 1], [1300, 2100, 1, 0, 1],
  [2960, 3520, -1, 1, 0], [3080, 3700, 1, 0, 1], [3580, 4300, -1, 0, 1], [3760, 4600, 1, 1, 0], [4340, 4680, -1, 1, 0],
];
/** Dead sunflowers still standing by the road: from, to, side. */
export const SUNFLOWERS: [number, number, number][] = [[860, 1180, -1], [1880, 2160, -1], [3110, 3540, 1], [3900, 4330, -1]];
/** Solid things that are drawn as props: station, offset, radius. */
export const STOPS = [{ s: 540, side: 1 }, { s: 1790, side: -1 }, { s: 3010, side: 1 }] as const;
export const POLE_STEP = 52;
/** The line of wooden power poles that follows the road as far as the wood. */
export const poleAt = (i: number) => { const s = 40 + i * POLE_STEP; return { s, off: s > VILLAGE[0] && s < VILLAGE[1] ? -13 : s > DIRT[0] - 30 ? 16 : s < 1030 ? 13.5 : -13.5, up: s < WOOD[0] - 10 }; };
const SOLID: [number, number, number][] = [];
for (const p of STOPS) for (const [ds, o] of [[-2.1, 6.2], [2.1, 6.2], [-2.1, 8], [0, 8.2], [2.1, 8]]) SOLID.push([p.s + ds, p.side * o, 0.3]);
for (let i = 0; poleAt(i).up; i++) SOLID.push([poleAt(i).s, poleAt(i).off, 0.13]);
for (let s = SHORE - 6; s < DECK[1] + 4; s += 1.6) for (const o of [-5.75, 5.75]) SOLID.push([s, o, 0.35]);
for (let o = -5; o <= 5; o += 1.4) SOLID.push([DECK[1] + 2, o, 0.35]);

export class Autumn extends Track {
  private bendList: Bend[];
  readonly length: number;
  constructor() {
    super(0x0b2e53, "autumn");
    let from = 0;
    this.bendList = TURNS.map(([a, len, to]) => {
      const mid = (to + from) / 2, change = to - from, radius = (len * Math.pow(1 + mid * mid, 1.5)) / (1.66 * Math.abs(change)), dirt = a > DIRT[0] - 60 && a < DIRT[1];
      const advice = clamp(Math.round(((dirt ? 6.2 : 7.7) * Math.sqrt(radius)) / 5) * 5, 45, 140), b = { a, b: a + len, from, to, dir: Math.sign(change), radius, advice, tight: radius < 100, tilt: dirt ? 0 : -Math.sign(change) * 0.03 };
      from = to; return b;
    });
    this.length = this.metres(GOAL) - 6;
  }
  protected build(i: number): Sector {
    const n = SECTOR + 1, start = i * SECTOR, prev = i ? this.sector(i - 1) : null, mk = () => new Float64Array(n), x = mk(), k = mk(), y = mk(), g = mk(), m = mk();
    x[0] = prev ? prev.x[SECTOR] : 0; m[0] = prev ? prev.m[SECTOR] : 0;
    // The constructor needs lengths before the bend list is stored, so a missing list means a straight road only there.
    const all = this.bendList, bends = all.filter(b => b.b >= start && b.a <= start + SECTOR);
    let heading = 0; for (const b of all) if (b.b < start) heading = b.to;
    for (let j = 0; j < n; j++) {
      const s = start + j; let v = heading;
      for (const b of bends) { if (s < b.a) break; v = s >= b.b ? b.to : lerp(b.from, b.to, ease((s - b.a) / (b.b - b.a))); }
      k[j] = v;
      let q = 0; while (q < HILLS.length - 2 && s > HILLS[q + 1][0]) q++;
      const [ka, ya] = HILLS[q], [kb, yb] = HILLS[q + 1], t = clamp((s - ka) / (kb - ka), 0, 1);
      y[j] = lerp(ya, yb, ease(t)); g[j] = ((yb - ya) * easeRate(t)) / (kb - ka);
      if (j) { x[j] = x[j - 1] + (k[j] + k[j - 1]) / 2; m[j] = m[j - 1] + Math.hypot(1, x[j] - x[j - 1], y[j] - y[j - 1]); }
    }
    return { i, start, bends, x, k, y, g, m, glade: null };
  }

  /** 0 on asphalt, 1 on the dirt track. */
  dirt(s: number) { return step01(DIRT[0] - 12, DIRT[0] + 14, s) * (1 - step01(DIRT[1] - 14, DIRT[1] + 12, s)); }
  /** How broken the asphalt is: worst through the village. */
  wear(s: number) { return clamp(0.35 + 0.65 * step01(1900, 2250, s) * (1 - step01(4620, 5000, s)), 0, 1); }
  /** Fallen leaves on and beside the road. */
  litter(s: number) { return Math.max(0.16, step01(WOOD[0] - 40, WOOD[0] + 60, s) * (1 - 0.6 * step01(WOOD[1], WOOD[1] + 120, s)), 0.6 * step01(1220, 1280, s) * (1 - step01(1700, 1760, s)), 0.45 * step01(110, 180, s) * (1 - step01(960, 1040, s))); }
  field(s: number, side: number): [number, number] {
    let plough = 0, stubble = 0;
    for (const [a, b, sd, p, t] of FIELDS) if (sd === side) { const w = step01(a - 5, a + 5, s) * (1 - step01(b - 5, b + 5, s)); plough = Math.max(plough, p * w); stubble = Math.max(stubble, t * w); }
    return [plough, stubble];
  }
  /** Standing water, 0..1. */
  puddle(s: number, off: number) {
    if (s > SHORE - 8) return 0;
    const d = this.dirt(s), a = this.noise(s * 0.075 + 7, off * 0.42 + 90), b = this.noise(s * 0.31, off * 0.8 + 30), v = a * 0.72 + b * 0.28, rut = Math.exp(-(((Math.abs(off) - 0.85) / 0.45) ** 2));
    return step01(0.7, 0.76, v + 0.07 * d * rut + 0.05 * (this.wear(s) - 0.35)) * (1 - step01(-0.6, 0.1, Math.abs(off) - this.edge(s, off < 0 ? -1 : 1)));
  }
  override edge(s: number, side: number) {
    if (s > SHORE - 30) return lerp(4.1, 5.4, step01(SHORE - 30, SHORE - 4, s));
    const b = this.bendAt(s), t = b ? (s - b.a) / (b.b - b.a) : 0, wide = b && b.tight && side !== b.dir ? 0.6 * ease(clamp(Math.min(t, 1 - t) / 0.35, 0, 1)) : 0;
    return lerp(4.1, 3.5, this.dirt(s)) + wide;
  }
  override clearing() { return 40; }
  override relief(s: number, off: number) {
    const side = off < 0 ? -1 : 1, d = Math.abs(off), over = d - this.edge(s, side), dirt = this.dirt(s), dry = 1 - step01(SHORE - 40, SHORE - 6, s);
    if (s > SHORE - 2 && d < 7) return 0;
    // Asphalt has a crown and a few potholes; the dirt track has two ruts with a grassy ridge between them.
    const wear = this.wear(s), pot = step01(0.76, 0.84, this.noise(s * 0.33 + 11, off * 0.7 + 60)) * wear * (1 - dirt) * (d > 0.35 ? 1 : 0.4);
    let h = 0.03 - 0.016 * d + 0.014 * (this.noise(s * 0.22, off * 0.5) - 0.5) - 0.045 * pot * dry;
    if (dirt > 0) {
      const rut = Math.exp(-(((d - 0.85) / 0.36) ** 2)), n = this.noise(s * 0.6, off * 1.1);
      h = lerp(h, 0.03 - 0.1 * rut * (0.6 + 0.8 * this.noise(s * 0.05, 3)) + 0.055 * (n - 0.5) + 0.035 * (this.noise(s * 0.16, off * 0.4) - 0.5), dirt);
    }
    if (over > -0.4) {
      const village = step01(VILLAGE[0] - 20, VILLAGE[0] + 20, s) * (1 - step01(VILLAGE[1] - 20, VILLAGE[1] + 20, s)), lump = this.noise(s * 0.5 + side * 91, off * 0.7) - 0.5;
      const ditch = (0.5 + 0.35 * this.noise(s * 0.03, side * 13 + 5)) * (1 - 0.8 * village) * (1 - 0.6 * dirt) * dry;
      h -= 0.1 * step01(-0.3, 1.1, over) * dry; h -= ditch * Math.exp(-(((over - 3.1) / 1.25) ** 2));
      h += step01(0.3, 3, over) * lump * 0.16 * dry;
      if (over > 3) h += step01(3, 14, over) * (this.noise(s * 0.045, off * 0.06) - 0.45) * 0.9 * (1 - 0.7 * village) * dry;
      // Long swells of the steppe, and the valley sides near the river.
      if (d > 30) h += step01(30, 380, d) * ((this.noise(s * 0.0042 + 5, off * 0.0042) - 0.5) * 46 + (this.noise(s * 0.013, off * 0.011 + 9) - 0.5) * 9) * (1 - 0.85 * step01(SHORE - 260, SHORE - 30, s));
    }
    return h;
  }
  /** What is drawn: past the shore the ground drops under the river and rises again on the far side. */
  override bed(s: number, off: number) {
    const wave = Math.abs(off) > 9 ? (this.noise(off * 0.016, 7.7) - 0.5) * 70 * step01(9, 90, Math.abs(off)) : 0, q = s + wave;
    const sink = step01(SHORE - 3, SHORE + 16, q) * (1 - step01(SHORE + 640, SHORE + 730, q)), hill = step01(SHORE + 690, SHORE + 1100, s);
    return this.relief(s, off) - 6 * sink + hill * (16 + 24 * this.noise(off * 0.006 + 30, s * 0.002));
  }
  feel(s: number, off: number): Feel {
    const over = Math.abs(off) - this.edge(s, off < 0 ? -1 : 1), dirt = this.dirt(s), soft = step01(-0.1, 0.7, over), wet = this.puddle(s, off), leaves = this.litter(s) * (1 - dirt);
    return {
      mu: lerp(lerp(0.9 - 0.12 * leaves, 0.62, dirt) - 0.14 * wet, 0.5, soft), loose: Math.max(0.3 * dirt, 0.75 * soft), deep: 0.42 * step01(0.9, 4.5, over),
      dust: Math.max(0.3 * dirt, 0.55 * soft, wet),
    };
  }

  override lamp(id: number): Lamp {
    const l = super.lamp(id), s = Math.round((26 + id * 47) * 10) / 10, village = s > VILLAGE[0] && s < VILLAGE[1], pier = s > 6090, side = pier ? (id % 2 ? 1 : -1) : -1;
    return { ...l, s, side, x: this.x(s) + side * (s > SHORE ? 6.1 : this.edge(s, side) + 2.4), warm: true, hidden: !(village || pier) || s > DECK[1] + 3, on: (village && hash(this.seed, id, 90) < 0.62) || (pier && s < DECK[1] + 3), flicker: village && id % 5 === 2, power: pier ? 1 : 0.8 };
  }
  override marker(id: number): Marker[] {
    const s = 12 + id * 24, b = this.bendAt(s), out: Marker[] = []; if (!b || s > SHORE - 40 || this.dirt(s) > 0.5) return out;
    for (const side of [-1, 1]) if (side !== b.dir) out.push({ id: id * 2 + (side > 0 ? 1 : 0), s, side, off: side * (this.edge(s, side) + 0.9), chevron: b.advice <= 80 ? b.dir : 0 });
    return out;
  }

  /** Trees by the road, kinds as in autumn-trees.ts: 0 poplar, 1 round, 2 bare, 3 birch, 4 bush; -1 is an unseen obstacle. */
  override trees(cell: number): Tree[] {
    const out: Tree[] = [], a = cell * 8, b = a + 8; let id = cell * 64 + 6400;
    const put = (s: number, off: number, kind: number) => {
      const r = (q: number) => hash(this.seed, id, 60 + q), size = [[17, 8], [9, 5], [8, 6], [12, 6], [1.5, 1.6]][kind];
      if (Math.abs(off) - this.edge(s, off < 0 ? -1 : 1) < (kind === 4 ? 1.8 : 3) || SOLID.some(k => Math.abs(k[0] - s) < 3.2 && Math.abs(k[1] - off) < 2.4)) { id++; return; }
      out.push({ id: id++, s, off, r: kind === 0 ? 0.24 : kind === 4 ? 0 : 0.17, h: size[0] + size[1] * r(1), rot: r(2) * 6.283, kind, soft: kind === 4 });
    };
    ROWS.forEach(([from, to, side, off, step, kind, gap], q) => {
      for (let i = Math.max(0, Math.ceil((a - from) / step)); from + i * step < Math.min(b, to); i++) { const h = hash(this.seed ^ q, i, 3); if (h < gap) continue; put(from + i * step + (h - 0.5) * 1.2, side * (off + hash(this.seed ^ q, i, 4) * 0.9), h > 0.93 && kind === 0 ? 2 : kind); }
    });
    const wood = a > WOOD[0] && a < WOOD[1];
    for (const side of [-1, 1]) {
      if (wood) for (let j = 0; j < 8; j++) { const q = hash(this.seed, cell * 16 + j + (side > 0 ? 8 : 0), 70), t = (j + q) / 8, h = hash(this.seed, cell * 16 + j + (side > 0 ? 8 : 0), 71); put(a + h * 8, side * (this.edge(a, side) + 3.3 + t * t * 34), q < 0.42 ? 3 : q < 0.72 ? 1 : q < 0.82 ? 2 : q < 0.9 ? 0 : 4); }
      else if (a > 20 && a < SHORE - 90) for (let j = 0; j < 2; j++) { const q = hash(this.seed, cell * 16 + j + (side > 0 ? 8 : 0), 72); if (q < 0.2) put(a + q * 40, side * (6.6 + hash(this.seed, cell, 73 + j) * 16), 4); else if (q > 0.965) put(a + 4, side * (18 + 200 * (q - 0.965)), 1 + (cell & 1)); }
    }
    for (const [s, off, r] of SOLID) if (s >= a && s < b) out.push({ id: id++, s, off, r, h: 0, rot: 0, kind: -1 });
    return out;
  }
  /** Windbreaks and roadside rows as seen from far away. */
  distant(): Tree[] {
    const out: Tree[] = []; let id = 1e6;
    for (const [a, b, side, off] of BELTS) for (let s = a; s < b; s += 9) { const r = hash(this.seed, id, 1); if (r > 0.06) out.push({ id, s: s + r * 5, off: side * (off + 9 * hash(this.seed, id, 2)), r: 0, h: 11 + 8 * hash(this.seed, id, 3), rot: r * 6, kind: r < 0.35 ? 0 : r < 0.75 ? 1 : 2 }); id++; }
    for (let i = 0; i < 260; i++) { const r = hash(this.seed, i, 81), q = hash(this.seed, i, 82); out.push({ id: id++, s: WOOD[0] - 60 + r * (WOOD[1] - WOOD[0] + 160), off: (q < 0.5 ? -1 : 1) * (45 + 150 * ((q * 2) % 1)), r: 0, h: 11 + 7 * q, rot: r * 6, kind: [3, 1, 1, 0][i % 4] }); }
    for (let i = 0; i < 170; i++) { const r = hash(this.seed, i, 83), q = hash(this.seed, i, 84); out.push({ id: id++, s: SHORE + 745 + r * 130, off: (q - 0.5) * 1500, r: 0, h: 9 + 9 * r, rot: r * 6, kind: [0, 1, 1, 3, 2][i % 5] }); }
    return out;
  }
}
