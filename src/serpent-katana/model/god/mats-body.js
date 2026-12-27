// The body's materials: the skin under the scales, the keeled scales and the belly plates.
// The dorsal spines and the horns live in mats-spines.js.
import { SCALE_SURF } from './mats-scale.js';
import { SCALE_VARY, PALETTE, COAT, COAT_COL, PULSE } from './mats-palette.js';
import { spineMats } from './mats-spines.js';

export function bodyMats(uni, wrap) {
  // Skin under the scales: dark, soft and creased; the god's light shows in its deepest seams.
  const under = wrap('under',
    { roughness: .55, clearcoat: .25, clearcoatRoughness: .4 }, {
      spine: true, uni: { uSp: uni.uSp },
      vdecl: 'varying vec4 vB;'
        + 'varying float vThin,vIn;',
      vert: `{Sp s=spAt(position.x);
        vIn=smoothstep(3.,2.2,position.x)
          *smoothstep(.15,.5,normalize((modelViewMatrix*vec4(s.T,0.)).xyz).z);
        float a=position.y; Sp s2=spAt(position.x+.06);
        vec3 p=skinP(a,s), du=skinP(a,s2)-p, da=skinP(a+.02,s)-p;
        gN=normalize(cross(du,da)+vec3(1e-9)); gP=p;
        vB=vec4(position.x,a,s.vis,s.r);
        float h=s.hood/(s.hood+s.r+1e-4);
        vThin=h*smoothstep(.35,.95,abs(sin(a)))
          +smoothstep(150.,185.,position.x)*.7;}`,
      decl: `varying vec4 vB;varying float vThin,vIn;`
        + `${PULSE}`,
      surf: `{float u=vB.x, a=vB.y;
        float n=vn(vec3(u*6.,a*vB.w*6.,1.))*.62
          +vn(vec3(u*19.,a*vB.w*19.,4.))*.3;
        float e=vB.z-n*.86-.08; if(e<0.)discard;
        vec3 k=coat(u,a);
        float cr=vn(vec3(u*16.,a*vB.w*5.,2.))
          +.5*vn(vec3(u*30.,a*vB.w*11.,5.));
        diffuseColor.rgb=mix(vec3(.012,.017,.03),vec3(.05,.045,.065),vThin*.6)
          *(.6+.6*cr);
        normal=bumpN(normal,cr*.012); gOcc=.55;
        float back=1.-smoothstep(2.0,2.3,abs(a));  // the belly keel
        gGlow=cIce*(k.y*3.5+.10*back)*pulse(u)*uRage*(.5+.8*cr)
          +cHot*smoothstep(.045,0.,e)*step(vB.z,.985)*(.25+1.6*n*n);
        gThin=vThin; gThinCol=vec3(.02,.05,.10); roughnessFactor=.5;
        diffuseColor.rgb=mix(diffuseColor.rgb,cFlesh*.22,vIn);
        gOcc*=1.-.9*vIn; gGlow*=1.-vIn; roughnessFactor=mix(.5,.7,vIn);}`,
    });

  const scale = wrap('scale',
    { roughness: .36, clearcoat: .55, clearcoatRoughness: .22, specularIntensity: 1 }, {
      spine: true, uni: { uSp: uni.uSp },
      vdecl: `attribute vec4 aS,iA,iB;${SCALE_VARY}`
        + `varying float vThin;${PALETTE}${COAT}${COAT_COL}${PULSE}`,
      vert: `{float u=iA.x, a=iA.y, rnd=iB.x;
        Sp s=spAt(u);
        vec3 C=skinP(a,s);
        vec3 du=(skinP(a,spAt(u+.12))-C)/.12;
        vec3 da=(skinP(a+.03,s)-C)/.03;
        float st=length(du), sa=length(da);
        vec3 X=du/max(st,1e-5), Y=da/max(sa,1e-5);
        vec3 N=normalize(cross(X,Y)+vec3(1e-9));
        Y=cross(N,X);
        float f=smoothstep(rnd*.72,rnd*.72+.28,
          s.vis);
        float len=iA.z*s.r;
        float wid=min(iA.w*sa*1.32,iA.w*s.r*2.1);
        vec3 q=position*vec3(len,wid,len);
        // Squeezed scales ride up on each other; stretched ones lie flat and bare the skin.
        q.z+=max(0.,q.x+.3*len)
          *(clamp(1.-st,-.12,.55)*.55+(iB.y-.5)*.05+s.k.w*.10);
        q.x*=mix(1.,clamp(st,.8,1.1),.5);
        q.y+=(iB.z-.5)*.06*len;
        if(position.z>-1.)
          q.z-=q.y*q.y/(2.4*max(s.r,.05));
        vec3 gn=normalize(normal/vec3(len,wid,len)
          +vec3(0.,0.,1e-6));
        float h=1.-f, tw=h*(rnd*9.-4.5);
        q=q*f;
        mat2 M=mat2(cos(tw),sin(tw),-sin(tw),cos(tw));
        q.xz=M*q.xz; gn.xz=M*gn.xz;
        vec3 off=N*h*(1.2+3.*iB.y)
          +X*h*(iB.z-.3)*4.;
        gP=C+X*q.x+Y*q.y+N*q.z+off;
        gN=X*gn.x+Y*gn.y+N*gn.z;
        if(f<=0.)gP=C;
        vec3 k=coat(u,a);
        vS=aS;
        vI=vec4(rnd,
          smoothstep(3.,2.2,u)*smoothstep(.15,.5,normalize((modelViewMatrix*vec4(s.T,0.)).xyz).z),
          h*step(.001,f),len);
        vCol=coatCol(k,a,rnd);
        vGlow=smoothstep(.12,.75,k.y)*pulse(u);
        vOcc=1.-.35*smoothstep(1.2,2.4,abs(a));
        float hd=s.hood/(s.hood+s.r+1e-4);
        vThin=hd*smoothstep(.5,1.,abs(sin(a)))*.45
          +smoothstep(150.,185.,u)*.4;}`,
      decl: `${SCALE_VARY}`
        + `varying float vThin;`,
      surf: `${SCALE_SURF}`
        + `gThin=vThin;gThinCol=vec3(.012,.035,.075);`,
    });

  const plate = wrap('plate',
    { roughness: .42, clearcoat: .32, clearcoatRoughness: .28 }, {
      spine: true, uni: { uSp: uni.uSp },
      vdecl: `attribute vec4 aS,iA,iB;`
        + `${SCALE_VARY}`,
      vert: `{float u=iA.x, rnd=iB.x, sp=.98*position.y, a=3.14159265+sp;
        Sp s=spAt(u);
        float f=smoothstep(rnd*.6,rnd*.6+.4,s.vis);
        float len=iA.z*s.r;
        Sp s1=spAt(u+position.x*len);
        vec3 C=skinP(a,s1);
        vec3 du=(skinP(a,spAt(u+position.x*len+.12))-C)
          /.12;
        vec3 da=(skinP(a+.03,s1)-C)/.03;
        float st=length(du);
        vec3 N=normalize(cross(du,da)+vec3(1e-9));
        vec3 X=normalize(du), Y=cross(N,X);
        float lift=(position.z+max(0.,position.x+.3)
          *clamp(1.-st,-.1,.5)*.5)*len;
        gP=C+N*(lift+(1.-f)*2.5*rnd);
        vec3 gn=normalize(vec3(normal.x,normal.y*len/max(s.r,.02),normal.z)
          +vec3(0.,0.,1e-6));
        gN=X*gn.x+Y*gn.y+N*gn.z;
        if(f<=0.)gP=s.P;
        vS=aS;
        vI=vec4(rnd,
          smoothstep(3.4,2.5,u)*smoothstep(.15,.5,normalize((modelViewMatrix*vec4(s.T,0.)).xyz).z),
          1.-f,len);
        vCol=mix(vec3(.034,.056,.092),vec3(.088,.140,.222),
          (.6+.4*rnd)*(1.-.75*aS.x*aS.x));
        vGlow=0.;
        vOcc=.8-.25*aS.x*aS.x;}`,
      decl: SCALE_VARY,
      surf: `{float t=vS.y, s=vS.x, rnd=vI.x;
        float n=fb(vec3(s*7.+rnd*20.,t*3.,rnd*9.));
        diffuseColor.rgb=vCol*(.72+.55*n);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.02,.028,.045),
          smoothstep(.5,.85,vn(vec3(s*4.+rnd*50.,t*1.5,1.)))*.4);
        float sc=smoothstep(.93,1.,vn(vec3(s*40.,t*3.+s*8.,rnd*30.)));
        normal=bumpN(normal,(n*.02-sc*.01)*vI.w);
        roughnessFactor=.36+.25*n;
        gOcc=vOcc*smoothstep(-.1,.42,t);
        gIri=.05;
        gGlow=cHot*(pow(vI.z,3.)*vS.z*smoothstep(.45,.75,n)*.9
          +smoothstep(.02,.3,vI.z)*pow(vS.z,5.)*smoothstep(.3,.7,n)*1.1);
        diffuseColor.rgb=mix(diffuseColor.rgb,cFlesh*.22,vI.y);
        gOcc*=1.-.92*vI.y;
        roughnessFactor=mix(roughnessFactor,.7,vI.y);}`,
    });

  return { under, scale, plate, ...spineMats(uni, wrap) };
}
