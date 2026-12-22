// Settings and records, kept in this browser only.
export interface Mix { master: number; engine: number; exhaust: number; wind: number; snow: number; impacts: number; wipers: number; music: number }
export interface Settings { quality: "auto" | "high" | "medium" | "low"; focal: number; seatX: number; seatY: number; seatZ: number; pitch: number; lean: number; shake: number; speedLens: boolean; optics: boolean; assist: boolean; wipers: number; snowfall: number; glow: number; trim: "sand" | "grey" | "black"; badge: string; speaker: "auto" | "small" | "full"; hud: boolean; sound: boolean; radio: boolean; slow: boolean; mix: Mix }
export interface Records { sprint: number; rally: number; slide: number; autumn: number }
export const DEFAULTS: Settings = { quality: "auto", focal: 18, seatX: 0, seatY: 0, seatZ: 0, pitch: 0, lean: 1, shake: 1, speedLens: true, optics: true, assist: true, wipers: 1, snowfall: 1, glow: 1, trim: "sand", badge: "", speaker: "auto", hud: true, sound: true, radio: true, slow: true, mix: { master: 0.8, engine: 0.8, exhaust: 0.7, wind: 0.7, snow: 0.8, impacts: 0.9, wipers: 0.7, music: 0.7 } };
const KEY = "zimnik.v1";
export function load(): { settings: Settings; records: Records } {
  let raw: { settings?: Partial<Settings>; records?: Partial<Records> } = {};
  try { raw = JSON.parse(localStorage.getItem(KEY) ?? "{}"); } catch { /* private mode or damaged data: start clean */ }
  return { settings: { ...DEFAULTS, ...raw.settings, mix: { ...DEFAULTS.mix, ...raw.settings?.mix } }, records: { sprint: 0, rally: 0, slide: 0, autumn: 0, ...raw.records } };
}
export function store(settings: Settings, records: Records) { try { localStorage.setItem(KEY, JSON.stringify({ settings, records })); } catch { /* not persisted */ } }
