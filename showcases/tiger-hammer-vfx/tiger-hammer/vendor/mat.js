// The hammer's materials: carved white-tiger stone, forged black iron, antique gold, leather, amber, jade.
import * as THREE from 'three';
import { patch, jade } from './lib/mats.js';

const phys = o => new THREE.MeshPhysicalMaterial(o);
// How high the charge has climbed: shared by every inlay on the hammer.
export const CHARGE = { uFront: { value: -5 }, uCharge: { value: 0 } };

// aData = (signed distance to the nearest black stripe, inside-mouth, lock ridge coordinate or -1, occlusion)
export function fur({ smooth = false } = {}) {
  const m = patch(phys({ color: 0xffffff, metalness: 0, roughness: .5, clearcoat: .1, clearcoatRoughness: .4 }), {
    data: true,
    uniforms: CHARGE,
    // the black inlay takes the charge: a jagged live thread down the middle of each stripe
    glow: `{float c=vData.x+.034+(fb(vObj*11.+vec3(0.,uTime*2.5,0.))-.5)*.075;
      float below=1.-smoothstep(uFront-.15,uFront+.15,vObj.y),band=exp(-abs(vObj.y-uFront)*3.5);
      totalEmissiveRadiance+=(vec3(2.2,1.35,.36)*exp(-c*c*11000.)+vec3(.55,.22,.02)*exp(-c*c*1100.)*.4)*step(vData.x,.012)*(1.-vData.y)*uCharge*(below*.65+band*1.5);}`,
    surface: `{float sd=vData.x;float aa=fwidth(sd)*.8+.0015;float st=1.-smoothstep(-aa,aa,sd);
      vec3 q=vObj-vec3(1.45,3.55,0.);float r=length(q);vec2 dir=vec2(atan(q.y,length(q.z)+.25),atan(q.z,-q.x+.6));
      float c=fb(vObj*5.),f=vn(vObj*120.),fw=fwidth(vObj.x)+fwidth(vObj.y)+fwidth(vObj.z);
      // the carver's work: grooves running the length of every lock, its edges cut under, fine strokes elsewhere
      float lk=smoothstep(-.03,.0,vData.z);
      float across=vData.z*4.+(vn(vObj*5.)-.5)*.25;
      float gr=lk*(1.-smoothstep(.02,.09+fwidth(across),abs(fract(across)-.5)))*smoothstep(.1,.2,vData.z)*(1.-smoothstep(.8,.9,vData.z))*smoothstep(.3,.6,vn(vObj*3.7+5.));
      float under=lk*smoothstep(.37,.5,abs(vData.z-.5));
      float n=vn(vec3(dir.x*96.+fb(vObj*3.)*4.,r*5.5,dir.y*40.));
      float cut=(1.-lk)*smoothstep(.7-fwidth(n),.82+fwidth(n),n)*smoothstep(.45,.7,vn(vObj*4.5));
      float tool=max(gr*.8,cut*.6);
      // hairline age cracks, wandering and broken
      float cn=fb(vObj*2.3+vec3(fb(vObj*5.5),fb(vObj*5.5+9.),fb(vObj*5.5+17.))*.8);
      float crack=(1.-smoothstep(0.,fwidth(cn)*.9+.0028,abs(cn-.5)))*smoothstep(.42,.6,fb(vObj*1.6+3.));
      float cm=fb(vObj*7.+vec3(fb(vObj*16.)*.7));
      crack=max(crack,(1.-smoothstep(0.,fwidth(cm)*.8+.002,abs(cm-.52)))*smoothstep(.66,.78,fb(vObj*3.1+11.))*.4);
      float vein=smoothstep(.035,0.,abs(fb(vObj*3.4+fb(vObj*7.)*1.7)-.5));
      float lip=(1.-smoothstep(.006,.022,sd))*(1.-st);
      vec3 ivory=vec3(.57,.532,.478)*(1.-.13*vein)*(.84+.3*c)*(.96+.08*f);
      ivory*=1.-.2*tool-.3*under;
      ivory*=1.+.14*lip;
      ivory=mix(ivory,ivory*vec3(.44,.31,.19),crack*.85);
      // age gathers warm and brown in the hollows
      float low=1.-smoothstep(.3,.97,vData.w);
      ivory*=mix(vec3(1.),vec3(.70,.60,.47),max(low,max(tool,under)*.55));
      vec3 ink=vec3(.010,.0105,.015)*(1.+.9*tool+.6*crack);
      vec3 col=mix(ivory,ink,st);
      col=mix(col,vec3(.035,.004,.005)*(.5+fb(vObj*14.)),vData.y);
      diffuseColor.rgb=col*mix(.34,1.,vData.w);
      roughnessFactor=mix(.48,.3,st)+(c-.5)*.2+tool*.12;roughnessFactor=mix(roughnessFactor,.3,vData.y);
      float near=1.-smoothstep(.006,.02,fw);
      normal=bump(normal,(-tool*.0075-under*.006-crack*.0022)*near-st*.011+f*.0009*near,1.);}`,
  });
  m.customProgramCacheKey = () => 'fur' + smooth;
  return m;
}

// Antique gold with tarnish in the hollows. uv-free; engraving comes from geometry or `chase`.
export function gold({ chase = 0, rough = .42, scroll = 0 } = {}) {
  const m = patch(phys({ color: 0xbf9250, metalness: 1, roughness: rough }), {
    surface: `{float c=fb(vObj*7.),f=vn(vObj*90.);diffuseColor.rgb*=.68+.62*c;roughnessFactor=clamp(roughnessFactor+(.5-c)*.3+(f-.5)*.1,.14,.8);
      float h=f*.0012;
      if(${chase.toFixed(1)}>0.){float a=atan(vObj.z,vObj.x)*6.;float y=vObj.y*${chase.toFixed(1)};
        float e=sin(a*2.+sin(y)*2.2)*sin(y*.5+sin(a*2.)*1.6);float l=smoothstep(.02,.4,abs(e));
        diffuseColor.rgb*=.55+.45*l;h+=l*.004;}
      if(${scroll.toFixed(1)}>0.){
        // running scrolls cut round the collar: paired spirals, turn and turn about
        vec2 s=vec2(atan(vObj.x,vObj.z)*${scroll.toFixed(3)},vObj.y)/.125;vec2 cell=floor(s);vec2 q=fract(s)-.5;
        float way=mod(cell.x,2.)*2.-1.;q.x*=way;float rr=length(q),th=atan(q.y,q.x)/6.2832;
        float line=abs(fract(rr*2.6-th)-.5);float aa=fwidth(rr*2.6)+.02;
        float groove=smoothstep(.2+aa,.2-aa,line)*smoothstep(.52,.44,rr)*(1.-smoothstep(.03,.07,fwidth(s.x)+fwidth(s.y)-.2));
        float side=1.-abs(normalize(vObjN).y);groove*=smoothstep(.6,.9,side);
        diffuseColor.rgb*=1.-.62*groove;roughnessFactor+=groove*.2;h-=groove*.006;}
      normal=bump(normal,h,1.);}`,
  });
  m.customProgramCacheKey=()=>'gold'+chase+':'+rough+':'+scroll;return m;
}

// Hammered dark iron with bronze veins.
export function iron({ veins = 1, dent = 1, color = 0x3b3d48 } = {}) {
  return patch(phys({ color, metalness: .92, roughness: .42, clearcoat: .15, clearcoatRoughness: .35 }), {
    surface: `{float c=fb(vObj*4.),f=vn(vObj*34.);float h=fb(vObj*11.);
      float v=1.-abs(fb(vObj*5.+fb(vObj*9.)*1.6)-.5)*2.;v=smoothstep(.955,.995,v)*${veins.toFixed(2)};
      diffuseColor.rgb*=.55+.9*c+(f-.5)*.45;diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.34,.19,.07),v*.75);
      roughnessFactor=clamp(roughnessFactor+(c-.5)*.35+(f-.5)*.2,.2,.8);
      normal=bump(normal,h*.022*${dent.toFixed(2)}+f*.002,1.);}`,
  });
}

export const leather = () => patch(phys({ color: 0x15110f, metalness: 0, roughness: .48, clearcoat: .35, clearcoatRoughness: .3, sheen: .4, sheenColor: 0x6a5a50, sheenRoughness: .5 }), {
  surface: `{float f=vn(vObj*95.),c=fb(vObj*12.);diffuseColor.rgb*=.6+.8*c;normal=bump(normal,f*.0028,1.);roughnessFactor+=(f-.5)*.15;}`,
});

export const ivoryTooth = () => patch(phys({ color: 0xd9bd86, metalness: 0, roughness: .22, clearcoat: .8, clearcoatRoughness: .1 }), {
  surface: `{float c=fb(vObj*14.);diffuseColor.rgb*=.75+.5*c;}`,
});
export const noseLeather = () => patch(phys({ color: 0x161114, metalness: 0, roughness: .48, clearcoat: .3 }), {
  surface: `{float f=vn(vObj*60.);normal=bump(normal,f*.006,1.);}`,
});

export function amber(glow = .5) {
  return patch(phys({ color: 0x8a3a03, metalness: .1, roughness: .05, clearcoat: 1, clearcoatRoughness: .015 }), {
    // three depths under the skin: cracks, clouds and flecks that slide past each other as the eye moves
    surface: `{vec3 dir=-normalize(vObjV);float a=fb(vObj*7.);diffuseColor.rgb*=.45+1.1*a;}`,
    glow: `{vec3 dir=-normalize(vObjV);float ndv=abs(dot(normal,normalize(vViewPosition)));
      vec3 light=vec3(0.);float shade=1.;
      for(int i=1;i<=3;i++){vec3 q=vObj+dir*(.075*float(i));float a=fb(q*6.5+float(i)*3.1),b=fb(q*13.+a*3.);
        float crack=(1.-smoothstep(0.,.03,abs(b-.5)))*smoothstep(.45,.65,a);
        float fleck=smoothstep(.74,.82,vn(q*34.));
        float fall=1./float(i);
        light+=(vec3(.62,.19,.006)*smoothstep(.3,.75,a)+vec3(1.,.5,.07)*crack*1.3)*fall*shade;
        shade*=1.-.75*fleck*fall-.25*smoothstep(.62,.8,b);}
      float core=pow(max(dot(normal,normalize(vec3(-.25,-.55,.8))),0.),2.2);
      totalEmissiveRadiance+=light*(.16+core*.85)*(.35+.65*ndv)*${glow.toFixed(2)}*1.25*(1.+uHeat*5.);}`,
  });
}

export const jadeMat = () => jade(0x86a98b, { glow: .02 });
export const flat = (color, o = {}) => phys({ color, roughness: .5, metalness: 0, ...o });
