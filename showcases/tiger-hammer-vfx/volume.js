import * as T from 'three';

const vert=`out vec3 exitP;
void main(){exitP=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;
const frag=`precision highp float;
precision highp sampler3D;
in vec3 exitP;out vec4 result;
uniform sampler3D field;
uniform sampler2D sceneDepth;
uniform vec3 boxMin,boxMax,eye,tint,hue;
uniform vec2 viewport;
uniform mat4 clipToWorld;
uniform float cell,extinction,heatGain,type;
uniform int keyCount;
uniform vec4 lookColor[8];
uniform float lookKey[8],lookGain[8];
uniform vec3 lampPos[3], lampRgb[3];
vec2 sampleField(vec3 p){return texture(field,(p-boxMin)/(boxMax-boxMin)).rg;}
vec3 thermal(float t){
  vec3 a=mix(vec3(.035,.0006,.00012),vec3(.83,.019,.00075),smoothstep(.16,.56,t));
  a=mix(a,vec3(1.0,.28,.018),smoothstep(.53,.80,t));
  a=mix(a,vec3(1.,.61,.17),smoothstep(.79,.94,t));
  return mix(a,vec3(1.,.925,.69),smoothstep(.91,1.,t));
}
vec4 curve(float at){
  if(keyCount==0)return vec4(1.);
  vec4 v=vec4(lookColor[0].rgb*lookGain[0],lookColor[0].a);
  for(int i=1;i<8;i++){
    if(i>=keyCount)break;
    float x=clamp((at-lookKey[i-1])/max(.00001,lookKey[i]-lookKey[i-1]),0.,1.);
    v=mix(v,vec4(lookColor[i].rgb*lookGain[i],lookColor[i].a),x);
    if(at<=lookKey[i])break;
  }
  return v;
}
void main(){
  vec3 dir=normalize(exitP-eye), safe=sign(dir+vec3(1e-8))*max(abs(dir),vec3(1e-7));
  vec3 a=(boxMin-eye)/safe,b=(boxMax-eye)/safe;
  vec3 near3=min(a,b),far3=max(a,b);
  float lo=max(0.,max(near3.x,max(near3.y,near3.z))),hi=min(far3.x,min(far3.y,far3.z));
  vec2 uv=gl_FragCoord.xy/viewport;
  float z=texture(sceneDepth,uv).r;
  if(z<.999999){vec4 opaque=clipToWorld*vec4(uv*2.-1.,z*2.-1.,1.);hi=min(hi,dot(opaque.xyz/opaque.w-eye,dir));}
  if(hi<=lo)discard;
  int steps=int(clamp(ceil((hi-lo)/(cell*.56)),10.,80.));float dt=(hi-lo)/float(steps),trans=1.;
  vec3 accum=vec3(0.), l=normalize(vec3(-.53,.76,.38));
  float phase=.19+.62*fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))));
  for(int i=0;i<80;i++){
    if(i>=steps||trans<.012)break;
    vec3 p=eye+dir*(lo+(float(i)+phase)*dt);vec2 den=sampleField(p);
    vec3 margin=min(p-boxMin,boxMax-p);
    float edge=2.1*cell;
    float d=den.x*smoothstep(0.,edge,min(margin.x,min(margin.y,margin.z))), t=den.y;
    if(d<.0017&&t<.025)continue;
    float shadow=0.;
    for(int j=1;j<=5;j++){
      vec3 pL=p+l*(float(j)*1.7*cell);
      if(all(greaterThan(pL,boxMin))&&all(lessThan(pL,boxMax)))shadow+=sampleField(pL).x;
    }
    float shade=exp(-shadow*cell*extinction*6.3);
    vec4 c=curve(type==2.?d:t);
    float sigma=pow(max(0.,d-(type==2. ? .029 : .013)),type==2.?1.49:1.38);
    float smokeA=1.-exp(-extinction*sigma*c.a*dt);
    vec3 lit=tint*(.047+.55*shade)+hue*(.013+.07*shade)*pow(d,.6);
    if(type==2.)lit*=mix(1.15,.49,smoothstep(.14,.79,d));
    for(int l=0;l<3;l++){
      vec3 delta=lampPos[l]-p;
      float localDepth=.62*sampleField(clamp(p+.23*delta,boxMin,boxMax)).x+
        .38*sampleField(clamp(p+.53*delta,boxMin,boxMax)).x;
      lit+=lampRgb[l]*exp(-localDepth*cell*extinction*2.7)/(.23+dot(delta,delta)*8.);
    }
    vec3 plume=lit*smokeA;
    if(type==0.){
      float hot=pow(max(0.,(t-.115)/.885),1.7)*smoothstep(.012,.27,d);
      vec3 fire=thermal(t)*mix(vec3(1.),c.rgb,.12);
      plume+=fire*hot*heatGain*dt;
      smokeA=1.-(1.-smokeA)*exp(-hot*dt*2.6);
    }
    accum+=plume*trans;trans*=1.-smokeA;
  }
  if(1.-trans<.003&&dot(accum,vec3(1.))<.002)discard;
  result=vec4(accum,1.-trans);
}`;

const f16=T.DataUtils.toHalfFloat;
export class Volume {
  constructor(meta,entry,stage){
    const {origin,size,cell,look}=meta, shader=entry.medium;
    const lo=new T.Vector3(...origin),span=meta.displaySpan?new T.Vector3(...meta.displaySpan):new T.Vector3(...size).multiplyScalar(cell);
    const hi=lo.clone().add(span);
    const keys=look?.keys??[], count=size.reduce((a,b)=>a*b,2);
    this.tex=new T.Data3DTexture(new Uint16Array(count),...size);
    this.tex.format=T.RGFormat;this.tex.type=T.HalfFloatType;this.tex.minFilter=this.tex.magFilter=T.LinearFilter;
    this.tex.unpackAlignment=1;
    this.meta=meta;
    this.u={};
    const tint=new T.Color(shader==='violet'?0x59499a:shader==='dust'?0x746753:shader==='smoke'?0x363435:0x3d2721);
    const hue=new T.Color(shader==='violet'?0x6230ef:shader==='dust'?0x866350:0x684a42);
    const dict={field:this.tex,sceneDepth:stage.depth.depthTexture,boxMin:lo,boxMax:hi,eye:stage.camera.position,
      viewport:stage.size,clipToWorld:stage.clipToWorld,cell,tint,hue,extinction:entry.extinction??12,heatGain:entry.heat??32,
      type:shader==='fire'?0:shader==='violet'||shader==='dust'?2:1,
      keyCount:keys.length,lookColor:Array.from({length:8},(_,i)=>new T.Vector4(...(keys[i]?.slice(1,5)??[1,1,1,1]))),
      lookKey:Array.from({length:8},(_,i)=>keys[i]?.[0]??1),lookGain:Array.from({length:8},(_,i)=>keys[i]?.[6]??1),
      lampPos:Array.from({length:3},()=>new T.Vector3()),lampRgb:Array.from({length:3},()=>new T.Vector3())};
    Object.entries(dict).forEach(([k,v])=>this.u[k]={value:v});
    const mat=new T.ShaderMaterial({uniforms:this.u,vertexShader:vert,fragmentShader:frag,glslVersion:T.GLSL3,side:T.BackSide,
      depthTest:false,depthWrite:false,transparent:true,premultipliedAlpha:true,blending:T.CustomBlending,blendSrc:T.OneFactor,blendDst:T.OneMinusSrcAlphaFactor,
      toneMapped:false});
    // Bake translation into the geometry: ray and depth reconstruction share world coordinates.
    const geo=new T.BoxGeometry(...span.toArray());geo.translate(...lo.clone().addScaledVector(span,.5).toArray());
    this.mesh=new T.Mesh(geo,mat);this.mesh.layers.set(1);this.mesh.renderOrder=1;stage.scene.add(this.mesh);
  }
  setLights(lamps){
    const pos=this.u.lampPos.value,rgb=this.u.lampRgb.value;
    for(let i=0;i<3;i++){
      const l=lamps[i];
      if(l){pos[i].copy(l.p);rgb[i].set(l.c.r,l.c.g,l.c.b).multiplyScalar(l.e*(l.impact?.042:.016));}
      else rgb[i].set(0,0,0);
    }
  }
  update(grid){
    if(grid===this.previous){
      this.mesh.visible=this.stats.nonempty>0;return this.stats;
    }
    let nonempty=0,hot=0,x=0,y=0,z=0;
    const [nx,ny]=this.meta.size, output=this.tex.image.data;
    for(let i=0,k=0;i<grid.length;i+=2,k++){
      const d=grid[i]/65535,t=grid[i+1]/65535;
      output[i]=f16(d);output[i+1]=f16(t);
      if(d>.006||t>.035)nonempty++;
      const e=t*t*t*d;if(e>1e-5){hot+=e;x+=e*(k%nx+.5);y+=e*(Math.floor(k/nx)%ny+.5);z+=e*(Math.floor(k/(nx*ny))+.5);}
    }
    this.tex.needsUpdate=nonempty>0;this.mesh.visible=nonempty>0;
    const p=new T.Vector3(x,y,z).multiplyScalar(hot?this.meta.cell/hot:0).add(this.u.boxMin.value);
    this.previous=grid;this.stats={nonempty,hot,p};
    return this.stats;
  }
}
