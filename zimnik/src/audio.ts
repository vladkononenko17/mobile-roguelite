// All sound is synthesised: a straight six on an AudioWorklet, wind, tyres on snow, wipers, knocks.
// The player's own music can be added and is played as if from the car's speakers.
import type { Car, CarEvent } from "./physics.ts";
import type { Mix } from "./save.ts";

const WORKLET = /* js */ `
class Six extends AudioWorkletProcessor {
  static get parameterDescriptors(){ return [{name:'rpm',defaultValue:850},{name:'load',defaultValue:0},{name:'on',defaultValue:0}]; }
  constructor(){ super(); this.ph=0; this.cyl=0; this.gain=[1,.93,1.05,.96,1.03,.9]; this.p=[]; this.n=1; this.r=[[62,.985],[118,.982],[205,.975],[410,.95],[820,.9]].map(([f,q])=>({c:2*q*Math.cos(6.2832*f/sampleRate),q:q*q,a:0,b:0})); this.lp=0; this.lp2=0; this.w=0; this.o=0; }
  noise(){ this.n=(Math.imul(this.n,1664525)+1013904223)|0; return this.n/2147483648; }
  process(_,out,par){ const A=out[0][0], B=out[1][0]; if(!A) return true; const N=A.length;
    for(let i=0;i<N;i++){ const rpm=par.rpm.length>1?par.rpm[i]:par.rpm[0], load=par.load.length>1?par.load[i]:par.load[0], on=par.on.length>1?par.on[i]:par.on[0];
      this.w+=(this.noise()-this.w)*.0007; const f=rpm/60*3*(1+this.w*(.35-.25*load)); this.ph+=f/sampleRate;
      if(this.ph>=1){ this.ph-=1; this.cyl=(this.cyl+1)%6; const j=this.gain[this.cyl]*(1+this.noise()*(.14-.08*load)); this.p.push({t:0,g:j,d:.0028+.0022*(1-load),k:Math.min(.012,.45/f)}); if(this.p.length>7) this.p.shift(); }
      let e=0,h=0; for(const p of this.p){ const t=p.t/sampleRate; e+=p.g*Math.exp(-t/p.d)*Math.sin(3.1416*Math.min(1,t/p.k)); h+=p.g*Math.exp(-t/.0011)*this.noise(); p.t++; }
      const x=e*(.35+.65*load)+h*(.05+.16*load); let y=x*.5; const g=[.05,.055,.045,.028,.014]; for(let k=0;k<5;k++){ const r=this.r[k]; const v=x+r.c*r.a-r.q*r.b; r.b=r.a; r.a=v; y+=v*g[k]; }
      const cut=.05+.22*load+rpm/7000*.12; this.lp+=(y-this.lp)*cut; this.lp2+=(this.lp-this.lp2)*Math.min(1,cut*1.7);
      const a=6.2832*(this.o+=rpm/60/sampleRate); if(this.o>1000) this.o-=1000; const mech=Math.sin(a*6)*.10+Math.sin(a*9+.4)*.05+Math.sin(a*12+1)*.035*load+Math.sin(a*1.5)*.05;
      A[i]=Math.tanh((this.lp2*.8+mech*(.2+.5*load))*1.3)*on; if(B) B[i]=Math.tanh(y*1.1)*on*(.3+.7*load); }
    return true; } }
registerProcessor('six',Six);`;

export class Sound {
  ctx: AudioContext | null = null; readonly music = new Audio(); tracks: { name: string; url: string }[] = []; index = -1;
  private six: AudioWorkletNode | null = null; private g: Record<string, GainNode> = {}; private f: Record<string, BiquadFilterNode> = {};
  private master!: GainNode; private record: MediaStreamAudioDestinationNode | null = null; private noise!: AudioBuffer; private wiping = 0; private muted = false; private mix: Mix;
  constructor(mix: Mix) { this.mix = mix; this.music.addEventListener("ended", () => this.play(this.index + 1)); }

  async start() {
    if (this.ctx) { void this.ctx.resume(); return; }
    const c = (this.ctx = new AudioContext({ latencyHint: "interactive" })); void c.resume();
    this.master = c.createGain(); this.master.gain.value = 0; const comp = c.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 5; comp.attack.value = 0.004; this.master.connect(comp).connect(c.destination); this.g.out = c.createGain(); comp.connect(this.g.out);
    this.noise = c.createBuffer(1, c.sampleRate * 3, c.sampleRate); const d = this.noise.getChannelData(0); let b = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; b = b * 0.985 + w * 0.015; d[i] = w * 0.45 + b * 3.2; }
    const loop = (key: string, type: BiquadFilterType, freq: number, q: number, pan = 0) => { const s = c.createBufferSource(); s.buffer = this.noise; s.loop = true; s.playbackRate.value = 0.9 + Math.random() * 0.2; const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q; const g = c.createGain(); g.gain.value = 0; const p = c.createStereoPanner(); p.pan.value = pan; s.connect(f).connect(g).connect(p).connect(this.master); s.start(0, Math.random() * 2); this.f[key] = f; this.g[key] = g; };
    loop("windL", "bandpass", 420, 0.6, -0.7); loop("windR", "bandpass", 380, 0.6, 0.7); loop("roll", "lowpass", 180, 0.7); loop("crunch", "bandpass", 1500, 0.8); loop("scrub", "bandpass", 620, 1.2); loop("bank", "bandpass", 950, 0.5); loop("wiper", "bandpass", 1150, 2.5, -0.15);
    this.g.engine = c.createGain(); this.g.exhaust = c.createGain(); const cabin = c.createBiquadFilter(); cabin.type = "lowpass"; cabin.frequency.value = 900; this.f.cabin = cabin; const tail = c.createBiquadFilter(); tail.type = "lowpass"; tail.frequency.value = 260;
    this.g.engine.connect(cabin).connect(this.master); this.g.exhaust.connect(tail).connect(this.master);
    const el = c.createMediaElementSource(this.music), hp = c.createBiquadFilter(), sh = c.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 70; sh.type = "highshelf"; sh.frequency.value = 4500; sh.gain.value = -7; this.g.music = c.createGain(); el.connect(hp).connect(sh).connect(this.g.music).connect(this.master);
    try {
      const url = URL.createObjectURL(new Blob([WORKLET], { type: "text/javascript" })); await c.audioWorklet.addModule(url); URL.revokeObjectURL(url);
      this.six = new AudioWorkletNode(c, "six", { numberOfInputs: 0, numberOfOutputs: 2, outputChannelCount: [1, 1] }); this.six.connect(this.g.engine, 0); this.six.connect(this.g.exhaust, 1);
    } catch { /* Without worklets the engine stays silent; the rest still plays. */ }
  }
  stream() { if (!this.ctx) return null; if (!this.record) { this.record = this.ctx.createMediaStreamDestination(); this.g.out.connect(this.record); } return this.record.stream; }
  setMuted(m: boolean) { this.muted = m; }

  update(car: Car, wiper: number, active: boolean) {
    const c = this.ctx; if (!c) return; const t = c.currentTime, set = (p: AudioParam, v: number, k = 0.04) => p.setTargetAtTime(v, t, k), m = this.mix, v = car.speed;
    set(this.master.gain, this.muted || !active ? 0 : m.master, 0.08);
    if (this.six) { set(this.six.parameters.get("rpm")!, car.crashed ? 300 : car.rpm, 0.025); set(this.six.parameters.get("load")!, Math.max(0.05, car.gas * (car.shift >= 0 ? 0.35 : 1)), 0.05); set(this.six.parameters.get("on")!, car.crashed ? 0 : 1, 0.1); }
    set(this.g.engine.gain, 0.8 * m.engine); set(this.g.exhaust.gain, 0.95 * m.exhaust); set(this.f.cabin.frequency, 520 + car.rpm * 0.22 + car.gas * 700);
    const w = (v / 40) ** 2 * m.wind; set(this.g.windL.gain, 0.5 * w * (1 + 0.3 * Math.sin(t * 0.9))); set(this.g.windR.gain, 0.5 * w * (1 + 0.3 * Math.sin(t * 1.3))); set(this.f.windL.frequency, 260 + v * 16); set(this.f.windR.frequency, 240 + v * 15);
    const s = m.snow; set(this.g.roll.gain, Math.min(1, v / 26) * 0.62 * s); set(this.g.crunch.gain, Math.min(1, v / 8) * 0.045 * s * (1 + car.skid * 2)); set(this.g.scrub.gain, car.skid * 0.34 * s); set(this.f.scrub.frequency, 420 + v * 16); set(this.g.bank.gain, Math.min(1, car.bank * 1.4) * Math.min(1, v / 9) * 0.8 * s);
    this.wiping += (wiper - this.wiping) * 0.4; set(this.g.wiper.gain, this.wiping * 0.05 * m.wipers, 0.02); set(this.g.music.gain, 0.55 * m.music);
  }
  event(e: CarEvent) {
    const c = this.ctx; if (!c || this.muted) return; const t = c.currentTime, k = this.mix.impacts;
    const thump = (f0: number, f1: number, len: number, g: number) => { const o = c.createOscillator(), a = c.createGain(), p = c.createStereoPanner(); p.pan.value = e.side * 0.6; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + len); a.gain.setValueAtTime(g * k, t); a.gain.exponentialRampToValueAtTime(0.0001, t + len); o.connect(a).connect(p).connect(this.master); o.start(t); o.stop(t + len); };
    const burst = (freq: number, q: number, len: number, g: number) => { const n = c.createBufferSource(), f = c.createBiquadFilter(), a = c.createGain(), p = c.createStereoPanner(); p.pan.value = e.side * 0.6; n.buffer = this.noise; f.type = "bandpass"; f.frequency.value = freq; f.Q.value = q; a.gain.setValueAtTime(g * k, t); a.gain.exponentialRampToValueAtTime(0.0001, t + len); n.connect(f).connect(a).connect(p).connect(this.master); n.start(t, Math.random() * 2, len + 0.05); };
    if (e.kind === "bank") { thump(85, 42, 0.18, 0.5 * e.force); burst(700, 0.5, 0.32, 0.6 * e.force); }
    else if (e.kind === "shift") { thump(140, 70, 0.06, 0.07); burst(1800, 2, 0.04, 0.05); }
    else { thump(120, 34, 0.35, 0.95 * e.force); burst(420, 0.7, 0.4, 1.1 * e.force); burst(2600, 1.2, e.kind === "crash" ? 0.9 : 0.16, 0.5 * e.force); }
  }
  addFiles(files: FileList) { for (const f of files) this.tracks.push({ name: f.name.replace(/\.[^.]+$/, ""), url: URL.createObjectURL(f) }); if (this.index < 0) this.play(0); }
  play(i: number) { if (!this.tracks.length) return; this.index = (i + this.tracks.length) % this.tracks.length; this.music.src = this.tracks[this.index].url; void this.music.play().catch(() => undefined); }
}
