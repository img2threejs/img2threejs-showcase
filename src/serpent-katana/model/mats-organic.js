// Polished water-buffalo horn: dark and glossy, with faint amber streaks.
import { patch, phys } from './mats-shared.js';

export function horn() {
  return patch(
    phys({ color: 0x1b120c, roughness: .24, clearcoat: 1, clearcoatRoughness: .07 }),
    {
      surface: `{
      float a = fb(vec3(vObj.x * .7, vObj.y * 5., vObj.z * 5.));
      diffuseColor.rgb *= .55 + 1.3 * smoothstep(.45, .75, a);
    }`,
    },
  );
}

// Bamboo: fine lengthwise fibres over a soft mottle.
export function bamboo() {
  return patch(
    phys({ color: 0xb8945a, roughness: .42, clearcoat: .6 }),
    {
      surface: `{
      float a = vn(vec3(vObj.x * 22., vObj.y * 22., vObj.z * 2.)), b = fb(vObj * 3.);
      diffuseColor.rgb *= .62 + .5 * a + .2 * b;
      normal = bump(normal, a * .006, 1.);
    }`,
    },
  );
}
