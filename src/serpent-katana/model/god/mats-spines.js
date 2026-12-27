// The dorsal spines and the bone horns: grown parts with rings that crowd towards the root
// and a tip that is worn smooth and blunt.
import { FORM } from './mats-palette.js';

// The horn surface: rings crowd towards the root, the tip is worn smooth and blunt.
// vS = (along, around, ring, length).
const HORN_SURF = `{float t=vS.x, u=vS.y, ring=vS.z;
  float fib=vn(vec3(u*70.,t*vS.w*2.,3.));
  float cl=fb(vec3(u*6.,t*9.,1.));
  float px=clamp(1.-fwidth(u)*70.,0.,1.);
  float worn=smoothstep(.45,.95,ring*.6+cl*.5)
    *(1.-t);
  vec3 c=mix(vec3(.016,.019,.026),vec3(.21,.225,.235),
    smoothstep(.2,1.,t+cl*.35-.2));
  c=mix(c,vec3(.115,.125,.135),worn*.55);
  c*=.80+.28*ring*(.5+cl)
    +.35*(fib-.5)*px+.3*(cl-.5);
  float crack=smoothstep(.72,.95,vn(vec3(u*44.,t*vS.w*.7,7.)))
    *smoothstep(.6,.2,t);
  c*=1.-.55*crack*px;
  diffuseColor.rgb=c;
  normal=bumpN(normal,(fib*.006-crack*.005)*px);
  roughnessFactor=mix(.52,.26,smoothstep(.4,1.,t))
    +.15*(cl-.5);
  gOcc=mix(.35,1.,smoothstep(.0,.12,t))
    *mix(.72,1.,ring);
  gThin=smoothstep(.6,1.,t)*.5;
  gThinCol=vec3(.06,.085,.11);
  gGlow=cIce*pow(t,12.)*.12*uRage;FORM}`;

export function spineMats(uni, wrap) {
  // The dorsal spines: a row of uneven size, leaning back, with smaller ones beside it.
  const spine = wrap('spine',
    { roughness: .4, clearcoat: .3, clearcoatRoughness: .3 }, {
      spine: true, uni: { uSp: uni.uSp },
      vdecl: 'attribute vec4 aS,iA,iB;'
        + 'varying vec4 vS;varying float vH;',
      vert: `{float u=iA.x;
        Sp s=spAt(u);
        float f=smoothstep(iB.x*.6,iB.x*.6+.4,s.vis);
        vec3 C=skinP(iA.y,s);
        vec3 X=-s.T, N=s.B, Y=cross(N,X);
        float h=iA.z*s.r*f;
        float lean=iB.y-.42*s.k.w
          +.07*s.k.w*sin(uTime*71.+u*2.3);
        vec3 q=position*vec3(h,h*iA.w,h);
        float cl=cos(lean), sl=sin(lean);
        q.xz=mat2(cl,-sl,sl,cl)*q.xz;
        vec3 n=normal;
        n.xz=mat2(cl,-sl,sl,cl)*n.xz;
        float sp=iA.y;
        q.yz=mat2(cos(sp),-sin(sp),sin(sp),cos(sp))
          *q.yz;
        n.yz=mat2(cos(sp),-sin(sp),sin(sp),cos(sp))
          *n.yz;
        gP=C+X*q.x+Y*q.y+N*q.z
          +N*(1.-f)*2.*iB.x;
        gN=normalize(X*n.x+Y*n.y+N*n.z);
        if(f<=0.)gP=C;
        vS=vec4(aS.xyz,aS.w*h);
        vH=(1.-f)*step(.001,f);}`,
      decl: 'varying vec4 vS;varying float vH;',
      surf: HORN_SURF.replace('FORM', 'gGlow+=cHot*vH*vH*2.;'),
    });

  const horn = wrap('horn',
    { roughness: .4, clearcoat: .3, clearcoatRoughness: .3 }, {
      vdecl: 'attribute vec4 aS;varying vec4 vS;varying vec3 vL;',
      vert: 'vS=aS;vL=position;',
      decl: 'varying vec4 vS;varying vec3 vL;',
      surf: HORN_SURF.replace('FORM', FORM),
    });

  return { spine, horn };
}
