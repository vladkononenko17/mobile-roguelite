// Night lighting shared by every world material: up to six street lamps, the headlights,
// and the glow each lamp puts into the freezing haze (closed-form single scattering).
import * as THREE from "three";

export const LAMPS = 6;
export const COOL = new THREE.Color(0.74, 0.88, 1.0), WARM = new THREE.Color(1.0, 0.56, 0.2);

export const lights = {
  uLampPos: { value: Array.from({ length: LAMPS }, () => new THREE.Vector3(0, -999, 0)) },
  uLampCol: { value: Array.from({ length: LAMPS }, () => new THREE.Vector3()) },
  uHeadPos: { value: new THREE.Vector3() },
  uHeadFwd: { value: new THREE.Vector3(0, 0, -1) },
  uHeadRight: { value: new THREE.Vector3(1, 0, 0) },
  uHeadUp: { value: new THREE.Vector3(0, 1, 0) },
  uHead: { value: 1 },
  uEye: { value: new THREE.Vector3() },
  uTime: { value: 0 },
};

export const GLSL_LIGHT = /* glsl */ `
#define LAMPS ${LAMPS}
uniform vec3 uLampPos[LAMPS]; uniform vec3 uLampCol[LAMPS];
uniform vec3 uHeadPos, uHeadFwd, uHeadRight, uHeadUp, uEye; uniform float uHead, uTime;
const vec3 AMBIENT = vec3(.0036,.0046,.0062);
const float HAZE = .0155;
// wrap softens the terminator for snow; canopy darkens light that has to pass through trees.
vec3 lampLight(vec3 p, vec3 n, float wrap, float canopy) {
  vec3 sum = vec3(0.);
  for (int i=0;i<LAMPS;i++) {
    vec3 l = uLampPos[i]-p; float d2 = dot(l,l); float d = sqrt(d2); l /= d;
    float cone = smoothstep(.02,.62,l.y);
    float lam = max(0.,(dot(n,l)+wrap)/(1.+wrap));
    sum += uLampCol[i]*(lam*cone/(d2+16.)*exp(-d*.016));
  }
  return sum*canopy;
}
vec3 headLight(vec3 p, vec3 n, float wrap) {
  vec3 l = uHeadPos-p; float d = length(l); l /= d;
  vec3 q = vec3(dot(-l,uHeadRight),dot(-l,uHeadUp),dot(-l,uHeadFwd));
  if (q.z<.05) return vec3(0.);
  float h = q.x/q.z, v = q.y/q.z;
  // Low beam: wide and flat, a soft cut-off just above the horizon that kicks up to the right.
  float cut = 1.-smoothstep(-.035,.03+.05*smoothstep(0.,.35,h),v);
  float beam = exp(-h*h*2.6)*(.05+.95*cut)*exp(-v*v*9.)+.85*exp(-h*h*22.)*cut*exp(-pow((v+.05)*13.,2.));
  float lam = max(0.,(dot(n,l)+wrap)/(1.+wrap));
  return vec3(1.,.93,.8)*(uHead*74.*beam*lam/(d*d+22.)*exp(-d*.012));
}
// Light scattered towards the eye along a ray of length t.
vec3 haze(vec3 ro, vec3 rd, float t) {
  vec3 sum = vec3(0.);
  for (int i=0;i<LAMPS;i++) {
    vec3 q = ro-uLampPos[i]; float b = dot(rd,q); float h = sqrt(max(.03,dot(q,q)-b*b));
    float near = (atan((t+b)/h)-atan(b/h))/h;
    vec3 mid = ro+rd*clamp(-b,0.,t)-uLampPos[i];
    float down = .32+.68*smoothstep(3.,-6.,mid.y);
    sum += uLampCol[i]*near*down*exp(-max(0.,-b)*.011);
  }
  float f = max(0.,dot(rd,uHeadFwd));
  vec3 own = vec3(.9,.95,1.)*uHead*pow(f,9.)*(1.-exp(-t*.03))*.028*smoothstep(.22,-.05,dot(rd,uHeadUp));
  return sum*.0040+own+vec3(.0042,.0052,.0068)*(1.-exp(-t*.016));
}
vec3 fogged(vec3 c, vec3 p) {
  vec3 v = p-uEye; float t = length(v);
  return c*exp(-t*HAZE)+haze(uEye,v/t,t);
}`;

/** Tileable multi-octave noise: r,g,b are different scales, a is fine grain. */
export function noiseTexture(size = 256): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  let seed = 90210;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const layer = (cells: number) => {
    const g = Float32Array.from({ length: cells * cells }, rnd), out = new Float32Array(size * size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const u = (x / size) * cells, v = (y / size) * cells, i = Math.floor(u), j = Math.floor(v);
      let a = u - i, b = v - j; a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b);
      const q = (m: number, n: number) => g[((n + cells) % cells) * cells + ((m + cells) % cells)];
      out[y * size + x] = (q(i, j) * (1 - a) + q(i + 1, j) * a) * (1 - b) + (q(i, j + 1) * (1 - a) + q(i + 1, j + 1) * a) * b;
    }
    return out;
  };
  const oct = [4, 8, 16, 32, 64, 128].map(layer);
  for (let i = 0; i < size * size; i++) {
    const [a, b, c, d, e, f] = oct.map(o => o[i]);
    data[i * 4] = 255 * (a * 0.5 + b * 0.28 + c * 0.22);
    data[i * 4 + 1] = 255 * (b * 0.35 + c * 0.35 + d * 0.3);
    data[i * 4 + 2] = 255 * (d * 0.45 + e * 0.35 + f * 0.2);
    data[i * 4 + 3] = 255 * (f * 0.5 + rnd() * 0.5);
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
  return t;
}
