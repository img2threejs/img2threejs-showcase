import * as THREE from 'three';
import { noiseVolume, BOX, fireVert, fireFrag, sparkVert, sparkFrag } from './fire-shader.js';
import { createSparkGeometry } from './fire-sparks.js';
import { makeFireLights, updateFireLights } from './fire-lights.js';

// The volume is marched into its own target at 0.7 of the picture size, then
// laid over the picture with a 3x3 tent filter. The depth pass is what stops
// the fire at the weapon's surface.
const VOLUME_SCALE = .7;

// A back-sided box: the camera is always inside it, so every pixel marches out.
function createVolumeMesh(uniforms, offset) {
  const size = BOX.max.clone().sub(BOX.min);
  const geo = new THREE.BoxGeometry(size.x, size.y, size.z);
  geo.translate(...BOX.min.clone().add(BOX.max).multiplyScalar(.5).toArray());
  const mat = new THREE.ShaderMaterial({
    uniforms, vertexShader: fireVert, fragmentShader: fireFrag,
    side: THREE.BackSide, transparent: true, depthTest: false, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.position.copy(offset);
  return mesh;
}

// Premultiplied 3x3 tent filter: the volume target is dither-free, and the tent
// softens the step edges. Centre .25, four edge samples .125, four diagonals .0625.
function createCompositeQuad(texture) {
  const mat = new THREE.ShaderMaterial({
    uniforms: { t: { value: texture } },
    vertexShader: /* glsl */`
      varying vec2 v;
      void main() { v = uv; gl_Position = vec4(position.xy, 0., 1.); }
    `,
    fragmentShader: /* glsl */`
      uniform sampler2D t;
      varying vec2 v;
      void main() {
        vec2 e = .8 / vec2(textureSize(t, 0));
        vec4 c = texture2D(t, v) * .25;
        for (int i = 0; i < 4; i++) {
          vec2 d = i < 2 ? vec2(float(i) * 2. - 1., 0.) : vec2(0., float(i) * 2. - 5.);
          c += texture2D(t, v + d * e) * .125 + texture2D(t, v + vec2(d.x - d.y, d.x + d.y) * e) * .0625;
        }
        gl_FragColor = c;
      }
    `,
    transparent: true, depthTest: false, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  quad.frustumCulled = false;
  quad.renderOrder = 5;
  return quad;
}

// Additive ribbons; they share the volume's uniforms so they follow time and heat.
function createSparkMesh(uniforms) {
  const mat = new THREE.ShaderMaterial({
    uniforms, vertexShader: sparkVert, fragmentShader: sparkFrag,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
  });
  const mesh = new THREE.Mesh(createSparkGeometry(), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 6;
  return mesh;
}

export function createFire({ renderer, scene, weapon }) {
  const group = new THREE.Group(), off = weapon.group.position;
  group.position.copy(off);

  // Depth target: the weapon alone, drawn with a plain material, so the volume
  // can stop at the first opaque surface. The backdrop is marked noDepth.
  const rt = new THREE.WebGLRenderTarget(4, 4, { depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType) });
  const basic = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const sz = new THREE.Vector2();

  // Shared uniforms: the volume and the sparks are both driven by the same
  // time, heat and mouth position.
  const mouth = weapon.anchors.mouth.clone();
  const u = {
    uN: { value: noiseVolume() }, uD: { value: rt.depthTexture },
    uRes: { value: new THREE.Vector2() }, uCam: { value: new THREE.Vector3() },
    uFwd: { value: new THREE.Vector3() }, uLo: { value: BOX.min }, uHi: { value: BOX.max },
    uMouth: { value: mouth }, uTime: { value: 0 }, uHeat: { value: 0 },
    uOpen: { value: 0 }, uNear: { value: .05 }, uFar: { value: 60 },
  };

  // The volume is rendered on its own, then composited over the real picture.
  const volScene = new THREE.Scene();
  volScene.add(createVolumeMesh(u, off));
  const vt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false });
  const clr = new THREE.Color();

  group.add(createCompositeQuad(vt.texture));
  group.add(createSparkMesh(u));

  // Light from the fire: in front of the mouth, inside the throat, above the neck, at the cylinder gap
  const lights = makeFireLights(group);

  return {
    group,
    update(time, { heat, action, camera }) {
      renderer.getDrawingBufferSize(sz);
      if (rt.width !== sz.x || rt.height !== sz.y) rt.setSize(sz.x, sz.y);
      const fw = Math.round(sz.x * VOLUME_SCALE), fh = Math.round(sz.y * VOLUME_SCALE);
      if (vt.width !== fw || vt.height !== fh) vt.setSize(fw, fh);
      u.uRes.value.set(fw, fh);

      camera.updateMatrixWorld();
      u.uCam.value.setFromMatrixPosition(camera.matrixWorld).sub(off);
      camera.getWorldDirection(u.uFwd.value);
      u.uNear.value = camera.near;
      u.uFar.value = camera.far;
      u.uTime.value = time;
      u.uHeat.value = heat;
      u.uOpen.value = Math.sin(Math.PI * action);

      updateFireLights(lights, time, heat);

      // Depth pass: weapon only, no shadows, no backdrop, fire hidden.
      const bgc = scene.background, su = renderer.shadowMap.autoUpdate, old = renderer.getRenderTarget();
      group.visible = false;
      scene.background = null;
      scene.overrideMaterial = basic;
      renderer.shadowMap.autoUpdate = false;
      const hid = [];
      scene.traverse(o => { if (o.userData.noDepth && o.visible) { o.visible = false; hid.push(o); } });
      renderer.setRenderTarget(rt);
      renderer.clear();
      renderer.render(scene, camera);
      renderer.getClearColor(clr);
      const ca = renderer.getClearAlpha();
      renderer.setClearColor(0, 0);
      renderer.setRenderTarget(vt);
      renderer.clear();
      renderer.render(volScene, camera);
      renderer.setClearColor(clr, ca);
      renderer.setRenderTarget(old);
      scene.overrideMaterial = null;
      scene.background = bgc;
      renderer.shadowMap.autoUpdate = su;
      group.visible = true;
      hid.forEach(o => o.visible = true);
    },
    // The volume scene and its targets are private to this module, so it frees them itself.
    dispose() {
      for (const root of [volScene, group]) root.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); });
      basic.dispose();
      u.uN.value.dispose();
      rt.depthTexture.dispose();
      rt.dispose();
      vt.dispose();
    },
  };
}
