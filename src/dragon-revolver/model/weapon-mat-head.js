import { patch } from './weapon-mat-patch.js';

// Voronoi plate distance and the plate height field, in object space with |z|.
export const HEAD_PLATES = `
  vec2 plates(vec3 p){p.z=abs(p.z);p*=vec3(13.,16.,15.);vec3 i=floor(p),f=fract(p);float a=9.,b=9.;for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++)for(int z=-1;z<=1;z++){vec3 g=vec3(x,y,z),r=g+h33(i+g+40.)*.85-f;float d=dot(r,r);if(d<a){b=a;a=d;}else b=min(b,d);}a=sqrt(a);b=sqrt(b);return vec2(b-a,a);}
  float hgt(vec3 p){vec2 v=plates(p);return smoothstep(0.,.22,v.x)*.6+(1.-v.y*v.y)*.55+smoothstep(.3,.0,v.y)*.12;}`;

// Dragon head: voronoi plates in object space + crisp inlay from a distance attribute + glowing cracks.
export function dressHead(M) {
  M.head.userData.fn = HEAD_PLATES;
  patch(M.head, {
    attr: '@ vec2 aMask;varying vec2 vMask;',
    vert: 'vMask=aMask;',
    surface: `
   float msk=vMask.x;float fw=max(fwidth(vMask.y),.0006);float gd=1.-smoothstep(-fw,fw,vMask.y);float grv=(1.-smoothstep(.0,.006+fw,abs(vMask.y)));
   vec3 no=normalize(vObjN);float e=.0022;float h0=hgt(vObj);vec3 g=vec3(hgt(vObj+vec3(e,0,0))-h0,hgt(vObj+vec3(0,e,0))-h0,hgt(vObj+vec3(0,0,e))-h0)/e*.03*msk*(1.-gd);
   vec3 q=vObj*60.;float s0=fb(q);g+=vec3(fb(q+vec3(.4,0,0))-s0,fb(q+vec3(0,.4,0))-s0,fb(q+vec3(0,0,.4))-s0)*.28;
   g-=no*dot(g,no);normal=normalize(normal-normalMatrix*g);
   float crack=1.-smoothstep(0.,.13,plates(vObj).x);float wear=smoothstep(.6,1.05,h0)*msk;
   vec3 stl=mix(vec3(.085,.088,.10),vec3(.36,.36,.39),wear*.75+(1.-msk)*.35)*(.7+.6*s0);stl*=1.-.8*crack*msk;
   diffuseColor.rgb=mix(stl,vec3(1.,.56,.17)*(.8+.35*s0),gd);diffuseColor.rgb*=1.-.8*grv;
   roughnessFactor=clamp(mix(.3+.3*s0+crack*msk*.3,.2+.15*s0,gd),.08,1.);`,
    glow: `{float n=fb(vObj*7.+vec3(-uTime*.5,0.,0.));float back=smoothstep(.75,.0,vObj.x);float k=crack*msk*(1.-gd)*smoothstep(.75-uHeat*.45,1.05-uHeat*.3,n+back*.45)*sqrt(uHeat);totalEmissiveRadiance+=vec3(1.,.17,.012)*k*1.7+vec3(1.,.5,.1)*k*k*k*1.2;}`,
  });
  M.head.customProgramCacheKey = () => 'head';
}
