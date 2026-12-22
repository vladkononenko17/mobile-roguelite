// Autumn trees: painted twigs with a few leaves left, hung on simple limb skeletons.
import * as THREE from "three";
import { rng, soup, toGeometry, type TreeKit } from "./trees.ts";

const S = 1024;
/** Atlas: 2 × 2 twig cards of 512 × 384 (dense gold, thin amber, bare, birch), bark strips below. */
function paint(): THREE.CanvasTexture {
  const c = document.createElement("canvas"); c.width = c.height = S; const g = c.getContext("2d")!, r = rng(1973); g.lineCap = "round";
  const gold = ["#c4983c", "#a87c30", "#cfae58", "#8f6a2c", "#8a7a38", "#b58a3a"], amber = ["#8f5528", "#74452a", "#a06a30", "#66452c", "#a88040"], pale = ["#cdb050", "#b89640", "#dac474", "#a08038", "#8c8440"];
  const card = (cx: number, cy: number, leaves: string[], amount: number, wood: string, droop: number) => {
    g.save(); g.beginPath(); g.rect(cx + 2, cy + 2, 508, 380); g.clip();
    const spots: [number, number][] = [];
    const twig = (x: number, y: number, a: number, len: number, w: number, depth: number) => {
      const n = Math.max(3, Math.floor(len / 14)); let px = x, py = y;
      for (let i = 0; i < n; i++) {
        a += (r() - 0.5) * 0.32 + droop * 0.03; const qx = px + (Math.cos(a) * len) / n, qy = py + (Math.sin(a) * len) / n;
        g.strokeStyle = wood; g.lineWidth = Math.max(1.1, w * (1 - (0.75 * i) / n)); g.beginPath(); g.moveTo(px, py); g.lineTo(qx, qy); g.stroke(); px = qx; py = qy;
        if (depth && r() < 0.86) twig(px, py, a + (r() < 0.5 ? -1 : 1) * (0.45 + r() * 0.5), len * (0.32 + 0.3 * r()) * (1 - i / n * 0.4), w * 0.5, depth - 1);
        if (depth < 2 && (depth === 0 || r() < 0.5)) spots.push([px, py]);
      }
    };
    twig(cx + 4, cy + 192, 0, 455, 5, 2);
    for (const [x, y] of spots) for (let k = 0; k < amount; k++) if (r() < 0.75 * Math.min(1, amount - k)) {
      const q = leaves[Math.floor(r() * leaves.length)], s = 3 + r() * 4.2; g.fillStyle = q; g.beginPath(); g.ellipse(x + (r() - 0.5) * 30, y + (r() - 0.5) * 30 + droop * 6, s, s * (0.45 + r() * 0.4), r() * 3.14, 0, 7); g.fill();
      if (r() < 0.5) { g.strokeStyle = "rgba(60,32,10,.35)"; g.lineWidth = 1; g.stroke(); }
    }
    g.restore();
  };
  card(0, 0, gold, 1.7, "#5a5044", 0); card(512, 0, amber, 1.1, "#4c4138", 0.4); card(0, 384, amber, 0, "#5b5046", 0); card(512, 384, pale, 1.7, "#3d332c", 1.6);
  // Bark: grey poplar on the left, birch on the right.
  g.fillStyle = "#6b645a"; g.fillRect(0, 780, 512, 244); g.fillStyle = "#d8d5cc"; g.fillRect(512, 780, 512, 244);
  for (let i = 0; i < 1800; i++) { const x = r() * 512, y = 780 + r() * 244; g.strokeStyle = r() < 0.6 ? `rgba(38,33,28,${0.25 + r() * 0.4})` : "rgba(150,142,128,.35)"; g.lineWidth = 1 + r() * 3; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 10, y + 10 + r() * 26); g.stroke(); }
  for (let i = 0; i < 190; i++) { g.fillStyle = `rgba(34,30,28,${0.4 + r() * 0.5})`; g.beginPath(); g.ellipse(512 + r() * 512, 780 + r() * 244, 6 + r() * 26, 1.5 + r() * 3.5, 0, 0, 7); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.minFilter = THREE.LinearMipmapLinearFilter; return t;
}
const CELL = [[0, 0], [0.5, 0], [0, 0.375], [0.5, 0.375]];

/** Unit height. 0 poplar, 1 round crown, 2 bare, 3 birch, 4 bush. */
function model(kind: number, rich: boolean): THREE.BufferGeometry {
  const r = rng(311 + kind * 97), q = soup(), up = new THREE.Vector3(0, 1, 0);
  const tube = (a: THREE.Vector3, b: THREE.Vector3, ra: number, rb: number, sides: number, birch: boolean) => {
    const d = b.clone().sub(a), l = d.length(); d.normalize(); const e = Math.abs(d.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : up, u = new THREE.Vector3().crossVectors(e, d).normalize(), v = new THREE.Vector3().crossVectors(d, u), o = q.p.length / 3;
    for (const [p, w, t] of [[a, ra, 0], [b, rb, 1]] as const) for (let i = 0; i <= sides; i++) { const h = (i / sides) * 6.2832, n = u.clone().multiplyScalar(Math.cos(h)).addScaledVector(v, Math.sin(h)); q.p.push(p.x + n.x * w, p.y + n.y * w, p.z + n.z * w); q.n.push(n.x, n.y, n.z); q.uv.push((birch ? 0.52 : 0.02) + 0.4 * (i / sides), 0.01 + 0.2 * Math.min(1, t * l * 4)); }
    for (let i = 0; i < sides; i++) { const k = o + i, m = k + sides + 1; q.ix.push(k, k + 1, m, m, k + 1, m + 1); }
  };
  const card = (at: THREE.Vector3, dir: THREE.Vector3, len: number, wide: number, cell: number, twist: number) => {
    const [cu, cv] = CELL[cell], across = new THREE.Vector3().crossVectors(dir, up); if (across.lengthSq() < 0.01) across.set(1, 0, 0); across.normalize().applyAxisAngle(dir, twist);
    const o = q.p.length / 3, core = new THREE.Vector3(0, at.y * 0.9 + 0.02, 0);
    for (const t of [0, 1]) for (const e of [-1, 1]) { const p = at.clone().addScaledVector(dir, t * len).addScaledVector(across, e * wide * 0.5), n = p.clone().sub(core).setY(p.y - core.y + 0.12).normalize(); q.p.push(p.x, p.y, p.z); q.n.push(n.x, n.y, n.z); q.uv.push(cu + 0.004 + 0.49 * t, 1 - (cv + 0.1875 - e * 0.182)); }
    q.ix.push(o, o + 1, o + 2, o + 2, o + 1, o + 3);
  };
  const many = rich ? 1 : 0.62, V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  if (kind === 4) { for (let i = 0; i < 22 * many; i++) { const a = r() * 6.28, d = V(Math.cos(a) * (0.35 + r() * 0.4), 0.8, Math.sin(a) * (0.35 + r() * 0.4)).normalize(); card(V(Math.cos(a) * 0.06, 0, Math.sin(a) * 0.06), d, 0.6 + r() * 0.5, 0.42, r() < 0.3 ? 1 : 2, r() * 3); } return toGeometry(q); }
  const birch = kind === 3, thick = [0.013, 0.02, 0.017, 0.0095][kind], sides = rich ? 7 : 5;
  let p = V(0, 0, 0); const spine = [p]; for (let i = 1; i <= 6; i++) { p = V(p.x + (r() - 0.5) * (kind === 0 ? 0.006 : 0.022), i / 6.4, p.z + (r() - 0.5) * (kind === 0 ? 0.006 : 0.022)); spine.push(p); }
  for (let i = 0; i < 6; i++) tube(spine[i], spine[i + 1], thick * (1 - i / 6.6) * (i ? 1 : 1.35), thick * (1 - (i + 1) / 6.6), sides, birch);
  const on = (y: number) => { const t = Math.min(5.999, y * 6.4), i = Math.floor(t); return spine[i].clone().lerp(spine[i + 1], t - i); };
  if (kind === 0) { // Lombardy poplar: everything points up
    for (let i = 0; i < 96 * many; i++) { const t = i / (96 * many), y = 0.08 + 0.75 * t ** 0.95, a = i * 2.4 + r(), lean = 0.2 + r() * 0.2, d = V(Math.cos(a) * lean, 1, Math.sin(a) * lean).normalize(), w = Math.sin(Math.PI * Math.min(1, 0.22 + t * 0.78)); card(on(y).add(V(Math.cos(a) * 0.012, 0, Math.sin(a) * 0.012)), d, (0.12 + 0.08 * r()) * (0.5 + 0.55 * w), 0.075 * (0.6 + 0.5 * w), r() < 0.55 ? 0 : r() < 0.35 ? 1 : 2, r() * 3.1); }
    return toGeometry(q);
  }
  const limbs = birch ? 15 : 9, from = birch ? 0.3 : 0.26;
  for (let i = 0; i < limbs; i++) {
    const t = i / limbs, y = from + (0.9 - from) * t, a = i * 2.4 + r() * 0.7, rise = birch ? 0.55 : 0.55 + 0.5 * t, len = birch ? 0.21 * (1 - t * 0.65) : 0.33 * (1 - t * 0.55) * (0.8 + r() * 0.4);
    const base = on(y), d = V(Math.cos(a), rise, Math.sin(a)).normalize(), tip = base.clone().addScaledVector(d, len); tube(base, tip, thick * (0.42 - 0.2 * t), thick * 0.12, 4, birch && t < 0.4);
    const cards = Math.max(2, Math.round((birch ? 9 : 13) * many));
    for (let j = 0; j < cards; j++) {
      const k = 0.25 + (0.75 * (j + r())) / cards, at = base.clone().lerp(tip, k), h = a + (r() - 0.5) * 2.4, e = birch ? V(Math.cos(h), -0.25 - r() * 0.7, Math.sin(h)) : V(Math.cos(h), 0.15 + r() * 0.9, Math.sin(h));
      card(at, e.normalize(), (birch ? 0.12 : 0.13) + r() * 0.08, (birch ? 0.1 : 0.11) + r() * 0.05, kind === 2 ? 2 : birch ? 3 : r() < 0.55 ? 1 : r() < 0.6 ? 0 : 2, r() * 3.1);
    }
  }
  return toGeometry(q);
}
export const autumnKit = (light: boolean): TreeKit => ({ map: paint(), models: [0, 1, 2, 3, 4].map(k => model(k, !light)), cell: 0.92 });
