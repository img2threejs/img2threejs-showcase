// The head's materials: the sculpted hide and the small head scales. The wet parts live in mats-flesh.js.
import { SCALE_SURF } from './mats-scale.js';
import { SCALE_VARY, PALETTE, FORM } from './mats-palette.js';
import { fleshMats } from './mats-flesh.js';

export function headMats(uni, wrap) {
  // Head hide: shields with worn faces and dark seams, turning into wet flesh inside the jaws.
  const skin = wrap('skin',
    { roughness: .4, clearcoat: .6, clearcoatRoughness: .2 }, {
      uni: { uThroat: uni.uThroat, uGape: uni.uGape },  // throat glow, jaw opening
      vdecl: 'attribute vec4 aData,aMore;varying vec4 vD,vM;varying vec3 vL;',
      vert: 'vD=aData;vM=aMore;vL=position;',
      decl: `varying vec4 vD,vM;varying vec3 vL;`
        + `uniform float uThroat,uGape;float gShut=1.;`,
      post: `reflectedLight.directDiffuse*=gShut;
        reflectedLight.directSpecular*=gShut;
        reflectedLight.indirectSpecular*=gShut;
        reflectedLight.indirectDiffuse*=gShut;
        #ifdef USE_CLEARCOAT
        clearcoatSpecularDirect*=gShut;
        clearcoatSpecularIndirect*=gShut;
        #endif
        `,
      surf: `{float wet=smoothstep(.25,.7,vD.x), seam=vD.y*.5, rnd=vD.z, mask=vM.y, x=vL.x, z=abs(vL.z);
        float px=length(fwidth(vL));
        float near_=clamp(1.-px*11.,0.,1.);
        float g=1.-smoothstep(.0,.05+px*.7,seam);
        float n=fb(vL*3.1), pore=vn(vL*34.);
        float fine=vn(vL*vec3(18.,46.,46.));
        // A dark mask runs back through the eye; pale lips below it.
        float eyeBand=exp(-pow((vL.y-mix(.42,.15,smoothstep(5.,1.,x)))/.42,2.))
          *smoothstep(7.4,6.3,x)*smoothstep(1.1,1.6,z);
        float lip=smoothstep(.62,.2,vM.z*2.)*step(.0,x);  // pale lips below the mask
        vec3 c=mix(cGround*1.25,cSteel*1.05,
          smoothstep(.3,.75,n)*.55+.35*rnd);
        c=mix(c,cPale*.62,
          lip*(.45+.4*rnd)*(1.-smoothstep(.55,.75,vn(vL*2.4+7.))*.7));
        c=mix(c,cInk,eyeBand*.85);
        c*=.78+.5*rnd;
        c=mix(c,cGround*.8,1.-mask);
        float worn=smoothstep(.5,.85,vn(vL*5.)*.7+seam*1.1)*mask;
        c=mix(c,c*1.55+.012,worn*.5);
        vec2 sq=vec2(vL.x*.9+vL.y*1.4,vL.y*.5-vL.x*.35+vL.z*.8);
        float scar=smoothstep(.93,.99,vn(vec3(sq.x*.8,sq.y*17.,floor(sq.x*.6))))
          *smoothstep(.5,.7,vn(vL*.8+9.))*mask;
        c=mix(c,vec3(.12,.135,.15),scar*.6*near_);
        c*=1.-.8*g*mask;
        float rough=mix(.33,.5,n)+.12*worn+g*.2;  // seams are rougher
        normal=bumpN(normal,
          (pore*.004+fine*.003-scar*.006)*near_*(1.-wet)+n*.012*wet);
        // Flesh: thin wet skin over muscle, with veins, darker towards the gullet.
        float vein=pow(max(0.,1.-abs(fb(vL*vec3(1.2,2.2,2.2)+11.)-.5)*7.),2.)*.7;
        float deep=smoothstep(4.5,-.5,x);
        vec3 fl=mix(cFlesh*1.5,cFlesh*.34,deep)*(.75+.5*n);
        fl=mix(fl,vec3(.030,.016,.034),vein*.6);
        diffuseColor.rgb=mix(c,fl,wet);
        roughnessFactor=mix(rough,.31+.14*pore,wet);
        gOcc=pow(vD.w,1.35)*mix(1.,.62,g*mask)*mix(1.,.66,wet);
        gThin=wet*.25; gThinCol=cFlesh*1.2; gIri=.10*(1.-wet);
        // Behind the last ribs of the palate everything is throat: dark flesh that takes no light at all.
        float thr=smoothstep(1.5,.6,x)*smoothstep(1.85,1.35,z)
          *smoothstep(.85,.5,abs(vL.y+.35));
        diffuseColor.rgb=mix(diffuseColor.rgb,cFlesh*.25,thr);
        gOcc*=1.-.9*thr;
        roughnessFactor=mix(roughnessFactor,.65,thr);
        // The other jaw keeps the light out: the less the mouth is open, the darker it is within.
        gShut=mix(1.,mix(.12,1.,smoothstep(.25,1.05,uGape)),
          wet);
        gGlow=cIce*(g*mask*(.03+.5*smoothstep(.55,.8,n)*smoothstep(3.,5.,x))*.4*uRage*(1.-lip))
          +mix(cIce,cHot,.25)*wet*pow(smoothstep(1.5,-1.,x),3.)*uThroat*(.01+.5*n*n*n);
        ${FORM}}`,
    });

  const headScale = wrap('hscale',
    { roughness: .36, clearcoat: .55, clearcoatRoughness: .22 }, {
      vdecl: `attribute vec4 aS,aI;${SCALE_VARY}`
        + `varying vec3 vL;${PALETTE}`,
      vert: `vS=aS;
        {float x=aI.z, a=aI.w, rnd=aI.x;
         float f=smoothstep(rnd*.7,rnd*.7+.3,uForm);
         vI=vec4(rnd,0.,(1.-f)*step(.001,f),.5);
         vOcc=aI.y; vL=vec3(x);
         float st=.5+.5*sin(x*1.9+a*2.3+vn(vec3(x,a*2.,1.))*3.);
         float mask=exp(-pow((a-1.45)/.2,2.));
         vec3 c=mix(cGround*1.1,cSteel,st*.8);
         c=mix(c,cInk,mask*.8);
         c=mix(c,cPale*.6,smoothstep(1.75,2.1,a)*.6);
         vCol=c*(.7+.6*rnd);
         vGlow=.0;
         gP=position*f+vec3(0.,0.,(1.-f)*3.*(.3+rnd));}`,
      decl: `${SCALE_VARY}varying vec3 vL;`,
      surf: SCALE_SURF,
    });

  return { skin, headScale, ...fleshMats(uni, wrap) };
}
