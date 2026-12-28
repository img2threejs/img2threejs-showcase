// The additive gather of many instants, and the film response.
import * as THREE from 'three';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { QUAD } from './post-noise.js';

// One gathered instant, added over the sum target.
export function createAddMaterial(t) {
  return new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    transparent: true,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    vertexShader: QUAD,
    uniforms: { t: { value: t }, k: { value: 1 } },
    fragmentShader: `
      varying vec2 vUv;
      uniform sampler2D t;
      uniform float k;
      void main() {
        gl_FragColor = vec4(min(texture2D(t, vUv).rgb, vec3(24.)) * k, k);
      }`,
  });
}

// Film response: soft shoulder, cool shadows, slightly warm lights,
// a breath of vignette and grain.
export function createGradePass() {
  return new ShaderPass(new THREE.ShaderMaterial({
    uniforms: {
      tDiffuse: { value: null },
      uExp: { value: 1 },
      uSeed: { value: 0 },
    },
    vertexShader: QUAD,
    fragmentShader: `
      varying vec2 vUv;
      uniform sampler2D tDiffuse;
      uniform float uExp,uSeed;
      vec3 aces(vec3 v){
        v=mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777)*v;
        v=(v*(v+.0245786)-.000090537)/(v*(.983729*v+.4329510)+.238081);
        return clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*v,0.,1.);
      }
      void main(){
        vec3 c=texture2D(tDiffuse,vUv).rgb*uExp/.6;
        vec2 q=vUv-.5;
        c*=1.-.42*smoothstep(.16,.62,dot(q*vec2(1.,.82),q*vec2(1.,.82))*2.);
        c=aces(c);
        float l=dot(c,vec3(.2126,.7152,.0722));
        c=mix(vec3(l),c,1.04);
        c+=(vec3(-.004,.0,.006)*(1.-l)+vec3(.010,.003,-.010)*l)*smoothstep(0.,.08,l);
        c=mix(c*12.92,
          1.055*pow(max(c,vec3(1e-5)),vec3(1./2.4))-.055,
          step(.0031308,c));
        float n=fract(sin(dot(gl_FragCoord.xy+uSeed*17.,vec2(12.9898,78.233)))*43758.5453)-.5;
        c+=n*.011*(1.-.6*l);
        gl_FragColor=vec4(clamp(c,0.,1.),1.);
      }`,
  }));
}
