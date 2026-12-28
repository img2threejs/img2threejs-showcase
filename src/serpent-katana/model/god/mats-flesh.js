// The wet parts of the head: the flesh, the gullet behind the jaws, the tongue, the stretched cheek
// skin, the fangs and the ice-blue eye.
import * as THREE from 'three';
import { FORM } from './mats-palette.js';

export function fleshMats(uni, wrap) {
  // Wet flesh, the gullet behind the jaws, the tongue, the cheek web, the fangs.
  const FLESH = tint => `{float n=fb(vL*4.), v=pow(max(0.,1.-abs(fb(vL*vec3(1.4,2.,2.))-.5)*7.),2.);
    diffuseColor.rgb=${tint}*(.7+.6*n);
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.03,.016,.034),v*.5);
    normal=bumpN(normal,n*.03);
    roughnessFactor=.2+.12*n;
    gOcc=.8; gThin=.3; gThinCol=cFlesh*1.4;${FORM}}`;
  const fv = {
    vdecl: 'attribute vec4 aS;varying vec4 vS;varying vec3 vL;',
    vert: 'vS=aS;vL=position;',
    decl: 'varying vec4 vS;varying vec3 vL;uniform float uThroat;',
    uni: { uThroat: uni.uThroat },
  };
  const wetP = {
    roughness: .24, clearcoat: .6, clearcoatRoughness: .12,
  };
  const flesh = wrap('flesh', wetP,
    { ...fv, surf: FLESH('cFlesh*1.25') });
  const gullet = wrap('gullet',
    { ...wetP, side: THREE.BackSide },
    { ...fv, surf: `{if(vL.x>-.05)discard;
      float n=fb(vL*3.);
      diffuseColor.rgb=cFlesh*.4*(.5+n);
      normal=bumpN(normal,n*.05);
      roughnessFactor=.25;
      gOcc=.35;
      gGlow=mix(cIce,cHot,.2)*uThroat*smoothstep(.5,-1.,vL.x)*(.02+.9*n*n*n);${FORM}}` });
  const tongue = wrap('tongue', wetP,
    { ...fv, surf: `{float n=fb(vL*6.);
      diffuseColor.rgb=mix(vec3(.05,.022,.035),vec3(.018,.02,.036),
        smoothstep(0.,1.,vS.z*.5+vS.x*.3))*(.7+.6*n);
      roughnessFactor=.34;
      normal=bumpN(normal,n*.012);}`,
      // Thin and wet: it glistens, but close lightning must not burn it away.
      post: `reflectedLight.directSpecular
        =min(reflectedLight.directSpecular*.4,vec3(.55));
        #ifdef USE_CLEARCOAT
        clearcoatSpecularDirect
          =min(clearcoatSpecularDirect*.4,vec3(.5));
        #endif
        ` });
  // Stretched cheek skin: thin, veined, and light comes through it.
  const web = wrap('web',
    { ...wetP, clearcoatRoughness: .15, side: THREE.DoubleSide },
    { ...fv, surf: `{float u=vS.x, w=vS.y;
      float n=fb(vec3(u*7.,w*9.,2.));
      float ve=pow(max(0.,1.-abs(fb(vec3(u*2.2+w*1.5,w*3.-u,4.))-.5)*8.),2.);
      float v=ve+.5*pow(max(0.,1.-abs(fb(vec3(u*6.,w*7.,8.))-.5)*8.),2.);
      float str=vn(vec3(u*3.,w*46.+u*8.,2.));
      float edge=smoothstep(.93,1.,u);
      diffuseColor.rgb=mix(cFlesh*.95,cFlesh*.5,smoothstep(.7,.1,u))*(.65+.7*n);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.03,.018,.05),clamp(v,0.,1.)*.75);
      diffuseColor.rgb*=1.+edge*.5;
      normal=bumpN(normal,(n*.03+str*.022+clamp(v,0.,1.)*.018));
      roughnessFactor=.24+.15*n;
      gOcc=mix(.45,1.,u);
      gThin=.9*(1.-clamp(v,0.,1.)*.7)*(.5+.6*str);
      gThinCol=vec3(.075,.032,.045);${FORM}}` });
  const fang = wrap('fang',
    { roughness: .16, clearcoat: 1, clearcoatRoughness: .05 },
    { ...fv, uni: { ...fv.uni, uFang: uni.uFang },
      decl: fv.decl + 'uniform float uFang;',
      surf: `{float t=vS.x;
        float n=vn(vec3(vS.y*40.,t*5.,1.));
        float st=fb(vec3(vS.y*5.,t*6.,3.));
        diffuseColor.rgb=mix(vec3(.30,.265,.21),vec3(.58,.60,.60),
          smoothstep(.12,.55,t))*(.82+.3*st+.08*(n-.5));
        diffuseColor.rgb*=1.-.35*smoothstep(.62,.7,st)*smoothstep(.6,.2,t);
        roughnessFactor=.14+.14*st;
        normal=bumpN(normal,n*.0015);
        gOcc=mix(.4,1.,smoothstep(.1,.4,t));
        gThin=smoothstep(.45,1.,t)*.9;
        gThinCol=vec3(.3,.45,.6);
        gGlow=cIce*pow(t,7.)*.55*uFang;${FORM}}` });  // the fang tip glows

  // Eye: a clear wet cornea over a deep fibrous iris, shifted by refraction.
  const eye = wrap('eye',
    { roughness: .05, clearcoat: 1, clearcoatRoughness: .015, specularIntensity: 1 }, {
      uni: { uEye: uni.uEye, uSlit: uni.uSlit },  // glow and pupil width
      vdecl: 'varying vec3 vL,vC;',
      vert: 'vL=position;vC=(inverse(modelMatrix)*vec4(cameraPosition,1.)).xyz;',
      decl: 'varying vec3 vL,vC;'
        + 'uniform float uEye,uSlit;',
      surf: `{float R=length(vL);
        vec3 p=vL/R, d=normalize(vL-vC);
        vec3 q=refract(d,p,.75);
        float tt=(p.z-.52)/max(-q.z,.12);
        vec2 h=p.xy+q.xy*clamp(tt,0.,.9);
        float r=length(h), an=atan(h.y,h.x);
        float f1=vn(vec3(an*9.,r*3.,1.));
        float f2=vn(vec3(an*26.+f1*3.,r*7.,4.));
        float f3=vn(vec3(an*61.,r*16.,9.));
        float crypt=smoothstep(.35,.6,vn(vec3(h*9.,2.)));
        float fib=.10+.9*pow(f2,2.2)+.4*f3*f2+.16*f1;
        fib*=.6+.4*crypt;
        float w=mix(.27,.075,uSlit);
        float lens=sqrt(max(0.,1.-pow(abs(h.y)/.74,2.)));
        float sl=abs(h.x)/max(w*lens,.004);
        float pupil=1.-smoothstep(.86,1.1,sl);
        pupil*=1.-smoothstep(.70,.76,abs(h.y));
        float ring=exp(-pow((sl-1.35)/.4,2.))*(1.-smoothstep(.5,.75,abs(h.y)));
        float limb=smoothstep(.80,.5,r);
        vec3 iris=mix(vec3(.02,.20,.78),vec3(.42,.95,1.35),
          clamp(fib*1.2-.3+ring*.55,0.,1.))*fib;
        iris=mix(iris,vec3(.02,.10,.42)*fib,smoothstep(.3,.8,r));
        iris*=limb*(1.-pupil);
        float shade=smoothstep(.75,-.15,p.y+.1);
        // the brow's shadow falls over the top of the eye
        diffuseColor.rgb=vec3(.003,.005,.01)+iris*.12;
        roughnessFactor=.06;
        gGlow=iris*uEye*(.35+.65*shade)*1.15;
        gOcc=.35+.65*shade;
        gGlow*=smoothstep(.45,.75,uForm);
        if(uForm<.3)discard;}`,
    });

  return { flesh, gullet, tongue, web, fang, eye };
}
