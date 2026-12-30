// Materials: MeshPhysicalMaterial patched with object-space procedural detail.
// Detail is evaluated in the shader, so it stays crisp at any distance.
import * as THREE from 'three';

export const U = { uTime: { value: 0 }, uHeat: { value: 0 }, uEyes: { value: 1 } };

export const NOISE = `
float h31(vec3 p){p=fract(p*.3183099+vec3(.1,.17,.23));p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float vn(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z);}
float fb(vec3 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*vn(p);p=p*2.03+1.7;a*=.5;}return s/.9375;}
`;

let id = 0;
// surface: GLSL after normal maps (may edit diffuseColor, roughnessFactor, metalnessFactor, normal).
// glow: GLSL that adds to totalEmissiveRadiance. data: a vec4 attribute aData -> vData.
export function patch(mat, { surface = '', glow = '', data = false, fn = '', uniforms = {} } = {}) {
  const key = 'k' + (id++);
  mat.onBeforeCompile = s => {
    Object.assign(s.uniforms, U, uniforms);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vObj;varying vec3 vObjN;varying vec3 vObjV;${data ? 'attribute vec4 aData;varying vec4 vData;' : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvObj=position;vObjN=normal;vObjV=(inverse(modelMatrix)*vec4(cameraPosition,1.)).xyz-position;${data ? 'vData=aData;' : ''}`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vObj;varying vec3 vObjN;varying vec3 vObjV;${data ? 'varying vec4 vData;' : ''}uniform float uHeat,uTime;uniform mat3 normalMatrix;${Object.keys(uniforms).map(k => `uniform float ${k};`).join('')}${NOISE}
vec3 bump(vec3 n,float h,float k){vec3 dx=dFdx(-vViewPosition),dy=dFdy(-vViewPosition);vec3 r1=cross(dy,n),r2=cross(n,dx);float det=dot(dx,r1);vec3 g=sign(det)*(dFdx(h)*r1+dFdy(h)*r2);return normalize(abs(det)*n-g*k+n*1e-12);}
${fn}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${surface}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${glow}`);
  };
  mat.customProgramCacheKey = () => key;
  return mat;
}

const phys = o => new THREE.MeshPhysicalMaterial(o);

// Forged steel / metal: cloudy tone, fine grain along x, wear speckle, faint scratches.
export function metal(color, rough = .3, { grain = .5, cloud = .5, clearcoat = .2, scratch = 1, extra = {} } = {}) {
  return patch(phys({ color, metalness: 1, roughness: rough, clearcoat, clearcoatRoughness: .2, ...extra }), {
    surface: `{float c=fb(vObj*3.2),g=vn(vec3(vObj.x*5.,vObj.y*170.,vObj.z*170.)),f=fb(vObj*38.);
      float sc=smoothstep(.985,1.,1.-abs(vn(vObj*vec3(9.,55.,20.)+fb(vObj*4.)*3.)-.5)*2.)*${scratch.toFixed(2)};
      diffuseColor.rgb*=1.+(c-.5)*${(cloud * 1.3).toFixed(2)}+(g-.5)*${(grain * .5).toFixed(2)}+(f-.5)*.3+sc*.8;
      roughnessFactor=clamp(roughnessFactor+(c-.5)*.28+(g-.5)*${(grain * .22).toFixed(2)}+(f-.5)*.14,.07,1.);
      normal=bump(normal,f*.0016+g*${(grain * .0007).toFixed(5)},1.);}`,
  });
}

// Lacquer: deep coat over colour, with a faint flake and very subtle wood undulation.
export function lacquer(color, { flake = .0, rough = .28, extra = {}, glow = '' } = {}) {
  return patch(phys({ color, metalness: 0, roughness: rough, clearcoat: 1, clearcoatRoughness: .06, ...extra }), {
    surface: `{float c=fb(vObj*vec3(2.,9.,9.)),f=vn(vObj*190.);diffuseColor.rgb*=.8+.4*c;diffuseColor.rgb+=vec3(.5,.35,.18)*step(.93,f)*${flake.toFixed(3)};roughnessFactor+=(c-.5)*.1;}`,
    glow,
  });
}

// Glazed porcelain with fine crackle.
export function porcelain(color = 0xe9e6df, { crackle = .35, extra = {} } = {}) {
  return patch(phys({ color, metalness: 0, roughness: .2, clearcoat: 1, clearcoatRoughness: .04, sheen: .3, sheenColor: 0x9fd8ff, ...extra }), {
    fn: `float crk(vec3 p){vec3 i=floor(p),f=fract(p);float a=9.,b=9.;for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++)for(int z=-1;z<=1;z++){vec3 g=vec3(x,y,z);vec3 r=g+vec3(h31(i+g),h31(i+g+7.1),h31(i+g+13.7))*.9-f;float d=dot(r,r);if(d<a){b=a;a=d;}else b=min(b,d);}return sqrt(b)-sqrt(a);}`,
    surface: `{float e=crk(vObj*11.+fb(vObj*6.)*.8);float w=fwidth(e);float l=1.-smoothstep(.012,.012+w*1.4,e);float c=fb(vObj*2.6);
      diffuseColor.rgb*=.86+.24*c;diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(.42,.52,.56),l*${crackle.toFixed(2)});}`,
  });
}

// Translucent-looking jade: cloudy veins, soft inner glow.
export function jade(color = 0x2f8f6b, { glow = .06 } = {}) {
  return patch(phys({ color, metalness: 0, roughness: .16, clearcoat: 1, clearcoatRoughness: .05, ior: 1.6 }), {
    surface: `{float a=fb(vObj*5.),b=fb(vObj*13.+a*4.);float vein=smoothstep(.07,.0,abs(b-.5));diffuseColor.rgb*=.45+1.15*a;diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.62,.86,.72),vein*.55);}`,
    // light held inside the stone: strongest where it is thinnest to the eye
    glow: `{float a=fb(vObj*7.);float ndv=abs(dot(normal,normalize(vViewPosition)));
      float deep=fb((vObj-normalize(vObjV)*.09)*9.);
      totalEmissiveRadiance+=diffuse*a*${glow.toFixed(3)}*(1.+uHeat*2.)+vec3(.20,.46,.27)*(pow(max(0.,1.-ndv),1.7)*.3+smoothstep(.45,.75,deep)*.11);}`,
  });
}

// Scales: vertex colour carries the dark gap / bright rim pattern, instance colour the tint.
export function scaleMat(o = {}, { sparkle = 1 } = {}) {
  return patch(phys({ metalness: .85, roughness: .32, clearcoat: .6, clearcoatRoughness: .18, vertexColors: true, ...o }), {
    surface: `{float f=fb(vObj*55.),p=vn(vObj*260.);diffuseColor.rgb*=.82+.36*f;roughnessFactor=clamp(roughnessFactor+(f-.5)*.25,.08,1.);normal=bump(normal,p*.0011*${sparkle.toFixed(2)}+f*.0012,1.);}`,
  });
}

// Braided cord / silk ribbon: uv.x across, uv.y along.
export function cord(color, { rough = .55, sheen = 0xffffff, metalness = 0 } = {}) {
  return patch(phys({ color, roughness: rough, metalness, sheen: .5, sheenColor: sheen, sheenRoughness: .4, clearcoat: .15 }), {
    data: true,
    surface: `{float a=vData.x*6.2832*3.,b=vData.y*210.;float w=sin(a+b)*sin(a-b);float aa=clamp(1.-fwidth(b)*.6,0.,1.);
      diffuseColor.rgb*=1.+w*.35*aa+(fb(vObj*26.)-.5)*.5;normal=bump(normal,w*.0022*aa,1.);
      diffuseColor.rgb*=.45+.55*smoothstep(0.,.14,min(vData.x,1.-vData.x));}`,
  });
}

// Ray skin (samegawa): packed round nodules.
export function rayskin(color = 0xcfc4ac) {
  return patch(phys({ color, roughness: .35, metalness: 0, clearcoat: .7, clearcoatRoughness: .2 }), {
    surface: `{vec3 p=vObj*48.;vec3 i=floor(p),f=fract(p)-.5;vec3 o=vec3(h31(i),h31(i+3.),h31(i+9.))*.3-.15;float d=length(f-o);float n=smoothstep(.55,.1,d);normal=bump(normal,n*.008,1.);diffuseColor.rgb*=.4+.75*n;}`,
  });
}

// Slit-pupil eye, unlit with one sharp highlight. open: 0 closed lid .. 1 open.
export function eyeMat(c0, c1, gain = 1) {
  const uniforms = { uTime: U.uTime, uHeat: U.uHeat, uC0: { value: new THREE.Color(c0) }, uC1: { value: new THREE.Color(c1) }, uGain: { value: gain }, uOpen: { value: 1 } };
  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader: 'varying vec3 o,n,v;void main(){o=position;n=normalize(normalMatrix*normal);vec4 m=modelViewMatrix*vec4(position,1.);v=normalize(-m.xyz);gl_Position=projectionMatrix*m;}',
    fragmentShader: `uniform float uHeat,uTime,uGain,uOpen;uniform vec3 uC0,uC1;varying vec3 o,n,v;${NOISE}
    void main(){vec3 d=normalize(o);float r=length(d.xy);float an=atan(d.y,d.x);float ir=.55+.45*vn(vec3(an*11.,r*6.,1.));
    float slit=smoothstep(.09,.15,abs(d.x)+pow(abs(d.y),3.)*.22);vec3 c=mix(uC0,uC1,smoothstep(.12,.8,r))*(.45+.75*ir);
    c*=slit*(1.-smoothstep(.7,.95,r)*.9);c*=uGain*(.75+.7*uHeat);
    float sp=pow(max(dot(reflect(-v,n),normalize(vec3(.35,.7,.6))),0.),140.);gl_FragColor=vec4(c+sp*1.4,1.);}`,
  });
}
