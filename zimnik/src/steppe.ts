// Scenery of the autumn road: fields to the horizon, a low sun with real shadows, poplars,
// a mining village, spoil tips, bus stops and the ferry over the river.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { GLSL_LIGHT, blank, lights } from "./light.ts";
import { Forest, rng } from "./trees.ts";
import { autumnKit } from "./autumn-trees.ts";
import { DECK, GOAL, POLE_STEP, SHORE, STOPS, SUNFLOWERS, VILLAGE, WATER, poleAt, type Autumn } from "./autumn.ts";
import { clamp, hash, lerp, step01, type Tree } from "./track.ts";
import type { Car } from "./physics.ts";

const HALF = [0, 0.3, 0.55, 0.8, 1.05, 1.35, 1.8, 2.3, 2.9, 3.4, 3.8, 4.1, 4.4, 4.75, 5.1, 5.6, 6.3, 7.1, 7.9, 9, 10.5, 13, 17, 23, 32, 46, 66, 95, 140, 210, 320, 480, 720, 1200, 2400];
const FAR = [0, 2.2, 3.8, 4.3, 5.2, 7.6, 11, 18, 32, 56, 95, 150, 230, 340, 500, 740, 1100, 1700, 2800];
const both = (h: number[]) => [...h.slice(1).map(v => -v).reverse(), ...h];
interface Grid { offs: number[]; step: number; rows: number }
const NEAR_GRID: Grid = { offs: both(HALF), step: 1, rows: 32 }, FAR_GRID: Grid = { offs: both(FAR), step: 10, rows: 16 };
interface Patch { mesh: THREE.Mesh; at: number }

// Hour by hour along the route: elevation in degrees, sun, zenith, horizon, afterglow, light from the ground.
const HOURS: { p: number; e: number; c: number[][] }[] = [
  { p: 0, e: 11, c: [[2.9, 2.0, 1.12], [0.17, 0.225, 0.32], [0.42, 0.385, 0.34], [0.55, 0.34, 0.18], [0.075, 0.058, 0.038]] },
  { p: 0.42, e: 7, c: [[2.9, 1.72, 0.8], [0.15, 0.195, 0.285], [0.42, 0.34, 0.27], [0.8, 0.41, 0.18], [0.07, 0.05, 0.03]] },
  { p: 0.72, e: 3, c: [[2.5, 1.12, 0.4], [0.11, 0.14, 0.225], [0.33, 0.235, 0.185], [1.05, 0.42, 0.15], [0.05, 0.034, 0.022]] },
  { p: 0.88, e: 0.4, c: [[0.9, 0.3, 0.09], [0.06, 0.08, 0.108], [0.165, 0.125, 0.105], [0.7, 0.265, 0.09], [0.034, 0.026, 0.02]] },
  { p: 1, e: -3, c: [[0, 0, 0], [0.021, 0.031, 0.047], [0.05, 0.048, 0.052], [0.19, 0.076, 0.032], [0.012, 0.011, 0.01]] },
];
const AZIMUTH = [-0.52, -0.85];

/** Collects painted boxes, tubes and so on into one mesh; colour in rgb, glow after dark in a. */
class Bits {
  private list: THREE.BufferGeometry[] = [];
  add(g: THREE.BufferGeometry, color: number, glow = 0, m?: THREE.Matrix4) {
    let q = g.index ? g.toNonIndexed() : g; if (m) q = q.applyMatrix4(m); for (const k of Object.keys(q.attributes)) if (k !== "position" && k !== "normal") q.deleteAttribute(k);
    const c = new THREE.Color(color), n = q.getAttribute("position").count, a = new Float32Array(n * 4); for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b, glow], i * 4);
    q.setAttribute("aCol", new THREE.BufferAttribute(a, 4)); this.list.push(q); return this;
  }
  box(w: number, h: number, d: number, x: number, y: number, z: number, color: number, glow = 0, ry = 0, rx = 0, rz = 0) { return this.add(new THREE.BoxGeometry(w, h, d), color, glow, new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z)); }
  rod(a: THREE.Vector3, b: THREE.Vector3, r: number, color: number, sides = 5) { const d = b.clone().sub(a), l = d.length(); return this.add(new THREE.CylinderGeometry(r, r, l, sides, 1, true), color, 0, new THREE.Matrix4().compose(a.clone().lerp(b, 0.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()), new THREE.Vector3(1, 1, 1))); }
  roof(w: number, h: number, d: number, x: number, y: number, z: number, color: number) {
    const s = new THREE.Shape([new THREE.Vector2(-w / 2, 0), new THREE.Vector2(w / 2, 0), new THREE.Vector2(0, h)]), g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false }); g.translate(x, y, z - d / 2); return this.add(g, color);
  }
  place(from: Bits, m: THREE.Matrix4) { for (const g of from.list) this.list.push(g.clone().applyMatrix4(m)); return this; }
  geometry() { return mergeGeometries(this.list)!; }
}

const PROP_VS = "attribute vec4 aCol; varying vec4 vCol; varying vec3 vP, vN, vO; void main(){ vCol=aCol; vO=position; vec4 w=modelMatrix*vec4(position,1.); vP=w.xyz; vN=normalize(mat3(modelMatrix)*normal); gl_Position=projectionMatrix*viewMatrix*w; }";

export class Steppe {
  readonly group = new THREE.Group();
  private readonly fixed = new THREE.Group();      // everything placed once, in absolute metres
  private track!: Autumn;
  private near: Patch[] = []; private far: Patch[] = []; private spareNear: Patch[] = []; private spareFar: Patch[] = [];
  private ground: THREE.ShaderMaterial; private distantGround: THREE.ShaderMaterial; private cut = { value: new THREE.Vector2() };
  readonly forest: Forest;
  private tufts: THREE.InstancedMesh; private tuftCells = new Map<number, Float32Array>(); private tuftKey = "";
  private leaves: THREE.Mesh; private shift = new THREE.Vector3(); private last = new THREE.Vector3();
  private poles: THREE.InstancedMesh; private wires: THREE.LineSegments; private poleKey = "";
  private crows: THREE.InstancedMesh;
  private shadowRt: THREE.WebGLRenderTarget; private sunCam = new THREE.OrthographicCamera(); private readonly reach: number;
  private cells = new Map<number, Tree[]>(); private built = false; private skip = 0; private shadowKey = "";
  private readonly light: boolean; private readonly noise: THREE.Texture;

  constructor(renderer: THREE.WebGLRenderer, light: boolean, noise: THREE.Texture) {
    this.light = light; this.noise = noise; this.reach = light ? 46 : 62;
    this.ground = this.groundMaterial(false); this.distantGround = this.groundMaterial(true); this.distantGround.polygonOffset = true; this.distantGround.polygonOffsetFactor = 3; this.distantGround.polygonOffsetUnits = 24;
    this.forest = new Forest(renderer, light, autumnKit(light));
    this.group.add(this.forest.group, this.fixed, this.sky());
    this.tufts = this.makeTufts(); this.leaves = this.makeLeaves(light ? 120 : 260);
    const pole = new Bits().add(new THREE.CylinderGeometry(0.1, 0.15, 9.2, 7).translate(0, 4.1, 0), 0x6e6255).box(1.7, 0.1, 0.11, 0, 8.2, 0, 0x5c5146);
    for (const x of [-0.75, 0, 0.75]) pole.add(new THREE.CylinderGeometry(0.035, 0.05, 0.16, 6).translate(x, 8.33, 0), 0xc9cfc8);
    this.poles = new THREE.InstancedMesh(pole.geometry(), this.solid(true), 30); this.poles.frustumCulled = false; this.poles.layers.enable(2);
    this.wires = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(new Float32Array(30 * 3 * 8 * 2 * 3), 3)), this.wireMaterial()); this.wires.frustumCulled = false;
    this.crows = this.makeCrows();
    this.group.add(this.tufts, this.leaves, this.poles, this.wires, this.crows);
    const size = light ? 768 : 2048; this.shadowRt = new THREE.WebGLRenderTarget(size, size, { depthTexture: new THREE.DepthTexture(size, size, THREE.UnsignedIntType), minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.sunCam.layers.set(2); this.sunCam.matrixAutoUpdate = false;
  }

  // --- materials ---
  private groundMaterial(far: boolean) {
    return new THREE.ShaderMaterial({
      uniforms: { ...lights, uNoise: { value: this.noise }, uCut: this.cut },
      vertexShader: "attribute vec4 aRoad, aZone; attribute float aWear; varying vec4 vRoad, vZone; varying vec3 vP, vN; varying float vWear; void main(){ vRoad=aRoad; vZone=aZone; vWear=aWear; vec4 w=modelMatrix*vec4(position,1.); vP=w.xyz; vN=normal; gl_Position=projectionMatrix*viewMatrix*w; }",
      fragmentShader: /* glsl */ `precision highp float; ${GLSL_LIGHT}
        uniform sampler2D uNoise; uniform vec2 uCut; varying vec4 vRoad, vZone; varying vec3 vP, vN; varying float vWear;
        // vRoad: offset, station, metres past the edge, standing water. vZone: dirt, ploughed, stubble, fallen leaves.
        vec4 tx(vec2 p){ return texture2D(uNoise,p); }
        void main(){
          ${far ? "if(vP.z>uCut.x&&vP.z<uCut.y) discard;" : ""}
          vec3 ray=vP-uEye; float t=length(ray); vec3 v=-ray/t; vec2 q=vRoad.xy; float off=q.x, ad=abs(off), over=vRoad.z, dirt=vZone.x, close=1.-smoothstep(18.,70.,t);
          vec4 a=tx(q*vec2(.043,.031)), b=tx(q*vec2(.27,.21)), f=tx(q*1.7), big=tx(q*vec2(.0061,.0047)+.4);
          float ragged=over+(b.g-.5)*.5+(f.b-.5)*.16*close; float road=1.-smoothstep(-.07,.05,ragged), verge=1.-smoothstep(.5,1.7,over+(a.b-.5)*1.4);
          // --- fields ---
          vec3 straw=mix(vec3(.345,.255,.12),vec3(.235,.18,.08),smoothstep(.35,.65,a.r)); straw=mix(straw,vec3(.155,.165,.062),smoothstep(.52,.72,big.g)*.65); straw*=.68+.64*b.b; straw*=mix(1.,.7+.6*f.b,close);
          float row=.5+.5*sin(off*8.4+(a.g-.5)*3.); vec3 soil=vec3(.088,.063,.043)*(.7+.6*b.b)*(.72+.5*row*close+.12*(1.-close)), stub=mix(vec3(.43,.325,.165),vec3(.24,.175,.095),(.25+.5*smoothstep(.2,.8,row))*close+.35*(1.-close))*(.78+.44*b.g);
          float inField=smoothstep(7.2,9.6,ad+(a.b-.5)*2.); vec3 land=mix(straw,soil,vZone.y*inField); land=mix(land,stub,vZone.z*inField);
          vec3 gravel=mix(vec3(.25,.215,.165),vec3(.165,.135,.10),b.b)*(.75+.5*f.a); land=mix(land,gravel,verge*(1.-dirt*.6)*(.55+.45*smoothstep(.4,.6,b.g)));
          // --- asphalt ---
          float lane=exp(-pow((ad-1.75-.72*sign(fract(q.y*.0001)-.5))/.55,2.))*.5; vec3 tar=vec3(.118,.113,.107)*(.72+.56*a.r)*(.86+.28*b.b); tar*=1.+.22*lane; tar+=(f.a-.5)*.055*close;
          vec2 pc=vec2(floor(off/1.9+.5),floor(q.y/7.3)); float patchy=tx(pc*vec2(.137,.211)+.13).a; tar*=mix(1.,.56,step(.74-.1*vWear,patchy)*vWear);
          float cr=abs(tx(q*vec2(.11,.07)+(b.rg-.5)*.05).g-.5), cr2=abs(tx(q*vec2(.31,.045)+.6).r-.5); float crack=(1.-smoothstep(.0,.012,cr))+(1.-smoothstep(0.,.010,cr2))*.8; tar*=1.-.6*min(1.,crack)*vWear*close;
          float worn=smoothstep(.30,.62,b.g*.6+f.b*.4+.18*(1.-vWear)); float dash=(1.-smoothstep(.05,.075,ad))*step(fract(q.y/12.),.42), rim=(1.-smoothstep(.04,.065,abs(over+.42))); tar=mix(tar,vec3(.50,.49,.45),clamp(dash+rim*.7,0.,1.)*worn*.8);
          // --- dirt track ---
          float rut=exp(-pow((ad-.85)/.42,2.)), ridge=exp(-pow(off/.34,2.)); vec3 mud=mix(vec3(.265,.19,.118),vec3(.165,.115,.07),smoothstep(.35,.7,a.b*.6+rut*.4))*(.76+.48*b.b)*(.85+.3*f.a); mud=mix(mud,straw*.9,ridge*smoothstep(.42,.6,b.g)*.8);
          vec3 alb=mix(land,mix(tar,mud,dirt),road); float glossy=mix(.0,mix(.30,.16+.3*rut,dirt),road);
          // --- leaves: single ones close by, a scatter of colour farther off ---
          float heap=vZone.w*clamp(.22+smoothstep(-1.7,.5,over)*1.1-smoothstep(4.,22.,over)*.55,0.,1.)*(.35+1.3*a.g);
          vec2 lg=q*7.5+(b.rg-.5)*2., li=floor(lg), lf=fract(lg)-.5; vec4 lr=tx((li+.5)/64.+.21); vec2 lo=(vec2(lr.a,tx((li+.5)/64.+.57).a)-.5)*.5; float an=lr.a*37.; vec2 ld=mat2(cos(an),-sin(an),sin(an),cos(an))*(lf-lo); float leaf=(1.-smoothstep(.16,.2,length(ld*vec2(1.,1.9))))*step(1.-heap*.95,tx((li+.5)/64.+.83).a*.9+.08);
          vec3 lc=mix(vec3(.62,.36,.07),vec3(.36,.15,.045),lr.a); lc=mix(lc,vec3(.70,.52,.13),step(.62,tx((li+.5)/64.+.33).a)); float nearLeaf=1.-smoothstep(9.,26.,t); alb=mix(alb,lc,max(leaf*nearLeaf,heap*.33*(1.-nearLeaf)));
          // --- relief and light ---
          vec3 n=normalize(vN); float amp=close*mix(.55,.20,road*(1.-dirt)); vec2 e=vec2(.03,0.); float h0=tx(q*vec2(.6,.5)).b+f.a*.25, hx=tx((q+e.xy)*vec2(.6,.5)).b+tx((q+e.xy)*1.7).a*.25, hz=tx((q+e.yx)*vec2(.6,.5)).b+tx((q+e.yx)*1.7).a*.25; n=normalize(n+vec3(-(hx-h0),0.,(hz-h0))*amp*1.5);
          float wet=smoothstep(.32,.74,vRoad.w+(b.g-.5)*.42)*road; alb*=1.-.45*smoothstep(.05,.4,vRoad.w)*road;
          vec3 day=lampLight(vP,n,.12,1.), head=headLight(vP,n,.05), c=alb*(AMBIENT*2.+day+head);
          // Low light skims off tar and mud; puddles hold the sky.
          vec3 wn=normalize(mix(n,vec3((tx(q*.21+uTime*.013).g-.5)*.03,1.,(tx(q*.21-uTime*.011).r-.5)*.03),wet)); float nv=max(.0,dot(wn,v)), fr=.02+.98*pow(1.-nv,5.); vec3 r=reflect(-v,wn); r.y=abs(r.y);
          vec3 sky=skyCol(r)*uDay; float vis=uSunCol.x>.01?sunHere(vP):0.; float tall=smoothstep(.0,.10,r.y); sky*=mix(.35,1.,tall);
          vec3 hv=normalize(uSun+v); float nh=max(0.,dot(wn,hv)); vec3 glint=uSunCol*vis*uDay*(pow(nh,mix(38.,900.,wet))*mix(.10,9.,wet));
          c=mix(c+(sky*fr*glossy+glint*glossy*fr*4.),alb*.45*(day+head)+sky*(fr*.62+.03)+glint*fr,wet);
          if(uLampOn>.5) for(int i=0;i<LAMPS;i++){ vec3 lv=uLampPos[i]-vP; float d2=dot(lv,lv); vec3 hh=normalize(lv/sqrt(d2)+v); c+=uLampCol[i]/(d2+3.)*pow(max(0.,dot(wn,hh)),mix(40.,300.,wet))*road*mix(.10,2.5,wet)*fr*6.; }
          gl_FragColor=vec4(fogged(c,vP),1.);
        }`,
    });
  }
  private solid(instanced: boolean) {
    return new THREE.ShaderMaterial({ uniforms: { ...lights, uNoise: { value: this.noise } }, side: THREE.DoubleSide,
      vertexShader: instanced ? PROP_VS.replaceAll("modelMatrix", "(modelMatrix*instanceMatrix)") : PROP_VS,
      fragmentShader: `precision highp float; ${GLSL_LIGHT} uniform sampler2D uNoise; varying vec4 vCol; varying vec3 vP, vN, vO;
        void main(){ if(uCast>.5){ gl_FragColor=vec4(1.); return; } vec3 n=normalize(vN); if(dot(n,uEye-vP)<0.) n=-n; vec3 an=abs(n); vec2 q=an.y>.6?vO.xz:(an.x>an.z?vO.zy:vO.xy); float w=texture2D(uNoise,q*.11).g, s=texture2D(uNoise,q*vec2(.9,.23)).b, g=texture2D(uNoise,q*2.1).a;
          vec3 k=vCol.rgb*(.62+.5*w+.26*s+(g-.5)*.18); vec3 c=k*(AMBIENT*2.+lampLight(vP,n,.1,1.)+headLight(vP,n,.05)); c+=vec3(1.,.60,.24)*vCol.a*(1.15-.75*min(1.,uSunCol.x*.4)); gl_FragColor=vec4(fogged(c,vP),1.); }` });
  }
  private wireMaterial() { return new THREE.ShaderMaterial({ uniforms: lights, transparent: true, depthWrite: false, vertexShader: "varying vec3 vP; void main(){ vec4 w=modelMatrix*vec4(position,1.); vP=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }", fragmentShader: `precision highp float; ${GLSL_LIGHT} varying vec3 vP; void main(){ float t=length(vP-uEye); gl_FragColor=vec4(fogged(vec3(.03)*uDay,vP),.75/(1.+t*.007)); }` }); }

  private sky() {
    const m = new THREE.Mesh(new THREE.SphereGeometry(420, 40, 24), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: { ...lights, uNoise: { value: this.noise } },
      vertexShader: "varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.); gl_Position=p.xyww; }",
      fragmentShader: /* glsl */ `precision highp float; ${GLSL_LIGHT} uniform sampler2D uNoise; varying vec3 vD;
        float cloud(vec2 p){ return texture2D(uNoise,p).r*.52+texture2D(uNoise,p*2.3+.31).g*.3+texture2D(uNoise,p*6.1+.7).b*.18; }
        void main(){ vec3 d=normalize(vD); vec3 low=vec3(d.x,max(0.,d.y),d.z); vec3 c=skyCol(low); float m=max(0.,dot(normalize(low),uSun)), y=max(d.y,0.);
          vec2 p=low.xz/(y+.16)*vec2(.05,.105)+uTime*.0004; float k=cloud(p), thick=smoothstep(.43,.60,k)*smoothstep(.015,.16,y), k2=cloud(p+normalize(uSun.xz)*.012);
          float edge=clamp((k-k2)*9.+.35,0.,1.); vec3 shade=uSkyTop*.62+uSkyLow*.34, lit=uSkyLow*.75+uAfter*(.45+1.1*pow(m,3.));
          c=mix(c,mix(shade,lit,edge*(.55+.45*pow(m,.6))),thick*.92);
          float disc=smoothstep(.99982,.99993,dot(d,uSun)); c+=uSunCol*disc*(1.-thick*.8)*4.5*smoothstep(-.004,.006,d.y);
          vec2 st=d.xz/(d.y+.3)*3.; float star=step(.985,texture2D(uNoise,floor(st*90.)/90.*.77).a)*smoothstep(.12,.5,y); c+=vec3(.5,.55,.65)*star*smoothstep(.11,.05,uSkyTop.x)*(1.-thick)*.5;
          gl_FragColor=vec4(c+haze(uEye,d,60.)*(1.-uDay),1.); }` }));
    m.frustumCulled = false; m.renderOrder = -10; return m;
  }

  // --- small growth beside the road ---
  private makeTufts() {
    const c = document.createElement("canvas"); c.width = 1024; c.height = 256; const g = c.getContext("2d")!, r = rng(808); g.lineCap = "round";
    const blade = (x: number, len: number, lean: number, col: string, w: number, base = 256) => { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.moveTo(x, base); g.quadraticCurveTo(x + lean * 0.35, base - len * 0.65, x + lean, base - len); g.stroke(); };
    const dry = ["#8f7c54", "#7d6844", "#a08c62", "#6b5836", "#65633c", "#ab996e"], pick = (a: string[]) => a[Math.floor(r() * a.length)];
    for (let i = 0; i < 150; i++) blade(20 + r() * 216, 60 + r() * 150, (r() - 0.5) * 90, pick(dry), 1.6 + r() * 1.6);
    for (let i = 0; i < 90; i++) blade(276 + r() * 216, 50 + r() * 90, (r() - 0.5) * 70, pick(dry), 1.6 + r() * 1.4); // weeds with seed heads
    for (let i = 0; i < 13; i++) { const x = 300 + r() * 170, l = 140 + r() * 100, k = (r() - 0.5) * 50; blade(x, l, k, "#5e4a30", 3); for (let j = 0; j < 26; j++) { g.fillStyle = pick(["#544636", "#6b5a44", "#40362c"]); g.beginPath(); g.ellipse(x + k * (0.7 + 0.3 * r()) + (r() - 0.5) * 30, 256 - l + r() * 60, 3 + r() * 4, 2 + r() * 3, r() * 3, 0, 7); g.fill(); } }
    for (const x of [600, 690]) { const top = x === 600 ? 40 : 70; g.strokeStyle = "#4b3a26"; g.lineWidth = 7; g.beginPath(); g.moveTo(x, 256); g.quadraticCurveTo(x + 4, 120, x, top); g.quadraticCurveTo(x + 8, top - 24, x + 28, top - 12); g.stroke(); g.fillStyle = "#2f241a"; g.beginPath(); g.ellipse(x + 30, top + 4, 25, 17, 0.9, 0, 7); g.fill(); for (let i = 0; i < 7; i++) { const y = 100 + i * 20; g.fillStyle = pick(["#5a4630", "#6a5236", "#3f3122"]); g.beginPath(); g.ellipse(x + (i % 2 ? 20 : -20), y + 12, 22, 7, i % 2 ? 1 : -1, 0, 7); g.fill(); } } // dead sunflowers
    for (let i = 0; i < 60; i++) { const x = 800 + r() * 190, l = 130 + r() * 110, k = (r() - 0.5) * 60; blade(x, l, k, pick(["#a98f5a", "#8f7748", "#c0a870"]), 2.4); if (i % 3 === 0) { g.fillStyle = "#7d6246"; g.beginPath(); g.ellipse(x + k, 256 - l, 6, 20, k * 0.01, 0, 7); g.fill(); } } // reeds
    const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.minFilter = THREE.LinearMipmapLinearFilter;
    const quads = [0, 1].map(k => new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0).rotateY(k * 1.57 + 0.4)), geo = mergeGeometries(quads)!, cap = this.light ? 620 : 1700;
    geo.setAttribute("aInfo", new THREE.InstancedBufferAttribute(new Float32Array(cap * 2), 2).setUsage(THREE.DynamicDrawUsage));
    const m = new THREE.InstancedMesh(geo, new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { ...lights, uMap: { value: map } },
      vertexShader: "attribute vec2 aInfo; varying vec2 vUv; varying vec3 vP; varying float vT, vH; uniform float uTime; void main(){ vUv=vec2((uv.x*.98+.01+aInfo.x)*.25,uv.y); vT=aInfo.y; vH=uv.y; vec4 w=modelMatrix*instanceMatrix*vec4(position,1.); float g=uv.y*uv.y; w.x+=g*(.05*sin(uTime*1.7+w.x*.4+w.z*.3)+.025*sin(uTime*5.1+aInfo.y*40.)); vP=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }",
      fragmentShader: `precision highp float; ${GLSL_LIGHT} uniform sampler2D uMap; varying vec2 vUv; varying vec3 vP; varying float vT, vH; void main(){ vec4 t=texture2D(uMap,vUv); if(t.a<.42) discard; vec3 k=t.rgb/t.a*(.75+.5*vT)*mix(.42,1.,vH); vec3 v=normalize(uEye-vP); vec3 e=AMBIENT*2.+lampLight(vP,vec3(0.,1.,0.),.8,mix(.5,1.,vH))+headLight(vP,normalize(uHeadPos-vP),.3)*.6; e+=uDay*uSunCol*pow(max(0.,dot(-v,uSun)),3.)*.22*vH*sunHere(vP); gl_FragColor=vec4(fogged(k*e,vP),1.); }` }), cap);
    m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); return m;
  }
  /** x, height, station, scale, wide, turn, cell, tint for every tuft in a four-metre slice. */
  private tuftCell(c: number) {
    let list = this.tuftCells.get(c); if (list) return list; const T = this.track, out: number[] = [];
    if (c * 4 > SHORE - 14 || c < -6) { list = new Float32Array(); this.tuftCells.set(c, list); return list; }
    const village = c * 4 > VILLAGE[0] && c * 4 < VILLAGE[1], n = this.light ? 9 : 18;
    for (const side of [-1, 1]) for (let j = 0; j < n; j++) {
      const id = c * 64 + j + (side > 0 ? 32 : 0), a = hash(11, id, 1), b = hash(11, id, 2), k = hash(11, id, 3), s = c * 4 + a * 4, sun = SUNFLOWERS.some(q => q[2] === side && s > q[0] && s < q[1]);
      let off: number, cell: number, h: number;
      if (sun && j % 3) { off = 8.4 + Math.floor(b * 9) * 0.95; cell = 2; h = 1.45 + 0.5 * k; }
      else { off = T.edge(s, side) + 0.5 + b * b * (village ? 5 : 15); const [pl, st] = T.field(s, side); if (off > 8 && Math.max(pl, st) > 0.5) continue; cell = s > SHORE - 150 && k > 0.4 ? 3 : k < 0.72 ? 0 : 1; h = (0.35 + 0.65 * k) * (cell === 3 ? 1.9 : off < T.edge(s, side) + 1.2 ? 0.55 : 1); }
      off *= side; out.push(T.x(s) + off, T.height(s) + T.bed(s, off) + clamp(off, -7, 7) * T.tilt(s) - 0.05, s, h, h * (cell === 2 ? 0.95 : 1.15), a * 6.28, cell, b);
    }
    list = Float32Array.from(out); this.tuftCells.set(c, list); return list;
  }
  private updateTufts(s: number, ox: number, os: number, oh: number) {
    const key = `${Math.floor(s / 4)}|${ox}|${os}|${oh}`; if (key === this.tuftKey) return; this.tuftKey = key;
    const c0 = Math.floor((s - 14) / 4), c1 = Math.floor((s + (this.light ? 52 : 96)) / 4), m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), z = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), info = this.tufts.geometry.getAttribute("aInfo") as THREE.InstancedBufferAttribute; let n = 0;
    for (const c of this.tuftCells.keys()) if (c < c0 - 2 || c > c1 + 2) this.tuftCells.delete(c);
    for (let c = c0; c <= c1; c++) { const l = this.tuftCell(c); for (let i = 0; i < l.length && n < this.tufts.instanceMatrix.count; i += 8) { this.tufts.setMatrixAt(n, m.compose(p.set(l[i] - ox, l[i + 1] - oh, -(l[i + 2] - os)), q.setFromAxisAngle(up, l[i + 5]), z.set(l[i + 4], l[i + 3], l[i + 4]))); info.setXY(n++, l[i + 6], l[i + 7]); } }
    this.tufts.count = n; this.tufts.instanceMatrix.needsUpdate = info.needsUpdate = true;
  }

  private makeLeaves(n: number) {
    const g = new THREE.InstancedBufferGeometry(), quad = new THREE.PlaneGeometry(1, 1), a = new Float32Array(n * 4); for (let i = 0; i < n * 4; i++) a[i] = Math.random();
    g.index = quad.index; g.setAttribute("position", quad.getAttribute("position")); g.setAttribute("aSeed", new THREE.InstancedBufferAttribute(a, 4)); g.instanceCount = n;
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { ...lights, uShift: { value: new THREE.Vector3() }, uFwd: { value: new THREE.Vector3() }, uMany: { value: 1 } },
      vertexShader: `precision highp float; attribute vec4 aSeed; uniform vec3 uShift, uFwd; uniform float uMany; varying vec2 vQ; varying vec3 vP; varying float vT; ${GLSL_LIGHT}
        void main(){ vec3 box=vec3(36.,11.,48.); vec3 r=mod(aSeed.xyz*box-uShift+vec3(sin(uTime*1.1+aSeed.w*40.),0.,cos(uTime*.9+aSeed.w*50.))*.7,box)-.5*box; r+=uFwd*15.; r.y+=4.; float a=uTime*(2.+3.*aSeed.w)+aSeed.x*40., b=uTime*1.7+aSeed.y*30.; vec2 q=position.xy*(.075+.05*aSeed.z); vec3 o=vec3(q.x*cos(a),q.y*cos(b)+q.x*sin(a)*.6,q.y*sin(b)+q.x*sin(a)*.8); vQ=position.xy*2.; vT=aSeed.w; vP=uEye+r+o; gl_Position=(length(r)<2.6||fract(aSeed.w*9.7)>uMany)?vec4(0.,0.,9.,1.):projectionMatrix*viewMatrix*vec4(vP,1.); }`,
      fragmentShader: `precision highp float; ${GLSL_LIGHT} varying vec2 vQ; varying vec3 vP; varying float vT; void main(){ if(dot(vQ*vec2(1.,1.7),vQ*vec2(1.,1.7))>1.) discard; vec3 k=mix(vec3(.70,.42,.08),vec3(.42,.17,.05),vT); vec3 v=normalize(uEye-vP); gl_FragColor=vec4(fogged(k*(AMBIENT+lampLight(vP,vec3(0.,1.,0.),1.,1.)+headLight(vP,normalize(uHeadPos-vP),0.)*.5+uDay*uSunCol*pow(max(0.,dot(-v,uSun)),4.)*.5),vP),1.); }` }));
    m.frustumCulled = false; return m;
  }
  private makeCrows() {
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, -0.35, -0.95, 0, 0.05, 0, 0, 0.3, 0, 0, -0.35, 0, 0, 0.3, 0.95, 0, 0.05], 3));
    const m = new THREE.InstancedMesh(g, new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: lights, vertexShader: "varying vec3 vP; uniform float uTime; void main(){ float k=float(gl_InstanceID); vec3 o=position; o.y+=abs(o.x)*sin(uTime*7.+k*1.7)*.75; vec4 w=modelMatrix*instanceMatrix*vec4(o,1.); vP=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }", fragmentShader: `precision highp float; ${GLSL_LIGHT} varying vec3 vP; void main(){ gl_FragColor=vec4(fogged(vec3(.012),vP),1.); }` }), 26); m.frustumCulled = false; return m;
  }

  // --- everything that stands still ---
  private stop(): Bits { // a roadside shelter: concrete shell, a mosaic of plain tiles, a plank bench
    const b = new Bits(), grey = 0x8f8a80, tile = [0x3f6f86, 0xc79a3a, 0xa8482f, 0xd8d0ba, 0x5f8a6a], r = rng(55);
    b.box(0.18, 2.5, 5, 1.95, 1.2, 0, grey).box(3, 2.5, 0.18, 0.5, 1.2, -2.45, grey).box(3, 2.5, 0.18, 0.5, 1.2, 2.45, grey).box(4, 0.2, 5.7, 0.35, 2.55, 0, 0x7d786f).box(4.4, 0.12, 6, 0.2, 0.02, 0, 0x7f7a70).box(0.42, 0.07, 3.8, 1.5, 0.52, 0, 0x6b4a2c);
    for (const z of [-1.5, 1.5]) b.box(0.3, 0.5, 0.14, 1.55, 0.26, z, grey);
    for (let i = 0; i < 16; i++) for (let j = 0; j < 7; j++) { const z = -2.05 + i * 0.273, y = 0.85 + j * 0.2, ray = Math.floor((Math.atan2(y - 0.75, z) / Math.PI) * 11); if (r() < 0.13) continue; b.box(0.03, 0.18, 0.25, 1.85, y, z, Math.hypot(z, y - 0.8) < 0.62 ? tile[2] : ray % 2 ? tile[1] : tile[r() < 0.8 ? 0 : 3]); }
    return b;
  }
  private house(seed: number): Bits {
    const b = new Bits(), r = rng(seed), w = 7 + r() * 3, d = 8 + r() * 3, h = 2.7 + r() * 0.4, wall = [0xb9b2a0, 0x8d5a42, 0x9aa79c, 0xa89468, 0x8c8f92][Math.floor(r() * 5)], roof = [0x6d6a66, 0x5a3a2e, 0x55595a][Math.floor(r() * 3)], trim = [0x3e6484, 0xd6d2c6, 0x4a6b50][Math.floor(r() * 3)];
    b.box(w, h, d, 0, h / 2 + 0.3, 0, wall).box(w + 0.1, 0.6, d + 0.1, 0, 0.1, 0, 0x6d675d).roof(w + 1, 2.2 + r(), d + 0.8, 0, h + 0.3, 0, roof).box(0.6, 1.6, 0.6, w * 0.2, h + 2.6, d * 0.15, 0x7a4534);
    const window = (x: number, z: number, side: boolean) => { const lit = r() < 0.4 ? 0.75 + r() * 0.5 : 0; const [a, c] = side ? [0.06, 1] : [1, 0.06]; b.box(a, 1.2, c, x, 1.75, z, lit ? 0xd8a860 : 0x1c2226, lit); const [e, f] = side ? [0.1, 1.3] : [1.3, 0.1]; b.box(e, 0.12, f, x, 2.42, z, trim).box(e, 0.12, f, x, 1.08, z, trim); for (const q of [-0.6, 0.6]) side ? b.box(0.1, 1.4, 0.12, x, 1.75, z + q, trim) : b.box(0.12, 1.4, 0.1, x + q, 1.75, z, trim); };
    for (const z of [-0.3, 0.05, 0.36]) window(-w / 2 - 0.03, z * d, true); for (const x of [-0.24, 0.24]) for (const z of [-1, 1]) window(x * w, z * (d / 2 + 0.03), false); return b;
  }
  private fence(len: number, seed: number): Bits { const b = new Bits(), r = rng(seed), c = [0x5d6b58, 0x6d5c49, 0x4f6570][seed % 3]; for (let z = -len / 2; z < len / 2; z += 0.42) if (r() > 0.04) b.box(0.03, 1.25 + r() * 0.18, 0.36, 0, 0.62, z, c, 0, 0, (r() - 0.5) * 0.05, (r() - 0.5) * 0.08); for (const y of [0.35, 0.98]) b.box(0.06, 0.08, len, 0.06, y, 0, 0x4a4036); return b; }
  private headframe(): Bits { // winding tower of a coal mine
    const b = new Bits(), V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z), c = 0x4a3a32;
    for (const x of [-3, 3]) for (const z of [-3, 3]) { b.rod(V(x * 1.35, 0, z * 1.35), V(x * 0.6, 34, z * 0.6), 0.32, c); b.rod(V(x, 0, 18), V(x * 0.6, 32, 2), 0.36, c); }
    for (let i = 0; i < 7; i++) { const y = 3 + i * 4.6, w = 3 * (1.3 - 0.022 * y), w2 = 3 * (1.3 - 0.022 * (y + 4.6)); for (const k of [-1, 1]) { b.rod(V(-w, y, k * w), V(w, y, k * w), 0.13, c); b.rod(V(k * w, y, -w), V(k * w, y, w), 0.13, c); if (i < 6) { b.rod(V(-w, y, k * w), V(w2, y + 4.6, k * w2), 0.1, c); b.rod(V(k * w, y, -w), V(k * w2, y + 4.6, w2), 0.1, c); } } }
    b.box(5.4, 0.4, 5.4, 0, 33.6, 0, 0x5a4a40); for (const x of [-1, 1]) { b.add(new THREE.TorusGeometry(2.6, 0.16, 6, 26).rotateY(1.5708).translate(x, 36.6, 0), c); for (let i = 0; i < 6; i++) { const a = i * 1.047; b.rod(V(x, 36.6, 0), V(x, 36.6 + Math.cos(a) * 2.6, Math.sin(a) * 2.6), 0.05, c, 4); } }
    b.box(14, 9, 20, 13, 4.5, 4, 0x7c4c3a).roof(15, 3, 21, 13, 9, 4, 0x4c4a48).box(26, 6, 12, -20, 3, 14, 0x8a8478).add(new THREE.CylinderGeometry(1.1, 1.9, 38, 12).translate(-34, 19, 6), 0x7a4a38).box(2.6, 2.6, 26, 13, 9.5, 24, 0x6a665e, 0, 0, 0.42);
    for (let i = 0; i < 5; i++) b.box(0.06, 1.8, 1.4, 5.97, 4.5, -3 + i * 3.4, 0xd8a860, i % 2 ? 0.8 : 0); return b;
  }
  private tip(seed: number, R: number, H: number): THREE.BufferGeometry { // spoil tip: a leaning cone, gullied by rain
    const T = this.track, g = new THREE.CylinderGeometry(R * 0.05, R, H, 72, 26, false), p = g.getAttribute("position") as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i) / H + 0.5, z = p.getZ(i), a = Math.atan2(z, x), f = 1 - y, n = T.noise(Math.cos(a) * 3.1 + seed * 7 + 20, Math.sin(a) * 3.1 + 20) - 0.5, gully = T.noise(a * 9 + 60 + seed, y * 1.6 + 4) - 0.5; const k = 1 + n * 0.42 * f + gully * 0.16 * (0.3 + f); p.setXYZ(i, x * k + y * R * 0.16, (y - 0.04) * H * (1 + n * 0.1) - (1 - y) ** 3 * 3, z * k); }
    g.computeVertexNormals(); return g;
  }
  private pylon(): Bits { const b = new Bits(), V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z), c = 0x767b7c; for (const x of [-1, 1]) for (const z of [-1, 1]) b.rod(V(x * 3, 0, z * 3), V(x * 0.5, 30, z * 0.5), 0.13, c, 4); for (let i = 0; i < 6; i++) { const y = i * 4.8, w = 3 - 0.083 * y, w2 = 3 - 0.083 * (y + 4.8); for (const k of [-1, 1]) { b.rod(V(-w, y, k * w), V(w2, y + 4.8, k * w2), 0.06, c, 3); b.rod(V(w, y, k * w), V(-w2, y + 4.8, k * w2), 0.06, c, 3); b.rod(V(k * w, y, -w), V(k * w2, y + 4.8, w2), 0.06, c, 3); } } for (const y of [20, 25]) { b.rod(V(-7, y, 0), V(7, y, 0), 0.12, c, 4); b.rod(V(-7, y, 0), V(0, y + 3, 0), 0.07, c, 3); b.rod(V(7, y, 0), V(0, y + 3, 0), 0.07, c, 3); } return b; }
  private ferry(): Bits {
    const b = new Bits(), L = DECK[1] - SHORE + 6, mid = L / 2 - 4, rust = 0x5e4a40, hull = 0x2e4a5c, white = 0xb9b8ae;
    b.box(13.4, 1.6, L, 0, -0.83, -mid, hull).box(11.2, 0.06, L, 0, -0.02, -mid, rust).box(10.8, 0.14, 7, 0, -0.1, 3, 0x57504a, 0, 0, 0.03);
    for (const x of [-6.2, 6.2]) { b.box(0.16, 1.1, L - 3, x, 0.5, -mid - 1, white).box(0.3, 0.1, L - 3, x, 1.08, -mid - 1, 0x9a3c28); for (let z = 0; z < L - 6; z += 3) b.box(0.34, 1, 0.12, x * 0.985, 0.45, -z - 2, white); }
    b.box(3, 5.2, 9, 8.1, 2.4, -mid - 4, white).box(3.4, 0.2, 9.6, 8.1, 5.1, -mid - 4, 0x8a8a84).box(2.7, 2.3, 4.4, 8.1, 6.3, -mid - 2.5, white).box(3.1, 0.18, 5, 8.1, 7.5, -mid - 2.5, 0x9a3c28);
    for (let i = 0; i < 3; i++) b.box(0.06, 0.8, 1, 6.57, 3, -mid - 1.6 - i * 2.4, 0xe0b878, 0.95); for (const z of [-1, 0, 1]) b.box(0.06, 0.9, 1.2, 6.73, 6.6, -mid - 2.5 + z * 1.35, 0xe0b878, 0.55); b.box(2.3, 0.9, 0.06, 8.1, 6.6, -mid - 0.28, 0xe0b878, 0.55);
    b.box(11.6, 1.5, 0.2, 0, 0.75, -DECK[1] + SHORE - 1.6, 0x9a3c28).box(3.6, 0.1, 0.2, 0, 1.52, -DECK[1] + SHORE - 1.6, white); for (const x of [-5.6, 5.6]) b.add(new THREE.TorusGeometry(0.36, 0.11, 6, 16).translate(x * 1.08, 0.6, -mid + 3), 0xc05a34);
    b.add(new THREE.CylinderGeometry(0.06, 0.08, 6, 6).translate(8.1, 10.4, -mid - 2.5), 0x8a8a84); return b;
  }

  /** Static scenery is built the first time the route is opened. */
  private build() {
    const T = this.track, mat = this.solid(false), at = (s: number, off: number, turn = 0, sink = 0) => { const y = T.height(s) + clamp(off, -7, 7) * T.tilt(s) + T.bed(s, off) - sink; return new THREE.Matrix4().makeRotationY(-Math.atan(T.slope(s)) + turn).setPosition(T.x(s) + off, y, -s); };
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material, cast = true) => { const q = new THREE.Mesh(g, m); g.computeBoundingSphere(); if (cast) q.layers.enable(2); this.fixed.add(q); return q; };
    for (const p of STOPS) mesh(new Bits().place(this.stop(), at(p.s, p.side * 6.2, p.side > 0 ? 0 : Math.PI, 0).multiply(new THREE.Matrix4().makeTranslation(0, 0.12, 0))).geometry(), mat);
    // Village
    const r = rng(2230), yards = [new Bits(), new Bits()]; let i = 0;
    for (let s = VILLAGE[0] + 26; s < VILLAGE[1] - 20; s += 34) for (const side of [-1, 1]) { i++; if (i === 7 || i === 12 || r() < 0.12) continue; const b = yards[s < (VILLAGE[0] + VILLAGE[1]) / 2 ? 0 : 1], ds = (r() - 0.5) * 8, off = side * (17 + r() * 5); b.place(this.house(100 + i), at(s + ds, off, (side > 0 ? 0 : Math.PI) + (r() - 0.5) * 0.12, 0.25)); if (r() < 0.85) b.place(this.fence(24 + r() * 6, i), at(s, side * 10.6, side > 0 ? 0 : Math.PI, 0.1)); if (r() < 0.6) b.place(new Bits().box(4, 2.6, 5, 0, 1.2, 0, 0x6a5d50).box(4.6, 0.15, 5.6, 0, 2.6, 0, 0x55524e, 0, 0, 0, 0.1), at(s + 13, side * (27 + r() * 6), 0, 0.2)); }
    for (const y of yards) mesh(y.geometry(), mat);
    mesh(new Bits().place(this.headframe(), at(2620, -118, 0.4, 0.6)).geometry(), mat); mesh(new Bits().place(this.headframe(), at(3560, 360, -0.7, 0.6)).geometry(), mat);
    // Spoil tips: dark shale, burnt red in places, weeds round the foot.
    const shale = new THREE.ShaderMaterial({ uniforms: { ...lights, uNoise: { value: this.noise } }, vertexShader: "varying vec3 vP, vN, vO; void main(){ vO=(modelMatrix*vec4(position,1.)).xyz-modelMatrix[3].xyz; vec4 w=modelMatrix*vec4(position,1.); vP=w.xyz; vN=normalize(mat3(modelMatrix)*normal); gl_Position=projectionMatrix*viewMatrix*w; }",
      fragmentShader: `precision highp float; ${GLSL_LIGHT} uniform sampler2D uNoise; varying vec3 vP, vN, vO; void main(){ vec3 n=normalize(vN); float a=texture2D(uNoise,vO.xz*.004+vO.y*.002).r, b=texture2D(uNoise,vec2(atan(vO.x,vO.z)*2.2,vO.y*.006)).g, f=texture2D(uNoise,vO.xz*.05).b; vec3 k=mix(vec3(.088,.080,.078),vec3(.165,.098,.072),smoothstep(.48,.72,a))*(.6+.8*b)*(.8+.4*f); k=mix(k,vec3(.24,.19,.09),smoothstep(26.,4.,vO.y+(b-.5)*38.)*.75); n=normalize(n+vec3(b-.5,0.,f-.5)*.5); gl_FragColor=vec4(fogged(k*(AMBIENT*2.+lampLight(vP,n,.1,1.)),vP),1.); }` });
    for (const [s, off, R, H, k] of [[1950, -520, 190, 84, 1], [2480, 330, 165, 70, 2], [2900, -330, 150, 66, 3], [3350, -760, 260, 118, 4], [2650, 780, 250, 104, 5], [4250, 640, 210, 90, 6], [1150, 900, 220, 88, 7], [4600, -820, 230, 96, 8]]) { const m = mesh(this.tip(k, R, H), shale, false); m.position.setFromMatrixPosition(at(s, off, 0, 5)); m.rotation.y = k * 1.9; }
    // Power line across the steppe
    const py = new Bits(), tops: THREE.Vector3[] = [], along = (j: number) => ({ s: 640 + j * 150, off: (640 + j * 150 - 1165) * 0.95 }), turn = Math.atan2(0.95, 1); for (let j = 0; j < 9; j++) { const q = along(j), m = at(q.s, q.off, -turn, 0.4); py.place(this.pylon(), m); tops.push(new THREE.Vector3().setFromMatrixPosition(m)); } mesh(py.geometry(), mat);
    const w: number[] = [], sx = Math.cos(turn), sz = Math.sin(turn); for (let j = 0; j + 1 < tops.length; j++) for (const y of [20, 25]) for (const o of [-6.6, 6.6]) for (let k = 0; k < 14; k++) for (const t of [k / 14, (k + 1) / 14]) { const v = tops[j].clone().lerp(tops[j + 1], t); w.push(v.x + o * sx, v.y + y - 0.6 - 4 * t * (1 - t) * 5, v.z + o * sz); } this.fixed.add(new THREE.LineSegments(new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(w, 3)), this.wireMaterial()));
    // Straw rolls on the stubble
    const rolls = new Bits(); for (let j = 0; j < 90; j++) { const s = hash(5, j, 1) * 4600, off = (hash(5, j, 2) < 0.5 ? -1 : 1) * (16 + 110 * hash(5, j, 3) ** 1.5); if (T.field(s, Math.sign(off))[1] < 0.6) continue; rolls.add(new THREE.CylinderGeometry(0.8, 0.8, 1.35, 16).rotateZ(1.5708).translate(0, 0.72, 0), 0xb58f4c, 0, at(s, off, hash(5, j, 4) * 6)); } mesh(rolls.geometry(), mat);
    // River, ferry, and the crossing sign
    const water = new THREE.Mesh(new THREE.PlaneGeometry(2600, 900, 1, 1).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ uniforms: { ...lights, uNoise: { value: this.noise } }, vertexShader: "varying vec3 vP; varying vec2 vQ; void main(){ vQ=position.xz; vec4 w=modelMatrix*vec4(position,1.); vP=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }",
      fragmentShader: `precision highp float; ${GLSL_LIGHT} uniform sampler2D uNoise; varying vec3 vP; varying vec2 vQ; void main(){ float t=length(vP-uEye); vec3 v=(uEye-vP)/t; vec2 a=texture2D(uNoise,vQ*.021+uTime*vec2(.006,.002)).gb-.5, b=texture2D(uNoise,vQ*.13+uTime*vec2(-.012,.016)).gb-.5; float k=.20/(1.+t*.012); vec3 n=normalize(vec3((a.x+b.x*.7)*k,1.,(a.y+b.y*.7)*k)); vec3 r=reflect(-v,n); r.y=abs(r.y); float f=.03+.97*pow(1.-max(0.,dot(n,v)),5.); vec3 c=vec3(.018,.024,.022)*(uSkyTop*4.+.05)*uDay+skyCol(r)*uDay*f*mix(.55,1.,smoothstep(0.,.07,r.y)); c+=uSunCol*uDay*pow(max(0.,dot(r,uSun)),240.)*3.; if(uLampOn>.5) for(int i=0;i<LAMPS;i++){ vec3 l=normalize(uLampPos[i]-vP); c+=uLampCol[i]*.012*pow(max(0.,dot(normalize(vec3(r.x,r.y*.55,r.z)),normalize(vec3(l.x,l.y*.55,l.z)))),160.); } gl_FragColor=vec4(fogged(c,vP),1.); }` }));
    water.position.set(T.x(SHORE), WATER, -(SHORE + 446)); this.fixed.add(water);
    mesh(new Bits().place(this.ferry(), new THREE.Matrix4().makeTranslation(T.x(SHORE), T.height(SHORE), -SHORE)).geometry(), mat);
    const sign = new Bits().add(new THREE.CylinderGeometry(0.035, 0.035, 2.9, 6).translate(0, 1.4, 0), 0x8a8a88).box(0.9, 0.9, 0.03, 0, 2.6, 0.04, 0x1f4f8c).box(0.56, 0.1, 0.02, 0, 2.42, 0.065, 0xe8e8e2).box(0.3, 0.16, 0.02, 0.03, 2.56, 0.065, 0xe8e8e2).box(0.05, 0.24, 0.02, 0.05, 2.76, 0.065, 0xe8e8e2).box(0.6, 0.05, 0.02, 0, 2.3, 0.065, 0xe8e8e2); mesh(new Bits().place(sign, at(6040, 6, 0, 0.1)).geometry(), mat);
    const kiosk = new Bits().box(4, 2.6, 3, 0, 1.3, 0, 0x6f8a8c).box(4.8, 0.2, 3.8, -0.2, 2.7, 0, 0x55524e).box(0.05, 0.9, 1.8, -2.02, 1.5, 0, 0xe0b878, 1.1); mesh(new Bits().place(kiosk, at(6418, 10.5, 0, 0.1)).geometry(), mat);
    this.built = true;
  }

  // --- terrain ---
  private fill(patch: Patch, at: number, G: Grid) {
    const T = this.track, nc = G.offs.length, nr = G.rows + 1, geo = patch.mesh.geometry, A = (k: string) => geo.getAttribute(k) as THREE.BufferAttribute, pos = A("position"), nor = A("normal"), road = A("aRoad"), zone = A("aZone"), worn = A("aWear");
    const s0 = at * G.rows * G.step, x0 = T.x(s0), h0 = T.height(s0), H = new Float32Array((nr + 2) * nc), O = new Float32Array((nr + 2) * nc), cx = new Float32Array(nr + 2), fine = G.step === 1;
    for (let j = -1; j <= nr; j++) { const s = s0 + j * G.step, c = T.x(s), el = T.edge(s, -1), er = T.edge(s, 1), base = T.height(s), tilt = T.tilt(s); cx[j + 1] = c; for (let i = 0; i < nc; i++) { let o = G.offs[i]; const a = Math.abs(o); o += Math.sign(o) * ((o < 0 ? el : er) - 4.1) * step01(1.6, 3.6, a) * (1 - step01(6, 14, a)); const reach = a <= 7 ? o : Math.sign(o) * (7 + 4 * Math.tanh((a - 7) / 4)); H[(j + 1) * nc + i] = base + reach * tilt + T.bed(s, o); O[(j + 1) * nc + i] = o; } }
    for (let j = 0; j < nr; j++) {
      const s = s0 + j * G.step, el = T.edge(s, -1), er = T.edge(s, 1), k = T.slope(s), dirt = T.dirt(s), leaf = T.litter(s), wear = T.wear(s), fl = T.field(s, -1), fr = T.field(s, 1);
      for (let i = 0; i < nc; i++) {
        const v = j * nc + i, q = (j + 1) * nc + i, o = O[q], a = (j + 1) * nc + Math.max(0, i - 1), b = (j + 1) * nc + Math.min(nc - 1, i + 1); pos.setXYZ(v, cx[j + 1] + o - x0, H[q] - h0, -j * G.step);
        const dx = (H[b] - H[a]) / (O[b] - O[a]), ds = (H[q + nc] - H[q - nc]) / (2 * G.step) - dx * k, l = Math.hypot(dx, ds, 1); nor.setXYZ(v, -dx / l, 1 / l, ds / l);
        const over = Math.abs(o) - (o < 0 ? el : er), f = o < 0 ? fl : fr; road.setXYZW(v, o, (s0 % 1280) + j * G.step, over, fine && over < 0.5 ? T.puddle(s, o) : 0); zone.setXYZW(v, dirt, f[0], f[1], leaf); worn.setX(v, wear);
      }
    }
    for (const q of [pos, nor, road, zone, worn]) q.needsUpdate = true; geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, (-G.rows * G.step) / 2), Math.max(...G.offs) + G.rows * G.step); patch.at = at; patch.mesh.visible = true;
  }
  private patch(G: Grid, m: THREE.Material): Patch {
    const nc = G.offs.length, nr = G.rows + 1, geo = new THREE.BufferGeometry(), ix: number[] = []; for (const [k, n] of [["position", 3], ["normal", 3], ["aRoad", 4], ["aZone", 4], ["aWear", 1]] as const) geo.setAttribute(k, new THREE.BufferAttribute(new Float32Array(nc * nr * n), n));
    for (let j = 0; j < nr - 1; j++) for (let i = 0; i < nc - 1; i++) { const a = j * nc + i, b = a + nc; ix.push(a, a + 1, b, b, a + 1, b + 1); } geo.setIndex(ix); const mesh = new THREE.Mesh(geo, m); this.group.add(mesh); return { mesh, at: 0 };
  }
  private stream(s: number, budget: number, oz: number) {
    const run = (list: Patch[], spare: Patch[], a: number, b: number, G: Grid, m: THREE.Material, n: number) => { const keep = list.filter(t => { if (t.at >= a && t.at <= b) return true; t.mesh.visible = false; spare.push(t); return false; }); for (let i = a; i <= b && n > 0; i++) if (!keep.some(t => t.at === i)) { const t = spare.pop() ?? this.patch(G, m); this.fill(t, i, G); keep.push(t); n--; } return keep; };
    const a = Math.floor((s - 40) / 32), b = Math.floor((s + (this.light ? 130 : 190)) / 32);
    this.near = run(this.near, this.spareNear, a, b, NEAR_GRID, this.ground, budget); this.far = run(this.far, this.spareFar, Math.floor((s - 420) / 160), Math.floor((s + 1450) / 160), FAR_GRID, this.distantGround, budget > 9 ? 99 : 1);
    let e = a; while (this.near.some(t => t.at === e)) e++; this.cut.value.set(-(e * 32) + oz + 31, -(a * 32) + oz - 31);                     // the coarse ground runs a tile under the fine one, or the sky shows through the seam
  }

  reset(track: Autumn) {
    this.track = track; for (const t of this.near) { t.mesh.visible = false; this.spareNear.push(t); } for (const t of this.far) { t.mesh.visible = false; this.spareFar.push(t); } this.near = []; this.far = [];
    this.tuftKey = this.poleKey = ""; this.forest.reset(track); if (!this.built) this.build();
  }

  /** Moves the clock: 0 is late afternoon, 1 is dusk at the river. */
  setHour(p: number) {
    p = clamp(p, 0, 1); let i = 0; while (i < HOURS.length - 2 && p > HOURS[i + 1].p) i++; const a = HOURS[i], b = HOURS[i + 1], t = clamp((p - a.p) / (b.p - a.p), 0, 1), e = lerp(a.e, b.e, t) / 57.3;
    [lights.uSunCol, lights.uSkyTop, lights.uSkyLow, lights.uAfter, lights.uGround].forEach((u, k) => (u.value as THREE.Vector3).set(lerp(a.c[k][0], b.c[k][0], t), lerp(a.c[k][1], b.c[k][1], t), lerp(a.c[k][2], b.c[k][2], t)));
    const n = Math.hypot(...AZIMUTH); lights.uSun.value.set((AZIMUTH[0] / n) * Math.cos(e), Math.sin(e), (AZIMUTH[1] / n) * Math.cos(e)); lights.uDay.value = 1; lights.uFog.value = 0.00092 + 0.0011 * step01(0.7, 1, p);
  }

  /** How much of the sun gets through the trees to the driver, for the light inside the car. */
  sunOnCar(car: Car): number {
    const d = lights.uSun.value; if (lights.uSunCol.value.x < 0.02 || d.y < -0.01) return 0; const T = this.track, l = Math.hypot(d.x, d.z), sx = d.x / l, ss = -d.z / l, tan = Math.max(0.01, d.y / l); let open = 1;
    for (let c = T.treeCell(car.s) - 1; c < T.treeCell(car.s) + 16; c++) { let list = this.cells.get(c); if (!list) { if (this.cells.size > 80) this.cells.clear(); list = T.trees(c).filter(t => t.kind >= 0 && t.kind !== 4); this.cells.set(c, list); }
      for (const t of list) { const dx = T.x(t.s) + t.off - car.x, ds = t.s - car.s, a = dx * sx + ds * ss; if (a < 1 || a > 150) continue; const side = Math.abs(dx * ss - ds * sx), y = (1.3 + a * tan) / t.h, w = t.h * (t.kind === 0 ? 0.075 : 0.24); if (y > 1 || side > w * 1.3) continue; open *= 1 - (t.kind === 2 ? 0.35 : 0.72) * (1 - step01(w * 0.55, w * 1.3, side)) * (y < 0.22 && t.kind ? 0.25 : 1); } }
    return open;
  }

  update(car: Car, e: THREE.Vector3, ox: number, os: number, oh: number, dt: number, time: number, budget: number) {
    const T = this.track; this.setHour(car.s / GOAL); this.stream(car.s, budget, os);
    for (const t of this.near) t.mesh.position.set(T.x(t.at * 32) - ox, T.height(t.at * 32) - oh, -(t.at * 32 - os)); for (const t of this.far) t.mesh.position.set(T.x(t.at * 160) - ox, T.height(t.at * 160) - oh, -(t.at * 160 - os));
    this.fixed.position.set(-ox, -oh, os); this.forest.update(car.s, ox, os, oh); this.updateTufts(car.s, ox, os, oh);
    // Power poles and their wires
    const i0 = Math.max(0, Math.floor((car.s - 120) / POLE_STEP)), key = `${i0}|${ox}|${os}|${oh}`;
    if (key !== this.poleKey) {
      this.poleKey = key; const m = new THREE.Matrix4(), tops: (THREE.Vector3 | null)[] = [], w = this.wires.geometry.getAttribute("position") as THREE.BufferAttribute; let n = 0, k = 0;
      for (let i = i0; i < i0 + 30; i++) { const p = poleAt(i); if (!p.up) { tops.push(null); continue; } const v = new THREE.Vector3(T.x(p.s) + p.off - ox, T.height(p.s) + T.bed(p.s, p.off) + clamp(p.off, -7, 7) * T.tilt(p.s) * 1.5 - oh - 0.2, -(p.s - os)); m.makeRotationFromEuler(new THREE.Euler(((i * 7) % 5 - 2) * 0.012, -Math.atan(T.slope(p.s)), ((i * 11) % 7 - 3) * 0.013)).setPosition(v); this.poles.setMatrixAt(n++, m); tops.push(v); }
      for (let i = 0; i + 1 < tops.length; i++) { const a = tops[i], b = tops[i + 1]; if (!a || !b) continue; for (const o of [-0.75, 0, 0.75]) for (let j = 0; j < 8; j++) for (const t of [j / 8, (j + 1) / 8]) w.setXYZ(k++, lerp(a.x, b.x, t) + o, lerp(a.y, b.y, t) + 8.4 - 4 * t * (1 - t) * 0.9, lerp(a.z, b.z, t)); }
      this.poles.count = n; this.poles.instanceMatrix.needsUpdate = w.needsUpdate = true; this.wires.geometry.setDrawRange(0, k);
    }
    const step = e.clone().sub(this.last); this.last.copy(e); if (step.length() > 6) step.set(0, 0, 0); this.shift.add(step).addScaledVector(new THREE.Vector3(-1.5 + 0.8 * Math.sin(time * 0.3), -0.8, 0.7), -dt); this.shift.set(this.shift.x % 36, this.shift.y % 11, this.shift.z % 48);
    const u = (this.leaves.material as THREE.ShaderMaterial).uniforms; u.uShift.value.copy(this.shift); u.uFwd.value.set(Math.sin(car.yaw), 0, -Math.cos(car.yaw)); u.uMany.value = clamp(T.litter(car.s) * 1.1 - 0.08, 0, 1);
    const cm = new THREE.Matrix4(), cq = new THREE.Quaternion(), near = this.crows; for (let i = 0; i < 26; i++) { const a = time * (0.12 + 0.02 * (i % 3)) + i * 0.7, R = 34 + (i % 7) * 9, home = [1010, 2300, 3800, 5400].reduce((p, q) => (Math.abs(q - car.s - 160) < Math.abs(p - car.s - 160) ? q : p)); near.setMatrixAt(i, cm.compose(new THREE.Vector3(T.x(home) - ox - 90 + Math.cos(a) * R, T.height(home) - oh + 34 + (i % 5) * 4 + Math.sin(a * 2 + i) * 3, -(home - os) + Math.sin(a) * R), cq.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -a + Math.PI), new THREE.Vector3(1, 1, 1))); } near.instanceMatrix.needsUpdate = true;
  }
  shiftOrigin(d: THREE.Vector3) { this.last.sub(d); }

  /** Depth of everything that casts a shadow, seen from the sun, around the stretch of road ahead. */
  shade(renderer: THREE.WebGLRenderer, scene: THREE.Scene, car: Car, ox: number, os: number, oh: number) {
    const d = lights.uSun.value, on = lights.uSunCol.value.x > 0.05 && d.y > 0.004; if (!on) { lights.uShadowOn.value = 0; return; }
    // On phones every third frame is enough, as long as the world origin has not moved.
    const origin = `${ox}|${os}|${oh}`; if (this.light && this.skip++ % 3 && origin === this.shadowKey) return; this.shadowKey = origin; lights.uShadowOn.value = 0;
    const R = this.reach, size = this.shadowRt.width, dir = d.clone(), right = new THREE.Vector3(0, 1, 0).cross(dir).normalize(), up = dir.clone().cross(right).normalize(), hy = R * dir.y + 6;
    const c = new THREE.Vector3(car.x - ox + Math.sin(car.yaw) * R * 0.72, this.track.height(car.s + R * 0.7) - oh, -(car.s - os) - Math.cos(car.yaw) * R * 0.72), a = c.dot(right), b = c.dot(up), qx = (2 * R) / size, qy = (2 * hy) / size; c.addScaledVector(right, Math.round(a / qx) * qx - a).addScaledVector(up, Math.round(b / qy) * qy - b);
    const cam = this.sunCam; cam.left = -R; cam.right = R; cam.top = hy; cam.bottom = -hy; cam.near = 0; cam.far = 420; cam.updateProjectionMatrix(); cam.matrix.makeBasis(right, up, dir).setPosition(c.addScaledVector(dir, 210)); cam.matrixWorld.copy(cam.matrix); cam.matrixWorldInverse.copy(cam.matrixWorld).invert(); cam.matrixWorldAutoUpdate = false;
    const old = renderer.getRenderTarget(); lights.uShadow.value = blank; lights.uCast.value = 1; renderer.setRenderTarget(this.shadowRt); renderer.setClearColor(0, 1); renderer.clear(); renderer.render(scene, cam); renderer.setRenderTarget(old); lights.uCast.value = 0;
    lights.uShadow.value = this.shadowRt.depthTexture!; lights.uShadowM.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); lights.uShadowOn.value = 1;
  }
}
