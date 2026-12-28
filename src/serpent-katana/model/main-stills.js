// Stills, film frames and loop views: the pure picture functions the render scripts call.
import { setPalette } from './spirit/shader.js';
import { VIEWS } from './views.js';
import { POSES } from './poses.js';

export function makeStills(ctx) {
  const {
    renderer, sword, spirit, scene, coil, film,
    render, gathered, resize,
  } = ctx;
  const stillState = v => ({
    time: v.time, glint: v.glint, studio: v.studio,
    saya: v.saya, swordX: v.swordX, camera: v,
    light: v.light, rake: v.rake, frost: v.frost,
    fx: v.fx && { time: v.time, ...v.fx },
    soul: { time: v.time, ...v.soul },
    spirit: v.spirit === 'none' ? null : POSES[v.spirit](v.time),
  });
  const setup = ss => {
    if (renderer.getPixelRatio() !== ss) {
      renderer.setPixelRatio(ss);
      resize(innerWidth, innerHeight);
    }
  };
  const grabCanvas = (w, h) => {
    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    const g = out.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(renderer.domElement, 0, 0, w, h);
    return out;
  };
  const grab = (w, h) =>
    grabCanvas(w, h).toDataURL('image/png');
  function still(
    name, ss = 1.5, n = 12, over = {},
  ) {
    setPalette('ice');
    setup(ss);
    const v = { ...VIEWS[name], ...over };
    gathered(k => v.film !== undefined
      ? { ...film.state(v.film + k / 30), ...(v.camera && { camera: v.camera }) }
      : stillState({ ...v, time: v.time }), n);
    return grab(
      innerWidth, innerHeight,
    );
  }
  const loopURL = (
    t, view = 'hero', ss = 1, n = 12, blur = 1,
  ) => {
    setPalette('ice');
    setup(ss);
    gathered(k => coil.loop(t + k / 30 * blur, view), n);
    return grab(
      innerWidth, innerHeight,
    );
  };
  function frame(t, ss = 1, n = 0) {
    setup(ss);
    if (n) gathered(k => film.state(Math.max(0, t + k / 30)), n);
    else render(film.state(t));
  }
  const frameURL = (
    t, ss = 1, n = 12, type = 'image/png',
  ) => {
    frame(t, ss, n);
    const c = grabCanvas(innerWidth, innerHeight);
    return c.toDataURL(type, .97);
  };
  const pose = state => {
    const s = state.saya;
    sword.saya.visible = !!s;
    if (s) sword.setSaya(...s);
    sword.sword.position.x =
      state.swordX ?? 0;
    if (state.spirit) spirit.update(state.spirit);
    scene.updateMatrixWorld(true);
  };
  return {
    stillState, grab, grabCanvas, still, setup,
    loopURL, frame, frameURL, pose,
  };
}
