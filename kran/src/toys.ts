import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/**
 * Plush toys of our own design, the kind that fill claw machines: bears, bunnies, ducklings,
 * smiley balls, frogs, cats, piglets, little dinos, avocados. 10–18 cm tall.
 * Each toy is one merged mesh with vertex colours (one draw call) and a few spheres for physics.
 */

export type ToyKind =
  | "bear" | "bunny" | "duck" | "smiley" | "frog" | "cat" | "pig" | "dino" | "avocado"
  | "penguin" | "unicorn" | "octopus" | "panda" | "chick" | "heart" | "shark";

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
  penguin: "Пінгвін",
  unicorn: "Єдиноріг",
  octopus: "Восьминіжка",
  panda: "Панда",
  chick: "Курчатко",
  heart: "Сердечко",
  shark: "Акулка",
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

  sphere(color: number, pos: [number, number, number], r: number, scale: [number, number, number] = [1, 1, 1], rot?: [number, number, number], seg = 20): this {
    return this.add(sphereGeo(seg), color, pos, [r * scale[0], r * scale[1], r * scale[2]], rot);
  }

  /** A pair of shiny black eyes with a white glint. */
  eyes(pos: [number, number, number], dx: number, r: number): this {
    for (const sx of [-1, 1]) {
      this.sphere(BLACK, [pos[0] + sx * dx, pos[1], pos[2]], r, [1, 1.15, 0.6], undefined, 10);
      this.sphere(WHITE, [pos[0] + sx * dx + r * 0.3, pos[1] + r * 0.35, pos[2] + r * 0.45], r * 0.32, [1, 1, 1], undefined, 10);
    }
    return this;
  }

  /** Embroidered smile: a half torus. */
  smile(pos: [number, number, number], w: number, color = BLACK, tilt = 0): this {
    return this.add(new THREE.TorusGeometry(1, 0.16, seg(6), seg(14), Math.PI), color, pos, [w, w, w], [Math.PI + tilt, 0, 0]);
  }

  body(p: [number, number, number], r: number): this {
    this.shapes.push({ p: new THREE.Vector3(p[0] * this.s, p[1] * this.s, p[2] * this.s), r: r * this.s });
    return this;
  }

  build(kind: ToyKind, density = 1): ToySpec {
    // spheres are indexed, extrusions are not: merge them all as plain triangle lists
    const mixed = this.parts.some((p) => !p.index);
    const parts = mixed ? this.parts.map((p) => (p.index ? p.toNonIndexed() : p)) : this.parts;
    for (const p of parts) for (const k of Object.keys(p.attributes)) if (!["position", "normal", "uv", "color"].includes(k)) p.deleteAttribute(k);
    const geo = mergeGeometries(parts, false)!;
    if (mixed) for (const p of parts) p.dispose();
    for (const p of this.parts) p.dispose();
    geo.computeBoundingSphere();
    // plush is light: about 60–150 g
    const mass = 0.09 * density * this.s * this.s * this.s;
    return { kind, name: TOY_NAMES[kind], geo, shapes: this.shapes, mass };
  }
}

/** Mesh density: the playable pile is built finer than the decorative toys. */
let DETAIL = 1;
export function setToyDetail(k: number): void {
  DETAIL = k;
}
const sphereCache = new Map<number, THREE.BufferGeometry>();
function sphereGeo(seg: number): THREE.BufferGeometry {
  const n = Math.max(8, Math.round(seg * DETAIL));
  let g = sphereCache.get(n);
  if (!g) {
    g = new THREE.SphereGeometry(1, n, Math.max(6, Math.round(n * 0.75)));
    sphereCache.set(n, g);
  }
  return g;
}
const seg = (n: number) => Math.max(5, Math.round(n * DETAIL));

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
    b.sphere(belly, [sx * 0.03, 0.08, 0.004], 0.009, [1, 1, 0.5], undefined, 10);
    b.sphere(fur, [sx * 0.045, -0.005, 0.012], 0.016, [0.85, 1.4, 0.85], [0, 0, sx * 0.5]);
    b.sphere(fur, [sx * 0.024, -0.062, 0.026], 0.019, [0.95, 0.8, 1.25]);
    b.sphere(belly, [sx * 0.024, -0.062, 0.05], 0.012, [1, 1, 0.4], undefined, 10);
  }
  b.sphere(belly, [0, 0.033, 0.036], 0.018, [1.15, 0.85, 0.9]);
  b.sphere(BLACK, [0, 0.04, 0.052], 0.0065, [1.3, 0.9, 0.8], undefined, 10);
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
    b.sphere(inner, [sx * 0.022, 0.028, 0.03], 0.008, [1.2, 0.8, 0.5], undefined, 10);
  }
  b.sphere(inner, [0, 0.036, 0.04], 0.006, [1.2, 0.9, 0.8], undefined, 10);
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
    b.sphere(beak, [sx * 0.02, -0.052, 0.035], 0.014, [1, 0.4, 1.5], undefined, 10);
    b.sphere(0xff9aa6, [sx * 0.022, 0.04, 0.05], 0.007, [1, 0.7, 0.4], undefined, 10);
  }
  b.eyes([0, 0.063, 0.052], 0.014, 0.0058);
  b.body([0, -0.01, 0], 0.05).body([0, 0.05, 0.026], 0.034);
  return b.build("duck");
}

function smiley(s: number, col: number): ToySpec {
  const b = new Builder(s);
  b.sphere(col, [0, 0, 0], 0.055, [1, 1, 0.95], undefined, 18);
  b.sphere(BLACK, [-0.019, 0.016, 0.049], 0.008, [0.8, 1.5, 0.5], undefined, 10);
  b.sphere(BLACK, [0.019, 0.016, 0.049], 0.008, [0.8, 1.5, 0.5], undefined, 10);
  b.smile([0, -0.006, 0.05], 0.022, BLACK, -0.35);
  b.sphere(0xff8f8f, [-0.034, -0.008, 0.04], 0.009, [1.2, 0.8, 0.4], undefined, 10);
  b.sphere(0xff8f8f, [0.034, -0.008, 0.04], 0.009, [1.2, 0.8, 0.4], undefined, 10);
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
    b.sphere(BLACK, [sx * 0.026, 0.045, 0.032], 0.0065, [1, 1, 0.5], undefined, 10);
    b.sphere(col, [sx * 0.045, -0.035, 0.03], 0.017, [1.2, 0.5, 1.3]);
    b.sphere(0xff8f8f, [sx * 0.04, 0.005, 0.04], 0.008, [1.2, 0.8, 0.4], undefined, 10);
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
    b.add(new THREE.ConeGeometry(1, 1.6, seg(12)), fur, [sx * 0.027, 0.083, 0], [0.016, 0.016, 0.012], [0, 0, -sx * 0.35]);
    b.add(new THREE.ConeGeometry(1, 1.4, seg(12)), 0xffa8b8, [sx * 0.026, 0.081, 0.006], [0.009, 0.012, 0.004], [0, 0, -sx * 0.35]);
    b.sphere(fur, [sx * 0.025, -0.066, 0.028], 0.017, [0.9, 0.75, 1.3]);
    b.sphere(fur, [sx * 0.04, -0.01, 0.016], 0.013, [0.85, 1.35, 0.85], [0, 0, sx * 0.4]);
    for (const dy of [-0.004, 0.004])
      b.add(new THREE.CylinderGeometry(0.06, 0.06, 1, 6), BLACK, [sx * 0.03, 0.032 + dy, 0.035], [0.012, 0.024, 0.012], [0, 0, Math.PI / 2 + sx * dy * 20]);
  }
  b.sphere(0xff8fa0, [0, 0.034, 0.042], 0.006, [1.3, 0.8, 0.8], undefined, 10);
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
  b.sphere(dark, [-0.007, 0.008, 0.064], 0.0045, [1, 1.4, 0.5], undefined, 10);
  b.sphere(dark, [0.007, 0.008, 0.064], 0.0045, [1, 1.4, 0.5], undefined, 10);
  for (const sx of [-1, 1]) {
    b.add(new THREE.ConeGeometry(1, 1.3, seg(12)), pink, [sx * 0.028, 0.05, 0.01], [0.015, 0.015, 0.009], [0.3, 0, -sx * 0.6]);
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
  b.add(new THREE.ConeGeometry(1, 3, seg(12)), col, [0, -0.045, -0.065], [0.02, 0.02, 0.02], [-1.9, 0, 0]);
  for (let i = 0; i < 4; i++)
    b.add(new THREE.ConeGeometry(1, 1.5, seg(12)), spike, [0, 0.07 - i * 0.03, -0.018 - i * 0.017], [0.008, 0.011, 0.005], [-0.5 - i * 0.35, 0, 0]);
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
  b.sphere(0xff9a9a, [-0.024, 0.02, 0.031], 0.006, [1.2, 0.8, 0.4], undefined, 10);
  b.sphere(0xff9a9a, [0.024, 0.02, 0.031], 0.006, [1.2, 0.8, 0.4], undefined, 10);
  b.body([0, -0.012, 0], 0.044).body([0, 0.03, 0], 0.035);
  return b.build("avocado", 0.85);
}

function penguin(s: number, scarf: number): ToySpec {
  const b = new Builder(s);
  const body = 0x1f2a4a;
  b.sphere(body, [0, -0.012, 0], 0.05, [1, 1.18, 0.95], undefined, 20);
  b.sphere(WHITE, [0, -0.018, 0.022], 0.04, [0.88, 1.08, 0.62], undefined, 18);
  b.sphere(WHITE, [0, 0.036, 0.026], 0.026, [1.2, 0.9, 0.6]);
  b.add(new THREE.ConeGeometry(1, 2, seg(14)), 0xffa21a, [0, 0.03, 0.058], [0.009, 0.009, 0.009], [Math.PI / 2, 0, 0]);
  b.add(new THREE.TorusGeometry(1, 0.35, seg(10), seg(26)), scarf, [0, 0.012, 0], [0.042, 0.042, 0.03], [Math.PI / 2, 0, 0]);
  b.sphere(scarf, [0.024, -0.012, 0.035], 0.01, [0.8, 2, 0.5], [0, 0, 0.3], 8);
  for (const sx of [-1, 1]) {
    b.sphere(body, [sx * 0.05, -0.012, 0], 0.016, [0.45, 1.5, 0.9], [0, 0, sx * 0.35]);
    b.sphere(0xffa21a, [sx * 0.02, -0.068, 0.022], 0.013, [1.1, 0.45, 1.5], undefined, 10);
    b.sphere(0xff8fa8, [sx * 0.026, 0.026, 0.042], 0.007, [1.2, 0.8, 0.4], undefined, 10);
  }
  b.eyes([0, 0.045, 0.043], 0.016, 0.0062);
  b.body([0, -0.018, 0], 0.048).body([0, 0.035, 0.005], 0.036);
  return b.build("penguin");
}

function unicorn(s: number, fur: number): ToySpec {
  const b = new Builder(s);
  const mane = [0xff4f8b, 0xffb21a, 0x5fe06a, 0x3fa9ff, 0xa45cff];
  b.sphere(fur, [0, -0.025, 0], 0.044, [1, 1.05, 0.92], undefined, 18);
  b.sphere(fur, [0, 0.042, 0.006], 0.04, [1, 0.95, 1.05], undefined, 18);
  b.sphere(0xffd6e6, [0, 0.03, 0.038], 0.02, [1.25, 0.85, 0.8]);
  b.add(new THREE.ConeGeometry(1, 3.4, seg(16)), 0xffcf3a, [0, 0.092, 0.012], [0.009, 0.009, 0.009], [0.25, 0, 0]);
  for (let i = 0; i < 5; i++) b.sphere(mane[i], [0, 0.075 - i * 0.017, -0.026 - i * 0.004], 0.012, [1, 1, 1], undefined, 10);
  for (const sx of [-1, 1]) {
    b.add(new THREE.ConeGeometry(1, 1.6, seg(12)), fur, [sx * 0.026, 0.078, 0.0], [0.011, 0.012, 0.008], [0, 0, -sx * 0.3]);
    b.sphere(fur, [sx * 0.024, -0.066, 0.028], 0.017, [0.9, 0.75, 1.3]);
    b.sphere(0xff8fb8, [sx * 0.025, -0.066, 0.05], 0.011, [1, 1, 0.4], undefined, 10);
    b.sphere(fur, [sx * 0.042, -0.008, 0.015], 0.013, [0.85, 1.35, 0.85], [0, 0, sx * 0.4]);
    b.sphere(0xff8fb8, [sx * 0.027, 0.028, 0.035], 0.007, [1.2, 0.8, 0.4], undefined, 10);
  }
  b.sphere(mane[3], [0, -0.04, -0.045], 0.013, [1, 2.2, 1], [0.6, 0, 0], 10);
  b.eyes([0, 0.052, 0.036], 0.016, 0.0064);
  b.body([0, -0.026, 0], 0.044).body([0, 0.042, 0.006], 0.04);
  return b.build("unicorn");
}

function octopus(s: number, col: number): ToySpec {
  const b = new Builder(s);
  const light = shade(col, 1.3);
  b.sphere(col, [0, 0.015, 0], 0.048, [1, 1.05, 1], undefined, 22);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const x = Math.sin(a), z = Math.cos(a);
    b.sphere(col, [x * 0.038, -0.03, z * 0.038], 0.014, [1, 1, 1], undefined, 10);
    b.sphere(col, [x * 0.055, -0.042, z * 0.055], 0.011, [1, 0.8, 1], undefined, 10);
    b.sphere(light, [x * 0.066, -0.044, z * 0.066], 0.008, [1, 0.7, 1], undefined, 10);
  }
  b.eyes([0, 0.025, 0.043], 0.018, 0.0085);
  b.smile([0, 0.006, 0.046], 0.008);
  b.sphere(0xff9fb5, [-0.03, 0.01, 0.038], 0.008, [1.2, 0.8, 0.4], undefined, 10);
  b.sphere(0xff9fb5, [0.03, 0.01, 0.038], 0.008, [1.2, 0.8, 0.4], undefined, 10);
  b.body([0, 0.012, 0], 0.048).body([0, -0.03, 0], 0.045);
  return b.build("octopus", 0.9);
}

function panda(s: number): ToySpec {
  const b = new Builder(s);
  const blk = 0x1c1a1c;
  b.sphere(WHITE, [0, -0.022, 0], 0.047, [1, 1.05, 0.9], undefined, 18);
  b.sphere(WHITE, [0, 0.046, 0.004], 0.042, [1.05, 0.95, 1], undefined, 18);
  for (const sx of [-1, 1]) {
    b.sphere(blk, [sx * 0.031, 0.082, -0.002], 0.015, [1, 1, 0.65]);
    b.sphere(blk, [sx * 0.017, 0.05, 0.034], 0.012, [0.9, 1.25, 0.5], [0, 0, sx * -0.5], 10);
    b.sphere(WHITE, [sx * 0.016, 0.052, 0.04], 0.004, [1, 1, 0.5], undefined, 10);
    b.sphere(blk, [sx * 0.045, -0.005, 0.012], 0.017, [0.85, 1.4, 0.85], [0, 0, sx * 0.5]);
    b.sphere(blk, [sx * 0.024, -0.062, 0.026], 0.02, [0.95, 0.8, 1.25]);
    b.sphere(0xff9fb5, [sx * 0.03, 0.033, 0.034], 0.007, [1.2, 0.8, 0.4], undefined, 10);
  }
  b.sphere(blk, [0, 0.036, 0.044], 0.007, [1.3, 0.9, 0.8], undefined, 10);
  b.smile([0, 0.028, 0.044], 0.005);
  b.add(new THREE.TorusGeometry(1, 0.3, seg(8), seg(22)), 0x4fcf5a, [0, -0.0, 0.0], [0.042, 0.042, 0.03], [Math.PI / 2, 0, 0]);
  b.body([0, -0.022, 0], 0.046).body([0, 0.046, 0.004], 0.041);
  return b.build("panda");
}

function chick(s: number): ToySpec {
  const b = new Builder(s * 0.85);
  const y = 0xffd400;
  b.sphere(y, [0, 0, 0], 0.05, [1, 0.95, 1], undefined, 22);
  b.add(new THREE.ConeGeometry(1, 1.6, seg(14)), 0xff8a00, [0, 0.0, 0.052], [0.011, 0.011, 0.011], [Math.PI / 2, 0, 0]);
  for (const sx of [-1, 1]) {
    b.sphere(shade(y, 0.92), [sx * 0.05, -0.005, 0], 0.016, [0.4, 0.9, 1.2], [0, 0, sx * 0.3]);
    b.sphere(0xff8a00, [sx * 0.018, -0.05, 0.022], 0.012, [1, 0.4, 1.4], undefined, 10);
    b.sphere(0xff7f9a, [sx * 0.03, -0.004, 0.04], 0.008, [1.2, 0.8, 0.4], undefined, 10);
  }
  for (let i = -1; i <= 1; i++) b.sphere(y, [i * 0.007, 0.054, 0], 0.008, [0.6, 1.6, 0.6], [0, 0, i * 0.5], 8);
  b.eyes([0, 0.016, 0.044], 0.018, 0.0065);
  b.body([0, 0, 0], 0.05);
  return b.build("chick", 0.85);
}

function heart(s: number, col: number): ToySpec {
  const b = new Builder(s);
  const sh = new THREE.Shape();
  sh.moveTo(0, -0.045);
  sh.bezierCurveTo(-0.06, -0.005, -0.055, 0.045, -0.026, 0.045);
  sh.bezierCurveTo(-0.01, 0.045, 0, 0.034, 0, 0.026);
  sh.bezierCurveTo(0, 0.034, 0.01, 0.045, 0.026, 0.045);
  sh.bezierCurveTo(0.055, 0.045, 0.06, -0.005, 0, -0.045);
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.02, bevelEnabled: true, bevelThickness: 0.018, bevelSize: 0.012, bevelSegments: seg(4), curveSegments: seg(12) });
  g.translate(0, 0, -0.01);
  b.add(g, col, [0, 0, 0]);
  g.dispose();
  b.eyes([0, 0.012, 0.03], 0.016, 0.0062);
  b.smile([0, -0.004, 0.03], 0.007);
  b.sphere(0xffb3c8, [-0.028, 0.0, 0.027], 0.008, [1.2, 0.8, 0.4], undefined, 10);
  b.sphere(0xffb3c8, [0.028, 0.0, 0.027], 0.008, [1.2, 0.8, 0.4], undefined, 10);
  b.body([-0.022, 0.014, 0], 0.03).body([0.022, 0.014, 0], 0.03).body([0, -0.016, 0], 0.03);
  return b.build("heart", 0.8);
}

function shark(s: number, col: number): ToySpec {
  const b = new Builder(s);
  b.sphere(col, [0, 0, 0], 0.045, [0.95, 0.9, 1.55], undefined, 20);
  b.sphere(WHITE, [0, -0.016, 0.012], 0.036, [0.8, 0.6, 1.4], undefined, 16);
  b.add(new THREE.ConeGeometry(1, 1.6, seg(14)), col, [0, 0.05, -0.008], [0.016, 0.022, 0.007], [-0.35, 0, 0]);
  b.add(new THREE.ConeGeometry(1, 1.4, seg(14)), col, [0, 0.012, -0.08], [0.008, 0.018, 0.016], [-1.2, 0, 0]);
  for (const sx of [-1, 1]) b.sphere(col, [sx * 0.042, -0.018, 0.01], 0.015, [0.4, 0.6, 1.4], [0, 0, sx * 0.6]);
  b.eyes([0, 0.016, 0.058], 0.022, 0.006);
  b.add(new THREE.TorusGeometry(1, 0.16, seg(6), seg(14), Math.PI), 0xb83a4a, [0, -0.004, 0.064], [0.012, 0.012, 0.012], [Math.PI, 0, 0]);
  b.body([0, 0, 0.025], 0.042).body([0, 0, -0.03], 0.038);
  return b.build("shark");
}

const BEAR_FUR = [0xa8582a, 0xf0a030, 0xff6fae, 0x3fa9ff, 0x9a5cff, 0xff4d4d, 0xf3e6d3];
const BUNNY_FUR = [0xffffff, 0xff8fc0, 0xb39bff, 0x6fe0bd, 0xffd94a];
const DUCK = [0xffd200, 0xffe53b];
const SMILEY = [0xffd21f, 0xff3f9a, 0x22b4ff, 0x6fe03a, 0xff7f1a, 0xa45cff];
const FROG = [0x34cc34, 0x00c4a7, 0x9be33a];
const CAT = [[0xff9a2e, 0xfff1df], [0x8b909c, 0xffffff], [0x2a2729, 0xffffff], [0xffffff, 0xff9fbd]] as const;
const DINO = [0x36d14a, 0x2196ff, 0x9a52ff, 0xff7a1f, 0xff4f9a];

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
    case "penguin": return penguin(scale, [0xff3b3b, 0x2f8bff, 0xffc21a][v % 3]);
    case "unicorn": return unicorn(scale, [0xffffff, 0xffd6ec, 0xe4dcff][v % 3]);
    case "octopus": return octopus(scale, [0xff5fa8, 0x9b6bff, 0xff8a3d, 0x2fc6ff][v % 4]);
    case "panda": return panda(scale);
    case "chick": return chick(scale);
    case "heart": return heart(scale, [0xff2d55, 0xff6fb0, 0xc84dff][v % 3]);
    case "shark": return shark(scale, [0x5a8fd6, 0x7a8796, 0xff8fbf][v % 3]);
  }
}

export const ALL_KINDS: ToyKind[] = [
  "bear", "bunny", "duck", "smiley", "frog", "cat", "pig", "dino", "avocado",
  "penguin", "unicorn", "octopus", "panda", "chick", "heart", "shark",
];

let plushMat: THREE.MeshPhysicalMaterial | null = null;
export function plushMaterial(bump: THREE.Texture): THREE.MeshPhysicalMaterial {
  if (!plushMat) {
    plushMat = new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      roughness: 0.82,
      metalness: 0,
      sheen: 0.7,
      sheenRoughness: 0.65,
      sheenColor: new THREE.Color(0x8a8a8a),
      bumpMap: bump,
      bumpScale: 0.45,
    });
  }
  return plushMat;
}
