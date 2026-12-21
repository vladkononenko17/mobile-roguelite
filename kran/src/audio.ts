/**
 * All sounds are synthesised with WebAudio, no files.
 *
 * Space: everything sits in a tiled underpass, so the mix runs through a generated
 * reverb. Around you: traffic rumbling overhead, cars passing, a far horn, people
 * walking through, a metro train under the floor, the hum of the tubes.
 * The machine plays its tune quietly, filtered and mostly reverberant, as if
 * heard from a couple of steps away; its mechanical noises are a bit closer.
 */
export class Sound {
  ctx: AudioContext | null = null;
  muted = false;
  private master!: GainNode;
  private reverb!: ConvolverNode;
  private verbIn!: GainNode;
  /** The machine's speaker: dull and roomy. */
  private machineBus!: GainNode;
  /** Mechanics of the machine (coin, motor, clack): close but in the room. */
  private mechBus!: GainNode;
  private ambBus!: GainNode;
  private motorGain!: GainNode;
  private motorOsc!: OscillatorNode;
  private trafficGain!: GainNode;
  private noise!: AudioBuffer;
  private musicT = 0;
  private step = 0;
  private timers = { car: 3, horn: 30, steps: 6, train: 40 };
  private t = 0;

  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === "suspended") void this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    this.ctx = ctx;
    this.noise = this.noiseBuf(3, "pink");

    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.9;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.ratio.value = 3;
    this.master.connect(comp).connect(ctx.destination);

    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this.impulse(2.6);
    this.verbIn = ctx.createGain();
    this.verbIn.gain.value = 1;
    const verbOut = ctx.createGain();
    verbOut.gain.value = 0.55;
    this.verbIn.connect(this.reverb).connect(verbOut).connect(this.master);

    // the machine's speaker: low-passed, quiet, mostly reflections
    this.machineBus = ctx.createGain();
    this.machineBus.gain.value = 0.5;
    const mlp = ctx.createBiquadFilter();
    mlp.type = "lowpass";
    mlp.frequency.value = 1900;
    const mDry = ctx.createGain();
    mDry.gain.value = 0.35;
    const mWet = ctx.createGain();
    mWet.gain.value = 0.9;
    this.machineBus.connect(mlp);
    mlp.connect(mDry).connect(this.master);
    mlp.connect(mWet).connect(this.verbIn);

    this.mechBus = ctx.createGain();
    this.mechBus.gain.value = 0.8;
    const mechWet = ctx.createGain();
    mechWet.gain.value = 0.35;
    this.mechBus.connect(this.master);
    this.mechBus.connect(mechWet).connect(this.verbIn);

    // the city and the underpass around you: half as loud as before, the machine stays as it was
    this.ambBus = ctx.createGain();
    this.ambBus.gain.value = 0.5;
    const aWet = ctx.createGain();
    aWet.gain.value = 0.6;
    this.ambBus.connect(this.master);
    this.ambBus.connect(aWet).connect(this.verbIn);

    // gantry motor
    this.motorOsc = ctx.createOscillator();
    this.motorOsc.type = "sawtooth";
    this.motorOsc.frequency.value = 110;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 600;
    this.motorGain = ctx.createGain();
    this.motorGain.gain.value = 0;
    this.motorOsc.connect(lp).connect(this.motorGain).connect(this.mechBus);
    this.motorOsc.start();

    // traffic rumbling overhead: deep noise that swells slowly
    const brown = ctx.createBufferSource();
    brown.buffer = this.noiseBuf(4, "brown");
    brown.loop = true;
    const blp = ctx.createBiquadFilter();
    blp.type = "lowpass";
    blp.frequency.value = 220;
    this.trafficGain = ctx.createGain();
    this.trafficGain.gain.value = 0.22;
    brown.connect(blp).connect(this.trafficGain).connect(this.ambBus);
    brown.start();
    // room tone: the air of a long tiled tunnel
    const air = ctx.createBufferSource();
    air.buffer = this.noise;
    air.loop = true;
    const abp = ctx.createBiquadFilter();
    abp.type = "bandpass";
    abp.frequency.value = 700;
    abp.Q.value = 0.4;
    const ag = ctx.createGain();
    ag.gain.value = 0.018;
    air.connect(abp).connect(ag).connect(this.ambBus);
    air.start();
    // fluorescent tubes
    for (const [f, v] of [[100, 0.003], [200, 0.0015]] as const) {
      const o = ctx.createOscillator();
      o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.value = v;
      o.connect(g).connect(this.master);
      o.start();
    }
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.9, this.ctx.currentTime, 0.05);
  }

  private noiseBuf(sec: number, kind: "pink" | "brown"): AudioBuffer {
    const ctx = this.ctx!;
    const b = ctx.createBuffer(1, Math.floor(ctx.sampleRate * sec), ctx.sampleRate);
    const d = b.getChannelData(0);
    let last = 0, b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < d.length; i++) {
      const w = Math.random() * 2 - 1;
      if (kind === "brown") {
        last = (last + 0.02 * w) / 1.02;
        d[i] = last * 3.5;
      } else {
        b0 = 0.99765 * b0 + w * 0.099;
        b1 = 0.963 * b1 + w * 0.2965;
        b2 = 0.57 * b2 + w * 1.0526;
        d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2;
      }
    }
    return b;
  }

  /** A tiled tunnel: a few early slaps, then a long bright tail. */
  private impulse(sec: number): AudioBuffer {
    const ctx = this.ctx!;
    const n = Math.floor(ctx.sampleRate * sec);
    const b = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      for (let i = 0; i < n; i++) {
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 2.6) * 0.6;
      }
      for (const [ms, a] of [[11, 0.5], [23, 0.35], [37, 0.3], [61, 0.22]] as const) {
        const k = Math.floor((ms + ch * 3) * ctx.sampleRate / 1000);
        if (k < n) d[k] += a * (ch ? -1 : 1);
      }
    }
    return b;
  }

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, when = 0, slide = 0, dest?: AudioNode, attack = 0.005): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + when;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq + slide), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(dest ?? this.mechBus);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private burst(dur: number, freq: number, vol: number, when = 0, dest?: AudioNode, q = 1.2, pan = 0): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + when;
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node: AudioNode = s.connect(f).connect(g);
    if (pan && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      node = node.connect(p);
    }
    node.connect(dest ?? this.mechBus);
    s.start(t, Math.random() * 2);
    s.stop(t + dur + 0.05);
  }

  // ------------------------------------------------------------ city and underpass

  /** A car passing on the street above: a slow swell of filtered noise moving across. */
  private car(): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const dur = 3 + Math.random() * 3;
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.setValueAtTime(200, t);
    f.frequency.linearRampToValueAtTime(600 + Math.random() * 500, t + dur * 0.5);
    f.frequency.linearRampToValueAtTime(180, t + dur);
    const g = ctx.createGain();
    const peak = 0.05 + Math.random() * 0.07;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + dur * 0.5);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const p = ctx.createStereoPanner();
    const dir = Math.random() < 0.5 ? -1 : 1;
    p.pan.setValueAtTime(-0.8 * dir, t);
    p.pan.linearRampToValueAtTime(0.8 * dir, t + dur);
    s.connect(f).connect(g).connect(p).connect(this.ambBus);
    s.start(t, Math.random() * 2);
    s.stop(t + dur + 0.1);
  }

  private horn(): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const base = 300 + Math.random() * 120;
    const f = ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = 900;
    const g = ctx.createGain();
    g.gain.value = 0;
    const len = 0.25 + Math.random() * 0.4;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.015, t + 0.03);
    g.gain.setValueAtTime(0.015, t + len);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len + 0.1);
    f.connect(g).connect(this.verbIn);
    for (const m of [1, 1.26]) {
      const o = ctx.createOscillator();
      o.type = "sawtooth";
      o.frequency.value = base * m;
      o.connect(f);
      o.start(t);
      o.stop(t + len + 0.2);
    }
  }

  /** Someone walks through the underpass: heels on granite, echoing off the tiles. */
  private footsteps(): void {
    const n = 6 + ((Math.random() * 8) | 0);
    const rate = 0.48 + Math.random() * 0.12;
    const dir = Math.random() < 0.5 ? -1 : 1;
    const loud = 0.05 + Math.random() * 0.06;
    for (let i = 0; i < n; i++) {
      const k = i / (n - 1);
      const v = loud * Math.sin(k * Math.PI) + 0.004;
      this.burst(0.05, 1800 + Math.random() * 600, v, i * rate, this.ambBus, 2.5, dir * (-0.9 + 1.8 * k));
      this.burst(0.03, 400, v * 0.6, i * rate, this.ambBus, 1.5, dir * (-0.9 + 1.8 * k));
    }
  }

  /** A metro train under the floor: a long low swell. */
  private train(): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const s = ctx.createBufferSource();
    s.buffer = this.noiseBuf(3, "brown");
    s.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = 110;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.175, t + 4);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 10);
    s.connect(f).connect(g).connect(this.master);
    s.start(t);
    s.stop(t + 10.2);
  }

  // ------------------------------------------------------------ the machine

  coin(): void {
    // the coin drops through the acceptor and lands in the cash box
    this.tone(2350, 0.25, "sine", 0.14);
    this.tone(3520, 0.16, "sine", 0.06, 0.01);
    this.burst(0.05, 3000, 0.2, 0.08);
    this.burst(0.05, 2400, 0.16, 0.16);
    this.burst(0.09, 900, 0.25, 0.28);
    this.tone(1319, 0.14, "triangle", 0.05, 0.38, 0, this.machineBus);
    this.tone(1760, 0.2, "triangle", 0.05, 0.46, 0, this.machineBus);
  }

  start(): void {
    [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.18, "triangle", 0.08, i * 0.09, 0, this.machineBus));
  }

  clack(): void {
    this.burst(0.04, 1800, 0.4);
    this.tone(160, 0.09, "triangle", 0.12);
  }

  thud(k: number): void {
    this.burst(0.07, 220 + 180 * k, 0.12 * k, 0, this.mechBus, 0.8);
  }

  slip(): void {
    this.tone(330, 0.4, "triangle", 0.06, 0, -170, this.machineBus);
  }

  win(): void {
    const notes = [523, 659, 784, 1047, 784, 1047, 1319];
    notes.forEach((f, i) => this.tone(f, 0.22, "square", 0.05, i * 0.12, 0, this.machineBus));
    this.tone(1568, 0.8, "triangle", 0.07, notes.length * 0.12, 0, this.machineBus);
    this.burst(0.12, 500, 0.25, 0.1);
  }

  miss(): void {
    [392, 349, 330, 262].forEach((f, i) => this.tone(f, 0.22, "triangle", 0.05, i * 0.16, 0, this.machineBus));
  }

  tick(): void {
    this.tone(1800, 0.03, "square", 0.025, 0, 0, this.machineBus);
  }

  /** Called every frame. */
  update(dt: number, motor: number, attract: boolean): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    this.t += dt;
    this.motorGain.gain.setTargetAtTime(motor * 0.035, now, 0.05);
    this.motorOsc.frequency.setTargetAtTime(90 + motor * 70 + Math.sin(now * 30) * 3, now, 0.05);
    this.trafficGain.gain.setTargetAtTime(0.18 + 0.08 * Math.sin(this.t * 0.11) + 0.05 * Math.sin(this.t * 0.37), now, 0.5);

    const T = this.timers;
    T.car -= dt;
    if (T.car <= 0) { this.car(); T.car = 3 + Math.random() * 9; }
    T.horn -= dt;
    if (T.horn <= 0) { this.horn(); T.horn = 25 + Math.random() * 50; }
    T.steps -= dt;
    if (T.steps <= 0) { this.footsteps(); T.steps = 9 + Math.random() * 16; }
    T.train -= dt;
    if (T.train <= 0) { this.train(); T.train = 50 + Math.random() * 50; }

    // the machine's tune: a gentle arcade waltz with chords, quieter while you play
    this.musicT -= dt;
    if (this.musicT <= 0) {
      const beat = 0.2;
      this.musicT = beat;
      const prog = [[0, 4, 7], [9, 12, 16], [5, 9, 12], [7, 11, 14]];
      const mel = [12, 16, 19, 16, 14, 12, 11, 12, 16, 21, 19, 16, 14, 16, 12, -1,
        12, 14, 16, 19, 21, 19, 16, 14, 11, 14, 19, 17, 16, 14, 12, -1];
      const root = 261.63;
      const vol = attract ? 1 : 0.6;
      const bar = Math.floor(this.step / 8) % 4;
      const n = mel[this.step % mel.length];
      if (n >= 0) {
        this.tone(root * Math.pow(2, n / 12), 0.32, "triangle", 0.05 * vol, 0, 0, this.machineBus, 0.01);
        this.tone(root * 2 * Math.pow(2, n / 12), 0.12, "sine", 0.012 * vol, 0, 0, this.machineBus);
      }
      if (this.step % 4 === 0) {
        for (const c of prog[bar]) this.tone((root / 2) * Math.pow(2, c / 12), 0.7, "sine", 0.02 * vol, 0, 0, this.machineBus, 0.03);
        this.tone((root / 4) * Math.pow(2, prog[bar][0] / 12), 0.5, "triangle", 0.05 * vol, 0, 0, this.machineBus, 0.01);
      }
      this.step++;
    }
  }
}
