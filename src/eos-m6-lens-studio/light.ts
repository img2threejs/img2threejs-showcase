import vertex from './shaders/finish.vert.glsl?raw';
import fragment from './shaders/finish.frag.glsl?raw';
import traceVS from './shaders/trace.vert.glsl?raw';
import traceFS from './shaders/trace.frag.glsl?raw';
import * as T from 'three';
import type { Finish } from './archive';
import type { Assembly, Joint } from './parts';
import { optics } from './parts';
import { RearDisplay } from './display';

/** Calibrated display swatches. A few surfaces depart from the neutral glTF
 * fallback. Finish, machining and occlusion remain independent controls. */
function swatches(palette: Finish[]) {
  const data = new Float32Array(256 * 2 * 4);
  function layer(i: number, c: number[], rough?: number, metal?: number) {
    data.set([c[0] / 255, c[1] / 255, c[2] / 255, rough ?? palette[i][3]], 4 * i);
    data[1024 + i * 4] = metal ?? palette[i][4];
  }
  palette.forEach((p, i) => layer(i, p));
  const tint = (keys: number[], value: number, rough?: number, metal?: number, blue = 3) => {
    for (const i of keys) layer(i, [value, value + blue * 0.13, value + blue], rough, metal);
  };
  tint([0, 2, 28, 41], 39, 0.54, 0.04, 4);
  tint([1], 13, 0.77, 0.01, 3);
  tint([3], 23, 0.63, 0.05);
  tint([4, 6, 12, 23, 24], 174, 0.34, 0.747, 4);
  tint([5, 14, 15, 22, 56], 192, 0.218, 0.92, 5);
  tint([17, 19, 20], 164, 0.235, 0.85, 4);
  tint([18, 21], 199, 0.255, 0.89, 5);
  tint([7, 11], 23, 0.35, 0.25, 3);
  tint([8, 27], 14, 0.57, 0.05, 3);
  tint([29, 46, 47, 48], 32, 0.42, 0.18);
  layer(40, [211, 14, 32]);
  tint([50], 105, 0.27, 0.84);
  tint([51, 52], 175, 0.212, 0.97);
  layer(53, [229, 162, 62], 0.22, 0.8);
  tint([55, 71, 72], 214, 0.43, 0.12);
  tint([58, 59, 60, 61, 62, 65, 66, 67, 68, 69], 33, 0.38, 0.26, 3);
  tint([63], 60, 0.2, 0.82);
  tint([64], 34, 0.32, 0.47);
  tint([73, 74, 75, 76, 77, 78, 79, 80, 81, 82, 83, 84, 88, 89], 41, 0.32, 0.29, 4);
  tint([9, 10, 49, 105, 116, 118], 230, 0.57, 0.02, 1);
  tint([107], 15, 0.68, 0.02, 2);
  tint([108, 109], 28, 0.315, 0.35);
  tint([112], 23, 0.24, 0.55);
  tint([113], 35, 0.36, 0.15);
  tint([115], 38, 0.48, 0.025);
  layer(111, [207, 7, 27], 0.245, 0.36);
  layer(119, [232, 31, 43], 0.5, 0.02);
  layer(127, [26, 28, 36], 0.29, 0.24);
  layer(125, [31, 39, 47], 0.17, 0.48);
  const t = new T.DataTexture(data, 256, 2, T.RGBAFormat, T.FloatType);
  t.needsUpdate = true;
  return t;
}

export class StudioLight {
  readonly display = new RearDisplay();
  edge = { value: new T.Vector4(-300, 0, 0, 1) };
  context = { value: new T.Vector4(1, 0, 1, 0) };
  view = { value: 0 };
  readonly trace: T.ShaderMaterial;
  private readonly shared;
  constructor(palette: Finish[], pebble: T.Texture, satin: T.Texture, ink: T.Texture) {
    this.shared = {
      swatches: { value: swatches(palette) },
      uLeather: { value: pebble },
      uSatin: { value: satin },
      uInk: { value: ink },
      uDisplay: this.display.pixels,
      uBacklight: this.display.backlight,
      uPass: this.edge,
      uContext: this.context,
      uView: this.view,
    };
    this.trace = new T.ShaderMaterial({
      vertexShader: traceVS,
      fragmentShader: traceFS,
      uniforms: { uPass: this.edge },
      transparent: true,
      wireframe: true,
      side: T.DoubleSide,
      depthWrite: false,
      forceSinglePass: true,
    });
  }
  dispose() {
    this.display.dispose();
    this.trace.dispose();
    this.shared.swatches.value.dispose();
    this.shared.uLeather.value.dispose();
    this.shared.uSatin.value.dispose();
    this.shared.uInk.value.dispose();
  }
  material = (assembly: Assembly, joint: Joint) => {
    const body = assembly === 'camera';
    const info = new T.Vector4(
      body ? 1 : 0,
      body ? 0 : optics[assembly as keyof typeof optics].glassRadius,
      joint === 'glass' ? 1 : 0,
      joint === 'finder' ? 1 : 0,
    );
    return new T.ShaderMaterial({
      vertexShader: vertex,
      fragmentShader: fragment,
      side: T.DoubleSide,
      uniforms: { ...this.shared, uPart: { value: info }, uFade: { value: 1 } },
    });
  };
}
