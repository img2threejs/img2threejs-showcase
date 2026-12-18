import * as THREE from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { PocketRadioModel } from './createPocketRadioModel';
import { parts } from './radioParts';

export interface RadioStage {
  surface: 'viewer' | 'workbench';
  renderer: { domElement: HTMLCanvasElement };
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  selectPartFromHit: (hit: THREE.Object3D) => void;
}

const { degToRad, clamp } = THREE.MathUtils;
const sweep = degToRad(parts.tuner.travel[1] - parts.tuner.travel[0]);

// Both outputs use the same local +Y/+Z convention as the core study. Only the
// reproducible comparison camera uses its roll and off-axis film gate.
export function radioReviewCamera(root: THREE.Group, view: 'fixed' | 'grille' | 'tuner') {
  const fixed = view === 'fixed', grille = view === 'grille';
  const xyz: [number, number, number] = fixed ? [0, 0, 0] : grille ? [-24, -8, 20] : [40, 4, 22];
  const target = new THREE.Vector3(...xyz);
  const yaw = degToRad(fixed ? -16.666 : grille ? 0 : -14);
  const elevation = degToRad(fixed ? 36.381 : grille ? 0 : 16);
  const distance = fixed ? 393.555 : grille ? 58 : 122;
  const position = new THREE.Vector3().setFromSphericalCoords(distance, Math.PI / 2 - elevation, yaw).add(target);
  const camera = new THREE.PerspectiveCamera(fixed ? 17.084 : 32, 830 / 565, 0.01, 1000);
  camera.position.copy(root.localToWorld(position));
  camera.lookAt(root.localToWorld(target));
  if (fixed) {
    camera.rotateZ(degToRad(7.377));
    camera.setViewOffset(830, 565, 5.644, 0.648, 830, 565);
  }
  return { camera, target };
}

export function mountRadioInteraction(viewer: RadioStage, radio: PocketRadioModel): () => void {
  const { renderer, camera, controls } = viewer;
  if (viewer.surface !== 'viewer' || !controls.enabled) return () => {};
  const canvas = renderer.domElement;
  const stage = canvas.parentElement!;
  const panel = document.createElement('section');
  panel.className = 'pocket-radio-panel';
  panel.setAttribute('aria-label', 'Radio controls');
  const style = document.createElement('style');
  style.textContent = `
    .pocket-radio-panel{position:absolute;z-index:4;inset:7.35rem auto auto max(1rem,env(safe-area-inset-left));
      width:min(18rem,calc(100% - 2rem));box-sizing:border-box;padding:.65rem .75rem .75rem;
      background:#101b18;color:#f2eee2;border:1px solid #52645b;border-radius:.75rem;
      font:500 .8rem/1.25 system-ui,sans-serif}
    .pocket-radio-readout,.pocket-radio-actions{display:flex;align-items:center;justify-content:space-between;gap:.4rem}
    .pocket-radio-readout output{color:#c6d6c9;font-variant-numeric:tabular-nums}
    .pocket-radio-panel input{display:block;margin:0;width:100%;height:1.75rem;accent-color:#97c3a8;cursor:pointer}
    .pocket-radio-panel button{border:1px solid #60776a;border-radius:.4rem;padding:.45rem .45rem;
      min-height:2.25rem;color:inherit;background:#1e3229;white-space:nowrap;font:inherit;cursor:pointer}
    .pocket-radio-panel button:hover{background:#29483a}
    .pocket-radio-panel button:focus-visible,.pocket-radio-panel input:focus-visible,.pocket-radio-license:focus-visible{
      outline:2px solid #d5e9be;outline-offset:2px}
    @media (max-width:560px){.pocket-radio-panel{inset-block-start:6.95rem}.pocket-radio-panel button{min-height:2.75rem}}
  `;
  const range = document.createElement('input');
  range.id = 'pocket-radio-tune';
  range.type = 'range';
  range.min = '0';
  range.max = '100';
  range.step = '1';
  const readout = document.createElement('output');
  readout.setAttribute('aria-hidden', 'true');
  const label = document.createElement('label');
  label.className = 'pocket-radio-readout';
  label.htmlFor = range.id;
  label.append('Tune', readout);
  const reset = document.createElement('button');
  reset.type = 'button';
  reset.textContent = 'Reset tuning';
  const inspect = document.createElement('button');
  inspect.type = 'button';
  inspect.textContent = 'Inspect grille';
  inspect.setAttribute('aria-pressed', 'false');
  const actions = document.createElement('div');
  actions.className = 'pocket-radio-actions';
  actions.append(reset, inspect);
  panel.append(style, label, range, actions);
  stage.append(panel);
  const license = document.createElement('a');
  license.className = 'btn pocket-radio-license';
  license.href = new URL('./LICENSE.txt', import.meta.url).href;
  license.textContent = 'Core study license and port credits';
  license.target = '_blank';
  license.rel = 'noopener noreferrer';
  const credits = stage.parentElement?.querySelector('.demo-source-links');
  (credits ?? panel).append(license);

  const listeners = new AbortController();
  const signal = listeners.signal;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const setDetail = (value: number) => {
    radio.setDetail(clamp(value, 0, 1));
    const percent = String(Math.round(radio.detail * 100));
    range.value = percent;
    range.setAttribute('aria-valuetext', `${percent}% of travel`);
    readout.value = `${percent}%`;
  };
  setDetail(radio.detail);
  range.addEventListener('input', () => setDetail(range.valueAsNumber / 100), { signal });
  reset.addEventListener('click', () => setDetail(0), { signal });

  let whole: { position: THREE.Vector3; target: THREE.Vector3; fov: number } | undefined;
  let cameraFrame = 0;
  inspect.addEventListener('click', () => {
    cancelAnimationFrame(cameraFrame);
    const from = { position: camera.position.clone(), target: controls.target.clone(), fov: camera.fov };
    const close = !whole;
    const shot = close ? radioReviewCamera(radio.root, 'grille') : undefined;
    const next = shot ? { position: shot.camera.position, target: shot.target, fov: shot.camera.fov } : whole!;
    whole = close ? from : undefined;
    inspect.textContent = close ? 'Whole radio' : 'Inspect grille';
    inspect.setAttribute('aria-pressed', String(close));
    const place = (t: number) => {
      controls.target.lerpVectors(from.target, next.target, t);
      camera.position.lerpVectors(from.position, next.position, t);
      camera.fov = THREE.MathUtils.lerp(from.fov, next.fov, t);
      camera.updateProjectionMatrix();
      controls.update();
    };
    if (reduced.matches) place(1);
    else {
      const start = performance.now();
      const advance = (now: number) => {
        const t = clamp((now - start) / 220, 0, 1);
        place(1 - (1 - t) ** 3);
        if (t < 1) cameraFrame = requestAnimationFrame(advance);
      };
      cameraFrame = requestAnimationFrame(advance);
    }
  }, { signal });

  let drag: {
    id: number;
    hit: THREE.Object3D;
    x: number;
    y: number;
    tuning: boolean;
    angle: number | undefined;
    orbitEnabled: boolean;
  } | undefined;
  const withinClickSlop = (event: PointerEvent, start: { x: number; y: number }) =>
    Math.hypot(event.clientX - start.x, event.clientY - start.y) <= 4;
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const plane = new THREE.Plane();
  const normal = new THREE.Vector3();
  const point = new THREE.Vector3();
  const cast = (event: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    ndc.set((event.clientX - rect.left) / rect.width * 2 - 1, 1 - (event.clientY - rect.top) / rect.height * 2);
    ray.setFromCamera(ndc, camera);
  };
  const angleAtRay = () => {
    if (!ray.ray.intersectPlane(plane, point)) return;
    radio.knob.parent!.worldToLocal(point).sub(radio.knob.position);
    if (point.x ** 2 + point.y ** 2 > 0.04) return Math.atan2(point.y, point.x);
  };
  const belongsToKnob = (object: THREE.Object3D) => {
    for (let part: THREE.Object3D | null = object; part; part = part.parent) if (part === radio.knob) return true;
    return false;
  };
  const claim = (event: PointerEvent) => {
    event.stopPropagation();
    if (event.cancelable) event.preventDefault();
  };
  const finish = () => {
    if (!drag) return;
    const { id, orbitEnabled } = drag;
    drag = undefined;
    controls.enabled = orbitEnabled;
    if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
  };
  const capture = { capture: true, signal };
  // The ancestor capture phase wins over BOTH the OrbitControls and viewer inspector down handlers.
  stage.addEventListener('pointerdown', event => {
    if (event.target !== canvas) return;
    if (drag) { claim(event); return; }
    cancelAnimationFrame(cameraFrame);
    if (!event.isPrimary || event.button !== 0) return;
    radio.root.updateWorldMatrix(true, true);
    camera.updateMatrixWorld();
    cast(event);
    const hit = ray.intersectObject(radio.root, true).find(({ object }) => object.visible && !object.userData.isHighlight);
    if (!hit || !belongsToKnob(hit.object)) return;
    claim(event);
    normal.set(0, 0, 1).transformDirection(radio.knob.matrixWorld);
    point.set(0, 0, parts.tuner.crownDepth - 0.5);
    plane.setFromNormalAndCoplanarPoint(normal, radio.knob.localToWorld(point));
    drag = {
      id: event.pointerId, hit: hit.object, x: event.clientX, y: event.clientY,
      tuning: false, angle: angleAtRay(), orbitEnabled: controls.enabled,
    };
    canvas.setPointerCapture(event.pointerId);
    controls.enabled = false;
  }, capture);
  stage.addEventListener('pointermove', event => {
    if (!drag || event.pointerId !== drag.id) return;
    claim(event);
    if (!drag.tuning) {
      if (withinClickSlop(event, drag)) return;
      // Once tuning starts, returning to the press point cannot turn it back into a click.
      drag.tuning = true;
    }
    cast(event);
    const next = angleAtRay();
    if (next !== undefined && drag.angle !== undefined) {
      const delta = next - drag.angle;
      setDetail(radio.detail - Math.atan2(Math.sin(delta), Math.cos(delta)) / sweep);
    }
    drag.angle = next;
  }, capture);
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
    stage.addEventListener(type, event => {
      if (!drag || event.pointerId !== drag.id) return;
      claim(event);
      const { hit } = drag;
      const select = event.type === 'pointerup' && !drag.tuning && withinClickSlop(event, drag);
      finish();
      if (select) viewer.selectPartFromHit(hit);
    }, capture);
  }
  window.addEventListener('blur', finish, { signal });
  return () => {
    finish();
    listeners.abort();
    cancelAnimationFrame(cameraFrame);
    license.remove();
    panel.remove();
  };
}
