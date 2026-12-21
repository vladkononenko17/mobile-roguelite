import * as CANNON from "cannon-es";
import * as THREE from "three";
import { CAB, CHUTE, GANTRY, IN, PRICE } from "./dims.ts";
import type { MachineRig } from "./machine.ts";
import { ALL_KINDS, makeToy, plushMaterial, setToyDetail, type ToyKind, type ToySpec } from "./toys.ts";
import { rng } from "./textures.ts";

/**
 * The claw machine itself: rigid-body pile of plush toys (cannon-es), a 3-prong claw that swings
 * on its cable, prongs that close until they meet a toy, and a grip that is strong on the pickup
 * and weaker once the claw is up — the way real cabinets are tuned. A toy can slip on the way,
 * be scooped by the tips without a real grip, or tumble into the chute after bouncing.
 */

const G_STATIC = 1, G_TOY = 2, G_CLAW = 4, G_HELD = 8;
const F = CAB.floor;
const DT = 1 / 120;

/** Hinge offset and prong sample points in the hinge's frame (see makeClaw). */
const HINGE = new THREE.Vector3(0, -0.004, 0.03);
const TIP_BEND = 0.6;
const PRONG_PTS: THREE.Vector3[] = (() => {
  const t = new THREE.Vector3(0, -Math.cos(TIP_BEND), -Math.sin(TIP_BEND));
  const j = new THREE.Vector3(0, -0.08, 0);
  return [new THREE.Vector3(0, -0.04, 0), j.clone(), j.clone().addScaledVector(t, 0.03), j.clone().addScaledVector(t, 0.058)];
})();
const PRONG_R = 0.009;
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const OPEN_A = 0.78;
const CLOSED_A = 0.02;

export type Phase = "idle" | "ready" | "drop" | "grab" | "lift" | "carry" | "release" | "home";

export interface Toy {
  id: number;
  spec: ToySpec;
  mesh: THREE.Mesh;
  body: CANNON.Body;
  won: boolean;
  wonAt: number;
  /** Seconds the toy has been almost still: past a moment it is put to sleep. */
  calm: number;
}

export type GameEvent =
  | { type: "coin"; credit: number }
  | { type: "start" }
  | { type: "drop" }
  | { type: "close" }
  | { type: "grip"; toy: Toy; quality: number }
  | { type: "slip"; toy: Toy }
  | { type: "top" }
  | { type: "release" }
  | { type: "win"; toy: Toy }
  | { type: "miss" }
  | { type: "timeout" }
  | { type: "thud"; strength: number };

export interface Input {
  x: number;
  z: number;
}

interface Held {
  toy: Toy;
  c: CANNON.PointToPointConstraint;
  quality: number;
  pickForce: number;
  holdForce: number;
}

export class ClawGame {
  world = new CANNON.World();
  toys: Toy[] = [];
  phase: Phase = "idle";
  credit = 0;
  timer = 0;
  games = 0;
  wins = 0;
  /** Money put in since the last win: real cabinets pay out a strong claw now and then. */
  spentSinceWin = 0;
  events: GameEvent[] = [];
  motor = 0;

  // trolley and pendulum
  tx = GANTRY.homeX;
  tz = GANTRY.homeZ;
  vx = 0;
  vz = 0;
  ax = 0;
  az = 0;
  wx = 0;
  wz = 0;
  L = 0.19;
  readonly Lmin = 0.19;
  openA = OPEN_A;
  twist = 0;

  private phaseT = 0;
  private palm: CANNON.Body;
  private prongs: CANNON.Body[] = [];
  private prongPrev: CANNON.Vec3[] = [];
  private held: Held | null = null;
  private holdRoll = 1;
  private gripA = CLOSED_A;
  private slipped = false;
  private settling = true;
  private blocked: (Toy | null)[] = [null, null, null];
  private dropReq = false;
  private clawQuat = new THREE.Quaternion();
  private palmPos = new THREE.Vector3();
  private tmpV = new THREE.Vector3();
  private tmpQ = new THREE.Quaternion();
  private acc = 0;
  private rand = rng(Date.now() & 0xffff);
  private time = 0;
  private lastThud = 0;

  constructor(private rig: MachineRig, bump: THREE.Texture, seed = 1) {
    const w = this.world;
    w.gravity.set(0, -9.82, 0);
    w.broadphase = new CANNON.NaiveBroadphase();
    w.allowSleep = true;
    (w.solver as CANNON.GSSolver).iterations = 20;
    w.defaultContactMaterial.friction = 0.55;
    w.defaultContactMaterial.restitution = 0.04;
    // stiff contacts and generous sleep limits: a resting pile must not creep or shimmer
    w.defaultContactMaterial.contactEquationStiffness = 1e7;
    w.defaultContactMaterial.contactEquationRelaxation = 3;
    w.defaultContactMaterial.frictionEquationStiffness = 1e7;
    w.defaultContactMaterial.frictionEquationRelaxation = 3;

    this.buildStatic();
    // the claw touches every toy, the one it holds included: a held toy sits between the prongs, not through them
    this.palm = new CANNON.Body({ mass: 0, type: CANNON.Body.KINEMATIC, collisionFilterGroup: G_CLAW, collisionFilterMask: G_TOY | G_HELD });
    this.palm.addShape(new CANNON.Sphere(0.042), new CANNON.Vec3(0, 0.04, 0));
    w.addBody(this.palm);
    for (let i = 0; i < 3; i++) {
      const b = new CANNON.Body({ mass: 0, type: CANNON.Body.KINEMATIC, collisionFilterGroup: G_CLAW, collisionFilterMask: G_TOY | G_HELD });
      for (const p of PRONG_PTS) b.addShape(new CANNON.Sphere(PRONG_R), new CANNON.Vec3(p.x, p.y, p.z));
      w.addBody(b);
      this.prongs.push(b);
      this.prongPrev.push(new CANNON.Vec3());
    }
    w.addEventListener("postStep", () => this.afterStep());

    this.fillPile(bump, seed);
    this.placeClaw(0);
    this.syncClaw();
  }

  private addStatic(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): void {
    const b = new CANNON.Body({ mass: 0, type: CANNON.Body.STATIC, collisionFilterGroup: G_STATIC, collisionFilterMask: G_TOY | G_HELD });
    b.addShape(new CANNON.Box(new CANNON.Vec3((x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2)));
    b.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    this.world.addBody(b);
  }

  private buildStatic(): void {
    const t = 0.04;
    const top = CAB.glassTop + 0.3;
    // floor with the chute hole
    this.addStatic(IN.x0, IN.x1, F - t, F, IN.z0, CHUTE.z0);
    this.addStatic(CHUTE.x1, IN.x1, F - t, F, CHUTE.z0, IN.z1);
    // glass walls (taken down into the chute so prizes stay inside)
    this.addStatic(IN.x0 - t, IN.x0, CHUTE.bottom - t, top, IN.z0, IN.z1 + t);
    this.addStatic(IN.x1, IN.x1 + t, F - t, top, IN.z0, IN.z1 + t);
    this.addStatic(IN.x0 - t, IN.x1 + t, CHUTE.bottom - t, top, IN.z1, IN.z1 + t);
    // acrylic in front of the display shelves
    this.addStatic(IN.x0, IN.x1, F - t, top, IN.shelfWall - t, IN.shelfWall);
    // chute fence, running down the shaft
    this.addStatic(CHUTE.x1, CHUTE.x1 + 0.006, CHUTE.bottom - t, F + CHUTE.wallH, CHUTE.z0, IN.z1);
    this.addStatic(IN.x0, CHUTE.x1 + 0.006, CHUTE.bottom - t, F + CHUTE.wallH, CHUTE.z0 - 0.006, CHUTE.z0);
    // shaft bottom
    this.addStatic(IN.x0, CHUTE.x1, CHUTE.bottom - t, CHUTE.bottom, CHUTE.z0, IN.z1);
  }

  private fillPile(bump: THREE.Texture, seed: number): void {
    const r = rng(seed);
    const mat = plushMaterial(bump);
    const cache = new Map<string, ToySpec>();
    const weights: [ToyKind, number][] = [
      ["bear", 4], ["bunny", 3], ["duck", 3], ["smiley", 3], ["frog", 2], ["cat", 3], ["pig", 2], ["dino", 3], ["avocado", 2],
      ["penguin", 3], ["unicorn", 3], ["octopus", 3], ["panda", 2], ["chick", 3], ["heart", 2], ["shark", 2],
    ];
    const total = weights.reduce((s, w) => s + w[1], 0);
    const pick = (): ToyKind => {
      let v = r() * total;
      for (const [k, w] of weights) {
        v -= w;
        if (v <= 0) return k;
      }
      return "bear";
    };
    const N = 44;
    // the toys you can win are modelled finer than the ones on the shelves and in the next machine
    setToyDetail(1.25);
    let placed = 0;
    let layer = 0;
    while (placed < N) {
      const x = IN.x0 + 0.06 + r() * (IN.x1 - IN.x0 - 0.12);
      const z = IN.shelfWall + 0.06 + r() * (IN.z1 - IN.shelfWall - 0.12);
      if (x < CHUTE.x1 + 0.1 && z > CHUTE.z0 - 0.1) continue;
      const kind = pick();
      const variant = (r() * 6) | 0;
      const scale = [1.0, 1.12, 1.25][(r() * 3) | 0];
      const key = `${kind}:${variant}:${scale}`;
      let spec = cache.get(key);
      if (!spec) {
        spec = makeToy(kind, variant, scale);
        cache.set(key, spec);
      }
      const y = F + 0.08 + layer * 0.07 + r() * 0.03;
      this.addToy(spec, mat, x, y, z, r);
      placed++;
      if (placed % 9 === 0) layer++;
    }
    setToyDetail(1);
    // let the pile settle before anyone sees it
    for (let i = 0; i < 900; i++) this.world.step(DT);
    for (const t of this.toys) t.body.sleep();
    this.settling = false;
    for (const t of this.toys) this.syncToy(t);
  }

  private addToy(spec: ToySpec, mat: THREE.Material, x: number, y: number, z: number, r: () => number): Toy {
    const body = new CANNON.Body({
      mass: spec.mass,
      collisionFilterGroup: G_TOY,
      collisionFilterMask: G_STATIC | G_TOY | G_CLAW | G_HELD,
      linearDamping: 0.2,
      angularDamping: 0.8,
      allowSleep: true,
      sleepSpeedLimit: 0.15,
      sleepTimeLimit: 0.35,
    });
    for (const s of spec.shapes) body.addShape(new CANNON.Sphere(s.r), new CANNON.Vec3(s.p.x, s.p.y, s.p.z));
    // stuffed toys are soft and slow to spin; extra inertia keeps a resting pile from shimmering
    stiffenInertia(body, 4);
    body.position.set(x, y, z);
    body.quaternion.setFromEuler((r() - 0.5) * 2.4, r() * Math.PI * 2, (r() - 0.5) * 2.4);
    this.world.addBody(body);
    const mesh = new THREE.Mesh(spec.geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.rig.group.add(mesh);
    const toy: Toy = { id: this.toys.length, spec, mesh, body, won: false, wonAt: 0, calm: 0 };
    body.addEventListener("collide", (e: { contact: CANNON.ContactEquation }) => {
      const v = Math.abs(e.contact.getImpactVelocityAlongNormal());
      if (v > 0.6 && this.time - this.lastThud > 0.08) {
        this.lastThud = this.time;
        this.events.push({ type: "thud", strength: Math.min(1, v / 2.5) });
      }
    });
    this.toys.push(toy);
    return toy;
  }

  private syncToy(t: Toy): void {
    t.mesh.position.set(t.body.position.x, t.body.position.y, t.body.position.z);
    t.mesh.quaternion.set(t.body.quaternion.x, t.body.quaternion.y, t.body.quaternion.z, t.body.quaternion.w);
  }

  // ---------------------------------------------------------------- money

  insertCoin(value: number): void {
    this.credit += value;
    this.spentSinceWin += value;
    this.events.push({ type: "coin", credit: this.credit });
    if (this.phase === "idle" && this.credit >= PRICE) this.startGame();
  }

  private startGame(): void {
    this.credit -= PRICE;
    this.games++;
    this.phase = "ready";
    this.phaseT = 0;
    this.timer = 30;
    // the hold strength once the claw is up: usually a bit weak, sometimes enough,
    // and a strong claw after the machine has taken a fair amount without a win
    const payout = this.spentSinceWin >= 200 && this.rand() < 0.6;
    this.holdRoll = payout ? 2.4 : 0.62 + this.rand() * 0.8;
    this.events.push({ type: "start" });
  }

  drop(): void {
    if (this.phase === "ready") this.dropReq = true;
  }

  // ---------------------------------------------------------------- loop

  update(dt: number, input: Input): void {
    dt = Math.min(dt, 0.05);
    this.acc += dt;
    let n = 0;
    while (this.acc >= DT && n < 8) {
      this.acc -= DT;
      n++;
      this.time += DT;
      this.control(DT, input);
      this.placeClaw(DT);
      this.world.step(DT);
    }
    for (const t of this.toys) if (t.mesh.visible) this.syncToy(t);
    this.syncClaw();
  }

  private control(dt: number, input: Input): void {
    this.phaseT += dt;
    let tvx = 0, tvz = 0;
    const speed = 0.2;
    this.motor = 0;
    switch (this.phase) {
      case "idle":
        break;
      case "ready": {
        this.timer -= dt;
        tvx = input.x * speed;
        tvz = input.z * speed;
        if (this.dropReq || this.timer <= 0) {
          if (this.timer <= 0) this.events.push({ type: "timeout" });
          this.dropReq = false;
          this.phase = "drop";
          this.phaseT = 0;
          this.events.push({ type: "drop" });
        }
        break;
      }
      case "drop": {
        this.motor = 0.7;
        if (this.phaseT > 0.25) {
          this.L += 0.33 * dt;
          if (this.dropStopped() || this.L >= GANTRY.y - F - 0.02) {
            // the claw lands in the pile: everything around it can move again
            for (const t of this.toys) if (!t.won && t.body.position.distanceTo(new CANNON.Vec3(this.palmPos.x, this.palmPos.y, this.palmPos.z)) < 0.2) t.body.wakeUp();
            this.phase = "grab";
            this.phaseT = 0;
            this.blocked = [null, null, null];
            this.events.push({ type: "close" });
          }
        }
        break;
      }
      case "grab": {
        // prongs close until each one meets a toy; plush gives a little
        const target = CLOSED_A;
        this.motor = 0.25;
        if (this.phaseT > 0.15) {
          const step = 1.6 * dt;
          const next = Math.max(target, this.openA - step);
          const res: (Toy | null)[] = [];
          let stuck = 0;
          for (let i = 0; i < 3; i++) {
            let hit = this.prongHit(i, next, 0.002);
            // a prong only stalls on a toy under the claw; plush off to the side gets shoved aside
            if (hit && this.axisDist(hit) > 0.07) {
              hit.body.wakeUp();
              hit = null;
            }
            res.push(hit);
            if (hit) stuck++;
          }
          // all prongs share one motor and one linkage, so they close together:
          // a single prong touching a toy only nudges it toward the middle; two or more stall the motor
          if (stuck < 2) this.openA = next;
          for (let i = 0; i < 3; i++) if (res[i]) this.blocked[i] = res[i];
        }
        if (this.phaseT > 1.05) {
          this.gripA = this.openA;
          this.slipped = false;
          this.evaluateGrip();
          this.phase = "lift";
          this.phaseT = 0;
        }
        break;
      }
      case "lift": {
        this.motor = 0.85;
        if (this.phaseT > 0.35) {
          this.L = Math.max(this.Lmin, this.L - 0.3 * dt);
          if (this.held) this.setGripForce(this.held.pickForce);
          if (this.L <= this.Lmin + 1e-4) {
            this.phase = "carry";
            this.phaseT = 0;
            this.events.push({ type: "top" });
          }
        }
        break;
      }
      case "carry": {
        // at the top the claw drops to its hold power and the prongs relax a little
        const k = Math.min(1, this.phaseT / 0.45);
        const hold = this.held ? this.held.holdForce : 0;
        if (this.held) {
          this.setGripForce(this.held.pickForce + (hold - this.held.pickForce) * k);
        }
        // a weak claw loosens: the prongs drift open until the toy can slide out between them
        const grip = this.held ? Math.min(1.2, this.held.quality * this.holdRoll) : 0;
        // the toy's weight pushes weak prongs apart
        const loosen = this.held ? Math.min(OPEN_A - this.gripA, Math.max(0, 1 - grip) * 1.0) : 0.3;
        this.openA = this.gripA + loosen * k + (this.slipped ? 0.25 : 0);
        if (this.phaseT > 0.5) {
          const dx = GANTRY.homeX - this.tx, dz = GANTRY.homeZ - this.tz;
          const d = Math.hypot(dx, dz);
          if (d > 0.004) {
            tvx = (dx / d) * Math.min(speed, d * 3);
            tvz = (dz / d) * Math.min(speed, d * 3);
          } else if (this.phaseT > 0.7 && Math.hypot(this.vx, this.vz) < 0.01) {
            this.phase = "release";
            this.phaseT = 0;
          }
        }
        break;
      }
      case "release": {
        if (this.phaseT > 0.3 && this.openA < OPEN_A) {
          if (this.held) this.letGo(false);
          this.openA = Math.min(OPEN_A, this.openA + 2.2 * dt);
          if (this.openA >= OPEN_A - 1e-3) this.events.push({ type: "release" });
        }
        if (this.phaseT > 2.2) {
          this.phase = "home";
          this.phaseT = 0;
        }
        break;
      }
      case "home": {
        const won = this.toys.some((t) => t.won && t.wonAt > this.time - 3.5);
        if (!won) this.events.push({ type: "miss" });
        this.phase = "idle";
        if (this.credit >= PRICE) this.startGame();
        break;
      }
    }
    // trolley motors: quick but not instant
    const a = 1.4;
    const dvx = THREE.MathUtils.clamp(tvx - this.vx, -a * dt, a * dt);
    const dvz = THREE.MathUtils.clamp(tvz - this.vz, -a * dt, a * dt);
    this.vx += dvx;
    this.vz += dvz;
    if (Math.abs(this.vx) + Math.abs(this.vz) > 0.01) this.motor = Math.max(this.motor, 0.55);
    const nx = THREE.MathUtils.clamp(this.tx + this.vx * dt, GANTRY.x0, GANTRY.x1);
    const nz = THREE.MathUtils.clamp(this.tz + this.vz * dt, GANTRY.z0, GANTRY.z1);
    if (nx !== this.tx + this.vx * dt) this.vx = 0;
    if (nz !== this.tz + this.vz * dt) this.vz = 0;
    this.tx = nx;
    this.tz = nz;
    // pendulum: the head swings when the trolley speeds up or stops
    const g = 9.82;
    const L = this.L + 0.05;
    const heavy = this.held ? 0.85 : 1;
    const accX = dvx / dt, accZ = dvz / dt;
    this.wx += (-(g / L) * Math.sin(this.ax) - (accX / L) * Math.cos(this.ax) * heavy - 1.6 * this.wx) * dt;
    this.wz += (-(g / L) * Math.sin(this.az) - (accZ / L) * Math.cos(this.az) * heavy - 1.6 * this.wz) * dt;
    this.ax += this.wx * dt;
    this.az += this.wz * dt;
    // the head turns slowly on its cable
    this.twist += (Math.sin(this.time * 0.37) * 0.12 - this.twist) * dt * 0.5;
    if (this.held) this.checkSlip();
  }

  /** Grip strength in newtons (the solver works in impulses per step). */
  private setGripForce(f: number): void {
    if (!this.held) return;
    for (const e of this.held.c.equations) {
      e.maxForce = f * DT;
      e.minForce = -f * DT;
    }
  }

  /** Where the palm is and how the claw is tilted, for this cable length and swing. */
  private placeClaw(dt: number): void {
    const L = this.L;
    this.palmPos.set(this.tx + L * Math.sin(this.ax), GANTRY.y - L * Math.cos(this.ax) * Math.cos(this.az), this.tz + L * Math.sin(this.az));
    // the cable pulls the head's axis toward the trolley; the head also turns slowly on the cable
    this.clawQuat.setFromEuler(new THREE.Euler(-this.az, 0, this.ax, "XYZ"));
    this.clawQuat.multiply(this.tmpQ.setFromAxisAngle(Y_AXIS, this.twist));
    const p = this.palm;
    if (dt > 0) {
      p.velocity.set((this.palmPos.x - p.position.x) / dt, (this.palmPos.y - p.position.y) / dt, (this.palmPos.z - p.position.z) / dt);
    }
    p.position.set(this.palmPos.x, this.palmPos.y, this.palmPos.z);
    p.quaternion.set(this.clawQuat.x, this.clawQuat.y, this.clawQuat.z, this.clawQuat.w);
    for (let i = 0; i < 3; i++) {
      const b = this.prongs[i];
      const { pos, quat } = this.hingeTransform(i, this.openA);
      if (dt > 0) b.velocity.set((pos.x - b.position.x) / dt, (pos.y - b.position.y) / dt, (pos.z - b.position.z) / dt);
      b.position.set(pos.x, pos.y, pos.z);
      b.quaternion.set(quat.x, quat.y, quat.z, quat.w);
    }
  }

  private hingeTransform(i: number, a: number): { pos: THREE.Vector3; quat: THREE.Quaternion } {
    const yaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), (i * Math.PI * 2) / 3);
    const q = this.clawQuat.clone().multiply(yaw);
    const pos = HINGE.clone().applyQuaternion(q).add(this.palmPos);
    q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -a));
    return { pos, quat: q };
  }

  /** World points along prong i at opening angle a. */
  private prongPoints(i: number, a: number): THREE.Vector3[] {
    const { pos, quat } = this.hingeTransform(i, a);
    return PRONG_PTS.map((p) => p.clone().applyQuaternion(quat).add(pos));
  }

  /** The toy prong i would press into at angle a (null if none). */
  private prongHit(i: number, a: number, give: number): Toy | null {
    const pts = this.prongPoints(i, a);
    let best: Toy | null = null;
    let bestPen = 0;
    for (const t of this.toys) {
      if (t.won) continue;
      const b = t.body;
      for (let s = 0; s < t.spec.shapes.length; s++) {
        const sh = t.spec.shapes[s];
        this.tmpQ.set(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w);
        const c = this.tmpV.copy(sh.p).applyQuaternion(this.tmpQ);
        c.x += b.position.x;
        c.y += b.position.y;
        c.z += b.position.z;
        for (let k = 1; k < pts.length; k++) {
          const pen = sh.r + PRONG_R - give - pts[k].distanceTo(c);
          if (pen > bestPen) {
            bestPen = pen;
            best = t;
          }
        }
      }
    }
    return best;
  }

  /** Has the claw come down onto something? (cable goes slack) */
  private dropStopped(): boolean {
    const tips = [0, 1, 2].map((i) => this.prongPoints(i, this.openA)[3]);
    if (tips.some((p) => p.y < F + 0.012)) return true;
    // the palm rests on a toy
    const palmBottom = this.palmPos.clone();
    palmBottom.y -= 0.004;
    let deep = 0;
    for (const t of this.toys) {
      if (t.won) continue;
      const b = t.body;
      this.tmpQ.set(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w);
      for (const sh of t.spec.shapes) {
        const c = this.tmpV.copy(sh.p).applyQuaternion(this.tmpQ);
        c.x += b.position.x;
        c.y += b.position.y;
        c.z += b.position.z;
        if (palmBottom.distanceTo(c) < sh.r + 0.002) return true;
        for (const tp of tips) if (sh.r - tp.distanceTo(c) > 0.024) deep++;
      }
    }
    return deep >= 2;
  }

  /** Decide whether the closed prongs hold a toy, and how well. */
  private evaluateGrip(): void {
    const count = new Map<Toy, number>();
    for (let i = 0; i < 3; i++) {
      const t = this.blocked[i] ?? this.prongHit(i, this.openA, -0.004);
      if (t) count.set(t, (count.get(t) ?? 0) + 1);
    }
    let best: Toy | null = null;
    let n = 0;
    for (const [t, c] of count) if (c > n || (c === n && best && this.axisDist(t) < this.axisDist(best))) { best = t; n = c; }
    if ((globalThis as { KRAN_DEBUG?: boolean }).KRAN_DEBUG) console.log("eval", [...count.values()], this.blocked.map((b) => b?.spec.kind ?? "-"), this.openA.toFixed(2));
    if (!best || n < 2) return; // nothing held: maybe something rests on the tips
    // how far the claw axis is from the part of the toy the prongs closed on
    const bq0 = new THREE.Quaternion(best.body.quaternion.x, best.body.quaternion.y, best.body.quaternion.z, best.body.quaternion.w);
    let d = Infinity;
    let thick = 0;
    for (const sh of best.spec.shapes) {
      const c = sh.p.clone().applyQuaternion(bq0);
      const dd = Math.hypot(best.body.position.x + c.x - this.palmPos.x, best.body.position.z + c.z - this.palmPos.z);
      if (dd < d) d = dd;
      thick = Math.max(thick, sh.r);
    }
    const centre = THREE.MathUtils.clamp(1 - (d - 0.012) / 0.06, 0.25, 1);
    // fat toys do not fit between the prongs
    const fit = thick < 0.056 ? 1 : thick < 0.066 ? 0.85 : 0.7;
    // a toy deep below the tips is barely held by the very ends of the prongs
    const tipY = this.prongPoints(0, this.openA)[3].y;
    const below = best.body.position.y < tipY - 0.01 ? 0.6 : 1;
    const quality = (n === 3 ? 1 : 0.72) * centre * fit * below;
    if ((globalThis as { KRAN_DEBUG?: boolean }).KRAN_DEBUG) console.log("grip", n, d.toFixed(3), thick.toFixed(3), centre.toFixed(2), fit, below, this.openA.toFixed(2));
    const wgt = best.spec.mass * 9.82;
    const pickForce = wgt * (2 + 3 * quality);
    const holdForce = wgt * quality * this.holdRoll * 1.2;
    // grip point: on the claw axis, between the prongs, clamped inside the toy
    const gripWorld = this.palmPos.clone().add(new THREE.Vector3(0, -0.055, 0).applyQuaternion(this.clawQuat));
    const bq = new THREE.Quaternion(best.body.quaternion.x, best.body.quaternion.y, best.body.quaternion.z, best.body.quaternion.w);
    const local = gripWorld.clone().sub(new THREE.Vector3(best.body.position.x, best.body.position.y, best.body.position.z)).applyQuaternion(bq.clone().invert());
    // keep the pivot inside the nearest collision sphere
    let nearest = best.spec.shapes[0];
    for (const s of best.spec.shapes) if (s.p.distanceTo(local) < nearest.p.distanceTo(local)) nearest = s;
    const off = local.clone().sub(nearest.p);
    if (off.length() > nearest.r * 0.7) local.copy(nearest.p).addScaledVector(off.normalize(), nearest.r * 0.7);
    // both pivots start at the same world point, so the grip does not yank the toy
    const pivotWorld = local.clone().applyQuaternion(bq).add(new THREE.Vector3(best.body.position.x, best.body.position.y, best.body.position.z));
    const palmLocal = pivotWorld.sub(this.palmPos).applyQuaternion(this.clawQuat.clone().invert());
    const c = new CANNON.PointToPointConstraint(
      this.palm, new CANNON.Vec3(palmLocal.x, palmLocal.y, palmLocal.z),
      best.body, new CANNON.Vec3(local.x, local.y, local.z), pickForce * DT,
    );
    this.world.addConstraint(c);
    best.body.wakeUp();
    best.body.collisionFilterGroup = G_HELD;
    best.body.collisionFilterMask = G_STATIC | G_TOY | G_CLAW;
    // held between three prongs it cannot spin freely like a toy on a string
    best.body.angularDamping = 0.95;
    this.held = { toy: best, c, quality, pickForce, holdForce };
    this.events.push({ type: "grip", toy: best, quality });
  }

  private axisDist(t: Toy): number {
    return Math.hypot(t.body.position.x - this.palmPos.x, t.body.position.z - this.palmPos.z);
  }

  /** The toy pulls out of the prongs when the grip cannot keep it close. */
  private checkSlip(): void {
    const h = this.held!;
    const a = new CANNON.Vec3(), b = new CANNON.Vec3();
    this.palm.pointToWorldFrame(h.c.pivotA, a);
    h.toy.body.pointToWorldFrame(h.c.pivotB, b);
    if (a.distanceTo(b) > 0.045) {
      if ((globalThis as { KRAN_DEBUG?: boolean }).KRAN_DEBUG) console.log("slip", this.phase, this.phaseT.toFixed(2), a.distanceTo(b).toFixed(3), "L", this.L.toFixed(2), "f/w", ((this.held!.c.equations[1].maxForce / DT) / (this.held!.toy.spec.mass * 9.82)).toFixed(2));
      this.letGo(true);
    }
  }

  private letGo(slip: boolean): void {
    const h = this.held;
    if (!h) return;
    this.world.removeConstraint(h.c);
    h.toy.body.collisionFilterGroup = G_TOY;
    h.toy.body.collisionFilterMask = G_STATIC | G_TOY | G_CLAW | G_HELD;
    h.toy.body.angularDamping = 0.8;
    h.toy.body.wakeUp();
    this.held = null;
    if (slip) {
      this.events.push({ type: "slip", toy: h.toy });
      // the prongs spring open when the load is gone
      this.slipped = true;
      this.openA = Math.max(this.openA, this.gripA + 0.2);
    }
  }

  private afterStep(): void {
    for (const t of this.toys) {
      if (t.won) continue;
      // a plush that has nearly stopped settles for good (no shimmering pile)
      const b = t.body;
      if (b.sleepState !== CANNON.Body.SLEEPING && (!this.held || this.held.toy !== t)) {
        const still = b.velocity.lengthSquared() < 0.0016 && b.angularVelocity.lengthSquared() < 0.36;
        t.calm = still ? t.calm + DT : 0;
        if (t.calm > 0.5) {
          b.velocity.set(0, 0, 0);
          b.angularVelocity.set(0, 0, 0);
          b.sleep();
          t.calm = 0;
        }
      }
      const p = t.body.position;
      if (this.settling && p.y < F && p.x < CHUTE.x1 && p.z > CHUTE.z0) {
        // fell into the chute while the pile was settling: back onto the pile
        p.set(0.12, F + 0.35, 0.02);
        t.body.velocity.set(0, 0, 0);
        continue;
      }
      if (p.y < F - 0.16 && p.x < CHUTE.x1 && p.z > CHUTE.z0) {
        t.won = true;
        t.wonAt = this.time;
        this.wins++;
        this.spentSinceWin = 0;
        this.events.push({ type: "win", toy: t });
      }
      // a toy that somehow escaped: put it back on the pile
      if (p.y < 0 || Math.abs(p.x) > 1 || Math.abs(p.z) > 1) {
        p.set(0.1, F + 0.3, 0);
        t.body.velocity.set(0, 0, 0);
      }
    }
  }

  /** Take the prize out of the flap: it leaves the machine. */
  collect(t: Toy): void {
    this.world.removeBody(t.body);
    t.mesh.visible = false;
    t.mesh.removeFromParent();
  }

  private syncClaw(): void {
    const c = this.rig.claw;
    c.group.position.copy(this.palmPos);
    c.group.quaternion.copy(this.clawQuat);
    for (const h of c.hinges) h.rotation.x = -this.openA;
    this.rig.trolley.position.set(this.tx, GANTRY.y, this.tz);
    this.rig.beam.position.z = this.tz;
    // cable from the trolley to the top of the head
    const top = new THREE.Vector3(0, 0.115, 0).applyQuaternion(this.clawQuat).add(this.palmPos);
    const from = new THREE.Vector3(this.tx, GANTRY.y - 0.02, this.tz);
    const mid = from.clone().add(top).multiplyScalar(0.5);
    const len = from.distanceTo(top);
    this.rig.cable.position.copy(mid);
    this.rig.cable.scale.set(1, Math.max(0.001, len), 1);
    this.rig.cable.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), top.clone().sub(from).normalize());
  }

  /** Where the claw is now (for the camera shadow helper and UI). */
  get clawPos(): THREE.Vector3 {
    return this.palmPos;
  }

  get busy(): boolean {
    return this.phase !== "idle" && this.phase !== "ready";
  }
}

function stiffenInertia(b: CANNON.Body, k: number): void {
  b.inertia.scale(k, b.inertia);
  b.invInertia.set(b.inertia.x > 0 ? 1 / b.inertia.x : 0, b.inertia.y > 0 ? 1 / b.inertia.y : 0, b.inertia.z > 0 ? 1 / b.inertia.z : 0);
  b.updateInertiaWorld(true);
}

/** A frozen pile for a decorative machine: settled once, no physics afterwards. */
export function staticPile(group: THREE.Group, bump: THREE.Texture, seed: number, n = 30): void {
  const r = rng(seed);
  const w = new CANNON.World();
  w.gravity.set(0, -9.82, 0);
  const add = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) => {
    const b = new CANNON.Body({ mass: 0 });
    b.addShape(new CANNON.Box(new CANNON.Vec3((x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2)));
    b.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    w.addBody(b);
  };
  add(IN.x0, IN.x1, F - 0.04, F, IN.z0, IN.z1);
  add(IN.x0 - 0.04, IN.x0, F, 2, IN.z0, IN.z1);
  add(IN.x1, IN.x1 + 0.04, F, 2, IN.z0, IN.z1);
  add(IN.x0, IN.x1, F, 2, IN.z1, IN.z1 + 0.04);
  add(IN.x0, IN.x1, F, 2, IN.shelfWall - 0.04, IN.shelfWall);
  add(CHUTE.x0, CHUTE.x1, F, F + 0.4, CHUTE.z0, CHUTE.z1);
  const mat = plushMaterial(bump);
  const items: { body: CANNON.Body; mesh: THREE.Mesh }[] = [];
  for (let i = 0; i < n; i++) {
    const kind = ALL_KINDS[(r() * ALL_KINDS.length) | 0];
    const spec = makeToy(kind, (r() * 6) | 0, 1 + r() * 0.25);
    const body = new CANNON.Body({ mass: spec.mass });
    for (const s of spec.shapes) body.addShape(new CANNON.Sphere(s.r), new CANNON.Vec3(s.p.x, s.p.y, s.p.z));
    let x = 0, z = 0;
    do {
      x = IN.x0 + 0.06 + r() * (IN.x1 - IN.x0 - 0.12);
      z = IN.shelfWall + 0.06 + r() * (IN.z1 - IN.shelfWall - 0.12);
    } while (x < CHUTE.x1 + 0.04 && z > CHUTE.z0 - 0.04);
    body.position.set(x, F + 0.08 + (i / 8) * 0.07, z);
    body.quaternion.setFromEuler(r() * 3, r() * 6, r() * 3);
    w.addBody(body);
    const mesh = new THREE.Mesh(spec.geo, mat);
    mesh.castShadow = false;
    group.add(mesh);
    items.push({ body, mesh });
  }
  for (let i = 0; i < 300; i++) w.step(1 / 90);
  for (const it of items) {
    it.mesh.position.set(it.body.position.x, it.body.position.y, it.body.position.z);
    it.mesh.quaternion.set(it.body.quaternion.x, it.body.quaternion.y, it.body.quaternion.z, it.body.quaternion.w);
    it.mesh.matrixAutoUpdate = false;
    it.mesh.updateMatrix();
  }
}

/** Toys standing on the display shelves at the back. */
export function shelfToys(group: THREE.Group, slots: THREE.Vector3[], bump: THREE.Texture, seed: number): void {
  const r = rng(seed);
  const mat = plushMaterial(bump);
  for (const s of slots) {
    const kind = ALL_KINDS[(r() * ALL_KINDS.length) | 0];
    const spec = makeToy(kind, (r() * 6) | 0, 0.95 + r() * 0.15);
    const mesh = new THREE.Mesh(spec.geo, mat);
    let minY = 0;
    for (const sh of spec.shapes) minY = Math.min(minY, sh.p.y - sh.r);
    mesh.position.set(s.x + (r() - 0.5) * 0.02, s.y - minY, s.z);
    mesh.rotation.y = (r() - 0.5) * 0.6;
    mesh.castShadow = false;
    group.add(mesh);
  }
}
