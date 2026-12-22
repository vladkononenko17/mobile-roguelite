// Geometry helpers for the cabin. All parts share one material: per-vertex attributes
// carry colour, roughness and grain, so the whole interior is a couple of draw calls.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/** r, g, b, roughness, grain size (tiles per metre), grain depth, specular,
 *  kind: 0 leather, 1 wood, 2 cloth, 3 moulded plastic, 4 brushed metal, 5 print, 6 grille */
export type Look = [number, number, number, number, number, number, number, number];
export const LOOKS = {
  vinyl: [0.036, 0.037, 0.039, 0.56, 13, 0.55, 0.045, 0],
  soft: [0.026, 0.027, 0.029, 0.6, 15, 0.6, 0.04, 0],
  leather: [0.024, 0.024, 0.025, 0.42, 17, 0.5, 0.05, 0],
  plastic: [0.021, 0.0215, 0.023, 0.4, 16, 0.3, 0.05, 3],
  gloss: [0.007, 0.007, 0.008, 0.1, 1, 0, 0.06, 3],
  rubber: [0.009, 0.009, 0.01, 0.75, 16, 0.2, 0.03, 3],
  gap: [0.002, 0.002, 0.002, 0.95, 1, 0, 0.004, 3],
  chrome: [0.035, 0.036, 0.038, 0.12, 1, 0, 0.72, 3],
  satin: [0.1, 0.103, 0.107, 0.32, 9, 0.22, 0.4, 4],
  wood: [0.085, 0.036, 0.016, 0.12, 1, 0, 0.07, 1],
  cloth: [0.052, 0.052, 0.054, 0.95, 12, 0.5, 0.01, 2],
  mat: [0.018, 0.018, 0.019, 0.95, 20, 0.8, 0.01, 2],
  belt: [0.02, 0.02, 0.021, 0.7, 30, 0.6, 0.03, 2],
  thread: [0.16, 0.16, 0.165, 0.8, 1, 0, 0.02, 3],
  felt: [0.16, 0.15, 0.14, 0.95, 14, 0.7, 0.01, 2],
  red: [0.25, 0.01, 0.008, 0.25, 1, 0, 0.06, 3],
  print: [0.03, 0.03, 0.031, 0.45, 1, 0, 0.05, 5],
  grille: [0.03, 0.03, 0.032, 0.5, 1, 0, 0.05, 6],
} satisfies Record<string, Look>;
export type LookName = keyof typeof LOOKS;

/** Parts that take the colour of the trim instead of their own (see uTrim, uRoof in cabin.ts). */
export type Tint = "trim" | "roof" | ((y: number, x: number) => boolean);
export function dress(q: THREE.BufferGeometry, look: LookName, tint?: Tint): THREE.BufferGeometry {
  const pos = q.getAttribute("position"), n = pos.count, L = LOOKS[look];
  const a = new Float32Array(n * 4), b = new Float32Array(n * 4), t = new Float32Array(n);
  for (let i = 0; i < n; i++) { a.set(L.slice(0, 4), i * 4); b.set(L.slice(4), i * 4); t[i] = !tint ? 0 : tint === "trim" ? 1 : tint === "roof" ? 2 : tint(pos.getY(i), pos.getX(i)) ? 1 : 0; }
  q.setAttribute("aLook", new THREE.BufferAttribute(a, 4)); q.setAttribute("aGrain", new THREE.BufferAttribute(b, 4)); q.setAttribute("aTint", new THREE.BufferAttribute(t, 1));
  if (!q.getAttribute("uv")) q.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  if (!q.index) q.setIndex(Array.from({ length: n }, (_, i) => i));
  for (const k of Object.keys(q.attributes)) if (!["position", "normal", "uv", "aLook", "aGrain", "aTint"].includes(k)) q.deleteAttribute(k);
  return q;
}

export type P3 = [number, number, number];

/** Skin through a row of equally long polylines; normals point to the side that faces `towards`. */
export function loft(rows: P3[][], towards?: P3, closed = false): THREE.BufferGeometry {
  const m = rows[0].length, p: number[] = [], uv: number[] = [], ix: number[] = [];
  rows.forEach((r, j) => r.forEach((v, i) => { p.push(...v); uv.push(i / (m - 1), j / (rows.length - 1)); }));
  const cols = closed ? m : m - 1;
  for (let j = 0; j + 1 < rows.length; j++) for (let i = 0; i < cols; i++) {
    const a = j * m + i, b = j * m + ((i + 1) % m), c = a + m, d = b + m; ix.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix);
  g.computeVertexNormals();
  if (towards) {
    let vote = 0; const n = g.getAttribute("normal");
    for (let i = 0; i < n.count; i++) vote += n.getX(i) * (towards[0] - p[i * 3]) + n.getY(i) * (towards[1] - p[i * 3 + 1]) + n.getZ(i) * (towards[2] - p[i * 3 + 2]);
    if (vote < 0) { for (let i = 0; i < ix.length; i += 3) [ix[i], ix[i + 1]] = [ix[i + 1], ix[i]]; g.setIndex(ix); g.computeVertexNormals(); }
  }
  return g;
}

/** Smooth curve through control points, resampled. */
export function smooth(pts: P3[], n: number): P3[] {
  return new THREE.CatmullRomCurve3(pts.map(v => new THREE.Vector3(...v)), false, "centripetal").getPoints(n).map(v => [v.x, v.y, v.z]);
}
export function tube(pts: P3[], r: number, seg = 24, sides = 8, closed = false) {
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(v => new THREE.Vector3(...v)), closed, "centripetal"), seg, r, sides, closed);
}
/** Box with rounded front edges. */
export function slab(w: number, h: number, d: number, r = 0.006, seg = 2) {
  r = Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4);
  const s = new THREE.Shape(), x = w / 2, y = h / 2;
  s.moveTo(-x + r, -y); s.lineTo(x - r, -y); s.quadraticCurveTo(x, -y, x, -y + r); s.lineTo(x, y - r); s.quadraticCurveTo(x, y, x - r, y);
  s.lineTo(-x + r, y); s.quadraticCurveTo(-x, y, -x, y - r); s.lineTo(-x, -y + r); s.quadraticCurveTo(-x, -y, -x + r, -y);
  const b = Math.min(r * 0.5, d * 0.35);
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(1e-4, d - 2 * b), bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelOffset: -b, bevelSegments: seg, curveSegments: 5 });
  g.translate(0, 0, -(d - 2 * b) / 2); return g;
}
export function place(g: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) {
  g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, "YXZ")), new THREE.Vector3(1, 1, 1)));
  return g;
}
/** Layers of the helper meshes: contact shadows, and the mask that keeps the road from being drawn behind the cabin. */
export const AO_LAYER = 1, MASK_LAYER = 3;
/** Collects dressed parts and merges them into one geometry. */
export class Kit {
  private parts: { g: THREE.BufferGeometry; look: LookName }[] = [];
  add(g: THREE.BufferGeometry, look: LookName, m?: THREE.Matrix4, tint?: Tint) { const q = dress(g, look, tint); if (m) q.applyMatrix4(m); this.parts.push({ g: q, look }); return this; }
  /** `eye`: triangles are stored nearest first, so what they hide is rejected before it is shaded. */
  mesh(mat: THREE.Material, prints?: THREE.Material, eye?: THREE.Vector3) {
    const group = new THREE.Group(), body = this.parts.filter(p => p.look !== "print"), flat = this.parts.filter(p => p.look === "print"), g = mergeGeometries(body.map(p => p.g))!, ix = g.index!.array, pos = g.getAttribute("position");
    const part = new Uint8Array(ix.length / 3); let at = 0;                                              // 2: large enough to mask the road, 1: matters for contact shadows
    for (const p of body) { p.g.computeBoundingSphere(); const n = p.g.index!.count / 3, r = p.g.boundingSphere!.radius; part.fill(p.look === "gap" || p.look === "thread" || r < 0.006 ? 0 : r > 0.12 ? 2 : 1, at, at + n); at += n; }
    let order = Uint32Array.from({ length: part.length }, (_, i) => i);
    if (eye) { const d = new Float32Array(part.length); for (let i = 0; i < d.length; i++) { const a = ix[i * 3], b = ix[i * 3 + 1], c = ix[i * 3 + 2]; d[i] = (pos.getX(a) + pos.getX(b) + pos.getX(c) - 3 * eye.x) ** 2 + (pos.getY(a) + pos.getY(b) + pos.getY(c) - 3 * eye.y) ** 2 + (pos.getZ(a) + pos.getZ(b) + pos.getZ(c) - 3 * eye.z) ** 2; } order = order.sort((a, b) => d[a] - d[b]); }
    const pick = (least: number) => { const out: number[] = []; for (const t of order) if (part[t] >= least) out.push(ix[t * 3], ix[t * 3 + 1], ix[t * 3 + 2]); return new THREE.Uint32BufferAttribute(out, 1); };
    const make = (index: THREE.BufferAttribute, m: THREE.Material, layer: number) => { const q = new THREE.BufferGeometry(); for (const k of Object.keys(g.attributes)) q.setAttribute(k, g.getAttribute(k)); q.setIndex(index); const o = new THREE.Mesh(q, m); o.frustumCulled = false; o.layers.set(layer); group.add(o); };
    make(pick(0), mat, 0); make(pick(1), mat, AO_LAYER); make(pick(2), mat, MASK_LAYER);
    if (flat.length) { const o = new THREE.Mesh(mergeGeometries(flat.map(p => p.g))!, prints ?? mat); o.frustumCulled = false; o.renderOrder = 1; group.add(o); }
    return group;
  }
}
