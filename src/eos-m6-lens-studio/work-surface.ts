import * as T from 'three';
import type { Article, Component } from './archive';
import { installDepthPass } from './rig';
import type { Step } from './assembly-plan';

// One matrix and one row of presentation state per physical article. The
// bench reuses the studio buffers. Even with hundreds of independently
// movable items it issues one draw per joint instead of one per fastener.
export class WorkSurface {
  scene = new T.Scene();
  camera = new T.OrthographicCamera(-1, 1, 1, -1, 1, 6200);
  private ids = new Map<Article, number>();
  private batches = new Map<Component, T.Mesh<T.BufferGeometry, T.ShaderMaterial>>();
  private active = new Set<Component>();
  private depths: T.ShaderMaterial[] = [];
  private data: Float32Array<ArrayBuffer>;
  private transforms: T.DataTexture;
  private shadow = new T.WebGLRenderTarget(1280, 800, {
    generateMipmaps: true,
    minFilter: T.LinearMipmapLinearFilter,
  });
  private surface: T.Mesh<T.PlaneGeometry, T.ShaderMaterial>;
  private cast: T.ShaderMaterial;
  constructor(components: Component[]) {
    for (const c of components) for (const a of c.articles) this.ids.set(a, this.ids.size);
    this.data = new Float32Array(20 * this.ids.size);
    const tex = (this.transforms = new T.DataTexture(
      this.data,
      5,
      this.ids.size,
      T.RGBAFormat,
      T.FloatType,
    ));
    tex.needsUpdate = true;
    for (const c of components) {
      const { geometry: source, material: m } = c.mesh;
      const geom = new T.BufferGeometry();
      for (const [name, v] of Object.entries(source.attributes)) geom.setAttribute(name, v);
      const index = source.index!;
      geom.setIndex(index);
      const ids = new Uint16Array(source.attributes.position.count);
      for (const a of c.articles) {
        const id = this.ids.get(a)!;
        for (let i = a.start; i < a.start + a.count; i++) ids[index.getX(i)] = id;
      }
      geom.setAttribute('articleIndex', new T.BufferAttribute(ids, 1));
      const batch = new T.Mesh(
        geom,
        new T.ShaderMaterial({
          uniforms: { ...m.uniforms, uMoves: { value: tex }, uFade: { value: 1 } },
          defines: { ASSEMBLY: 1 },
          vertexShader: m.vertexShader,
          fragmentShader: m.fragmentShader,
          side: T.DoubleSide,
        }),
      );
      batch.frustumCulled = false;
      // Reuse the gallery depth pass to avoid shading the many nested
      // surfaces inside the optical stack. Omit it from the shadow pass.
      this.depths.push(installDepthPass(batch));
      batch.children[0].layers.set(1);
      this.batches.set(c, batch);
      this.scene.add(batch);
    }
    // Orthographic projection of each real silhouette, including the open
    // centres of rings. Lifted pieces cast a broader, fainter shadow.
    this.cast = new T.ShaderMaterial({
      side: T.DoubleSide,
      uniforms: { uMoves: { value: tex } },
      vertexShader: `
        attribute float articleIndex;
        uniform highp sampler2D uMoves;
        varying vec2 density;
        void main(){
          int i=int(articleIndex);
          mat4 pose=mat4(texelFetch(uMoves,ivec2(0,i),0),texelFetch(uMoves,ivec2(1,i),0),texelFetch(uMoves,ivec2(2,i),0),texelFetch(uMoves,ivec2(3,i),0));
          vec4 pt=pose*vec4(position,1.);
          float h=max(0.,pt.z);
          float fade=texelFetch(uMoves,ivec2(4,i),0).x;
          if(fade>=.999){gl_Position=vec4(2.,2.,2.,1.);return;}
          pt.xy+=vec2(.115,-.19)*min(h,57.);
          float contact=exp(-.04*h);
          density=vec2(.77*contact,(1.-contact)*(.15+.31*contact))*(1.-fade);
          gl_Position=projectionMatrix*viewMatrix*pt;
          gl_Position.xy*=.94;
        }`,
      fragmentShader: `varying vec2 density;
        void main(){gl_FragColor=vec4(density,0.,1.);}`,
    });
    this.surface = new T.Mesh(
      new T.PlaneGeometry(2, 2),
      new T.ShaderMaterial({
        depthWrite: false,
        depthTest: false,
        uniforms: { map: { value: this.shadow.texture }, uFade: { value: 1 } },
        vertexShader: `varying vec2 st;
        void main(){st=uv;gl_Position=vec4(position.xy,1.,1.);}`,
        fragmentShader: `
        varying vec2 st;
        uniform sampler2D map;
        uniform float uFade;
        void main(){
          vec2 uv=st*.94+.03;
          // Preserve the fine contact line of a resting ring. A part high
          // above the tray only contributes to the broad penumbra.
          vec2 soft=textureLod(map,uv,4.36).rg;
          float s=.18*textureLod(map,uv,0.62).r+.27*textureLod(map,uv,1.46).r+.29*textureLod(map,uv,2.86).r+.26*soft.r;
          s+=.28*soft.g+.43*textureLod(map,uv,5.39).g+.29*textureLod(map,uv,6.14).g;
          vec3 base=vec3(.967,.97,.978)-.036*dot(st-.57,st-.57)-.014*(1.-st.y);
          gl_FragColor=vec4(base-vec3(.489,.47,.427)*s*uFade,1.);
        }`,
      }),
    );
    this.surface.frustumCulled = false;
    this.surface.renderOrder = -10;
    this.scene.add(this.surface);
    this.camera.position.set(0, 0, 2680);
  }
  use(plan: Step[]) {
    this.active = new Set(plan.map((s) => s.component));
  }
  update(article: Article, pose: T.Matrix4, fade: number, highlight: boolean) {
    const i = 20 * this.ids.get(article)!;
    pose.toArray(this.data, i);
    this.data[i + 16] = fade;
    this.data[i + 17] = Number(highlight);
  }
  draw(renderer: T.WebGLRenderer) {
    for (const [c, batch] of this.batches) {
      batch.visible =
        this.active.has(c) && c.articles.some((a) => this.data[20 * this.ids.get(a)! + 16] < 0.999);
    }
    this.transforms.needsUpdate = true;
    const { scene, camera, shadow } = this;
    const { width, height } = renderer.domElement;
    const scale = Math.min(1, 1664 / Math.max(width, height));
    const w = Math.max(1, Math.round(width * scale)),
      h = Math.max(1, Math.round(height * scale));
    if (shadow.width !== w || shadow.height !== h) shadow.setSize(w, h);
    camera.layers.disable(1);
    this.surface.visible = false;
    scene.overrideMaterial = this.cast;
    const target = renderer.getRenderTarget();
    try {
      renderer.setRenderTarget(shadow);
      renderer.render(scene, camera);
    } finally {
      renderer.setRenderTarget(target);
      this.surface.visible = true;
      camera.layers.enable(1);
      scene.overrideMaterial = null;
    }
    renderer.render(scene, camera);
  }
  dispose() {
    this.transforms.dispose();
    this.shadow.dispose();
    this.cast.dispose();
    this.surface.geometry.dispose();
    this.surface.material.dispose();
    for (const m of this.batches.values()) {
      m.geometry.dispose();
      m.material.dispose();
    }
    for (const m of this.depths) m.dispose();
    this.depths.length = 0;
    this.active.clear();
    this.batches.clear();
    this.ids.clear();
    this.scene.clear();
  }
}
