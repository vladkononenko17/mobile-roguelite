/**
 * All sounds are synthesised with WebAudio: coin clinks, the gantry motor whine, the claw
 * clack, plush thuds, the machine's little tune, the fluorescent hum of the underpass.
 */
export class Sound {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private motorGain!: GainNode;
  private motorOsc!: OscillatorNode;
  private musicGain!: GainNode;
  private musicT = 0;
  private step = 0;
  muted = false;

  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === "suspended") void this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.8;
    this.master.connect(ctx.destination);

    // gantry motor: a filtered sawtooth with a little wobble
    this.motorOsc = ctx.createOscillator();
    this.motorOsc.type = "sawtooth";
    this.motorOsc.frequency.value = 110;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 700;
    this.motorGain = ctx.createGain();
    this.motorGain.gain.value = 0;
    this.motorOsc.connect(lp).connect(this.motorGain).connect(this.master);
    this.motorOsc.start();

    // underpass: low hum of the tubes and a soft room noise
    const hum = ctx.createOscillator();
    hum.frequency.value = 100;
    const hg = ctx.createGain();
    hg.gain.value = 0.012;
    hum.connect(hg).connect(this.master);
    hum.start();
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuf(2);
    noise.loop = true;
    const nf = ctx.createBiquadFilter();
    nf.type = "lowpass";
    nf.frequency.value = 400;
    const ng = ctx.createGain();
    ng.gain.value = 0.05;
    noise.connect(nf).connect(ng).connect(this.master);
    noise.start();

    this.musicGain = ctx.createGain();
    this.musicGain.gain.value = 0.045;
    this.musicGain.connect(this.master);
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.05);
  }

  private noiseBuf(sec: number): AudioBuffer {
    const ctx = this.ctx!;
    const b = ctx.createBuffer(1, ctx.sampleRate * sec, ctx.sampleRate);
    const d = b.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) {
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      d[i] = last * 3.5;
    }
    return b;
  }

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, when = 0, slide = 0, dest?: AudioNode): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + when;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq + slide), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(dest ?? this.master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private burst(dur: number, freq: number, vol: number, when = 0): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + when;
    const s = ctx.createBufferSource();
    const b = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * dur), ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    s.buffer = b;
    const f = ctx.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.value = freq;
    f.Q.value = 1.2;
    const g = ctx.createGain();
    g.gain.value = vol;
    s.connect(f).connect(g).connect(this.master);
    s.start(t);
  }

  coin(): void {
    // the coin rattles through the acceptor
    this.tone(2350, 0.25, "sine", 0.18);
    this.tone(3520, 0.18, "sine", 0.08, 0.01);
    this.burst(0.05, 3000, 0.25, 0.08);
    this.burst(0.05, 2400, 0.2, 0.16);
    this.burst(0.08, 900, 0.3, 0.28);
    this.tone(880, 0.12, "square", 0.04, 0.36);
    this.tone(1320, 0.16, "square", 0.04, 0.44);
  }

  start(): void {
    [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.12, "square", 0.05, i * 0.08));
  }

  clack(): void {
    this.burst(0.04, 1800, 0.5);
    this.tone(180, 0.08, "triangle", 0.15);
  }

  thud(k: number): void {
    this.burst(0.06, 250 + 200 * k, 0.15 * k);
  }

  slip(): void {
    this.tone(330, 0.35, "triangle", 0.1, 0, -180);
  }

  win(): void {
    const notes = [523, 659, 784, 1047, 784, 1047, 1319];
    notes.forEach((f, i) => this.tone(f, 0.18, "square", 0.07, i * 0.11));
    this.tone(1568, 0.6, "triangle", 0.08, notes.length * 0.11);
  }

  miss(): void {
    [392, 349, 330, 262].forEach((f, i) => this.tone(f, 0.18, "square", 0.04, i * 0.14));
  }

  tick(): void {
    this.tone(1800, 0.03, "square", 0.03);
  }

  beep(): void {
    this.tone(1046, 0.08, "square", 0.05);
  }

  /** Called every frame. */
  update(dt: number, motor: number, attract: boolean): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    this.motorGain.gain.setTargetAtTime(motor * 0.05, t, 0.05);
    this.motorOsc.frequency.setTargetAtTime(90 + motor * 70 + Math.sin(t * 30) * 3, t, 0.05);
    // a cheerful little loop from the machine's speaker
    this.musicT -= dt;
    if (this.musicT <= 0) {
      this.musicT = attract ? 0.19 : 0.16;
      const scale = [0, 4, 7, 12, 9, 7, 4, 2, 0, 4, 7, 9, 12, 14, 12, 7];
      const bass = [0, 0, 5, 5, 7, 7, 5, 5];
      const n = scale[this.step % scale.length];
      const base = 392;
      this.tone(base * Math.pow(2, n / 12), 0.12, "square", 0.6, 0, 0, this.musicGain);
      if (this.step % 2 === 0) this.tone((base / 4) * Math.pow(2, bass[(this.step / 2) % bass.length | 0] / 12), 0.2, "triangle", 0.9, 0, 0, this.musicGain);
      this.step++;
    }
  }
}
