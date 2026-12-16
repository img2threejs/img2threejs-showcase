import * as THREE from 'three';
import type { Viewer } from '../../scene';

const { degToRad, radToDeg } = THREE.MathUtils;
const fixed = new THREE.Vector3(Math.sin(degToRad(-59.54)), 0, Math.cos(degToRad(-59.54)));
const poses = {
  Fixed: { target: [0, 0, 0], yaw: -59.54, elevation: 0, distance: 182.3 },
  Grip: { target: [-22, 6, 8], yaw: -68, elevation: 20, distance: 104 },
  Optics: { target: [0, 0, 20], yaw: -26, elevation: 16, distance: 92 },
} as const;
type View = keyof typeof poses;

export function mountZoomLensControls(viewer: Viewer, setDetail: (detail: number) => void,
  setPrepare: (prepare: (() => void) | undefined) => void): () => void {
  const { camera, controls, renderer } = viewer;
  const host = renderer.domElement.parentElement!;
  const group = document.createElement('div');
  group.className = 'zoom-lens-controls';
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', 'Lens controls');
  const style = document.createElement('style');
  style.textContent = `
      .zoom-lens-controls{position:absolute;z-index:1;left:max(.75rem,env(safe-area-inset-left));bottom:5.25rem;
        width:min(24rem,calc(100% - 1.5rem));box-sizing:border-box;padding:.65rem .82rem .72rem;
        color:#eff3f8;background:#20262e;border:1px solid #677384;border-radius:.65rem;
        font:500 .8rem/1.36 system-ui,sans-serif;text-align:left;user-select:none}
      .zoom-lens-controls label{display:flex;align-items:center;justify-content:space-between;gap:.6rem;font-weight:650}
      .zoom-lens-controls output{color:#c0cdda;font-variant-numeric:tabular-nums}
      .zoom-lens-controls input{display:block;width:100%;min-height:44px;margin:0;accent-color:#b4cbec;cursor:ew-resize}
      .zoom-lens-views{display:grid;grid-template-columns:1fr 1fr 1fr 1.35fr;gap:.3rem}
      .zoom-lens-views button{min-width:44px;min-height:44px;padding:0 .22rem;border:1px solid #677384;
        border-radius:.3rem;color:inherit;background:#2b3542;font:inherit;cursor:pointer}
      .zoom-lens-views button[aria-pressed=true]{color:#131d2a;background:#c3d5ed;border-color:#c3d5ed;font-weight:700}
      .zoom-lens-controls :is(button,input,a):focus-visible{outline:2px solid #f6d488;outline-offset:2px}
      .zoom-lens-controls p{margin:.5rem 0 0;color:#d8e0eb}
      .zoom-lens-controls a{color:#d6e5fd;text-underline-offset:.2em}
      .zoom-lens-controls a,.zoom-lens-controls [aria-live]{display:block;margin-top:.28rem}
      .zoom-lens-controls [aria-live]:empty{margin:0}
      @media (600px < width <= 960px) { .zoom-lens-controls{bottom:auto;top:7.1rem} }
      @media (max-width:600px) { .zoom-lens-controls{bottom:7.2rem} }
      @media (max-height:520px) { .zoom-lens-controls{top:auto;bottom:4.4rem;width:min(20rem,calc(100% - 1.5rem))} }
      @media (hover:none) and (orientation:landscape) and (max-height:520px) {
        .demo-page:has(.zoom-lens-controls) #demo-hint{top:.75rem;right:.75rem;bottom:auto;left:auto;transform:none}
      }
  `;
  const slider = document.createElement('input');
  slider.id = 'zoom-lens-lift';
  slider.type = 'range';
  slider.min = '0';
  slider.max = '1';
  slider.step = '0.01';
  const output = document.createElement('output');
  output.htmlFor.add(slider.id);
  output.setAttribute('aria-hidden', 'true');
  const label = document.createElement('label');
  label.htmlFor = slider.id;
  label.append('Lift the cap', output);
  const actions = document.createElement('div');
  actions.className = 'zoom-lens-views';
  const button = (text: string) => {
    const element = document.createElement('button');
    element.type = 'button';
    element.textContent = text;
    actions.append(element);
    return element;
  };
  const buttons = { Fixed: button('Fixed'), Grip: button('Grip'), Optics: button('Optics') };
  const reset = button('Reset lens');
  const disclosure = document.createElement('p');
  disclosure.textContent = 'An authored VELUN zoom study. The exterior was informed by a public photograph; '
    + 'the glass shapes, coatings, iris, hidden mount details and cap travel are illustrative. Physical scale is unknown.';
  const credits = document.createElement('a');
  credits.textContent = 'Credits and license';
  credits.target = '_blank';
  credits.rel = 'noopener noreferrer';
  credits.href = new URL('./NOTICE.txt', import.meta.url).href;
  const note = document.createElement('span');
  note.setAttribute('aria-live', 'polite');
  note.setAttribute('aria-atomic', 'true');
  group.append(style, label, slider, actions, disclosure, credits, note);
  const events = new AbortController();
  const listen = { signal: events.signal };
  // An extracted consumer can supply a sized, statically positioned host.
  const originalPosition = host.style.position;
  if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
  host.append(group);

  // With no subject to fit, Viewer keeps a constant authored baseline across resizes.
  // Fixed fits through its projection below; a second dolly would compound that fit.
  viewer.fitToViewport([]);

  let view: View = 'Fixed';
  let detail = 0;
  let savedDetail: number | undefined;
  let width = 1, height = 1;
  let framedWidth = 0, framedHeight = 0, framedWeight = -1;
  const direction = new THREE.Vector3();

  function applyDetail(t: number) {
    detail = t;
    setDetail(t);
    slider.valueAsNumber = t;
    const value = t === 0 ? 'Seated' : t === 1 ? 'Clear' : `${Math.round(t * 100)}% lifted`;
    output.value = value;
    slider.setAttribute('aria-valuetext', `Cap ${value.toLowerCase()}`);
  }

  // The host updates OrbitControls immediately before this hook. Reapply roll only to the fixed
  // framing, and ease both roll and offset away as the camera orbits from the authored direction.
  function prepare() {
    if (view !== 'Fixed') return;
    const turned = direction.copy(camera.position).sub(controls.target).angleTo(fixed);
    const weight = 1 - Math.min(1, Math.max(0, turned - 1e-6) / 1.2);
    camera.rotateZ(degToRad(31.03) * weight);
    if (width !== framedWidth || height !== framedHeight || weight !== framedWeight) {
      framedWidth = width;
      framedHeight = height;
      framedWeight = weight;
      const scale = Math.min(width / 840, height / 735);
      camera.fov = radToDeg(2 * Math.atan(Math.tan(degToRad(31.77 / 2)) * height / (scale * 735)));
      // On tall phones, use the portrait space above the dock without shrinking the lens.
      const portraitLift = window.innerWidth <= 600 && height > 520 ? Math.max(0, height - width * 1.3) * .33 : 0;
      camera.setViewOffset(width, height, -9.36 * scale * weight, 20.85 * scale * weight + portraitLift, width, height);
    }
  }

  function readSize() {
    width = Math.max(1, host.clientWidth);
    height = Math.max(1, host.clientHeight);
  }

  const closeupScale = () => Math.max(1, height / width);
  function resize() {
    const oldScale = closeupScale();
    readSize();
    if (view === 'Fixed' || viewer.isolated) return;
    const scale = closeupScale();
    if (scale === oldScale) return;
    // Keep the chosen close-up and the visitor's zoom ratio, without reselecting a pose.
    camera.position.sub(controls.target).multiplyScalar(scale / oldScale).add(controls.target);
    controls.maxDistance = poses[view].distance * scale * 2.5;
    camera.far = Math.max(camera.far, controls.maxDistance + 100);
    camera.updateProjectionMatrix();
  }

  function cameraTo(next: View) {
    readSize();
    const { yaw, elevation, distance, target } = poses[next];
    const a = degToRad(yaw), e = degToRad(elevation);
    // Flush pending drag deltas before changing the absolute pose, including a mid-drag reset.
    const damping = controls.enableDamping;
    controls.enableDamping = false;
    controls.update();
    controls.enableDamping = damping;
    camera.clearViewOffset();
    framedWeight = -1;
    camera.aspect = width / height;
    camera.fov = next === 'Fixed' ? 31.77 : 32;
    camera.zoom = 1;
    controls.target.set(target[0], target[1], target[2]);
    const radius = next === 'Fixed' ? distance : distance * closeupScale();
    controls.minDistance = next === 'Fixed' ? 36.75 : 15.75;
    controls.maxDistance = radius * 2.5;
    camera.far = Math.max(camera.far, controls.maxDistance + 100);
    camera.position.copy(controls.target).addScaledVector(
      direction.set(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)), radius);
    controls.update();
    camera.updateProjectionMatrix();
    prepare();
  }

  function select(next: View) {
    view = next;
    if (next === 'Optics') {
      savedDetail ??= detail;
      applyDetail(1);
      note.textContent = 'Cap lifted to show the glass and iris.';
    } else {
      if (savedDetail !== undefined) applyDetail(savedDetail);
      savedDetail = undefined;
      note.textContent = '';
    }
    for (const name of Object.keys(buttons) as View[]) buttons[name].setAttribute('aria-pressed', String(name === next));
    cameraTo(next);
  }

  for (const name of Object.keys(buttons) as View[]) buttons[name].addEventListener('click', () => select(name), listen);
  slider.addEventListener('input', () => {
    savedDetail = undefined;
    note.textContent = '';
    applyDetail(slider.valueAsNumber);
  }, listen);
  reset.addEventListener('click', () => {
    savedDetail = undefined;
    applyDetail(0);
    select('Fixed');
  }, listen);
  for (const event of ['pointerdown', 'pointermove', 'pointerup', 'wheel', 'keydown']) {
    group.addEventListener(event, e => e.stopPropagation(), listen);
  }
  const size = new ResizeObserver(resize);
  size.observe(host);
  setPrepare(prepare);
  applyDetail(0);
  select('Fixed');

  return () => {
    setPrepare(undefined);
    size.disconnect();
    events.abort();
    group.remove();
    host.style.position = originalPosition;
  };
}
