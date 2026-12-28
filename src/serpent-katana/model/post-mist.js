// The volumetric mist: lit and shadowed, gathered along each view ray.
import * as THREE from 'three';
import { G, FLASH_N } from './god/mats.js';
import { noiseTexture, QUAD, WORLD } from './post-noise.js';

export function createMistMaterial(shared, WAVES) {
  return new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    vertexShader: QUAD,
    uniforms: {
      ...shared,
      tN: { value: noiseTexture() },
      uT: { value: 0 },
      uJit: { value: 0 },
      uSun: { value: new THREE.Vector3() },
      uSunCol: { value: new THREE.Color() },
      uRim: { value: new THREE.Vector3() },
      uRimCol: { value: new THREE.Color() },
      tSh: { value: null },
      uSh: { value: new THREE.Matrix4() },
      uHasSh: { value: 0 },
      uLamp: {
        value: Array.from({ length: FLASH_N }, () => new THREE.Vector4()),
      },
      uLampR: G.uFlashR,
      uLampCol: G.uFlashCol,
      uLow: { value: 0 },
      uAir: { value: 0 },
      uGod: { value: new THREE.Vector4() },
      uGodR: { value: 50 },
      uSpan: { value: new THREE.Vector2(1, 200) },
      uAmb: { value: 1 },
      uFace: { value: new THREE.Vector4() },
    },
    fragmentShader: `
      precision highp float;
      precision highp sampler3D;
      varying vec2 vUv;
      uniform sampler2D tDepth,tSh;
      uniform sampler3D tN;
      uniform mat4 uInv,uSh;
      uniform vec3 uCam,uSun,uSunCol,uRim,uRimCol,uLampCol;
      uniform vec4 uLamp[${FLASH_N}],uGod,uWave[${WAVES}],uWaveK[${WAVES}],uFace;
      uniform float uLampR[${FLASH_N}],uT,uJit,uHasSh,uLow,uAir,uGodR,uAmb;
      uniform vec2 uSpan;
      ${WORLD}
      float unp(vec4 v){
        return dot(v,vec4(255./256.,255./(256.*256.),255./(256.*256.*256.),1./(256.*256.*256.)));
      }
      // How thick the air is at p: rolling ground mist, thin haze,
      // the cloud the giant rises from, the wave front.
      float dens(vec3 p){
        vec3 q=p*.0105+vec3(uT*.010,-uT*.004,uT*.006);
        vec2 a=texture(tN,q).rg;
        vec2 b=texture(tN,q*3.1+vec3(a.r*.35,-uT*.02,.3)).rg;
        float n=a.r*.56+b.r*.28+b.g*.16;
        n=clamp((n-.5)*1.35+.5,0.,1.);
        float low=.021*uLow*smoothstep(.50,.80,n+.13-.0085*(p.y+34.))
          *smoothstep(6.,-28.,p.y);
        float air=uAir*(.35+.9*n);
        float g=0.;
        if(uGod.w>0.){
          vec3 d=(p-uGod.xyz)/vec3(uGodR*1.35,uGodR,uGodR*.55);
          float r=dot(d,d);
          // Torn open in front of the face, closed again under the jaw.
          vec3 f=(p-uFace.xyz)/vec3(uFace.w*1.1,uFace.w*.95,uFace.w*1.2);
          float hole=smoothstep(.25,1.5,dot(f,f)+(n-.5)*1.6);
          g=uGod.w*exp(-r*1.3)*smoothstep(.36,.68,n+.05)*mix(.02,1.,hole)
            *mix(1.,mix(1.5,.14,smoothstep(uFace.y-52.,uFace.y-20.,p.y)),smoothstep(uGod.z-6.,uGod.z+22.,p.z));
          // A bank of mist in front of the neck: the god has no visible start.
          vec2 b2=vec2((p.x-uGod.x)/78.,(p.z-uGod.z+11.)/24.);
          g+=uGod.w*1.5*smoothstep(uFace.y-30.,uFace.y-72.,p.y+(n-.5)*46.)*exp(-dot(b2,b2))*smoothstep(.25,.62,n);
        }
        float w=0.;
        for(int i=0;i<${WAVES};i++)if(uWaveK[i].y>0.){
          float r=distance(p,uWave[i].xyz),R=uWave[i].w,t=uWaveK[i].z;
          float x=(r-R)/t;
          w+=uWaveK[i].y*exp(-x*x)*smoothstep(.38,.66,texture(tN,p*.05+vec3(0.,uT*.3,0.)).g+.1)+uWaveK[i].y*.28*smoothstep(R*.35,R,r)*step(r,R)*smoothstep(.5,.75,texture(tN,p*.028).r);
        }
        return low+air+g+w;
      }
      void main(){
        float d=texture2D(tDepth,vUv).r;
        vec3 P=worldAt(vUv,d),F=worldAt(vUv,.5),dir=normalize(F-uCam);
        float D=min(distance(P,uCam),uSpan.y),t0=uSpan.x;
        if(D<=t0){
          gl_FragColor=vec4(0.,0.,0.,1.);
          return;
        }
        const int N=26;
        float st=(D-t0)/float(N);
        float j=fract(52.9829189
          *fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))
          +uJit*.61803399);
        vec3 S=vec3(0.);
        float T=1.;
        float cs=dot(dir,-uSun)*-1.,cr=dot(dir,uRim);
        float pk=.35+.65*pow(max(0.,.5+.5*cs),3.),pr=.25+2.6*pow(max(0.,.5+.5*cr),7.);
        for(int i=0;i<N;i++){
          vec3 p=uCam+dir*(t0+st*(float(i)+j));
          float k=dens(p);
          if(k<.0004)continue;
          float self=dens(p+uSun*7.)+.8*dens(p+uSun*17.),
            sh=exp(-self*30.);
          if(uHasSh>.5){
            vec4 c=uSh*vec4(p,1.);
            if(all(greaterThan(c.xyz,vec3(0.)))&&all(lessThan(c.xyz,vec3(1.))))sh*=step(c.z-.0015,unp(texture2D(tSh,c.xy)));
          }
          float rs=exp(-dens(p+uRim*9.)*20.);
          vec3 L=vec3(.78,.88,1.)*uSunCol*sh*pk*.070
            +vec3(.78,.9,1.04)*uRimCol*rs*pr*.032
            +vec3(.0016,.0023,.0038)*uAmb;
          for(int q=0;q<${FLASH_N};q++){
            float w=uLamp[q].w;
            if(w<=0.)continue;
            vec3 l=uLamp[q].xyz-p;
            L+=uLampCol*w*.20/(1.+dot(l,l)/(min(uLampR[q],34.)*2.2));
          }
          float a=1.-exp(-k*st);
          S+=T*a*L;
          T*=1.-a;
          if(T<.01)break;
        }
        gl_FragColor=vec4(min(max(S,vec3(0.)),vec3(20.)),T);
      }`,
  });
}
