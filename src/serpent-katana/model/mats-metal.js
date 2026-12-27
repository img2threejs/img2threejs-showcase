// Worked metal: a soft cloudy patina and, close up, a fine brushed direction. No speckle.
import { patch, phys } from './mats-shared.js';

// `cloud` is the broad mottle, `brush` the fine direction, `hammer` the shallow dents.
export function metal(
  color, rough = .3, { cloud = .35, brush = .5, hammer = 0, clearcoat = .2, ...extra } = {},
) {
  const cloudK = cloud.toFixed(2);
  const brushK = (brush * .22).toFixed(3);
  const roughK = (brush * .14).toFixed(3);
  const hammerK = (hammer * .09).toFixed(4);
  const grainK = (brush * .0012).toFixed(5);
  return patch(
    phys({ color, metalness: 1, roughness: rough, clearcoat, clearcoatRoughness: .2, ...extra }),
    {
      surface: `{
      float c = fb(vObj * .9), fine = clamp(1. - length(fwidth(vObj)) * 22., 0., 1.);
      float g = vn(vec3(vObj.x * 2., vObj.y * 40., vObj.z * 40.)) * fine + .5 * (1. - fine);
      diffuseColor.rgb *= 1. + (c - .5) * ${cloudK} + (g - .5) * ${brushK};
      roughnessFactor = clamp(roughnessFactor + (c - .5) * .18 + (g - .5) * ${roughK}, .05, 1.);
      normal = bump(normal, fb(vObj * 5.) * ${hammerK} + g * ${grainK} * fine, 1.);
    }`,
    },
  );
}

// Gold, silver and iron: the same worked metal with different colours and amounts of hammering.
export const gold = (rough = .27, extra = {}) => metal(0xbf954c, rough, { cloud: .5, ...extra });
export const silver = (rough = .24, extra = {}) => metal(0xc4ccd6, rough, { cloud: .35, ...extra });
export const iron = (extra = {}) => metal(0x3b3e45, .42, { cloud: .8, hammer: .6, brush: .2, clearcoat: .35, ...extra });
