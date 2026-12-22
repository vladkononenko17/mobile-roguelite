// The small things that make a cabin believable: stitching, seams, switches, grilles, pedals, belts.
import * as THREE from "three";
import { Kit, loft, place, slab, smooth, tube, type LookName, type P3 } from "./shape.ts";
import { glowMaterial } from "./gauges.ts";
import { print, type PrintName } from "./surface.ts";

const V = (p: P3) => new THREE.Vector3(...p);
/** Thread along a path: one little capsule per stitch, lying on the surface. */
export function stitches(k: Kit, pts: P3[], pitch = 0.0068, look: LookName = "thread", closed = false, m?: THREE.Matrix4) {
  const c = new THREE.CatmullRomCurve3(pts.map(V), closed, "centripetal"), n = Math.max(2, Math.round(c.getLength() / pitch)), z = new THREE.Vector3(0, 0, 1);
  for (let i = 0; i < n; i++) { const a = c.getPointAt((i + 0.16) / n), b = c.getPointAt((i + 0.8) / n), d = b.clone().sub(a), g = new THREE.CylinderGeometry(0.0007, 0.0007, d.length(), 3, 1, true).rotateX(1.5708); g.applyMatrix4(new THREE.Matrix4().compose(a.add(b).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(z, d.normalize()), new THREE.Vector3(1, 1, 1))); k.add(g, look, m); }
}
/** A shallow groove where two panels meet. */
const seam = (k: Kit, pts: P3[], r = 0.0011, closed = false, m?: THREE.Matrix4) => k.add(tube(pts, r, Math.max(16, pts.length * 7), 5, closed), "gap", m);
const ring = (w: number, h: number, r: number, z = 0): P3[] => { const out: P3[] = []; for (const [sx, sy, a] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]]) for (let i = 0; i <= 3; i++) { const t = ((a + i / 3) * Math.PI) / 2; out.push([sx * (w / 2 - r) + Math.cos(t) * r, sy * (h / 2 - r) + Math.sin(t) * r, z]); } return out; };

/** Lit icons for a row of buttons, drawn the way they glow at night. */
export function icons(list: string[], w: number, h: number, gain = 0.75, color = "#ff8126"): THREE.Mesh {
  const H = 96, W = Math.round((H * w) / h), c = document.createElement("canvas"); c.width = W; c.height = H; const g = c.getContext("2d")!; g.fillStyle = "#020202"; g.fillRect(0, 0, W, H); g.lineWidth = 5; g.lineCap = g.lineJoin = "round"; g.textAlign = "center"; g.textBaseline = "middle";
  list.forEach((name, i) => {
    g.save(); g.translate((W * (i + 0.5)) / list.length, H / 2); g.strokeStyle = g.fillStyle = name.startsWith("!") ? "#ff2a18" : color; const n = name.replace("!", ""), L = (...p: number[]) => { g.beginPath(); for (let j = 0; j < p.length; j += 2) if (j) g.lineTo(p[j], p[j + 1]); else g.moveTo(p[0], p[1]); g.stroke(); };
    if (n === "window") { g.strokeRect(-20, -14, 40, 30); L(-20, 2, 20, 2); L(0, -26, -8, -20); L(0, -26, 8, -20); }
    else if (n === "lock") { g.strokeRect(-14, -2, 28, 22); g.beginPath(); g.arc(0, -4, 10, Math.PI, 0); g.stroke(); }
    else if (n === "beam") { g.beginPath(); g.arc(2, 0, 16, -1.57, 1.57); g.closePath(); g.stroke(); for (const y of [-12, 0, 12]) L(-24, y + 4, -8, y); }
    else if (n === "fog") { g.beginPath(); g.arc(2, 0, 16, -1.57, 1.57); g.closePath(); g.stroke(); for (const y of [-12, 0, 12]) L(-26, y, -8, y); L(-18, -18, -14, -6, -20, 6, -16, 18); }
    else if (n === "seat") { L(-8, -24, -4, 10, 16, 10); L(-14, 22, 18, 22); for (const x of [2, 12]) L(x, -18, x + 4, -10, x, -2); }
    else if (n === "slip") { g.beginPath(); g.arc(0, -8, 11, 0, 7); g.stroke(); L(-18, 22, -8, 10, -16, 0); L(6, 22, 16, 10, 8, 0); }
    else if (n === "park") { L(-10, 20, -10, -18, 4, -18, 10, -10, 4, -2, -10, -2); for (const r of [14, 22]) { g.beginPath(); g.arc(14, 10, r - 6, -0.7, 0.7); g.stroke(); } }
    else if (n === "roof") { g.strokeRect(-24, -10, 48, 20); L(-6, -10, -6, 10); }
    else if (n === "lamp") { g.beginPath(); g.arc(0, -4, 12, 0, 7); g.stroke(); for (let a = 0; a < 5; a++) L(Math.cos(a * 0.8) * 18, 4 + Math.sin(a * 0.8) * 18, Math.cos(a * 0.8) * 25, 4 + Math.sin(a * 0.8) * 25); }
    else { g.font = '600 40px "Barlow Condensed", Arial'; g.fillText(n, 0, 2); }
    g.restore();
  });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return new THREE.Mesh(new THREE.PlaneGeometry(w, h), glowMaterial(t, gain));
}

export function fitTrim(k: Kit, scene: THREE.Scene, stack: THREE.Matrix4, lit: THREE.Group, binnacle: { x: number; y: number; z: number }, skin: Record<"dash" | "console" | "left" | "right", THREE.BufferGeometry>, rails: P3[][]) {
  // Seams and stitches are drawn roughly and then dropped onto the panel they belong to.
  const side = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), panels = { dash: new THREE.Mesh(skin.dash, side), console: new THREE.Mesh(skin.console, side), left: new THREE.Mesh(skin.left, side), right: new THREE.Mesh(skin.right, side) }, ray = new THREE.Raycaster();
  const drape = (on: keyof typeof panels, pts: P3[], dir: P3, lift = 0.0004, closed = false, dense = 5): P3[] => {
    const c = new THREE.CatmullRomCurve3(pts.map(V), closed, "centripetal"), n = pts.length * dense, d = V(dir).normalize();
    return Array.from({ length: closed ? n : n + 1 }, (_, i): P3 => { const p = c.getPoint(i / n); ray.set(p.clone().addScaledVector(d, -0.12), d); const h = ray.intersectObject(panels[on])[0]; const q = h ? h.point.addScaledVector(d, -lift) : p; return [q.x, q.y, q.z]; });
  };
  /** A frame standing on a panel: +z leaves the surface, +y runs along `along`. */
  const mount = (on: keyof typeof panels, from: P3, dir: P3, along: P3, lift = 0): THREE.Matrix4 => {
    const d = V(dir).normalize(); ray.set(V(from), d); const h = ray.intersectObject(panels[on])[0], at = h ? h.point : V(from), n = h ? h.face!.normal.clone() : d.clone().negate(); if (n.dot(d) > 0) n.negate();
    const y = V(along).addScaledVector(n, -V(along).dot(n)).normalize(), x = new THREE.Vector3().crossVectors(y, n); return new THREE.Matrix4().makeBasis(x, y, n).setPosition(at.addScaledVector(n, lift));
  };
  const DOWN: P3 = [0, -1, 0], FWD: P3 = [0, 0, -1], top = (x: number, z: number) => drape("console", [[x, 0.8, z], [x, 0.8, z - 0.001]], DOWN, 0, false, 1)[0][1];
  const glow = (m: THREE.Mesh, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => { m.position.set(x, y, z); m.rotation.set(rx, ry, rz, "YXZ"); scene.add(m); };
  const label = (n: PrintName, w: number, h: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => k.add(place(print(n, w, h), x, y, z, rx, ry, rz), "print");
  const bow = (x: number) => 0.05 * (x / 0.76) ** 2;

  // --- top of the dash ---
  for (let i = 0; i < 74; i++) { const x = -0.61 + (1.22 * i) / 73; k.add(place(new THREE.BoxGeometry(0.0032, 0.006, 0.03), x, 1.0855, -0.957 + bow(x)), "plastic"); }           // defroster slats
  k.add(new THREE.SphereGeometry(0.012, 18, 8, 0, 6.2832, 0, 1.4).translate(0, 1.0795, -0.905), "gloss"); k.add(new THREE.TorusGeometry(0.013, 0.0016, 6, 24).rotateX(1.5708).translate(0, 1.0825, -0.905), "plastic");
  for (const s of [-1, 1]) { k.add(place(slab(0.13, 0.062, 0.004, 0.02), s * 0.6, 1.0845, -0.865 + bow(0.6), -1.52, s * 0.12), "grille"); seam(k, drape("dash", ring(0.142, 0.074, 0.024).map(([x, y]): P3 => [s * 0.6 + x, 1.09, -0.865 + bow(0.6) - y]), DOWN, 0.0004, true, 3), 0.0011, true); }
  // Stitched seam along the front edge, both sides of the binnacle, and the passenger airbag lid.
  const edge = (x: number, dz: number): P3 => { const b = x > 0.16 ? 0.022 * Math.sin(Math.min(1, (x - 0.16) / 0.55) * Math.PI) : 0; return [x, 1.0808 - dz * 0.05, -0.752 + bow(x) * 0.85 + b * 0.8 - dz]; };
  const span = (a: number, b: number, n: number, dz: number) => Array.from({ length: n }, (_, i) => edge(a + ((b - a) * i) / (n - 1), dz));
  for (const dz of [0.0045, -0.0045]) stitches(k, drape("dash", span(0.17, 0.72, 14, dz), DOWN, 0.0006, false, 3)); seam(k, drape("dash", span(0.17, 0.72, 14, 0), DOWN, 0, false, 3), 0.0011);
  seam(k, drape("dash", [[0.25, 1.09, -0.785], [0.25, 1.09, -0.86], [0.265, 1.09, -0.885], [0.3, 1.09, -0.895], [0.5, 1.09, -0.89], [0.51, 1.09, -0.88], [0.515, 1.09, -0.86], [0.515, 1.09, -0.775]], DOWN, 0), 0.0011);
  label("airbag", 0.05, 0.0125, 0.55, 1.018, -0.6615, -0.12);
  // Glovebox: outline, latch, lock.
  seam(k, drape("dash", ring(0.47, 0.135, 0.02).map(([x, y]): P3 => [0.45 + x, 0.865 + y, -0.64]), FWD, 0, true), 0.0016, true);
  k.add(place(slab(0.075, 0.02, 0.012, 0.006), 0.45, 0.905, -0.628, -0.15), "plastic"); k.add(place(slab(0.066, 0.01, 0.006, 0.004), 0.45, 0.906, -0.622, -0.15), "satin");

  // --- binnacle: stitched rim, trip button, side walls ---
  const B = binnacle; stitches(k, Array.from({ length: 25 }, (_, i): P3 => { const u = -0.93 + (1.86 * i) / 24; return [B.x + u * 0.232, 1.098 + 0.056 * (1 - Math.abs(u) ** 3.2) + 0.0006, -0.688 - Math.abs(u) ** 4 * 0.05]; }));
  k.add(place(new THREE.CylinderGeometry(0.0028, 0.0028, 0.02, 10).rotateX(1.5708), B.x + 0.108, B.y - 0.056, B.z + 0.012), "plastic");

  // --- light switch and its icons, left of the wheel ---
  const L = new THREE.Matrix4().compose(new THREE.Vector3(-0.655, 0.925, -0.668), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.12, 0.25, 0)), new THREE.Vector3(1, 1, 1));
  k.add(slab(0.115, 0.072, 0.014, 0.012, 3), "plastic", L); k.add(new THREE.CylinderGeometry(0.0225, 0.0225, 0.005, 40).rotateX(1.5708).translate(-0.022, 0, 0.0095), "gloss", L); k.add(new THREE.TorusGeometry(0.0228, 0.0011, 6, 44).translate(-0.022, 0, 0.0115), "chrome", L);
  k.add(new THREE.CylinderGeometry(0.0135, 0.0155, 0.017, 28).rotateX(1.5708).translate(-0.022, 0, 0.02), "leather", L); k.add(slab(0.0045, 0.028, 0.012, 0.002).translate(-0.022, 0, 0.03), "satin", L);
  for (let i = 0; i < 2; i++) k.add(slab(0.03, 0.02, 0.008, 0.004).translate(0.028, 0.013 - i * 0.026, 0.0095), "gloss", L);
  const sw = icons(["fog", "beam"], 0.026, 0.013); sw.applyMatrix4(new THREE.Matrix4().makeTranslation(0.028, 0.013, 0.0142).premultiply(L)); scene.add(sw);
  k.add(new THREE.CylinderGeometry(0.0125, 0.0125, 0.006, 26).rotateZ(1.5708).translate(0.028, -0.013, 0.012), "rubber", L);

  // --- centre stack ---
  const on = (g: THREE.BufferGeometry, look: LookName, x: number, y: number, z: number, rx = 0) => k.add(place(g, x, y, z, rx), look, stack);
  seam(k, ring(0.265, 0.338, 0.014).map(([x, y]): P3 => [x, y - 0.045, 0.0165]), 0.0012, true, stack);
  k.add(tube(ring(0.18, 0.078, 0.006).map(([x, y]): P3 => [x - 0.004, y + 0.008, 0.0272]), 0.0014, 60, 8, true), "satin", stack);
  on(new THREE.BoxGeometry(0.128, 0.0034, 0.003), "gap", -0.004, 0.0505, 0.0262);                                                                                // disc slot
  for (const s of [-1, 1]) {
    on(new THREE.TorusGeometry(0.0174, 0.0014, 8, 44), "chrome", s * 0.0965, -0.083, 0.0265); on(new THREE.TorusGeometry(0.0152, 0.0008, 6, 40), "satin", s * 0.0965, -0.083, 0.0422);
    for (let i = 0; i < 28; i++) { const a = (i / 28) * 6.2832; k.add(new THREE.BoxGeometry(0.0011, 0.0011, 0.014).translate(s * 0.0965 + Math.cos(a) * 0.0162, -0.083 + Math.sin(a) * 0.0162, 0.033), "rubber", stack); }
    on(new THREE.CylinderGeometry(0.0085, 0.0085, 0.0035, 22).rotateZ(1.5708), "rubber", s * 0.128, 0.09, 0.027);                                                // vent thumb wheels
    k.add(tube(ring(0.126, 0.056, 0.011).map(([x, y]): P3 => [x + s * 0.065, y + 0.09, 0.0245]), 0.0013, 50, 8, true), "satin", stack);
  }
  for (let i = 0; i < 24; i++) { const a = (i / 24) * 6.2832; k.add(new THREE.BoxGeometry(0.0009, 0.0009, 0.013).translate(0.111 + Math.cos(a) * 0.0112, -0.023 + Math.sin(a) * 0.0112, 0.033), "rubber", stack); }
  [["FM", "AM", "CD", "<<", ">>"], ["MODE", "TONE", "SEL", "BC"]].forEach((col, c) => col.forEach((t, i) => { const m = icons([t], 0.0185, 0.0095, 0.75); m.position.set(c ? 0.111 : -0.107, 0.038 - i * 0.0152, 0.0306); lit.add(m); }));
  on(slab(0.25, 0.05, 0.012, 0.007), "wood", 0, -0.18, 0.02); on(slab(0.05, 0.006, 0.008, 0.002), "satin", 0, -0.166, 0.028);                                    // ashtray lid

  for (const rail of rails) { const up = rail.slice(1).map(([x, y, z]): P3 => [x, y + 0.0126, z]); stitches(k, up, 0.0085); }

  // --- console: buttons by the lever, gate plate, cup holders, armrest ---
  const bar = mount("console", [0.02, 1, -0.553], DOWN, [0, 0, -1]); k.add(slab(0.134, 0.034, 0.008, 0.008), "gloss", bar);
  for (let i = 0; i < 5; i++) k.add(slab(0.0225, 0.025, 0.008, 0.003).translate((i - 2) * 0.0245, 0, 0.0045), "plastic", bar);
  const row = icons(["seat", "slip", "park", "!P", "seat"], 0.118, 0.0115, 0.7); row.applyMatrix4(new THREE.Matrix4().makeTranslation(0, 0, 0.0088).premultiply(bar)); scene.add(row);
  const pa = top(0.02, -0.515), pb = top(0.02, -0.285), py = Math.max((pa + pb) / 2, top(0.02, -0.4), ...[-0.46, -0.34].map(z => top(0.02, z))) + 0.0035, tilt = -Math.PI / 2 + Math.atan((pa - pb) / 0.23), plate = new THREE.Matrix4().makeRotationX(tilt).setPosition(0.02, py, -0.4);
  k.add(slab(0.128, 0.232, 0.014, 0.02), "wood", plate);
  k.add(tube(ring(0.13, 0.234, 0.021, 0.0062), 0.0016, 70, 6, true), "satin", plate); k.add(print("gate", 0.036, 0.036).translate(0.038, -0.085, 0.0076), "print", plate);
  for (let i = 0; i < 6; i++) k.add(new THREE.TorusGeometry(0.052 - i * 0.0075, 0.0052, 8, 30).rotateX(1.5708).translate(0.02, py + 0.006 + i * 0.008, -0.4), "soft");                           // gaiter folds
  for (const x of [-0.035, 0.07]) { const cup = mount("console", [x, 1, -0.2], DOWN, [0, 0, -1], 0.0042); k.add(new THREE.CircleGeometry(0.037, 36), "gap", cup); k.add(new THREE.RingGeometry(0.029, 0.0372, 36).translate(0, 0, 0.0003), "rubber", cup); k.add(new THREE.TorusGeometry(0.0378, 0.0028, 8, 44), "satin", cup); }
  k.add(place(slab(0.17, 0.3, 0.07, 0.03, 3), 0.03, 0.81, 0.18, -1.5), "leather", undefined, "trim"); stitches(k, ring(0.15, 0.28, 0.03).map(([x, y]): P3 => [0.03 + x, 0.847 - y * 0.07, 0.18 - y]), 0.0075, "thread", true);

  // --- doors ---
  for (const s of [-1, 1]) {
    const m = (p: P3[]): P3[] => p.map(([x, y, z]) => [x * s, y, z]), ry = -s * 1.5708;
    const sp = mount(s < 0 ? "left" : "right", [s * 0.4, 0.665, -0.52], [s, 0, 0], [0, 1, 0], 0.007); k.add(slab(0.128, 0.128, 0.008, 0.063, 2), "grille", sp); k.add(new THREE.TorusGeometry(0.065, 0.0034, 8, 48), "plastic", sp);
    stitches(k, drape(s < 0 ? "left" : "right", m(Array.from({ length: 16 }, (_, i): P3 => [0.69, 1.046, -0.92 + i * 0.12])), [s, 0, 0], 0.0006, false, 2));                                                                                      // top roll
    k.add(tube(m([[0.6885, 0.975, -0.62], [0.6885, 0.975, 0.38]]), 0.0016, 4, 6), "chrome"); k.add(tube(m([[0.6885, 0.935, -0.62], [0.6885, 0.935, 0.38]]), 0.0016, 4, 6), "chrome");
    stitches(k, drape(s < 0 ? "left" : "right", m([[0.64, 0.9, -0.36], [0.636, 0.9, -0.1], [0.64, 0.9, 0.3]]), DOWN, 0.0006));
    k.add(tube(m([[0.72, 0.53, -0.82], [0.672, 0.545, -0.74], [0.652, 0.55, -0.45], [0.652, 0.55, 0.1], [0.672, 0.545, 0.34], [0.72, 0.53, 0.42]]), 0.012, 34, 8), "vinyl", undefined, "trim"); seam(k, drape(s < 0 ? "left" : "right", m([[0.68, 0.915, -0.9], [0.68, 0.905, -0.6], [0.66, 0.9, -0.3], [0.66, 0.9, 0.3]]), [s, 0, 0], 0), 0.0013);
    k.add(place(new THREE.CylinderGeometry(0.0045, 0.0055, 0.026, 12), s * 0.712, 1.075, 0.12), "plastic"); k.add(place(slab(0.05, 0.018, 0.004, 0.004), s * 0.688, 0.6, 0.4, 0, ry), "red");
    // Window switches on the armrest.
    const n = s < 0 ? 4 : 1, sill = mount(s < 0 ? "left" : "right", [s * 0.643, 1, n > 1 ? -0.44 : -0.42], DOWN, [0, 0, -1], 0.002), keyAt = (x: number, y: number, z: number) => new THREE.Matrix4().makeTranslation(x, y, z).premultiply(sill);
    k.add(slab(0.05, n > 1 ? 0.128 : 0.046, 0.009, 0.009, 3), "gloss", sill); k.add(tube(ring(0.0505, n > 1 ? 0.1285 : 0.0465, 0.0095, 0.0025), 0.0009, 50, 5, true), "satin", sill);
    for (let i = 0; i < n; i++) k.add(slab(0.0195, 0.026, 0.009, 0.004).rotateX(-0.12).translate(n > 1 ? (i % 2 ? 0.0115 : -0.0115) : 0, n > 1 ? 0.002 - Math.floor(i / 2) * 0.034 : 0, 0.0062), "plastic", sill);
    if (s < 0) { const w = icons(["window", "window"], 0.044, 0.0095, 0.6); w.applyMatrix4(keyAt(0, 0.0215, 0.0049)); scene.add(w); k.add(new THREE.CylinderGeometry(0.0085, 0.0098, 0.011, 24).rotateX(1.5708).translate(0, 0.045, 0.009), "leather", sill); const l = icons(["lock"], 0.013, 0.0095, 0.6); l.applyMatrix4(keyAt(0, -0.053, 0.0049)); scene.add(l); }
    // Belts, height adjusters, grab handles, coat hooks.
    k.add(loft([[0.606, 1.42, 0.345], [0.62, 1.2, 0.38], [0.6, 0.95, 0.43], [0.63, 0.55, 0.42]].map(([x, y, z]): P3[] => [[s * x, y, z - 0.023], [s * x, y, z + 0.023]]), [0, 1, 0]), "belt"); k.add(place(slab(0.036, 0.085, 0.016, 0.01), s * 0.618, 1.4, 0.35, 0, ry), "plastic");
    k.add(tube(m([[0.572, 1.525, -0.12], [0.548, 1.495, -0.09], [0.548, 1.495, 0.09], [0.572, 1.525, 0.12]]), 0.0085, 24, 8), "soft");
    // Pillar seam and the visor details.
    seam(k, m([[0.697, 1.07, -0.94], [0.645, 1.27, -0.73], [0.588, 1.47, -0.51]]), 0.0012);
    seam(k, m(ring(0.37, 0.12, 0.015).map(([x, y]): P3 => [0.33 + x, 1.5 - y * 0.21, -0.4125 + y * 0.975])), 0.001, true); label("visor", 0.07, 0.035, s * 0.42, 1.4985, -0.408, 1.78);
  }

  // --- roof: sunroof frame, map lights, microphone, mirror foot with the rain sensor ---
  k.add(tube(ring(0.72, 0.5, 0.05).map(([x, y]): P3 => [x, 1.566, 0.08 + y]), 0.008, 80, 8, true), "plastic"); k.add(place(slab(0.7, 0.48, 0.004, 0.04), 0, 1.571, 0.08, 1.5708), "cloth", undefined, "roof");
  for (const x of [-0.045, 0.045]) k.add(place(slab(0.05, 0.034, 0.004, 0.008), x, 1.5045, -0.385, 1.79), "gloss");
  glow(icons(["lamp", "roof", "lamp"], 0.13, 0.014, 0.55), 0, 1.4985, -0.432, 1.79);
  k.add(place(slab(0.07, 0.085, 0.022, 0.02, 3), 0.002, 1.438, -0.606, 0.72), "plastic");
  k.add(place(print("plate", 0.06, 0.015), 0.52, 1.092, -0.965, -1.2), "print");

  // --- wheel arches of the driver's world: pedals, mats, footrest ---
  for (const [x, w, h] of [[-0.5, 0.058, 0.055], [-0.385, 0.066, 0.055], [-0.275, 0.048, 0.12]]) { k.add(place(slab(w, h, 0.012, 0.008), x, 0.42, -0.79, -0.5), "satin"); for (let i = 0; i < 4; i++) k.add(place(slab(w * 0.82, 0.006, 0.006, 0.002), x, 0.42 + (i - 1.5) * h * 0.21, -0.782 + (1.5 - i) * h * 0.1, -0.5), "rubber"); k.add(tube([[x, 0.45, -0.8], [x, 0.6, -0.86], [x, 0.7, -0.88]], 0.006, 8, 6), "plastic"); }
  k.add(place(slab(0.09, 0.26, 0.02, 0.012), -0.62, 0.36, -0.76, -0.6), "rubber");
  for (const x of [-0.38, 0.4]) { k.add(place(slab(0.44, 0.52, 0.012, 0.03), x, 0.25, -0.38, -1.5), "mat"); stitches(k, ring(0.42, 0.5, 0.03).map(([a, b]): P3 => [x + a, 0.259 - b * 0.07, -0.38 - b]), 0.011, "thread", true); }

  // --- passenger seat: cushions, bolsters, pleats ---
  const pad = (rows: P3[][], look: LookName) => { const g = loft(rows, [0.37, 1.3, -0.3]), m = new THREE.Mesh(g.clone(), side); k.add(g, look, undefined, "trim"); return m; };
  const sect = (y: number, z: number, w: number, t: number, u = 1): P3[] => smooth([[0.37 - w, y - t, z + t], [0.37 - w - 0.012, y, z], [0.37 - w + 0.042, y + 0.042 * u, z - 0.042 * (1.2 - u)], [0.37 - w + 0.105, y + 0.003, z - 0.004], [0.37, y, z], [0.37 + w - 0.105, y + 0.003, z - 0.004], [0.37 + w - 0.042, y + 0.042 * u, z - 0.042 * (1.2 - u)], [0.37 + w + 0.012, y, z], [0.37 + w, y - t, z + t]], 34);
  const cushion = pad([[0.62, -0.31], [0.665, -0.305], [0.7, -0.27], [0.705, -0.15], [0.69, 0.02], [0.68, 0.14]].map(([y, z]) => sect(y, z, 0.25, 0.05)), "leather");
  pad([[0.7, 0.14], [0.85, 0.2], [1.0, 0.25], [1.15, 0.3], [1.25, 0.34], [1.27, 0.37]].map(([y, z], i) => sect(y, z, 0.25 - i * 0.008, 0.05, 0.25)), "leather");
  const lie = (pts: P3[], lift: number): P3[] => pts.map(p => { ray.set(V([p[0], p[1] + 0.2, p[2]]), V(DOWN)); const h = ray.intersectObject(cushion)[0]; return h ? [p[0], h.point.y + lift, p[2]] : p; });
  for (let i = 0; i < 5; i++) seam(k, lie(Array.from({ length: 9 }, (_, j): P3 => [0.252 + j * 0.0295, 0.72, -0.235 + i * 0.075]), 0), 0.0011);
  for (const s of [-1, 1]) { const line = lie(Array.from({ length: 9 }, (_, j): P3 => [0.37 + s * 0.126, 0.72, -0.265 + j * 0.045]), 0.0002); seam(k, line, 0.0011); stitches(k, line.map(([x, y, z]): P3 => [x + s * 0.006, y + 0.001, z]), 0.0085); }
  for (let i = 0; i < 6; i++) { const y = 0.8 + i * 0.075, z = 0.176 + i * 0.026; seam(k, [[0.26, y, z - 0.002], [0.37, y, z - 0.004], [0.48, y, z - 0.002]], 0.0016); }
  for (const s of [-1, 1]) { stitches(k, [[0.37 + s * 0.135, 0.72, 0.135], [0.37 + s * 0.135, 1.0, 0.243], [0.37 + s * 0.125, 1.22, 0.32]], 0.0085); k.add(tube([[0.37 + s * 0.05, 1.25, 0.37], [0.37 + s * 0.05, 1.34, 0.39]], 0.0065, 4, 8), "chrome"); }
}

/** Stitching, keys and seams of the steering wheel, in its own coordinates. */
export function trimWheel(k: Kit, wheel: THREE.Group, rim: number) {
  stitches(k, Array.from({ length: 40 }, (_, i): P3 => { const a = (i / 40) * 6.2832; return [Math.cos(a) * (rim - 0.0152), Math.sin(a) * (rim - 0.0152), 0.0035]; }), 0.0062, "thread", true);
  for (const a of [0.12, 3.02, -1.3, -1.84]) k.add(new THREE.TorusGeometry(0.0163, 0.0007, 6, 20).applyMatrix4(new THREE.Matrix4().makeRotationX(1.5708)).applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(Math.cos(a) * rim, Math.sin(a) * rim, 0), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, a)), new THREE.Vector3(1, 1, 1))), "gap");
  // Airbag lid: a groove around the pad and the word every such pad carries.
  k.add(tube(Array.from({ length: 24 }, (_, i): P3 => { const a = (i / 24) * 6.2832; return [Math.cos(a) * 0.0715, Math.sin(a) * 0.067, 0.0225]; }), 0.0011, 90, 5, true), "gap");
  k.add(place(print("airbag", 0.034, 0.0085), 0, -0.041, 0.0385, -0.24), "print");
  const keys: [PrintName, PrintName][] = [["voice", "phone"], ["up", "down"], ["res", "set"]];
  for (const s of [-1, 1]) for (let i = 0; i < 2; i++) { const p = i ? (s < 0 ? keys[0][1] : keys[1][1]) : s < 0 ? keys[0][0] : keys[1][0]; k.add(place(print(p, 0.0105, 0.0105), s * 0.0885, 0.002 - i * 0.016, 0.0282, 0, s * 0.18), "print"); k.add(tube([[s * 0.079, 0.0095 - i * 0.016, 0.0262], [s * 0.109, 0.0095 - i * 0.016, 0.0212]], 0.0006, 3, 5), "chrome"); }
  void wheel;
}
