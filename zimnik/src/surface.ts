// Painted surfaces of the cabin: tileable grains and an atlas of small prints.
import * as THREE from "three";

/** r: leather pebbles, g: fine moulded plastic, b: woven cloth, a: brushed streaks. All are heights. */
export function grainTexture(size = 512): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4); let seed = 4242; const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const cells = (n: number) => {
    const px = Float32Array.from({ length: n * n * 2 }, rnd), out = new Float32Array(size * size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const u = (x / size) * n, v = (y / size) * n, i = Math.floor(u), j = Math.floor(v); let a = 9, b = 9;
      for (let dj = -1; dj < 2; dj++) for (let di = -1; di < 2; di++) { const k = (((j + dj + n) % n) * n + ((i + di + n) % n)) * 2, dx = i + di + px[k] - u, dy = j + dj + px[k + 1] - v, d = Math.sqrt(dx * dx + dy * dy); if (d < a) { b = a; a = d; } else if (d < b) b = d; }
      out[y * size + x] = Math.min(1, (b - a) * 2.1);                                   // 0 in the creases, 1 on top of a pebble
    }
    return out;
  };
  const big = cells(26), small = cells(64), streak = Float32Array.from({ length: size }, rnd);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x, w = Math.floor(x / 8), h = Math.floor(y / 8), over = (w + h) % 2, t = over ? (x % 8) / 8 : (y % 8) / 8;
    data[i * 4] = 255 * (0.85 * Math.sqrt(big[i]) + 0.15 * small[i]); data[i * 4 + 1] = 255 * (0.7 * small[i] + 0.3 * rnd());
    data[i * 4 + 2] = 255 * (Math.sin(t * Math.PI) * 0.75 + rnd() * 0.25); data[i * 4 + 3] = 255 * (0.7 * streak[y] + 0.3 * rnd());
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t;
}

/** Cells of the print atlas in units of 1/8: x, y (from the top), width, height. */
export const PRINTS = { badge: [0, 0, 4, 4], airbag: [4, 0, 2, 0.5], gate: [6, 0, 2, 2], phone: [4, 1, 0.5, 0.5], up: [4.5, 1, 0.5, 0.5], down: [5, 1, 0.5, 0.5], voice: [5.5, 1, 0.5, 0.5], res: [4, 1.5, 0.5, 0.5], set: [4.5, 1.5, 0.5, 0.5], plate: [4, 2, 2, 0.5], knob: [6, 2, 1, 1], visor: [4, 2.75, 2, 1] } as const;
export type PrintName = keyof typeof PRINTS;

export class Prints {
  private c = document.createElement("canvas"); readonly texture: THREE.CanvasTexture;
  constructor() {
    this.c.width = this.c.height = 1024; this.texture = new THREE.CanvasTexture(this.c); this.texture.colorSpace = THREE.SRGBColorSpace; this.texture.anisotropy = 8;
    const g = this.c.getContext("2d")!, U = 128; g.textAlign = "center"; g.textBaseline = "middle";
    const cell = (n: PrintName, draw: (w: number, h: number) => void) => { const [x, y, w, h] = PRINTS[n]; g.save(); g.translate((x + w / 2) * U, (y + h / 2) * U); draw(w * U, h * U); g.restore(); };
    const text = (n: PrintName, s: string, px: number, col = "#b9bbbd") => cell(n, () => { g.fillStyle = col; g.font = `600 ${px}px "Barlow Condensed", Arial, sans-serif`; g.fillText(s, 0, 2); });
    text("airbag", "AIRBAG", 46, "#77797c"); text("res", "RES", 28); text("set", "SET", 28); text("plate", "ЗМН 27-34", 34, "#c9ccd0");
    cell("up", () => { g.fillStyle = "#c9cbcd"; g.beginPath(); g.moveTo(0, -14); g.lineTo(15, 12); g.lineTo(-15, 12); g.fill(); }); cell("down", () => { g.fillStyle = "#c9cbcd"; g.beginPath(); g.moveTo(0, 14); g.lineTo(15, -12); g.lineTo(-15, -12); g.fill(); });
    cell("phone", () => { g.strokeStyle = "#c9cbcd"; g.lineWidth = 7; g.lineCap = "round"; g.beginPath(); g.arc(0, 12, 20, -2.6, -0.54); g.stroke(); g.lineWidth = 12; g.beginPath(); g.moveTo(-18, 2); g.lineTo(-18, 6); g.moveTo(18, 2); g.lineTo(18, 6); g.stroke(); });
    cell("voice", () => { g.strokeStyle = "#c9cbcd"; g.lineWidth = 5; for (let i = 1; i < 4; i++) { g.beginPath(); g.arc(-12, 0, i * 9, -0.8, 0.8); g.stroke(); } });
    cell("gate", w => { g.strokeStyle = "#d4d6d8"; g.lineWidth = 5; const q = w * 0.3; g.beginPath(); for (const x of [-q, 0, q]) { g.moveTo(x, -q * 0.8); g.lineTo(x, q * 0.8); } g.moveTo(-q, 0); g.lineTo(q, 0); g.stroke(); });
    cell("knob", w => { g.strokeStyle = "#cfd1d3"; g.fillStyle = "#cfd1d3"; g.lineWidth = 4; const q = w * 0.24; g.beginPath(); for (const x of [-q, 0, q]) { g.moveTo(x, -q); g.lineTo(x, q); } g.moveTo(-q, 0); g.lineTo(q, 0); g.stroke(); g.font = '600 22px "Barlow Condensed", Arial'; [["1", -q, -q - 13], ["3", 0, -q - 13], ["5", q, -q - 13], ["2", -q, q + 14], ["4", 0, q + 14], ["R", q, q + 14]].forEach(([s, x, y]) => g.fillText(s as string, x as number, y as number)); });
    cell("visor", (w, h) => { g.fillStyle = "#d8a21c"; g.fillRect(-w / 2 + 8, -h / 2 + 8, w - 16, 26); g.fillStyle = "#8d8f90"; for (let i = 0; i < 6; i++) g.fillRect(-w / 2 + 8, -h / 2 + 46 + i * 12, (w - 16) * (i % 3 === 2 ? 0.6 : 0.95), 4); });
    this.badge("");
  }
  /** The wheel emblem: our own six-pointed frost star, or a picture the player picked. */
  badge(url: string) {
    const g = this.c.getContext("2d")!, disc = () => { const m = g.createLinearGradient(0, 0, 512, 512); m.addColorStop(0, "#c6cace"); m.addColorStop(0.45, "#6d7277"); m.addColorStop(0.6, "#8f959a"); m.addColorStop(1, "#3d4145"); g.clearRect(0, 0, 512, 512); g.fillStyle = m; g.beginPath(); g.arc(256, 256, 252, 0, 7); g.fill(); };
    disc();
    if (url) { const i = new Image(); i.onload = () => { disc(); g.save(); g.beginPath(); g.arc(256, 256, 238, 0, 7); g.clip(); g.filter = "brightness(.8)"; g.drawImage(i, 18, 18, 476, 476); g.restore(); this.texture.needsUpdate = true; }; i.src = url; }
    else {
      g.fillStyle = "#15191d"; g.beginPath(); g.arc(256, 256, 214, 0, 7); g.fill(); g.strokeStyle = "#dfe4e8"; g.lineCap = "round";
      for (let i = 0; i < 6; i++) { g.save(); g.translate(256, 256); g.rotate((i * Math.PI) / 3); g.lineWidth = 17; g.beginPath(); g.moveTo(0, -26); g.lineTo(0, -172); g.stroke(); g.lineWidth = 13; g.beginPath(); for (const [y, l] of [[-78, 42], [-122, 34]]) { g.moveTo(-l, y - l * 0.62); g.lineTo(0, y); g.lineTo(l, y - l * 0.62); } g.stroke(); g.restore(); }
      g.fillStyle = "#ff7a2a"; g.beginPath(); g.arc(256, 256, 17, 0, 7); g.fill();
    }
    this.texture.needsUpdate = true;
  }
}
/** A flat print, facing +z. */
export function print(name: PrintName, w: number, h: number): THREE.BufferGeometry {
  const [x, y, cw, ch] = PRINTS[name], g = new THREE.PlaneGeometry(w, h), uv = g.getAttribute("uv"); for (let i = 0; i < uv.count; i++) uv.setXY(i, (x + uv.getX(i) * cw) / 8, 1 - (y + (1 - uv.getY(i)) * ch) / 8); return g;
}
