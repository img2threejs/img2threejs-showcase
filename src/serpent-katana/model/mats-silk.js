// Silk braid: uv/aData.x runs across the ribbon, aData.y is the length in cm. Twill threads fade with distance.
import * as THREE from 'three';
import { patch, phys } from './mats-shared.js';

export function silk(
  color, { sheen = 0x8fa6d8, rough = .58, pitch = 30 } = {},
) {
  return patch(phys({
    color, roughness: rough, metalness: 0, sheen: 1,
    sheenColor: new THREE.Color(sheen).multiplyScalar(.55), sheenRoughness: .38, clearcoat: .08,
  }), {
    data: true, spirit: .8,
    surface: `{
      float x = vData.x, y = vData.y * ${pitch.toFixed(1)};
      float a = sin((x * 5. + y * .16) * 6.2832), b = sin((x * 5. - y * .16) * 6.2832);
      float aa = clamp(1. - fwidth(x * 5. + y * .16) * 2.2, 0., 1.);
      float w = max(a, b) * aa;
      diffuseColor.rgb *= .86 + .34 * w + (fb(vObj * 7.) - .5) * .35;
      diffuseColor.rgb *= .55 + .45 * smoothstep(0., .2, min(x, 1. - x));
      normal = bump(normal, w * .018, 1.);
    }`,
  });
}

// The handle's silk: threads you can count, a weft crossing them, wear on the edges and folds.
// aData: x across the ribbon, y length in cm, z the pinch, w which face of the ribbon.
export function silkWrap() {
  return patch(phys({
    color: 0x10152a, roughness: .5, metalness: 0, sheen: 1,
    sheenColor: new THREE.Color(0x7f9ae0).multiplyScalar(.5), sheenRoughness: .34, clearcoat: .1,
  }), {
    data: true, spirit: .8,
    surface: `{
      // Flat silk braid: columns of slanted stitches that lean left and right in turn, like little plaits.
      float x = vData.x * 12., id = floor(x), fx = fract(x) - .5, lean = mod(id, 2.) * 2. - 1.;
      float y = vData.y * 11. + fx * lean * 1.15 + h31(vec3(id, 1., 1.)) * .25;
      float fw = fwidth(vData.x * 12.), aa = clamp(1. - fw * 1.25, 0., 1.), aaY = clamp(1. - fwidth(vData.y * 11.) * 1.3, 0., 1.);
      float stitch = abs(sin(y * 3.14159)), round_ = pow(max(0., 1. - 4. * fx * fx), .6) * mix(1., .45 + .55 * stitch, aaY);
      float over = smoothstep(.25, .95, stitch) * aaY * .6;
      float tone = h31(vec3(id, 4., 2.));
      diffuseColor.rgb *= (1. + (tone - .5) * .55 * aa) * mix(.9, .55 + .6 * round_ + .16 * over, aa);
      float edge = 1. - smoothstep(0., .16, min(vData.x, 1. - vData.x));
      float wear = smoothstep(.45, .85, fb(vObj * 3.5)) * (edge * .8 + vData.z * .5);
      diffuseColor.rgb = mix(diffuseColor.rgb * (1. - .4 * edge * (1. - wear)), vec3(.075, .09, .15), wear * .75);
      diffuseColor.rgb *= .85 + .3 * fb(vObj * 1.6);
      roughnessFactor = clamp(roughnessFactor - .06 * over * round_ + wear * .2, .3, 1.);
      normal = bump(normal, (round_ * .012 + over * .005) * aa, 1.);
    }`,
  });
}
