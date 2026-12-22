// The car stereo's shelf: the player's own files, kept in this browser (IndexedDB) and never uploaded.
export interface Track { id: number; name: string; url: string; /** brings quiet recordings up to a common level */ gain: number; /** stop here, seconds; 0 plays to the end */ end: number }
interface Saved { id?: number; name: string; type: string; data: ArrayBuffer; gain: number; end: number }

const open = () => new Promise<IDBDatabase>((ok, no) => { const r = indexedDB.open("zimnik-stereo", 1); r.onupgradeneeded = () => r.result.createObjectStore("tracks", { keyPath: "id", autoIncrement: true }); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
async function run<T>(mode: IDBTransactionMode, job: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try { return await new Promise<T>((ok, no) => { const t = db.transaction("tracks", mode), r = job(t.objectStore("tracks")); t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => no(t.error); }); } finally { db.close(); }
}
const toTrack = (s: Saved, id: number): Track => ({ id, name: s.name, gain: s.gain, end: s.end, url: URL.createObjectURL(new Blob([s.data], { type: s.type })) });

/** Loudness and useful length from window levels (RMS per quarter second). Clips saved from video apps
 *  often close with a jingle far louder than the song: the track then stops just before it. */
export function survey(levels: number[], step: number): { gain: number; end: number } {
  const heard = levels.filter(v => v > 0.002).sort((a, b) => a - b); if (!heard.length) return { gain: 1, end: 0 };
  const typical = heard[Math.floor(heard.length / 2)], n = levels.length, tail = Math.max(Math.floor(n * 0.7), n - Math.ceil(5 / step)), body = Math.max(...levels.slice(0, tail), typical);
  let end = 0; for (let i = tail; i < n; i++) if (levels[i] > body * 1.9) { end = Math.max(0, i * step - 0.4); break; }
  return { gain: Math.min(5, Math.max(0.5, 0.12 / typical)), end };
}
async function measure(data: ArrayBuffer) {
  try {
    const b = await new OfflineAudioContext(1, 1, 22050).decodeAudioData(data.slice(0)), x = b.getChannelData(0), step = 0.25, n = Math.floor(b.sampleRate * step), levels: number[] = [];
    for (let i = 0; i < x.length; i += n) { let e = 0; const m = Math.min(n, x.length - i); for (let j = 0; j < m; j++) e += x[i + j] ** 2; levels.push(Math.sqrt(e / m)); }
    return survey(levels, step);
  } catch { return { gain: 1, end: 0 }; }
}
/** What plays until the player adds something: written for the game, see scripts/zimnik-music. */
export const HOUSE: Track = { id: 0, name: "Дорога до порома", url: `${import.meta.env?.BASE_URL ?? "/"}zimnik/road.m4a`, gain: 1, end: 0 };

/** The slowed setting: speed and pitch drop together, like a tape running down, with a long hall behind. */
export const SLOW = 0.8, HALL = 0.55;
/** Soft edges for a track that repeats, so a short clip does not start over with a jolt. */
export function fade(at: number, end: number): number { const a = Math.min(1, 0.1 + at / 0.8), b = end > 0 ? Math.min(1, Math.max(0, (end - at) / 1.8)) : 1; return a * b; }
/** Camera-roll and downloaded clips come with machine-made names nobody wants to read. */
export const title = (file: string, n: number) => { const s = file.replace(/\.[^.]+$/, "").replace(/_+/g, " ").trim(); return !s || /^[\w-]{18,}$/.test(s) || /^(image|img|video|trim)[\s.\w-]*$/i.test(s) ? `Трек ${n}` : s; };

/** `kept` is false when the browser would not store the file; it still plays until the page is closed. */
export async function add(file: File, n: number): Promise<{ track: Track; kept: boolean }> {
  const data = await file.arrayBuffer(), s: Saved = { name: title(file.name, n), type: file.type, data, ...(await measure(data)) };
  try { return { track: toTrack(s, Number(await run("readwrite", q => q.add(s)))), kept: true }; } catch { return { track: toTrack(s, -1), kept: false }; }
}
export async function shelf(): Promise<Track[]> { try { return (await run<Saved[]>("readonly", q => q.getAll())).map(s => toTrack(s, s.id!)); } catch { return []; } }
export async function clear() { try { await run("readwrite", q => q.clear()); } catch { /* nothing was stored */ } }
