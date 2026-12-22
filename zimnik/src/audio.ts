// Engine loops come from an offline model of a straight six (scripts/zimnik-engine) and are blended
// in step with the crankshaft; wind, tyres, wipers and knocks are shaped noise that stays behind it.
// The player's own music can be added and is played as if from the car's speakers.
import { lerp } from "./track.ts";
import { HALL, HOUSE, SLOW, fade, type Track } from "./stereo.ts";
import type { Car, CarEvent } from "./physics.ts";
import type { Mix } from "./save.ts";
import map from "./engine-map.json";

const WORKLET = /* js */ `
class Six extends AudioWorkletProcessor {
  static get parameterDescriptors(){ return [{name:'rpm',defaultValue:850,automationRate:'k-rate'},{name:'load',defaultValue:0,automationRate:'k-rate'},{name:'on',defaultValue:0,automationRate:'k-rate'}]; }
  constructor(o){ super(); const d=o.processorOptions; this.a=d.inside; this.b=d.tail; this.n=d.length; this.on=[]; this.off=[]; d.loops.forEach((l,i)=>(l[1]?this.on:this.off).push({rpm:l[0],cyc:l[2],at:i*d.length})); this.ph=0; this.r=850; this.l=0; this.g=0; this.w=0; this.s=1; this.e=.05; this.h=0; this.v=0; this.oa=0; this.ob=3; this.m=0; this.up=1; }
  roll(){ this.s=Math.imul(this.s,1664525)+1013904223|0; return this.s/4294967296+.5; }
  // One loop at the current crank phase, four-point interpolation, wrapped at the seam. o skips whole engine cycles.
  read(q,o){ const n=this.n, x=((this.ph+o)/q.cyc%1)*n, i=Math.floor(x), t=x-i, m=q.at, i0=m+(i+n-1)%n, i1=m+i%n, i2=m+(i+1)%n, i3=m+(i+2)%n;
    const h=d=>{ const p=d[i0],y=d[i1],z=d[i2],u=d[i3]; return y+.5*t*(z-p+t*(2*p-5*y+4*z-u+t*(3*(y-z)+u-p))); }; this.x=h(this.a); this.y=h(this.b); }
  process(_,out,par){ const A=out[0][0], B=out[1]&&out[1][0], C=out[2]&&out[2][0]; if(!A) return true; const kr=1-Math.exp(-1/(sampleRate*.018)), kl=1-Math.exp(-1/(sampleRate*.03));
    for(let i=0;i<A.length;i++){ this.r+=(par.rpm[0]-this.r)*kr; this.l+=(par.load[0]-this.l)*kl; this.g+=(par.on[0]-this.g)*kl;
      this.s=Math.imul(this.s,1664525)+1013904223|0; this.w+=(this.s/2147483648-this.w)*.0006; this.v+=(this.s/2147483648-this.v)*.00004;
      // At idle the revs wander a little, and two readers trade places on randomly chosen cycles, so no pattern repeats.
      const calm=Math.min(1,Math.max(0,(1500-this.r)/400)), r=Math.max(500,this.r*(1+this.w*.12+this.v*1.6*calm)), was=this.ph; this.ph+=r/120/sampleRate;
      if(calm>0||(this.m>0&&this.m<1)){ this.m+=this.up*(this.ph-was)/1.4; if(this.m>=1){ this.m=1; this.up=-1; this.oa=Math.floor(this.roll()*997); } else if(this.m<=0){ this.m=0; this.up=1; this.ob=Math.floor(this.roll()*997); } }
      const T=this.on; let k=0; while(k<T.length-2&&T[k+1].rpm<r) k++; const t=Math.min(1,Math.max(0,Math.log(r/T[k].rpm)/Math.log(T[k+1].rpm/T[k].rpm)));
      const p=Math.sqrt(this.l), c=Math.sqrt(1-this.l); let a=0,b=0; const add=(q,g)=>{ if(g<.003) return; if(this.m<1){ const h=g*(1-this.m); this.read(q,this.oa); a+=this.x*h; b+=this.y*h; } if(this.m>0){ const h=g*this.m; this.read(q,this.ob); a+=this.x*h; b+=this.y*h; } };
      add(this.on[k],p*(1-t)); add(this.on[k+1],p*t); add(this.off[k],c*(1-t)); add(this.off[k+1],c*t);
      const drive=1+2.2*this.l; A[i]=Math.tanh(a*drive*1.6)/(1.6*Math.sqrt(drive))*this.g; if(B) B[i]=Math.tanh(b*drive*1.4)/(1.4*Math.sqrt(drive))*this.g;
      // For small speakers: the same note, levelled and folded into overtones that they can reproduce.
      if(C){ const m=a+.8*b; this.e+=(m*m-this.e)*(m*m>this.e?.002:.0004); let u=m/Math.sqrt(this.e+1e-7); if(!(u>-9&&u<9)) u=0; const f=Math.tanh(u*1.9)+.55*Math.abs(u)-.45; this.h+=(f-this.h)*.0009; C[i]=(f-this.h)*(.46+.30*this.l+.24*Math.min(1,r/5500))*this.g; } }
    return true; } }
registerProcessor('six',Six);
// Last stage: a gentle peak limiter that also keeps one bad sample from silencing everything after it.
class Guard extends AudioWorkletProcessor { constructor(){ super(); this.g=1; }
  process(inp,out){ const a=inp[0], o=out[0]; if(!a||!a.length) return true; const rel=1-Math.exp(-1/(sampleRate*.16)), att=1-Math.exp(-1/(sampleRate*.0015));
    for(let i=0;i<o[0].length;i++){ let m=0; for(let c=0;c<o.length;c++){ let x=(a[c]||a[0])[i]; if(!(x>-8&&x<8)) x=0; o[c][i]=x; m=Math.max(m,Math.abs(x)); }
      const want=m>.8?.8/m:1; this.g+=(want-this.g)*(want<this.g?att:rel); for(let c=0;c<o.length;c++){ const x=o[c][i]*this.g; o[c][i]=Math.tanh(x*1.05)*.97; } } return true; } }
registerProcessor('guard',Guard);`;

interface Loops { inside: Float32Array; tail: Float32Array; length: number }
let loops: Promise<Loops> | null = null;
/** Decoded at the file's own rate where the browser allows it; the player only needs fractions of a loop. */
function loadLoops(): Promise<Loops> {
  return (loops ??= (async () => {
    const data = await (await fetch(`${import.meta.env.BASE_URL}zimnik/engine.flac`)).arrayBuffer(), want = map.length * map.loops.length;
    let c: OfflineAudioContext; try { c = new OfflineAudioContext(2, 1, 22050); } catch { c = new OfflineAudioContext(2, 1, 44100); }
    const b = await c.decodeAudioData(data), k = Math.max(1, Math.round(b.length / want));
    return { inside: b.getChannelData(0), tail: b.getChannelData(1), length: map.length * k };
  })().catch(e => { loops = null; throw e; }));
}
/** What the body does to the sound on its way to the driver: a handful of panel and cabin resonances. */
function bodyResponse(c: BaseAudioContext): AudioBuffer {
  const n = Math.round(c.sampleRate * 0.11), b = c.createBuffer(2, n, c.sampleRate);
  const modes = [[74, 34, 0.75], [121, 26, 0.6], [178, 20, 0.5], [246, 17, 0.55], [333, 13, 0.5], [452, 10, 0.46], [610, 6, 0.3], [835, 5, 0.26], [1140, 3.4, 0.17], [1500, 2.4, 0.11], [2100, 1.8, 0.07]];
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch); let e = 0;
    modes.forEach(([f, ms, g], i) => { const w = (2 * Math.PI * f * (ch ? 1.017 : 1)) / c.sampleRate, k = 1000 / (ms * c.sampleRate), ph = i * 2.4 + ch * 0.7; for (let j = 0; j < n; j++) d[j] += g * Math.exp(-j * k) * Math.sin(w * j + ph) * (f / 900 + 0.35) * 0.05; });
    d[0] += 0.85; for (let j = 0; j < n; j++) e += d[j] * d[j]; const s = 1 / Math.sqrt(e); for (let j = 0; j < n; j++) d[j] *= s;
  }
  return b;
}

export class Sound {
  ctx: AudioContext | null = null; music: HTMLAudioElement; tracks: Track[] = []; index = -1;
  private g: Record<string, GainNode> = {}; private f: Record<string, BiquadFilterNode> = {}; private six: AudioWorkletNode | null = null;
  private master!: GainNode; private record: MediaStreamAudioDestinationNode | null = null; private noise!: AudioBuffer; private wiping = 0; private muted = false; private mix: Mix; private opening: Promise<void> | null = null;
  private tape: MediaElementAudioSourceNode | null = null; private probe: AnalyserNode | null = null; private heard = 0; private looked = 0; private last: Record<string, number> = {}; private sources: AudioBufferSourceNode[] = [];
  private live = false; private loaded = new WeakSet<BaseAudioContext>(); private moved = 0; private beat = -1; private spare: AudioContext | null = null;
  constructor(mix: Mix) { this.mix = mix; this.music = this.player(); }

  /** Fetch and decode the engine while the menu is up, so it speaks the moment the car moves. */
  preload() { void loadLoops().catch(() => undefined); }
  start(): Promise<void> {
    if (this.ctx) { this.wake(); return this.opening!; }
    // Ask phones to treat the game like a player: fewer interruptions, and the ringer switch does not mute it.
    const s = (navigator as unknown as { audioSession?: { type: string } }).audioSession; if (s) try { s.type = "playback"; } catch { /* older systems */ }
    return this.open();
  }
  private context() { const c = new AudioContext({ latencyHint: 0.09 }); void c.resume().catch(() => undefined); return c; }
  private open(c = this.context()) {
    this.ctx = c; this.moved = performance.now(); this.beat = -1;
    c.onstatechange = () => { if (c === this.ctx && c.state !== "running" && !document.hidden) this.wake(); };
    return (this.opening = this.build(c));
  }
  /** The system can stop a page's sound at any moment and only gives it back inside a real touch.
   *  Every touch and key therefore checks that the audio clock moves. One touch has to be enough, so a spare
   *  context is opened inside it: if the old one has not come back shortly after, the spare takes over. */
  wake(gesture = false) {
    const c = this.ctx; if (!c || !(c.state !== "running" || performance.now() - this.moved > 700)) return;
    void c.resume().catch(() => undefined); if (!gesture || this.spare) return;
    this.stats.woken++; const spare = (this.spare = this.context()), at = c.currentTime;
    setTimeout(() => {
      this.spare = null;
      if (c !== this.ctx || (c.state === "running" && c.currentTime > at) || spare.state !== "running") { void spare.close().catch(() => undefined); return; }
      this.stats.rebuilt++; c.onstatechange = null; void c.close().catch(() => undefined);
      this.g = {}; this.six = null; this.probe = null; this.record = null; this.sources = []; this.last = {}; this.live = false;
      if (this.tape) { const src = this.music.currentSrc, from = this.music.currentTime, on = !this.music.paused; this.music.pause(); this.tape = null; this.music = this.player(); if (src) { this.music.src = src; this.pace(); this.music.currentTime = from; if (on) void this.music.play().catch(() => undefined); } }
      void this.open(spare);
    }, 400);
  }
  private player() { const m = new Audio(); m.addEventListener("ended", () => this.play(this.index + 1)); return m; }
  /** Wires the whole mix into any context; tests render it offline. */
  async build(c: BaseAudioContext) {
    const current = () => !(c instanceof AudioContext) || c === this.ctx;
    const gain = (key: string, v = 0) => { const g = c.createGain(); g.gain.value = v; return (this.g[key] = g); };
    const filter = (key: string, type: BiquadFilterType, freq: number, q = 0.7, db = 0) => { const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q; f.gain.value = db; return (this.f[key] = f); };
    let ready = false;
    try { if (!this.loaded.has(c)) { const url = URL.createObjectURL(new Blob([WORKLET], { type: "text/javascript" })); await c.audioWorklet.addModule(url); URL.revokeObjectURL(url); this.loaded.add(c); } ready = true; } catch (e) { console.warn("No audio worklets here", e); }
    if (!current()) return;
    this.master = gain("master"); const out = gain("out", 1); out.connect(c.destination);
    if (ready) { const guard = new AudioWorkletNode(c, "guard", { outputChannelCount: [2] }); this.master.connect(guard).connect(out); gain("tape").connect(guard); } else { this.master.connect(out); gain("tape").connect(out); }
    if (this.record) out.connect(this.record);
    if (c instanceof AudioContext) { this.probe = c.createAnalyser(); this.probe.fftSize = 512; out.connect(this.probe); }
    // Everything that is not the engine goes through one bus, which gives way when the driver is on the power.
    const road = gain("road", 1); road.connect(this.master);
    this.noise = c.createBuffer(1, c.sampleRate * 3, c.sampleRate); const d = this.noise.getChannelData(0); let b = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; b = b * 0.985 + w * 0.015; d[i] = w * 0.45 + b * 3.2; }
    const loop = (key: string, type: BiquadFilterType, freq: number, q: number, pan = 0) => { const s = c.createBufferSource(); s.buffer = this.noise; s.loop = true; s.playbackRate.value = 0.9 + Math.random() * 0.2; const p = c.createStereoPanner(); p.pan.value = pan; s.connect(filter(key, type, freq, q)).connect(gain(key)).connect(p).connect(road); s.start(0, Math.random() * 2); this.sources.push(s); };
    loop("windL", "bandpass", 420, 0.6, -0.7); loop("windR", "bandpass", 380, 0.6, 0.7); loop("roll", "lowpass", 150, 0.7); loop("crunch", "bandpass", 1500, 0.8); loop("scrub", "bandpass", 620, 1.2); loop("bank", "bandpass", 950, 0.5); loop("wiper", "bandpass", 1150, 2.5, -0.15);
    // Engine: block and intake through the bulkhead, exhaust through the floor and the tailgate.
    const body = c.createConvolver(); body.normalize = false; body.buffer = bodyResponse(c);
    gain("engine").connect(body).connect(filter("inside", "lowpass", 1200, 0.6)).connect(filter("lining", "lowpass", 2600, 0.5)).connect(filter("bark", "peaking", 520, 0.8, 3)).connect(this.master);
    gain("near").connect(filter("nearLow", "highpass", 330, 0.8)).connect(filter("nearHigh", "lowpass", 1150, 0.55)).connect(this.master);
    gain("exhaust").connect(filter("tail", "lowpass", 420, 0.8)).connect(filter("boom", "peaking", 105, 1.1, 4)).connect(this.master);
    const hp = filter("musicLow", "highpass", 70), sh = filter("musicHigh", "highshelf", 4500, 0.7, -7); hp.connect(sh).connect(gain("music")).connect(this.g.tape);
    const hall = c.createBuffer(2, Math.floor(c.sampleRate * 3), c.sampleRate); for (let k = 0; k < 2; k++) { const d = hall.getChannelData(k); let low = 0; for (let i = 0; i < d.length; i++) { const t = i / c.sampleRate; low += ((Math.random() * 2 - 1) - low) * (0.12 + 0.4 * Math.exp(-t * 2)); d[i] = low * Math.exp(-t * 2.1) * Math.min(1, t * 40); } }
    const room = c.createConvolver(); room.buffer = hall; this.g.music.connect(gain("hall")).connect(room).connect(this.g.tape);
    if (c instanceof AudioContext) { this.tape ??= c.createMediaElementSource(this.music); this.tape.disconnect(); this.tape.connect(hp); }
    this.live = true;
    if (ready) try {
      const l = await loadLoops(); if (!current()) return;
      this.six = new AudioWorkletNode(c, "six", { numberOfInputs: 0, numberOfOutputs: 3, outputChannelCount: [1, 1, 1], processorOptions: { ...l, loops: map.loops } });
      this.six.connect(this.g.engine, 0); this.six.connect(this.g.exhaust, 1); this.six.connect(this.g.near, 2); this.heard = performance.now() + 1500;
    } catch (e) { console.warn("Engine sound is unavailable", e); }
  }
  stream() { if (!this.ctx) return null; if (!this.record) { this.record = this.ctx.createMediaStreamDestination(); this.g.out.connect(this.record); } return this.record.stream; }
  setMuted(m: boolean) { this.muted = m; }

  update(car: Car, wiper: number, active: boolean) { if (!this.ctx) return; if (this.live) this.apply(car, wiper, active, this.ctx.currentTime); this.watch(active); }
  /** null on snow; otherwise how rough the ground is: 0 smooth asphalt, 1 dirt. */
  ground: number | null = null;
  /** Played through a phone or laptop speaker, which has no low end. */
  small = false;
  /** Called once when the system has taken the sound away and only a touch can bring it back. */
  onLost: (() => void) | null = null; private told = false;
  private stats = { rebuilt: 0, woken: 0, stalls: 0 }; private clock = [0, 0];
  /** One line for the settings panel, so a report from a real device says something. */
  report() { const c = this.ctx, s = this.stats; return !c ? "ще не запущено" : `${c.state === "running" ? "працює" : "зупинено"} · ${Math.round(c.sampleRate / 1000)} кГц · пауз ${s.stalls} · пробуджень ${s.woken} · відновлень ${s.rebuilt}${this.six ? "" : " · без мотора"}`; }
  /** Phones sometimes lose the audio route or a filter; notice silence and rebuild the mix. */
  private watch(active: boolean) {
    const now = performance.now(); if (now - this.looked < 250) return; this.looked = now;
    const c = this.ctx!, m = this.mix; if (c.currentTime !== this.beat) { this.beat = c.currentTime; this.moved = now; this.told = false; }
    else if (active && !this.told && now - this.moved > 1500) { this.told = true; this.onLost?.(); }
    if (c.state !== "running") { this.wake(); this.heard = now; this.clock = [0, 0]; return; }
    const [w, a] = this.clock; if (w && now - w < 1500 && (now - w) / 1000 - (c.currentTime - a) > 0.12) this.stats.stalls++; this.clock = [now, c.currentTime];
    if (!active || this.muted || !this.probe || !this.six || m.master * m.engine < 0.02) { this.heard = now; return; }
    const d = new Float32Array(this.probe.fftSize); this.probe.getFloatTimeDomainData(d); if (d.some(x => Math.abs(x) > 1e-5)) { this.heard = now; return; }
    if (now - this.heard > 900) { this.heard = now; this.stats.rebuilt++; this.six.disconnect(); for (const g of Object.values(this.g)) g.disconnect(); this.sources.forEach(s => s.stop()); this.sources = []; this.six = null; void this.build(c); }
  }
  apply(car: Car, wiper: number, active: boolean, t: number) {
    const set = (p: AudioParam, v: number, k = 0.04) => p.setTargetAtTime(v, t, k), m = this.mix, v = car.speed, gas = car.gas * (car.shift >= 0 ? 0.15 + 0.85 * Math.abs(car.shift * 2 - 1) : 1);
    set(this.master.gain, this.muted || !active ? 0 : m.master * 1.25, 0.08); set(this.g.tape.gain, this.muted ? 0 : m.master * 1.25, 0.08);
    const revs = Math.min(1, Math.max(0, (car.rpm - 800) / 5200));
    if (this.six) { const p = this.six.parameters; set(p.get("rpm")!, car.rpm, 0.012); set(p.get("load")!, Math.min(1, gas), 0.02); set(p.get("on")!, 1, 0.08); }
    const lift = (1.9 - 0.9 * gas) * (1 - 0.22 * Math.max(0, 1 - revs * 6) * (1 - gas)); set(this.g.engine.gain, 0.44 * lift * m.engine); set(this.g.exhaust.gain, 0.5 * lift * m.exhaust); set(this.f.inside.frequency, 650 + revs * 450 + gas * 700); set(this.f.tail.frequency, 300 + revs * 250 + gas * 350);
    set(this.g.near.gain, (this.small ? 0.29 * (0.62 + 0.95 * revs) * (1.4 - 0.4 * gas) : 0.05) * m.engine, 0.1);
    // The hiss of air and snow grows with speed but levels off, and ducks under a working engine.
    set(this.g.road.gain, (this.small ? 3 : 4.4) * (1 - 0.45 * gas), 0.12);
    const w = Math.min(1, v / 42) ** 1.6 * m.wind; set(this.g.windL.gain, 0.10 * w * (1 + 0.3 * Math.sin(t * 0.9))); set(this.g.windR.gain, 0.10 * w * (1 + 0.3 * Math.sin(t * 1.3))); set(this.f.windL.frequency, 260 + v * 9); set(this.f.windR.frequency, 240 + v * 8);
    const s = m.snow; set(this.g.roll.gain, Math.min(1, v / 26) * 0.13 * s); set(this.g.crunch.gain, Math.min(1, v / 8) * 0.014 * s * (1 + car.skid * 2)); const G = this.ground; set(this.g.scrub.gain, car.skid * (G === null ? 0.17 : 0.2) * s); set(this.f.scrub.frequency, G === null ? 420 + v * 16 : lerp(880 + 60 * Math.sin(t * 7), 420 + v * 12, G)); set(this.f.scrub.Q, G === null ? 1.2 : lerp(5, 0.8, G));
    // Tyres on tar hum low and even; on dirt they rattle and spit gravel.
    if (G !== null) { set(this.g.roll.gain, Math.min(1, v / 24) * lerp(0.19, 0.26, G) * s); set(this.g.crunch.gain, Math.min(1, v / 14) * lerp(0.008, 0.05, G) * s * (1 + car.skid)); }
    set(this.f.roll.frequency, G === null ? 150 : lerp(210 + v * 5, 260, G)); set(this.f.crunch.frequency, G === null ? 1500 : lerp(900 + v * 12, 1900, G)); set(this.g.bank.gain, Math.min(1, car.bank * 1.4) * Math.min(1, v / 9) * 0.6 * s);
    this.wiping += (wiper - this.wiping) * 0.4; set(this.g.wiper.gain, this.wiping * 0.045 * m.wipers, 0.02); const now = this.playing; { const last = now?.end || this.music.duration || 0, slow = this.slowed(); set(this.g.music.gain, 0.55 * m.music * (now?.gain ?? 1) * (now && now !== HOUSE ? fade(this.music.currentTime, last) : 1) * (slow ? 0.85 : 1), 0.05); set(this.g.hall.gain, slow ? HALL : 0); } if (now?.end && this.music.currentTime >= now.end) this.play(this.index + 1);
  }
  event(e: CarEvent) { if (this.live && this.ctx && !this.muted) this.knock(e, this.ctx.currentTime); }
  knock(e: CarEvent, t: number) {
    if (t - (this.last[e.kind] ?? -1) < 0.11) return; this.last[e.kind] = t; const c = this.master.context, k = this.mix.impacts;
    const thump = (f0: number, f1: number, len: number, g: number) => { const o = c.createOscillator(), a = c.createGain(), p = c.createStereoPanner(); p.pan.value = e.side * 0.6; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + len); a.gain.setValueAtTime(g * k, t); a.gain.exponentialRampToValueAtTime(0.0001, t + len); o.connect(a).connect(p).connect(this.master); o.start(t); o.stop(t + len); o.onended = () => p.disconnect(); };
    const burst = (freq: number, q: number, len: number, g: number) => { const n = c.createBufferSource(), f = c.createBiquadFilter(), a = c.createGain(), p = c.createStereoPanner(); p.pan.value = e.side * 0.6; n.buffer = this.noise; f.type = "bandpass"; f.frequency.value = freq; f.Q.value = q; a.gain.setValueAtTime(g * k, t); a.gain.exponentialRampToValueAtTime(0.0001, t + len); n.connect(f).connect(a).connect(p).connect(this.master); n.start(t, Math.random() * 2, len + 0.05); n.onended = () => p.disconnect(); };
    if (e.kind === "bank") { thump(85, 42, 0.18, 0.5 * e.force); burst(700, 0.5, 0.32, 0.6 * e.force); }
    else if (e.kind === "splash") { burst(1500, 0.45, 0.45, 0.42 * e.force); burst(420, 0.6, 0.22, 0.5 * e.force); }
    else if (e.kind === "shift") { thump(140, 70, 0.06, 0.07); burst(1800, 2, 0.04, 0.05); }
    else { thump(120, 34, 0.35, 0.95 * e.force); burst(420, 0.7, 0.4, 1.1 * e.force); burst(2600, 1.2, e.kind === "crash" ? 0.9 : 0.16, 0.5 * e.force); }
  }
  // --- car stereo ---
  onTrack: (() => void) | null = null;
  play(i: number) {
    if (!this.tracks.length) return; this.index = (i + this.tracks.length) % this.tracks.length; const t = this.tracks[this.index];
    if (this.playing !== t) { this.playing = t; this.music.src = t.url; } else this.music.currentTime = 0;
    this.pace();
    void this.music.play().catch(() => undefined); this.onTrack?.();
  }
  private playing: Track | null = null;
  /** Own tracks can run slowed down; the game's tune plays as written. */
  slow = true;
  private slowed() { return this.slow && !!this.playing && this.playing !== HOUSE; }
  pace() { const m = this.music as HTMLAudioElement & { webkitPreservesPitch?: boolean }; m.preservesPitch = false; if ("webkitPreservesPitch" in m) m.webkitPreservesPitch = false; m.defaultPlaybackRate = m.playbackRate = this.slowed() ? SLOW : 1; }
  /** A new ride opens with the track that was added last, from its first note. */
  begin() { this.play(this.tracks.length - 1); }
  resumeMusic() { if (!this.playing) this.play(Math.max(0, this.index)); else if (this.music.paused) void this.music.play().catch(() => undefined); }
  eject() { this.music.pause(); this.music.removeAttribute("src"); this.music.load(); for (const t of this.tracks) if (t.id) URL.revokeObjectURL(t.url); this.tracks = []; this.index = -1; this.playing = null; this.onTrack?.(); }
}
