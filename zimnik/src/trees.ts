// Snow-laden firs and pines: painted bough cards on a trunk near the road,
// and impostors baked from the same models at load time for the depth of the forest.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { GLSL_LIGHT, lights } from "./light.ts";
import type { Track, Tree } from "./track.ts";

export const rng = (seed: number) => () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };

/** Atlas: left half – boughs from above, right half – hanging side view; bottom strip – bark. */
function paintBoughs(): THREE.CanvasTexture {
  const S = 1024, c = document.createElement("canvas"); c.width = c.height = S;
  const g = c.getContext("2d")!, r = rng(4711);
  g.lineCap = "round";
  const needle = (x: number, y: number, a: number, l: number, tone: number, w = 1.6) => {
    g.strokeStyle = `rgb(${22 + tone * 30},${34 + tone * 38},${28 + tone * 26})`; g.lineWidth = w;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
  };
  // Two variants of each view, each in a 512 × 384 cell; the stem runs left to right.
  for (let v = 0; v < 2; v++) {
    const oy = v * 384 + 192;
    // --- from above ---
    for (let pass = 0; pass < 2; pass++) for (let i = 0; i < 26; i++) {
      const t = i / 26, x = 16 + t * 440, reach = (1 - t) ** 0.7 * 158 + 20;
      for (const sd of [-1, 1]) {
        const a = sd * (0.85 - t * 0.35 + (r() - 0.5) * 0.2), n = Math.floor(reach / 5);
        let px = x, py = oy;
        for (let k = 0; k < n; k++) {
          const w = k / n, step = 5.4;
          px += Math.cos(a * (1 - w * 0.35)) * step; py += Math.sin(a * (1 - w * 0.35)) * step;
          if (pass === 0) for (const nd of [-1, 1]) needle(px, py, a + nd * (0.7 + r() * 0.3), 12 + r() * 9, r());
          else if (r() < 0.62 - w * 0.12) {
            const q = 200 + r() * 55; g.fillStyle = `rgba(${q * 0.95},${q * 0.98},${q},.93)`;
            g.beginPath(); g.ellipse(px, py, 6 + r() * 8, 4 + r() * 5, a, 0, 7); g.fill();
          }
        }
      }
    }
    // --- from the side: snow cap over hanging twigs ---
    for (let i = 0; i < 84; i++) {
      const t = i / 84, x = 528 + t * 452, y = oy - 96 + t * t * 60, drop = (1 - t) ** 0.6 * (100 + r() * 90) + 26;
      let py = y, px = x;
      while (py < y + drop) {
        py += 6; px += 1.4 + (r() - 0.5) * 3;
        for (const nd of [-1, 1]) needle(px, py, 1.57 + nd * (0.6 + r() * 0.35), 11 + r() * 8, r() * 0.8);
        if (r() < 0.17) { const q = 190 + r() * 60; g.fillStyle = `rgba(${q * 0.95},${q * 0.98},${q},.9)`; g.beginPath(); g.ellipse(px, py, 5 + r() * 7, 3 + r() * 4, 0.3, 0, 7); g.fill(); }
      }
    }
    for (let i = 0; i < 150; i++) {
      const t = r(), x = 524 + t * 456, y = oy - 100 + t * t * 60 + (r() - 0.3) * 16, q = 212 + r() * 43;
      g.fillStyle = `rgba(${q * 0.95},${q * 0.98},${q},.95)`;
      g.beginPath(); g.ellipse(x, y, 9 + r() * 15, 5 + r() * 9 * (1 - t * 0.5), 0.12, 0, 7); g.fill();
    }
  }
  // --- bark ---
  g.fillStyle = "#4a3c30"; g.fillRect(0, 780, S, S - 780);
  for (let i = 0; i < 2600; i++) {
    const x = r() * S, y = 780 + r() * 244, q = r();
    g.strokeStyle = q < 0.55 ? `rgba(26,20,16,${0.35 + r() * 0.4})` : `rgba(${120 + r() * 50},${92 + r() * 40},${66 + r() * 34},.4)`;
    g.lineWidth = 1 + r() * 3; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 9, y + 14 + r() * 30); g.stroke();
  }
  for (let i = 0; i < 260; i++) { g.fillStyle = "rgba(226,234,240,.75)"; g.beginPath(); g.ellipse(r() * 330, 780 + r() * 244, 3 + r() * 7, 8 + r() * 16, 0, 0, 7); g.fill(); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

export interface Soup { p: number[]; n: number[]; uv: number[]; ix: number[] }
export const soup = (): Soup => ({ p: [], n: [], uv: [], ix: [] });
export function toGeometry(q: Soup) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(q.p, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(q.n, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(q.uv, 2));
  g.setIndex(q.ix); return g;
}

/** Unit-height tree. kind 2 is a pine with a bare trunk. */
function treeModel(kind: number, rich: boolean): THREE.BufferGeometry {
  const r = rng(77 + kind * 131), q = soup(), pine = kind === 2;
  const H = 1, R = pine ? 0.013 : 0.012;
  // trunk
  const sides = rich ? 7 : 5, rows = 5;
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= sides; i++) {
    const a = (i / sides) * 6.2832, t = j / rows, w = R * (1 - t * 0.82) * (1 + 0.35 * Math.exp(-t * 40));
    q.p.push(Math.cos(a) * w, t * H, Math.sin(a) * w); q.n.push(Math.cos(a), 0.1, Math.sin(a));
    q.uv.push((i / sides) * 0.5, 0.01 + 0.2 * ((t * 4) % 1.001));
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < sides; i++) { const a = j * (sides + 1) + i, b = a + sides + 1; q.ix.push(a, b, a + 1, b, b + 1, a + 1); }
  const strip = (pts: THREE.Vector3[], wide: THREE.Vector3[], u: [number, number], v: [number, number], up: number) => {
    const base = q.p.length / 3, m = pts.length - 1;
    for (let k = 0; k <= m; k++) for (const e of [-1, 1]) {
      const p = pts[k].clone().addScaledVector(wide[k], e * 0.5);
      q.p.push(p.x, p.y, p.z);
      const n = new THREE.Vector3(p.x, 0, p.z).normalize().multiplyScalar(1 - up).add(new THREE.Vector3(0, up, 0)).addScaledVector(wide[k].clone().normalize(), e * 0.3).normalize();
      q.n.push(n.x, n.y, n.z); q.uv.push(u[0] + (u[1] - u[0]) * (k / m), e < 0 ? v[0] : v[1]);
    }
    for (let k = 0; k < m; k++) { const a = base + k * 2; q.ix.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  };
  const whorls = pine ? 11 : rich ? 22 : 16, from = pine ? 0.55 : 0.05;
  for (let w = 0; w < whorls; w++) {
    const t = w / (whorls - 1), y = from + (1 - from) * (t ** 0.92) * 0.965;
    const len = pine ? 0.105 * (0.55 + 0.45 * Math.sin(Math.PI * Math.min(1, t * 0.9 + 0.12))) : (0.205 * (1 - t) ** 0.82 + 0.014) * (kind ? 0.86 : 1);
    const n = t > 0.9 ? 3 : pine ? 5 : 6;
    for (let b = 0; b < n; b++) {
      const a = (b / n) * 6.2832 + w * 1.9 + (r() - 0.5) * 0.5, l = len * (0.78 + r() * 0.42), yy = y + (r() - 0.5) * 0.03;
      const dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), across = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a));
      const sag = l * (pine ? 0.12 : 0.42) * (0.7 + 0.6 * r());
      const pts = [0, 0.5, 1].map(k => dir.clone().multiplyScalar(k * l).setY(yy + l * 0.1 * k - sag * k * k));
      const vv = r() < 0.5 ? 0 : 1, cell = (e: number): [number, number] => [1 - (vv * 384 + 384 - e) / 1024, 1 - (vv * 384 + e) / 1024];
      strip(pts, pts.map((_, k) => across.clone().multiplyScalar(l * [0.82, 0.8, 0.5][k]).addScaledVector(new THREE.Vector3(0, 1, 0), (r() - 0.5) * l * 0.22)), [0.012, 0.47], cell(6), 0.75);
      const hang = l * (pine ? 0.5 : 0.62);
      strip(pts.map(p => p.clone().setY(p.y - hang * 0.2)), pts.map(() => new THREE.Vector3(0, hang, 0).addScaledVector(across, (r() - 0.5) * hang * 0.7)), [0.512, 0.97], cell(20), 0.35);
    }
  }
  return toGeometry(q);
}

const VERT = /* glsl */ `
attribute vec4 aInfo; // x: canopy depth 0..1, y: phase
varying vec2 vUv; varying vec3 vP, vN; varying float vDeep, vTint, vIn;
uniform float uTime;
void main() {
  vUv = uv; vDeep = aInfo.x; vTint = aInfo.w; vIn = smoothstep(0.,.16,length(position.xz)+max(0.,position.y-.8)*.5);
  vec4 w = modelMatrix*instanceMatrix*vec4(position,1.);
  float bend = position.y*position.y;
  w.x += sin(uTime*.9+aInfo.y*6.3)*.10*bend+sin(uTime*2.3+aInfo.y*17.+position.y*9.)*.018*length(position.xz)*8.;
  vP = w.xyz; vN = normalize(mat3(modelMatrix)*mat3(instanceMatrix)*normal);
  gl_Position = projectionMatrix*viewMatrix*w;
}`;
const FRAG = /* glsl */ `
precision highp float;
${GLSL_LIGHT}
uniform sampler2D uMap; uniform float uSoft;
varying vec2 vUv; varying vec3 vP, vN; varying float vDeep, vTint, vIn;
void main() {
  vec4 t = texture2D(uMap,vUv);
  // Compensate for the coverage that mip-mapping eats.
  vec2 dx = dFdx(vUv)*1024., dy = dFdy(vUv)*1024.; float lod = .5*log2(max(1.,max(dot(dx,dx),dot(dy,dy))));
  float a = t.a*(1.+lod*uSoft);
  if (a<.5) discard;
  if (uCast>.5) { gl_FragColor = vec4(1.); return; }
  vec3 col = t.rgb/max(t.a,.3); float snow = smoothstep(.25,.7,col.b);
  vec3 n = normalize(vN); vec3 v = normalize(uEye-vP);
  if (dot(n,v)<-.2) n = normalize(n+v*.7);
  float canopy = mix(1.,.16,vDeep);
  if (uDay>.001) { // depth inside the crown, and a dapple of single leaves that fades with distance
    col *= .58+.56*vIn; float d = length(uEye-vP); vec2 q = vUv*vec2(330.,290.); float dap = sin(q.x+sin(q.y*.71)*2.1)*sin(q.y+sin(q.x*.63)*1.9); col *= 1.+.26*dap*(1.-smoothstep(14.,60.,d)); }
  vec3 e = AMBIENT*1.5+lampLight(vP,n,.45+.25*snow,canopy)+headLight(vP,n,.55)*mix(1.,.55,vDeep);
  if (uDay>.001) { // autumn leaves: a tint for each tree, and sunlight that shines through them
    float leaf = smoothstep(.10,.32,col.r-col.b); col *= mix(vec3(1.),mix(vec3(.82,.80,.74),vec3(.70,.50,.36),vTint),leaf); col = mix(col,vec3(dot(col,vec3(.4,.5,.1))),leaf*.22);
    e += uDay*uSunCol*(leaf*.6*pow(max(0.,dot(-v,uSun)),3.)*sunHere(vP)); }
  gl_FragColor = vec4(fogged(min(col,vec3(.92))*e,vP),1.);
}`;

export interface TreeKit { map: THREE.Texture; models: THREE.BufferGeometry[]; cell: number }
export class Forest {
  readonly group = new THREE.Group();
  private near: THREE.InstancedMesh[] = [];
  private far: THREE.InstancedMesh;
  private lists = new Map<number, Tree[]>();
  private key = "";
  private track!: Track;
  private readonly reachNear: number;
  private readonly reachFar: number;

  private distant: THREE.InstancedMesh | null = null;
  private farKey = "";
  private readonly wide: boolean;

  constructor(renderer: THREE.WebGLRenderer, light: boolean, kit?: TreeKit) {
    this.reachNear = light ? 30 : kit ? 44 : 58; this.reachFar = light ? 150 : 215; this.wide = !!kit;
    const map = kit ? kit.map : paintBoughs();
    const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide, uniforms: { ...lights, uMap: { value: map }, uSoft: { value: kit ? 0.07 : 0.28 } } });
    const models = kit ? kit.models : [0, 1, 2].map(k => treeModel(k, !light)), N = models.length, W = kit?.cell ?? 0.62;
    for (const g of models) {
      const cap = kit ? (light ? 60 : 150) : light ? 90 : 230;
      this.near.push(this.instanced(g, mat, cap));
    }
    const baked = this.bake(renderer, models, map, W);
    const planes: THREE.BufferGeometry[] = [];
    for (let k = 0; k < 2; k++) {
      const p = new THREE.PlaneGeometry(W, 1.02); p.translate(0, 0.51, 0); p.rotateY((k * Math.PI) / 2);
      const n = p.getAttribute("normal"); for (let i = 0; i < n.count; i++) n.setXYZ(i, p.attributes.position.getX(i), 0.35, p.attributes.position.getZ(i));
      planes.push(p);
    }
    const cross = mergeGeometries(planes)!;
    const farMat = new THREE.ShaderMaterial({
      vertexShader: VERT.replace("vUv = uv;", `vUv = vec2((uv.x+aInfo.z)/${N}.,uv.y);`), fragmentShader: FRAG, side: THREE.DoubleSide,
      uniforms: { ...lights, uMap: { value: baked }, uSoft: { value: kit ? 0.1 : 0.16 } },
    });
    this.far = this.instanced(cross, farMat, light ? 420 : 760);
    this.group.add(...this.near, this.far);
    for (const m of [...this.near, this.far]) m.layers.enable(2);     // these cast the sun's shadows
    if (kit) { this.distant = this.instanced(cross, farMat, light ? 420 : 900); this.group.add(this.distant); }
  }

  private instanced(g: THREE.BufferGeometry, m: THREE.Material, cap: number) {
    const geo = g.clone();
    geo.setAttribute("aInfo", new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage));
    const mesh = new THREE.InstancedMesh(geo, m, cap);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.frustumCulled = false; mesh.count = 0;
    return mesh;
  }

  /** Draws the three models once into a strip that the distant crosses use. */
  private bake(renderer: THREE.WebGLRenderer, models: THREE.BufferGeometry[], map: THREE.Texture, cell: number) {
    const W = Math.round((768 / 1.86) * cell * models.length), H = 420, rt = new THREE.WebGLRenderTarget(W, H, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
    const scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(-cell / 2, cell * (models.length - 0.5), 1.02, 0, -2, 2);
    const flat = new THREE.ShaderMaterial({
      side: THREE.DoubleSide, uniforms: { uMap: { value: map } },
      vertexShader: "varying vec2 vUv; varying float vY; void main(){vUv=uv;vY=length(position.xz);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
      fragmentShader: "uniform sampler2D uMap; varying vec2 vUv; varying float vY; void main(){vec4 t=texture2D(uMap,vUv); if(t.a<.45)discard; gl_FragColor=vec4(t.rgb/max(t.a,.3)*mix(.55,1.,smoothstep(0.,.14,vY)),1.);}",
    });
    models.forEach((g, i) => { const m = new THREE.Mesh(g, flat); m.position.x = i * cell; scene.add(m); });
    const old = renderer.getRenderTarget(), color = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha();
    renderer.setRenderTarget(rt); renderer.setClearColor(0x1c241f, 0); renderer.clear(); renderer.render(scene, cam);
    renderer.setRenderTarget(old); renderer.setClearColor(color, alpha); flat.dispose();
    return rt.texture;
  }

  reset(track: Track) { this.track = track; this.lists.clear(); this.key = this.farKey = ""; this.stock = this.wide && "distant" in track ? (track as Track & { distant(): Tree[] }).distant() : []; }
  private stock: Tree[] = [];
  /** Roadside rows and windbreaks out to the horizon, refreshed now and then. */
  private updateDistant(s: number, ox: number, os: number, h0: number) {
    const key = `${Math.floor(s / 40)}|${ox}|${os}|${h0}`; if (!this.distant || key === this.farKey) return; this.farKey = key;
    const T = this.track, mesh = this.distant, info = mesh.geometry.getAttribute("aInfo") as THREE.InstancedBufferAttribute, m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0); let n = 0;
    const put = (t: Tree) => { if (n >= mesh.instanceMatrix.count) return; p.set(T.x(t.s) + t.off - ox, T.bed(t.s, t.off) + T.height(t.s) - 0.2 - h0, -(t.s - os)); q.setFromAxisAngle(up, t.rot); mesh.setMatrixAt(n, m.compose(p, q, sc.set(t.h, t.h, t.h))); info.setXYZW(n++, 0.2, t.rot, t.kind, (t.id % 13) / 13); };
    for (let c = T.treeCell(s + this.reachFar) + 1; c <= T.treeCell(s + 900); c++) for (const t of T.trees(c)) if (t.kind >= 0 && t.kind !== 4 && (Math.abs(t.off) < 16 || t.id % 3 === 0)) put(t);
    for (const t of this.stock) if (t.s > s - 260 && t.s < s + 1500) put(t);
    mesh.count = n; mesh.instanceMatrix.needsUpdate = info.needsUpdate = true;
  }

  /** Rebuilds the instance lists every few metres of travel. */
  update(s: number, ox: number, os: number, h0: number) {
    this.updateDistant(s, ox, os, h0);
    const key = `${Math.floor(s / 5)}|${ox}|${os}|${h0}`;
    if (key === this.key) return;
    this.key = key;
    const c0 = this.track.treeCell(s - 46), c1 = this.track.treeCell(s + this.reachFar);
    for (const c of this.lists.keys()) if (c < c0 || c > c1) this.lists.delete(c);
    const counts = this.near.map(() => 0); let far = 0;
    const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    for (let c = c0; c <= c1; c++) {
      let list = this.lists.get(c);
      if (!list) { list = this.track.trees(c); this.lists.set(c, list); }
      for (const t of list) {
        if (t.kind < 0) continue;
        const ds = t.s - s, near = ds > -18 && ds < this.reachNear && Math.abs(t.off) < 27;
        const mesh = near && counts[t.kind] < this.near[t.kind].instanceMatrix.count ? this.near[t.kind] : this.far;
        const i = mesh === this.far ? far : counts[t.kind];
        if (i >= mesh.instanceMatrix.count) continue;
        p.set(this.track.x(t.s) + t.off - ox, this.track.ground(t.s, t.off) - 0.12 - h0, -(t.s - os));
        q.setFromAxisAngle(up, t.rot); sc.set(t.h * (0.92 + (t.id % 7) * 0.03), t.h, t.h);
        mesh.setMatrixAt(i, m.compose(p, q, sc));
        const info = mesh.geometry.getAttribute("aInfo") as THREE.InstancedBufferAttribute;
        info.setXYZW(i, Math.min(1, Math.max(0, (Math.abs(t.off) - 8.5) / 17)), t.rot, t.kind, (t.id % 13) / 13);
        if (mesh === this.far) far++; else counts[t.kind]++;
      }
    }
    this.near.forEach((n, k) => { n.count = counts[k]; }); this.far.count = far;
    for (const n of [...this.near, this.far]) { n.instanceMatrix.needsUpdate = true; n.geometry.getAttribute("aInfo").needsUpdate = true; }
  }
}
