// Vehicle model: a rigid body on four load-sensitive tyres on packed snow, stepped at 120 Hz.
// Longitudinal drive goes mostly to the rear axle, so the car rotates on throttle and
// can be set into a slide with the handbrake. A light helper trims the steering in a slide.
// Tuned against measured manoeuvres, see TUNE and tests/zimnik.test.mjs.
import { clamp, lerp, step01, type Track, type Tree, type Lamp } from "./track.ts";

export const STEP = 1 / 120;
export interface Input { steer: number; throttle: number; brake: number; handbrake: number; digital: boolean; assist: boolean }
export interface Surface {
  centre(s: number): number; slope(s: number): number; grade(s: number): number; tilt(s: number): number;
  edge(s: number, side: number): number; relief(s: number, off: number): number;
  trees(cell: number): Tree[]; treeCell(s: number): number;
  lamps?(s: number): Lamp[];
  /** Roads other than packed snow describe their own grip and drag. */
  feel?(s: number, off: number): Feel;
  top?: number;
}
/** mu: grip; loose, deep: how far the wheel is into soft ground, 0..1; dust: what it throws up. */
export interface Feel { mu: number; loose: number; deep: number; dust: number }
export interface Wheel { x: number; z: number; load: number; slip: number; spin: number; deep: number; skid: number; travel: number }
export type CarEvent = { kind: "tree" | "bank" | "pole" | "crash" | "shift" | "splash"; force: number; side: number; id?: number };

const MASS = 1445, FRONT = 1.36, REAR = 1.40, BASE = FRONT + REAR, G = 9.81;
const INERTIA = 2480, TYRE = 0.318, CG = 0.52;
const HALF_W = 0.78, NOSE = 2.15, TAIL = 2.2;
const GEARS = [0, 11.45, 7.36, 5.09, 3.98, 3.1], REVERSE = 10.3;
const RPM = 60 / (2 * Math.PI) / TYRE;
export const TOP_SPEED = 150;

/** Fitted constants. The reference curves live in tests/zimnik.test.mjs. */
export const TUNE = {
  mu: 0.6364, rearBias: 0.9337, bite: 12.29, fade: 0.2211, slide: 0.779,
  lock: 0.2164, lockFall: 0.00438, steerRate: 8.63, rack: 1.192,
  helpBeta: 0.4541, helpYaw: 0.0255, helpMax: 0.4653, give: 0.4538,
  yawDamp: 1314, slideDamp: 2601, catchGrip: 0.4, catchYaw: 0.2739, drive: 0.9533, powerSlide: 0.0177,
};

const approach = (v: number, to: number, rate: number, h: number) => v + (to - v) * (1 - Math.exp(-rate * h));

export class Car {
  s = 0; x = 0; yaw = 0; u = 0; v = 0; r = 0;
  speed = 0; beta = 0; ax = 0; az = 0;
  steer = 0; delta = 0; trim = 0; gas = 0; brake = 0; hand = 0;
  gear = 1; nextGear = 1; shift = -1; settle = 0; rpm = 850; backing = 0;
  catching = 0; afterHand = 0;
  wheels: Wheel[] = [0, 1, 2, 3].map(i => ({ x: i % 2 ? 0.76 : -0.76, z: i < 2 ? FRONT : -REAR, load: 0, slip: 0, spin: 0, deep: 0, skid: 0, travel: 0 }));
  // Body and head motion, all in metres and radians.
  heave = 0; heaveV = 0; pitch = 0; pitchV = 0; roll = 0; rollV = 0;
  headX = 0; headXV = 0; headY = 0; headYV = 0; headRoll = 0; headRollV = 0; headNod = 0; headNodV = 0;
  roadPitch = 0; roadRoll = 0; bank = 0; skid = 0; edgeHit = 0;
  time = 0; crashed = false; crashAge = 0; bestSlide = 0; slideLength = 0; longestSlide = 0;
  /** Steering wheel angle in radians, positive to the right, with some inertia. */
  wheel = 0; wheelV = 0;
  events: CarEvent[] = [];
  private road: Surface;
  downPoles = new Set<number>();

  constructor(road: Surface, s = 0) {
    this.road = road; this.s = s; this.x = road.centre(s); this.yaw = Math.atan(road.slope(s));
  }

  advance(input: Input) {
    const h = STEP;
    this.time += h;
    if (this.crashed) { this.crashAge += h; this.settleBody(h, 0, 0); this.rpm = approach(this.rpm, 800 + 25 * Math.sin(this.time * 9), 3, h); this.gas = approach(this.gas, 0, 8, h); this.brake = approach(this.brake, 0, 8, h); this.skid *= 0.97; this.bank *= 0.97; this.u *= 0.9; this.v *= 0.9; this.r *= 0.9; this.speed = Math.hypot(this.u, this.v); return; }
    const T = TUNE, spd = this.speed;
    let throttle = clamp(input.throttle, 0, 1), braking = clamp(input.brake, 0, 1);

    // --- gearbox: brake held at rest selects reverse, throttle selects first ---
    if (this.gear < 0) {
      if (throttle > 0.1 && this.u > -0.5) { this.gear = 1; this.settle = 0.4; }
      else [throttle, braking] = [braking, throttle];
    } else {
      this.backing = braking > 0.5 && spd < 0.4 && throttle < 0.05 ? this.backing + h : 0;
      if (this.backing > 0.4) { this.gear = -1; this.shift = -1; this.backing = 0; [throttle, braking] = [braking, 0]; }
    }
    this.settle = Math.max(0, this.settle - h);
    if (this.shift >= 0) {
      this.shift += h / 0.58;
      if (this.shift >= 0.5) this.gear = this.nextGear;
      if (this.shift >= 1) this.shift = -1;
    } else if (this.gear > 0 && !this.settle) {
      const up = this.gear < 4 ? 5300 : 4750;
      if (this.gear < 5 && spd * RPM * GEARS[this.gear] > up) this.change(this.gear + 1);
      else if (this.gear > 1 && spd * RPM * GEARS[this.gear - 1] < 3500) this.change(this.gear - 1);
    }
    const reverse = this.gear < 0, way = reverse ? -1 : 1;

    // --- pedals and steering ---
    this.gas = approach(this.gas, throttle, throttle > this.gas ? 7 : 13, h);
    this.brake = approach(this.brake, braking, 16, h);
    this.hand = approach(this.hand, clamp(input.handbrake, 0, 1), input.handbrake ? 20 : 11, h);
    this.afterHand = this.hand > 0.12 ? 2.8 : Math.max(0, this.afterHand - h);
    const want = clamp(input.steer, -1, 1);
    const slide = Math.abs(this.beta), slideDir = Math.sign(this.beta) || 1;
    const sliding = reverse ? 0 : step01(0.1, 0.42, slide) * step01(3, 9, spd) * (1 - step01(0.05, 0.6, this.hand));
    const rate = input.digital ? (want === 0 ? 10 : want * this.steer < 0 ? 14 : T.steerRate) + 4 * sliding : 18;
    this.steer = approach(this.steer, want, rate, h);
    // Counter-steer is any lock pointed the way the car is travelling sideways.
    const counter = clamp(this.steer * slideDir, 0, 1) * sliding;
    this.catching = approach(this.catching, counter, counter > this.catching ? 7 : 1.6, h);
    const parking = 0.36 * Math.exp(-((spd / 7) ** 2)); // full lock only when crawling
    const lock = lerp(0.066 + (T.lock - 0.083) / (1 + T.lockFall * spd * spd) + parking, 0.55, sliding * step01(0, 0.5, this.steer * slideDir));
    const help = input.assist && !reverse ? step01(0.5, 7, spd) * step01(0.03, 0.2, slide + Math.abs(this.r) * 0.09) : 0;
    // Steering further into the slide on power means the driver wants the spin: help less.
    const into = clamp(-this.steer * slideDir, 0, 1) * step01(0.2, 0.6, slide) * this.gas;
    this.trim = approach(this.trim, help * (1 - T.give * into) * clamp(T.helpBeta * this.beta - T.helpYaw * this.r, -T.helpMax, T.helpMax), 10, h);
    const shaped = this.steer * (0.64 + 0.36 * this.steer * this.steer);
    // As the driver catches the slide, blend towards the angle that simply points the wheels along the path.
    const along = slideDir * Math.max(0.03, slide - 0.24 * slideDir * this.r);
    let target = lerp(lock * shaped + this.trim * (1 - 0.6 * counter), clamp(along, -0.55, 0.55), input.assist ? step01(0.1, 0.8, this.catching) * 0.85 : 0);
    target = clamp(target, -0.555, 0.555);
    const rack = (T.rack + 1.6 * sliding) * h;
    this.delta += clamp(target - this.delta, -rack, rack);

    // --- engine ---
    const ratio = reverse ? REVERSE : GEARS[this.gear];
    const rear = (this.wheels[2].spin + this.wheels[3].spin) / 2;
    this.rpm = approach(this.rpm, clamp(Math.abs(rear) * RPM * ratio + Math.max(0, 1 - spd / 6) * this.gas * 1650, 850, 6700), 14, h);
    const torque = 195 + 43 * Math.exp(-(((this.rpm - 3900) / 1880) ** 2)) - 36 * step01(5450, 6500, this.rpm);
    const limit = reverse ? 1 - step01(4, 7, spd) : 1 - step01((this.road.top ?? TOP_SPEED) - 3, (this.road.top ?? TOP_SPEED) + 3, spd * 3.6);
    const cut = this.shift < 0 ? 1 : 1 - 0.75 * Math.exp(-(((this.shift - 0.5) / 0.2) ** 2));
    const drive = way * Math.min(5500, (torque * ratio * 0.89) / TYRE) * T.drive * this.gas * cut * limit * (1 - this.hand) * (1 - 0.9 * this.brake);

    // --- tyres ---
    const cb = Math.cos(this.yaw), sb = Math.sin(this.yaw), W = MASS * G;
    let F = 0, L = 0, M = 0, deepSum = 0, skidSum = 0, rough = 0, roughZ = 0, roughX = 0, bump = 0, bumpSide = 0;
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i], front = i < 2, side = w.x > 0 ? 1 : -1;
      const wx = this.x + cb * w.x + sb * w.z, ws = this.s + cb * w.z - sb * w.x;
      const off = wx - this.road.centre(ws), over = Math.abs(off) - this.road.edge(ws, off < 0 ? -1 : 1);
      const feel = this.road.feel?.(ws, off), loose = feel ? feel.loose : step01(-1.1, 0.2, over), deep = feel ? feel.deep : step01(-0.15, 0.85, over);
      const height = this.road.relief(ws, off);
      w.travel = approach(w.travel, clamp(height, -0.05, 0.4) * 0.6, 26, h);
      w.deep = feel ? feel.dust : loose; deepSum += deep / 4;
      rough += w.travel / 4; roughZ += (w.travel * Math.sign(w.z)) / 4; roughX += (w.travel * side) / 4;

      const turn = front ? this.delta : 0, cs = Math.cos(turn), sn = Math.sin(turn);
      const fwd = this.u - this.r * w.x, lat = this.v + this.r * w.z;
      const along2 = fwd * cs + lat * sn, across = lat * cs - fwd * sn;
      const load = Math.max(400, (W * (front ? REAR : FRONT)) / BASE / 2 + ((front ? -1 : 1) * MASS * CG * this.az) / BASE / 2 - (side * MASS * CG * this.ax) / 3);
      const rut = Math.exp(-(((Math.abs(off) - 0.8) / 0.27) ** 2));
      const mu = (feel ? feel.mu : T.mu + 0.025 * rut - 0.15 * loose) * (front ? 1 : T.rearBias);
      const cap = load * mu * (front ? 1 : 1 + T.catchGrip * this.catching);
      const dir = Math.tanh(along2 * 2.7);
      const drag = front ? 0 : (1 - this.gas) * Math.min(300, Math.abs(along2) * 14);
      const ask = (front ? 0 : drive / 2) - (drag + this.brake * (front ? 0.32 : 0.18) * MASS * 7.7) * dir;
      const room = (front ? 0.93 : 0.93 - 0.42 * this.catching) * cap;
      const fx = clamp(ask, -0.93 * cap, room);
      const angle = Math.atan2(across, Math.max(3.7, Math.abs(along2)));
      const curve = Math.tanh(angle * T.bite * (front ? 1 : 1.1)) * (1 - T.fade * step01(0.13, 0.5, Math.abs(angle)));
      const fy = -cap * Math.sqrt(Math.max(0.02, 1 - (fx / cap) ** 2)) * curve * (front ? 1 : 1 - T.powerSlide * this.gas * step01(0.02, 0.1, Math.abs(this.delta)) * (1 - this.catching));
      const locked = front ? 0 : this.hand, skidK = (-T.slide * cap) / Math.max(1.7, Math.hypot(along2, across));
      let px = lerp(fx, skidK * along2, locked), py = lerp(fy, skidK * across, locked);
      const soft = ((0.014 + 0.05 * loose + 0.09 * deep) * load) / Math.max(1.8, spd);
      px -= soft * along2; py -= soft * across;
      const spinTo = along2 + (clamp(ask / cap, -1, 1) * 0.09 + clamp((ask - fx) / cap, -0.3, 0.6)) * Math.max(3, Math.abs(along2));
      w.spin = approach(w.spin, spinTo * (1 - locked), 21, h);
      w.load = load; w.slip = angle;
      w.skid = clamp(Math.abs(across) / 7 + Math.abs(w.spin - along2) / 14, 0, 1) * step01(1.5, 7, spd);
      skidSum += w.skid / 4;
      const fl = px * cs - py * sn, fr = py * cs + px * sn;
      F += fl; L += fr; M += fr * w.z - fl * w.x;

      if (over > -0.35 && !feel) {
        // The snow bank: climbing it costs energy and shoves the car back to the road.
        const k = this.road.slope(ws), inv = (off < 0 ? -1 : 1) / Math.hypot(1, k);
        const nr = (cb + k * sb) * inv, nf = (sb - k * cb) * inv;
        const out = Math.max(0, lat * nr + fwd * nf);
        const face = step01(-0.35, 0.5, over) * (1 - step01(0.7, 1.35, over));
        const push = load * (0.16 * face + (0.27 * face + 0.25 * deep) * Math.tanh(out / 3.2));
        F -= push * nf; L -= push * nr; M -= push * (nr * w.z - nf * w.x);
        const knock = face * (0.16 + 0.13 * out) * step01(1, 8, spd);
        if (knock > bump) { bump = knock; bumpSide = Math.sign(nr); }
      }
    }
    // Ploughing through deep snow, air drag, gravity on hills and camber.
    const plough = (deepSum * (0.58 + 0.084 * spd) * MASS) / Math.max(1.7, spd);
    F -= plough * this.u + 0.448 * this.u * Math.abs(this.u);
    L -= plough * this.v + 0.84 * this.v * Math.abs(this.v);
    const here = this.x - this.road.centre(this.s), hk = this.road.slope(this.s), hd = Math.hypot(1, hk);
    const gd = this.road.grade(this.s) / hd, tl = this.road.tilt(this.s);
    const head = this.yaw - Math.atan(hk), ch = Math.cos(head), sh = Math.sin(head);
    this.roadPitch = approach(this.roadPitch, Math.atan(gd * ch + tl * sh), 12, h);
    this.roadRoll = approach(this.roadRoll, Math.atan(tl * ch - gd * sh), 12, h);
    const pull = W * step01(0.05, 0.5, spd);
    F -= pull * Math.sin(this.roadPitch); L -= pull * Math.sin(this.roadRoll);
    // Yaw damping, plus the extra settling torque of a well-timed counter-steer.
    M -= this.r * (T.yawDamp + T.slideDamp * clamp(slide * 2.5, 0, 1) + Math.max(0, 4 - spd) * 375);
    if (input.assist) M -= INERTIA * T.catchYaw * this.catching * this.r * (this.r * slideDir < 0 ? 1.6 : 0.55);

    // --- integrate ---
    const az = F / MASS, ax = L / MASS, r0 = this.r;
    this.r = clamp(r0 + (M / INERTIA) * h, -3.4, 3.4);
    const turn = ((r0 + this.r) / 2) * h, ct = Math.cos(turn), st = Math.sin(turn);
    const nu = this.u + az * h, nv = this.v + ax * h;
    const wasU = this.u;
    this.u = nu * ct + nv * st; this.v = nv * ct - nu * st;
    if (this.brake > 0.09 && wasU * this.u < 0 && Math.abs(this.u) < 0.2) this.u = 0;
    if (Math.abs(this.u) < 0.06 && this.gas < 0.05 && spd < 0.14) this.u = this.v = this.r = 0;
    this.yaw += turn;
    this.s += (this.u * Math.cos(this.yaw) - this.v * Math.sin(this.yaw)) * h;
    this.x += (this.u * Math.sin(this.yaw) + this.v * Math.cos(this.yaw)) * h;
    this.speed = Math.hypot(this.u, this.v);
    this.beta = this.speed > 1 ? Math.atan2(this.v, Math.max(0.01, Math.abs(this.u))) * (this.u < 0 ? -1 : 1) : approach(this.beta, 0, 12, h);
    this.ax = approach(this.ax, ax, 14, h); this.az = approach(this.az, az, 14, h);
    this.bank = deepSum; this.skid = approach(this.skid, skidSum, 12, h);

    this.collide(Math.abs(here));
    const fresh = Math.max(0, bump - this.edgeHit);
    this.edgeHit = Math.max(bump, this.edgeHit * Math.exp(-5 * h));
    if (fresh > 0.03) this.jolt(fresh * 0.9, bumpSide);
    if (fresh > 0.12) this.events.push({ kind: "bank", force: Math.min(1, fresh * 1.6), side: bumpSide });
    this.settleBody(h, roughZ, roughX, rough);

    // Slide statistics for the HUD.
    const deg = slide * 57.3;
    if (deg > 9 && spd > 7 && !reverse) { this.slideLength += spd * h; this.bestSlide = Math.max(this.bestSlide, Math.min(90, deg)); this.longestSlide = Math.max(this.longestSlide, this.slideLength); }
    else if (deg < 5) this.slideLength = 0;

    // Steering wheel follows the rack as a damped mass.
    const rim = 2.3 * Math.tanh((15 * this.delta) / 2.3);
    this.wheelV += (260 * (rim - this.wheel) - 30 * this.wheelV) * h;
    this.wheelV = clamp(this.wheelV, -7, 7);
    this.wheel += this.wheelV * h;
  }

  private change(next: number) { this.nextGear = next; this.shift = 0; this.settle = 1.05; this.events.push({ kind: "shift", force: 0.3, side: 0 }); }

  /** Velocity kick for the head springs. */
  jolt(force: number, side: number) {
    const f = Math.min(1.3, force);
    this.headXV += 0.8 * f * side; this.headYV += 0.9 * f; this.headRollV -= 1.35 * f * side; this.headNodV -= 1.4 * f;
    this.heaveV += 0.35 * f;
  }

  private settleBody(h: number, pz: number, px: number, up = 0) {
    this.pitchV += (-150 * (this.pitch - 0.0052 * this.az - pz * 0.5) - 15 * this.pitchV) * h; this.pitch += this.pitchV * h;
    this.rollV += (-110 * (this.roll - 0.0074 * this.ax - px * 0.55) - 13 * this.rollV) * h; this.roll += this.rollV * h;
    this.heaveV += (-190 * (this.heave - up) - 17 * this.heaveV) * h; this.heave += this.heaveV * h;
    const lean = 0.05 * Math.tanh(this.beta * 2.6) * step01(2, 9, this.speed);
    this.headXV += (-420 * (this.headX + 0.004 * this.ax - lean * 0.5) - 26 * this.headXV) * h; this.headX = clamp(this.headX + this.headXV * h, -0.07, 0.07);
    this.headYV += (-900 * this.headY - 24 * this.headYV) * h; this.headY = clamp(this.headY + this.headYV * h, -0.03, 0.03);
    this.headRollV += (-420 * (this.headRoll - lean) - 22 * this.headRollV) * h; this.headRoll = clamp(this.headRoll + this.headRollV * h, -0.12, 0.12);
    this.headNodV += (-800 * (this.headNod - 0.0035 * this.az) - 24 * this.headNodV) * h; this.headNod = clamp(this.headNod + this.headNodV * h, -0.07, 0.07);
  }

  private collide(offset: number) {
    if (offset < 4.2) return;
    const cell = this.road.treeCell(this.s);
    for (let c = cell - 1; c <= cell + 1; c++) for (const t of this.road.trees(c)) this.hit(this.road.centre(t.s) + t.off, t.s, t.r, false, t.id);
    for (const l of this.road.lamps?.(this.s) ?? []) if (!this.downPoles.has(l.id)) this.hit(l.x, l.s, 0.12, true, l.id);
  }

  private hit(tx: number, ts: number, radius: number, pole: boolean, id: number) {
    const dx = tx - this.x, ds = ts - this.s;
    if (dx * dx + ds * ds > 9) return;
    const cb = Math.cos(this.yaw), sb = Math.sin(this.yaw);
    const px = dx * cb - ds * sb, pz = dx * sb + ds * cb;
    const bx = clamp(px, -HALF_W, HALF_W), bz = clamp(pz, -TAIL, NOSE);
    const rx = px - bx, rz = pz - bz, d = Math.hypot(rx, rz), r = radius + 0.1;
    if (d >= r || d < 1e-7) return;
    const nx = rx / d, nz = rz / d, depth = r - d;
    const arm = bz * nx - bx * nz, closing = this.v * nx + this.u * nz + arm * this.r;
    if (pole && closing > 9) {
      // A light pole gives way at speed.
      this.downPoles.add(id);
      this.u *= 0.72; this.v *= 0.72; this.r += clamp(-arm * 0.5, -0.8, 0.8);
      this.jolt(1, Math.sign(px)); this.events.push({ kind: "pole", force: 1, side: clamp(px, -1, 1), id });
      return;
    }
    this.x -= (cb * nx + sb * nz) * depth; this.s -= (cb * nz - sb * nx) * depth;
    if (closing <= 0) return;
    const incoming = this.speed, square = Math.abs(bz) > NOSE - 0.01 && nz > 0.6 && closing > 0.4 * incoming;
    const push = (1.05 * closing) / (1 + (MASS * arm * arm) / INERTIA);
    this.v -= push * nx; this.u -= push * nz;
    this.r = clamp(this.r - (push * arm * MASS) / INERTIA, -2.4, 2.4);
    if (closing > 0.5) { this.jolt(1.2 * (1 - Math.exp(-closing * 0.2)), Math.sign(px)); this.events.push({ kind: "tree", force: 1 - Math.exp(-closing * 0.13), side: clamp(px, -1, 1), id }); }
    if (square && incoming > 70 / 3.6) { this.crashed = true; this.crashAge = 0; this.pitchV -= 1.2; this.headNodV -= 1.6; this.events.push({ kind: "crash", force: 1, side: clamp(px, -1, 1), id }); }
  }
}

/** Binds a generated track to the surface the car needs. */
export function surfaceOf(track: Track): Surface {
  const cells = new Map<number, Tree[]>();
  return {
    centre: s => track.x(s), slope: s => track.slope(s), grade: s => track.grade(s), tilt: s => track.tilt(s),
    edge: (s, side) => track.edge(s, side), relief: (s, off) => track.relief(s, off),
    treeCell: s => track.treeCell(s),
    trees(cell) {
      let v = cells.get(cell);
      if (!v) { if (cells.size > 60) cells.clear(); v = track.trees(cell).filter(t => !t.soft); cells.set(cell, v); }
      return v;
    },
    lamps(s) { const i = track.lampIndex(s); return [i - 1, i, i + 1].filter(n => n >= 0).map(n => track.lamp(n)).filter(l => !l.hidden); },
    ...("feel" in track ? { feel: (s: number, off: number) => (track as Track & { feel(s: number, off: number): Feel }).feel(s, off), top: 190 } : {}),
  };
}
export const FLAT: Surface = { centre: () => 0, slope: () => 0, grade: () => 0, tilt: () => 0, edge: () => 1e6, relief: () => 0, trees: () => [], treeCell: () => 0 };
