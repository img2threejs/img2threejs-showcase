// The steel skin's shaders: one transparent pass over the blade. The body samples stand for the serpent, the
// frost samples for the trail it leaves. Nothing here touches the blade's own material.
import { NOISE } from '../mats.js';

export const BODY_SAMPLES = 56, FROST_SAMPLES = 28;

export const VERTEX = `
varying vec3 vP,vN;
varying vec4 vD;
attribute vec4 aData;
void main(){
  vP=position;
  vN=normal;
  vD=aData;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}`;

export const FRAGMENT = `
precision highp float;
varying vec3 vP,vN;
varying vec4 vD;
uniform vec4 uB[${BODY_SAMPLES}],uF[${FROST_SAMPLES}],uK;
uniform float uG[${BODY_SAMPLES}];
uniform vec3 uCam;
${NOISE}
const vec3 ICE=vec3(.16,.50,1.0);
void main(){
  vec3 N=normalize(vN),Vv=normalize(vP-uCam),
       R=reflect(Vv,N);
  float shade=0.,spill=0.,hit=0.;
  vec3 mir=vec3(0.);
  float best=1e9;
  // The body: a chain of capsules. Shade, spill light and a mirror image, all from the closest point on each.
  for(int i=0;i<${BODY_SAMPLES - 1};i++){
    vec4 A=uB[i],B=uB[i+1];
    if(min(A.w,B.w)<.004||abs(A.x-vP.x)>7.)continue;
    vec3 u=B.xyz-A.xyz,w=A.xyz-vP;
    float c=dot(u,u),h=clamp(-dot(w,u)/c,0.,1.),r=mix(A.w,B.w,h),g=mix(uG[i],uG[i+1],h);
    vec3 q=w+u*h;
    float d=length(q),nl=dot(N,q)/d;
    // How much of the sky over this point the body covers, tight where it touches the steel.
    float o=clamp(r/d,0.,1.);
    shade=max(shade,o*o*(.35+.65*clamp(nl*1.4+.35,0.,1.))*smoothstep(-.35,.25,nl));
    spill=max(spill,g*r*smoothstep(-.3,.4,nl)
      /(.10+(d-r*.8)*(d-r*.8)*2.6));
    // Mirror ray against the body: the image stands under the belly, joined at the contact.
    float b=dot(R,u),e=dot(R,w),f=dot(u,w),k=clamp((b*e-f)/max(c-b*b,1e-4),0.,1.);
    vec3 p=w+u*k;
    float t=dot(p,R);
    if(t<=0.)continue;
    float rr=mix(A.w,B.w,k),
          miss=length(p-R*t)/rr;
    if(miss<1.15&&miss<best){
      float a=1.-smoothstep(.80,1.12,miss);
      if(a>.02){
        best=miss;
        hit=a;
        float z=sqrt(max(0.,1.-min(miss*miss,1.)));
        vec3 n=normalize((R*t-p)/rr-R*z);
        float sc=.72
          +.4*vn(vec3((float(i)+k)*5.,n.y*4.,2.));
        mir=vec3(.017,.027,.046)*(.55+.6*max(0.,n.y))*sc+ICE*g*.045*(1.-n.y*.5)+vec3(.022,.030,.042)*pow(max(0.,n.y),3.);
        hit*=exp(-max(0.,t-.6)*.28);
      }
    }
  }
  // Frost: grains and short needles along the line of contact, thickest behind the tail, melting away.
  float frost=0.;
  float fw=length(fwidth(vP));
  for(int i=0;i<${FROST_SAMPLES - 1};i++){
    vec4 A=uF[i],B=uF[i+1];
    if(max(A.w,B.w)<.004||abs(A.x-vP.x)>3.)continue;
    vec3 u=B.xyz-A.xyz,w=A.xyz-vP;
    float c=max(dot(u,u),1e-6),h=clamp(-dot(w,u)/c,0.,1.),a=mix(A.w,B.w,h);
    vec3 q=w+u*h;
    float d=length(q);
    if(abs(dot(N,q))>.30)continue;
    float ragged=(vn(vP*6.)-.5)*.22+(vn(vP*19.)-.5)*.14;
    frost=max(frost,a*(1.-smoothstep(.0,.24*(.35+.65*a),d+ragged)));
  }
  vec3 add=vec3(0.);
  float cover=clamp(shade*uK.x,0.,.93);
  if(frost>.002){
    float g1=vn(vP*42.),g2=h31(vec3(floor(vP*62.))),fine=clamp(1.-fw*14.,0.,1.);
    float n1=abs(fract((vP.x*.8+vP.y*1.9)*8.+vn(vP*4.)*1.8)-.5)*2.;
    float n2=abs(fract((vP.x*1.1-vP.y*1.7)*8.+vn(vP*4.+7.)*1.8)-.5)*2.;
    float needles=max(smoothstep(.72,.96,n1),smoothstep(.76,.97,n2))*fine;
    float rime=smoothstep(.25,.8,g1*.6+frost*.75);
    float body=mix(.62,.30+.55*needles+.45*g2*g2*rime,fine);
    float k=frost*rime*body*uK.w;
    add+=vec3(.34,.54,.86)*k*.85+vec3(1.,1.15,1.3)*step(.982,g2)*frost*fine*.8;
    cover=max(cover,k*.5);
  }
  vec3 light=ICE*spill*uK.z*(1.-.75*smoothstep(.35,.95,shade))
    *(.55+.45*vn(vec3(vP.x*3.,vP.y*26.,vP.z*3.)));
  float a=max(cover,hit*uK.y);
  vec3 col=mix(vec3(0.),mir,hit*uK.y)+light*(1.-hit*.5)+add*(1.-hit*uK.y);
  gl_FragColor=vec4(min(col,vec3(8.)),
                    clamp(a,0.,1.));
}`;
