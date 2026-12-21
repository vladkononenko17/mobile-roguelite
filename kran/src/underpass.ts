import * as THREE from "three";
import { canvas, ceilingTex, floorGranite, glowTex, rng, signTex, tex, wallBand, wallTiles } from "./textures.ts";

/**
 * A Kyiv pedestrian underpass: cream glazed tiles with a brown band, worn granite floor,
 * fluorescent tubes, a kiosk row opposite, stairs up to daylight at one end.
 * The back wall is at z = -0.6; the machines stand against it.
 */

export interface Underpass {
  group: THREE.Group;
  update(t: number): void;
}

const X0 = -9, X1 = 11, ZB = -0.62, ZF = 3.6, H = 2.85;

export function buildUnderpass(): Underpass {
  const g = new THREE.Group();
  const r = rng(5);

  // floor
  const ft = floorGranite();
  ft.repeat.set((X1 - X0) / 1.2, (ZF - ZB) / 1.2);
  ft.wrapS = ft.wrapT = THREE.RepeatWrapping;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(X1 - X0, ZF - ZB), new THREE.MeshStandardMaterial({ map: ft, roughness: 0.55, metalness: 0.05 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.set((X0 + X1) / 2, 0, (ZB + ZF) / 2);
  floor.receiveShadow = true;
  g.add(floor);

  // walls
  const wt = wallTiles();
  wt.wrapS = wt.wrapT = THREE.RepeatWrapping;
  wt.repeat.set((X1 - X0) / 1.0, (H - 0.35) / 1.0);
  const wallMat = new THREE.MeshStandardMaterial({ map: wt, roughness: 0.35, metalness: 0.05 });
  const bt = wallBand();
  bt.wrapS = bt.wrapT = THREE.RepeatWrapping;
  bt.repeat.set((X1 - X0) / 0.5, 0.35 / 0.5);
  const bandMat = new THREE.MeshStandardMaterial({ map: bt, roughness: 0.4 });
  for (const [z, ry] of [[ZB, 0], [ZF, Math.PI]] as const) {
    const w = new THREE.Mesh(new THREE.PlaneGeometry(X1 - X0, H - 0.35), wallMat);
    w.position.set((X0 + X1) / 2, 0.35 + (H - 0.35) / 2, z);
    w.rotation.y = ry;
    w.receiveShadow = true;
    g.add(w);
    const b = new THREE.Mesh(new THREE.PlaneGeometry(X1 - X0, 0.35), bandMat);
    b.position.set((X0 + X1) / 2, 0.175, z + (ry ? -0.001 : 0.001));
    b.rotation.y = ry;
    g.add(b);
  }

  // ceiling
  const ct = ceilingTex();
  ct.repeat.set((X1 - X0) / 0.6, (ZF - ZB) / 0.6);
  ct.wrapS = ct.wrapT = THREE.RepeatWrapping;
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(X1 - X0, ZF - ZB), new THREE.MeshStandardMaterial({ map: ct, roughness: 0.9 }));
  ceil.rotation.x = Math.PI / 2;
  ceil.position.set((X0 + X1) / 2, H, (ZB + ZF) / 2);
  g.add(ceil);

  // fluorescent tubes: one of them flickers, as it always does
  const tubeMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xe9f2ff, emissiveIntensity: 2.4 });
  const tubeBad = tubeMat.clone();
  const housing = new THREE.MeshStandardMaterial({ color: 0xb7b4ad, roughness: 0.6, metalness: 0.4 });
  const glow = glowTex();
  const tubes: { mat: THREE.MeshStandardMaterial; light: THREE.PointLight | null; sprite: THREE.Sprite }[] = [];
  for (let x = X0 + 1; x <= X1 - 1; x += 2.5) {
    const bad = Math.abs(x - 6) < 1.3;
    const m = bad ? tubeBad : tubeMat;
    const box = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.05, 0.16), housing);
    box.position.set(x, H - 0.03, 1.35);
    g.add(box);
    for (const dz of [-0.04, 0.04]) {
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 1.22, 8), m);
      tube.rotation.z = Math.PI / 2;
      tube.position.set(x, H - 0.065, 1.35 + dz);
      g.add(tube);
    }
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0xdfeaff, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending }));
    sp.scale.set(2.2, 0.6, 1);
    sp.position.set(x, H - 0.08, 1.35);
    g.add(sp);
    let light: THREE.PointLight | null = null;
    if (Math.abs(x) < 4.5) {
      light = new THREE.PointLight(0xe6efff, bad ? 1.5 : 2.4, 6.5, 1.6);
      light.position.set(x, H - 0.25, 1.4);
      g.add(light);
    }
    tubes.push({ mat: m, light, sprite: sp });
  }

  // stairs up to the street at the left end, with daylight pouring in
  const stepMat = new THREE.MeshStandardMaterial({ color: 0x77736e, roughness: 0.7 });
  const edgeMat = new THREE.MeshStandardMaterial({ color: 0xd9b23a, roughness: 0.5 });
  for (let i = 0; i < 14; i++) {
    const s = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.16, ZF - ZB - 0.6), stepMat);
    s.position.set(X0 + 0.9 - i * 0.3, 0.08 + i * 0.16, (ZB + ZF) / 2);
    s.receiveShadow = true;
    g.add(s);
    const e = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.02, ZF - ZB - 0.6), edgeMat);
    e.position.set(X0 + 0.9 - i * 0.3 + 0.13, 0.17 + i * 0.16, (ZB + ZF) / 2);
    g.add(e);
  }
  const day = new THREE.Mesh(new THREE.PlaneGeometry(ZF - ZB, 3), new THREE.MeshBasicMaterial({ color: 0xcfe6ff }));
  day.rotation.y = Math.PI / 2;
  day.position.set(X0 - 3.4, 2.6, (ZB + ZF) / 2);
  g.add(day);
  const dayLight = new THREE.PointLight(0xd8ecff, 6, 7, 1.4);
  dayLight.position.set(X0 - 0.5, 2.2, 1.5);
  g.add(dayLight);
  // handrails
  const rail = new THREE.MeshStandardMaterial({ color: 0x5b5f63, metalness: 0.9, roughness: 0.35 });
  for (const z of [ZB + 0.15, ZF - 0.15]) {
    const len = 4.6;
    const hr = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, len, 8), rail);
    hr.rotation.z = Math.PI / 2 + Math.atan2(0.16, 0.3);
    hr.position.set(X0 - 1.0, 1.95, z);
    g.add(hr);
  }
  // side walls closing the corridor
  const endR = new THREE.Mesh(new THREE.PlaneGeometry(ZF - ZB, H), new THREE.MeshStandardMaterial({ color: 0x1a1a1c }));
  endR.rotation.y = -Math.PI / 2;
  endR.position.set(X1, H / 2, (ZB + ZF) / 2);
  g.add(endR);
  const endL = new THREE.Mesh(new THREE.PlaneGeometry(ZF - ZB, 6), wallMat);
  endL.rotation.y = Math.PI / 2;
  endL.position.set(X0 - 4, 3, (ZB + ZF) / 2);
  endL.visible = false;
  g.add(endL);

  // signs and posters on the back wall
  const poster = (w: number, h: number, t: THREE.Texture, x: number, y: number, z: number, ry = 0) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: t, roughness: 0.8 }));
    m.position.set(x, y, z);
    m.rotation.y = ry;
    g.add(m);
    return m;
  };
  poster(0.6, 0.8, posterTex("РЕМОНТ ТЕЛЕФОНІВ", "заміна скла • акумулятори", "#1d5fd1", "→ 20 м"), -2.0, 1.55, ZB + 0.005);
  poster(0.5, 0.7, posterTex("КОНЦЕРТ", "суботa • 19:00", "#c83a3a", "квитки в касі"), 2.3, 1.6, ZB + 0.005);
  poster(0.5, 0.7, posterTex("ЗДАМ КВАРТИРУ", "поруч з метро", "#ffffff", "тел. на відривних"), 3.0, 1.45, ZB + 0.005);
  poster(1.6, 0.3, signTex(512, 96, "#0f3f8c", "#ffffff", ["ВИХІД ДО ВУЛИЦІ ←"], { border: "#ffffff" }), -4.8, 2.45, ZB + 0.005);
  poster(1.6, 0.3, signTex(512, 96, "#0f3f8c", "#ffffff", ["→ ДО МЕТРО"], { border: "#ffffff" }), 5.2, 2.45, ZB + 0.005);

  // kiosk row on the opposite wall
  const kiosk = (x: number, name: string, bg: string, open: boolean) => {
    const k = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.3, 0.5), new THREE.MeshStandardMaterial({ color: 0x3d4248, metalness: 0.5, roughness: 0.5 }));
    body.position.y = 1.15;
    k.add(body);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.28), new THREE.MeshStandardMaterial({ map: signTex(512, 110, bg, "#ffffff", [name]), emissive: 0xffffff, emissiveMap: signTex(512, 110, bg, "#ffffff", [name]), emissiveIntensity: 0.7 }));
    sign.position.set(0, 2.1, -0.252);
    sign.rotation.y = Math.PI;
    k.add(sign);
    const win = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.1), open
      ? new THREE.MeshStandardMaterial({ map: shopWindowTex(name, r), emissive: 0xffffff, emissiveMap: shopWindowTex(name, r), emissiveIntensity: 0.55 })
      : new THREE.MeshStandardMaterial({ map: shutterTex(), roughness: 0.6, metalness: 0.5 }));
    win.position.set(0, 1.35, -0.252);
    win.rotation.y = Math.PI;
    k.add(win);
    k.position.set(x, 0, ZF - 0.26);
    g.add(k);
  };
  kiosk(-3.2, "КАВА З СОБОЮ", "#6b3b1f", true);
  kiosk(-1.6, "КВІТИ", "#2c8a4b", true);
  kiosk(0.1, "ПРЕСА • СІМ-КАРТИ", "#244a9c", false);
  kiosk(1.8, "ЧОХЛИ • ЗАРЯДКИ", "#8a2c6a", true);
  kiosk(3.5, "ВИПІЧКА", "#c7682b", true);

  // a drinks vending machine next to the claw machines
  const vend = new THREE.Group();
  const vb = new THREE.Mesh(new THREE.BoxGeometry(0.75, 1.85, 0.7), new THREE.MeshStandardMaterial({ color: 0xb2232a, metalness: 0.4, roughness: 0.45 }));
  vb.position.y = 0.925;
  vend.add(vb);
  const vf = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 1.2), new THREE.MeshStandardMaterial({ map: vendTex(), emissive: 0xffffff, emissiveMap: vendTex(), emissiveIntensity: 0.6 }));
  vf.position.set(-0.08, 1.15, 0.352);
  vend.add(vf);
  vend.position.set(-1.05, 0, ZB + 0.38);
  g.add(vend);

  // a bin and some litter
  const bin = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.17, 0.6, 16, 1, true), new THREE.MeshStandardMaterial({ color: 0x3a4a3a, metalness: 0.5, roughness: 0.6, side: THREE.DoubleSide }));
  bin.position.set(2.0, 0.3, ZB + 0.3);
  g.add(bin);
  const ticket = new THREE.Mesh(new THREE.PlaneGeometry(0.06, 0.03), new THREE.MeshStandardMaterial({ color: 0xe8e0c8 }));
  ticket.rotation.set(-Math.PI / 2, 0, 0.6);
  ticket.position.set(0.55, 0.002, 0.95);
  g.add(ticket);

  const hemi = new THREE.HemisphereLight(0xdfe6f0, 0x4a4036, 0.55);
  g.add(hemi);

  let flick = 0;
  return {
    group: g,
    update(t: number) {
      // the bad tube: mostly on, sometimes stutters
      flick -= 1;
      const bad = tubes.find((u) => u.mat === tubeBad);
      if (!bad) return;
      let on = 1;
      const ph = t % 9;
      if (ph > 7.2 && ph < 8.1) on = Math.sin(t * 60) > 0.2 ? 1 : 0.08;
      tubeBad.emissiveIntensity = 2.4 * on;
      bad.sprite.material.opacity = 0.35 * on;
      if (bad.light) bad.light.intensity = 1.5 * on;
    },
  };
}

function posterTex(title: string, sub: string, bg: string, foot: string): THREE.CanvasTexture {
  const [c, x] = canvas(256, 340);
  x.fillStyle = bg;
  x.fillRect(0, 0, 256, 340);
  const dark = bg === "#ffffff";
  x.fillStyle = dark ? "#111" : "#fff";
  x.textAlign = "center";
  x.font = "900 30px Arial";
  const words = title.split(" ");
  words.forEach((w, i) => x.fillText(w, 128, 70 + i * 36));
  x.font = "600 18px Arial";
  x.fillText(sub, 128, 200);
  x.font = "700 20px Arial";
  x.fillText(foot, 128, 290);
  if (dark) {
    // tear-off strips
    x.strokeStyle = "#999";
    for (let i = 0; i < 9; i++) {
      x.beginPath();
      x.moveTo(8 + i * 27, 310);
      x.lineTo(8 + i * 27, 340);
      x.stroke();
    }
  }
  // wear
  x.fillStyle = "rgba(0,0,0,0.12)";
  x.fillRect(0, 330, 256, 10);
  return tex(c);
}

function shutterTex(): THREE.CanvasTexture {
  const [c, x] = canvas(128, 128);
  for (let i = 0; i < 128; i += 8) {
    x.fillStyle = i % 16 ? "#8a8e92" : "#9da1a5";
    x.fillRect(0, i, 128, 8);
    x.fillStyle = "rgba(0,0,0,0.25)";
    x.fillRect(0, i + 7, 128, 1);
  }
  x.fillStyle = "rgba(20,20,20,0.5)";
  x.font = "700 14px Arial";
  x.fillText("ЗАЧИНЕНО", 26, 70);
  return tex(c);
}

function shopWindowTex(name: string, r: () => number): THREE.CanvasTexture {
  const [c, x] = canvas(256, 240);
  x.fillStyle = "#f3eee2";
  x.fillRect(0, 0, 256, 240);
  for (let row = 0; row < 3; row++) {
    x.fillStyle = "#b9b2a4";
    x.fillRect(0, 70 + row * 70, 256, 4);
    for (let i = 0; i < 9; i++) {
      x.fillStyle = `hsl(${(r() * 360) | 0},60%,${45 + r() * 20}%)`;
      const w = 14 + r() * 12, h = 20 + r() * 40;
      x.fillRect(6 + i * 28, 70 + row * 70 - h, w, h);
    }
  }
  x.fillStyle = "rgba(0,0,0,0.6)";
  x.font = "700 14px Arial";
  x.fillText(name.toLowerCase(), 8, 232);
  return tex(c);
}

function vendTex(): THREE.CanvasTexture {
  const [c, x] = canvas(128, 300);
  x.fillStyle = "#e9eef3";
  x.fillRect(0, 0, 128, 300);
  const cols = ["#2b7de9", "#e23b3b", "#f1b72a", "#3bb34a", "#8b4bd6"];
  for (let row = 0; row < 6; row++) {
    for (let i = 0; i < 4; i++) {
      x.fillStyle = cols[(row + i) % cols.length];
      x.fillRect(10 + i * 28, 12 + row * 46, 18, 34);
      x.fillStyle = "#333";
      x.font = "10px Arial";
      x.fillText(`${row}${i}`, 12 + i * 28, 56 + row * 46);
    }
  }
  return tex(c);
}
