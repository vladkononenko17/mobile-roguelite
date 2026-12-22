// Everything outside the car: snow, sky haze, lamps, wires, markers, falling snow and wheel spray.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { COOL, GLSL_LIGHT, LAMPS, WARM, lights, noiseTexture } from "./light.ts";
import { Forest } from "./trees.ts";
import { Steppe } from "./steppe.ts";
import type { Autumn } from "./autumn.ts";
import { SPRINT_LENGTH, clamp, step01, type Lamp, type Track } from "./track.ts";
import type { Car } from "./physics.ts";

const ROW = 32;                 // metres per terrain tile
const LAMP_H = 7.6;
const HALF = [0, 0.3, 0.55, 0.8, 1.05, 1.35, 1.8, 2.3, 2.9, 3.4, 3.8, 4.1, 4.4, 4.75, 5.1, 5.45, 5.85, 6.35, 7, 7.9, 9.2, 11, 14, 18, 24, 33, 46, 64];
const OFFS = [...HALF.slice(1).map(v => -v).reverse(), ...HALF];

interface Tile { mesh: THREE.Mesh; at: number }

export class World {
  readonly scene = new THREE.Scene();
  /** Lamp halos, drawn after motion blur; they read scene depth to hide behind trees as a whole. */
  readonly glowScene = new THREE.Scene();
  readonly glowDepth = { value: null as THREE.Texture | null };
  readonly noise = noiseTexture();
  track!: Track;
  /** Floating origin: all world coordinates handed to the GPU are relative to it. */
  ox = 0; os = 0; oh = 0;
  private tiles: Tile[] = [];
  private free: Tile[] = [];
  private snow: THREE.ShaderMaterial;
  private forest: Forest;
  private poles: THREE.InstancedMesh;
  private bulbs: THREE.InstancedMesh;
  private wires: THREE.LineSegments;
  private glow: THREE.Mesh;
  private posts: THREE.InstancedMesh;
  private boards: THREE.InstancedMesh;
  private flakes: THREE.Mesh;
  private spray: Spray;
  private gate: THREE.Mesh;
  private fallen = new Map<number, { t: number; side: number }>();
  private knocked = new Map<number, { t: number; dir: number }>();
  private flakeShift = new THREE.Vector3();
  private lastEye = new THREE.Vector3();
  private lampState: { lamp: Lamp; pos: THREE.Vector3; col: THREE.Color; level: number }[] = [];
  private readonly light: boolean; private readonly renderer: THREE.WebGLRenderer; private sky: THREE.Mesh;
  /** The autumn scenery is only built when that route is first opened. */
  steppe: Steppe | null = null; autumn = false;

  constructor(renderer: THREE.WebGLRenderer, light: boolean) {
    this.light = light; this.renderer = renderer;
    this.snow = new THREE.ShaderMaterial({
      uniforms: { ...lights, uNoise: { value: this.noise } },
      vertexShader: /* glsl */ `
        attribute vec4 aRoad; varying vec4 vRoad; varying vec3 vP, vN;
        void main(){ vRoad=aRoad; vec4 w=modelMatrix*vec4(position,1.); vP=w.xyz; vN=normal; gl_Position=projectionMatrix*viewMatrix*w; }`,
      fragmentShader: /* glsl */ `precision highp float; ${GLSL_LIGHT}
        uniform sampler2D uNoise; varying vec4 vRoad; varying vec3 vP, vN; // vRoad: offset, station, metres past the edge, canopy
        float bump(vec2 q, float road){
          float a = texture2D(uNoise,q*vec2(.043,.031)).g, b = texture2D(uNoise,q*vec2(.21,.17)).b;
          float lane = texture2D(uNoise,q*vec2(.62,.021)+.3).g;                      // long polished streaks along the road
          return mix(a*.34+b*.075, lane*.045+b*.018+a*.03, road);
        }
        void main(){
          float t = length(vP-uEye), road = 1.-smoothstep(-1.2,-.1,vRoad.z);
          vec2 q = vRoad.xy; float e = .035+t*.0035;
          float h0 = bump(q,road), hx = bump(q+vec2(e,0.),road), hz = bump(q+vec2(0.,e),road);
          float amp = 1.-smoothstep(45.,120.,t);
          vec3 n = normalize(vN+vec3(-(hx-h0),0.,(hz-h0))*(amp/e)*.8);
          float ad = abs(vRoad.x), rut = exp(-pow((ad-.8)/.34,2.));
          float patchy = texture2D(uNoise,q*vec2(.06,.017)).r, fine = texture2D(uNoise,q*vec2(.9,.12)).b;
          vec3 fresh = vec3(.86,.89,.93), packed = vec3(.60,.615,.63)*(.82+.36*patchy)*(.86+.28*fine);
          packed = mix(packed, vec3(.33,.34,.355), rut*smoothstep(.36,.66,patchy)*.75);
          vec3 alb = mix(fresh,packed,road);
          alb *= .9+.2*texture2D(uNoise,q*.9).a*(1.-smoothstep(10.,40.,t));
          float canopy = vRoad.w;
          vec3 v = normalize(uEye-vP);
          vec3 lamp = lampLight(vP,n,.22,canopy), head = headLight(vP,n,.12);
          vec3 c = alb*(AMBIENT*2.+lamp+head);
          // Ice polish in the ruts and glitter in the loose snow.
          for(int i=0;i<LAMPS;i++){ vec3 l=normalize(uLampPos[i]-vP); vec3 hh=normalize(l+v); float d2=dot(uLampPos[i]-vP,uLampPos[i]-vP);
            c += uLampCol[i]/(d2+3.)*(pow(max(0.,dot(n,hh)),70.)*road*(.16+.5*rut)*.8); }
          float g = texture2D(uNoise,q*3.7).a*texture2D(uNoise,q*2.9+.37+uEye.xz*.004).a;
          c += (lamp+head)*smoothstep(.62,.8,g)*1.6*(1.-road)*(1.-smoothstep(3.,22.,t));
          gl_FragColor = vec4(fogged(c,vP),1.);
        }`,
    });

    const sky = new THREE.Mesh(new THREE.SphereGeometry(420, 32, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, uniforms: lights,
      vertexShader: "varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.); gl_Position=p.xyww; }",
      fragmentShader: `precision highp float; ${GLSL_LIGHT} varying vec3 vD; void main(){ vec3 d=normalize(vD); gl_FragColor=vec4(haze(uEye,d,260.)*mix(1.,.72,smoothstep(0.,.5,d.y)),1.); }`,
    }));
    sky.frustumCulled = false; sky.renderOrder = -10; this.scene.add(sky); this.sky = sky;

    this.forest = new Forest(renderer, light);
    this.scene.add(this.forest.group);

    // --- lamp posts, bulbs and wires ---
    const pole = new THREE.CylinderGeometry(0.085, 0.13, LAMP_H + 0.7, 8); pole.translate(0, (LAMP_H + 0.7) / 2, 0);
    const arm = new THREE.CylinderGeometry(0.03, 0.035, 1.5, 6); arm.rotateZ(1.32); arm.translate(-0.7, LAMP_H + 0.12, 0);
    const shade = new THREE.CylinderGeometry(0.11, 0.24, 0.2, 10); shade.translate(-1.4, LAMP_H + 0.24, 0);
    const bar = new THREE.BoxGeometry(1.2, 0.07, 0.09); bar.translate(0, LAMP_H + 0.55, 0);
    const poleGeo = mergeGeometries([pole, arm, shade, bar].map(g => g.toNonIndexed()))!;
    this.poles = new THREE.InstancedMesh(poleGeo, this.solid("vec3(.21,.18,.155)*(.7+.6*texture2D(uNoise,vec2(vP.x+vP.z,vP.y*.13)*.8).b)", true), 12);
    const bulb = new THREE.SphereGeometry(0.1, 10, 8); bulb.scale(1.2, 0.7, 1.2); bulb.translate(-1.4, LAMP_H + 0.1, 0);
    this.bulbs = new THREE.InstancedMesh(bulb, new THREE.MeshBasicMaterial({ toneMapped: false }), 12);
    this.bulbs.setColorAt(0, new THREE.Color());
    this.wires = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(new Float32Array(12 * 2 * 10 * 2 * 3), 3)), new THREE.LineBasicMaterial({ color: 0x0b0d10, transparent: true, opacity: 0.7 }));
    this.scene.add(this.poles, this.bulbs, this.wires);

    // Halo and the thin horizontal streak of each lamp.
    const gq = new THREE.InstancedBufferGeometry(); const quad = new THREE.PlaneGeometry(2, 2);
    gq.index = quad.index; gq.setAttribute("position", quad.getAttribute("position"));
    const idx = new Float32Array(LAMPS * 2).map((_, i) => i); gq.setAttribute("aI", new THREE.InstancedBufferAttribute(idx, 1)); gq.instanceCount = LAMPS * 2;
    this.glow = new THREE.Mesh(gq, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, uniforms: { ...lights, uDepth: this.glowDepth },
      vertexShader: /* glsl */ `uniform highp sampler2D uDepth; attribute float aI; uniform vec3 uLampPos[${LAMPS}]; uniform vec3 uLampCol[${LAMPS}]; varying vec2 vQ; varying vec3 vC; varying float vK;
        void main(){ int i=int(mod(aI,${LAMPS}.)+.5); vK=step(${LAMPS}.-.5,aI); vQ=position.xy; vec4 v=viewMatrix*vec4(uLampPos[i],1.); float d=-v.z;
          vC=uLampCol[i]*.012*exp(-d*.011); vec4 p=projectionMatrix*v; vec2 c=p.xy/p.w*.5+.5; float z=p.z/p.w*.5+.5, seen=0.;
          for(int k=0;k<8;k++){ float a=float(k)*2.4, r=.0012+.0011*float(k); vec2 o=c+vec2(cos(a)*r,sin(a)*r*1.78); seen+=(o.x<0.||o.x>1.||o.y<0.||o.y>1.)?.125:step(z-.0009,textureLod(uDepth,o,0.).r)*.125; } vC*=seen;
          vec2 size = vK<.5 ? vec2(.055+.9/max(d,4.))*vec2(projectionMatrix[0][0]/projectionMatrix[1][1],1.) : vec2(.36*min(1.,24./max(d,8.)+.35),.0045);
          p.xy+=position.xy*size*p.w; if(d<1.) p=vec4(0.,0.,9.,1.); gl_Position=p; }`,
      fragmentShader: /* glsl */ `precision highp float; varying vec2 vQ; varying vec3 vC; varying float vK;
        void main(){ float r=length(vQ); float k = vK<.5 ? .9*pow(max(0.,1.-r),3.)+7.*exp(-r*r*190.) : exp(-vQ.y*vQ.y*7.)*(pow(max(0.,1.-abs(vQ.x)),5.)*.9+pow(max(0.,1.-abs(vQ.x)),1.6)*.08); gl_FragColor=vec4(vC*k,1.); }`,
    }));
    this.glow.frustumCulled = false; this.glow.renderOrder = 5; this.glowScene.add(this.glow);

    // --- roadside posts and corner boards ---
    const post = new THREE.BoxGeometry(0.1, 1.15, 0.05); post.translate(0, 0.5, 0);
    this.posts = new THREE.InstancedMesh(post, this.solid("mix(mix(vec3(.72),vec3(.03),step(.72,vQ.y)*step(vQ.y,.93)),vec3(1.,.36,.12),step(.76,vQ.y)*step(vQ.y,.89)*step(.02,abs(vQ.z)))", true, "vec3 l=normalize(uHeadPos-vP); float back=step(.76,vQ.y)*step(vQ.y,.89); c+=vec3(1.,.42,.12)*back*uHead*14./(dot(uHeadPos-vP,uHeadPos-vP)*.35+30.);"), 90);
    const board = new THREE.BoxGeometry(0.95, 0.62, 0.03); board.translate(0, 1.15, 0);
    const legs = [-0.3, 0.3].map(x => { const g = new THREE.BoxGeometry(0.05, 1.2, 0.05); g.translate(x, 0.45, -0.04); return g; });
    this.boards = new THREE.InstancedMesh(mergeGeometries([board, ...legs])!, this.solid("vQ.y<.83?vec3(.2):mix(vec3(.62,.03,.02),vec3(.85),step(.5,fract((vQ.x*vDir+abs(vQ.y-1.15))*2.1+uTime*0.)))", true, "c+=k*uHead*9./(dot(uHeadPos-vP,uHeadPos-vP)*.35+40.);"), 40);
    this.boards.geometry.setAttribute("aDir", new THREE.InstancedBufferAttribute(new Float32Array(40), 1));
    this.scene.add(this.posts, this.boards);

    const cloth = new THREE.BoxGeometry(13, 0.9, 0.06); cloth.translate(0, 5.2, 0);
    const p1 = new THREE.BoxGeometry(0.16, 5.8, 0.16); p1.translate(-6.4, 2.8, 0); const p2 = p1.clone(); p2.translate(12.8, 0, 0);
    this.gate = new THREE.Mesh(mergeGeometries([cloth, p1, p2])!, this.solid("vQ.y<4.7?vec3(.3):vec3(mix(.03,.85,mod(floor(vQ.x*2.2)+floor(vQ.y*2.2),2.)))", false));
    this.gate.visible = false; this.scene.add(this.gate);

    this.flakes = this.makeFlakes(light ? 3000 : 7000);
    this.spray = new Spray(light ? 180 : 420);
    this.scene.add(this.flakes, this.spray.mesh);
  }

  private solid(albedo: string, instanced: boolean, extra = "") {
    const dir = albedo.includes("vDir");
    return new THREE.ShaderMaterial({
      uniforms: { ...lights, uNoise: { value: this.noise } },
      vertexShader: `${dir ? "attribute float aDir; varying float vDir;" : ""} varying vec3 vP, vN, vQ; void main(){ ${dir ? "vDir=aDir;" : ""} vQ=position; mat4 m=modelMatrix${instanced ? "*instanceMatrix" : ""}; vec4 w=m*vec4(position,1.); vP=w.xyz; vN=normalize(mat3(m)*normal); gl_Position=projectionMatrix*viewMatrix*w; }`,
      fragmentShader: `precision highp float; ${GLSL_LIGHT} uniform sampler2D uNoise; ${dir ? "varying float vDir;" : ""} varying vec3 vP, vN, vQ; void main(){ vec3 n=normalize(vN); vec3 k=${albedo}; vec3 c=k*(AMBIENT*2.+lampLight(vP,n,.25,1.)+headLight(vP,n,.1)); ${extra} gl_FragColor=vec4(fogged(c,vP),1.); }`,
    });
  }

  reset(track: Track) {
    this.track = track;
    for (const t of this.tiles) { t.mesh.visible = false; this.free.push(t); }
    this.tiles = []; this.fallen.clear(); this.knocked.clear(); this.spray.clear();
    this.autumn = track.mode === "autumn"; this.sky.visible = this.forest.group.visible = this.flakes.visible = !this.autumn; if (this.steppe) this.steppe.group.visible = this.autumn;
    if (this.autumn) { if (!this.steppe) { this.steppe = new Steppe(this.renderer, this.light, this.noise); this.scene.add(this.steppe.group); } this.steppe.reset(track as Autumn); }
    else { lights.uDay.value = 0; lights.uFog.value = 0.0155; lights.uShadowOn.value = 0; lights.uSunCol.value.set(0, 0, 0); this.forest.reset(track); }
  }

  // --- terrain ---
  private fill(tile: Tile, at: number) {
    const T = this.track, nc = OFFS.length, nr = ROW + 1, geo = tile.mesh.geometry;
    const pos = geo.getAttribute("position") as THREE.BufferAttribute, nor = geo.getAttribute("normal") as THREE.BufferAttribute, road = geo.getAttribute("aRoad") as THREE.BufferAttribute;
    const s0 = at * ROW, x0 = T.x(s0), h0 = T.height(s0);
    // One extra ring of samples so normals match across tiles.
    const H = new Float32Array((nr + 2) * nc), O = new Float32Array((nr + 2) * nc), cx = new Float32Array(nr + 2);
    for (let j = -1; j <= nr; j++) {
      const s = s0 + j, c = T.x(s), el = T.edge(s, -1), er = T.edge(s, 1); cx[j + 1] = c;
      const base = T.height(s), tilt = T.tilt(s);
      for (let i = 0; i < nc; i++) {
        let o = OFFS[i]; const e = o < 0 ? el : er, a = Math.abs(o);
        o += Math.sign(o) * (e - 4.75) * step01(2.3, 4.4, a);
        const reach = Math.abs(o) <= 7 ? o : Math.sign(o) * (7 + 4 * Math.tanh((Math.abs(o) - 7) / 4));
        H[(j + 1) * nc + i] = base + reach * tilt + T.relief(s, o); O[(j + 1) * nc + i] = o;
      }
    }
    for (let j = 0; j < nr; j++) {
      const s = s0 + j, el = T.edge(s, -1), er = T.edge(s, 1), k = T.slope(s);
      for (let i = 0; i < nc; i++) {
        const v = j * nc + i, q = (j + 1) * nc + i, o = O[q], i0 = Math.max(0, i - 1), i1 = Math.min(nc - 1, i + 1);
        pos.setXYZ(v, cx[j + 1] + o - x0, H[q] - h0, -j);
        const dhdx = (H[(j + 1) * nc + i1] - H[(j + 1) * nc + i0]) / (O[(j + 1) * nc + i1] - O[(j + 1) * nc + i0]);
        const dhds = (H[q + nc] - H[q - nc]) / 2 - dhdx * k, l = Math.hypot(dhdx, dhds, 1);
        nor.setXYZ(v, -dhdx / l, 1 / l, dhds / l);
        const side = o < 0 ? -1 : 1, over = Math.abs(o) - (side < 0 ? el : er);
        const open = T.clearing(s, side);
        road.setXYZW(v, o, s0 % 1024 + j, over, 1 - 0.8 * step01(4 + open, 18 + open, over));
      }
    }
    pos.needsUpdate = nor.needsUpdate = road.needsUpdate = true;
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, -ROW / 2), 90);
    tile.at = at; tile.mesh.visible = true;
  }
  private newTile(): Tile {
    const nc = OFFS.length, nr = ROW + 1, geo = new THREE.BufferGeometry(), ix: number[] = [];
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(nc * nr * 3), 3));
    geo.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(nc * nr * 3), 3));
    geo.setAttribute("aRoad", new THREE.BufferAttribute(new Float32Array(nc * nr * 4), 4));
    for (let j = 0; j < nr - 1; j++) for (let i = 0; i < nc - 1; i++) { const a = j * nc + i, b = a + nc; ix.push(a, a + 1, b, b, a + 1, b + 1); }
    geo.setIndex(ix);
    const mesh = new THREE.Mesh(geo, this.snow); this.scene.add(mesh);
    return { mesh, at: 0 };
  }

  /** Streams tiles; `budget` limits how many are built in one frame. */
  private stream(s: number, budget: number) {
    const a = Math.floor((s - 44) / ROW), b = Math.floor((s + (this.light ? 165 : 230)) / ROW);
    this.tiles = this.tiles.filter(t => { if (t.at >= a && t.at <= b) return true; t.mesh.visible = false; this.free.push(t); return false; });
    for (let i = a; i <= b && budget > 0; i++) {
      if (this.tiles.some(t => t.at === i)) continue;
      const t = this.free.pop() ?? this.newTile(); this.fill(t, i); this.tiles.push(t); budget--;
    }
  }

  // --- lamps ---
  private lampPoint(l: Lamp, out: THREE.Vector3) {
    return out.set(l.x - this.ox - l.side * 1.4, this.track.ground(l.s, l.x - this.track.x(l.s)) - this.oh + LAMP_H + 0.02, -(l.s - this.os));
  }

  updateLamps(s: number, time: number) {
    const T = this.track, mid = T.lampIndex(s), m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
    this.lampState = [];
    const tips: (THREE.Vector3 | null)[] = [];
    for (let i = 0; i < 9; i++) {
      const id = mid - 2 + i;
      const lamp = id < 0 ? null : T.lamp(id);
      if (!lamp || lamp.hidden) { this.poles.setMatrixAt(i, m.makeScale(0, 0, 0)); this.bulbs.setMatrixAt(i, m); tips.push(null); continue; }
      const l = lamp, down = this.fallen.get(id), lean = down ? Math.min(1.45, 0.05 + 2.1 * (time - down.t) ** 2) : ((id * 37) % 11 - 5) * 0.004;
      p.set(l.x - this.ox, T.ground(l.s, l.x - T.x(l.s)) - this.oh - 0.3, -(l.s - this.os));
      e.set(down ? -lean * 0.8 : 0, l.side > 0 ? 0 : Math.PI, down ? -lean * 0.6 : lean);
      m.compose(p, q.setFromEuler(e), one); this.poles.setMatrixAt(i, m); this.bulbs.setMatrixAt(i, m);
      let level = l.on && !down ? l.power : 0;
      if (l.flicker && level) { const f = Math.sin(time * 31 + id) * Math.sin(time * 7.3 + id * 2) * Math.sin(time * 2.1); level *= f > 0.32 ? 0.15 : 1; }
      const col = l.warm ? WARM : COOL;
      this.bulbs.setColorAt(i, new THREE.Color(col.r, col.g, col.b).multiplyScalar(level ? 26 * level : 0.02));
      if (level) this.lampState.push({ lamp: l, pos: this.lampPoint(l, new THREE.Vector3()), col, level });
      tips.push(down ? null : new THREE.Vector3(p.x, p.y + LAMP_H + 0.6, p.z));
    }
    this.poles.count = this.bulbs.count = 9;
    this.poles.instanceMatrix.needsUpdate = this.bulbs.instanceMatrix.needsUpdate = true; this.bulbs.instanceColor!.needsUpdate = true;
    this.poles.frustumCulled = this.bulbs.frustumCulled = false;
    // Sagging wires between standing poles.
    const w = this.wires.geometry.getAttribute("position") as THREE.BufferAttribute; let n = 0;
    for (let i = 0; i + 1 < tips.length; i++) {
      const a = tips[i], b = tips[i + 1]; if (!a || !b) continue;
      for (const o of [-0.5, 0.5]) for (let k = 0; k < 10; k++) for (const t of [k / 10, (k + 1) / 10])
        w.setXYZ(n++, a.x + (b.x - a.x) * t + o, a.y + (b.y - a.y) * t - 4 * t * (1 - t) * 1.1, a.z + (b.z - a.z) * t);
    }
    this.wires.geometry.setDrawRange(0, n); w.needsUpdate = true; this.wires.frustumCulled = false;
    // The shader sees the lamps that matter: the nearest ones, mostly ahead.
    const rank = (q: Lamp) => { const d = q.s - s; return d < 0 ? -d * 2.4 : d; };
    const pick = [...this.lampState].sort((a, b) => rank(a.lamp) - rank(b.lamp)).slice(0, LAMPS);
    lights.uLampOn.value = !this.autumn || pick.length ? 1 : 0;
    for (let i = 0; i < LAMPS; i++) {
      const g = pick[i], v = lights.uLampCol.value[i];
      if (!g) { lights.uLampPos.value[i].set(0, -999, 0); v.set(0, 0, 0); continue; }
      lights.uLampPos.value[i].copy(g.pos);
      const ds = g.lamp.s - s, fade = step01(-92, -60, ds) * (1 - step01(215, 260, ds));
      v.set(g.col.r, g.col.g, g.col.b).multiplyScalar(52 * g.level * fade);
    }
  }
  /** Rough light level and colour at a point, for things lit on the CPU side. */
  sample(p: THREE.Vector3, out: THREE.Color) {
    out.setRGB(0.004, 0.005, 0.007); if (this.autumn) { const a = lights.uSkyTop.value, b = lights.uSkyLow.value, d = lights.uAfter.value; out.r += a.x * 0.5 + b.x * 0.62 + d.x * 0.16; out.g += a.y * 0.5 + b.y * 0.62 + d.y * 0.16; out.b += a.z * 0.5 + b.z * 0.62 + d.z * 0.16; }
    for (let i = 0; i < LAMPS; i++) {
      const c = lights.uLampCol.value[i], d2 = lights.uLampPos.value[i].distanceToSquared(p) + 3;
      out.r += c.x / d2; out.g += c.y / d2; out.b += c.z / d2;
    }
    return out;
  }

  // --- posts and boards ---
  private updateMarkers(car: Car, time: number) {
    const T = this.track, m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), e = new THREE.Euler();
    let a = 0, b = 0; const i0 = T.markerIndex(car.s - 40), dirs = this.boards.geometry.getAttribute("aDir") as THREE.InstancedBufferAttribute;
    for (let i = i0; i < i0 + 11; i++) for (const k of i >= 0 ? T.marker(i) : []) {
      const cx = T.x(k.s), dx = cx + k.off - car.x, ds = k.s - car.s;
      if (!this.knocked.has(k.id) && Math.abs(ds) < 3.2 && Math.abs(dx) < 3) {
        const cb = Math.cos(car.yaw), sb = Math.sin(car.yaw), lx = dx * cb - ds * sb, lz = dx * sb + ds * cb;
        if (Math.abs(lx) < 0.95 && Math.abs(lz) < 2.25) { this.knocked.set(k.id, { t: time, dir: Math.sign(car.u) || 1 }); car.jolt(0.12, Math.sign(lx)); car.events.push({ kind: "bank", force: 0.35, side: Math.sign(lx) }); }
      }
      const hit = this.knocked.get(k.id), fall = hit ? Math.min(1.5, (time - hit.t) * 9) * hit.dir : 0;
      p.set(cx + k.off - this.ox, T.ground(k.s, k.off) - this.oh - 0.1, -(k.s - this.os));
      e.set(-fall, -Math.atan(T.slope(k.s)), k.chevron ? 0 : ((k.id * 13) % 9 - 4) * 0.012); m.compose(p, q.setFromEuler(e), one);
      if (k.chevron) { if (b < 40) { this.boards.setMatrixAt(b, m); dirs.setX(b, -k.chevron); b++; } } else if (a < 90) this.posts.setMatrixAt(a++, m);
    }
    this.posts.count = a; this.boards.count = b; this.posts.frustumCulled = this.boards.frustumCulled = false;
    this.posts.instanceMatrix.needsUpdate = this.boards.instanceMatrix.needsUpdate = dirs.needsUpdate = true;
  }

  // --- falling snow ---
  private makeFlakes(n: number) {
    const g = new THREE.InstancedBufferGeometry(), quad = new THREE.PlaneGeometry(1, 1), a = new Float32Array(n * 4);
    for (let i = 0; i < n * 4; i++) a[i] = Math.random();
    g.index = quad.index; g.setAttribute("position", quad.getAttribute("position")); g.setAttribute("aSeed", new THREE.InstancedBufferAttribute(a, 4)); g.instanceCount = n;
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { ...lights, uShift: { value: new THREE.Vector3() }, uVel: { value: new THREE.Vector3() }, uBox: { value: new THREE.Vector3(34, 15, 44) }, uFwd: { value: new THREE.Vector3() }, uFall: { value: 1 } },
      vertexShader: /* glsl */ `attribute vec4 aSeed; uniform vec3 uShift, uVel, uBox, uFwd; uniform float uFall; varying vec2 vQ; varying vec3 vC; ${GLSL_LIGHT}
        void main(){ // Half of the flakes fill a smaller box, so there is always snow close to the glass.
          float near=step(fract(aSeed.w*7.31),.5); vec3 box=uBox*(1.-.5*near); vQ=position.xy*2.; vec3 r=mod(aSeed.xyz*box-uShift+vec3(sin(uTime*.8+aSeed.w*40.),0.,cos(uTime*.6+aSeed.w*50.))*.35,box)-.5*box; r+=uFwd*mix(13.,7.5,near); r.y+=mix(3.,1.4,near);
          vec3 p=uEye+r; float d=length(r); vec3 trail=uVel*(1./48.);
          vec4 a=viewMatrix*vec4(p-trail*.5,1.), b=viewMatrix*vec4(p+trail*.5,1.);
          float size=max(.009+.015*aSeed.w*aSeed.w,d*.0016)*(.9+.2*uFall); vec2 dir=b.xy-a.xy; float l=length(dir); dir = l>1e-5?dir/l:vec2(1.,0.);
          vec4 v=mix(a,b,position.x+.5); v.xy+=dir*position.x*size*2.+vec2(-dir.y,dir.x)*position.y*size*2.;
          float dim=size*2./(l+size*2.);
          vC=(lampLight(p,vec3(0.,1.,0.),1.,1.)+headLight(p,normalize(uHeadPos-p),0.)*.5+AMBIENT)*(.25+.75*dim)*exp(-d*.02)*smoothstep(1.6,3.2,d)*1.9;
          gl_Position = v.z>-1.2 ? vec4(0.,0.,9.,1.) : projectionMatrix*v; }`,
      fragmentShader: "precision highp float; varying vec2 vQ; varying vec3 vC; void main(){ float r=dot(vQ,vQ); if(r>1.) discard; gl_FragColor=vec4(vC*(1.-r),1.); }",
    }));
    m.frustumCulled = false; m.renderOrder = 6; return m;
  }

  /** One rendered frame. `eye` is in absolute world space (x, height, station). */
  update(car: Car, eye: THREE.Vector3, eyeS: number, dt: number, time: number, budget = 1) {
    const ox = Math.round(car.x / 16) * 16, os = Math.round(car.s / 32) * 32, oh = Math.round(this.track.height(car.s) / 8) * 8;
    const moved = new THREE.Vector3(ox - this.ox, oh - this.oh, -(os - this.os));
    this.ox = ox; this.os = os; this.oh = oh; this.lastEye.sub(moved); this.spray.shift(moved); this.steppe?.shiftOrigin(moved);
    if (!this.autumn) this.stream(car.s, budget);
    for (const t of this.tiles) t.mesh.position.set(this.track.x(t.at * ROW) - ox, this.track.height(t.at * ROW) - oh, -(t.at * ROW - os));
    if (!this.autumn) this.forest.update(car.s, ox, os, oh);
    this.updateLamps(car.s, time);
    this.updateMarkers(car, time);
    if (this.track.mode === "sprint") {
      const s = this.track.station(SPRINT_LENGTH);
      this.gate.visible = Math.abs(s - car.s) < 260;
      this.gate.position.set(this.track.x(s) - ox, this.track.height(s) - oh, -(s - os)); this.gate.rotation.y = -Math.atan(this.track.slope(s));
    } else this.gate.visible = false;

    const e = new THREE.Vector3(eye.x - ox, eye.y - oh, -(eyeS - os));
    lights.uEye.value.copy(e); lights.uTime.value = time % 1000;
    if (this.autumn) this.steppe!.update(car, e, ox, os, oh, dt, time, budget);
    const step = e.clone().sub(this.lastEye); if (step.length() > 6) step.set(0, 0, 0);
    this.lastEye.copy(e);
    const wind = new THREE.Vector3(-0.9 + 0.5 * Math.sin(time * 0.21), -1.15, 0.5), u = (this.flakes.material as THREE.ShaderMaterial).uniforms;
    this.flakeShift.add(step).addScaledVector(wind, -dt);
    const box = u.uBox.value as THREE.Vector3;
    this.flakeShift.set(this.flakeShift.x % box.x, this.flakeShift.y % box.y, this.flakeShift.z % box.z);
    u.uShift.value.copy(this.flakeShift);
    const vel = dt > 0 ? step.clone().divideScalar(-dt).add(wind) : wind; u.uVel.value.lerp(vel, 0.5);
    u.uFwd.value.set(Math.sin(car.yaw), 0, -Math.cos(car.yaw));
    this.spray.update(car, this, dt);
  }
  /** The sun's shadow map, drawn before the frame. */
  shade(car: Car) { if (this.autumn) this.steppe!.shade(this.renderer, this.scene, car, this.ox, this.os, this.oh); }
  /** 0 is a clear night, 1 a steady snowfall, 2 a blizzard. */
  setSnowfall(v: number) { const g = this.flakes.geometry as THREE.InstancedBufferGeometry; g.instanceCount = Math.round(g.getAttribute("aSeed").count * Math.min(1, v * 0.5)); (this.flakes.material as THREE.ShaderMaterial).uniforms.uFall.value = v; }
  poleDown(id: number, time: number, side: number) { this.fallen.set(id, { t: time, side }); }
}

/** Snow thrown up by the tyres and the bank, simulated on the CPU, drawn as soft streaks. */
class Spray {
  readonly mesh: THREE.Mesh;
  private p: Float32Array; private v: Float32Array; private life: Float32Array; private head = 0; private debt = 0;
  private aPos: THREE.InstancedBufferAttribute; private aVel: THREE.InstancedBufferAttribute;
  private readonly n: number; private tone = { value: new THREE.Vector3(1, 1, 1) };
  constructor(n: number) {
    this.n = n;
    this.p = new Float32Array(n * 3); this.v = new Float32Array(n * 3); this.life = new Float32Array(n);
    const g = new THREE.InstancedBufferGeometry(), quad = new THREE.PlaneGeometry(1, 1);
    g.index = quad.index; g.setAttribute("position", quad.getAttribute("position")); g.instanceCount = n;
    this.aPos = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.aVel = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute("aPos", this.aPos); g.setAttribute("aVel", this.aVel);
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { ...lights, uTone: this.tone },
      vertexShader: /* glsl */ `attribute vec4 aPos, aVel; uniform vec3 uTone; varying vec2 vQ; varying vec4 vC; ${GLSL_LIGHT}
        void main(){ vQ=position.xy*2.; vec3 p=aPos.xyz; vec4 a=viewMatrix*vec4(p,1.), b=viewMatrix*vec4(p-aVel.xyz*.018,1.); float size=aVel.w; vec2 dir=b.xy-a.xy; float l=length(dir); dir=l>1e-5?dir/l:vec2(1.,0.);
          vec4 v=mix(a,b,position.x+.5); v.xy+=dir*position.x*size*2.+vec2(-dir.y,dir.x)*position.y*size*2.; float d=-a.z;
          vC=vec4((lampLight(p,vec3(0.,1.,0.),1.,1.)+headLight(p,normalize(uHeadPos-p),.2)*.35+AMBIENT*3.)*.95*uTone, aPos.w*smoothstep(.75,1.6,d)*size*2.2/(l*.4+size*2.));
          gl_Position = aPos.w<=0.||v.z>-.5 ? vec4(0.,0.,9.,1.) : projectionMatrix*v; }`,
      fragmentShader: "precision highp float; varying vec2 vQ; varying vec4 vC; void main(){ float r=dot(vQ,vQ); if(r>1.) discard; gl_FragColor=vec4(vC.rgb,min(1.,vC.a)*pow(1.-r,1.4)); }",
    }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 7;
  }
  clear() { this.life.fill(0); }
  shift(d: THREE.Vector3) { if (d.lengthSq()) for (let i = 0; i < this.n; i++) { this.p[i * 3] -= d.x; this.p[i * 3 + 1] -= d.y; this.p[i * 3 + 2] -= d.z; } }
  update(car: Car, world: World, dt: number) {
    const fx = Math.sin(car.yaw), fz = -Math.cos(car.yaw), rx = Math.cos(car.yaw), rz = Math.sin(car.yaw);
    const T = world.track, floor = T.ground(car.s, car.x - T.x(car.s)) - world.oh;
    // Snow, or dust and mud, or water from a puddle.
    if (world.autumn) { const a = T as Autumn, wet = Math.max(...car.wheels.map(w => a.puddle(car.s + w.z, car.x - T.x(car.s) + w.x))); this.tone.value.lerp(new THREE.Vector3(...(wet > 0.4 ? [0.5, 0.47, 0.42] : [0.33, 0.25, 0.16])), 0.2); } else this.tone.value.set(1, 1, 1);
    for (const w of car.wheels) {
      const deep = w.deep * step01(2, 11, car.speed), power = clamp(w.skid * (world.autumn ? 0.75 * Math.min(1, w.deep * 3) : 0.75) + deep * 0.9, 0, 1.4) * (w.z > 0 ? 1.15 : 0.8);
      this.debt += power * dt * (this.n * 1.25);
      while (this.debt > 1) {
        this.debt--;
        const i = this.head; this.head = (this.head + 1) % this.n;
        const j = i * 3, r = Math.random, out = Math.sign(car.v) || Math.sign(w.x), jx = w.x * 1.4 + (r() - 0.5) * 0.4, jz = w.z + 0.3 + (r() - 0.5) * 0.9;
        this.p[j] = car.x - world.ox + rx * jx + fx * jz; this.p[j + 1] = floor + 0.2 + r() * 0.7; this.p[j + 2] = -(car.s - world.os) + rz * jx + fz * jz;
        const throwOut = (0.6 + r() * 1.6) * (1 + Math.abs(car.v) * 0.55) * (r() < 0.75 ? out : -out), carry = car.u * (0.68 + 0.36 * r()), drift = car.v * 0.85;
        this.v[j] = fx * carry + rx * (drift + throwOut + deep * w.x * 3 * r()); this.v[j + 1] = 2.4 + r() * (4.2 + 4.2 * power); this.v[j + 2] = fz * carry + rz * (drift + throwOut + deep * w.x * 3 * r());
        this.life[i] = 0.9 + r() * 0.9; this.aVel.setW(i, 0.014 + r() ** 3 * 0.085);
      }
    }
    const drag = Math.exp(-dt * 0.8);
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) { this.aPos.setW(i, 0); continue; }
      const j = i * 3; this.life[i] -= dt;
      this.v[j] *= drag; this.v[j + 1] = this.v[j + 1] * drag - 6.4 * dt; this.v[j + 2] *= drag;
      for (let k = 0; k < 3; k++) this.p[j + k] += this.v[j + k] * dt;
      if (this.p[j + 1] < floor - 0.4) this.life[i] = 0;
      this.aPos.setXYZW(i, this.p[j], this.p[j + 1], this.p[j + 2], clamp(this.life[i] * 2.2, 0, 0.85));
      const cvx = fx * car.u + rx * car.v, cvz = fz * car.u + rz * car.v;
      this.aVel.setXYZ(i, this.v[j] - cvx, this.v[j + 1], this.v[j + 2] - cvz);
    }
    this.aPos.needsUpdate = this.aVel.needsUpdate = true;
  }
}
