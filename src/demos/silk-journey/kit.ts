import * as THREE from 'three';

/* ------------------------------------------------------------------------------------------------
 * Shared helpers for the Silk Journey stages: easing, seeded randomness, the dissolve / colour-wave
 * material patch that every stage transition relies on, and a few procedural geometry builders.
 * Everything here is code-only: no textures, models or fonts are fetched.
 * ---------------------------------------------------------------------------------------------- */

export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Remaps p from [a, b] to [0, 1], clamped. */
export const seg = (p: number, a: number, b: number) => clamp01((p - a) / (b - a));
export const smooth = (t: number) => t * t * (3 - 2 * t);
export const smoother = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
export const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
export const easeInCubic = (t: number) => t * t * t;
export const backOut = (t: number, s = 1.70158) => 1 + (s + 1) * Math.pow(t - 1, 3) + s * Math.pow(t - 1, 2);
/** Springy overshoot that settles at 1: the "bounce" used when parts land or materials change. */
export const elasticOut = (t: number) => {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return Math.pow(2, -9 * t) * Math.sin((t * 10 - 0.75) * ((2 * Math.PI) / 3.2)) + 1;
};
/** A damped kick 0 → peak → 0, for squash-and-stretch on material changes. */
export const kick = (t: number) => (t <= 0 || t >= 1 ? 0 : Math.sin(t * Math.PI * 3) * Math.exp(-4 * t));

export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ---------------------------------------- Material FX ---------------------------------------- */

/** Uniforms shared by every material of one stage, driven by the director during transitions. */
export interface StageFx {
  uDissolve: { value: number };
  uEdgeColor: { value: THREE.Color };
  uNoiseScale: { value: number };
}

/** Per-material colour wave: a noisy front that sweeps a new pigment / finish across a surface. */
export interface Wave {
  uWaveFront: { value: number };
  uWaveDir: { value: THREE.Vector3 };
  uWaveColor: { value: THREE.Color };
  uWaveMix: { value: number };
  uWaveGlow: { value: number };
  uWaveWidth: { value: number };
}

export function makeFx(edge = '#ffd9a0', noiseScale = 3.2): StageFx {
  return {
    uDissolve: { value: 0 },
    uEdgeColor: { value: new THREE.Color(edge) },
    uNoiseScale: { value: noiseScale },
  };
}

export function makeWave(color: THREE.ColorRepresentation, dir: [number, number, number] = [0, 1, 0]): Wave {
  return {
    uWaveFront: { value: -10 },
    uWaveDir: { value: new THREE.Vector3(...dir).normalize() },
    uWaveColor: { value: new THREE.Color(color) },
    uWaveMix: { value: 0 },
    uWaveGlow: { value: 1 },
    uWaveWidth: { value: 0.08 },
  };
}

const NOISE_GLSL = /* glsl */ `
varying vec3 vSilkWorld;
uniform float uDissolve;
uniform vec3 uEdgeColor;
uniform float uNoiseScale;
uniform float uWaveFront;
uniform vec3 uWaveDir;
uniform vec3 uWaveColor;
uniform float uWaveMix;
uniform float uWaveGlow;
uniform float uWaveWidth;
float silkHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float silkNoise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(silkHash(i + vec3(0,0,0)), silkHash(i + vec3(1,0,0)), f.x),
                 mix(silkHash(i + vec3(0,1,0)), silkHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(silkHash(i + vec3(0,0,1)), silkHash(i + vec3(1,0,1)), f.x),
                 mix(silkHash(i + vec3(0,1,1)), silkHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float silkFbm(vec3 p) { return 0.55 * silkNoise(p) + 0.3 * silkNoise(p * 2.13 + 7.1) + 0.15 * silkNoise(p * 4.7 + 3.3); }
`;

/**
 * Patches a built-in lit material with (a) a noise dissolve that burns away with a glowing edge and
 * (b) an optional colour wave. Works with instancing. The patch is identical for every material, so
 * three.js compiles it once per material type.
 */
export function fxPatch<M extends THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial | THREE.MeshLambertMaterial | THREE.MeshBasicMaterial>(
  material: M,
  fx: StageFx,
  wave: Wave = makeWave('#ffffff'),
): M {
  const m = material as M & { userData: { wave?: Wave; fx?: StageFx } };
  m.userData.wave = wave;
  m.userData.fx = fx;
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, fx, wave);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSilkWorld;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        {
          vec4 silkWp = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            silkWp = instanceMatrix * silkWp;
          #endif
          vSilkWorld = (modelMatrix * silkWp).xyz;
        }`,
      );
    const hasEmissive = shader.fragmentShader.includes('#include <emissivemap_fragment>');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + NOISE_GLSL)
      .replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>
        float silkN = silkFbm(vSilkWorld * uNoiseScale);
        float silkEdge = 0.0;
        if (uDissolve > 0.0005) {
          float d = uDissolve * 1.08 - 0.04;
          if (silkN < d) discard;
          silkEdge = 1.0 - smoothstep(0.0, 0.07, silkN - d);
        }
        float silkS = dot(vSilkWorld, uWaveDir) + (silkN - 0.5) * 0.35;
        float silkWaveMix = (1.0 - smoothstep(uWaveFront - uWaveWidth, uWaveFront + uWaveWidth, silkS)) * uWaveMix;
        float silkWaveEdge = exp(-abs(silkS - uWaveFront) * 26.0) * uWaveGlow * step(0.001, uWaveMix);`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        diffuseColor.rgb = mix(diffuseColor.rgb, uWaveColor, silkWaveMix);`,
      );
    if (hasEmissive) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        totalEmissiveRadiance += uEdgeColor * silkEdge * 2.4 + uWaveColor * silkWaveEdge * 0.7;`,
      );
    } else {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `outgoingLight += uEdgeColor * silkEdge * 2.4 + uWaveColor * silkWaveEdge * 0.7;
        #include <opaque_fragment>`,
      );
    }
  };
  m.customProgramCacheKey = () => 'silk-fx-v1';
  return material;
}

/* --------------------------------------- Material kit ---------------------------------------- */

export interface MaterialKit {
  fx: StageFx;
  /** Satin-like silk: physical sheen + soft specular. */
  silk(color: THREE.ColorRepresentation, opts?: Partial<THREE.MeshPhysicalMaterialParameters>, wave?: Wave): THREE.MeshPhysicalMaterial;
  std(color: THREE.ColorRepresentation, opts?: Partial<THREE.MeshPhysicalMaterialParameters>, wave?: Wave): THREE.MeshPhysicalMaterial;
  glow(color: THREE.ColorRepresentation, intensity?: number, opts?: Partial<THREE.MeshStandardMaterialParameters>): THREE.MeshStandardMaterial;
  glass(color: THREE.ColorRepresentation, opts?: Partial<THREE.MeshPhysicalMaterialParameters>): THREE.MeshPhysicalMaterial;
}

export function materialKit(fx: StageFx): MaterialKit {
  return {
    fx,
    silk(color, opts = {}, wave) {
      return fxPatch(
        new THREE.MeshPhysicalMaterial({
          color,
          roughness: 0.42,
          metalness: 0,
          sheen: 1,
          sheenRoughness: 0.32,
          sheenColor: new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.55),
          specularIntensity: 0.6,
          side: THREE.DoubleSide,
          ...opts,
        }),
        fx,
        wave,
      );
    },
    std(color, opts = {}, wave) {
      return fxPatch(new THREE.MeshPhysicalMaterial({ color, roughness: 0.6, metalness: 0, ...opts }), fx, wave);
    },
    glow(color, intensity = 2, opts = {}) {
      return fxPatch(
        new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: intensity, roughness: 0.5, ...opts }),
        fx,
      );
    },
    glass(color, opts = {}) {
      return fxPatch(
        new THREE.MeshPhysicalMaterial({
          color,
          roughness: 0.18,
          metalness: 0,
          transmission: 0,
          transparent: true,
          opacity: 0.32,
          depthWrite: false,
          side: THREE.DoubleSide,
          clearcoat: 1,
          clearcoatRoughness: 0.1,
          ...opts,
        }),
        fx,
      );
    },
  };
}

/* ------------------------------------------- Geometry ---------------------------------------- */

export function tube(points: THREE.Vector3[], radius: number, tubular = 64, radial = 8, closed = false) {
  const curve = new THREE.CatmullRomCurve3(points, closed, 'centripetal');
  return new THREE.TubeGeometry(curve, tubular, radius, radial, closed);
}

export function lathe(profile: [number, number][], segments = 48) {
  return new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segments);
}

/** Smooth lathe from a few control points (radius, height). */
export function smoothLathe(ctrl: [number, number][], samples = 40, segments = 48) {
  const curve = new THREE.SplineCurve(ctrl.map(([r, y]) => new THREE.Vector2(r, y)));
  const pts = curve.getPoints(samples).map((p) => new THREE.Vector2(Math.max(0.0001, p.x), p.y));
  return new THREE.LatheGeometry(pts, segments);
}

/** Heart-shaped mulberry leaf outline with a serrated margin, in the XY plane, tip at +Y. */
export function leafShape(size = 1, teeth = 26, serration = 0.035) {
  const shape = new THREE.Shape();
  const N = 160;
  for (let i = 0; i <= N; i++) {
    const t = (i / N) * Math.PI * 2;
    // cardioid-ish leaf: wide base lobes, pointed tip
    const s = Math.sin(t);
    const c = Math.cos(t);
    let x = 0.62 * s * (1 - 0.18 * c);
    let y = -0.55 * c + 0.18 * Math.abs(s) * c - 0.05;
    const tip = Math.pow(Math.max(0, -c), 6);
    y -= tip * 0.35;
    x *= 1 - tip * 0.6;
    const base = Math.pow(Math.max(0, c), 10);
    y += base * 0.12;
    const tooth = 1 + serration * Math.abs(Math.sin(t * teeth * 0.5)) * (1 - base);
    x *= tooth;
    y *= tooth;
    if (i === 0) shape.moveTo(x * size, -y * size);
    else shape.lineTo(x * size, -y * size);
  }
  return shape;
}

/** Bends a flat (XY) geometry along Z with a gentle cup and a mid-rib fold, in place. */
export function cupLeaf(geo: THREE.BufferGeometry, cup = 0.12, fold = 0.18) {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    pos.setZ(i, pos.getZ(i) + cup * (x * x + y * y * 0.3) + fold * Math.abs(x) - 0.05 * y * y);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

export function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, srgb = true) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext('2d')!);
  const tex = new THREE.CanvasTexture(canvas);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** Applies `fn` to every patched material under `root`. */
export function eachWave(root: THREE.Object3D, fn: (w: Wave, m: THREE.Material) => void) {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.material) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) if (m.userData.wave) fn(m.userData.wave as Wave, m);
  });
}

/** A soft radial disc used as a fake contact shadow / glow pool. */
export function glowDisc(color: THREE.ColorRepresentation, radius: number, opacity = 0.5, additive = false) {
  const tex = canvasTexture(128, 128, (g) => {
    const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.45, 'rgba(255,255,255,0.35)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 128, 128);
  });
  const mat = new THREE.MeshBasicMaterial({
    color,
    map: tex,
    transparent: true,
    opacity,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.userData.fadeOpacity = opacity;
  return mesh;
}
