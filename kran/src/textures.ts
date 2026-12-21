import * as THREE from "three";

export function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d")!;
  return [c, ctx];
}

export function tex(c: HTMLCanvasElement, repeat?: [number, number]): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat[0], repeat[1]);
  }
  return t;
}

/** Small deterministic random so every load looks the same. */
export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Soviet-era underpass wall: small glazed tiles, cream with a few odd ones, dark grout. */
export function wallTiles(): THREE.CanvasTexture {
  const [c, x] = canvas(512, 512);
  const r = rng(7);
  x.fillStyle = "#6b6358";
  x.fillRect(0, 0, 512, 512);
  const n = 8;
  const s = 512 / n;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const v = r();
      const base = v < 0.06 ? [196, 186, 160] : v < 0.1 ? [222, 214, 196] : [214, 206, 184];
      const k = 0.9 + r() * 0.12;
      x.fillStyle = `rgb(${base[0] * k | 0},${base[1] * k | 0},${base[2] * k | 0})`;
      x.fillRect(i * s + 3, j * s + 3, s - 6, s - 6);
      // glaze highlight
      const g = x.createLinearGradient(i * s, j * s, i * s + s, j * s + s);
      g.addColorStop(0, "rgba(255,255,255,0.18)");
      g.addColorStop(0.5, "rgba(255,255,255,0)");
      g.addColorStop(1, "rgba(0,0,0,0.08)");
      x.fillStyle = g;
      x.fillRect(i * s + 3, j * s + 3, s - 6, s - 6);
      if (r() < 0.08) {
        // a crack or a chipped corner
        x.strokeStyle = "rgba(60,50,40,0.5)";
        x.lineWidth = 1;
        x.beginPath();
        x.moveTo(i * s + r() * s, j * s + 3);
        x.lineTo(i * s + r() * s, j * s + s - 3);
        x.stroke();
      }
    }
  // dirt near the bottom
  const d = x.createLinearGradient(0, 380, 0, 512);
  d.addColorStop(0, "rgba(70,60,45,0)");
  d.addColorStop(1, "rgba(70,60,45,0.25)");
  x.fillStyle = d;
  x.fillRect(0, 0, 512, 512);
  return tex(c, [1, 1]);
}

/** Lower band of the wall: darker brown tiles. */
export function wallBand(): THREE.CanvasTexture {
  const [c, x] = canvas(256, 256);
  const r = rng(11);
  x.fillStyle = "#2c241c";
  x.fillRect(0, 0, 256, 256);
  const s = 64;
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 4; j++) {
      const k = 0.85 + r() * 0.25;
      x.fillStyle = `rgb(${110 * k | 0},${70 * k | 0},${46 * k | 0})`;
      x.fillRect(i * s + 2, j * s + 2, s - 4, s - 4);
    }
  return tex(c, [1, 1]);
}

/** Worn granite slabs on the floor. */
export function floorGranite(): THREE.CanvasTexture {
  const [c, x] = canvas(512, 512);
  const r = rng(3);
  x.fillStyle = "#5d5a57";
  x.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 14000; i++) {
    const v = r();
    x.fillStyle = v < 0.4 ? "#3e3b39" : v < 0.75 ? "#7b7774" : v < 0.92 ? "#8e6f66" : "#b9b4ae";
    x.fillRect(r() * 512, r() * 512, 1 + r() * 2.2, 1 + r() * 2.2);
  }
  x.strokeStyle = "rgba(25,22,20,0.8)";
  x.lineWidth = 3;
  for (let i = 0; i <= 2; i++) {
    x.beginPath();
    x.moveTo(i * 256, 0);
    x.lineTo(i * 256, 512);
    x.moveTo(0, i * 256);
    x.lineTo(512, i * 256);
    x.stroke();
  }
  // trodden path
  const g = x.createRadialGradient(256, 256, 40, 256, 256, 360);
  g.addColorStop(0, "rgba(255,255,255,0.05)");
  g.addColorStop(1, "rgba(0,0,0,0.12)");
  x.fillStyle = g;
  x.fillRect(0, 0, 512, 512);
  return tex(c, [1, 1]);
}

export function ceilingTex(): THREE.CanvasTexture {
  const [c, x] = canvas(256, 256);
  const r = rng(21);
  x.fillStyle = "#8d8a83";
  x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 3000; i++) {
    x.fillStyle = r() < 0.5 ? "rgba(0,0,0,0.08)" : "rgba(255,255,255,0.06)";
    x.fillRect(r() * 256, r() * 256, 2, 2);
  }
  x.strokeStyle = "rgba(40,38,35,0.6)";
  x.lineWidth = 2;
  x.strokeRect(1, 1, 254, 254);
  return tex(c, [1, 1]);
}

/** A sign with text. */
export function signTex(
  w: number, h: number, bg: string, fg: string, lines: string[], opts: { font?: string; border?: string; glow?: string } = {},
): THREE.CanvasTexture {
  const [c, x] = canvas(w, h);
  x.fillStyle = bg;
  x.fillRect(0, 0, w, h);
  if (opts.border) {
    x.strokeStyle = opts.border;
    x.lineWidth = Math.max(4, h * 0.05);
    x.strokeRect(x.lineWidth / 2, x.lineWidth / 2, w - x.lineWidth, h - x.lineWidth);
  }
  x.fillStyle = fg;
  x.textAlign = "center";
  x.textBaseline = "middle";
  const lh = h / (lines.length + 0.4);
  lines.forEach((t, i) => {
    let size = lh * 0.78;
    x.font = `${opts.font ?? "900"} ${size}px Arial, sans-serif`;
    while (x.measureText(t).width > w * 0.9 && size > 8) {
      size -= 2;
      x.font = `${opts.font ?? "900"} ${size}px Arial, sans-serif`;
    }
    if (opts.glow) {
      x.shadowColor = opts.glow;
      x.shadowBlur = h * 0.08;
    }
    x.fillText(t, w / 2, lh * (i + 0.7));
  });
  return tex(c);
}

/** Soft round glow for sprites around lamps and neon. */
export function glowTex(): THREE.CanvasTexture {
  const [c, x] = canvas(128, 128);
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.25, "rgba(255,255,255,0.45)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  return tex(c);
}

/** Fine fibre noise used as a bump map on plush toys. */
export function plushBump(): THREE.CanvasTexture {
  const [c, x] = canvas(256, 256);
  const r = rng(99);
  x.fillStyle = "#808080";
  x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 9000; i++) {
    const v = 90 + r() * 90;
    x.strokeStyle = `rgb(${v},${v},${v})`;
    x.lineWidth = 1;
    const px = r() * 256;
    const py = r() * 256;
    const a = r() * Math.PI * 2;
    x.beginPath();
    x.moveTo(px, py);
    x.lineTo(px + Math.cos(a) * 3, py + Math.sin(a) * 3);
    x.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 3);
  return t;
}
