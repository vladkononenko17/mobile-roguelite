// Frame pipeline: world -> motion blur -> cabin on top -> bloom -> lens (distortion, fringing, grain, grade).
import * as THREE from "three";

const VS = "varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }";
class Pass {
  readonly mat: THREE.ShaderMaterial; private scene = new THREE.Scene(); private static cam = new THREE.Camera();
  constructor(fs: string, uniforms: Record<string, THREE.IUniform>) { this.mat = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: "precision highp float; varying vec2 vUv;" + fs, uniforms, depthTest: false, depthWrite: false }); const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat); m.frustumCulled = false; this.scene.add(m); }
  run(r: THREE.WebGLRenderer, to: THREE.WebGLRenderTarget | null) { r.setRenderTarget(to); r.render(this.scene, Pass.cam); }
}
export interface Optics { distortion: number; fringe: number; grain: number; bloom: number; blur: boolean; dim: number }

export class Pipeline {
  private world!: THREE.WebGLRenderTarget; private main!: THREE.WebGLRenderTarget; private b: THREE.WebGLRenderTarget[] = [];
  private motion: Pass; private down: Pass; private up: Pass; private lens: Pass;
  private readonly light: boolean; w = 0; h = 0;
  constructor(light: boolean) {
    this.light = light;
    this.motion = new Pass(/* glsl */ `uniform sampler2D tC, tD; uniform mat4 uInv, uPrev; uniform float uAmt; uniform vec2 uPx;
      void main(){ float z=texture2D(tD,vUv).r; vec4 p=uInv*vec4(vUv*2.-1.,z*2.-1.,1.); p/=p.w; vec4 q=uPrev*p; vec2 v=(vUv-(q.xy/q.w*.5+.5))*uAmt; if(q.w<=0.) v=vec2(0.);
        float l=length(v/uPx); v*=min(1.,90./max(l,1.)); vec3 c=texture2D(tC,vUv).rgb; if(l>1.){ float j=fract(52.98*fract(dot(gl_FragCoord.xy,vec2(.0671,.00584)))); float w=1.;
          for(int i=0;i<${light ? 6 : 11};i++){ float t=(float(i)+j)/${light ? "6." : "11."}-.5; c+=texture2D(tC,clamp(vUv+v*t,vec2(0.),vec2(1.))).rgb; w+=1.; } c/=w; }
        gl_FragColor=vec4(min(c,vec3(60.)),1.); }`, { tC: { value: null }, tD: { value: null }, uInv: { value: new THREE.Matrix4() }, uPrev: { value: new THREE.Matrix4() }, uAmt: { value: 0.5 }, uPx: { value: new THREE.Vector2() } });
    this.down = new Pass(`uniform sampler2D tC; uniform vec2 uPx; uniform float uCut; void main(){ vec3 s=vec3(0.); float w=0.; for(int i=0;i<4;i++){ vec2 o=vec2(i<2?-1.:1.,(i==0||i==2)?-1.:1.); vec3 c=texture2D(tC,vUv+o*uPx).rgb; float l=max(c.r,max(c.g,c.b)); c*=smoothstep(uCut*.4,uCut*1.6+.001,l); float k=1./(1.+l*.25); s+=c*k; w+=k; } gl_FragColor=vec4(s/w,1.); }`, { tC: { value: null }, uPx: { value: new THREE.Vector2() }, uCut: { value: 0 } });
    this.up = new Pass("uniform sampler2D tC; uniform vec2 uPx; void main(){ vec3 s=texture2D(tC,vUv).rgb*4.; for(int i=0;i<4;i++){ vec2 o=vec2(i<2?-1.:1.,(i==0||i==2)?-1.:1.); s+=texture2D(tC,vUv+o*uPx).rgb*2.; s+=texture2D(tC,vUv+vec2(i<2?o.x*2.:0.,i<2?0.:o.x*2.)*uPx*(i==0||i==3?1.:-1.)).rgb; } gl_FragColor=vec4(s/16.,.62); }", { tC: { value: null }, uPx: { value: new THREE.Vector2() } });
    this.up.mat.transparent = true; this.up.mat.blending = THREE.CustomBlending; this.up.mat.blendSrc = THREE.SrcAlphaFactor; this.up.mat.blendDst = THREE.OneFactor;
    this.lens = new Pass(/* glsl */ `uniform sampler2D tC, tB; uniform float uK, uCa, uGrain, uBloom, uTime, uDim, uAsp; uniform vec2 uPx;
      vec3 tone(vec3 x){ x*=.92; return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
      float rnd(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
      void main(){ vec2 q=vUv*2.-1.; vec2 a=vec2(1.,1./uAsp); float r2=dot(q*a,q*a), m=dot(a,a); float n=1.+uK*m;
        vec2 g=q*(1.+uK*r2)/n; float ca=uCa*r2; vec2 u0=g*(1.-ca)*.5+.5, u1=g*.5+.5, u2=g*(1.+ca)*.5+.5;
        vec3 c=vec3(texture2D(tC,u0).r,texture2D(tC,u1).g,texture2D(tC,u2).b);
        float soft=smoothstep(.75,1.35,r2); if(soft>.01){ vec3 s=vec3(0.); for(int i=0;i<4;i++){ vec2 o=vec2(i<2?-1.:1.,(i==0||i==2)?-1.:1.); s+=texture2D(tC,u1+o*uPx*2.2).rgb; } c=mix(c,s*.25,soft*.8); }
        c+=texture2D(tB,u1).rgb*uBloom; c*=1.-.42*smoothstep(.35,1.5,r2); c=tone(c*1.24);
        float l=dot(c,vec3(.3,.59,.11)); c=mix(vec3(l),c,1.06); c+=vec3(-.004,0.,.006)*(1.-l)*l; c=pow(c,vec3(1./2.2));
        c+=(rnd(vUv+fract(uTime))-.5)*uGrain*(1.-l*.6); gl_FragColor=vec4(c*uDim,1.); }`,
      { tC: { value: null }, tB: { value: null }, uK: { value: 0 }, uCa: { value: 0 }, uGrain: { value: 0 }, uBloom: { value: 0 }, uTime: { value: 0 }, uDim: { value: 1 }, uAsp: { value: 1 }, uPx: { value: new THREE.Vector2() } });
  }
  size(w: number, h: number) {
    if (w === this.w && h === this.h) return; this.w = w; this.h = h;
    for (const t of [this.world, this.main, ...this.b]) if (t) { t.depthTexture?.dispose(); t.dispose(); }
    const depth = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    this.world = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthTexture: depth, samples: this.light ? 0 : 4 });
    this.main = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: this.light ? 2 : 4 });
    this.b = []; for (let i = 0, a = w, c = h; i < 5; i++) { a = Math.max(2, a >> 1); c = Math.max(2, c >> 1); this.b.push(new THREE.WebGLRenderTarget(a, c, { type: THREE.HalfFloatType, depthBuffer: false })); }
  }
  render(r: THREE.WebGLRenderer, world: THREE.Scene, wcam: THREE.PerspectiveCamera, cabin: THREE.Scene, ccam: THREE.PerspectiveCamera, prevVP: THREE.Matrix4, glow: THREE.Scene, glowDepth: { value: THREE.Texture | null }, o: Optics, time: number, out: THREE.WebGLRenderTarget | null = null) {
    r.setClearColor(0, 1); r.autoClear = true; r.setRenderTarget(this.world); r.render(world, wcam);
    const u = this.motion.mat.uniforms; u.tC.value = this.world.texture; u.tD.value = this.world.depthTexture; u.uInv.value.multiplyMatrices(wcam.projectionMatrix, wcam.matrixWorldInverse).invert(); u.uPrev.value.copy(prevVP); u.uAmt.value = o.blur ? 0.6 : 0; u.uPx.value.set(1 / this.w, 1 / this.h);
    this.motion.run(r, this.main); r.autoClear = false; glowDepth.value = this.world.depthTexture; r.render(glow, wcam); r.clearDepth(); r.render(cabin, ccam);
    let src = this.main; for (let i = 0; i < this.b.length; i++) { const d = this.down.mat.uniforms; d.tC.value = src.texture; d.uPx.value.set(0.5 / src.width, 0.5 / src.height).multiplyScalar(1.6); d.uCut.value = i ? 0 : 0.55; this.down.run(r, this.b[i]); src = this.b[i]; }
    for (let i = this.b.length - 1; i > 0; i--) { const d = this.up.mat.uniforms; d.tC.value = this.b[i].texture; d.uPx.value.set(1 / this.b[i].width, 1 / this.b[i].height); this.up.run(r, this.b[i - 1]); }
    const f = this.lens.mat.uniforms; f.tC.value = this.main.texture; f.tB.value = this.b[0].texture; f.uK.value = o.distortion; f.uCa.value = o.fringe; f.uGrain.value = o.grain; f.uBloom.value = o.bloom; f.uTime.value = time % 10; f.uDim.value = o.dim; f.uAsp.value = this.w / this.h; f.uPx.value.set(1 / this.w, 1 / this.h);
    this.lens.run(r, out); r.autoClear = true;
  }
}
