/*!
The MIT License

Copyright © 2010-2024 three.js authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
*/
/**
 * Keeps the accepted street lighting on a newer Three.js.
 *
 * The WebGPU renderer builds its shaders from nodes, so `src/lighting-r169.js` cannot reach them. This is
 * the same r169 formula written as a lighting model: reflected light is added on top of the diffuse layer,
 * and sky and ambient light fill the diffuse layer only. It covers standard materials, the only lit kind here.
 *
 * Shadows keep their warm tint too: r169 drew the street haze into the shadow map, so light in the shade is
 * haze coloured instead of black. The page must set `renderer.shadowMap.transmitted` for that colour to be used.
 */
import { MeshStandardNodeMaterial, PhysicalLightingModel, ShadowBaseNode, ShadowNode } from 'three/webgpu';
import {
  BRDF_GGX, BRDF_Lambert, Fn, cameraWorldMatrix, diffuseContribution, float, materialEnvIntensity, normalView, normalViewGeometry,
  normalWorld, pmremTexture, positionViewDirection, reference, roughness, specularColorBlended, specularF90, texture, vec2,
  vec3, vec4,
} from 'three/tsl';

const environmentTerms = /*@__PURE__*/ Fn(([rough, dotNV]) => {
  const r = rough.mul(vec4(-1, -0.0275, -0.572, 0.022)).add(vec4(1, 0.0425, 1.04, -0.04)).toVar();
  const a004 = r.x.mul(r.x).min(dotNV.mul(-9.28).exp2()).mul(r.x).add(r.y);
  return vec2(-1.04, 1.04).mul(a004).add(r.zw);
});

// The environment map is blurred wider than the r169 one; the same curve as in `src/lighting-r169.js` undoes that.
const blurLevel = (rough) => rough.mul(rough.mul(rough).mul(-0.15).add(0.93));

class StreetLightingModel extends PhysicalLightingModel {
  start(builder) {
    this.ambientIrradiance = vec3(0).toVar('ambientIrradiance');
    super.start(builder);
  }

  direct({ lightDirection, lightColor, reflectedLight }) {
    const irradiance = normalView.dot(lightDirection).clamp().mul(lightColor);
    reflectedLight.directDiffuse.addAssign(irradiance.mul(BRDF_Lambert({ diffuseColor: diffuseContribution })));
    reflectedLight.directSpecular.addAssign(irradiance.mul(BRDF_GGX({ lightDirection, f0: specularColorBlended, f90: 1, roughness })));
  }

  // Three.js calls this once for each ambient or hemisphere light. At roughness 1 the radiance is the light's
  // plain irradiance. The sky light follows the view, because that is how r169 oriented it here.
  indirectRadiance(radianceAt) {
    this.ambientIrradiance.addAssign(radianceAt(normalViewGeometry, float(1)).mul(Math.PI));
  }

  indirectDiffuse(builder) {
    builder.context.reflectedLight.indirectDiffuse.addAssign(this.ambientIrradiance.mul(BRDF_Lambert({ diffuseColor: diffuseContribution })));
  }

  // The sky is read here instead of from `builder.context`: r169 leaned rough reflections further to the normal.
  indirectSpecular(builder) {
    const { reflectedLight } = builder.context;
    const sky = builder.scene.environment;
    if (!sky) return;
    const reflected = roughness.mul(roughness).mix(positionViewDirection.negate().reflect(normalView), normalView)
      .normalize().transformDirection(cameraWorldMatrix);
    const radiance = pmremTexture(sky, reflected, blurLevel(roughness)).mul(materialEnvIntensity).toVar();
    const environment = pmremTexture(sky, normalWorld, blurLevel(float(1))).mul(materialEnvIntensity).toVar();
    const terms = environmentTerms(roughness, normalView.dot(positionViewDirection).clamp()).toVar();
    const single = specularColorBlended.mul(terms.x).add(specularF90.mul(terms.y)).toVar();
    const lost = terms.x.add(terms.y).oneMinus().toVar();
    const average = specularColorBlended.add(specularColorBlended.oneMinus().mul(0.047619)).toVar();
    const multiple = single.mul(average).div(lost.mul(average).oneMinus()).mul(lost).toVar();
    const total = single.add(multiple).toVar();
    reflectedLight.indirectSpecular.addAssign(radiance.mul(single).add(multiple.mul(environment)));
    reflectedLight.indirectDiffuse.addAssign(diffuseContribution.mul(total.r.max(total.g).max(total.b).oneMinus()).mul(environment));
  }

  // Nothing on the street uses ambient occlusion.
  ambientOcclusion() {}
}

MeshStandardNodeMaterial.prototype.setupLightingModel = () => new StreetLightingModel();

const { getShadowMaterial } = ShadowBaseNode.prototype;
ShadowBaseNode.prototype.getShadowMaterial = function () {
  const material = getShadowMaterial.call(this);
  material.fog = true;
  return material;
};

// The even 17-sample filter of r169. Its bias counted twice on WebGPU; the shadow node has already added it once.
const shadowSamples = [
  [-1, -1], [0, -1], [1, -1], [-0.5, -0.5], [0, -0.5], [0.5, -0.5], [-1, 0], [-0.5, 0], [0, 0],
  [0.5, 0], [1, 0], [-0.5, 0.5], [0, 0.5], [0.5, 0.5], [-1, 1], [0, 1], [1, 1],
];
const evenShadowFilter = /*@__PURE__*/ Fn(({ depthTexture, shadowCoord, shadow }) => {
  const step = reference('radius', 'float', shadow).div(reference('mapSize', 'vec2', shadow));
  const depth = shadowCoord.z.add(reference('bias', 'float', shadow));
  return shadowSamples
    .map(([x, y]) => texture(depthTexture, shadowCoord.xy.add(vec2(x, y).mul(step))).compare(depth))
    .reduce((sum, sample) => sum.add(sample)).div(shadowSamples.length);
});
ShadowNode.prototype.getShadowFilterFn = () => evenShadowFilter;
