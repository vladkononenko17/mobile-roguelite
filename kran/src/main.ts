import "./kran.css";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { Sound } from "./audio.ts";
import { CAB, COIN, PRICE } from "./dims.ts";
import { ClawGame, shelfToys, staticPile, type Input, type Toy } from "./game.ts";
import { THEME_MAIN, THEME_NEIGHBOUR, animateBulbs, buildMachine, drawDisplay } from "./machine.ts";
import { plushBump } from "./textures.ts";
import { buildUnderpass } from "./underpass.ts";

function $<T extends HTMLElement = HTMLElement>(sel: string): T {
  const el = document.querySelector<T>(sel);
  if (!el) throw new Error(`Missing UI element: ${sel}`);
  return el;
}
const setText = (el: HTMLElement, v: string) => { if (el.textContent !== v) el.textContent = v; };

// ---------------------------------------------------------------- save
interface Save { wallet: number; prizes: string[]; games: number; spent: number }
const SAVE_KEY = "kran-save-v1";
function load(): Save {
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_KEY) ?? "");
    if (s && typeof s.wallet === "number") return { wallet: s.wallet, prizes: s.prizes ?? [], games: s.games ?? 0, spent: s.spent ?? 0 };
  } catch { /* first visit */ }
  return { wallet: 200, prizes: [], games: 0, spent: 0 };
}
const save = load();
const persist = () => localStorage.setItem(SAVE_KEY, JSON.stringify(save));

// ---------------------------------------------------------------- renderer and scene
const view = $("#view");
// ?nogl runs everything except drawing: lets automated checks drive the game in browsers without WebGL
const noGL = new URLSearchParams(location.search).has("nogl");
function makeRenderer(): THREE.WebGLRenderer {
  if (noGL) {
    const el = document.createElement("canvas");
    return {
      domElement: el, shadowMap: { enabled: false, type: 0 }, outputColorSpace: "", toneMapping: 0, toneMappingExposure: 1,
      setPixelRatio() {}, setSize() {}, render() {},
    } as unknown as THREE.WebGLRenderer;
  }
  try {
    return new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  } catch (e) {
    throw new Error("цей браузер не малює 3D (WebGL вимкнено). " + String(e));
  }
}
const renderer = makeRenderer();
// sharp on phones: native pixel ratio up to 3, lowered automatically if the frame rate drops
const DPR_STEPS = [3, 2.5, 2, 1.5, 1.25];
let dprIdx = DPR_STEPS.findIndex((d) => d <= Math.min(window.devicePixelRatio || 1, 3));
if (dprIdx < 0) dprIdx = DPR_STEPS.length - 1;
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, DPR_STEPS[dprIdx]));
renderer.outputColorSpace = THREE.SRGBColorSpace;
// neutral tone mapping keeps the plush colours bright instead of washing them out
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 0.9;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
view.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x151514);
scene.fog = new THREE.Fog(0x1b1a18, 7, 17);
if (!noGL) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
}
scene.environmentIntensity = 0.28;

const camera = new THREE.PerspectiveCamera(55, 1, 0.03, 40);

// no post-processing: the canvas' own antialiasing and tone mapping draw straight to the screen
const underpass = buildUnderpass();
scene.add(underpass.group);

const bump = plushBump();
const rig = buildMachine(THEME_MAIN, true);
scene.add(rig.group);
const neighbour = buildMachine(THEME_NEIGHBOUR, false);
neighbour.group.position.set(CAB.w + 0.12, 0, 0);
scene.add(neighbour.group);
neighbour.claw.group.position.set(0.12, 1.55, 0.1);
for (const h of neighbour.claw.hinges) h.rotation.x = -0.75;
neighbour.cable.position.set(0.12, 1.69, 0.1);
neighbour.cable.scale.y = 0.18;
neighbour.trolley.position.set(0.12, 1.8, 0.1);
neighbour.beam.position.z = 0.1;
drawDisplay(neighbour.display, "ГРАЙ", "20 ГРН", "#ff5ad0");
shelfToys(rig.group, rig.shelfSlots, bump, 17);
shelfToys(neighbour.group, neighbour.shelfSlots, bump, 29);
staticPile(neighbour.group, bump, 41, 30);

const game = new ClawGame(rig, bump, (Math.random() * 1e6) | 0);

// dust drifting in the lamp light of the underpass
const dust = (() => {
  const n = 220;
  const pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    pos[i * 3] = (Math.random() - 0.5) * 4;
    pos[i * 3 + 1] = 0.3 + Math.random() * 2.4;
    pos[i * 3 + 2] = 0.5 + Math.random() * 2.5;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const m = new THREE.PointsMaterial({ color: 0xfff3dc, size: 0.004, transparent: true, opacity: 0.25, depthWrite: false, blending: THREE.AdditiveBlending });
  const p = new THREE.Points(g, m);
  scene.add(p);
  return p;
})();
function updateDust(dt: number, t: number): void {
  const a = dust.geometry.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < a.count; i++) {
    let y = a.getY(i) + dt * (0.01 + 0.012 * Math.sin(i + t * 0.3));
    if (y > 2.8) y = 0.3;
    a.setY(i, y);
    a.setX(i, a.getX(i) + Math.sin(t * 0.2 + i) * dt * 0.01);
  }
  a.needsUpdate = true;
}
const sound = new Sound();

// ---------------------------------------------------------------- camera
interface ViewDef { pos: THREE.Vector3; look: THREE.Vector3 }
const VIEWS: Record<string, ViewDef> = {
  // standing in front: the whole glass box and the claw stay below the top bar
  front: { pos: new THREE.Vector3(0, 1.47, 1.3), look: new THREE.Vector3(0, 1.36, 0) },
  // from the left you see the machine side-on, the best way to judge depth
  left: { pos: new THREE.Vector3(-1.02, 1.45, 0.08), look: new THREE.Vector3(0.0, 1.17, 0.02) },
  // the neighbouring machine stands on the right, so this one looks in at an angle
  right: { pos: new THREE.Vector3(0.62, 1.48, 1.12), look: new THREE.Vector3(-0.06, 1.2, -0.02) },
};
let viewName = "front";
const camPos = VIEWS.front.pos.clone();
const camLook = VIEWS.front.look.clone();
let yaw = 0, pitch = 0;
let yawT = 0, pitchT = 0;

// zoom: 1×, 1.6×, 2.2×; when zoomed the eye follows the claw so you can study the toys under it
const ZOOMS = [1, 1.6, 2.2];
let zoomIdx = 0;
let zoomNow = 1;
function setZoom(on?: boolean | number): void {
  if (typeof on === "number") zoomIdx = on;
  else if (on === true) zoomIdx = 1;
  else if (on === false) zoomIdx = 0;
  else zoomIdx = (zoomIdx + 1) % ZOOMS.length;
  const b = $("#zoom");
  b.classList.toggle("on", zoomIdx > 0);
  setText(b.querySelector("small")!, `${ZOOMS[zoomIdx]}×`);
}

function setView(name: string): void {
  if (!VIEWS[name]) return;
  viewName = name;
  yawT = pitchT = 0;
  document.querySelectorAll<HTMLButtonElement>("#views button[data-view]").forEach((b) => b.classList.toggle("on", b.dataset.view === name));
}

function resize(): void {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  // keep the glass box in frame: about 54° across, up to 84° up and down on a tall phone
  const hfov = 54;
  const vfov = (2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(hfov / 2)) / camera.aspect) * 180) / Math.PI;
  camera.fov = THREE.MathUtils.clamp(vfov, 44, 84);
  camera.updateProjectionMatrix();
}
window.addEventListener("resize", resize);
resize();

const lookTmp = new THREE.Vector3();
function updateCamera(dt: number): void {
  const v = VIEWS[viewName];
  const k = 1 - Math.exp(-dt * 4);
  zoomNow += (ZOOMS[zoomIdx] - zoomNow) * (1 - Math.exp(-dt * 6));
  if (Math.abs(camera.zoom - zoomNow) > 1e-4) {
    camera.zoom = zoomNow;
    camera.updateProjectionMatrix();
  }
  // zoomed in: look at the pile under the claw
  const z = THREE.MathUtils.clamp((zoomNow - 1) / 1.2, 0, 1);
  const c = game.clawPos;
  lookTmp.set(c.x * 0.85, CAB.floor + 0.12, c.z * 0.6);
  lookTmp.lerp(v.look, 1 - z * 0.85);
  camPos.lerp(v.pos, k);
  camLook.lerp(lookTmp, k);
  yaw += (yawT - yaw) * (1 - Math.exp(-dt * 10));
  pitch += (pitchT - pitch) * (1 - Math.exp(-dt * 10));
  // no idle sway: any sub-pixel camera motion makes fine detail shimmer
  camera.position.copy(camPos);
  const dir = camLook.clone().sub(camPos);
  dir.applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
  const right = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0)).normalize();
  dir.applyAxisAngle(right, pitch);
  camera.lookAt(camera.position.clone().add(dir));
}

// ---------------------------------------------------------------- UI
const ui = {
  wallet: $("#wallet"), credit: $("#credit"), timer: $("#timer"), timerChip: $("#timer-chip"), wins: $("#wins"),
  toast: $("#toast"), drop: $<HTMLButtonElement>("#drop"), coin: $<HTMLButtonElement>("#coin"),
  hud: $("#hud"), controls: $("#controls"), knob: $("#knob"), joy: $("#joy"),
};
let toastT = 0;
function toast(msg: string, sec = 2.2): void {
  ui.toast.textContent = msg;
  ui.toast.classList.add("show");
  toastT = sec;
}
function refreshHud(): void {
  setText(ui.wallet, `${save.wallet} ₴`);
  setText(ui.credit, `${game.credit} ₴`);
  setText(ui.wins, String(save.prizes.length));
  const playing = game.phase === "ready";
  ui.timerChip.classList.toggle("hidden", !playing);
  if (playing) {
    setText(ui.timer, String(Math.max(0, Math.ceil(game.timer))));
    ui.timerChip.classList.toggle("low", game.timer < 8);
  }
  ui.drop.disabled = !playing;
  ui.coin.disabled = save.wallet < COIN;
}

// ---------------------------------------------------------------- input
const input: Input = { x: 0, z: 0 };
const keys = new Set<string>();
let joyX = 0, joyZ = 0;
let joyId: number | null = null;

function joyMove(e: PointerEvent): void {
  const r = ui.joy.getBoundingClientRect();
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  let dx = (e.clientX - cx) / (r.width / 2);
  let dy = (e.clientY - cy) / (r.height / 2);
  const l = Math.hypot(dx, dy);
  if (l > 1) { dx /= l; dy /= l; }
  // a real 8-way stick: it snaps to directions, no analogue speed
  const dead = 0.28;
  joyX = Math.abs(dx) > dead ? Math.sign(dx) : 0;
  joyZ = Math.abs(dy) > dead ? Math.sign(dy) : 0;
  ui.knob.style.transform = `translate(${dx * 36}px, ${dy * 36}px)`;
}
ui.joy.addEventListener("pointerdown", (e) => {
  sound.unlock();
  joyId = e.pointerId;
  ui.joy.setPointerCapture(e.pointerId);
  joyMove(e);
});
ui.joy.addEventListener("pointermove", (e) => { if (e.pointerId === joyId) joyMove(e); });
const joyEnd = (e: PointerEvent) => {
  if (e.pointerId !== joyId) return;
  joyId = null;
  joyX = joyZ = 0;
  ui.knob.style.transform = "";
};
ui.joy.addEventListener("pointerup", joyEnd);
ui.joy.addEventListener("pointercancel", joyEnd);

window.addEventListener("keydown", (e) => {
  if (e.repeat) return;
  keys.add(e.code);
  sound.unlock();
  if (e.code === "Space" || e.code === "Enter") pressDrop();
  if (e.code === "KeyC") throwCoin();
  if (e.code === "KeyQ") setView(viewName === "right" ? "front" : "left");
  if (e.code === "KeyE") setView(viewName === "left" ? "front" : "right");
  if (e.code === "KeyF") setView("front");
  if (e.code === "KeyZ") setZoom();
});
window.addEventListener("keyup", (e) => keys.delete(e.code));

function readInput(): void {
  let x = joyX, z = joyZ;
  if (keys.has("ArrowLeft") || keys.has("KeyA")) x = -1;
  if (keys.has("ArrowRight") || keys.has("KeyD")) x = 1;
  if (keys.has("ArrowUp") || keys.has("KeyW")) z = -1;
  if (keys.has("ArrowDown") || keys.has("KeyS")) z = 1;
  input.x = x;
  input.z = z;
}

// look around: drag anywhere on the picture
let dragId: number | null = null;
let dragX = 0, dragY = 0, dragMoved = 0;
renderer.domElement.addEventListener("pointerdown", (e) => {
  sound.unlock();
  dragId = e.pointerId;
  dragX = e.clientX;
  dragY = e.clientY;
  dragMoved = 0;
  renderer.domElement.setPointerCapture(e.pointerId);
});
renderer.domElement.addEventListener("pointermove", (e) => {
  if (e.pointerId !== dragId) return;
  const dx = e.clientX - dragX, dy = e.clientY - dragY;
  dragX = e.clientX;
  dragY = e.clientY;
  dragMoved += Math.abs(dx) + Math.abs(dy);
  yawT = THREE.MathUtils.clamp(yawT + dx * 0.0042, -1.4, 1.4);
  pitchT = THREE.MathUtils.clamp(pitchT + dy * 0.0035, -0.7, 0.6);
});
const dragEnd = (e: PointerEvent) => {
  if (e.pointerId !== dragId) return;
  dragId = null;
  if (dragMoved < 8) tapAt(e.clientX, e.clientY);
};
renderer.domElement.addEventListener("pointerup", dragEnd);
renderer.domElement.addEventListener("pointercancel", () => { dragId = null; });
let lastTap = 0;
const ray = new THREE.Raycaster();
function tapAt(x: number, y: number): void {
  const now = performance.now();
  if (now - lastTap < 300) { yawT = pitchT = 0; }
  lastTap = now;
  ray.setFromCamera(new THREE.Vector2((x / window.innerWidth) * 2 - 1, -(y / window.innerHeight) * 2 + 1), camera);
  if (ray.intersectObject(rig.coinSlot).length) throwCoin();
}

document.querySelectorAll<HTMLButtonElement>("#views button[data-view]").forEach((b) => b.addEventListener("click", () => {
  sound.unlock();
  setView(b.dataset.view ?? "front");
}));
$("#zoom").addEventListener("click", () => { sound.unlock(); setZoom(); });
ui.drop.addEventListener("click", () => { sound.unlock(); pressDrop(); });
ui.coin.addEventListener("click", () => { sound.unlock(); throwCoin(); });
$("#mute").addEventListener("click", () => {
  sound.unlock();
  sound.setMuted(!sound.muted);
  $("#mute").textContent = sound.muted ? "🔇" : "🔊";
});

let buttonDip = 0;
function pressDrop(): void {
  buttonDip = 0.25;
  if (game.phase === "ready") game.drop();
}

// ---------------------------------------------------------------- coins
const coinMesh = new THREE.Mesh(
  new THREE.CylinderGeometry(0.0133, 0.0133, 0.0022, 24),
  new THREE.MeshStandardMaterial({ color: 0xd8b23a, metalness: 1, roughness: 0.3 }),
);
coinMesh.visible = false;
scene.add(coinMesh);
const flying: { t: number; from: THREE.Vector3 }[] = [];
let coinBusy = 0;

function throwCoin(): void {
  if (coinBusy > 0) return;
  if (save.wallet < COIN) {
    $("#broke").classList.remove("hidden");
    return;
  }
  save.wallet -= COIN;
  save.spent += COIN;
  persist();
  coinBusy = 0.55;
  const from = camera.position.clone().add(new THREE.Vector3(0.12, -0.25, -0.15).applyQuaternion(camera.quaternion));
  flying.push({ t: 0, from });
  refreshHud();
}

function updateCoins(dt: number): void {
  coinBusy = Math.max(0, coinBusy - dt);
  coinMesh.visible = flying.length > 0;
  for (let i = flying.length - 1; i >= 0; i--) {
    const f = flying[i];
    f.t += dt / 0.5;
    const to = new THREE.Vector3();
    rig.coinSlot.getWorldPosition(to);
    to.y += 0.035;
    const p = f.from.clone().lerp(to, Math.min(1, f.t));
    p.y += Math.sin(Math.min(1, f.t) * Math.PI) * 0.06;
    coinMesh.position.copy(p);
    coinMesh.rotation.set(Math.PI / 2, f.t * 8, 0);
    if (f.t >= 1) {
      flying.splice(i, 1);
      game.insertCoin(COIN);
    }
  }
}

// ---------------------------------------------------------------- game events
let pendingPrize: Toy | null = null;
let prizeDelay = 0;
function handleEvents(): void {
  for (const e of game.events) {
    switch (e.type) {
      case "coin":
        sound.coin();
        if (game.phase !== "idle" && game.phase !== "ready") toast(`Кредит ${game.credit} ₴ на наступну гру`);
        else if (game.credit > 0 && game.credit < PRICE) toast(`Ще ${PRICE - game.credit} ₴ до гри`);
        break;
      case "start":
        save.games++;
        persist();
        sound.start();
        toast("Гра! 30 секунд");
        break;
      case "timeout":
        toast("Час вийшов — лапа йде вниз");
        break;
      case "close":
        sound.clack();
        break;
      case "slip":
        sound.slip();
        toast(game.phase === "lift" ? "Не вчепилась…" : "Вислизнула!");
        break;
      case "win":
        sound.win();
        pendingPrize = e.toy;
        prizeDelay = 1.3;
        break;
      case "miss":
        sound.miss();
        toast(["Майже!", "Ех, ще раз?", "Лапа слабенька…", "Наступного разу!"][(Math.random() * 4) | 0]);
        break;
      case "thud":
        sound.thud(e.strength);
        break;
      default:
        break;
    }
  }
  game.events.length = 0;
}

$("#take").addEventListener("click", () => {
  if (pendingPrize) {
    save.prizes.push(pendingPrize.spec.name);
    persist();
    game.collect(pendingPrize);
    pendingPrize = null;
  }
  $("#prize").classList.add("hidden");
  refreshHud();
});

$("#prizes-btn").addEventListener("click", () => {
  const list = $("#shelf-list");
  list.innerHTML = "";
  if (!save.prizes.length) {
    const s = document.createElement("span");
    s.textContent = "Поки що порожньо";
    list.appendChild(s);
  }
  const counts = new Map<string, number>();
  for (const p of save.prizes) counts.set(p, (counts.get(p) ?? 0) + 1);
  for (const [name, n] of counts) {
    const s = document.createElement("span");
    s.textContent = n > 1 ? `${name} ×${n}` : name;
    list.appendChild(s);
  }
  const spent = save.spent;
  setText($("#shelf-stats"), `Ігор: ${save.games} • витрачено ${spent} ₴${save.prizes.length ? ` • ${Math.round(spent / save.prizes.length)} ₴ за іграшку` : ""}`);
  $("#shelf").classList.remove("hidden");
});
$("#shelf-close").addEventListener("click", () => $("#shelf").classList.add("hidden"));
$("#atm").addEventListener("click", () => {
  save.wallet += 100;
  persist();
  $("#broke").classList.add("hidden");
  toast("+100 ₴ дрібними");
  refreshHud();
});
$("#broke-close").addEventListener("click", () => $("#broke").classList.add("hidden"));

// ---------------------------------------------------------------- machine display
let dispT = 0;
let blink = 0;
function updateDisplay(dt: number): void {
  dispT -= dt;
  if (dispT > 0) return;
  dispT = 0.2;
  blink++;
  const d = rig.display;
  switch (game.phase) {
    case "idle":
      if (game.credit > 0) drawDisplay(d, `КРЕДИТ ${game.credit}`, `ЩЕ ${PRICE - game.credit} ГРН`);
      else if ((blink >> 3) % 2) drawDisplay(d, "ХАПАЙ!", "20 ГРН/ГРА", "#7cff3a");
      else drawDisplay(d, "ВСТАВТЕ", "20 ГРН");
      break;
    case "ready":
      drawDisplay(d, `ЧАС ${Math.max(0, Math.ceil(game.timer))}`, game.credit ? `КРЕДИТ ${game.credit}` : "ГРАЙ!", game.timer < 8 ? "#ff3b2f" : "#ffcf3a");
      break;
    default:
      if (pendingPrize) drawDisplay(d, "ВИГРАШ!", blink % 2 ? "★ ★ ★" : "", "#7cff3a");
      else drawDisplay(d, "• • •", game.credit ? `КРЕДИТ ${game.credit}` : "", "#ff3b2f");
  }
}

// ---------------------------------------------------------------- start
const goBtn = $<HTMLButtonElement>("#go");
goBtn.disabled = false;
setText($("#load-note"), "Звук увімкнеться після першого дотику");
goBtn.addEventListener("click", () => {
  sound.unlock();
  qualityLocked = true;
  $("#start").classList.add("hidden");
  ui.hud.classList.remove("hidden");
  ui.controls.classList.remove("hidden");
  refreshHud();
  toast("Кинь дві монети по 10 ₴", 3);
});

// ---------------------------------------------------------------- adaptive quality
let perfT = 0, perfN = 0, perfSum = 0;
let fpsAvg = 0;
let perfChecks = 0;
/** Measures the frame rate while the start screen is up (the scene already renders behind it) and
 *  lowers the resolution there if needed; once the player walks up to the machine it never changes,
 *  so the picture does not jump between sharpness levels during play. */
let qualityLocked = false;
function adaptQuality(dt: number): void {
  if (noGL) return;
  perfT += dt;
  perfN++;
  perfSum += dt;
  if (perfT < 1.2) return;
  const avg = perfSum / perfN;
  fpsAvg = 1 / avg;
  perfT = perfN = perfSum = 0;
  if (qualityLocked || perfChecks >= 4) return;
  perfChecks++;
  if (avg > 1 / 45 && dprIdx < DPR_STEPS.length - 1) {
    dprIdx = Math.min(DPR_STEPS.length - 1, dprIdx + (avg > 1 / 25 ? 2 : 1));
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, DPR_STEPS[dprIdx]));
    resize();
  }
}

// ---------------------------------------------------------------- loop
let last = performance.now();
/** Automated checks can stop the clock and step the machine by exact amounts. */
let testHold = false;
let hudT = 0;
let lastSec = -1;
function frame(now: number): void {
  const rawDt = (now - last) / 1000;
  const dt = Math.min(0.05, rawDt);
  last = now;
  readInput();
  if (!testHold) game.update(dt, input);
  handleEvents();
  updateCoins(dt);
  updateCamera(dt);
  underpass.update(now / 1000);
  sound.update(dt, game.motor, game.phase === "idle");
  updateDisplay(dt);

  // joystick and button on the deck follow the player's hand
  const active = game.phase === "ready";
  rig.stick.rotation.x += ((active ? input.z : input.z * 0.6) * 0.38 - rig.stick.rotation.x) * Math.min(1, dt * 18);
  rig.stick.rotation.z += (-input.x * 0.38 - rig.stick.rotation.z) * Math.min(1, dt * 18);
  buttonDip = Math.max(0, buttonDip - dt);
  rig.button.position.y = CAB.floor + 0.031 - (buttonDip > 0 ? 0.006 : 0);
  // neon breathes; brighter during a game
  const pulse = 0.85 + Math.sin(now / 900) * 0.08 + (game.phase === "idle" ? 0 : 0.15);
  for (const m of rig.neonMats) m.emissiveIntensity = pulse;
  for (const m of neighbour.neonMats) m.emissiveIntensity = 0.8 + Math.sin(now / 1100 + 1) * 0.06;
  animateBulbs(rig.bulbs, now / 1000, pendingPrize !== null || prizeDelay > 0);
  animateBulbs(neighbour.bulbs, now / 1000 + 3.3, false);
  updateDust(dt, now / 1000);

  if (game.phase === "ready") {
    const s = Math.ceil(game.timer);
    if (s !== lastSec && s <= 5 && s > 0) sound.tick();
    lastSec = s;
  }
  if (pendingPrize && prizeDelay > 0) {
    prizeDelay -= dt;
    if (prizeDelay <= 0) {
      setText($("#prize-name"), pendingPrize.spec.name);
      setText($("#prize-note"), `Гра №${save.games}. Іграшка лежить у лотку внизу автомата.`);
      $("#prize").classList.remove("hidden");
    }
  }
  if (toastT > 0) {
    toastT -= dt;
    if (toastT <= 0) ui.toast.classList.remove("show");
  }
  hudT -= dt;
  if (hudT <= 0) {
    hudT = 0.1;
    refreshHud();
  }
  renderer.render(scene, camera);
  adaptQuality(Math.min(rawDt, 0.5));
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// test hooks for automated checks
(window as unknown as { kran: unknown }).kran = {
  game, save, setView, setZoom, camera, fps: () => fpsAvg, pr: () => renderer.getPixelRatio() + "/" + perfChecks,
  hold: (on: boolean) => { testHold = on; },
  advance: (sec: number) => {
    for (let i = 0; i < Math.round(sec * 60); i++) {
      game.update(1 / 60, { x: 0, z: 0 });
      updateCamera(1 / 60);
    }
    game.events.length = 0;
  },
};
