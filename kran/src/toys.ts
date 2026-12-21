import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/**
 * Plush toys of our own design, the kind that fill claw machines: bears, bunnies, ducklings,
 * smiley balls, frogs, cats, piglets, little dinos, avocados. 10–18 cm tall.
 * Each toy is one merged mesh with vertex colours (one draw call) and a few spheres for physics.
 */

export type ToyKind = "bear" | "bunny" | "duck" | "smiley" | "frog" | "cat" | "pig" | "dino" | "avocado";

export interface ToySpec {
  kind: ToyKind;
  name: string;
  geo: THREE.BufferGeometry;
  /** Collision spheres in toy space. */
  shapes: { p: THREE.Vector3; r: number }[];
  mass: number;
}

export const TOY_NAMES: Record<ToyKind, string> = {
  bear: "Ведмедик",
  bunny: "Зайчик",
  duck: "Каченя",
  smiley: "Смайлик",
  frog: "Жабка",
  cat: "Котик",
  pig: "Порося",
  dino: "Динозаврик",
  avocado: "Авокадо",
};

const BLACK = 0x15110f;
const WHITE = 0xf4f1ea;

class Builder {
  parts: THREE.BufferGeometry[] = [];
  shapes: { p: THREE.Vector3; r: number }[] = [];
  constructor(private s: number) {}

  add(
    geo: THREE.BufferGeometry, color: number, pos: [number, number, number],
    scale: [number, number, number] = [1, 1, 1], rot: [number, number, number] = [0, 0, 0],
  ): this {
    const s = this.s;
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(pos[0] * s, pos[1] * s, pos[2] * s),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2])),
      new THREE.Vector3(scale[0] * s, scale[1] * s, scale[2] * s),
    );
    const g = geo.index ? geo.clone() : geo.clone();
    g.applyMatrix4(m);
    const c = new THREE.Color(color);
    const n = g.attributes.position.count;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      arr[i * 3] = c.r;
      arr[i * 3 + 1] = c.g;
      arr[i * 3 + 2] = c.b;
    }
    g.setAttribute("color", new THREE.BufferAttribute(arr, 3));
    this.parts.push(g);
    return this;
  }

  sphere(color: number, pos: [number, number, number], r: number, scale: [number, number, number] = [1, 1, 1], rot?: [number, number, number], seg = 14): this {
    return this.add(sphereGeo(seg), color, pos, [r * scale[0], r * scale[1], r * scale[2]], rot);
  }

  /** A pair of shiny black eyes with a white glint. */
  eyes(pos: [number, number, number], dx: number, r: number): this {
    for (const sx of [-1, 1]) {
      this.sphere(BLACK, [pos[0] + sx * dx, pos[1], pos[2]], r, [1, 1.15, 0.6], undefined, 8);
      this.sphere(WHITE, [pos[0] + sx * dx + r * 0.3, pos[1] + r * 0.35, pos[2] + r * 0.45], r * 0.32, [1, 1, 1], undefined, 6);
    }
    return this;
  }

  /** Embroidered smile: a half torus. */
  smile(pos: [number, number, number], w: number, color = BLACK, tilt = 0): this {
    return this.add(new THREE.TorusGeometry(1, 0.16, 5, 12, Math.PI), color, pos, [w, w, w], [Math.PI + tilt, 0, 0]);
  }

  body(p: [number, number, number], r: number): this {
    this.shapes.push({ p: new THREE.Vector3(p[0] * this.s, p[1] * this.s, p[2] * this.s), r: r * this.s });
    return this;
  }

  build(kind: ToyKind, density = 1): ToySpec {
    const geo = mergeGeometries(this.parts, false)!;
    for (const p of this.parts) p.dispose();
    geo.computeBoundingSphere();
    // plush is light: about 60–150 g
    const mass = 0.09 * density * this.s * this.s * this.s;
    return { kind, name: TOY_NAMES[kind], geo, shapes: this.shapes, mass };
  }
}

const sphereCache = new Map<number, THREE.BufferGeometry>();
function sphereGeo(seg: number): THREE.BufferGeometry {
  let g = sphereCache.get(seg);
  if (!g) {
    g = new THREE.SphereGeometry(1, seg, Math.max(6, Math.round(seg * 0.75)));
    sphereCache.set(seg, g);
  }
  return g;
}

function shade(c: number, k: number): number {
  const col = new THREE.Color(c);
  col.r = Math.min(1, col.r * k);
  col.g = Math.min(1, col.g * k);
  col.b = Math.min(1, col.b * k);
  return col.getHex();
}

function bear(s: number, fur: number, belly: number): ToySpec {
  const b = new Builder(s);
  b.sphere(fur, [0, -0.02, 0], 0.046, [1, 1.05, 0.88]);
  b.sphere(belly, [0, -0.025, 0.03], 0.03, [1, 1.1, 0.5]);
  b.sphere(fur, [0, 0.045, 0.004], 0.041);
  for (const sx of [-1, 1]) {
    b.sphere(fur, [sx * 0.03, 0.08, -0.002], 0.015, [1, 1, 0.6]);
    b.sphere(belly, [sx * 0.03, 0.08, 0.004], 0.009, [1, 1, 0.5], undefined, 8);
    b.sphere(fur, [sx * 0.045, -0.005, 0.012], 0.016, [0.85, 1.4, 0.85], [0, 0, sx * 0.5]);
    b.sphere(fur, [sx * 0.024, -0.062, 0.026], 0.019, [0.95, 0.8, 1.25]);
    b.sphere(belly, [sx * 0.024, -0.062, 0.05], 0.012, [1, 1, 0.4], undefined, 8);
  }
  b.sphere(belly, [0, 0.033, 0.036], 0.018, [1.15, 0.85, 0.9]);
  b.sphere(BLACK, [0, 0.04, 0.052], 0.0065, [1.3, 0.9, 0.8], undefined, 8);
  b.eyes([0, 0.058, 0.036], 0.016, 0.0062);
  b.smile([0, 0.026, 0.051], 0.006);
  b.body([0, -0.022, 0], 0.045).body([0, 0.045, 0.004], 0.04);
  return b.build("bear");
}

function bunny(s: number, fur: number, inner: number): ToySpec {
  const b = new Builder(s);
  b.sphere(fur, [0, -0.025, 0], 0.044, [1, 1.05, 0.9]);
  b.sphere(fur, [0, 0.04, 0.004], 0.038);
  for (const sx of [-1, 1]) {
    b.sphere(fur, [sx * 0.018, 0.1, -0.004], 0.016, [0.85, 2.8, 0.55], [0, 0, -sx * 0.15]);
    b.sphere(inner, [sx * 0.018, 0.1, 0.002], 0.011, [0.7, 2.3, 0.3], [0, 0, -sx * 0.15], 8);
    b.sphere(fur, [sx * 0.04, -0.01, 0.015], 0.014, [0.85, 1.35, 0.85], [0, 0, sx * 0.4]);
    b.sphere(fur, [sx * 0.024, -0.066, 0.03], 0.018, [0.9, 0.75, 1.35]);
    b.sphere(inner, [sx * 0.022, 0.028, 0.03], 0.008, [1.2, 0.8, 0.5], undefined, 8);
  }
  b.sphere(inner, [0, 0.036, 0.04], 0.006, [1.2, 0.9, 0.8], undefined, 8);
  b.sphere(WHITE, [0, -0.03, -0.045], 0.016);
  b.eyes([0, 0.052, 0.033], 0.015, 0.0058);
  b.smile([0, 0.024, 0.038], 0.005);
  b.body([0, -0.026, 0], 0.044).body([0, 0.04, 0.004], 0.037);
  return b.build("bunny");
}

function duck(s: number, col: number): ToySpec {
  const b = new Builder(s);
  const beak = 0xf08a1c;
  b.sphere(col, [0, -0.01, 0], 0.05, [1.05, 0.88, 1.2]);
  b.sphere(col, [0, 0.05, 0.026], 0.034);
  b.sphere(beak, [0, 0.043, 0.06], 0.017, [1.25, 0.45, 1]);
  b.sphere(col, [0, 0.005, -0.06], 0.016, [1.2, 0.8, 1], [0.6, 0, 0]);
  for (const sx of [-1, 1]) {
    b.sphere(shade(col, 0.88), [sx * 0.05, 0.0, 0.0], 0.02, [0.45, 0.9, 1.4], [0, 0, sx * 0.2]);
    b.sphere(beak, [sx * 0.02, -0.052, 0.035], 0.014, [1, 0.4, 1.5], undefined, 8);
    b.sphere(0xff9aa6, [sx * 0.022, 0.04, 0.05], 0.007, [1, 0.7, 0.4], undefined, 8);
  }
  b.eyes([0, 0.063, 0.052], 0.014, 0.0058);
  b.body([0, -0.01, 0], 0.05).body([0, 0.05, 0.026], 0.034);
  return b.build("duck");
}

function smiley(s: number, col: number): ToySpec {
  const b = new Builder(s);
  b.sphere(col, [0, 0, 0], 0.055, [1, 1, 0.95], undefined, 18);
  b.sphere(BLACK, [-0.019, 0.016, 0.049], 0.008, [0.8, 1.5, 0.5], undefined, 8);
  b.sphere(BLACK, [0.019, 0.016, 0.049], 0.008, [0.8, 1.5, 0.5], undefined, 8);
  b.smile([0, -0.006, 0.05], 0.022, BLACK, -0.35);
  b.sphere(0xff8f8f, [-0.034, -0.008, 0.04], 0.009, [1.2, 0.8, 0.4], undefined, 8);
  b.sphere(0xff8f8f, [0.034, -0.008, 0.04], 0.009, [1.2, 0.8, 0.4], undefined, 8);
  b.body([0, 0, 0], 0.055);
  return b.build("smiley", 0.9);
}

function frog(s: number, col: number): ToySpec {
  const b = new Builder(s);
  const belly = shade(col, 1.35);
  b.sphere(col, [0, 0, 0], 0.05, [1.2, 0.82, 1]);
  b.sphere(belly, [0, -0.008, 0.026], 0.036, [1.15, 0.7, 0.6]);
  for (const sx of [-1, 1]) {
    b.sphere(col, [sx * 0.026, 0.04, 0.012], 0.019);
    b.sphere(WHITE, [sx * 0.026, 0.044, 0.026], 0.012, [1, 1, 0.6], undefined, 10);
    b.sphere(BLACK, [sx * 0.026, 0.045, 0.032], 0.0065, [1, 1, 0.5], undefined, 8);
    b.sphere(col, [sx * 0.045, -0.035, 0.03], 0.017, [1.2, 0.5, 1.3]);
    b.sphere(0xff8f8f, [sx * 0.04, 0.005, 0.04], 0.008, [1.2, 0.8, 0.4], undefined, 8);
  }
  b.smile([0, 0.002, 0.048], 0.02, shade(col, 0.45), -0.2);
  b.body([0, 0, 0], 0.052);
  return b.build("frog");
}

function cat(s: number, fur: number, accent: number): ToySpec {
  const b = new Builder(s);
  b.sphere(fur, [0, -0.025, 0], 0.044, [1, 1.05, 0.9]);
  b.sphere(accent, [0, -0.03, 0.028], 0.026, [1, 1.1, 0.5]);
  b.sphere(fur, [0, 0.043, 0.004], 0.04, [1.08, 0.95, 1]);
  for (const sx of [-1, 1]) {
    b.add(new THREE.ConeGeometry(1, 1.6, 8), fur, [sx * 0.027, 0.083, 0], [0.016, 0.016, 0.012], [0, 0, -sx * 0.35]);
    b.add(new THREE.ConeGeometry(1, 1.4, 6), 0xffa8b8, [sx * 0.026, 0.081, 0.006], [0.009, 0.012, 0.004], [0, 0, -sx * 0.35]);
    b.sphere(fur, [sx * 0.025, -0.066, 0.028], 0.017, [0.9, 0.75, 1.3]);
    b.sphere(fur, [sx * 0.04, -0.01, 0.016], 0.013, [0.85, 1.35, 0.85], [0, 0, sx * 0.4]);
    for (const dy of [-0.004, 0.004])
      b.add(new THREE.CylinderGeometry(0.06, 0.06, 1, 4), BLACK, [sx * 0.03, 0.032 + dy, 0.035], [0.012, 0.024, 0.012], [0, 0, Math.PI / 2 + sx * dy * 20]);
  }
  b.sphere(0xff8fa0, [0, 0.034, 0.042], 0.006, [1.3, 0.8, 0.8], undefined, 8);
  b.eyes([0, 0.052, 0.035], 0.016, 0.0065);
  b.sphere(fur, [0.03, -0.045, -0.04], 0.01, [1, 3.2, 1], [0.7, 0, -0.4]);
  b.body([0, -0.026, 0], 0.044).body([0, 0.043, 0.004], 0.04);
  return b.build("cat");
}

function pig(s: number): ToySpec {
  const b = new Builder(s);
  const pink = 0xf7a9bd;
  const dark = 0xe57f9b;
  b.sphere(pink, [0, -0.01, 0], 0.052, [1.05, 0.95, 1.1]);
  b.sphere(pink, [0, 0.008, 0.052], 0.017, [1.25, 1, 0.7]);
  b.sphere(dark, [-0.007, 0.008, 0.064], 0.0045, [1, 1.4, 0.5], undefined, 6);
  b.sphere(dark, [0.007, 0.008, 0.064], 0.0045, [1, 1.4, 0.5], undefined, 6);
  for (const sx of [-1, 1]) {
    b.add(new THREE.ConeGeometry(1, 1.3, 8), pink, [sx * 0.028, 0.05, 0.01], [0.015, 0.015, 0.009], [0.3, 0, -sx * 0.6]);
    b.sphere(pink, [sx * 0.03, -0.055, 0.03], 0.014, [1, 0.8, 1]);
    b.sphere(pink, [sx * 0.03, -0.055, -0.03], 0.014, [1, 0.8, 1]);
  }
  b.eyes([0, 0.03, 0.045], 0.019, 0.0058);
  b.smile([0, -0.012, 0.053], 0.007, dark);
  b.body([0, -0.01, 0], 0.054);
  return b.build("pig");
}

function dino(s: number, col: number): ToySpec {
  const b = new Builder(s);
  const belly = 0xf6e7a6;
  const spike = shade(col, 0.7);
  b.sphere(col, [0, -0.02, -0.005], 0.045, [1, 1.05, 1.1]);
  b.sphere(belly, [0, -0.025, 0.03], 0.028, [1, 1.2, 0.5]);
  b.sphere(col, [0, 0.042, 0.012], 0.034, [1, 0.95, 1.2]);
  b.add(new THREE.ConeGeometry(1, 3, 8), col, [0, -0.045, -0.065], [0.02, 0.02, 0.02], [-1.9, 0, 0]);
  for (let i = 0; i < 4; i++)
    b.add(new THREE.ConeGeometry(1, 1.5, 5), spike, [0, 0.07 - i * 0.03, -0.018 - i * 0.017], [0.008, 0.011, 0.005], [-0.5 - i * 0.35, 0, 0]);
  for (const sx of [-1, 1]) {
    b.sphere(col, [sx * 0.024, -0.064, 0.02], 0.017, [0.9, 0.75, 1.3]);
    b.sphere(col, [sx * 0.04, -0.005, 0.022], 0.011, [0.8, 1.3, 0.8], [0, 0, sx * 0.5]);
  }
  b.eyes([0, 0.055, 0.044], 0.015, 0.006);
  b.smile([0, 0.03, 0.05], 0.009, BLACK);
  b.body([0, -0.02, -0.005], 0.046).body([0, 0.042, 0.012], 0.034);
  return b.build("dino");
}

function avocado(s: number): ToySpec {
  const b = new Builder(s);
  const skin = 0x3f6b2a;
  const flesh = 0xcfe27d;
  b.sphere(skin, [0, 0, -0.004], 0.05, [0.92, 1.15, 0.7]);
  b.sphere(flesh, [0, 0, 0.012], 0.044, [0.88, 1.1, 0.5]);
  b.sphere(0x8a5a32, [0, -0.018, 0.028], 0.02, [1, 1, 0.75]);
  b.eyes([0, 0.03, 0.033], 0.013, 0.005);
  b.smile([0, 0.016, 0.035], 0.005);
  b.sphere(0xff9a9a, [-0.024, 0.02, 0.031], 0.006, [1.2, 0.8, 0.4], undefined, 8);
  b.sphere(0xff9a9a, [0.024, 0.02, 0.031], 0.006, [1.2, 0.8, 0.4], undefined, 8);
  b.body([0, -0.012, 0], 0.044).body([0, 0.03, 0], 0.035);
  return b.build("avocado", 0.85);
}

const BEAR_FUR = [0x8a5a36, 0xc8955c, 0xf2b6c8, 0x8fc2ea, 0xf3eadb, 0xb69ae0];
const BUNNY_FUR = [0xf6f2ec, 0xf9c9d6, 0xd9d0f2, 0xbfe6d2];
const DUCK = [0xffd83a, 0xffe46b, 0xf8f6ef];
const SMILEY = [0xffd21f, 0xff8fc3, 0x7fd6ff, 0xa6ef6a, 0xffa54a];
const FROG = [0x6dc24a, 0x8bd86a, 0x4fb3a0];
const CAT = [[0xf2a45a, 0xfff1df], [0x8b8f98, 0xf1f1f1], [0x2d2a2c, 0xf6f0e6], [0xf6f0e6, 0xf6c0cc]] as const;
const DINO = [0x6fcf5a, 0x58b4e8, 0xb38be0, 0xff9b5f];

/** Every toy is built once per (kind, look); the pile reuses geometries. */
export function makeToy(kind: ToyKind, variant: number, scale: number): ToySpec {
  const v = Math.abs(variant | 0);
  switch (kind) {
    case "bear": {
      const f = BEAR_FUR[v % BEAR_FUR.length];
      return bear(scale, f, f === 0xf3eadb ? 0xf7c9a8 : shade(f, 1.45));
    }
    case "bunny": {
      const f = BUNNY_FUR[v % BUNNY_FUR.length];
      return bunny(scale, f, 0xff9fb6);
    }
    case "duck": return duck(scale, DUCK[v % DUCK.length]);
    case "smiley": return smiley(scale, SMILEY[v % SMILEY.length]);
    case "frog": return frog(scale, FROG[v % FROG.length]);
    case "cat": {
      const c = CAT[v % CAT.length];
      return cat(scale, c[0], c[1]);
    }
    case "pig": return pig(scale);
    case "dino": return dino(scale, DINO[v % DINO.length]);
    case "avocado": return avocado(scale);
  }
}

export const ALL_KINDS: ToyKind[] = ["bear", "bunny", "duck", "smiley", "frog", "cat", "pig", "dino", "avocado"];

let plushMat: THREE.MeshPhysicalMaterial | null = null;
export function plushMaterial(bump: THREE.Texture): THREE.MeshPhysicalMaterial {
  if (!plushMat) {
    plushMat = new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      roughness: 0.92,
      metalness: 0,
      sheen: 1,
      sheenRoughness: 0.55,
      sheenColor: new THREE.Color(0xffffff),
      bumpMap: bump,
      bumpScale: 0.6,
    });
  }
  return plushMat;
}
