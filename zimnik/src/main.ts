import "@fontsource/inter/400.css"; import "@fontsource/inter/500.css"; import "@fontsource/inter/600.css";
import "@fontsource/barlow-condensed/500.css"; import "@fontsource/barlow-condensed/600.css"; import "@fontsource/oswald/500.css";
import "./zimnik.css";
import * as THREE from "three";
import { Track, SPRINT_LENGTH, clamp, lerp, step01, type Mode } from "./track.ts";
import { Car, STEP, surfaceOf, type Input } from "./physics.ts";
import { Autumn } from "./autumn.ts";
import * as stereo from "./stereo.ts";
import { World } from "./world.ts";
import { lights } from "./light.ts";
import { Cabin, CABIN_BACK, CABIN_UP, EYE, cabinUniforms } from "./cabin.ts";
import { Pipeline } from "./post.ts";
import { Sound } from "./audio.ts";
import { Pace } from "./pace.ts";
import { DEFAULTS, load, store, type Settings } from "./save.ts";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const saved = load(), cfg: Settings = saved.settings, best = saved.records;
const keep = () => store(cfg, best);
const WINTER = -27, SPRINT_SEED = 0x1e53a27c, SAFE_AFTER = 10000;
const touch = matchMedia("(pointer: coarse)").matches;
document.body.classList.toggle("touch", touch);

// --- renderer and scene ---
const canvas = $<HTMLCanvasElement>("view");
if (!document.createElement("canvas").getContext("webgl2")) {
  $("load").textContent = "Браузер не дає запустити 3D (WebGL 2). Онови браузер або ввімкни апаратне прискорення в його налаштуваннях.";
  throw new Error("WebGL 2 is unavailable");
}
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance", preserveDrawingBuffer: false });
renderer.outputColorSpace = THREE.LinearSRGBColorSpace; renderer.info.autoReset = true;
const rearTan = new THREE.Vector2(1.35, 0.5), rear = new THREE.WebGLRenderTarget(touch ? 512 : 896, touch ? 190 : 332, { type: THREE.HalfFloatType });
const world = new World(renderer, touch), cabin = new Cabin(world.noise, rear.texture, rearTan), pipe = new Pipeline(touch), sound = new Sound(cfg.mix);
const wcam = new THREE.PerspectiveCamera(60, 1, 0.3, 460), ccam = new THREE.PerspectiveCamera(60, 1, 0.03, 9), rcam = new THREE.PerspectiveCamera(60, 1, 0.6, 180);
rcam.projectionMatrix.makePerspective(-0.6 * rearTan.x, 0.6 * rearTan.x, 0.6 * rearTan.y, -0.6 * rearTan.y, 0.6, 180); rcam.projectionMatrixInverse.copy(rcam.projectionMatrix).invert();

// --- run state ---
type Phase = "menu" | "drive" | "pause" | "over";
let phase: Phase = "menu", mode: Mode = "autumn", seed = 1, track: Track, car: Car, runTime = 0, metres = 0, toBeat = 0, time = 0, note = "", finishing = false;
const pace = new Pace();
const input: Input = { steer: 0, throttle: 0, brake: 0, handbrake: 0, digital: true, assist: true };
const held = { left: false, right: false, gas: false, brake: false, hand: false };
const look = { x: 0, y: 0, tx: 0, ty: 0, drag: -1, px: 0, py: 0 };

function readHash() { const m = /rally=([0-9a-f]{1,8})/i.exec(location.hash); mode = location.hash.includes("sprint") ? "sprint" : m ? "rally" : "autumn"; seed = m ? parseInt(m[1], 16) >>> 0 : crypto.getRandomValues(new Uint32Array(1))[0]; }
function newRun(at = 0) {
  track = mode === "autumn" ? new Autumn() : new Track(mode === "sprint" ? SPRINT_SEED : seed, mode); ambience();
  car = new Car(surfaceOf(track), track.station(at) + 6); runTime = 0; fastest = 0; toBeat = best.rally; finishing = false; note = "";
  world.reset(track); cabin.glass.reset(); metres = track.metres(car.s) - 6; for (let i = 0; i < 3; i++) world.update(car, new THREE.Vector3(car.x, track.height(car.s) + 1.5, 0), car.s, 0, time, 99);
  prev.s = car.s; prev.x = car.x; prev.yaw = car.yaw; hasPrev = false;
  history.replaceState(null, "", mode === "sprint" ? "#sprint" : mode === "autumn" ? "#autumn" : `#rally=${seed.toString(16).toUpperCase().padStart(8, "0")}`); labels();
}
const prev = { s: 0, x: 0, yaw: 0 }; let hasPrev = false;

// --- formatting and panels ---
const clock = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, "0").replace(".", ",")}`;
const far = (m: number) => (m < 1000 ? `${Math.floor(m)} м` : `${(m / 1000).toFixed(2).replace(".", ",")} км`);
function labels() {
  $("m-autumn").setAttribute("aria-pressed", String(mode === "autumn")); $("b-autumn").textContent = best.autumn ? `рекорд ${clock(best.autumn)}` : "6,6 км: степ, шахти, ґрунтовка, ліс, річка";
  $("name").textContent = mode === "autumn" ? "До порома" : "Зимник"; $("deg").textContent = `${mode === "autumn" ? "+" : "−"}${Math.abs(temperature())}°`; document.title = mode === "autumn" ? "До порома · осіння дорога" : "Зимник · нічне ралі";
  $("m-rally").setAttribute("aria-pressed", String(mode === "rally")); $("m-sprint").setAttribute("aria-pressed", String(mode === "sprint"));
  $("b-rally").textContent = best.rally ? `рекорд ${far(best.rally)}` : "нескінченна траса"; $("b-sprint").textContent = best.sprint ? `рекорд ${clock(best.sprint)}` : "2,5 км на час";
  $("copy").textContent = `Траса ${seed.toString(16).toUpperCase().padStart(8, "0")}`; $("copy").parentElement!.hidden = mode !== "rally";
  $("mute").textContent = cfg.sound ? "Звук увімк." : "Звук вимк."; sound.setMuted(!cfg.sound);
}
let toastTimer = 0; const toast = (t: string) => { const e = $("toast"); e.textContent = t; e.hidden = false; clearTimeout(toastTimer); toastTimer = window.setTimeout(() => { e.hidden = true; }, 2400); };
function go(p: Phase) {
  phase = p; $("intro").hidden = p !== "menu"; $("hud").hidden = p === "menu" || !cfg.hud; $("panel").hidden = p !== "pause" && p !== "over"; $("touch").hidden = !touch || p !== "drive";
  if (p === "pause" || p === "menu") sound.music.pause(); else if (p === "drive" && cfg.radio && sound.ctx) sound.resumeMusic();
  $("menu").hidden = p === "menu"; $("wipers").hidden = p !== "drive"; radio(); $("resume").hidden = p === "over"; document.body.className = `${touch ? "touch " : ""}${p}`; if (p !== "drive") for (const k of Object.keys(held) as (keyof typeof held)[]) held[k] = false;
}
function ride() { newRun(); if (cfg.radio) sound.begin(); go("drive"); }
function start() { void sound.start(); if (phase === "menu" || phase === "over") ride(); else go("drive"); if (touch && innerHeight > innerWidth) toast("Поверни телефон: горизонтально видно весь салон"); }
function pause() { if (phase === "drive") { $("p-title").textContent = "Пауза"; $("p-text").textContent = mode === "autumn" ? "На асфальті машина тримається міцно, на ґрунтовці та мокрому листі пливе. Перед паромом скинь швидкість." : "Коротко потягни ручник у повороті, тримай газ і лови машину кермом у бік заносу."; go("pause"); } else if (phase === "pause") go("drive"); }
function finish(title: string, text: string) { $("p-title").textContent = title; $("p-text").textContent = text; keep(); labels(); go("over"); }
function summary() { return `${far(metres)} за ${clock(runTime)}\nНайдовший занос ${Math.round(car.longestSlide)} м, кут до ${Math.round(car.bestSlide)}°`; }

// --- settings ---
type Row = { label: string; min: number; max: number; step: number; get(): number; set(v: number): void; text(v: number): string } | { label: string; options: [string, string][]; get(): string; set(v: string): void } | { label: string; button: string; press(): void } | { label: string; info(): string };
const num = (label: string, key: "focal" | "seatX" | "seatY" | "seatZ" | "pitch" | "lean" | "shake" | "snowfall" | "glow", min: number, max: number, step: number, text: (v: number) => string): Extract<Row, { min: number }> => ({ label, min, max, step, text, get: () => cfg[key], set: (v: number) => { cfg[key] = v; } });
const flag = (label: string, key: "speedLens" | "optics" | "assist" | "hud"): Row => ({ label, options: [["1", "Увімкнено"], ["0", "Вимкнено"]], get: () => (cfg[key] ? "1" : "0"), set: (v: string) => { cfg[key] = v === "1"; } });
const vol = (label: string, key: keyof Settings["mix"]): Row => ({ label, min: 0, max: 1, step: 0.05, get: () => cfg.mix[key], set: (v: number) => { cfg.mix[key] = v; }, text: v => `${Math.round(v * 100)}%` });
const cm = (v: number) => `${v > 0 ? "+" : ""}${v} см`, pc = (v: number) => `${Math.round(v * 100)}%`;
const WIPER_NAMES = ["вимк.", "інтервал", "повільно", "швидко"];
function setWipers(m: number, now = true) { cfg.wipers = (m + 4) % 4; cabin.glass.mode = cfg.wipers; if (cfg.wipers && now) cabin.glass.wipe(); $("wipers").innerHTML = `Двірники <b>${WIPER_NAMES[cfg.wipers]}</b>`; }
/** Pushes the settings that live outside the frame loop into the scene. */
function ambience() { const autumn = mode === "autumn"; world.setSnowfall(cfg.snowfall); cabin.glass.snowfall = autumn ? 0 : cfg.snowfall; if (autumn) cabin.glass.tint.value.set(0.42, 0.33, 0.23); else cabin.glass.tint.value.set(1, 1, 1); cabin.setGlow(cfg.glow); cabin.setTrim(cfg.trim); cabin.frost.value = autumn ? 0 : 1; cabinUniforms.uDaylight.value = 0; cabin.setBadge(cfg.badge); sound.small = cfg.speaker === "small" || (cfg.speaker === "auto" && touch); }
const TABS: Record<string, Row[]> = {
  view: [
    { label: "Якість", options: [["auto", "Авто"], ["high", "Висока · 1080p"], ["medium", "Середня · 720p"], ["low", "Низька · 540p"]], get: () => cfg.quality, set: (v: string) => { cfg.quality = v as Settings["quality"]; pace.reset(); } },
    num("Фокусна відстань", "focal", 14, 35, 0.5, v => `${v} мм`), num("Ліворуч / праворуч", "seatX", -10, 10, 1, cm), num("Нижче / вище", "seatY", -8, 8, 1, cm), num("Назад / вперед", "seatZ", -12, 10, 1, cm), num("Нахил погляду", "pitch", -8, 8, 0.5, v => `${v > 0 ? "+" : ""}${v}°`),
    num("Нахил голови", "lean", 0, 2, 0.05, pc), num("Трясіння від ударів", "shake", 0, 2, 0.05, pc), { ...num("Підсвітка салону", "glow", 0, 2, 0.1, pc), set: (v: number) => { cfg.glow = v; ambience(); } }, { label: "Оздоблення салону", options: [["sand", "Пісочне з чорним"], ["grey", "Сіре з чорним"], ["black", "Чорне"]], get: () => cfg.trim, set: (v: string) => { cfg.trim = v as Settings["trim"]; ambience(); } }, { label: "Емблема на кермі", button: "Своя картинка", press: () => $("emblem").click() }, flag("Ширший кадр на швидкості", "speedLens"), flag("Оптика об’єктива", "optics"),
    { label: "", button: "Повернути типовий вигляд", press: () => { const { mix: _m, quality: _q, sound: _s, wipers: _w, speaker: _p, ...rest } = DEFAULTS; void _m; void _q; void _s; void _w; void _p; Object.assign(cfg, rest); ambience(); rows("view"); } },
  ],
  drive: [flag("Допомога в заносі", "assist"), flag("Показувати прилади на екрані", "hud"), { label: "Двірники", options: WIPER_NAMES.map((n, i) => [String(i), n] as [string, string]), get: () => String(cfg.wipers), set: (v: string) => { setWipers(Number(v)); } }, { ...num("Снігопад", "snowfall", 0, 2, 0.1, pc), set: (v: number) => { cfg.snowfall = v; ambience(); } }],
  sound: [{ label: "Динаміки", options: [["auto", "Авто"], ["small", "Телефон або ноутбук"], ["full", "Навушники або колонки"]], get: () => cfg.speaker, set: (v: string) => { cfg.speaker = v as Settings["speaker"]; ambience(); } }, vol("Загальна гучність", "master"), vol("Мотор", "engine"), vol("Вихлоп", "exhaust"), vol("Вітер", "wind"), vol("Сніг і шини", "snow"), vol("Удари", "impacts"), vol("Двірники", "wipers"), vol("Музика", "music"), { label: "Магнітола", button: "Додати свої треки або відео", press: () => $("files").click() }, { label: "Свої треки грають", options: [["1", "Уповільнено, з відлунням"], ["0", "Як у файлі"]], get: () => (cfg.slow ? "1" : "0"), set: (v: string) => { cfg.slow = sound.slow = v === "1"; sound.pace(); } }, { label: "", button: "Наступний трек", press: nextTrack }, { label: "", button: "Прибрати свої треки", press: () => { void stereo.clear(); sound.eject(); sound.tracks = [stereo.HOUSE]; radio(); if (cfg.radio) sound.resumeMusic(); toast("Лишилася музика гри"); } }, { label: "Стан звуку", info: () => `${sound.report()} · версія ${/-([\w-]{8})\.js/.exec(import.meta.url)?.[1] ?? "dev"}` }],
};
function rows(tab: string) {
  document.querySelectorAll<HTMLElement>("[data-tab]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.tab === tab)));
  $("settings").replaceChildren(...TABS[tab].map((r, i) => {
    const d = document.createElement("div"), l = document.createElement("label"); d.className = "set"; l.textContent = r.label; l.htmlFor = `set${i}`; d.append(l);
    if ("info" in r) { const o = document.createElement("output"); o.className = "info"; o.id = `set${i}`; const show = () => { o.textContent = r.info(); if (d.isConnected) setTimeout(show, 1000); }; o.textContent = r.info(); setTimeout(show, 1000); d.append(o); }
    else if ("button" in r) { const b = document.createElement("button"); b.id = `set${i}`; b.textContent = r.button; b.onclick = () => { r.press(); keep(); }; d.append(b); }
    else if ("options" in r) { const s = document.createElement("select"); s.id = `set${i}`; for (const [v, t] of r.options) s.add(new Option(t, v)); s.value = r.get(); s.onchange = () => { r.set(s.value); keep(); }; d.append(s); }
    else { const n = document.createElement("input"), o = document.createElement("output"); n.type = "range"; n.id = `set${i}`; n.min = String(r.min); n.max = String(r.max); n.step = String(r.step); n.value = String(r.get()); o.textContent = r.text(r.get()); n.oninput = () => { r.set(Number(n.value)); o.textContent = r.text(Number(n.value)); keep(); }; d.append(n, o); }
    return d;
  }));
}
document.querySelectorAll<HTMLElement>("[data-tab]").forEach(b => { b.onclick = () => rows(b.dataset.tab!); }); rows("view");

// --- controls ---
const KEYS: Record<string, keyof typeof held> = { KeyA: "left", ArrowLeft: "left", KeyD: "right", ArrowRight: "right", KeyW: "gas", ArrowUp: "gas", KeyS: "brake", ArrowDown: "brake", Space: "hand" };
addEventListener("keydown", e => {
  if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).tagName === "INPUT" && e.code !== "Escape") return;
  const k = KEYS[e.code];
  if (k && (phase === "drive" || (phase === "menu" && k === "gas"))) { e.preventDefault(); if (phase === "menu" && !e.repeat) start(); held[k] = true; return; }
  if (e.repeat) return;
  if (e.code === "Escape") pause(); else if (e.code === "KeyR" && phase !== "menu") ride(); else if (e.code === "KeyE") { setWipers(cfg.wipers + 1); keep(); }
  else if (e.code === "KeyM") $("mute").click(); else if (e.code === "KeyL") $("full").click(); else if (e.code === "KeyN") nextTrack(); else if (e.code === "KeyV") $("rec").click(); else if (e.code === "KeyH") { cfg.hud = !cfg.hud; go(phase); }
});
addEventListener("keyup", e => { const k = KEYS[e.code]; if (k) held[k] = false; });
addEventListener("blur", () => { if (phase === "drive") pause(); });
document.addEventListener("visibilitychange", () => { if (!document.hidden) { sound.wake(); if (cfg.radio && phase === "over" && sound.tracks.length) sound.resumeMusic(); } else sound.music.pause(); if (document.hidden && phase === "drive") pause(); });
document.querySelectorAll<HTMLElement>("[data-k]").forEach(b => { const k = b.dataset.k as keyof typeof held, set = (v: boolean) => (e: Event) => { e.preventDefault(); held[k] = v; b.classList.toggle("on", v); }; b.addEventListener("pointerdown", set(true)); for (const t of ["pointerup", "pointercancel", "lostpointercapture"]) b.addEventListener(t, set(false)); b.addEventListener("contextmenu", e => e.preventDefault()); });
canvas.addEventListener("pointerdown", e => { look.drag = e.pointerId; look.px = e.clientX; look.py = e.clientY; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener("pointermove", e => { if (e.pointerId !== look.drag) return; look.tx = clamp(look.tx + (e.clientX - look.px) * 0.004, -2.1, 2.1); look.ty = clamp(look.ty + (e.clientY - look.py) * 0.003, -0.8, 0.5); look.px = e.clientX; look.py = e.clientY; });
for (const t of ["pointerup", "pointercancel"] as const) canvas.addEventListener(t, () => { look.drag = -1; });
$("go").onclick = start; $("menu").onclick = pause; $("resume").onclick = pause; $("restart").onclick = ride; $("home").onclick = () => { newRun(); go("menu"); };
$("m-autumn").onclick = () => { mode = "autumn"; newRun(); }; $("m-rally").onclick = () => { mode = "rally"; newRun(); }; $("m-sprint").onclick = () => { mode = "sprint"; newRun(); }; $("reroll").onclick = () => { seed = crypto.getRandomValues(new Uint32Array(1))[0]; newRun(); };
$("copy").onclick = () => { navigator.clipboard?.writeText(location.href).then(() => toast("Посилання на трасу скопійовано"), () => toast(location.href)); };
$("mute").onclick = () => { cfg.sound = !cfg.sound; void sound.start(); labels(); keep(); };
$("full").hidden = !document.fullscreenEnabled;                                     // iPhones have no fullscreen for pages
$("full").onclick = () => { if (document.fullscreenElement) void document.exitFullscreen(); else document.documentElement.requestFullscreen?.().then(() => (screen.orientation as unknown as { lock?(o: string): Promise<void> }).lock?.("landscape")).catch(() => undefined); };
$<HTMLInputElement>("files").onchange = e => {
  const input = e.target as HTMLInputElement, files = [...(input.files ?? [])]; input.value = ""; if (!files.length) return; void sound.start(); cfg.radio = true; keep(); toast("Готую трек, кілька секунд…");
  void (async () => { if (own().length === 0) sound.eject(); let kept = true, first = sound.tracks.length; for (const f of files) { const r = await stereo.add(f, sound.tracks.length + 1); sound.tracks.push(r.track); kept &&= r.kept; if (first >= 0) { sound.play(first); first = -1; } } toast(kept ? `Додано треків: ${files.length}. Гра їх запам'ятала` : "Трек грає, але браузер не дав його зберегти"); })().catch(() => toast("Не вдалося відкрити цей файл"));
};
/** The game's own tune plays until the player adds something; one tap switches the stereo on or off. */
function own() { return sound.tracks.filter(t => t !== stereo.HOUSE); }
function radio() { $("own").hidden = phase !== "menu" || own().length > 0; $("radio").innerHTML = "Магнітола <b></b>"; $("radio").querySelector("b")!.textContent = cfg.radio ? sound.tracks[Math.max(0, sound.index)]?.name ?? "…" : "вимк."; }
function nextTrack() { if (!sound.tracks.length) return; cfg.radio = true; keep(); void sound.start(); sound.play(sound.index + 1); toast(sound.tracks[sound.index].name); }
$("own").onclick = () => $("files").click();
$("radio").onclick = () => { cfg.radio = !cfg.radio; keep(); void sound.start(); if (cfg.radio) sound.resumeMusic(); else sound.music.pause(); radio(); };
sound.onTrack = radio; sound.slow = cfg.slow; radio(); void stereo.shelf().then(t => { if (!sound.tracks.length) sound.tracks = t.length ? t : [stereo.HOUSE]; radio(); if (cfg.radio && phase === "drive") sound.resumeMusic(); });
addEventListener("hashchange", () => { readHash(); newRun(); go("menu"); });

$("wipers").onclick = () => { setWipers(cfg.wipers + 1); keep(); };
// Lifting a finger, a click and a key are the moments when a phone lets a page restart its sound.
// Not pointerup: it arrives before touchend, too early for iOS, and would waste the attempt.
for (const t of ["touchend", "click", "keydown"]) addEventListener(t, () => sound.wake(true), { capture: true, passive: true });
$<HTMLInputElement>("emblem").onchange = e => {
  // The player's own picture for the wheel boss: kept in this browser, never uploaded.
  const f = (e.target as HTMLInputElement).files?.[0]; if (!f) return; const img = new Image(), url = URL.createObjectURL(f);
  img.onload = () => { const c = document.createElement("canvas"), g = c.getContext("2d")!, q = Math.min(img.width, img.height); c.width = c.height = 256; g.beginPath(); g.arc(128, 128, 128, 0, 7); g.clip(); g.drawImage(img, (img.width - q) / 2, (img.height - q) / 2, q, q, 0, 0, 256, 256); URL.revokeObjectURL(url); cfg.badge = c.toDataURL("image/png"); ambience(); keep(); toast("Емблему змінено"); };
  img.onerror = () => toast("Не вдалося відкрити картинку"); img.src = url; (e.target as HTMLInputElement).value = "";
};

// --- video capture ---
let recorder: MediaRecorder | null = null;
$("rec").onclick = () => {
  if (recorder) { recorder.stop(); return; }
  if (!canvas.captureStream || typeof MediaRecorder === "undefined") { toast("Цей браузер не вміє записувати відео"); return; }
  void sound.start().then(() => {
    const s = canvas.captureStream(30); sound.stream()?.getAudioTracks().forEach(t => s.addTrack(t));
    const type = ["video/mp4;codecs=avc1.640028,mp4a.40.2", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm"].find(t => MediaRecorder.isTypeSupported(t)), parts: Blob[] = [];
    recorder = new MediaRecorder(s, { mimeType: type, videoBitsPerSecond: 14e6 }); $("rec").classList.add("on"); recorder.ondataavailable = e => { if (e.data.size) parts.push(e.data); };
    recorder.onstop = () => { recorder = null; $("rec").classList.remove("on"); const a = document.createElement("a"), b = new Blob(parts, { type }); a.href = URL.createObjectURL(b); a.download = `zimnik-${Date.now()}.${type?.includes("mp4") ? "mp4" : "webm"}`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); toast("Запис збережено"); };
    recorder.start(1000); toast("Запис пішов. Натисни ще раз, щоб зупинити");
  });
};

const goal = () => (mode === "autumn" ? (track as Autumn).length : SPRINT_LENGTH), temperature = () => (mode === "autumn" ? 6 : WINTER); let fastest = 0, splashWait = 0, padWas = 0;
/** Gamepad buttons that work on every screen: Start pauses and resumes, A starts from the menu or after a run. */
function padButtons() {
  const pad = navigator.getGamepads?.().find(p => p?.connected); if (!pad) { padWas = 0; return; }
  const now = Number(pad.buttons[9]?.pressed ?? false) + 2 * Number(pad.buttons[0]?.pressed ?? false), hit = now & ~padWas; padWas = now;
  if (hit & 1) { if (phase === "menu" || phase === "over") start(); else pause(); } else if (hit & 2 && phase !== "drive") start();
}
function readInput() {
  let steer = Number(held.right) - Number(held.left), gas = Number(held.gas), brake = Number(held.brake), hand = Number(held.hand), digital = true;
  const pad = navigator.getGamepads?.().find(p => p?.connected);
  if (pad) { const x = pad.axes[0] ?? 0, a = Math.abs(x) < 0.08 ? 0 : x; if (a) { steer = Math.sign(a) * ((Math.abs(a) - 0.08) / 0.92) ** 1.3; digital = false; } gas = Math.max(gas, pad.buttons[7]?.value ?? 0); brake = Math.max(brake, pad.buttons[6]?.value ?? 0); if (pad.buttons[0]?.pressed) hand = 1; if (pad.buttons[3]?.pressed) cabin.glass.wipe(); }
  Object.assign(input, { steer, throttle: gas, brake, handbrake: hand, digital, assist: cfg.assist });
}

// --- one simulation step ---
function advance() {
  prev.s = car.s; prev.x = car.x; prev.yaw = car.yaw; car.advance(input);
  if (phase !== "drive") return;
  const m = track.metres(car.s) - 6; metres = Math.max(metres, m); if (runTime > 0 || car.speed > 0.3) runTime += STEP;
  for (const e of car.events) { sound.event(e); if (e.kind === "bank" || e.kind === "tree" || e.kind === "crash") cabin.glass.splash(e.side || 1, e.force); if (e.kind === "pole" && e.id !== undefined) world.poleDown(e.id, time, e.side); }
  car.events.length = 0;
  if (car.crashed && car.crashAge > 1.7 && !finishing) {
    if (mode === "rally" && metres >= SAFE_AFTER && car.crashAge < 4) return;
    if (mode === "rally" && metres >= SAFE_AFTER) { const down = car.downPoles, c = new Car(surfaceOf(track), track.station(m + 2)); c.u = c.speed = 5; c.downPoles = down; c.longestSlide = car.longestSlide; c.bestSlide = car.bestSlide; for (const w of c.wheels) w.spin = 5; car = c; hasPrev = false; prev.s = c.s; prev.x = c.x; prev.yaw = c.yaw; return; }
    finishing = true; const fresh = mode === "rally" && metres > Math.max(toBeat, 300); best.slide = Math.max(best.slide, car.longestSlide); finish(fresh ? "Новий рекорд" : mode === "autumn" ? "Приїхали" : "Дерево перемогло", summary());
  }
  if (mode === "sprint" && m >= SPRINT_LENGTH && !finishing) { finishing = true; const fresh = !best.sprint || runTime < best.sprint; if (fresh) best.sprint = runTime; finish(fresh ? "Новий рекорд" : "Фініш", `Час ${clock(runTime)}${fresh ? "" : `, рекорд ${clock(best.sprint)}`}\nНайдовший занос ${Math.round(car.longestSlide)} м`); }
  if (mode === "autumn" && m >= goal() && !finishing) { finishing = true; const fresh = !best.autumn || runTime < best.autumn; if (fresh) best.autumn = runTime; finish(fresh ? "Встиг на пором. Новий рекорд" : "Встиг на пором", `Час ${clock(runTime)}${fresh ? "" : `, рекорд ${clock(best.autumn)}`}\nМаксимум ${Math.round(fastest)} км/год`); }
  if (mode === "autumn" && (splashWait -= STEP) < 0 && car.speed > 9) for (const w of car.wheels.slice(0, 2)) if ((track as Autumn).puddle(car.s + w.z, car.x - track.x(car.s) + w.x) > 0.5) {
    const f = clamp(car.speed / 26, 0.55, 1); splashWait = 0.9; cabin.glass.splash(Math.sign(w.x), f); sound.event({ kind: "splash", force: f, side: Math.sign(w.x) * 0.7 }); break;
  }
  if (mode === "autumn") fastest = Math.max(fastest, car.speed * 3.6);
  if (mode === "rally" && metres > best.rally && metres > 300) best.rally = metres;
}

// --- HUD ---
let hudWait = 0;
function hud(dt: number) {
  hudWait -= dt; if (hudWait > 0) return; hudWait = 0.05;
  $("kmh").textContent = String(Math.round(car.speed * 3.6)); $("gear").textContent = car.gear < 0 ? "R" : String(car.shift >= 0 ? car.nextGear : car.gear);
  $("time").textContent = clock(runTime); $("dist").textContent = mode === "sprint" ? `${Math.floor(metres)} / ${SPRINT_LENGTH} м` : mode === "autumn" ? `до порома ${far(Math.max(0, goal() - metres))}` : far(metres); $("fill").style.width = `${mode !== "rally" ? (metres / goal()) * 100 : (metres % 1000) / 10}%`;
  const b = track.nextBend(car.s), n = $("note"); n.classList.toggle("on", !!b);
  if (b) { const d = Math.max(0, b.a - car.s); $("arrow").className = b.dir < 0 ? "l" : ""; $("advice").textContent = String(b.advice); $("ahead").textContent = d > 5 ? `за ${Math.round(d / 10) * 10} м` : "зараз"; n.classList.toggle("hot", car.speed * 3.6 > b.advice + 14); }
  const deg = Math.abs(car.beta) * 57.3; const off = Math.abs(car.x - track.x(car.s));
  note = car.crashed ? "" : car.gear < 0 ? "Задній хід" : car.slideLength > 4 ? `Занос ${Math.round(Math.min(90, deg))}° · ${Math.round(car.slideLength)} м` : Math.abs(((car.yaw - Math.atan(track.slope(car.s)) + Math.PI) % (2 * Math.PI)) - Math.PI) > 1.9 && car.speed > 2 ? "Не в той бік" : off > 6.3 ? mode === "autumn" ? "Вертай на дорогу" : "У кучугурі. Здай назад або газуй до дороги" : "";
  $("state").textContent = note;
}

// --- cameras and drawing ---
const carM = new THREE.Matrix4(), cabM = new THREE.Matrix4(), inv = new THREE.Matrix4(), headM = new THREE.Matrix4(), q = new THREE.Quaternion(), eul = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1), prevVP = new THREE.Matrix4(), prevCam = new THREE.Matrix4();
let po = { x: 0, s: 0, h: 0 }, frame = 0, lens = 1; const fillCol = new THREE.Color(), snowCol = new THREE.Color(), sideCol = new THREE.Color();
function draw(dt: number, alpha: number, out: THREE.WebGLRenderTarget | null = null) {
  frame++;
  // Interpolated pose between two physics steps.
  const real = { s: car.s, x: car.x, yaw: car.yaw }; car.s = lerp(prev.s, real.s, alpha); car.x = lerp(prev.x, real.x, alpha); car.yaw = lerp(prev.yaw, real.yaw, alpha);
  const off = car.x - track.x(car.s), base = track.height(car.s) + clamp(off, -7, 7) * track.tilt(car.s) + car.heave * 1.0;
  const placeCar = () => { carM.compose(new THREE.Vector3(car.x - world.ox, base - world.oh, -(car.s - world.os)), q.setFromEuler(eul.set(car.roadPitch + car.pitch, -car.yaw, car.roadRoll + car.roll, "YXZ")), one); cabM.makeTranslation(0, CABIN_UP, CABIN_BACK).premultiply(carM); };
  // Head in the cabin.
  look.x += (look.tx - look.x) * (1 - Math.exp(-dt * 12)); look.y += (look.ty - look.y) * (1 - Math.exp(-dt * 12)); if (look.drag < 0) { const k = Math.exp(-dt * 3); look.tx *= k; look.ty *= k; }
  const into = clamp(car.beta, -0.7, 0.7) * 0.3 * step01(3, 10, car.speed) + clamp(car.r, -1, 1) * 0.05, yaw = -into - look.x, L = cfg.lean, K = cfg.shake, shiver = Math.sin(car.s * 5.1) * Math.sin(car.s * 1.7) * 0.0012 * step01(2, 25, car.speed) * K;
  gaze += (yaw - gaze) * (1 - Math.exp(-dt * 7)); const g = look.drag >= 0 || Math.abs(look.x) > 0.02 ? yaw : gaze;
  const eye = new THREE.Vector3(EYE.x + cfg.seatX / 100 + car.headX * L + Math.sin(-g) * 0.05, EYE.y + cfg.seatY / 100 + car.headY * K + shiver, EYE.z - cfg.seatZ / 100 + (1 - Math.cos(g)) * 0.05 - (phase === "menu" ? 0 : 0));
  headM.compose(eye, q.setFromEuler(eul.set(-0.105 + cfg.pitch / 57.3 - look.y + car.headNod * K, g, -car.headRoll * L, "YXZ")), one);
  placeCar(); const headAbs = eye.clone().applyMatrix4(cabM);
  world.update(car, new THREE.Vector3(headAbs.x + world.ox, headAbs.y + world.oh, 0), -(headAbs.z) + world.os, dt, time, touch ? 1 : 2); placeCar();
  inv.copy(cabM).invert(); cabinUniforms.uCam.value.copy(eye);
  lights.uHeadPos.value.set(0, 0.68, -2.1).applyMatrix4(carM); const e = carM.elements; lights.uHeadRight.value.set(e[0], e[1], e[2]); lights.uHeadUp.value.set(e[4], e[5], e[6]); lights.uHeadFwd.value.set(-e[8], -e[9], -e[10]); lights.uHead.value += ((car.crashed ? 0.35 : 1) - lights.uHead.value) * Math.min(1, dt * 6);
  world.sample(new THREE.Vector3(0, 0.4, -9).applyMatrix4(carM), snowCol); fillCol.copy(snowCol).multiplyScalar(0.4); snowCol.multiplyScalar(0.42).add(new THREE.Color(0.055, 0.052, 0.046)); world.sample(new THREE.Vector3(-4, 0.4, 0).applyMatrix4(carM), sideCol); sideCol.multiplyScalar(0.4);
  if (world.autumn) { sunny += (world.steppe!.sunOnCar(car) - sunny) * (1 - Math.exp(-dt * 22)); lights.uHead.value *= lerp(1, 0.4, clamp(lights.uSunCol.value.x / 2.5, 0, 1)); }
  // By day the sky fills the cabin through all that glass; the lower half is dim, never black.
  if (world.autumn) { const day = clamp(lights.uSkyLow.value.x * 2.4, 0, 1); cabinUniforms.uDaylight.value = day; snowCol.multiplyScalar(1 + 1.5 * day); sideCol.multiplyScalar(1 + 1.6 * day); }
  cabin.light(inv, snowCol, sideCol, world.autumn ? sunny : 0); world.shade(car); cabin.update(car, dt); cabin.cluster.update(car, metres, dt, temperature()); cabin.monitor.update(track, car, metres, dt, temperature()); cabin.glass.update(renderer, dt, car.speed);

  // Lens: 36 mm wide equivalent, a touch wider at speed; wide phones gain width, not lose height.
  const want = cfg.speedLens ? 1 + 0.13 * step01(75, 150, car.speed * 3.6) : 1; lens += (want - lens) * (1 - Math.exp(-dt * 1.6));
  const asp = pipe.w / pipe.h, optics = cfg.optics, k = optics ? 0.12 : 0, tanH = (18 / cfg.focal) * lens * (asp > 1.78 ? Math.sqrt(asp / 1.78) : asp < 1.2 ? 0.72 : 1) * (1 + k * 0.55), tanV = tanH / asp;
  for (const [c, n, f] of [[wcam, 0.35, world.autumn ? 2600 : 460], [ccam, 0.03, 9]] as const) { c.projectionMatrix.makePerspective(-n * tanH, n * tanH, n * tanV, -n * tanV, n, f); c.projectionMatrixInverse.copy(c.projectionMatrix).invert(); c.matrixAutoUpdate = false; }
  ccam.matrix.copy(headM); ccam.updateMatrixWorld(true); wcam.matrix.multiplyMatrices(cabM, headM); wcam.updateMatrixWorld(true);
  if (!hasPrev) { prevCam.copy(wcam.matrixWorld); po = { x: world.ox, s: world.os, h: world.oh }; hasPrev = true; }
  const p = prevCam.elements; p[12] -= world.ox - po.x; p[13] -= world.oh - po.h; p[14] += world.os - po.s; po = { x: world.ox, s: world.os, h: world.oh };
  prevVP.multiplyMatrices(wcam.projectionMatrix, prevCam.clone().invert());

  if (frame % (touch ? 3 : 2) === 0 || out) {
    // Rear view for all three mirrors, from the middle of the car looking back.
    rcam.matrixAutoUpdate = false; rcam.matrix.compose(new THREE.Vector3(0, 1.25, 0.9), q.setFromEuler(eul.set(0, Math.PI, 0)), one).premultiply(cabM); rcam.updateMatrixWorld(true);
    const eyeKeep = lights.uEye.value.clone(); lights.uEye.value.setFromMatrixPosition(rcam.matrixWorld); renderer.setClearColor(0, 1); renderer.setRenderTarget(rear); renderer.render(world.scene, rcam); lights.uEye.value.copy(eyeKeep);
  }
  const menu = phase === "menu" || phase === "pause" || phase === "over";
  pipe.render(renderer, world.scene, wcam, cabin.scene, ccam, prevVP, world.glowScene, world.glowDepth, { distortion: k, fringe: optics ? 0.0035 : 0, grain: optics ? 0.035 : 0, bloom: 0.085, blur: optics && !menu, dim: menu ? 0.8 : 1, day: world.autumn ? clamp(lights.uSkyLow.value.x * 1.8, 0, 1) : 0, fill: fillCol }, time, out);
  prevCam.copy(wcam.matrixWorld); car.s = real.s; car.x = real.x; car.yaw = real.yaw;
}
let gaze = 0, sunny = 1;

function resize() {
  const w = innerWidth, h = innerHeight, cap = { high: 1080, medium: 720, low: 540, auto: touch ? 640 : 1080 }[cfg.quality], short = Math.min(w, h) * Math.min(devicePixelRatio || 1, 2), k = (Math.min(1, cap / short) * short) / Math.min(w, h) * (cfg.quality === "auto" ? pace.scale : 1);
  const a = Math.max(320, Math.round((w * k) / 2) * 2), b = Math.max(180, Math.round((h * k) / 2) * 2); if (canvas.width !== a || canvas.height !== b) renderer.setSize(a, b, false); pipe.size(a, b);
}

sound.onLost = () => toast("Телефон зупинив звук. Торкнися екрана ще раз, і він повернеться");

// --- main loop ---
let last = 0, debt = 0;
function tick(now: number) {
  requestAnimationFrame(tick); const raw = (now - last) / 1000; last = now; const dt = clamp(raw, 0, 0.1); resize(); padButtons();
  if (phase === "pause" || phase === "over") { sound.update(car, 0, phase === "over"); if (phase === "over") time += dt; draw(phase === "over" ? dt : 0, 1); return; }
  time += dt; readInput(); if (phase === "menu") Object.assign(input, { steer: 0, throttle: 0, brake: 0, handbrake: 0 });
  debt += dt; while (debt >= STEP && (phase === "drive" || phase === "menu")) { advance(); debt -= STEP; }
  draw(dt, clamp(debt / STEP, 0, 1)); if (phase === "drive") hud(dt); sound.ground = mode === "autumn" ? (track as Autumn).dirt(car.s) : null; sound.update(car, cabin.glass.motion, phase === "drive" || (phase as Phase) === "over");
  if (cfg.quality === "auto") pace.frame(raw);
}
sound.preload(); readHash(); newRun(); resize(); ambience(); setWipers(cfg.wipers, mode !== "autumn"); go("menu");
canvas.addEventListener("webglcontextlost", e => { e.preventDefault(); if (phase === "drive") pause(); toast("Телефон забрав відеопам'ять. Відновлюю…"); });
canvas.addEventListener("webglcontextrestored", () => location.reload());
requestAnimationFrame(t => { last = t; tick(t); const l = $("load"); l.style.opacity = "0"; setTimeout(() => l.remove(), 700); });

if (import.meta.env.DEV) Object.assign(window, { zimnik: { get car() { return car; }, get track() { return track; }, input, advance, draw, go, held, cfg, look, cabin, world, renderer, sound, Sound, setTime(t: number) { time = t; }, reset: newRun, stop() { (window as unknown as { requestAnimationFrame: unknown }).requestAnimationFrame = () => 0; } } });
