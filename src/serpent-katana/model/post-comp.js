// The wave that bends light, and the join of the half-size mist into the picture.
import * as THREE from 'three';
import { QUAD, WORLD } from './post-noise.js';

export function createCompMaterial(shared, WAVES, tN, tC, tM) {
  return new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    vertexShader: QUAD,
    uniforms: {
      ...shared,
      tN,
      tC: { value: tC },
      tM: { value: tM },
      uPx: { value: new THREE.Vector2() },
      uVP: { value: new THREE.Matrix4() },
      uAsp: { value: 16 / 9 },
      uRight: { value: new THREE.Vector3() },
    },
    fragmentShader: `
      precision highp float;
      precision highp sampler3D;
      varying vec2 vUv;
      uniform sampler3D tN;
      uniform sampler2D tC,tM,tDepth;
      uniform mat4 uInv,uVP;
      uniform vec3 uCam,uRight;
      uniform vec4 uWave[${WAVES}],uWaveK[${WAVES}];
      uniform vec2 uPx;
      uniform float uAsp;
      ${WORLD}
      vec3 ok(vec3 c){
        return vec3(c.r>=0.&&c.r<1e5?c.r:0.,c.g>=0.&&c.g<1e5?c.g:0.,c.b>=0.&&c.b<1e5?c.b:0.);
      }
      void main(){
        vec2 off=vec2(0.);
        float press=0.,vap=0.;
        vec3 dir=normalize(worldAt(vUv,.5)-uCam);
        // The shell of squeezed air is a lens: light crossing its rim bends outwards.
        for(int i=0;i<${WAVES};i++){
          float k=uWaveK[i].x;
          if(k<=0.)continue;
          vec3 c=uWave[i].xyz-uCam;
          float R=uWave[i].w,m=dot(c,dir),b=length(c-dir*m)/R;
          vec4 q=uVP*vec4(uWave[i].xyz,1.);
          vec2 s=q.xy/q.w*.5+.5,r=(vUv-s)*vec2(uAsp,1.);
          r/=max(length(r),1e-4);
          r.x/=uAsp;
          float front=exp(-pow((b-.93)/.055,2.)),
            wake=smoothstep(.2,.93,b)*step(b,.93)*.22,
            out_=exp(-pow((b-1.02)/.04,2.));
          // The near side of the shell must lie in front of what is bent by it.
          float dz=distance(worldAt(vUv,texture2D(tDepth,vUv).r),uCam),
            w=smoothstep(m-R,m-R*.4,dz);
          off+=r*(front+wake-out_*.55)*k*w;
          press+=(front*.9-out_*.5)*k*w;
          // Moisture flashes to vapour in the squeezed air: a torn veil on the shell,
          // thickest where it is seen edge-on.
          vec3 hit=uCam+dir*(m-R*sqrt(max(0.,1.-b*b)));
          float veil=texture(tN,hit*.034).r*.55+texture(tN,hit*.12).g*.45;
          vap+=k*w*(front*1.1+wake*.5)*smoothstep(.40,.66,veil);
        }
        vec2 lim=clamp(
          off,vec2(-.08),vec2(.08)
        );
        vec3 c=vec3(
          ok(texture2D(tC,clamp(vUv-lim*.965,0.,1.)).rgb).r,
          ok(texture2D(tC,clamp(vUv-lim,0.,1.)).rgb).g,
          ok(texture2D(tC,clamp(vUv-lim*1.04,0.,1.)).rgb).b);
        c*=1.+clamp(press*7.,-.5,1.1);
        c+=vec3(.62,.80,1.)*min(vap,.12)*1.5;
        // Join the half-size mist to the full picture without halos:
        // take the neighbour at the nearest depth.
        vec2 uv=vUv-lim;
        float d0=1./(1.0001-texture2D(tDepth,uv).r),best=1e9;
        vec4 m=vec4(0.),sum=vec4(0.);
        float ws=0.;
        for(int i=0;i<4;i++){
          vec2 o=(vec2(float(i&1),float(i>>1))-.5)*uPx;
          float d=abs(1./(1.0001-texture2D(tDepth,uv+o).r)-d0)/d0,w=1./(.02+d*8.);
          sum+=texture2D(tM,uv+o)*w;
          ws+=w;
        }
        m=sum/ws;
        gl_FragColor=vec4(min(c*m.a+ok(m.rgb),vec3(60.)),1.);
      }`,
  });
}
