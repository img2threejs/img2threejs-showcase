import * as THREE from 'three';
import { U, NOISE } from './weapon-mat-noise.js';

// Molten core: unlit, two drifting fbm layers pushed through a smoothstep.
export function moltenCore() {
  return new THREE.ShaderMaterial({
    uniforms: { ...U, uGain: { value: 1 } },
    vertexShader: 'varying vec3 p;varying vec3 n,v;void main(){p=(modelMatrix*vec4(position,1.)).xyz;n=normalMatrix*normal;vec4 m=modelViewMatrix*vec4(position,1.);v=-m.xyz;gl_Position=projectionMatrix*m;}',
    fragmentShader: `uniform float uHeat,uTime,uGain;varying vec3 p;varying vec3 n,v;${NOISE}void main(){float a=fb(p*6.+vec3(uTime*.5,-uTime*.3,0.)),b=fb(p*17.+a*3.-vec3(0.,uTime*.6,0.));float k=smoothstep(.25,.8,a*.6+b*.5)*(.35+.65*b);k*=(.22+1.0*sqrt(uHeat))*uGain;gl_FragColor=vec4(vec3(.02,.006,.003)+hot(k),1.);}`,
  });
}

// Ember glass: the same noise, redder and with a tighter smoothstep, so it does not merge with the gold cage.
export function emberGlass(core) {
  const m = core.clone();
  m.uniforms = { ...U, uGain: { value: 1.25 } };
  m.fragmentShader = core.fragmentShader
    .replace('hot(k)', 'vec3(1.,.13,.01)*(.35+k*1.5)+vec3(1.,.5,.08)*k*k*k*2.6')
    .replace('smoothstep(.25,.8,', 'smoothstep(.36,.78,');
  return m;
}

// Eye: unlit, radial fibres, vertical slit pupil, one sharp highlight.
export function eyeMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: U,
    vertexShader: 'varying vec3 o;varying vec3 n,v;void main(){o=position;n=normalize(normalMatrix*normal);vec4 m=modelViewMatrix*vec4(position,1.);v=normalize(-m.xyz);gl_Position=projectionMatrix*m;}',
    fragmentShader: `uniform float uHeat,uTime;varying vec3 o;varying vec3 n,v;${NOISE}void main(){vec3 d=normalize(o);float r=length(d.xy*vec2(1.,1.));float an=atan(d.y,d.x);float ir=.5+.5*vn(vec3(an*9.,r*5.,1.));float slit=smoothstep(.10,.17,abs(d.x)*1.0+abs(d.y)*.16);vec3 c=mix(vec3(3.4,1.5,.18),vec3(1.7,.2,.01),smoothstep(.15,.75,r))*(.55+.7*ir);c*=slit*(1.-smoothstep(.72,.92,r)*.85);c*=(.8+.25*uHeat);float sp=pow(max(dot(reflect(-v,n),normalize(vec3(.3,.8,.5))),0.),90.);gl_FragColor=vec4(c+sp*1.5,1.);}`,
  });
}
