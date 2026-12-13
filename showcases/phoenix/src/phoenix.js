// Camera controls adapted from the Living Room viewer for Phoenix in Flight. See credits.txt.
import { vaneStrands } from './vane-strands.js';
import { loadBird, loadGuides, unpack } from './assets.js';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import flight from './flight.json';
import { studioEnvironment, studioScene } from './studio.js';
import { baseColourSampler } from './guides.js';
import { makeFormulaPoints } from './formulaLook.js';
import { CLIP_SECONDS, T_PER_SECOND, featherPhase } from './motion.js';
import { phoenixFormulaSamples } from './formula.js';
import { loadShedMeshes } from './shed-feathers.js';
import { createPhoenixFire } from './fire.js';
import { buildFlightBarbs } from './flight-barbs.js';
import { buildFeatherGroom } from './feather-groom.js';
import { incandescentPlumage } from './incandescent-plumage.js';
import { installPlumageSurface } from './plumage-surface.js';
import { nightScene } from './night-scene.js';
import { createTailRig } from './tail-rig.js';

const stage = document.querySelector('#stage');
const canvas = document.querySelector('#comparison');
const status = document.querySelector('#status');
const time = document.querySelector('#time');
const phase = document.querySelector('#phase');
const play = document.querySelector('#play');
const displayMode = document.querySelector('#display-mode');
const feathers = document.querySelector('#feathers');
const fireButton = document.querySelector('#fire');
const viewButtons = [...document.querySelectorAll('[data-view]')];
const renderPlane = document.querySelector('.render-plane');
const detail = document.querySelector('#model-detail');
const message = document.querySelector('#viewer-message');
const panelToggle = document.querySelector('#panel-toggle');
panelToggle.onclick = () => {
  const collapsed = document.querySelector('#app').toggleAttribute('data-panel-collapsed');
  panelToggle.setAttribute('aria-expanded', !collapsed);
  panelToggle.textContent = collapsed ? 'Show panel' : 'Hide panel';
};

const quality = document.querySelector('#quality');
const controlsPanel = document.querySelector('#controls');
const mobile = matchMedia('(pointer: coarse)').matches;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const yieldToView = () => new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));

function failed(reason) {
  stage.ariaBusy = 'false';
  controlsPanel.disabled = true;
  status.dataset.error = '';
  status.textContent = 'The 3D view is unavailable.';
  message.hidden = false;
  message.querySelector('p').textContent = reason;
}

function cardPalette(map) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1024;
  canvas.getContext('2d').drawImage(map.image, 0, 0, canvas.width, canvas.height);
  const palette = map.clone();
  palette.source = new THREE.TextureSource(canvas);
  return palette;
}

function makeSkinnedEdges(mesh, proxy, indices) {
  const { position, skinIndex, skinWeight } = proxy.attributes;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', position);
  geometry.setAttribute('skinIndex', skinIndex);
  geometry.setAttribute('skinWeight', skinWeight);
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  const material = new THREE.ShaderMaterial({
    defines: { USE_SKINNING: 1 },
    uniforms: {
      bindMatrix: { value: mesh.bindMatrix }, bindMatrixInverse: { value: mesh.bindMatrixInverse },
      boneTexture: { value: null }, uColor: { value: new THREE.Color(0x62d5eb) },
    },
    vertexShader: `
      #include <skinning_pars_vertex>
      void main() {
        #include <skinbase_vertex>
        #include <begin_vertex>
        #include <skinning_vertex>
        gl_Position = projectionMatrix * modelViewMatrix * vec4(transformed, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 uColor;
      void main() {
        gl_FragColor = vec4(uColor, .78);
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false,
  });
  const wire = new THREE.LineSegments(geometry, material);
  wire.name = 'Skinned model feature edges';
  wire.matrixAutoUpdate = wire.frustumCulled = false;
  wire.renderOrder = 2;
  return wire;
}

async function start() {
  const context = canvas.getContext('webgl2', { antialias: true, alpha: true, powerPreference: 'high-performance' });
  if (!context || !(context.getExtension('EXT_color_buffer_float') || context.getExtension('EXT_color_buffer_half_float'))) {
    failed('This scene needs WebGL 2 with floating-point color support. Try a different browser or enable hardware acceleration.');
    return;
  }
  const renderer = new THREE.WebGLRenderer({ canvas, context, antialias: true });
  const pixelRatio = Math.min(devicePixelRatio, mobile ? 1.5 : 2);
  renderer.setPixelRatio(pixelRatio);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.95;
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 16);
  const preference = new URLSearchParams(location.search).get('quality');
  const canLoadFull = renderer.capabilities.maxTextureSize >= 8192;
  const conserve = mobile || navigator.connection?.saveData || navigator.deviceMemory <= 4
    || ['slow-2g','2g','3g'].includes(navigator.connection?.effectiveType);
  const wantFull = canLoadFull && (preference === 'full' || (preference !== 'light' && !conserve));
  const { root, mesh, fly } = await loadBird(false);
  const proxy = mesh.geometry;
  mesh.frustumCulled = false;
  const scene = studioScene(root);
  const studioLights = scene.children.filter(object => object.isLight);
  const { dome, lights: nightLights } = nightScene(scene);
  scene.background.setHex(0x0a1625);
  scene.environment = studioEnvironment(renderer);
  scene.environmentIntensity = 0.7;
  const fireLight = { value: 0 };
  const points = Object.values(phoenixFormulaSamples()).map(part => makeFormulaPoints(part, part.cfg, {
    alpha: Math.max(part.alpha, .52), size: 2.1 * renderer.getPixelRatio(), color: 0xccadff, overlay: true,
  }));
  // Build the overlay before adding the dense skin-only tail grid.
  const helper = new THREE.SkeletonHelper(root);
  helper.frustumCulled = false;
  helper.material.vertexColors = false;
  helper.material.color.set(0xa1ff93);
  helper.material.depthTest = helper.material.depthWrite = false;
  helper.material.toneMapped = false;
  helper.material.transparent = true;
  helper.renderOrder = 3;

  const tailRig = createTailRig(mesh, fly);
  const { clip } = tailRig;
  const mixer = new THREE.AnimationMixer(root);
  mixer.clipAction(clip).play();
  let texturedMaterial = mesh.material;
  let heated, poseSurface, featherLayer, groom, barbs, filaments, fire, rigScene;
  const wireDepth = mesh.clone(false);
  wireDepth.geometry = proxy;
  wireDepth.matrixAutoUpdate = false;
  wireDepth.name = 'Wireframe self-occlusion';
  wireDepth.material = new THREE.MeshBasicMaterial({
    colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
  });
  function technicalScene(...objects) {
    const layer = new THREE.Scene();
    layer.background = scene.background;
    layer.add(dome.clone(), ...objects);
    return layer;
  }
  let wire, wireScene;
  const formulaScene = technicalScene(...points);

  // Fixed bounds include the entire moving silhouette sampled every 250 ms.
  const projection = Object.fromEntries(Object.entries(flight.projections).map(([name, pose]) => {
    const normal = new THREE.Vector3().fromArray(pose.direction);
    const right = new THREE.Vector3(0, 1, 0).cross(normal).normalize();
    const up = new THREE.Vector3().crossVectors(normal, right);
    const bounds = new THREE.Box2(new THREE.Vector2(...pose.min), new THREE.Vector2(...pose.max));
    return [name, { normal, right, up, bounds }];
  }));
  const v = new THREE.Vector3();
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = .18;
  controls.rotateSpeed = .65;
  controls.zoomToCursor = true;
  controls.minZoom = .4;
  controls.maxZoom = 16;
  controls.addEventListener('change', requestFrame);
  let t = 0;
  let elapsed = 0;
  let view = 'three-quarter';
  let playing = false;
  let mode = 'model';
  const isOn = button => button.getAttribute('aria-pressed') === 'true';
  let aspect;
  let last;
  let animationFrame = null;
  const size = new THREE.Vector2();
  const center = new THREE.Vector2();

  function fitView() {
    const { normal, up, bounds } = projection[view];
    bounds.getCenter(center);
    bounds.getSize(size);
    if (Math.abs(normal.y) < .65) {
      // Reserve negative space for the wake and feathers falling below the bird.
      const wake = v.set(-1.05, -1.22, 0);
      const bottom = Math.min(wake.dot(up), bounds.min.y);
      center.y = (bounds.max.y + bottom) * .5;
      size.y = bounds.max.y - bottom;
    }
    const half = Math.max(size.y, size.x / aspect) / 1.76;
    camera.left = -half * aspect; camera.right = half * aspect;
    camera.top = half; camera.bottom = -half;
    camera.updateProjectionMatrix();
  }

  // Camera input follows the standalone showcase's preset / canvas key pattern.
  function applyView(name) {
    // Consume pending drag/pan inertia before replacing the pose.
    controls.enableDamping = false;
    controls.update();
    controls.enableDamping = true;
    view = name;
    fitView();
    const { normal, right, up } = projection[view];
    controls.target.copy(right).multiplyScalar(center.x).addScaledVector(up, center.y);
    camera.position.copy(controls.target).addScaledVector(normal, 4);
    camera.zoom = 1;
    camera.updateProjectionMatrix();
    controls.update();
  }

  function setView(name) {
    applyView(name);
    for (const button of viewButtons) button.setAttribute('aria-pressed', button.dataset.view === name);
    requestFrame();
  }

  function cameraKeys(event) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    switch (event.key) {
      case 'Home': setView(view); break;
      case 'ArrowLeft': controls.rotateLeft(.045); break;
      case 'ArrowRight': controls.rotateLeft(-.045); break;
      case 'ArrowUp': controls.rotateUp(.035); break;
      case 'ArrowDown': controls.rotateUp(-.035); break;
      case '+': case '=': controls.dollyIn(.9); break;
      case '-': case '_': controls.dollyOut(.9); break;
      default: return;
    }
    event.preventDefault();
  }

  function drawModel(clipTime, includeShed, shedTime) {
    if (!fire) {
      renderer.render(scene, camera);
      return;
    }
    const burning = isOn(fireButton);
    const showFeathers = isOn(feathers);
    featherLayer.group.visible = showFeathers || burning;
    featherLayer.plumage.visible = barbs.mesh.visible = showFeathers;
    fireLight.value = +burning;
    poseSurface(clipTime, showFeathers);
    if (showFeathers) {
      const density = canvas.height*camera.zoom/(camera.top-camera.bottom);
      barbs.setTime(clipTime,density);
      filaments.visible = barbs.mesh.material.opacity > 0;
      groom.setTime(clipTime,density);
    }
    fire.shed.update(includeShed && featherLayer.group.visible, burning, shedTime, camera);
    mesh.material = burning ? heated.material : texturedMaterial;
    if (burning) heated.setTime(clipTime);
    scene.environmentIntensity = burning ? .16 : .7;
    for (const light of studioLights) light.visible = !burning;
    nightLights.visible = burning;
    if (burning) fire.draw(elapsed);
    else renderer.render(scene, camera);
  }

  function render(includeShed = true, shedTime = t) {
    const clipTime = featherPhase(t);
    if (mode !== 'formula') mixer.setTime(clipTime);
    switch (mode) {
      case 'model':
        drawModel(clipTime, includeShed, shedTime);
        break;
      case 'wireframe':
        root.updateMatrixWorld(true);
        wire.matrix.copy(mesh.matrixWorld);
        wireDepth.matrix.copy(mesh.matrixWorld);
        wire.matrixWorldNeedsUpdate = wireDepth.matrixWorldNeedsUpdate = true;
        if (!mesh.skeleton.boneTexture) mesh.skeleton.computeBoneTexture();
        wire.material.uniforms.boneTexture.value = mesh.skeleton.boneTexture;
        renderer.render(wireScene, camera);
        break;
      case 'rigging':
        root.updateMatrixWorld(true);
        fire.shed.update(false, false, shedTime, camera, includeShed);
        renderer.render(rigScene, camera);
        break;
      case 'formula':
        for (const point of points) point.material.uniforms.uT.value = clipTime * T_PER_SECOND;
        renderer.render(formulaScene, camera);
        break;
    }
    time.value = t;
    phase.value = `${t.toFixed(3)} s`;
  }

  function resize() {
    const width = renderPlane.clientWidth;
    const height = renderPlane.clientHeight;
    if (!width || !height) return;
    const ratio = Math.min(pixelRatio, Math.sqrt((mobile ? 1500000 : 8500000) / (width * height)));
    if (ratio !== renderer.getPixelRatio()) renderer.setPixelRatio(ratio);
    renderer.setSize(width, height, false);
    fire?.resize();
    aspect = width / height;
    fitView();
    render();
  }

  for (const button of viewButtons) button.onclick = () => setView(button.dataset.view);
  canvas.addEventListener('keydown', cameraKeys);
  function setMode(value) {
    mode = value;
    feathers.disabled = fireButton.disabled = mode !== 'model';
  }

  setMode('model');
  displayMode.querySelector('[value=model]').checked = true;
  displayMode.onchange = event => {
    setMode(event.target.value);
    render();
  };
  for (const button of [feathers, fireButton]) {
    button.onclick = () => {
      button.setAttribute('aria-pressed', !isOn(button));
      render();
    };
  }
  function requestFrame() {
    if (!document.hidden && !context.isContextLost() && !status.hasAttribute('data-error') && animationFrame === null) animationFrame = requestAnimationFrame(tick);
  }

  function tick(now) {
    if (status.hasAttribute('data-error')) return;
    if (playing) {
      elapsed += Math.max(0, now - last) / 1000;
      t = elapsed % CLIP_SECONDS;
      last = now;
    }
    // Camera-only frames run the full composite at the current clip time.
    const moving = controls.update();
    render();
    animationFrame = null;
    if (playing || moving) requestFrame();
  }

  function setPlaying(value) {
    playing = value;
    play.textContent = playing ? 'Pause' : 'Play';
    if (playing) {
      last = performance.now();
      requestFrame();
    }
  }
  play.onclick = () => setPlaying(!playing);
  time.oninput = () => {
    setPlaying(false);
    t = elapsed = Number(time.value);
    requestFrame();
  };

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      cancelAnimationFrame(animationFrame);
      animationFrame = null;
    } else {
      last = performance.now();
      requestFrame();
    }
  });
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    setPlaying(false);
    failed('Graphics memory ran low. Reload the page to try again with the lighter model.');
    quality.href = '?quality=light';
    quality.textContent = 'Reload with the lighter model';
    quality.hidden = false;
  });
  aspect = renderPlane.clientWidth / renderPlane.clientHeight;
  setView(view);
  resize();
  new ResizeObserver(resize).observe(renderPlane);
  message.hidden = true;
  controlsPanel.disabled = false;
  const effects = [...displayMode.querySelectorAll('input'), feathers, fireButton];
  for (const button of effects) button.disabled = true;
  status.textContent = wantFull ? 'Loading high detail, feathers and fire…' : 'Loading feathers and fire…';
  if (!reducedMotion) setPlaying(true);
  await yieldToView();

  const detailed = async () => {
    const [bird, mapping] = await Promise.all([
      loadBird(true), unpack(new URL('../assets/full.bin.gz', import.meta.url)),
    ]);
    return { bird, anchors: new Uint16Array(mapping) };
  };
  const [shedMeshes, cards, roots, edges, upgrade] = await Promise.all([
    loadShedMeshes(), loadGuides(), unpack(new URL('../assets/roots.bin.gz', import.meta.url)),
    unpack(new URL('../assets/edges.bin.gz', import.meta.url)),
    wantFull ? detailed().catch(() => null) : null,
  ]);
  if (context.isContextLost()) return;
  const full = !!upgrade;
  status.textContent = 'Fitting the plumage…';
  const surface = full ? upgrade.bird.mesh : mesh;
  const sampleColour = baseColourSampler(cardPalette(surface.material.map));
  const events = flight.events.map(event => ({
    ...event, origin: new THREE.Vector3().fromArray(event.origin), velocity: new THREE.Vector3().fromArray(event.velocity),
  }));
  await yieldToView();
  barbs = await buildFlightBarbs(mesh, proxy, mixer, cards, sampleColour, fireLight, tailRig.bindSample, yieldToView);
  if (context.isContextLost()) return;
  tailRig.bindGeometry(proxy);
  if (full) tailRig.bindGeometry(surface.geometry);
  wire = makeSkinnedEdges(mesh, proxy, new Uint16Array(edges));
  wireScene = technicalScene(wireDepth, wire);
  filaments = vaneStrands(wireDepth, sampleColour, barbs.mesh.material);
  barbs.mesh.add(filaments);
  await yieldToView();
  // The two skins share the same joint order. The visible surface supplies
  // the triangle at every groom root, including on the inside of the elbows.
  surface.skeleton = mesh.skeleton;
  groom = buildFeatherGroom(root, surface, sampleColour, fireLight, barbs.lag,
    new Uint16Array(roots), upgrade?.anchors);
  featherLayer = { group: new THREE.Group(), plumage: groom.group, events };
  status.textContent = 'Lighting the scene…';
  await yieldToView();
  if (full) {
    // Upload the large maps separately from compiling and drawing the effects.
    // Keep the preview available until the new surface is ready to draw.
    renderer.initTexture(surface.material.map);
    await yieldToView();
    if (context.isContextLost()) return;
    renderer.initTexture(surface.material.normalMap);
    renderer.initTexture(surface.material.roughnessMap);
    await yieldToView();
    if (context.isContextLost()) return;
    for (const texture of new Set([texturedMaterial.map, texturedMaterial.normalMap, texturedMaterial.roughnessMap])) {
      texture.dispose();
      texture.image.close?.();
    }
    texturedMaterial.dispose();
    mesh.geometry = surface.geometry;
    mesh.material = texturedMaterial = surface.material;
  }
  heated = incandescentPlumage(texturedMaterial);
  poseSurface = installPlumageSurface(mesh, [texturedMaterial, heated.material], fireLight);
  featherLayer.group.add(barbs.mesh, groom.group);
  mesh.add(featherLayer.group);
  fire = createPhoenixFire(renderer, scene, camera, mesh, root, mixer, featherLayer, shedMeshes, full, mobile);
  rigScene = technicalScene(helper, fire.shed.guide);
  fire.resize();
  for (const button of effects) button.disabled = false;
  setMode(mode);
  last = performance.now();
  render();
  if (context.isContextLost()) return;
  stage.ariaBusy = 'false';
  const triangles = new Intl.NumberFormat('en-US').format(mesh.geometry.index.count / 3);
  status.textContent = (wantFull && !full ? 'High detail unavailable. ' : '')
    + (full ? 'High detail' : 'Lightweight model') + ' · ' + triangles + ' triangles';
  detail.textContent = mesh.skeleton.bones.length + ' bones · 4-second flight · ' + (full ? '8K color' : '2K color');
  detail.hidden = false;
  if (canLoadFull) {
    quality.href = full ? '?quality=light' : '?quality=full';
    quality.textContent = full ? 'Reload with the lighter model' : 'Reload in high detail (41 MB more)';
    quality.hidden = false;
  }
}

start().catch(() => {
  failed('The phoenix could not load. Check your connection and reload the page.');
});
