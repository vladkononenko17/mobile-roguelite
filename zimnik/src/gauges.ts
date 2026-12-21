// Night-lit instruments, the centre display and the switch legends, drawn on canvases.
import * as THREE from "three";
import type { Car } from "./physics.ts";
import type { Track } from "./track.ts";

const AMBER = "#ff7a1f", HOT = "#ffb067", RED = "#ff2a12";
const canvas = (w: number, h: number) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };
const FONT = "'Barlow Condensed','Arial Narrow',Arial,sans-serif";
export const glowMaterial = (map: THREE.Texture, gain: number) => new THREE.ShaderMaterial({
  uniforms: { uMap: { value: map }, uGain: { value: gain } }, transparent: false, side: THREE.DoubleSide,
  vertexShader: "varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
  fragmentShader: "precision highp float; uniform sampler2D uMap; uniform float uGain; varying vec2 vUv; void main(){ vec3 c=texture2D(uMap,vUv).rgb; gl_FragColor=vec4(c*uGain+vec3(.0012),1.); }",
});
const texture = (c: HTMLCanvasElement) => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };

export const FACE_W = 0.36, FACE_H = 0.128;
const K = 1536 / FACE_W;                                   // pixels per metre
// Dial centres in metres from the middle of the face: fuel, speed, revs, temperature.
const DIALS = { fuel: [-0.151, -0.022, 0.021], speed: [-0.066, 0.004, 0.0505], rpm: [0.066, 0.004, 0.0505], temp: [0.151, -0.022, 0.021] } as const;
const SWEEP0 = -2.356, SWEEP1 = 2.356;                      // clockwise from straight up

export class Cluster {
  readonly group = new THREE.Group();
  private needles: Record<keyof typeof DIALS, THREE.Mesh>;
  private lcd: HTMLCanvasElement; private lcdTex: THREE.CanvasTexture; private lcdKey = "";
  private speed = 0; private rpm = 0;

  constructor() {
    const H = Math.round(K * FACE_H), c = canvas(1536, H), g = c.getContext("2d")!;
    g.fillStyle = "#030202"; g.fillRect(0, 0, c.width, c.height);
    const at = (d: readonly [number, number, number]) => [768 + d[0] * K, H / 2 - d[1] * K, d[2] * K] as const;
    const dial = (d: readonly [number, number, number], major: number, minor: number, text: (i: number) => string, red = 2) => {
      const [x, y, r] = at(d), small = r < 120;
      const wash = g.createRadialGradient(x, y, r * 0.1, x, y, r); wash.addColorStop(0, "#160501"); wash.addColorStop(0.8, "#200701"); wash.addColorStop(1, "#070201");
      g.fillStyle = wash; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
      g.strokeStyle = "#54504c"; g.lineWidth = small ? 2 : 4; g.beginPath(); g.arc(x, y, r + 3, 0, 7); g.stroke();
      const a0 = small ? -1.0 : SWEEP0, a1 = small ? 1.0 : SWEEP1, n = major * minor;
      for (let i = 0; i <= n; i++) {
        const t = i / n, a = a0 + (a1 - a0) * t, big = i % minor === 0, len = r * (big ? 0.15 : 0.085);
        g.strokeStyle = t >= red ? RED : big ? HOT : AMBER; g.lineWidth = big ? r * 0.034 : r * 0.016;
        g.beginPath(); g.moveTo(x + Math.sin(a) * r * 0.95, y - Math.cos(a) * r * 0.95); g.lineTo(x + Math.sin(a) * (r * 0.95 - len), y - Math.cos(a) * (r * 0.95 - len)); g.stroke();
        if (big) {
          const s = text(i / minor); if (!s) continue;
          g.fillStyle = t >= red ? RED : HOT; g.font = `600 ${Math.round(r * (small ? 0.34 : 0.17))}px ${FONT}`; g.textAlign = "center"; g.textBaseline = "middle";
          const q = r * (small ? 0.56 : 0.665); g.fillText(s, x + Math.sin(a) * q, y - Math.cos(a) * q);
        }
      }
    };
    dial(DIALS.speed, 12, 4, i => String(i * 20)); dial(DIALS.rpm, 7, 5, i => String(i), 0.915);
    dial(DIALS.fuel, 2, 2, i => ["0", "", "1"][i]); dial(DIALS.temp, 2, 2, i => ["", "", ""][i], 0.9);
    g.fillStyle = AMBER; g.textAlign = "center"; g.font = `500 21px ${FONT}`;
    let [x, y, r] = at(DIALS.speed); g.fillText("km/h", x, y - r * 0.36);
    [x, y, r] = at(DIALS.rpm); g.fillText("1/min × 1000", x, y - r * 0.34);
    // Tell-tales: main beam, seat belt, snowflake.
    g.strokeStyle = "#3d8bff"; g.lineWidth = 3; g.beginPath(); g.arc(752, 40, 9, -1.57, 1.57); g.closePath(); g.stroke();
    for (let i = 0; i < 3; i++) { g.beginPath(); g.moveTo(730, 33 + i * 7); g.lineTo(745, 33 + i * 7); g.stroke(); }
    g.strokeStyle = "#ffa51f"; for (let i = 0; i < 3; i++) { const a = i * 1.047; g.beginPath(); g.moveTo(786 - Math.cos(a) * 10, 40 - Math.sin(a) * 10); g.lineTo(786 + Math.cos(a) * 10, 40 + Math.sin(a) * 10); g.stroke(); }
    const face = new THREE.Mesh(new THREE.PlaneGeometry(FACE_W, FACE_H), glowMaterial(texture(c), 0.95)); this.group.add(face);

    this.lcd = canvas(512, 64); this.lcdTex = texture(this.lcd);
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(0.108, 0.0135), glowMaterial(this.lcdTex, 0.8)); strip.position.set(0, -0.0545, 0.0008); this.group.add(strip);

    const needle = (d: readonly [number, number, number]) => {
      const r = d[2], w = r * 0.035 + 0.0006, s = new THREE.Shape(); s.moveTo(-w, -r * 0.2); s.lineTo(w, -r * 0.2); s.lineTo(w * 0.45, r * 0.86); s.lineTo(-w * 0.45, r * 0.86);
      const m = new THREE.Mesh(new THREE.ShapeGeometry(s), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 0.5, 0.08), toneMapped: false }));
      m.position.set(d[0], d[1], 0.003);
      const cap = new THREE.Mesh(new THREE.CircleGeometry(r * 0.15, 20), new THREE.MeshBasicMaterial({ color: 0x030303 })); cap.position.set(d[0], d[1], 0.0042);
      this.group.add(m, cap); return m;
    };
    this.needles = { fuel: needle(DIALS.fuel), speed: needle(DIALS.speed), rpm: needle(DIALS.rpm), temp: needle(DIALS.temp) };
  }

  update(car: Car, metres: number, dt: number, temperature: number) {
    const k = 1 - Math.exp(-dt * 12);
    this.speed += (Math.abs(car.u) * 3.6 - this.speed) * k; this.rpm += (car.rpm - this.rpm) * (1 - Math.exp(-dt * 20));
    const big = (t: number) => -(SWEEP0 + (SWEEP1 - SWEEP0) * t);
    this.needles.speed.rotation.z = big(Math.min(1, this.speed / 240)); this.needles.rpm.rotation.z = big(Math.min(1, this.rpm / 7000));
    this.needles.fuel.rotation.z = -0.35; this.needles.temp.rotation.z = 0;
    const gear = car.gear < 0 ? "R" : `S${car.shift >= 0 ? car.nextGear : car.gear}`, key = `${gear}${Math.floor(metres / 100)}${temperature}`;
    if (key === this.lcdKey) return; this.lcdKey = key;
    const g = this.lcd.getContext("2d")!; g.fillStyle = "#0a0300"; g.fillRect(0, 0, 512, 64);
    g.fillStyle = "#ff8a30"; g.font = `600 42px ${FONT}`; g.textBaseline = "middle"; g.textAlign = "left"; g.fillText(`${temperature}°C`, 12, 34);
    g.textAlign = "center"; g.fillText((214306 + metres / 1000).toFixed(1), 270, 34); g.textAlign = "right"; g.fillText(gear, 498, 34);
    this.lcdTex.needsUpdate = true;
  }
}

/** Centre display: the road ahead, clock and outside temperature. */
export class Monitor {
  readonly mesh: THREE.Mesh;
  private c = canvas(640, 256); private t = texture(this.c); private wait = 0;
  constructor(w: number, h: number) { this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), glowMaterial(this.t, 0.42)); }
  update(track: Track, car: Car, metres: number, dt: number, temperature: number) {
    this.wait -= dt; if (this.wait > 0) return; this.wait = 0.12;
    const g = this.c.getContext("2d")!; g.fillStyle = "#04070d"; g.fillRect(0, 0, 640, 256);
    g.save(); g.beginPath(); g.rect(0, 0, 400, 256); g.clip(); g.translate(200, 214);
    const cs = Math.cos(car.yaw), sn = Math.sin(car.yaw), z = 0.78;
    g.strokeStyle = "#13202f"; g.lineWidth = 1; for (let i = -4; i < 5; i++) { g.beginPath(); g.moveTo(i * 50, -260); g.lineTo(i * 50, 60); g.moveTo(-220, -i * 50 - 60); g.lineTo(220, -i * 50 - 60); g.stroke(); }
    for (const [w, col] of [[15, "#1d3a57"], [8, "#c9dcf0"]] as const) {
      g.strokeStyle = col; g.lineWidth = w; g.lineJoin = "round"; g.beginPath();
      for (let d = -50; d <= 330; d += 8) { const s = car.s + d, dx = track.x(s) - car.x, x = (dx * cs - d * sn) * z, y = -(dx * sn + d * cs) * z; if (d === -50) g.moveTo(x, y); else g.lineTo(x, y); }
      g.stroke();
    }
    g.fillStyle = "#ff6a1a"; g.beginPath(); g.moveTo(0, -17); g.lineTo(12, 12); g.lineTo(0, 5); g.lineTo(-12, 12); g.fill(); g.restore();
    g.fillStyle = "#0b1420"; g.fillRect(402, 0, 238, 256); g.fillStyle = "#e8f0fa"; g.textAlign = "left"; g.textBaseline = "alphabetic";
    const now = new Date(); g.font = `500 72px ${FONT}`; g.fillText(`${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`, 424, 82);
    g.fillStyle = "#8fb4dc"; g.font = `500 42px ${FONT}`; g.fillText(`${temperature} °C`, 424, 144); g.fillText(`${(metres / 1000).toFixed(2)} км`, 424, 200);
    const b = track.nextBend(car.s, 260); if (b) { g.fillStyle = "#ff8a3a"; g.font = `600 36px ${FONT}`; g.fillText(`${b.dir > 0 ? "→" : "←"} ${b.advice}`, 424, 242); }
    this.t.needsUpdate = true;
  }
}

/** Backlit legends of climate panel, switch row and radio keys. */
export function legends(kind: "climate" | "switches" | "keys", w: number, h: number): THREE.Mesh {
  const W = 512, H = Math.round((W * h) / w), c = canvas(W, H), g = c.getContext("2d")!;
  g.fillStyle = "#020202"; g.fillRect(0, 0, W, H); g.strokeStyle = g.fillStyle = "#ff8126"; g.lineWidth = 3; g.textAlign = "center"; g.textBaseline = "middle";
  if (kind === "climate") {
    g.fillStyle = "#1c0700"; g.fillRect(150, H * 0.1, 212, H * 0.42); g.fillStyle = "#ff8126"; g.font = `600 ${H * 0.32}px ${FONT}`;
    g.fillText("22.0", 196, H * 0.33); g.fillText("22.0", 318, H * 0.33); g.font = `500 ${H * 0.17}px ${FONT}`; g.fillText("AUTO", 256, H * 0.76);
    for (const x of [62, 450]) for (let i = 0; i < 11; i++) { const a = -2.2 + i * 0.44, r = H * 0.4; g.globalAlpha = 0.45 + i * 0.05; g.beginPath(); g.moveTo(x + Math.sin(a) * r, H / 2 - Math.cos(a) * r); g.lineTo(x + Math.sin(a) * r * 0.82, H / 2 - Math.cos(a) * r * 0.82); g.stroke(); } g.globalAlpha = 1;
    for (const x of [172, 212, 300, 340]) { g.beginPath(); g.moveTo(x - 9, H * 0.72); g.quadraticCurveTo(x, H * 0.64, x + 9, H * 0.72); g.moveTo(x - 9, H * 0.82); g.quadraticCurveTo(x, H * 0.74, x + 9, H * 0.82); g.stroke(); }
  } else if (kind === "switches") {
    for (let i = 0; i < 6; i++) {
      const x = W * (i + 0.5) / 6, y = H * 0.5, q = H * 0.2; g.strokeStyle = i === 2 ? "#ff2a1a" : "#ff8126";
      g.beginPath(); if (i === 2) { g.moveTo(x, y - q); g.lineTo(x + q, y + q * 0.8); g.lineTo(x - q, y + q * 0.8); g.closePath(); } else if (i % 2) { g.rect(x - q, y - q * 0.6, q * 2, q * 1.2); g.moveTo(x - q * 0.4, y - q); g.lineTo(x - q * 0.4, y + q); } else { g.arc(x, y, q * 0.8, 0.6, 5.6); } g.stroke();
    }
  } else {
    g.font = `600 ${H * 0.09}px ${FONT}`; ["FM", "AM", "CD", "<", ">"].forEach((t, i) => { g.save(); g.translate(W / 2, H * (i + 0.5) / 5); g.scale(2.6, 1); g.fillText(t, 0, 0); g.restore(); });
  }
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), glowMaterial(texture(c), 0.9));
}
