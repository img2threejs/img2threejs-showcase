import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { Palette } from './types';

/** Final grade: chromatic fringe, vignette, film grain and the cinematic letterbox. */
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uVignette: { value: 0.9 },
    uGrain: { value: 0.05 },
    uAberration: { value: 0.0015 },
    uFlash: { value: 0 },
    uFlashColor: { value: new THREE.Color('#fff4e0') },
    uLetterbox: { value: 0.1 },
    uAspect: { value: 16 / 9 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime, uVignette, uGrain, uAberration, uFlash, uLetterbox, uAspect;
    uniform vec3 uFlashColor;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec2 c = vUv - 0.5;
      float r2 = dot(c, c);
      vec2 off = c * uAberration * (1.0 + r2 * 6.0);
      vec3 col;
      col.r = texture2D(tDiffuse, vUv + off).r;
      col.g = texture2D(tDiffuse, vUv).g;
      col.b = texture2D(tDiffuse, vUv - off).b;
      float vig = smoothstep(0.95, 0.18, length(c * vec2(uAspect * 0.62, 1.0)) * uVignette);
      col *= mix(0.42, 1.0, vig);
      col += uFlashColor * uFlash;
      float g = hash(vUv * vec2(1920.0, 1080.0) + fract(uTime * 7.13) * 91.0) - 0.5;
      col += g * uGrain;
      float bar = step(vUv.y, uLetterbox) + step(1.0 - uLetterbox, vUv.y);
      col = mix(col, vec3(0.0), bar);
      gl_FragColor = vec4(col, 1.0);
    }`,
};

const SkyShader = {
  vertexShader: /* glsl */ `
    varying vec3 vDir;
    void main() { vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
  fragmentShader: /* glsl */ `
    uniform vec3 uTop, uMid, uBottom, uHalo;
    uniform vec3 uHaloDir;
    uniform float uTime;
    varying vec3 vDir;
    float h(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
    void main() {
      vec3 d = normalize(vDir);
      float y = d.y;
      vec3 col = y > 0.0 ? mix(uMid, uTop, smoothstep(0.0, 0.75, y)) : mix(uMid, uBottom, smoothstep(0.0, -0.6, y));
      float halo = pow(max(dot(d, normalize(uHaloDir)), 0.0), 6.0);
      col += uHalo * halo * 0.85;
      // faint drifting nebula banding so the void never reads as a flat fill
      float band = sin(d.x * 7.0 + d.y * 3.0 + uTime * 0.05) * sin(d.z * 5.0 - d.y * 4.0 - uTime * 0.04);
      col += uHalo * 0.05 * band;
      // sparse star specks
      vec3 q = floor(d * 220.0);
      float s = step(0.9965, h(q));
      col += vec3(s) * 0.35 * smoothstep(-0.2, 0.6, y);
      gl_FragColor = vec4(col, 1.0);
    }`,
};

export interface Engine {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  composer: EffectComposer;
  bloom: UnrealBloomPass;
  grade: ShaderPass;
  key: THREE.DirectionalLight;
  rim: THREE.DirectionalLight;
  fill: THREE.HemisphereLight;
  sky: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  motes: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>;
  streaks: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  setSize(w: number, h: number): void;
  applyPalette(a: Palette, b: Palette, t: number): void;
  tick(time: number, dt: number, whoosh: number, camera: THREE.PerspectiveCamera): void;
  render(): void;
}

/** Palettes are authored in 'studio' units; this maps them to the scene's physical light scale. */
const LIGHT_SCALE = 0.58;
const colA = new THREE.Color();
const colB = new THREE.Color();
const mixHex = (a: string, b: string, t: number, out: THREE.Color) => out.copy(colA.set(a)).lerp(colB.set(b), t);

export function createEngine(canvas: HTMLCanvasElement, opts: { pixelRatio: number }): Engine {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(opts.pixelRatio);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.42;
  scene.fog = new THREE.FogExp2('#05060a', 0.012);

  const camera = new THREE.PerspectiveCamera(35, 16 / 9, 0.01, 400);

  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(150, 48, 24),
    new THREE.ShaderMaterial({
      ...SkyShader,
      uniforms: {
        uTop: { value: new THREE.Color() },
        uMid: { value: new THREE.Color() },
        uBottom: { value: new THREE.Color() },
        uHalo: { value: new THREE.Color() },
        uHaloDir: { value: new THREE.Vector3(0, 0.2, -1) },
        uTime: { value: 0 },
      },
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    }),
  );
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  scene.add(sky);

  const fill = new THREE.HemisphereLight('#bcd3ff', '#2a1a10', 0.35);
  const key = new THREE.DirectionalLight('#fff1dc', 2.6);
  key.position.set(4, 6, 5);
  const rim = new THREE.DirectionalLight('#9fc6ff', 2.2);
  rim.position.set(-5, 3, -6);
  scene.add(fill, key, rim);

  // Dust motes: slow drifting specks that catch the light and give the void depth.
  const MOTES = 700;
  const mp = new Float32Array(MOTES * 3);
  const mseed = new Float32Array(MOTES);
  for (let i = 0; i < MOTES; i++) {
    const r = 2 + Math.random() * 12;
    const th = Math.random() * Math.PI * 2;
    mp[i * 3] = Math.cos(th) * r;
    mp[i * 3 + 1] = (Math.random() - 0.5) * 10;
    mp[i * 3 + 2] = Math.sin(th) * r;
    mseed[i] = Math.random();
  }
  const mg = new THREE.BufferGeometry();
  mg.setAttribute('position', new THREE.BufferAttribute(mp, 3));
  const dot = document.createElement('canvas');
  dot.width = dot.height = 64;
  const dg = dot.getContext('2d')!;
  const grd = dg.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.3, 'rgba(255,255,255,0.4)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  dg.fillStyle = grd;
  dg.fillRect(0, 0, 64, 64);
  const dotTex = new THREE.CanvasTexture(dot);
  const motes = new THREE.Points(
    mg,
    new THREE.PointsMaterial({
      size: 0.05,
      map: dotTex,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      color: '#ffe8c4',
      sizeAttenuation: true,
    }),
  );
  motes.frustumCulled = false;
  scene.add(motes);

  // Thread streaks: radial lines that rush past the camera during a transition ("whoosh").
  const STREAKS = 260;
  const sp = new Float32Array(STREAKS * 6);
  const sdata: { a: number; r: number; z: number; len: number; spd: number }[] = [];
  for (let i = 0; i < STREAKS; i++) {
    sdata.push({ a: Math.random() * Math.PI * 2, r: 0.3 + Math.random() * 2.6, z: Math.random(), len: 0.4 + Math.random() * 1.6, spd: 0.6 + Math.random() });
  }
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  const streaks = new THREE.LineSegments(
    sg,
    new THREE.LineBasicMaterial({ color: '#ffe2b8', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  streaks.frustumCulled = false;
  streaks.renderOrder = 20;
  scene.add(streaks);

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(512, 512), 0.4, 0.5, 1.05);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const grade = new ShaderPass(GradeShader);
  composer.addPass(grade);

  const tmpV = new THREE.Vector3();
  const fwd = new THREE.Vector3();
  const up = new THREE.Vector3();
  const right = new THREE.Vector3();

  return {
    renderer,
    scene,
    camera,
    composer,
    bloom,
    grade,
    key,
    rim,
    fill,
    sky,
    motes,
    streaks,
    setSize(w, h) {
      renderer.setSize(w, h, false);
      composer.setSize(w, h);
      bloom.setSize(w / 2, h / 2);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      grade.uniforms.uAspect.value = w / h;
      // keep a 2.39:1 frame inside any window
      const target = 2.39;
      const aspect = w / h;
      grade.uniforms.uLetterbox.value = aspect < target ? Math.min(0.14, (1 - aspect / target) / 2) : 0;
    },
    applyPalette(a, b, t) {
      const u = sky.material.uniforms;
      mixHex(a.sky[0], b.sky[0], t, u.uTop.value);
      mixHex(a.sky[1], b.sky[1], t, u.uMid.value);
      mixHex(a.sky[2], b.sky[2], t, u.uBottom.value);
      mixHex(a.halo, b.halo, t, u.uHalo.value);
      mixHex(a.fog, b.fog, t, (scene.fog as THREE.FogExp2).color);
      mixHex(a.key[0], b.key[0], t, key.color);
      key.intensity = (a.key[1] + (b.key[1] - a.key[1]) * t) * LIGHT_SCALE;
      mixHex(a.rim[0], b.rim[0], t, rim.color);
      rim.intensity = (a.rim[1] + (b.rim[1] - a.rim[1]) * t) * LIGHT_SCALE;
      mixHex(a.accent, b.accent, t, motes.material.color);
      renderer.toneMappingExposure = (a.exposure ?? 1) + ((b.exposure ?? 1) - (a.exposure ?? 1)) * t;
      bloom.strength = ((a.bloom ?? 0.55) + ((b.bloom ?? 0.55) - (a.bloom ?? 0.55)) * t) * 0.7;
    },
    tick(time, dt, whoosh, cam) {
      sky.material.uniforms.uTime.value = time;
      sky.position.copy(cam.position);
      grade.uniforms.uTime.value = time;
      // motes drift and loosely follow the camera so they always surround it
      const pos = mg.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < MOTES; i++) {
        const s = mseed[i];
        let y = pos.getY(i) + dt * (0.04 + s * 0.06);
        if (y > 5) y -= 10;
        pos.setY(i, y);
        pos.setX(i, pos.getX(i) + Math.sin(time * 0.3 + s * 40) * dt * 0.05);
      }
      pos.needsUpdate = true;
      motes.position.set(cam.position.x * 0.6, cam.position.y * 0.6, cam.position.z * 0.6);

      const sm = streaks.material;
      sm.opacity = Math.min(1, whoosh) * 0.85;
      streaks.visible = whoosh > 0.01;
      if (streaks.visible) {
        cam.getWorldDirection(fwd);
        up.copy(cam.up).applyQuaternion(cam.quaternion).normalize();
        right.crossVectors(fwd, up).normalize();
        up.crossVectors(right, fwd).normalize();
        const arr = sg.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < STREAKS; i++) {
          const d = sdata[i];
          d.z -= dt * d.spd * (0.6 + whoosh * 3.2);
          if (d.z < 0) d.z += 1;
          const depth = 0.4 + d.z * 9;
          const len = d.len * (0.4 + whoosh * 2.2);
          const ox = Math.cos(d.a) * d.r * (0.4 + depth * 0.25);
          const oy = Math.sin(d.a) * d.r * (0.4 + depth * 0.25);
          tmpV.copy(cam.position).addScaledVector(fwd, depth).addScaledVector(right, ox).addScaledVector(up, oy);
          arr.setXYZ(i * 2, tmpV.x, tmpV.y, tmpV.z);
          tmpV.addScaledVector(fwd, len);
          arr.setXYZ(i * 2 + 1, tmpV.x, tmpV.y, tmpV.z);
        }
        arr.needsUpdate = true;
      }
    },
    render() {
      composer.render();
    },
  };
}
