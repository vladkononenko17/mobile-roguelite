import * as THREE from "three";
import { CAB, CHUTE, GANTRY, IN } from "./dims.ts";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { canvas, glowTex, tex } from "./textures.ts";

/**
 * A single-player claw cabinet like the ones in Kyiv underpasses and malls (our own brand):
 * lower body with LED ring, control deck with a ball-top joystick and a dome button, coin and
 * bill acceptor, prize flap; glass box on three sides with lit edges; lit sign on top.
 */

export interface Theme {
  name: string;
  slogan: string;
  /** Main panel colour. */
  body: number;
  /** Neon / trim colour. */
  neon: number;
  /** Back-panel art colours. */
  art: [string, string];
  /** Deck colour. */
  deck: number;
}

export const THEME_MAIN: Theme = {
  name: "ХАПАЙ!",
  slogan: "Спробуй — пощастить!",
  body: 0xd9dcd9,
  neon: 0x7cff3a,
  art: ["#2fb24a", "#0d5a2a"],
  deck: 0x2b2f2c,
};

export const THEME_NEIGHBOUR: Theme = {
  name: "ЩАСЛИВЧИК",
  slogan: "Твій приз чекає",
  body: 0x2a3a8a,
  neon: 0xff3fb4,
  art: ["#5a7dff", "#1d2a7a"],
  deck: 0x1b1f33,
};

export interface ClawRig {
  group: THREE.Group;
  /** Hinges, one per prong, rotation.x = -openAngle. */
  hinges: THREE.Object3D[];
  tips: THREE.Object3D[];
}

export interface MachineRig {
  group: THREE.Group;
  claw: ClawRig;
  cable: THREE.Mesh;
  trolley: THREE.Object3D;
  beam: THREE.Object3D;
  stick: THREE.Object3D;
  button: THREE.Object3D;
  coinSlot: THREE.Object3D;
  display: { ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture; canvas: HTMLCanvasElement };
  neonMats: THREE.MeshStandardMaterial[];
  interiorLight: THREE.SpotLight | null;
  /** Shelf slots for display toys (world positions relative to the machine). */
  shelfSlots: THREE.Vector3[];
  /** Chaser bulbs around the top sign. */
  bulbs: THREE.MeshStandardMaterial[];
  floorGlow: THREE.Mesh;
}

const chrome = new THREE.MeshStandardMaterial({ color: 0xd7dade, metalness: 1, roughness: 0.22 });
const darkMetal = new THREE.MeshStandardMaterial({ color: 0x24262a, metalness: 0.6, roughness: 0.45 });
const blackPlastic = new THREE.MeshStandardMaterial({ color: 0x101113, metalness: 0, roughness: 0.55 });

export const glassMat = new THREE.MeshPhysicalMaterial({
  color: 0xffffff,
  metalness: 0,
  roughness: 0.04,
  transparent: true,
  opacity: 0.1,
  envMapIntensity: 1.4,
  depthWrite: false,
  side: THREE.DoubleSide,
});

const acrylicMat = new THREE.MeshPhysicalMaterial({
  color: 0xe8f4ff,
  roughness: 0.08,
  transparent: true,
  opacity: 0.18,
  depthWrite: false,
  side: THREE.DoubleSide,
});

function box(w: number, h: number, d: number, m: THREE.Material | THREE.Material[], x: number, y: number, z: number): THREE.Mesh {
  const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  o.position.set(x, y, z);
  return o;
}

function hex(c: number): string {
  return "#" + c.toString(16).padStart(6, "0");
}

function lit(t: THREE.Texture, k = 1.3): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: k * 0.55, roughness: 0.4 });
}

/** Neon strip with a soft halo. */
function neonStrip(len: number, mat: THREE.MeshStandardMaterial, axis: "x" | "y" | "z"): THREE.Mesh {
  const g = axis === "x" ? new THREE.BoxGeometry(len, 0.012, 0.012) : axis === "y" ? new THREE.BoxGeometry(0.012, len, 0.012) : new THREE.BoxGeometry(0.012, 0.012, len);
  return new THREE.Mesh(g, mat);
}

function frontPanelTex(t: Theme): THREE.CanvasTexture {
  const W = 512, H = 552;
  const [c, x] = canvas(W, H);
  x.fillStyle = hex(t.body);
  x.fillRect(0, 0, W, H);
  // brushed look
  for (let i = 0; i < H; i += 3) {
    x.fillStyle = `rgba(255,255,255,${0.02 + 0.03 * Math.sin(i * 0.7)})`;
    x.fillRect(0, i, W, 1);
  }
  // kick plate
  x.fillStyle = hex(t.deck);
  x.fillRect(0, H - 40, W, 40);
  x.fillStyle = hex(t.neon);
  x.globalAlpha = 0.9;
  x.fillRect(0, H - 44, W, 5);
  x.globalAlpha = 1;
  x.font = "900 22px Arial";
  x.textAlign = "center";
  x.fillStyle = hex(t.neon);
  x.fillText(t.name, W / 2, H - 13);
  // service door outline
  x.strokeStyle = "rgba(0,0,0,0.25)";
  x.lineWidth = 3;
  x.strokeRect(330, 120, 160, 230);
  x.fillStyle = "rgba(0,0,0,0.35)";
  x.beginPath();
  x.arc(475, 235, 6, 0, Math.PI * 2);
  x.fill();
  // sticker: price
  x.fillStyle = "#ffe14a";
  x.beginPath();
  x.roundRect(28, 40, 150, 70, 10);
  x.fill();
  x.fillStyle = "#1a1a1a";
  x.font = "900 34px Arial";
  x.fillText("20 ₴", 103, 78);
  x.font = "700 16px Arial";
  x.fillText("1 ГРА", 103, 100);
  // small print
  x.fillStyle = "rgba(0,0,0,0.55)";
  x.font = "600 13px Arial";
  x.textAlign = "left";
  x.fillText("Приймає монети 10 ₴ і купюри", 28, 140);
  x.fillText("Решту не видає", 28, 158);
  // window to the prize box (left, under the chute)
  const fx = ((CHUTE.x0 + CHUTE.x1) / 2 + CAB.w / 2) / CAB.w * W;
  const fy = (CAB.floor - 0.4) / CAB.floor * H;
  x.clearRect(fx - 0.085 / CAB.w * W, fy - 0.08 / CAB.floor * H, 0.17 / CAB.w * W, 0.16 / CAB.floor * H);
  return tex(c);
}

/** The LED ring on the front, like the round lit panel on real cabinets. */
function ringTex(t: Theme): THREE.CanvasTexture {
  const [c, x] = canvas(256, 256);
  x.fillStyle = "#0b0d0c";
  x.beginPath();
  x.arc(128, 128, 126, 0, Math.PI * 2);
  x.fill();
  x.strokeStyle = hex(t.neon);
  x.lineWidth = 12;
  x.shadowColor = hex(t.neon);
  x.shadowBlur = 18;
  x.beginPath();
  x.arc(128, 128, 112, 0, Math.PI * 2);
  x.stroke();
  x.shadowBlur = 0;
  x.fillStyle = "#cfe9f4";
  x.beginPath();
  x.arc(128, 128, 98, 0, Math.PI * 2);
  x.fill();
  x.fillStyle = "#1e6b8a";
  x.textAlign = "center";
  x.font = "italic 900 34px Arial";
  const words = t.slogan.split(" ");
  const mid = Math.ceil(words.length / 2);
  x.fillText(words.slice(0, mid).join(" "), 128, 118);
  x.fillText(words.slice(mid).join(" "), 128, 158);
  return tex(c);
}

function backArtTex(t: Theme): THREE.CanvasTexture {
  const W = 512, H = 640;
  const [c, x] = canvas(W, H);
  const g = x.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, t.art[0]);
  g.addColorStop(1, t.art[1]);
  x.fillStyle = g;
  x.fillRect(0, 0, W, H);
  // sun rays
  x.save();
  x.translate(W / 2, H * 0.42);
  for (let i = 0; i < 24; i++) {
    x.rotate((Math.PI * 2) / 24);
    x.fillStyle = i % 2 ? "rgba(255,255,255,0.07)" : "rgba(255,255,255,0.02)";
    x.beginPath();
    x.moveTo(0, 0);
    x.lineTo(-40, -600);
    x.lineTo(40, -600);
    x.fill();
  }
  x.restore();
  // stars
  for (let i = 0; i < 26; i++) {
    const px = (i * 197) % W, py = (i * 131) % H, r = 6 + (i % 4) * 4;
    star(x, px, py, r, "rgba(255,255,255,0.35)");
  }
  // brand
  x.textAlign = "center";
  x.fillStyle = "#ffffff";
  x.font = "900 84px Arial";
  x.shadowColor = "rgba(0,0,0,0.4)";
  x.shadowBlur = 10;
  x.fillText(t.name, W / 2, 150);
  x.shadowBlur = 0;
  // mascot: a smiling star
  star(x, W / 2, H * 0.48, 90, "#ffd43b");
  x.fillStyle = "#1a1a1a";
  x.beginPath();
  x.arc(W / 2 - 22, H * 0.47, 9, 0, Math.PI * 2);
  x.arc(W / 2 + 22, H * 0.47, 9, 0, Math.PI * 2);
  x.fill();
  x.strokeStyle = "#1a1a1a";
  x.lineWidth = 6;
  x.beginPath();
  x.arc(W / 2, H * 0.49, 24, 0.2, Math.PI - 0.2);
  x.stroke();
  return tex(c);
}

function star(x: CanvasRenderingContext2D, cx: number, cy: number, r: number, fill: string): void {
  x.fillStyle = fill;
  x.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.45 : r;
    x.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
  }
  x.closePath();
  x.fill();
}

function bandTex(t: Theme): THREE.CanvasTexture {
  const [c, x] = canvas(512, 72);
  x.fillStyle = "#141614";
  x.fillRect(0, 0, 512, 72);
  x.strokeStyle = hex(t.neon);
  x.lineWidth = 4;
  x.strokeRect(4, 4, 504, 64);
  x.fillStyle = hex(t.neon);
  x.shadowColor = hex(t.neon);
  x.shadowBlur = 14;
  x.font = "900 46px Arial";
  x.textAlign = "center";
  x.textBaseline = "middle";
  x.fillText(t.name, 256, 38);
  return tex(c);
}

function topSignTex(t: Theme): THREE.CanvasTexture {
  const [c, x] = canvas(512, 160);
  x.clearRect(0, 0, 512, 160);
  x.textAlign = "center";
  x.textBaseline = "middle";
  x.font = "900 96px Arial";
  x.lineWidth = 10;
  x.strokeStyle = hex(t.neon);
  x.shadowColor = hex(t.neon);
  x.shadowBlur = 24;
  x.strokeText(t.name, 256, 84);
  x.shadowBlur = 0;
  x.fillStyle = "#ffffff";
  x.fillText(t.name, 256, 84);
  return tex(c);
}

function badgeTex(t: Theme): THREE.CanvasTexture {
  const [c, x] = canvas(256, 256);
  x.fillStyle = hex(t.neon);
  x.beginPath();
  x.arc(128, 128, 126, 0, Math.PI * 2);
  x.fill();
  x.fillStyle = "#ffffff";
  x.beginPath();
  x.arc(128, 128, 104, 0, Math.PI * 2);
  x.fill();
  star(x, 128, 132, 80, "#ffd43b");
  x.fillStyle = "#1a1a1a";
  x.beginPath();
  x.arc(110, 124, 8, 0, Math.PI * 2);
  x.arc(146, 124, 8, 0, Math.PI * 2);
  x.fill();
  x.strokeStyle = "#1a1a1a";
  x.lineWidth = 5;
  x.beginPath();
  x.arc(128, 136, 20, 0.25, Math.PI - 0.25);
  x.stroke();
  return tex(c);
}

function coinPlateTex(): THREE.CanvasTexture {
  const [c, x] = canvas(128, 256);
  x.fillStyle = "#e2b326";
  x.fillRect(0, 0, 128, 256);
  x.fillStyle = "rgba(255,255,255,0.25)";
  x.fillRect(0, 0, 128, 12);
  // coin slot
  x.fillStyle = "#111";
  x.beginPath();
  x.roundRect(54, 40, 20, 62, 6);
  x.fill();
  x.fillStyle = "#1a1a1a";
  x.font = "900 22px Arial";
  x.textAlign = "center";
  x.fillText("10 ₴", 64, 130);
  // coin return button
  x.fillStyle = "#b88a12";
  x.beginPath();
  x.arc(64, 175, 18, 0, Math.PI * 2);
  x.fill();
  x.fillStyle = "#222";
  x.fillRect(40, 214, 48, 16);
  return tex(c);
}

function billTex(): THREE.CanvasTexture {
  const [c, x] = canvas(128, 128);
  x.fillStyle = "#1b1c1f";
  x.fillRect(0, 0, 128, 128);
  x.fillStyle = "#050505";
  x.fillRect(16, 50, 96, 10);
  x.fillStyle = "#38ff6a";
  x.fillRect(16, 64, 96, 3);
  x.fillStyle = "#8a8f98";
  x.font = "700 14px Arial";
  x.textAlign = "center";
  x.fillText("₴ 20 50 100", 64, 100);
  return tex(c);
}

/** The claw: a chrome head on a cable and three hinged prongs. */
export function makeClaw(): ClawRig {
  const group = new THREE.Group();
  // chrome head: a turned profile (lathe) with a bevelled bottom and a coloured band
  const prof = [
    [0.0, -0.004], [0.034, -0.004], [0.038, 0.0], [0.04, 0.006], [0.041, 0.06], [0.044, 0.064], [0.044, 0.08],
    [0.04, 0.084], [0.028, 0.092], [0.02, 0.1], [0.018, 0.122], [0.0, 0.124],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const head = new THREE.Mesh(new THREE.LatheGeometry(prof, 48), chrome);
  group.add(head);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0425, 0.0045, 12, 48), new THREE.MeshStandardMaterial({ color: 0xd23b2b, roughness: 0.35 }));
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.07;
  group.add(ring);
  // screws round the head
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.5;
    const sc = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.002, 10), darkMetal);
    sc.rotation.z = Math.PI / 2;
    sc.rotation.y = -a;
    sc.position.set(Math.cos(a) * 0.041, 0.03, Math.sin(a) * 0.041);
    group.add(sc);
  }
  const eye = new THREE.Mesh(new THREE.TorusGeometry(0.007, 0.002, 8, 20), darkMetal);
  eye.position.y = 0.129;
  group.add(eye);
  const hinges: THREE.Object3D[] = [];
  const tips: THREE.Object3D[] = [];
  const prongMat = new THREE.MeshStandardMaterial({ color: 0xc9cdd2, metalness: 1, roughness: 0.28 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.9 });
  for (let i = 0; i < 3; i++) {
    const yaw = new THREE.Group();
    yaw.rotation.y = (i * Math.PI * 2) / 3;
    group.add(yaw);
    // a bracket under the head that each finger hangs from
    const bracket = new THREE.Mesh(new RoundedBoxGeometry(0.016, 0.014, 0.012, 3, 0.003), darkMetal);
    bracket.position.set(0, -0.006, 0.03);
    yaw.add(bracket);
    const hinge = new THREE.Group();
    hinge.position.set(0, -0.004, 0.03);
    yaw.add(hinge);
    // the finger: a flat bar with rounded ends, curved inward at the knuckle
    const upper = new THREE.Mesh(new RoundedBoxGeometry(0.011, 0.088, 0.006, 3, 0.0025), prongMat);
    upper.position.y = -0.041;
    hinge.add(upper);
    const knuckle = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.017, 16), darkMetal);
    knuckle.rotation.z = Math.PI / 2;
    hinge.add(knuckle);
    const joint = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.014, 16), prongMat);
    joint.rotation.z = Math.PI / 2;
    joint.position.y = -0.08;
    hinge.add(joint);
    const tip = new THREE.Group();
    tip.position.y = -0.08;
    tip.rotation.x = 0.6;
    hinge.add(tip);
    const lower = new THREE.Mesh(new RoundedBoxGeometry(0.0105, 0.064, 0.0058, 3, 0.0025), prongMat);
    lower.position.y = -0.031;
    tip.add(lower);
    const pad = new THREE.Mesh(new THREE.CapsuleGeometry(0.0055, 0.008, 6, 14), rubber);
    pad.rotation.z = Math.PI / 2;
    pad.position.set(0, -0.06, 0.001);
    tip.add(pad);
    hinges.push(hinge);
    tips.push(tip);
  }
  group.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) o.castShadow = true;
  });
  return { group, hinges, tips };
}

export function buildMachine(t: Theme, playable: boolean): MachineRig {
  const group = new THREE.Group();
  const neon = new THREE.MeshStandardMaterial({ color: t.neon, emissive: t.neon, emissiveIntensity: 0.9, roughness: 0.3 });
  const neonMats = [neon];
  const bodyMat = new THREE.MeshStandardMaterial({ color: t.body, metalness: 0.35, roughness: 0.45 });
  const deckMat = new THREE.MeshStandardMaterial({ color: t.deck, metalness: 0.3, roughness: 0.5 });
  const W = CAB.w, D = CAB.d, F = CAB.floor;
  const hz = D / 2;

  // ---- lower cabinet
  const front = new THREE.MeshStandardMaterial({ map: frontPanelTex(t), metalness: 0.3, roughness: 0.45, alphaTest: 0.5 });
  const sideMat = new THREE.MeshStandardMaterial({ map: sidePanelTex(t), metalness: 0.3, roughness: 0.45 });
  // the cabinet top stops 2 cm under the playfield floor: two coplanar faces z-fight and flicker
  const lower = box(W, F - 0.02, D, [sideMat, sideMat, deckMat, deckMat, front, bodyMat], 0, (F - 0.02) / 2, 0);
  // chrome corner trims soften the box like the extruded aluminium edges on real cabinets
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const e = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, F - 0.02, 20), chrome);
    e.position.set(sx * W / 2, (F - 0.02) / 2, sz * hz);
    group.add(e);
  }
  lower.receiveShadow = true;
  group.add(lower);
  // side stripes of neon along the lower edges, like the green under-glow on the screenshot
  for (const sx of [-1, 1]) {
    const s = neonStrip(F - 0.06, neon, "y");
    s.position.set(sx * (W / 2 + 0.002), F / 2, hz + 0.002);
    group.add(s);
  }
  const kick = neonStrip(W, neon, "x");
  kick.position.set(0, 0.05, hz + 0.004);
  group.add(kick);
  // casters
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const w = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.02, 24), blackPlastic);
    w.rotation.z = Math.PI / 2;
    w.position.set(sx * (W / 2 - 0.06), -0.0, sz * (hz - 0.06));
    group.add(w);
  }

  // LED ring
  const ring = new THREE.Mesh(new THREE.CircleGeometry(0.12, 40), lit(ringTex(t), 0.9));
  ring.position.set(0.07, 0.36, hz + 0.003);
  group.add(ring);

  // prize flap: dark recess with a smoked plastic flap, right under the chute
  const flapX = (CHUTE.x0 + CHUTE.x1) / 2;
  const flapGlass = new THREE.Mesh(
    new THREE.PlaneGeometry(0.17, 0.16),
    new THREE.MeshPhysicalMaterial({ color: 0x223344, transparent: true, opacity: 0.3, roughness: 0.15, depthWrite: false }),
  );
  flapGlass.position.set(flapX, 0.4, hz + 0.0115);
  flapGlass.renderOrder = 8;
  group.add(flapGlass);
  // the prize box behind the flap: open toward the player so the prize shows through
  const boxMat = new THREE.MeshStandardMaterial({ color: 0x14161a, roughness: 0.9, side: THREE.BackSide });
  const prizeBox = box(0.2, 0.2, 0.24, boxMat, flapX, 0.4, hz - 0.12);
  group.add(prizeBox);
  // a proper frame made of four bars, so the window is see-through
  const bars: [number, number, number, number][] = [
    [0.2, 0.02, flapX, 0.49], [0.2, 0.02, flapX, 0.31], [0.02, 0.2, flapX - 0.095, 0.4], [0.02, 0.2, flapX + 0.095, 0.4],
  ];
  for (const [w, h, x, y] of bars) group.add(box(w, h, 0.016, darkMetal, x, y, hz + 0.006));
  const flapLabel = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.03), lit(signLabel("ПРИЗ ▼", t), 0.6));
  flapLabel.position.set(flapX, 0.53, hz + 0.003);
  group.add(flapLabel);

  // coin acceptor plate and bill acceptor on the right
  const coinPlate = box(0.075, 0.15, 0.02, [darkMetal, darkMetal, darkMetal, darkMetal, new THREE.MeshStandardMaterial({ map: coinPlateTex(), metalness: 0.6, roughness: 0.35 }), darkMetal], 0.27, 0.6, hz + 0.01);
  group.add(coinPlate);
  const coinSlot = new THREE.Mesh(new THREE.PlaneGeometry(0.075, 0.15), new THREE.MeshBasicMaterial({ visible: false }));
  coinSlot.position.set(0.27, 0.6, hz + 0.025);
  coinSlot.name = "coinSlot";
  group.add(coinSlot);
  const bill = box(0.1, 0.1, 0.03, [darkMetal, darkMetal, darkMetal, darkMetal, new THREE.MeshStandardMaterial({ map: billTex(), roughness: 0.5 }), darkMetal], 0.27, 0.43, hz + 0.015);
  group.add(bill);

  // ---- control deck
  const deck = new THREE.Mesh(new RoundedBoxGeometry(0.64, 0.075, 0.18, 4, 0.02), deckMat);
  deck.position.set(0, F - 0.02, hz + 0.075);
  deck.castShadow = true;
  group.add(deck);
  const deckTop = box(0.6, 0.006, 0.15, new THREE.MeshStandardMaterial({ map: deckTopTex(t), roughness: 0.6 }), 0, F + 0.017, hz + 0.075);
  group.add(deckTop);
  const deckNeon = neonStrip(0.62, neon, "x");
  deckNeon.position.set(0, F - 0.055, hz + 0.16);
  group.add(deckNeon);
  // joystick
  const stick = new THREE.Group();
  stick.position.set(-0.1, F + 0.02, hz + 0.08);
  group.add(stick);
  const boot = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.026, 0.02, 32), blackPlastic);
  boot.position.y = 0.01;
  group.add(boot);
  boot.position.add(stick.position);
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.075, 16), chrome);
  shaft.position.y = 0.037;
  stick.add(shaft);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.019, 32, 24), new THREE.MeshPhysicalMaterial({ color: 0xe0242e, roughness: 0.15, clearcoat: 1 }));
  ball.position.y = 0.078;
  stick.add(ball);
  // button
  const btnBase = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.036, 0.012, 40), blackPlastic);
  btnBase.position.set(0.1, F + 0.026, hz + 0.08);
  group.add(btnBase);
  const button = new THREE.Mesh(
    new THREE.SphereGeometry(0.028, 40, 16, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshPhysicalMaterial({ color: 0x3aa0ff, emissive: 0x1a5cff, emissiveIntensity: 0.6, roughness: 0.1, transparent: true, opacity: 0.92, clearcoat: 1 }),
  );
  button.position.set(0.1, F + 0.031, hz + 0.08);
  button.scale.y = 0.65;
  group.add(button);

  // credit display: a small LED screen on the deck
  const [dc, dx] = canvas(256, 96);
  const dTex = tex(dc);
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 0.056), new THREE.MeshBasicMaterial({ map: dTex, toneMapped: false }));
  screen.position.set(0.0, F + 0.05, hz + 0.004);
  const screenBox = box(0.17, 0.07, 0.03, darkMetal, 0, F + 0.05, hz - 0.012);
  group.add(screenBox);
  group.add(screen);
  screen.position.z = hz + 0.0045;
  // the screen sits on a riser above the deck at the glass line
  screen.position.y = F + 0.065;
  screenBox.position.y = F + 0.065;
  screen.position.x = 0.21;
  screenBox.position.x = 0.21;

  // ---- glass box
  const G = CAB.glassTop - F;
  const gy = F + G / 2;
  const post = (x: number, z: number) => {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, G, 24), chrome);
    p.position.set(x, gy, z);
    group.add(p);
  };
  post(-W / 2 + 0.015, hz - 0.015);
  post(W / 2 - 0.015, hz - 0.015);
  post(-W / 2 + 0.015, -hz + 0.015);
  post(W / 2 - 0.015, -hz + 0.015);
  const glassF = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.03, G), glassMat);
  glassF.position.set(0, gy, IN.z1 + 0.012);
  glassF.renderOrder = 10;
  group.add(glassF);
  for (const sx of [-1, 1]) {
    const gs = new THREE.Mesh(new THREE.PlaneGeometry(D - 0.03, G), glassMat);
    gs.rotation.y = Math.PI / 2;
    gs.position.set(sx * (IN.x1 + 0.012), gy, 0);
    gs.renderOrder = 10;
    group.add(gs);
    // vertical neon on the front posts, the brightest line on every machine
    const n = neonStrip(G, neon, "y");
    n.position.set(sx * (W / 2 - 0.002), gy, hz - 0.002);
    group.add(n);
  }
  // glass bottom rail
  const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, W - 0.02, 24), chrome);
  rail.rotation.z = Math.PI / 2;
  rail.position.set(0, F + 0.014, hz - 0.015);
  group.add(rail);
  // back panel art
  const back = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.03, G), new THREE.MeshStandardMaterial({ map: backArtTex(t), roughness: 0.7, emissive: 0xffffff, emissiveMap: null, emissiveIntensity: 0 }));
  back.position.set(0, gy, IN.z0 - 0.005);
  group.add(back);
  group.add(box(W, G, 0.02, bodyMat, 0, gy, -hz + 0.01));
  // playfield floor: white plastic sheet
  const floorMat = new THREE.MeshStandardMaterial({ color: 0xeef0f2, roughness: 0.5 });
  const fl = box(W - 0.02, 0.01, D - 0.02, floorMat, 0, F + 0.005, 0);
  fl.receiveShadow = true;
  fl.visible = false;
  group.add(fl);
  // floor with the chute hole, built from two slabs
  const fa = box(IN.x1 - IN.x0, 0.01, CHUTE.z0 - IN.z0, floorMat, 0, F - 0.005, (IN.z0 + CHUTE.z0) / 2);
  const fb = box(IN.x1 - CHUTE.x1, 0.01, IN.z1 - CHUTE.z0, floorMat, (CHUTE.x1 + IN.x1) / 2, F - 0.005, (CHUTE.z0 + IN.z1) / 2);
  fa.receiveShadow = fb.receiveShadow = true;
  group.add(fa, fb);
  // chute: acrylic fence and a dark shaft
  const fence1 = new THREE.Mesh(new THREE.PlaneGeometry(IN.z1 - CHUTE.z0, CHUTE.wallH), acrylicMat);
  fence1.rotation.y = Math.PI / 2;
  fence1.position.set(CHUTE.x1, F + CHUTE.wallH / 2, (CHUTE.z0 + IN.z1) / 2);
  const fence2 = new THREE.Mesh(new THREE.PlaneGeometry(CHUTE.x1 - CHUTE.x0, CHUTE.wallH), acrylicMat);
  fence2.position.set((CHUTE.x0 + CHUTE.x1) / 2, F + CHUTE.wallH / 2, CHUTE.z0);
  fence1.renderOrder = fence2.renderOrder = 9;
  group.add(fence1, fence2);
  const rim = new THREE.MeshStandardMaterial({ color: t.neon, emissive: t.neon, emissiveIntensity: 0.6 });
  const r1 = box(0.008, 0.008, IN.z1 - CHUTE.z0, rim, CHUTE.x1, F + CHUTE.wallH, (CHUTE.z0 + IN.z1) / 2);
  const r2 = box(CHUTE.x1 - CHUTE.x0, 0.008, 0.008, rim, (CHUTE.x0 + CHUTE.x1) / 2, F + CHUTE.wallH, CHUTE.z0);
  group.add(r1, r2);
  neonMats.push(rim);
  const shaftMat = new THREE.MeshStandardMaterial({ color: 0x1a1c20, roughness: 0.8, side: THREE.DoubleSide });
  const sh = F - CHUTE.bottom;
  const s1 = new THREE.Mesh(new THREE.PlaneGeometry(IN.z1 - CHUTE.z0, sh), shaftMat);
  s1.rotation.y = Math.PI / 2;
  s1.position.set(CHUTE.x1, CHUTE.bottom + sh / 2, (CHUTE.z0 + IN.z1) / 2);
  const s2 = new THREE.Mesh(new THREE.PlaneGeometry(CHUTE.x1 - CHUTE.x0, sh), shaftMat);
  s2.position.set((CHUTE.x0 + CHUTE.x1) / 2, CHUTE.bottom + sh / 2, CHUTE.z0);
  const s3 = new THREE.Mesh(new THREE.PlaneGeometry(CHUTE.x1 - CHUTE.x0 + 0.03, IN.z1 - CHUTE.z0 + 0.03), shaftMat);
  s3.rotation.x = -Math.PI / 2;
  s3.position.set((CHUTE.x0 + CHUTE.x1) / 2, CHUTE.bottom, (CHUTE.z0 + IN.z1) / 2);
  group.add(s1, s2, s3);


  // display shelves at the back, behind clear acrylic
  const shelfSlots: THREE.Vector3[] = [];
  const shelfMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.1, transparent: true, opacity: 0.55 });
  for (const sy of [F + 0.33, F + 0.6]) {
    const sb = box(W - 0.05, 0.008, IN.shelfWall - IN.z0, shelfMat, 0, sy, (IN.z0 + IN.shelfWall) / 2);
    group.add(sb);
    for (let i = 0; i < 6; i++) shelfSlots.push(new THREE.Vector3(-0.3 + i * 0.12, sy + 0.004, (IN.z0 + IN.shelfWall) / 2 + 0.005));
  }
  const shelfWall = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.04, G * 0.86), acrylicMat);
  shelfWall.position.set(0, F + (G * 0.86) / 2, IN.shelfWall);
  shelfWall.renderOrder = 9;
  group.add(shelfWall);

  // ---- top: frame band, header, lit sign
  const frameTop = new THREE.Mesh(new RoundedBoxGeometry(W, 0.1, D, 4, 0.01), bodyMat);
  frameTop.position.set(0, CAB.glassTop + 0.05, 0);
  group.add(frameTop);
  const band = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.02, 0.085), lit(bandTex(t), 1.1));
  band.position.set(0, CAB.glassTop + 0.05, hz + 0.002);
  group.add(band);
  const topBand = neonStrip(W, neon, "x");
  topBand.position.set(0, CAB.glassTop + 0.002, hz + 0.004);
  group.add(topBand);
  // white LED light box under the roof
  const ledPanel = box(W - 0.1, 0.01, D - 0.2, new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.55 }), 0, CAB.glassTop - 0.012, 0);
  group.add(ledPanel);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.19), new THREE.MeshBasicMaterial({ map: topSignTex(t), transparent: true, color: 0xb8b8b8 }));
  sign.position.set(0.08, CAB.glassTop + 0.2, hz - 0.12);
  group.add(sign);
  const signBack = new THREE.Mesh(new RoundedBoxGeometry(0.7, 0.2, 0.05, 4, 0.015), darkMetal);
  signBack.position.set(0.08, CAB.glassTop + 0.18, hz - 0.15);
  group.add(signBack);
  const badge = new THREE.Mesh(new THREE.CircleGeometry(0.075, 32), lit(badgeTex(t), 0.8));
  badge.position.set(-0.28, CAB.glassTop + 0.2, hz - 0.11);
  group.add(badge);

  // LED strips along the inside top edges
  const ledMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.7 });
  for (const sx of [-1, 1]) {
    const l = box(0.01, 0.01, D - 0.1, ledMat, sx * (IN.x1 - 0.01), CAB.glassTop - 0.02, 0);
    group.add(l);
  }
  const ledF = box(W - 0.08, 0.01, 0.01, ledMat, 0, CAB.glassTop - 0.02, IN.z1 - 0.01);
  group.add(ledF);

  // glass glare: a faint diagonal streak so the front reads as glass
  const glare = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.04, CAB.glassTop - F), new THREE.MeshBasicMaterial({ map: glareTex(), transparent: true, opacity: 0.07, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
  glare.position.set(0, F + (CAB.glassTop - F) / 2, IN.z1 + 0.014);
  glare.renderOrder = 11;
  group.add(glare);

  // chaser bulbs around the top sign
  const bulbs: THREE.MeshStandardMaterial[] = [];
  const bulbGeo = new THREE.SphereGeometry(0.009, 14, 10);
  const bw = 0.7, bh = 0.2, by = CAB.glassTop + 0.18, bz = hz - 0.12;
  const per: [number, number][] = [];
  for (let i = 0; i <= 12; i++) per.push([-bw / 2 + (i / 12) * bw, bh / 2]);
  for (let i = 1; i <= 3; i++) per.push([bw / 2, bh / 2 - (i / 4) * bh]);
  for (let i = 0; i <= 12; i++) per.push([bw / 2 - (i / 12) * bw, -bh / 2]);
  for (let i = 1; i <= 3; i++) per.push([-bw / 2, -bh / 2 + (i / 4) * bh]);
  for (const [px, py] of per) {
    const m = new THREE.MeshStandardMaterial({ color: 0xfff1c0, emissive: 0xffd77a, emissiveIntensity: 2 });
    const b = new THREE.Mesh(bulbGeo, m);
    b.position.set(0.08 + px, by + py, bz + 0.03);
    group.add(b);
    bulbs.push(m);
  }

  // coloured light from the neon spills onto the floor in front
  const floorGlow = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1.1), new THREE.MeshBasicMaterial({ map: glowTex(), color: t.neon, transparent: true, opacity: 0.08, depthWrite: false, blending: THREE.AdditiveBlending }));
  floorGlow.rotation.x = -Math.PI / 2;
  floorGlow.position.set(0, 0.003, hz + 0.35);
  group.add(floorGlow);
  const spill = new THREE.PointLight(t.neon, 0.35, 1.8, 1.8);
  spill.position.set(0, 0.35, hz + 0.25);
  group.add(spill);

  let interiorLight: THREE.SpotLight | null = null;
  if (playable) {
    // a soft front fill so the toys' faces are lit, not only their tops
    const fill = new THREE.PointLight(0xfff4e8, 0.7, 1.4, 1.5);
    fill.position.set(0, CAB.glassTop - 0.08, IN.z1 - 0.05);
    group.add(fill);
    interiorLight = new THREE.SpotLight(0xffffff, 2.6, 2.0, 0.95, 0.6, 1.2);
    interiorLight.position.set(0, CAB.glassTop - 0.03, 0.12);
    interiorLight.target.position.set(0, F, 0.02);
    interiorLight.castShadow = true;
    interiorLight.shadow.mapSize.set(1024, 1024);
    interiorLight.shadow.camera.near = 0.3;
    interiorLight.shadow.camera.far = 1.4;
    interiorLight.shadow.bias = -0.0015;
    interiorLight.shadow.normalBias = 0.01;
    group.add(interiorLight, interiorLight.target);
  }

  // ---- gantry: two rails along z, a beam across, a trolley and the cable
  const railY = GANTRY.y;
  for (const sx of [-1, 1]) {
    const r = new THREE.Mesh(new RoundedBoxGeometry(0.025, 0.025, D - 0.06, 3, 0.005), darkMetal);
    r.position.set(sx * (IN.x1 - 0.02), railY + 0.02, 0);
    group.add(r);
  }
  const beam = new THREE.Group();
  beam.add(new THREE.Mesh(new RoundedBoxGeometry(W - 0.06, 0.022, 0.03, 3, 0.005), chrome));
  beam.position.y = railY + 0.02;
  group.add(beam);
  const trolley = new THREE.Group();
  const tb = new THREE.Mesh(new RoundedBoxGeometry(0.07, 0.04, 0.06, 3, 0.008), darkMetal);
  trolley.add(tb);
  trolley.position.y = railY;
  group.add(trolley);
  const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.0018, 0.0018, 1, 10), new THREE.MeshStandardMaterial({ color: 0x9aa0a8, metalness: 0.9, roughness: 0.4 }));
  cable.castShadow = true;
  group.add(cable);
  const claw = makeClaw();
  group.add(claw.group);

  // the display starts blank
  dx.fillStyle = "#000";
  dx.fillRect(0, 0, 256, 96);
  dTex.needsUpdate = true;

  group.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && m.material !== glassMat && m.material !== acrylicMat) m.receiveShadow = true;
  });

  return {
    group, claw, cable, trolley, beam, stick, button, coinSlot,
    display: { ctx: dx, tex: dTex, canvas: dc },
    neonMats, interiorLight, shelfSlots, bulbs, floorGlow,
  };
}

function sidePanelTex(t: Theme): THREE.CanvasTexture {
  const [c, x] = canvas(512, 512);
  x.fillStyle = hex(t.body);
  x.fillRect(0, 0, 512, 512);
  const g = x.createLinearGradient(0, 0, 512, 512);
  g.addColorStop(0, "rgba(255,255,255,0.15)");
  g.addColorStop(1, "rgba(0,0,0,0.12)");
  x.fillStyle = g;
  x.fillRect(0, 0, 512, 512);
  // a printed wave of the neon colour with stars, like the vinyl wraps on real cabinets
  x.fillStyle = hex(t.neon);
  x.globalAlpha = 0.85;
  x.beginPath();
  x.moveTo(0, 360);
  x.bezierCurveTo(140, 300, 300, 430, 512, 340);
  x.lineTo(512, 512);
  x.lineTo(0, 512);
  x.fill();
  x.globalAlpha = 1;
  for (let i = 0; i < 9; i++) star(x, 40 + ((i * 137) % 440), 60 + ((i * 89) % 240), 10 + (i % 3) * 8, "rgba(255,255,255,0.55)");
  x.save();
  x.translate(256, 190);
  x.rotate(-0.08);
  x.fillStyle = "#ffffff";
  x.strokeStyle = hex(t.deck);
  x.lineWidth = 10;
  x.font = "900 86px Arial";
  x.textAlign = "center";
  x.strokeText(t.name, 0, 0);
  x.fillText(t.name, 0, 0);
  x.restore();
  return tex(c);
}

function glareTex(): THREE.CanvasTexture {
  const [c, x] = canvas(256, 256);
  x.clearRect(0, 0, 256, 256);
  for (const [o, w, a] of [[40, 50, 0.5], [120, 16, 0.35], [180, 8, 0.25]] as const) {
    const g = x.createLinearGradient(o, 0, o + w, 0);
    g.addColorStop(0, "rgba(255,255,255,0)");
    g.addColorStop(0.5, `rgba(255,255,255,${a})`);
    g.addColorStop(1, "rgba(255,255,255,0)");
    x.save();
    x.translate(128, 128);
    x.rotate(-0.5);
    x.translate(-128, -128);
    x.fillStyle = g;
    x.fillRect(o, -80, w, 420);
    x.restore();
  }
  return tex(c);
}

/** Animate the chaser bulbs: a running light, then everything blinks. */
export function animateBulbs(bulbs: THREE.MeshStandardMaterial[], t: number, excited: boolean): void {
  const n = bulbs.length;
  const run = Math.floor(t * (excited ? 22 : 9));
  for (let i = 0; i < n; i++) {
    let on: number;
    if (excited) on = (run + i) % 3 === 0 ? 1 : 0.15;
    else on = ((run - i) % n + n) % n < 4 ? 1 : 0.25;
    bulbs[i].emissiveIntensity = 0.15 + on * 0.9;
  }
}

function signLabel(text: string, t: Theme): THREE.CanvasTexture {
  const [c, x] = canvas(256, 48);
  x.fillStyle = "#111";
  x.fillRect(0, 0, 256, 48);
  x.fillStyle = hex(t.neon);
  x.font = "900 30px Arial";
  x.textAlign = "center";
  x.textBaseline = "middle";
  x.fillText(text, 128, 26);
  return tex(c);
}

function deckTopTex(t: Theme): THREE.CanvasTexture {
  const [c, x] = canvas(512, 128);
  x.fillStyle = hex(t.deck);
  x.fillRect(0, 0, 512, 128);
  x.fillStyle = "rgba(255,255,255,0.12)";
  x.font = "700 18px Arial";
  x.textAlign = "center";
  x.fillText("◀ ▲ ▼ ▶", 85, 110);
  x.fillText("ХАП!", 427, 110);
  x.strokeStyle = hex(t.neon);
  x.globalAlpha = 0.6;
  x.lineWidth = 3;
  x.strokeRect(6, 6, 500, 116);
  return tex(c);
}

/** Draw the LED credit display. */
export function drawDisplay(d: MachineRig["display"], top: string, bottom: string, color = "#ff3b2f"): void {
  const x = d.ctx;
  x.fillStyle = "#070303";
  x.fillRect(0, 0, 256, 96);
  // LED dot grid
  x.fillStyle = "rgba(255,60,40,0.06)";
  for (let i = 0; i < 256; i += 4) for (let j = 0; j < 96; j += 4) x.fillRect(i, j, 2, 2);
  x.fillStyle = color;
  x.shadowColor = color;
  x.shadowBlur = 8;
  x.textAlign = "center";
  x.textBaseline = "middle";
  x.font = "700 30px 'Courier New', monospace";
  x.fillText(top, 128, 30);
  x.font = "700 26px 'Courier New', monospace";
  x.fillText(bottom, 128, 70);
  x.shadowBlur = 0;
  d.tex.needsUpdate = true;
}
