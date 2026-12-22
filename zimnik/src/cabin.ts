// The cockpit of a large early-2000s SUV, modelled from scratch: high seating, an arched
// binnacle with four dials, a driver-facing centre stack with a wide display, timber trim,
// thick pillars, big door mirrors. Cabin space: x right, y up, -z forward, metres.
import * as THREE from "three";
import { LAMPS, lights } from "./light.ts";
import { Kit, loft, place, slab, smooth, tube, type P3 } from "./shape.ts";
import { Cluster, Monitor, legends } from "./gauges.ts";
import { clamp } from "./track.ts";
import type { Car } from "./physics.ts";
import { grainTexture, Prints, print } from "./surface.ts";
import { fitTrim, trimWheel } from "./trim.ts";
import { Glass, GLASS } from "./glass.ts";

export const EYE = new THREE.Vector3(-0.37, 1.28, 0);
export const WHEEL = new THREE.Vector3(-0.37, 0.985, -0.5);
export const WHEEL_TILT = -0.4, RIM = 0.186;
/** Cabin origin relative to the car's centre of gravity: height above road, metres behind. */
export const CABIN_UP = 0.2, CABIN_BACK = 0.12;
const CLUSTER_POS = new THREE.Vector3(-0.37, 1.04, -0.742);

export const cabinUniforms = {
  uL: { value: Array.from({ length: 4 }, () => new THREE.Vector3(0, 50, 0)) },
  uC: { value: Array.from({ length: 4 }, () => new THREE.Vector3()) },
  uSnow: { value: new THREE.Color() }, uSide: { value: new THREE.Color() },
  uNoise: { value: null as THREE.Texture | null }, uCam: { value: EYE.clone() }, uGlow: { value: 1 },
  uGrain: { value: null as THREE.Texture | null }, uPrints: { value: null as THREE.Texture | null },
  // Filled by the frame pipeline: contact shadows of the cabin and a blurred view of the road for reflections.
  uAo: { value: null as THREE.Texture | null }, uEnv: { value: null as THREE.Texture | null }, uRes: { value: new THREE.Vector2(1, 1) }, uView: { value: new THREE.Matrix4() },
  uDaylight: { value: 0 }, uTrim: { value: new THREE.Color(0.25, 0.19, 0.125) }, uRoof: { value: new THREE.Color(0.3, 0.265, 0.21) },
};

/** Colour of seats, doors and lower dash; colour of the roof lining. The top of the dash is always black, against glare. */
export const TRIMS: Record<"sand" | "grey" | "black", [[number, number, number], [number, number, number]]> = { sand: [[0.25, 0.19, 0.125], [0.215, 0.188, 0.148]], grey: [[0.125, 0.128, 0.134], [0.2, 0.2, 0.198]], black: [[0.03, 0.0305, 0.032], [0.052, 0.052, 0.054]] };

/** Light reaches the cabin only through the glass: each lamp ray is tested against the windows. */
export const CABIN_FRAG = /* glsl */ `precision highp float;
uniform vec3 uL[4]; uniform vec3 uC[4]; uniform vec3 uSnow, uSide, uCam; uniform sampler2D uNoise;
varying vec3 vP, vN; varying vec2 vUv; varying vec4 vLook, vGrain; varying vec3 vO;
float box(float v,float a,float b,float s){ return smoothstep(a-s,a+s,v)*(1.-smoothstep(b-s,b+s,v)); }
float windows(vec3 p, vec3 l) {
  float vis = 0.; vec3 d = l-p;
  // windscreen: a slanted trapezium
  vec3 a = vec3(0.,${GLASS.y0},${GLASS.z0}), up = normalize(vec3(0.,${GLASS.y1 - GLASS.y0},${GLASS.z1 - GLASS.z0})), nn = vec3(0.,up.z,-up.y);
  float t = dot(a-p,nn)/dot(d,nn);
  if (t>0.) { vec3 h = p+d*t; float v = (h.y-${GLASS.y0})/${GLASS.y1 - GLASS.y0}; vis += box(v,.03,.97,.03)*box(abs(h.x),-1.,mix(${GLASS.w0},${GLASS.w1},v)-.03,.014); }
  // side windows with the pillar between front and rear doors
  float sg = d.x<0.?-1.:1.; t = (sg*.70-p.x)/d.x;
  if (t>0.) { vec3 h = p+d*t; float f = -.86+(h.y-1.06)*1.02;
    vis += box(h.y,1.055,1.46,.012)*(box(h.z,f,.30,.014)+box(h.z,.42,1.25,.02)); }
  return min(1.,vis);
}
uniform sampler2D uGrain, uPrints, uAo, uEnv; uniform vec2 uRes; uniform mat4 uView; uniform float uGlow, uDaylight; uniform vec3 uTrim, uRoof; varying float vTint;
void main() {
  vec3 n = normalize(vN), v = normalize(uCam-vP); if(dot(n,v)<0.) n=-n;
  vec3 alb = vLook.rgb; alb = mix(alb,uTrim,smoothstep(.45,.55,vTint)*step(vTint,1.02)); alb = mix(alb,uRoof,step(1.5,vTint)); float rough = vLook.a, spec = vGrain.z, kind = vGrain.w, dist = length(uCam-vP);
  vec3 an = abs(n); vec2 q0 = an.y>.6?vO.xz:(an.x>.6?vO.zy:vO.xy); vec2 q = q0*vGrain.x;
  vec4 pick = kind<.5?vec4(1.,0.,0.,0.):kind<2.5?vec4(0.,0.,1.,0.):kind<3.5?vec4(0.,1.,0.,0.):vec4(0.,0.,0.,1.);
  if (vGrain.y>.01) {
    float e=.0035, g0=dot(texture2D(uGrain,q),pick), g1=dot(texture2D(uGrain,q+vec2(e,0.)),pick), g2=dot(texture2D(uGrain,q+vec2(0.,e)),pick);
    vec3 tg = normalize(cross(n,an.y>.9?vec3(1.,0.,.02):vec3(.01,1.,.02))), bt = cross(n,tg); float k=vGrain.y*(1.-smoothstep(.7,2.,dist));
    n = normalize(n+(tg*(g1-g0)+bt*(g2-g0))*k*1.4); alb *= 1.+(g0-.62)*k*(vTint>.5?.38:.9); rough = clamp(rough+(.6-g0)*k*.22,.08,1.);
    float wear=texture2D(uNoise,q0*2.3).r; rough=clamp(rough+(wear-.5)*.16,.08,1.); alb*=.9+.2*wear;
  }
  if (kind>.5&&kind<1.5) { float w=texture2D(uNoise,vec2(vO.x*1.1+vO.z*.7,vO.y*7.)).r, f=texture2D(uNoise,vec2(vO.x*4.+vO.z*3.,vO.y*60.)).b; float r=.5+.5*sin(w*46.+vO.x*14.+f*1.5); alb*=mix(.3,1.45,r)*(.75+.5*f); }
  
#ifdef PRINT
  else if (kind>4.5&&kind<5.5) { vec4 t=texture2D(uPrints,vUv); if(t.a<.02&&alb.r<.05) discard; alb=mix(alb,t.rgb*.55,t.a); spec=mix(spec,.16,step(.5,t.a)*step(vUv.x,.5)*step(.5,vUv.y)); }
#endif
 
  else if (kind>5.5) { vec2 c=q0*235.; c.x+=.5*step(.5,fract(c.y*.5)); float d=length(fract(c)-.5); float hole=1.-smoothstep(.26,.36,d); float fade=1.-smoothstep(.6,1.4,dist)*.5; alb*=1.-.88*hole*fade; spec*=1.-hole; }
  float ao = mix(mix(.10,.34,uDaylight),1.,smoothstep(mix(.5,.3,uDaylight),1.06,vP.y)), ss = texture2D(uAo,gl_FragCoord.xy/uRes).r; ao*=ss; float soft=mix(.45,1.,ss);
  vec3 c = alb*vec3(.105,.112,.125)*ao*uGlow;
  float nv=max(0.,dot(n,v)), pw = mix(420.,7.,sqrt(rough)); float fr=pow(1.-nv,5.); vec3 metal=mix(vec3(1.),alb*8.,step(.3,spec)*.35); float f0 = spec+(1.-spec)*fr*.38*(1.-rough*.85);
  for (int i=0;i<4;i++) {
    if (uC[i].x+uC[i].y<=0.) continue;
    vec3 l = uL[i]-vP; float d2=dot(l,l); vec3 ld=l*inversesqrt(d2); float nl=max(0.,dot(n,ld)); if(nl<=0.) continue;
    float w = windows(vP,uL[i]); if(w<=0.) continue;
    vec3 h=normalize(ld+v); c += uC[i]*(w*soft*nl/(d2+3.))*(alb*1.15+metal*f0*pow(max(0.,dot(n,h)),pw)*(pw+8.)*.05);
  }
  // Soft light from the snow ahead and beside the car.
  c += uSnow*alb*ao*(.30+.22*max(0.,n.z))*mix(.6,1.,uGlow);
  vec3 w0=vec3(clamp(vP.x,-.5,.5),1.24,-1.)-vP; float d0=dot(w0,w0); w0*=inversesqrt(d0); float a0=max(0.,dot(n,w0)+.12)/(1.12*(1.+d0*3.2));
  c += uSnow*alb*a0*ao*3.6;
  // Reflections: the road itself, seen through whichever window the mirrored ray leaves by.
  vec3 r=reflect(-v,n); float mir=f0*(1.-rough)*(1.-rough*.5)*soft;
  if (mir>.002) {
    vec3 far=vP+r*30.; vec4 s=uView*vec4(far,1.); vec3 env=uSnow*.10*smoothstep(-.25,.1,r.y)*smoothstep(.9,.3,abs(r.y));
    if (s.w>.1) { vec2 uv=s.xy/s.w*.5+.5; vec2 in2=smoothstep(vec2(-.12),vec2(.06),uv)*(1.-smoothstep(vec2(.94),vec2(1.12),uv)); env=mix(env,texture2D(uEnv,clamp(uv,vec2(.01),vec2(.99))).rgb,in2.x*in2.y); }
    c += env*metal*mir*windows(vP,far)*1.5; }
  float sl = max(0.,-n.x)*smoothstep(-.1,-.6,vP.x)+max(0.,n.x)*smoothstep(.1,.6,vP.x)*.7; c += uSide*alb*sl*ao*.6;
  // Instruments, the display, and the amber pin-lights in the roof that wash the console and the doors.
  vec3 gl=vec3(${CLUSTER_POS.x},${CLUSTER_POS.y},${CLUSTER_POS.z + 0.02})-vP; float gd=dot(gl,gl); c += vec3(1.,.36,.09)*uGlow*soft*(alb+f0*.12)*max(0.,dot(n,gl*inversesqrt(gd))+.1)/(gd*22.+.12)*.085;
  vec3 g3=vec3(.02,.93,-.62)-vP; gd=dot(g3,g3); c += vec3(.55,.55,.62)*uGlow*soft*alb*max(0.,dot(n,g3*inversesqrt(gd)))/(gd*30.+.2)*.03;
  vec3 p1=vec3(.01,1.47,-.44)-vP; gd=dot(p1,p1); p1*=inversesqrt(gd); vec3 hh=normalize(p1+v); c += vec3(1.,.42,.13)*uGlow*soft*smoothstep(.55,.95,p1.y)*(alb*max(0.,dot(n,p1))+metal*f0*pow(max(0.,dot(n,hh)),pw)*.6)/(gd*2.6+.3)*.17;
  for (int k=0;k<2;k++) { vec3 p2=vec3(k==0?-.66:.66,1.0,-.45)-vP; gd=dot(p2,p2); c += vec3(1.,.40,.12)*uGlow*soft*alb*max(0.,dot(n,p2*inversesqrt(gd)))/(gd*14.+.3)*.05; }
  gl_FragColor = vec4(c,1.);
}`;
const dressed = (print: boolean) => new THREE.ShaderMaterial({
  uniforms: cabinUniforms, side: THREE.DoubleSide, defines: print ? { PRINT: "" } : {}, fragmentShader: CABIN_FRAG,
  vertexShader: `attribute vec4 aLook, aGrain; attribute float aTint; varying float vTint; varying vec3 vP, vN, vO; varying vec2 vUv; varying vec4 vLook, vGrain;
    void main(){ vLook=aLook; vGrain=aGrain; vTint=aTint; vUv=uv; vO=position; vec4 w=modelMatrix*vec4(position,1.); vP=w.xyz; vN=normalize(mat3(modelMatrix)*normal); gl_Position=projectionMatrix*viewMatrix*w; }`,
});
/** The main cabin shader never discards, which lets phone GPUs skip hidden pixels; the few printed labels do. */
export const cabinMaterial = dressed(false), printMaterial = dressed(true);

export class Cabin {
  readonly scene = new THREE.Scene();
  readonly cluster = new Cluster();
  readonly monitor = new Monitor(0.168, 0.067);
  readonly glass: Glass;
  private wheel = new THREE.Group();
  private prints = new Prints();
  private boot = new THREE.Group();
  private swing = { x: 0, z: 0, vx: 0, vz: 0 };
  readonly mirrors: THREE.Mesh[] = [];
  private lever: THREE.Object3D; private handbrake = new THREE.Group();
  private mirrorMat: THREE.ShaderMaterial; readonly frost = { value: 1 };

  constructor(noise: THREE.Texture, rear: THREE.Texture, rearTan: THREE.Vector2) {
    cabinUniforms.uNoise.value = noise; cabinUniforms.uGrain.value = grainTexture(); cabinUniforms.uPrints.value = this.prints.texture;
    const k = new Kit(), S = this.scene, centre: P3 = [0, 1.25, 0.1];
    const mir = (s: number, p: P3[]): P3[] => p.map(([x, y, z]) => [x * s, y, z]);

    // --- dashboard: one long section, a little deeper in front of the passenger ---
    const rows: P3[][] = [];
    for (let i = 0; i <= 36; i++) {
      const x = -0.76 + (1.52 * i) / 36, bow = 0.05 * (x / 0.76) ** 2, belly = x > 0.16 ? 0.022 * Math.sin(Math.min(1, (x - 0.16) / 0.55) * Math.PI) : 0;
      // Behind the binnacle the section steps back to make room for the dials.
      const back = Math.abs(x - CLUSTER_POS.x) < 0.225 ? 0.13 : 0;
      rows.push(smooth([[x, 1.062, -1.06 + bow], [x, 1.082, -0.93 + bow], [x, 1.081 + belly * 0.3, -0.83 + bow - back * 0.3], [x, 1.066, -0.712 + bow * 0.7 + belly - back], [x, 1.034, -0.682 + bow * 0.6 + belly - back], [x, 1.002, -0.694 + bow * 0.6 + belly - back], [x, 0.985, -0.704 + bow * 0.6 + belly - back], [x, 0.93, -0.68 + bow * 0.5 + belly], [x, 0.84, -0.66 + bow * 0.4], [x, 0.74, -0.7], [x, 0.5, -0.86]], 40));
    }
    const dash = loft(rows, centre); k.add(dash, "vinyl", undefined, (y, x) => y < (Math.abs(x - CLUSTER_POS.x) < 0.26 ? 0.885 : 0.925));
    // Defroster slot and a seam across the top.
    k.add(place(slab(1.25, 0.03, 0.006, 0.004), 0, 1.086, -0.955, -1.45), "rubber");
    // Timber strip in front of the passenger, with a satin line above it.
    k.add(loft([0.985, 0.968, 0.95].map(y => Array.from({ length: 25 }, (_, i): P3 => { const x = 0.2 + (0.53 * i) / 24, b = 0.022 * Math.sin(Math.min(1, (x - 0.16) / 0.55) * Math.PI); return [x, y, -0.682 + 0.03 * (x / 0.76) ** 2 + b + 0.006 * (1 - Math.abs(y - 0.968) / 0.018)]; })), centre), "wood");
    k.add(tube(Array.from({ length: 9 }, (_, i): P3 => { const x = 0.2 + (0.53 * i) / 8, b = 0.022 * Math.sin(Math.min(1, (x - 0.16) / 0.55) * Math.PI); return [x, 0.989, -0.68 + 0.03 * (x / 0.76) ** 2 + b]; }), 0.0018, 30, 6), "satin");
    k.add(tube([[0.24, 0.9, -0.655], [0.45, 0.895, -0.645], [0.7, 0.9, -0.64]], 0.0012, 20, 5), "rubber");

    // --- air vents ---
    const vent = (x: number, y: number, z: number, w: number, h: number, ry: number) => {
      const m = new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z);
      k.add(slab(w + 0.012, h + 0.012, 0.02, 0.012), "plastic", m); k.add(place(slab(w, h, 0.012, 0.008), 0, 0, 0.008), "rubber", m);
      for (let i = 0; i < 5; i++) k.add(place(new THREE.BoxGeometry(w * 0.94, 0.0022, 0.012), 0, h * ((i + 0.5) / 5 - 0.5), 0.015, 0.35), "plastic", m);
      k.add(place(slab(0.012, 0.012, 0.012, 0.003), 0, 0, 0.022), "satin", m);
    };
    vent(-0.665, 1.012, -0.655, 0.085, 0.052, 0.3); vent(0.665, 1.022, -0.65, 0.085, 0.045, -0.3);

    // --- binnacle hood: an arch over the dials ---
    const hood: P3[][] = [], lip: P3[][] = [];
    const cx = CLUSTER_POS.x, arch = (u: number) => 1.098 + 0.056 * (1 - Math.abs(u) ** 3.2);
    for (let i = 0; i <= 28; i++) {
      const u = -1 + (2 * i) / 28, x = cx + u * 0.232, y = arch(u), e = Math.abs(u) ** 4 * 0.05;
      hood.push(smooth([[x, 1.07, -0.94], [x, y - 0.012, -0.86], [x, y, -0.76], [x, y - 0.003, -0.672 - e], [x, y - 0.012, -0.662 - e], [x, y - 0.02, -0.672 - e], [x, y - 0.024, -0.76]], 20));
      lip.push([[x, y - 0.022, -0.69 - e], [x, 0.975 + 0.012 * (1 - Math.abs(u)), -0.728]]);
    }
    k.add(loft(hood, [cx, 1.6, -0.4]), "soft");
    for (const s of [-1, 1]) k.add(loft([0, 1].map(j => smooth([[cx + s * 0.232, 1.085, -0.72 - j * 0.1], [cx + s * 0.236, 1.03, -0.7 - j * 0.1], [cx + s * 0.225, 0.965, -0.695 - j * 0.1]], 8)), [cx, 1.03, -0.4]), "soft");
    k.add(place(slab(0.46, 0.17, 0.01, 0.03), cx, 1.03, -0.757, -0.2), "rubber");
    k.add(place(slab(0.44, 0.03, 0.05, 0.01), cx, 0.968, -0.712, -0.2), "soft");
    this.cluster.group.position.copy(CLUSTER_POS); this.cluster.group.rotation.x = -0.2; S.add(this.cluster.group);
    // Thin chrome rings around the dials.
    for (const [x, y, r] of [[-0.151, -0.022, 0.0225], [-0.066, 0.004, 0.052], [0.066, 0.004, 0.052], [0.151, -0.022, 0.0225]]) {
      const m = new THREE.Matrix4().makeRotationX(-0.2).setPosition(CLUSTER_POS), t = new THREE.TorusGeometry(r, 0.0017, 8, 64); t.translate(x, y, 0.002); k.add(t, "chrome", m);
    }

    // --- centre stack, turned towards the driver ---
    const stack = new THREE.Matrix4().compose(new THREE.Vector3(0.035, 0.915, -0.655), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.2, -0.17, 0, "YXZ")), new THREE.Vector3(1, 1, 1));
    const on = (g: THREE.BufferGeometry, look: Parameters<Kit["add"]>[1], x: number, y: number, z: number, rx = 0, rz = 0) => k.add(place(g, x, y, z, rx, 0, rz), look, stack);
    on(slab(0.3, 0.36, 0.09, 0.022, 3), "vinyl", 0, -0.045, -0.03); on(slab(0.262, 0.335, 0.012, 0.012), "plastic", 0, -0.045, 0.014);
    for (const s of [-1, 1]) {
      on(slab(0.122, 0.052, 0.012, 0.009), "rubber", s * 0.065, 0.09, 0.018);
      for (let i = 0; i < 5; i++) on(new THREE.BoxGeometry(0.114, 0.002, 0.012), "plastic", s * 0.065, 0.071 + i * 0.0095, 0.0245, 0.4);
      for (let i = 0; i < 6; i++) on(new THREE.BoxGeometry(0.0014, 0.046, 0.008), "rubber", s * 0.065 + (i - 2.5) * 0.019, 0.09, 0.019);
      on(slab(0.02, 0.009, 0.01, 0.003), "satin", s * 0.065, 0.09, 0.031);
    }
    on(slab(0.254, 0.092, 0.012, 0.008), "gloss", 0, 0.008, 0.019); on(slab(0.172, 0.071, 0.004, 0.004), "rubber", -0.004, 0.008, 0.026);
    for (const s of [-1, 1]) for (let i = 0; i < 5; i++) on(slab(0.022, 0.0125, 0.006, 0.002), "plastic", s * 0.107 - 0.004 * (s > 0 ? -1 : 0), 0.038 - i * 0.0152, 0.027);
    on(new THREE.CylinderGeometry(0.0105, 0.0115, 0.016, 24).rotateX(1.5708), "satin", 0.111, -0.023, 0.033);
    on(slab(0.254, 0.062, 0.012, 0.007), "plastic", 0, -0.083, 0.019);
    for (const s of [-1, 1]) on(new THREE.CylinderGeometry(0.0155, 0.017, 0.018, 28).rotateX(1.5708), "leather", s * 0.0965, -0.083, 0.033);
    for (let i = 0; i < 6; i++) on(slab(0.039, 0.022, 0.008, 0.003), "plastic", (i - 2.5) * 0.0425, -0.135, 0.02);
    const lit = new THREE.Group(); lit.applyMatrix4(stack); S.add(lit);
    this.monitor.mesh.position.set(-0.004, 0.008, 0.0292); lit.add(this.monitor.mesh);
    const lay = (m: THREE.Mesh, x: number, y: number, z: number) => { m.position.set(x, y, z); lit.add(m); };
    lay(legends("climate", 0.238, 0.05), 0, -0.083, 0.0262); lay(legends("switches", 0.25, 0.017), 0, -0.135, 0.0252);

    const rails: P3[][] = [];
    // --- lower console: selector, handbrake, the two grab handles ---
    const tunnel = loft([-0.6, -0.45, -0.25, 0, 0.35].map((z, i): P3[] => { const y = [0.78, 0.735, 0.72, 0.735, 0.78][i]; return smooth([[-0.105, 0.5, z], [-0.115, y - 0.05, z], [-0.085, y, z], [0.02, y + 0.004, z], [0.125, y, z], [0.155, y - 0.05, z], [0.145, 0.5, z]], 18); }), [0, 2, 0]); k.add(tunnel, "vinyl", undefined, "trim");
    for (const s of [-1, 1]) { const rail: P3[] = [[0.02 + s * 0.108, 0.66, -0.215], [0.02 + s * 0.125, 0.735, -0.262], [0.02 + s * 0.137, 0.79, -0.35], [0.02 + s * 0.138, 0.815, -0.47], [0.02 + s * 0.128, 0.8, -0.62]]; k.add(tube(rail, 0.0125, 26, 10), "soft"); rails.push(rail); }
    const knob = new Kit().add(new THREE.LatheGeometry([[0, 0.092], [0.0125, 0.093], [0.0165, 0.1], [0.019, 0.115], [0.0235, 0.135], [0.0245, 0.146], [0.0215, 0.1525], [0.0165, 0.1545], [0, 0.1548]].map(([x, y]) => new THREE.Vector2(x, y)), 30), "leather").add(place(print("knob", 0.03, 0.03), 0, 0.1562, 0, -1.5708), "print").add(new THREE.TorusGeometry(0.0115, 0.0018, 8, 26).rotateX(1.5708).translate(0, 0.096, 0), "chrome").add(new THREE.CylinderGeometry(0.008, 0.01, 0.11, 10).translate(0, 0.05, 0), "satin").add(new THREE.ConeGeometry(0.055, 0.05, 18).translate(0, 0.015, 0), "soft");
    this.lever = knob.mesh(cabinMaterial, printMaterial); this.lever.position.set(0.02, 0.735, -0.4); S.add(this.lever);
    this.handbrake.add(new Kit().add(tube([[0, 0, 0.04], [0, 0.035, -0.06], [0, 0.05, -0.19]], 0.014, 14, 10), "leather").add(place(new THREE.CylinderGeometry(0.006, 0.006, 0.014, 10), 0, 0.054, -0.206, 1.3), "satin").mesh(cabinMaterial));
    this.handbrake.position.set(-0.035, 0.735, -0.08); S.add(this.handbrake);

    // --- doors, sills, pillars, roof ---
    const doors: THREE.BufferGeometry[] = [];
    for (const s of [-1, 1]) {
      const panel: P3[][] = [];
      for (let i = 0; i <= 14; i++) {
        const z = -0.98 + (2.4 * i) / 14, dip = 0.012 * Math.sin(i / 3);
        panel.push(mir(s, smooth([[0.755, 1.058, z], [0.722, 1.064, z], [0.7, 1.045, z], [0.695, 0.985, z], [0.688, 0.93, z], [0.664, 0.9 + dip * 0.4, z], [0.622, 0.866, z], [0.618, 0.835, z], [0.672, 0.8, z], [0.69, 0.7, z], [0.69, 0.45, z], [0.7, 0.18, z]], 34)));
      }
      const door = loft(panel, [0, 1.1, 0.1]); doors.push(door); k.add(door, "vinyl", undefined, y => y < 0.99);
      k.add(loft([0.972, 0.955, 0.938].map(y => Array.from({ length: 13 }, (_, i): P3 => [s * (0.691 - 0.004 * (1 - Math.abs(y - 0.955) / 0.017)), y, -0.62 + (1.0 * i) / 12])), [0, 1, 0]), "wood");
      k.add(tube(mir(s, [[0.69, 0.965, -0.5], [0.66, 0.975, -0.47], [0.655, 0.975, -0.41], [0.688, 0.965, -0.38]]), 0.006, 16, 8), "satin");
      k.add(tube(mir(s, [[0.705, 0.872, -0.375], [0.668, 0.91, -0.345], [0.632, 0.943, -0.28], [0.627, 0.947, -0.16], [0.66, 0.912, -0.085], [0.7, 0.875, -0.05]]), 0.0125, 34, 12), "leather", undefined, "trim");
      // Rubber window seal.
      k.add(tube(mir(s, [[0.722, 1.066, -0.93], [0.722, 1.068, -0.4], [0.722, 1.068, 0.3], [0.722, 1.068, 1.2]]), 0.007, 30, 6), "rubber");
      // A-pillar: thick, with a rounded inner edge.
      const pil: P3[][] = [];
      for (let i = 0; i <= 14; i++) { const t = i / 14, x = 0.742 - 0.118 * t - 0.012 * Math.sin(t * 3.14), y = 1.05 + 0.46 * t, z = -0.985 + 0.5 * t ** 1.05; pil.push(mir(s, smooth([[x + 0.035, y, z - 0.01], [x - 0.018, y, z - 0.012], [x - 0.044, y, z + 0.012], [x - 0.044, y, z + 0.052], [x - 0.012, y, z + 0.09], [x + 0.035, y, z + 0.1]], 16))); }
      k.add(loft(pil, [0, 1.25, 0.1]), "cloth", undefined, "roof");
      const bp: P3[][] = [0, 1].map(j => mir(s, smooth([[0.74 - 0.11 * j, 1.04 + 0.46 * j, 0.29], [0.695 - 0.11 * j, 1.04 + 0.46 * j, 0.31], [0.69 - 0.11 * j, 1.04 + 0.46 * j, 0.4], [0.74 - 0.11 * j, 1.04 + 0.46 * j, 0.43]], 10))); k.add(loft(bp, [0, 1.2, 0.3]), "cloth", undefined, "roof");
      k.add(loft([-0.5, -0.2, 0.3, 1.3].map(z => mir(s, smooth([[0.66, 1.462, z], [0.615, 1.468, z], [0.585, 1.5, z], [0.56, 1.56, z]], 10))), [0, 1.2, 0]), "cloth", undefined, "roof");
      // Sun visors.
      k.add(place(slab(0.4, 0.15, 0.018, 0.02), s * 0.33, 1.512, -0.415, -1.36), "cloth", undefined, "roof");
      if (s > 0) k.add(tube([[0.6, 1.13, -0.79], [0.565, 1.17, -0.735], [0.515, 1.33, -0.565], [0.525, 1.385, -0.545]], 0.011, 20, 8), "leather");
    }
    k.add(loft([-0.66, -0.4, 0, 0.4, 0.66].map(x => { const c = 0.012 * (1 - (x / 0.66) ** 2); return smooth([[x, 1.52 + c, -0.6], [x, 1.476 + c, -0.545], [x, 1.474 + c, -0.52], [x, 1.5 + c, -0.47], [x, 1.55, -0.3], [x, 1.57, 0.3], [x, 1.55, 1.4]], 26); }), [0, 1.1, 0]), "cloth", undefined, "roof");
    k.add(place(slab(0.17, 0.14, 0.03, 0.03), 0, 1.522, -0.4, -1.35), "plastic");
    // Black ceramic edge of the windscreen and the cowl below it.
    const gx = (v: number) => GLASS.w0 + (GLASS.w1 - GLASS.w0) * v, gp = (x: number, v: number): P3 => [x, GLASS.y0 + (GLASS.y1 - GLASS.y0) * v, GLASS.z0 + (GLASS.z1 - GLASS.z0) * v - 0.004];
    k.add(loft([0, 1].map(j => Array.from({ length: 21 }, (_, i): P3 => gp((i / 10 - 1) * gx(1), 0.955 + j * 0.1))), [0, 1.3, 0]), "rubber");
    k.add(loft([[1.1, -0.985], [1.075, -1.06], [1.06, -1.22]].map(([y, z]) => Array.from({ length: 17 }, (_, i): P3 => [(i / 8 - 1) * 0.76, y - 0.02 * Math.abs(i / 8 - 1) ** 3, z + 0.03 * (i / 8 - 1) ** 2])), [0, 2, 0]), "rubber");
    // The far edge of the bonnet, only just visible from the high seat.
    k.add(loft([[1.03, -1.25], [1.035, -1.55], [0.99, -1.95], [0.9, -2.2]].map(([y, z]) => Array.from({ length: 21 }, (_, i): P3 => { const u = i / 10 - 1; return [u * 0.84, y - 0.035 * u ** 4 + 0.008 * Math.exp(-(((Math.abs(u) - 0.55) / 0.08) ** 2)), z + 0.1 * u * u]; })), [0, 3, 0]), "gloss");
    // Floor, bulkhead and the rear of the cabin close the shell.
    k.add(loft([-0.8, 0.8].map(x => [[x, 0.72, -0.98], [x, 0.4, -0.95], [x, 0.24, -0.7], [x, 0.22, 0.2], [x, 0.4, 1.0], [x, 0.98, 1.5]] as P3[]), [0, 1, 0]), "cloth");
    // Head restraint of the passenger seat; the rest of it is in trim.ts.
    k.add(place(slab(0.25, 0.16, 0.085, 0.05, 4), 0.37, 1.385, 0.4, -0.2), "leather", undefined, "trim");

    // --- steering column and stalks ---
    k.add(loft([[-0.52, 0.045], [-0.6, 0.06], [-0.72, 0.075]].map(([z, r]): P3[] => Array.from({ length: 15 }, (_, i) => { const a = (i / 14) * 6.2832; return [WHEEL.x + Math.sin(a) * r, 0.96 + (z + 0.52) * 0.3 + Math.cos(a) * r * 0.8, z]; })), [WHEEL.x, 1.5, 0]), "plastic");
    for (const s of [-1, 1]) k.add(tube([[WHEEL.x + s * 0.04, 0.975, -0.56], [WHEEL.x + s * 0.12, 0.99, -0.555], [WHEEL.x + s * 0.165, 0.995, -0.54]], 0.0062, 14, 8), "plastic");
    k.add(place(new THREE.CylinderGeometry(0.017, 0.019, 0.02, 24).rotateX(1.5708), -0.665, 0.925, -0.655, 0, 0.25), "plastic");
    fitTrim(k, S, stack, lit, CLUSTER_POS, { dash, console: tunnel, left: doors[0], right: doors[1] }, rails);
    const shellMesh = k.mesh(cabinMaterial, printMaterial, EYE); shellMesh.traverse(o => { o.renderOrder ||= -1; }); S.add(shellMesh);

    this.buildWheel(); S.add(this.wheel);

    // --- mirrors: exact reflections of a wide rear view ---
    this.mirrorMat = new THREE.ShaderMaterial({
      uniforms: { uRear: { value: rear }, uFrost: this.frost, uTan: { value: rearTan }, uCam: cabinUniforms.uCam, uNoise: { value: noise } },
      vertexShader: "attribute float aInside; varying float vI; varying vec3 vP, vN; varying vec2 vUv; void main(){ vI=aInside; vUv=uv; vec4 w=modelMatrix*vec4(position,1.); vP=w.xyz; vN=normalize(mat3(modelMatrix)*normal); gl_Position=projectionMatrix*viewMatrix*w; }",
      fragmentShader: /* glsl */ `precision highp float; uniform sampler2D uRear, uNoise; uniform float uFrost; uniform vec2 uTan; uniform vec3 uCam; varying float vI; varying vec3 vP, vN; varying vec2 vUv;
        void main(){ vec3 r=reflect(normalize(vP-uCam),normalize(vN)); vec2 q=vec2(-r.x,r.y)/max(.05,r.z); vec3 c=texture2D(uRear,.5+.5*q/uTan).rgb;
          if(vI>.5){ vec3 h=vP+r*((2.35-vP.z)/r.z); vec2 e=abs(h.xy-vec2(0.,1.22))-vec2(.60-.12*smoothstep(1.1,1.45,h.y),.21); float in1=1.-smoothstep(-.02,.02,max(e.x,e.y));
            vec3 s=vP+r*((.75-vP.z)/r.z); float seat=smoothstep(.0,.02,length(max(abs(s.xy-vec2(.37,1.16))-vec2(.10,.10),0.))-.05)*smoothstep(.0,.02,length(max(abs(s.xy-vec2(-.40,1.16))-vec2(.10,.10),0.))-.05); c=mix(vec3(.0006,.0007,.0009),c*.85,in1*seat); }
          else { float d=texture2D(uNoise,vUv*vec2(1.7,1.1)).a*texture2D(uNoise,vUv*vec2(.6,.5)+.2).b; float edge=smoothstep(.55,1.,abs(vUv.y*2.-1.)); c=c*mix(vec3(.80,.87,.98),vec3(.72,.82,1.),uFrost)+uFrost*vec3(.5,.6,.72)*smoothstep(.42,.62,d+edge*.12)*dot(c,vec3(.6)); }
          gl_FragColor=vec4(c,1.); }`,
    });
    const face = (w: number, h: number, r: number, pos: THREE.Vector3, back: THREE.Vector3, inside: number) => {
      const eye = EYE.clone().sub(pos).normalize(), n = eye.add(back.normalize()).normalize();
      const g = slab(w, h, 0.002, r); g.setAttribute("aInside", new THREE.BufferAttribute(new Float32Array(g.getAttribute("position").count).fill(inside), 1));
      const uv = g.getAttribute("uv"), p = g.getAttribute("position"); for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / w + 0.5, p.getY(i) / h + 0.5);
      const m = new THREE.Mesh(g, this.mirrorMat); m.position.copy(pos); m.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(n, new THREE.Vector3(), new THREE.Vector3(0, 1, 0)));
      S.add(m); this.mirrors.push(m); return m;
    };
    const shell = new Kit(), fit = (m: THREE.Mesh, g: THREE.BufferGeometry, look: Parameters<Kit["add"]>[1], z: number) => { m.updateMatrix(); shell.add(g.translate(0, 0, z), look, m.matrix); };
    const mid = face(0.232, 0.054, 0.02, new THREE.Vector3(-0.005, 1.418, -0.575), new THREE.Vector3(0.0, -0.035, 1), 1);
    fit(mid, slab(0.25, 0.071, 0.036, 0.028, 3), "plastic", -0.02);
    shell.add(tube([[-0.004, 1.43, -0.605], [0, 1.468, -0.6], [0.002, 1.5, -0.57]], 0.011, 12, 8), "plastic");
    for (const s of [-1, 1]) {
      const m = face(0.178, 0.122, 0.028, new THREE.Vector3(s * 0.905, 1.132, -0.79), new THREE.Vector3(s * 0.17, -0.055, 1), 0);
      fit(m, slab(0.21, 0.152, 0.09, 0.042, 4), "gloss", -0.052); fit(m, slab(0.19, 0.133, 0.01, 0.032), "rubber", -0.0045);
      shell.add(tube([[s * 0.73, 1.075, -0.83], [s * 0.79, 1.082, -0.83], [s * 0.85, 1.095, -0.83]], 0.021, 12, 10), "rubber");
    }
    S.add(shell.mesh(cabinMaterial));

    // --- a felt boot on a string instead of an air freshener ---
    const b = new Kit(), sh = new THREE.Shape(); sh.moveTo(-0.0125, 0.03); sh.lineTo(0.011, 0.03); sh.lineTo(0.0115, -0.004); sh.quadraticCurveTo(0.014, -0.012, 0.027, -0.0145); sh.quadraticCurveTo(0.036, -0.018, 0.033, -0.027); sh.lineTo(-0.012, -0.027); sh.quadraticCurveTo(-0.017, -0.02, -0.0145, -0.006); sh.closePath();
    b.add(new THREE.ExtrudeGeometry(sh, { depth: 0.012, bevelEnabled: true, bevelSize: 0.0035, bevelThickness: 0.004, bevelSegments: 3, curveSegments: 8 }).translate(0, -0.085, -0.006), "felt");
    b.add(new THREE.CylinderGeometry(0.0006, 0.0006, 0.056, 4).translate(0, -0.028, 0), "felt");
    this.boot.add(b.mesh(cabinMaterial)); this.boot.position.set(0.0, 1.386, -0.585); S.add(this.boot);

    this.glass = new Glass(noise); S.add(this.glass.group);
  }

  private buildWheel() {
    const k = new Kit(), rim = new THREE.TorusGeometry(RIM, 0.0158, 14, 72), p = rim.getAttribute("position");
    // Thicker grips at ten and two.
    for (let i = 0; i < p.count; i++) {
      const a = Math.atan2(p.getY(i), p.getX(i)), t = Math.exp(-(((Math.abs(Math.abs(a) > 1.57 ? Math.PI - Math.abs(a) : Math.abs(a)) - 0.45 * Math.sign(a || 1)) / 0.22) ** 2)) * (a > 0 ? 1 : 0.3);
      const cx = Math.cos(a) * RIM, cy = Math.sin(a) * RIM, s = 1 + 0.2 * t; p.setXYZ(i, cx + (p.getX(i) - cx) * s, cy + (p.getY(i) - cy) * s, p.getZ(i) * s);
    }
    rim.computeVertexNormals(); k.add(rim, "leather");
    // Sport wheel: two side spokes with keys, one split lower spoke, round airbag.
    for (const s of [-1, 1]) {
      k.add(loft([0, 0.35, 0.7, 1].map((t): P3[] => { const x = s * (0.05 + t * 0.13), w = 0.03 - 0.008 * Math.sin(t * 3.14) + t * 0.002, z = 0.028 - 0.03 * t * t; return smooth([[x, -0.008 - w, z - 0.012], [x, -0.008 - w * 0.6, z], [x, -0.008 + w * 0.6, z], [x, -0.008 + w, z - 0.012]], 10); }), [0, 0, 1]), "plastic");
      for (let i = 0; i < 2; i++) k.add(place(slab(0.026, 0.0125, 0.006, 0.004), s * 0.094, 0.002 - i * 0.016, 0.0245, 0, s * 0.18), "gloss");
      k.add(loft([0, 0.5, 1].map((t): P3[] => { const y = -0.05 - t * 0.128, x = s * (0.022 + 0.012 * t), w = 0.011, z = 0.026 - 0.028 * t * t; return smooth([[x - w * 1.5, y, z - 0.012], [x - w * 0.8, y, z], [x + w * 0.8, y, z], [x + w * 1.5, y, z - 0.012]], 8); }), [0, 0, 1]), "plastic");
      k.add(loft([0, 0.5, 1].map((t): P3[] => { const y = -0.072 - t * 0.088, x = s * (0.0236 + 0.0105 * t), w = 0.0042 - 0.001 * t, z = 0.0272 - 0.028 * ((-y - 0.05) / 0.128) ** 2; return [[x - w, y, z - 0.0006], [x - w * 0.6, y, z + 0.0006], [x + w * 0.6, y, z + 0.0006], [x + w, y, z - 0.0006]]; }), [0, 0, 1]), "satin");
    }
    const bag = new THREE.SphereGeometry(0.076, 36, 14, 0, 6.2832, 0, 1.35); bag.rotateX(1.5708); bag.scale(1, 0.94, 0.42); k.add(bag.translate(0, 0, 0.012), "soft");
    k.add(new THREE.CylinderGeometry(0.05, 0.062, 0.05, 28).rotateX(1.5708).translate(0, 0, -0.012), "plastic");
    // Emblem in a chrome ring.
    k.add(new THREE.CylinderGeometry(0.0172, 0.0172, 0.004, 40).rotateX(1.5708).translate(0, 0, 0.0425), "satin"); k.add(new THREE.TorusGeometry(0.0172, 0.0013, 8, 48).translate(0, 0, 0.0448), "chrome"); k.add(print("badge", 0.0335, 0.0335).translate(0, 0, 0.0452), "print");
    trimWheel(k, this.wheel, RIM);
    const m = k.mesh(cabinMaterial, printMaterial); m.traverse(o => { o.renderOrder ||= -2; }); this.wheel.add(m);
    for (const s of [-1, 1]) for (let i = 0; i < 2; i++) { const d = new THREE.Mesh(new THREE.PlaneGeometry(0.009, 0.0022), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.7, 0.24, 0.05), toneMapped: false })); d.position.set(s * 0.094, 0.002 - i * 0.016, 0.0282); d.rotation.y = s * 0.18; this.wheel.add(d); }
    this.wheel.position.copy(WHEEL); this.wheel.rotation.order = "XYZ"; this.wheel.rotation.x = WHEEL_TILT;
  }

  /** Lamps handed over in cabin coordinates. */
  light(toCabin: THREE.Matrix4, snow: THREE.Color, side: THREE.Color, sun = 0) {
    const list = Array.from({ length: LAMPS }, (_, i) => ({ p: lights.uLampPos.value[i].clone().applyMatrix4(toCabin), c: lights.uLampCol.value[i] })).filter(q => q.c.lengthSq() > 0).sort((a, b) => a.p.lengthSq() - b.p.lengthSq());
    for (let i = 0; i < 4; i++) { const q = list[i]; if (q) { cabinUniforms.uL.value[i].copy(q.p); cabinUniforms.uC.value[i].copy(q.c); } else cabinUniforms.uC.value[i].set(0, 0, 0); }
    // The sun is a lamp very far away; it takes the last slot when it is up.
    if (sun > 0.004) { const D = 90, k = sun * (D * D + 3); cabinUniforms.uL.value[3].copy(lights.uSun.value).transformDirection(toCabin).multiplyScalar(D).add(EYE); cabinUniforms.uC.value[3].copy(lights.uSunCol.value).multiplyScalar(k); }
    cabinUniforms.uSnow.value.copy(snow); cabinUniforms.uSide.value.copy(side);
  }

  setTrim(name: keyof typeof TRIMS) { const t = TRIMS[name] ?? TRIMS.sand; cabinUniforms.uTrim.value.setRGB(...t[0]); cabinUniforms.uRoof.value.setRGB(...t[1]); }
  setGlow(v: number) { cabinUniforms.uGlow.value = v; }
  setBadge(url: string) { this.prints.badge(url); }

  update(car: Car, dt: number) {
    this.wheel.rotation.set(WHEEL_TILT, 0, 0); this.wheel.rotateZ(-car.wheel);
    this.lever.rotation.x = car.shift >= 0 ? -0.28 * Math.sin(Math.min(1, car.shift) * Math.PI) * (car.nextGear % 2 ? 1 : -1) : 0;
    this.handbrake.rotation.x = 0.06 + car.hand * 0.42;
    // Pendulum in the car's accelerating frame.
    const w = this.swing, n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n;
    for (let i = 0; i < n; i++) { w.vx += (-112 * w.x - 10.5 * car.ax * 1.1 - 1.1 * w.vx) * h; w.vz += (-112 * w.z + 10.5 * car.az * 1.1 - 1.1 * w.vz) * h; w.x = clamp(w.x + w.vx * h, -1.1, 1.1); w.z = clamp(w.z + w.vz * h, -0.9, 0.9); }
    this.boot.rotation.set(-w.z, 0.5 + w.x * 0.4, w.x);
  }
}
