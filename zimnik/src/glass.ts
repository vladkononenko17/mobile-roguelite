// Windscreen: flakes that stick and melt, wiper blades that clear them, and the blades themselves.
// The snow lives in a small persistent render target laid over the glass.
import * as THREE from "three";
import { cabinMaterial, cabinUniforms } from "./cabin.ts";
import { Kit, place } from "./shape.ts";
import { clamp } from "./track.ts";

/** Lower and upper edge of the windscreen plane: height, depth, half width. */
export const GLASS = { y0: 1.09, z0: -0.99, w0: 0.7, y1: 1.482, z1: -0.548, w1: 0.6 };
const LEN = Math.hypot(GLASS.y1 - GLASS.y0, GLASS.z1 - GLASS.z0), SPAN = 0.74, HIGH = 0.62;
const PIVOTS = [{ x: -0.5, b: -0.012, r: 0.6 }, { x: 0.1, b: -0.012, r: 0.56 }] as const;
const REST = 0.045, FAR = 1.72;
/** Wiper switch: off, interval, slow, fast – seconds per stroke and rest between cycles. */
export const WIPERS = [{ stroke: 0.72, rest: Infinity }, { stroke: 0.72, rest: 5 }, { stroke: 0.78, rest: 0.12 }, { stroke: 0.43, rest: 0 }] as const;

export class Glass {
  readonly group = new THREE.Group();
  private rt = new THREE.WebGLRenderTarget(1280, 536, { type: THREE.UnsignedByteType, depthBuffer: false });
  private scene = new THREE.Scene(); private cam = new THREE.OrthographicCamera(-SPAN, SPAN, HIGH, 0, -1, 1);
  private dots: THREE.Points; private sweep: THREE.Mesh; private fade: THREE.Mesh;
  private blades: THREE.Group[] = [];
  private phase = -1; private angle = REST; private pause = 2; private debt = 0; private fresh = true; private last = REST;
  private pane: THREE.ShaderMaterial;
  /** 0..1, how hard the rubber is working; the audio listens to it. */
  motion = 0; load = 0;
  /** Index into WIPERS, and how hard it snows (1 is normal). */
  mode = 1; snowfall = 1;
  /** What lands on the glass: white snow or thin mud. */
  readonly tint = { value: new THREE.Vector3(1, 1, 1) };

  constructor(noise: THREE.Texture) {
    const N = 2600, g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(N * 3), 3)); g.setAttribute("aS", new THREE.BufferAttribute(new Float32Array(N * 2), 2));
    this.dots = new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthTest: false, blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      vertexShader: "attribute vec2 aS; varying float vA; void main(){ vA=aS.y; gl_PointSize=aS.x; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
      fragmentShader: "precision highp float; varying float vA; void main(){ vec2 q=gl_PointCoord*2.-1.; float r=dot(q,q); if(r>1.) discard; gl_FragColor=vec4(vec3(vA*smoothstep(1.,.35,r)),1.); }" }));
    this.sweep = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({ transparent: true, depthTest: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor,
      vertexShader: "attribute float aK; varying float vK; void main(){ vK=aK; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }", fragmentShader: "precision highp float; varying float vK; void main(){ float s=.5+.5*sin(vK*190.)*sin(vK*57.); gl_FragColor=vec4(vec3(.05+.16*s*s*s),1.); }" }));
    this.sweep.geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(2 * 4 * 3), 3)); this.sweep.geometry.setAttribute("aK", new THREE.BufferAttribute(new Float32Array([0.1, 1, 0.1, 1, 0.1, 1, 0.1, 1]), 1)); this.sweep.geometry.setIndex([0, 1, 2, 1, 3, 2, 4, 5, 6, 5, 7, 6]);
    this.fade = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), new THREE.MeshBasicMaterial({ color: 0xfefefe, depthTest: false, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor }));
    for (const m of [this.fade, this.dots, this.sweep]) { m.frustumCulled = false; this.scene.add(m); }

    const pg = new THREE.BufferGeometry(), P: number[] = [], U: number[] = [], I: number[] = [];
    for (let j = 0; j <= 6; j++) for (let i = 0; i <= 12; i++) { const v = j / 6, w = GLASS.w0 + (GLASS.w1 - GLASS.w0) * v, x = (i / 6 - 1) * w; P.push(x, GLASS.y0 + (GLASS.y1 - GLASS.y0) * v, GLASS.z0 + (GLASS.z1 - GLASS.z0) * v); U.push(0.5 + (0.5 * x) / SPAN, (v * LEN) / HIGH); }
    for (let j = 0; j < 6; j++) for (let i = 0; i < 12; i++) { const a = j * 13 + i; I.push(a, a + 1, a + 13, a + 1, a + 14, a + 13); }
    pg.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)); pg.setAttribute("uv", new THREE.Float32BufferAttribute(U, 2)); pg.setIndex(I);
    this.pane = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { uT: { value: this.rt.texture }, uNoise: { value: noise }, uL: cabinUniforms.uL, uC: cabinUniforms.uC, uSnow: cabinUniforms.uSnow, uTint: this.tint },
      vertexShader: "uniform vec3 uL[4], uC[4], uSnow; varying vec2 vUv; varying vec3 vL; void main(){ vUv=uv; vec3 vP=position; vL=uSnow*.5+vec3(.002); for(int i=0;i<4;i++){ vec3 d=uL[i]-vP; float d2=dot(d,d); vL+=uC[i]*(.35+.65*max(0.,d.y*inversesqrt(d2)))/(d2+3.)*.5; } gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
      fragmentShader: /* glsl */ `precision highp float; uniform sampler2D uT, uNoise; uniform vec3 uTint; varying vec2 vUv; varying vec3 vL;
        void main(){ float s=texture2D(uT,vUv).r; float e=texture2D(uT,vUv+vec2(0.,.004)).r; vec3 l=vL;
          float film=texture2D(uNoise,vUv*vec2(2.,1.1)).r*.012+.004;               // a trace of dirt that catches the lamps
          vec3 c=l*uTint*(s*(.55+.45*clamp(s-e+.5,0.,1.))+film*.35); gl_FragColor=vec4(c,s*.72); }`,
    });
    const pane = new THREE.Mesh(pg, this.pane); pane.renderOrder = 4; this.group.add(pane);

    for (const p of PIVOTS) {
      const k = new Kit();
      k.add(place(new THREE.BoxGeometry(p.r * 0.62, 0.011, 0.008), p.r * 0.31, 0, 0.012), "plastic"); k.add(place(new THREE.CylinderGeometry(0.015, 0.018, 0.024, 16).rotateX(1.5708), 0, 0, 0.006), "plastic");
      k.add(place(new THREE.BoxGeometry(p.r * 0.92, 0.0045, 0.013), p.r * 0.54, -0.001, 0.004), "rubber"); k.add(place(new THREE.BoxGeometry(p.r * 0.5, 0.005, 0.005), p.r * 0.56, 0.001, 0.016), "plastic"); k.add(place(new THREE.BoxGeometry(0.03, 0.014, 0.014), p.r * 0.58, 0, 0.013), "plastic");
      const g2 = new THREE.Group(), turn = new THREE.Group(); g2.add(turn); turn.add(k.mesh(cabinMaterial));
      // Outside surface of the glass, local x along the car's width and y up the pane.
      const up = new THREE.Vector3(0, GLASS.y1 - GLASS.y0, GLASS.z1 - GLASS.z0).normalize(), out = new THREE.Vector3(1, 0, 0).cross(up).negate();
      g2.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(-1, 0, 0), up, out)); // mirrored basis keeps the arms outside
      g2.position.set(p.x, GLASS.y0, GLASS.z0).addScaledVector(up, p.b).addScaledVector(out, 0.004);
      this.group.add(g2); this.blades.push(turn);
    }
  }
  reset() { this.fresh = true; this.phase = -1; this.pause = 2.5; this.angle = this.last = REST; }
  wipe() { if (this.phase < 0) this.phase = 0; }
  splash(side: number, force: number) { this.debt += 90 * force; this.burst = side; if (force > 0.5 && this.mode === 1) this.pause = Math.min(this.pause, 0.4); }
  private burst = 0;

  update(renderer: THREE.WebGLRenderer, dt: number, speed: number) {
    // --- wiper cycle: up and back, then a pause that depends on how much has settled ---
    this.last = this.angle;
    const w = this.snowfall === 0 && this.mode === 1 ? { stroke: 0.72, rest: 1e6 } : WIPERS[this.mode]; if (this.phase < 0) { this.pause = Math.min(this.pause, w.rest === Infinity ? 1e9 : w.rest) - (w.rest === Infinity ? 0 : dt * (1 + speed * 0.03)); if (this.pause <= 0) this.phase = 0; this.motion = 0; }
    else {
      this.phase += dt / w.stroke; const t = this.phase < 1 ? this.phase : 2 - this.phase;
      this.angle = REST + (FAR - REST) * (0.5 - 0.5 * Math.cos(Math.PI * clamp(t, 0, 1))); this.motion = Math.sin(Math.PI * clamp(t, 0, 1));
      if (this.phase >= 2) { this.phase = -1; this.pause = w.rest === Infinity ? 1e9 : w.rest; this.angle = REST; }
    }
    this.blades.forEach((b, i) => { b.rotation.z = Math.PI - (this.angle - i * 0.03 * this.motion); });

    // --- snow on the glass ---
    const pos = this.dots.geometry.getAttribute("position") as THREE.BufferAttribute, sz = this.dots.geometry.getAttribute("aS") as THREE.BufferAttribute;
    let n = 0; const put = (x: number, y: number, r: number, a: number) => { if (n < pos.count) { pos.setXYZ(n, x, y, 0); sz.setXY(n++, r, a); } };
    const swept = (x: number, y: number) => PIVOTS.some(p => { const d = Math.hypot(x - p.x, y - p.b); return d < p.r && d > p.r * 0.09 && Math.atan2(y - p.b, x - p.x) < FAR; });
    if (this.fresh && this.snowfall > 0) for (let i = 0; i < 5200 && n < pos.count; i++) { const x = (Math.random() * 2 - 1) * SPAN, y = Math.random() ** 0.8 * LEN; if (!swept(x, y) || Math.random() < 0.02) put(x, y, 1.3 + Math.random() ** 4 * 5, 0.4 + Math.random() * 0.6); }
    this.debt += dt * (26 + Math.min(40, speed) * 2.6) * this.snowfall;
    while (this.debt > 1 && n < pos.count) { this.debt--; const splash = this.burst && this.debt > 12; put(splash ? this.burst * Math.random() ** 0.6 * SPAN : (Math.random() * 2 - 1) * SPAN, Math.random() * LEN, splash ? 2 + Math.random() ** 3 * 13 : 1.4 + Math.random() ** 5 * 4.5, 0.35 + Math.random() * 0.65); }
    if (this.debt < 12) this.burst = 0;
    // Pushed snow collects where the blade turns round.
    if (this.snowfall > 0 && this.motion > 0 && this.motion < 0.16) for (const p of PIVOTS) for (let i = 0; i < 2; i++) { const r = p.r * (0.2 + 0.78 * Math.random()), a = this.angle + (this.angle > 1 ? 0.03 : -0.03); put(p.x + Math.cos(a) * r, p.b + Math.sin(a) * r, 2 + Math.random() * 4, 0.7); }
    this.dots.geometry.setDrawRange(0, n); pos.needsUpdate = sz.needsUpdate = true;
    const sp = this.sweep.geometry.getAttribute("position") as THREE.BufferAttribute, moving = this.angle !== this.last; this.sweep.visible = moving;
    if (moving) PIVOTS.forEach((p, i) => { [this.last + Math.sign(this.last - this.angle) * 0.02, this.angle].forEach((a, j) => { sp.setXYZ(i * 4 + j * 2, p.x + Math.cos(a) * p.r * 0.09, p.b + Math.sin(a) * p.r * 0.09, 0); sp.setXYZ(i * 4 + j * 2 + 1, p.x + Math.cos(a) * p.r, p.b + Math.sin(a) * p.r, 0); }); }); sp.needsUpdate = true;
    this.fade.visible = !this.fresh && Math.random() < dt * 0.8;
    const old = renderer.getRenderTarget(), auto = renderer.autoClear; renderer.autoClear = false; renderer.setRenderTarget(this.rt);
    if (this.fresh) { renderer.setClearColor(0, 1); renderer.clear(); this.fresh = false; }
    renderer.render(this.scene, this.cam); renderer.setRenderTarget(old); renderer.autoClear = auto;
  }
}
