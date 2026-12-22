// Frame pipeline: world -> motion blur -> cabin on top -> bloom -> lens (distortion, fringing, grain, grade).
import * as THREE from "three";
import { cabinUniforms } from "./cabin.ts";
import { AO_LAYER, MASK_LAYER } from "./shape.ts";

const VS = "varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }";
class Pass {
  readonly mat: THREE.ShaderMaterial; private scene = new THREE.Scene(); private static cam = new THREE.Camera();
  constructor(fs: string, uniforms: Record<string, THREE.IUniform>) { this.mat = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: "precision highp float; varying vec2 vUv;" + fs, uniforms, depthTest: false, depthWrite: false }); const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat); m.frustumCulled = false; this.scene.add(m); }
  run(r: THREE.WebGLRenderer, to: THREE.WebGLRenderTarget | null) { r.setRenderTarget(to); r.render(this.scene, Pass.cam); }
}
export interface Optics { distortion: number; fringe: number; grain: number; bloom: number; blur: boolean; dim: number; day: number; fill: THREE.Color }

export class Pipeline {
  private world!: THREE.WebGLRenderTarget; private main!: THREE.WebGLRenderTarget; private b: THREE.WebGLRenderTarget[] = [];
  private cabinDepth!: THREE.WebGLRenderTarget; private ao!: THREE.WebGLRenderTarget; private ao2!: THREE.WebGLRenderTarget; private env!: THREE.WebGLRenderTarget; private env2!: THREE.WebGLRenderTarget; private shade: Pass; private smoothAo: Pass; private flat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, colorWrite: false }); private deep = new THREE.PerspectiveCamera();
  // The road behind the dashboard and the pillars is never seen: the cabin is stamped into the depth first.
  private stamp = new THREE.ShaderMaterial({ side: THREE.DoubleSide, colorWrite: false, vertexShader: "void main(){ gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); gl_Position.z=-gl_Position.w; }", fragmentShader: "void main(){}" }); private veil = new THREE.PerspectiveCamera();
  private motion: Pass; private down: Pass; private up: Pass; private lens: Pass;
  private readonly light: boolean; w = 0; h = 0;
  constructor(light: boolean) {
    this.light = light; this.deep.layers.set(AO_LAYER); this.veil.layers.set(MASK_LAYER); this.veil.matrixAutoUpdate = false; this.deep.matrixAutoUpdate = false;
    // Contact shadows: how much of a small dome above each cabin surface is filled by its neighbours.
    this.shade = new Pass(/* glsl */ `uniform highp sampler2D tD; uniform mat4 uInv; uniform vec4 uP; // uP: proj xx, yy, zz, zw
      vec3 at(vec2 uv){ float z=texture2D(tD,uv).r*2.-1.; float d=uP.w/(z+uP.z); return vec3((uv*2.-1.)/uP.xy*d,-d); }
      void main(){ vec3 p=at(vUv); if(-p.z>6.){ gl_FragColor=vec4(1.); return; } vec3 n=normalize(cross(dFdx(p),dFdy(p))); float occ=0., a=6.2832*fract(52.98*fract(dot(gl_FragCoord.xy,vec2(.0671,.00584))));
        for(int i=0;i<${light ? 8 : 14};i++){ float k=(float(i)+.5)/${light ? "8." : "14."}; float R=mix(.008,.085,k*k); a+=2.39996; vec2 o=vec2(cos(a),sin(a))*R*uP.xy/(-p.z)*.5; vec3 d=at(vUv+o)-p; float l=length(d)+1e-4; occ+=max(0.,dot(n,d/l)-.12)*(1.-smoothstep(.05,.13,l)); }
        gl_FragColor=vec4(vec3(clamp(1.-occ/${light ? "8." : "14."}*2.6,0.,1.)),1.); }`, { tD: { value: null }, uInv: { value: null }, uP: { value: new THREE.Vector4() } });
    this.smoothAo = new Pass("uniform sampler2D tC; uniform vec2 uPx; void main(){ float s=0.; for(int y=0;y<4;y++) for(int x=0;x<4;x++) s+=texture2D(tC,vUv+(vec2(float(x),float(y))-1.5)*uPx).r; gl_FragColor=vec4(vec3(s/16.),1.); }", { tC: { value: null }, uPx: { value: new THREE.Vector2() } });
    this.motion = new Pass(/* glsl */ `uniform sampler2D tC, tD; uniform mat4 uInv, uPrev; uniform float uAmt; uniform vec2 uPx; uniform vec3 uFill;
      void main(){ float z=texture2D(tD,vUv).r;
        if(z<=0.){ vec3 s=vec3(0.); float k=0.; for(int i=0;i<4;i++){ vec2 o=vUv+vec2(i==0?1.6:i==1?-1.6:0.,i==2?1.6:i==3?-1.6:0.)*uPx; float a=step(1e-6,texture2D(tD,o).r); s+=texture2D(tC,o).rgb*a; k+=a; } gl_FragColor=vec4(k>0.?min(s/k,vec3(60.)):uFill,1.); return; } // hidden by the cabin
        vec4 p=uInv*vec4(vUv*2.-1.,z*2.-1.,1.); p/=p.w; vec4 q=uPrev*p; vec2 v=(vUv-(q.xy/q.w*.5+.5))*uAmt; if(q.w<=0.) v=vec2(0.);
        float l=length(v/uPx); v*=min(1.,90./max(l,1.)); vec3 c=texture2D(tC,vUv).rgb; if(l>1.){ float j=fract(52.98*fract(dot(gl_FragCoord.xy,vec2(.0671,.00584)))); float w=1.;
          for(int i=0;i<${light ? 6 : 11};i++){ float t=(float(i)+j)/${light ? "6." : "11."}-.5; vec2 u=clamp(vUv+v*t,vec2(0.),vec2(1.)); float a=step(1e-6,texture2D(tD,u).r); c+=texture2D(tC,u).rgb*a; w+=a; } c/=w; }
        gl_FragColor=vec4(min(c,vec3(60.)),1.); }`, { tC: { value: null }, tD: { value: null }, uInv: { value: new THREE.Matrix4() }, uPrev: { value: new THREE.Matrix4() }, uAmt: { value: 0.5 }, uFill: { value: new THREE.Color() }, uPx: { value: new THREE.Vector2() } });
    this.down = new Pass(`uniform sampler2D tC; uniform vec2 uPx; uniform float uCut; void main(){ vec3 s=vec3(0.); float w=0.; for(int i=0;i<4;i++){ vec2 o=vec2(i<2?-1.:1.,(i==0||i==2)?-1.:1.); vec3 c=texture2D(tC,vUv+o*uPx).rgb; float l=max(c.r,max(c.g,c.b)); c*=smoothstep(uCut*.4,uCut*1.6+.001,l); float k=1./(1.+l*.25); s+=c*k; w+=k; } gl_FragColor=vec4(s/w,1.); }`, { tC: { value: null }, uPx: { value: new THREE.Vector2() }, uCut: { value: 0 } });
    this.up = new Pass("uniform sampler2D tC; uniform vec2 uPx; void main(){ vec3 s=texture2D(tC,vUv).rgb*4.; for(int i=0;i<4;i++){ vec2 o=vec2(i<2?-1.:1.,(i==0||i==2)?-1.:1.); s+=texture2D(tC,vUv+o*uPx).rgb*2.; s+=texture2D(tC,vUv+vec2(i<2?o.x*2.:0.,i<2?0.:o.x*2.)*uPx*(i==0||i==3?1.:-1.)).rgb; } gl_FragColor=vec4(s/16.,.62); }", { tC: { value: null }, uPx: { value: new THREE.Vector2() } });
    this.up.mat.transparent = true; this.up.mat.blending = THREE.CustomBlending; this.up.mat.blendSrc = THREE.SrcAlphaFactor; this.up.mat.blendDst = THREE.OneFactor;
    this.lens = new Pass(/* glsl */ `uniform sampler2D tC, tB; uniform float uK, uCa, uGrain, uBloom, uTime, uDim, uAsp, uDay; uniform vec2 uPx;
      vec3 tone(vec3 x){ x*=.92; return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
      float rnd(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
      void main(){ vec2 q=vUv*2.-1.; vec2 a=vec2(1.,1./uAsp); float r2=dot(q*a,q*a), m=dot(a,a); float n=1.+uK*m;
        vec2 g=q*(1.+uK*r2)/n; float ca=uCa*r2; vec2 u0=g*(1.-ca)*.5+.5, u1=g*.5+.5, u2=g*(1.+ca)*.5+.5;
        vec3 c=vec3(texture2D(tC,u0).r,texture2D(tC,u1).g,texture2D(tC,u2).b);
        float soft=smoothstep(.75,1.35,r2); if(soft>.01){ vec3 s=vec3(0.); for(int i=0;i<4;i++){ vec2 o=vec2(i<2?-1.:1.,(i==0||i==2)?-1.:1.); s+=texture2D(tC,u1+o*uPx*2.2).rgb; } c=mix(c,s*.25,soft*.8); }
        c+=texture2D(tB,u1).rgb*uBloom; c*=1.-.42*smoothstep(.35,1.5,r2); c=tone(c*1.24);
        float l=dot(c,vec3(.3,.59,.11)); c=mix(vec3(l),c,mix(1.06,.80,uDay)); c+=vec3(-.004,0.,.006)*(1.-l)*l*(1.-uDay); c=mix(c,c*vec3(1.02,1.,.95),uDay); c=pow(c,vec3(1./2.2));
        c+=(rnd(vUv+fract(uTime))-.5)*uGrain*(1.-l*.6); gl_FragColor=vec4(c*uDim,1.); }`,
      { tC: { value: null }, tB: { value: null }, uK: { value: 0 }, uCa: { value: 0 }, uGrain: { value: 0 }, uBloom: { value: 0 }, uTime: { value: 0 }, uDim: { value: 1 }, uDay: { value: 0 }, uAsp: { value: 1 }, uPx: { value: new THREE.Vector2() } });
  }
  size(w: number, h: number) {
    if (w === this.w && h === this.h) return; this.w = w; this.h = h;
    for (const t of [this.world, this.main, this.cabinDepth, this.ao, this.ao2, this.env, this.env2, ...this.b]) if (t) { t.depthTexture?.dispose(); t.dispose(); }
    const depth = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    this.world = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthTexture: depth, samples: this.light ? 0 : 4 });
    this.main = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: this.light ? 2 : 4 });
    const q = this.light ? 3 : 2, aw = Math.ceil(w / q), ah = Math.ceil(h / q), small = { depthBuffer: false };
    this.cabinDepth = new THREE.WebGLRenderTarget(aw, ah, { depthTexture: new THREE.DepthTexture(aw, ah, THREE.UnsignedIntType), minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.ao = new THREE.WebGLRenderTarget(aw, ah, small); this.ao2 = new THREE.WebGLRenderTarget(aw, ah, small);
    this.env = new THREE.WebGLRenderTarget(256, 144, { ...small, type: THREE.HalfFloatType }); this.env2 = new THREE.WebGLRenderTarget(128, 72, { ...small, type: THREE.HalfFloatType });
    this.b = []; for (let i = 0, a = w, c = h; i < 5; i++) { a = Math.max(2, a >> 1); c = Math.max(2, c >> 1); this.b.push(new THREE.WebGLRenderTarget(a, c, { type: THREE.HalfFloatType, depthBuffer: false })); }
  }
  render(r: THREE.WebGLRenderer, world: THREE.Scene, wcam: THREE.PerspectiveCamera, cabin: THREE.Scene, ccam: THREE.PerspectiveCamera, prevVP: THREE.Matrix4, glow: THREE.Scene, glowDepth: { value: THREE.Texture | null }, o: Optics, time: number, out: THREE.WebGLRenderTarget | null = null) {
    const follow = (c: THREE.PerspectiveCamera) => { c.projectionMatrix.copy(ccam.projectionMatrix); c.projectionMatrixInverse.copy(ccam.projectionMatrixInverse); c.matrixWorld.copy(ccam.matrixWorld); c.matrixWorldInverse.copy(ccam.matrixWorldInverse); c.matrixWorldAutoUpdate = false; };
    r.setClearColor(0, 1); r.autoClear = true; r.setRenderTarget(this.world); follow(this.veil); cabin.overrideMaterial = this.stamp; r.render(cabin, this.veil); cabin.overrideMaterial = null; r.autoClear = false; r.render(world, wcam); r.autoClear = true;
    const u = this.motion.mat.uniforms; u.tC.value = this.world.texture; u.tD.value = this.world.depthTexture; u.uInv.value.multiplyMatrices(wcam.projectionMatrix, wcam.matrixWorldInverse).invert(); u.uPrev.value.copy(prevVP); u.uAmt.value = o.blur ? 0.6 : 0; (u.uFill.value as THREE.Color).copy(o.fill); u.uPx.value.set(1 / this.w, 1 / this.h);
    this.motion.run(r, this.main); r.autoClear = false; glowDepth.value = this.world.depthTexture; r.render(glow, wcam);
    // What the glossy parts reflect, and where the cabin shades itself.
    const e = this.down.mat.uniforms; e.uCut.value = 0; e.tC.value = this.main.texture; e.uPx.value.set(1 / 512, 1 / 288); this.down.run(r, this.env); e.tC.value = this.env.texture; e.uPx.value.set(1 / 256, 1 / 144); this.down.run(r, this.env2);
    const cp = ccam.projectionMatrix.elements; follow(this.deep);
    r.autoClear = true; cabin.overrideMaterial = this.flat; r.setRenderTarget(this.cabinDepth); r.render(cabin, this.deep); cabin.overrideMaterial = null; r.autoClear = false;
    const s = this.shade.mat.uniforms; s.tD.value = this.cabinDepth.depthTexture; s.uP.value.set(cp[0], cp[5], cp[10], cp[14]); this.shade.run(r, this.ao); this.smoothAo.mat.uniforms.tC.value = this.ao.texture; this.smoothAo.mat.uniforms.uPx.value.set(1 / this.ao.width, 1 / this.ao.height); this.smoothAo.run(r, this.ao2);
    cabinUniforms.uAo.value = this.ao2.texture; cabinUniforms.uEnv.value = this.env2.texture; cabinUniforms.uRes.value.set(this.w, this.h); cabinUniforms.uView.value.multiplyMatrices(ccam.projectionMatrix, ccam.matrixWorldInverse); r.setRenderTarget(this.main); r.clearDepth(); r.render(cabin, ccam);
    let src = this.main; for (let i = 0; i < this.b.length; i++) { const d = this.down.mat.uniforms; d.tC.value = src.texture; d.uPx.value.set(0.5 / src.width, 0.5 / src.height).multiplyScalar(1.6); d.uCut.value = i ? 0 : 0.55 + 0.75 * o.day; this.down.run(r, this.b[i]); src = this.b[i]; }
    for (let i = this.b.length - 1; i > 0; i--) { const d = this.up.mat.uniforms; d.tC.value = this.b[i].texture; d.uPx.value.set(1 / this.b[i].width, 1 / this.b[i].height); this.up.run(r, this.b[i - 1]); }
    const f = this.lens.mat.uniforms; f.tC.value = this.main.texture; f.tB.value = this.b[0].texture; f.uK.value = o.distortion; f.uCa.value = o.fringe; f.uGrain.value = o.grain; f.uBloom.value = o.bloom; f.uTime.value = time % 10; f.uDim.value = o.dim; f.uDay.value = o.day; f.uAsp.value = this.w / this.h; f.uPx.value.set(1 / this.w, 1 / this.h);
    this.lens.run(r, out); r.autoClear = true;
  }
}
