// The driver's arms: quilted sleeves and knitted gloves that hold the rim,
// slide along it at large angles, and leave it for the selector or the handbrake.
import * as THREE from "three";
import { cabinMaterial, RIM, WHEEL, WHEEL_TILT } from "./cabin.ts";
import { Kit, tube, type P3 } from "./shape.ts";
import { clamp } from "./track.ts";
import type { Car } from "./physics.ts";

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Glove closed around a bar that runs along local x; back of the hand faces +z, wrist towards -y. */
function glove(side: number): THREE.Mesh {
  const k = new Kit();
  for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * 0.0205, r = 0.0265 - (i === 3 ? 0.002 : 0), pts: P3[] = [];
    for (let j = 0; j <= 9; j++) { const a = -0.5 + (j / 9) * 3.9; pts.push([x * side, Math.sin(a) * r, Math.cos(a) * r]); }
    k.add(tube(pts, 0.0112 - i * 0.0004, 14, 9), "knit"); const tip = new THREE.SphereGeometry(0.0112, 9, 7); tip.translate(...pts[9]); k.add(tip, "knit");
  }
  const palm = new THREE.SphereGeometry(1, 22, 16); palm.rotateX(1.5708); palm.scale(0.0455, 0.05, 0.021); palm.translate(0, -0.032, 0.0245);
  const uv = palm.getAttribute("uv"), p = palm.getAttribute("position"); for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5 + p.getX(i) / 0.1, 0.55 + (p.getY(i) + 0.032) / 0.115);
  k.add(palm, "star");
  k.add(tube([[-0.034 * side, -0.035, 0.016], [-0.05 * side, -0.012, 0.012], [-0.05 * side, 0.016, 0.004], [-0.043 * side, 0.03, -0.012]], 0.0125, 14, 9), "knit");
  const cuff = new THREE.CylinderGeometry(0.031, 0.036, 0.062, 20, 6, true); const c = cuff.getAttribute("position"); for (let i = 0; i < c.count; i++) { const f = 1 + 0.03 * Math.sin(Math.atan2(c.getZ(i), c.getX(i)) * 20); c.setX(i, c.getX(i) * f); c.setZ(i, c.getZ(i) * f); }
  cuff.computeVertexNormals(); k.add(cuff.translate(0, -0.098, 0.017), "knit");
  return k.mesh(cabinMaterial);
}
/** Unit-length sleeve along +y with padded rings. */
function sleeve(r0: number, r1: number, puffs: number): THREE.Mesh {
  const pts: THREE.Vector2[] = []; for (let i = 0; i <= 60; i++) { const t = i / 60; pts.push(new THREE.Vector2((r0 + (r1 - r0) * t) * (0.86 + 0.16 * Math.sqrt(Math.abs(Math.sin(t * puffs * Math.PI)))), t)); }
  return new Kit().add(new THREE.LatheGeometry(pts, 22), "jacket").mesh(cabinMaterial);
}

interface Pose { p: THREE.Vector3; q: THREE.Quaternion }
class Arm {
  readonly hand: THREE.Mesh; private upper = sleeve(0.058, 0.05, 5); private fore = sleeve(0.051, 0.036, 6);
  private joint = new Kit().add(new THREE.SphereGeometry(0.05, 18, 12), "jacket").mesh(cabinMaterial);
  grip = 0; private readonly side: number; private readonly shoulder: THREE.Vector3;
  constructor(side: number, group: THREE.Group) { this.side = side; this.shoulder = V(WHEEL.x + side * 0.215, 1.0, 0.14); this.hand = glove(side); group.add(this.hand, this.upper, this.fore, this.joint); }

  rim(angle: number): Pose {
    // Hands rest a little above nine and three and slip once the wheel turns too far for the wrist.
    const base = this.side < 0 ? Math.PI - 0.2 : 0.2, a = base - clamp(angle, this.side < 0 ? -1.75 : -2.05, this.side < 0 ? 2.05 : 1.75);
    const tilt = new THREE.Quaternion().setFromEuler(new THREE.Euler(WHEEL_TILT, 0, 0));
    const p = V(Math.cos(a) * RIM, Math.sin(a) * RIM, 0).applyQuaternion(tilt).add(WHEEL);
    const out = V(Math.cos(a), Math.sin(a), 0).applyQuaternion(tilt), tan = V(-Math.sin(a), Math.cos(a), 0).applyQuaternion(tilt), axis = V(0, 0, 1).applyQuaternion(tilt);
    // Fingers close around the rim from outside; the wrist trails back, down and a little outwards.
    const x = tan.negate(), y = axis.multiplyScalar(-0.8).addScaledVector(out, -0.42).add(V(-this.side * 0.12, 0.5, 0));
    y.addScaledVector(x, -y.dot(x)).normalize(); const z = x.clone().cross(y);
    return { p, q: new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)) };
  }
  set({ p, q }: Pose) {
    this.hand.position.copy(p); this.hand.quaternion.copy(q);
    const wrist = V(0, -0.115, 0.017).applyQuaternion(q).add(p), a = 0.3, b = 0.265, S = this.shoulder;
    const d = wrist.clone().sub(S), l = Math.min(d.length(), a + b - 0.004), dir = d.clone().normalize();
    const along = (a * a - b * b + l * l) / (2 * l), high = Math.sqrt(Math.max(0, a * a - along * along));
    const pole = V(this.side * 0.9, -1, 0.1), bend = pole.addScaledVector(dir, -pole.dot(dir)).normalize();
    const elbow = S.clone().addScaledVector(dir, along).addScaledVector(bend, high);
    const stretch = (m: THREE.Mesh, from: THREE.Vector3, to: THREE.Vector3) => { const v = to.clone().sub(from); m.position.copy(from); m.quaternion.setFromUnitVectors(V(0, 1, 0), v.clone().normalize()); m.scale.set(1, v.length(), 1); };
    stretch(this.upper, S, elbow); stretch(this.fore, elbow, wrist); this.joint.position.copy(elbow);
  }
}

export class Arms {
  readonly group = new THREE.Group();
  private left = new Arm(-1, this.group); private right = new Arm(1, this.group);
  private reach = 0; private to = 0;
  update(car: Car, dt: number) {
    this.left.set(this.left.rim(car.wheel));
    const pulling = car.hand > 0.04, changing = car.shift >= 0 && car.shift < 0.8;
    if (pulling) this.to = 1; else if (changing) this.to = 0;
    this.reach = clamp(this.reach + dt * (pulling || changing ? 6.5 : -5), 0, 1);
    const rim = this.right.rim(car.wheel), t = this.reach * this.reach * (3 - 2 * this.reach);
    if (t > 0) {
      const target: Pose = this.to
        ? { p: V(-0.035, 0.79 + car.hand * 0.06, -0.21 + car.hand * 0.03), q: new THREE.Quaternion().setFromEuler(new THREE.Euler(-1.2, 1.35, 0.2)) }
        : { p: V(0.02, 0.86, -0.4 - Math.sin(clamp(car.shift, 0, 1) * Math.PI) * 0.035), q: new THREE.Quaternion().setFromEuler(new THREE.Euler(-1.15, 0.25, 0)) };
      rim.p.lerp(target.p, t); rim.p.z += Math.sin(t * Math.PI) * 0.05; rim.q.slerp(target.q, t);
    }
    this.right.set(rim);
  }
}
