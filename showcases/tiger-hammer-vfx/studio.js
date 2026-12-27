import * as T from 'three';

// Static storm cyclorama and stone set. It has no simulated weather or authored flashes.
const noise=`
float hash(vec2 i){return fract(sin(dot(i,vec2(83.17,154.3)))*12478.31);}
float grain(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1)),f.x),f.y);}`;
const sky=`
vec3 storm(vec2 p,vec3 flash){
  vec2 q=p*vec2(3.9,4.8)+vec2(.3,-.1);
  float billow=grain(q)+.53*grain(q*2.07)+.25*grain(q*4.13)+.10*grain(q*9.1);
  float banks=smoothstep(.59,1.47,billow);
  float calm=1.-smoothstep(.17,1.44,length(p*vec2(.71,1.))+smoothstep(.14,.96,p.y)*.3);
  vec3 clr=vec3(.0021,.0024,.0032)+vec3(.011,.017,.029)*banks*(.34+.66*calm);
  return clr+vec3(.039,.034,.027)*banks*flash.z*exp(-2.4*dot(p-flash.xy,p-flash.xy));
}`;
const panels=[[14,3,0,8,4,0xfff4e6,4.2],[2.6,12,-9,1,5,0xdbe6ff,2.6],[2.6,11,9,2,3,0xffd9b0,2.3],
 [12,1.4,0,3,-10,0xd3dcf6,2.8],[12,2,0,-8,5,0xb08a70,.9],[5,5,-7,6,7,0xffffff,1.3],
 [3,9,8,0,-6,0xe2e6f4,1.6],[3,9,-8,0,-6,0xffe0c0,1.4],[11,8,2,1,12,0x8a8f9c,.62]];
export function studio(renderer,scene,weapon,floorY){
  const env=new T.Scene(), skyFlash={value:new T.Vector3()};
  env.add(new T.Mesh(new T.SphereGeometry(20),new T.MeshBasicMaterial({color:0x14141a,side:T.BackSide})));
  for(const [w,h,x,y,z,c,i] of panels){const m=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({color:new T.Color(c).multiplyScalar(i),side:T.DoubleSide}));m.position.set(x,y,z);m.lookAt(0,0,0);env.add(m);}
  const pm=new T.PMREMGenerator(renderer);scene.environment=pm.fromScene(env,.012).texture;pm.dispose();env.traverse(o=>{o.geometry?.dispose();o.material?.dispose();});
  scene.environmentIntensity=.58;scene.background=new T.Color(0x050609);
  renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1;
  const backdrop=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({depthWrite:false,depthTest:false,
    uniforms:{flash:skyFlash},vertexShader:'varying vec2 screen;void main(){screen=position.xy;gl_Position=vec4(screen,.995,1.);}',
    fragmentShader:`uniform vec3 flash;varying vec2 screen;${noise}${sky}void main(){gl_FragColor=vec4(storm(screen,flash),1.);}`}));
  backdrop.frustumCulled=false;backdrop.renderOrder=-10;scene.add(backdrop);
  const stageRes={value:renderer.getSize(new T.Vector2())};
  const basalt=new T.MeshStandardMaterial({color:0x292827,roughness:.94,metalness:0,envMapIntensity:0});
  basalt.onBeforeCompile=s=>{
    s.uniforms.flash=skyFlash;s.uniforms.stageRes=stageRes;
    s.vertexShader=s.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 stone;').replace('#include <begin_vertex>','#include <begin_vertex>\nstone=(modelMatrix*vec4(position,1.)).xyz;');
    s.fragmentShader=s.fragmentShader.replace('#include <common>',`#include <common>
      uniform vec3 flash;uniform vec2 stageRes;varying vec3 stone;${noise}${sky}
      float aggregate(vec2 p){
        vec2 q=vec2(p.x+.43*p.y,p.y-.19*p.x);
        float shelves=grain(vec2(4.7,9.2)*q+grain(q*13.)*.73);
        float chips=grain(vec2(39.,51.)*q+grain(q*27.)*.74);
        float pits=grain(q*125.+3.7);
        return .56*shelves+.27*chips+.17*pits;
      }`)
      .replace('#include <color_fragment>',`#include <color_fragment>
        vec2 floorPos=stone.xz;float scuff=aggregate(floorPos);
        float strat=smoothstep(.19,.80,scuff);
        float sheen=smoothstep(.74,.97,grain(floorPos*87.))*strat;
        diffuseColor.rgb*=mix(vec3(.34,.37,.42),vec3(1.05,1.01,.94),strat);`)
      .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
        roughnessFactor=clamp(.83-.17*sheen+.15*strat,.79,.98);`)
      .replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
        float relief=scuff*.79+smoothstep(.39,.56,scuff)*.48;
        normal=normalize(normal+vec3(dFdx(relief),dFdy(relief),0.)*1.33);`)
      .replace('#include <opaque_fragment>',`vec2 q=gl_FragCoord.xy/stageRes*2.-1.;
        outgoingLight=mix(storm(q,flash),outgoingLight,exp(-max(0.,length(vViewPosition)-2.0)*1.41));
        #include <opaque_fragment>`);
  };
  // Static cracked landing site, not simulated geometry. Inner vertices slope inward;
  // the exported rigid pieces still collide against the engine's authored plane.
  const floorGeo=new T.BufferGeometry();
  // A hole in the background plane lets the tessellated crater patch meet it flush.
  const rim=[-200,-2.0,2.4,200],positions=[],index=[];
  for(const z of rim)for(const x of rim)positions.push(x,0,z);
  for(let j=0;j<3;j++)for(let i=0;i<3;i++){
    if(i===1&&j===1)continue;
    const k=j*4+i;index.push(k,k+4,k+1,k+1,k+4,k+5);
  }
  floorGeo.setAttribute('position',new T.Float32BufferAttribute(positions,3));floorGeo.setIndex(index);
  floorGeo.deleteAttribute('uv');floorGeo.computeVertexNormals();floorGeo.computeBoundingSphere();
  const craterGeo=new T.PlaneGeometry(4.4,4.4,140,140);craterGeo.rotateX(-Math.PI/2);craterGeo.translate(.20,0,.20);
  const cv=craterGeo.attributes.position;
  for(let i=0;i<cv.count;i++){
    const x=cv.getX(i)-.323035,z=cv.getZ(i),a=Math.atan2(z,x),r=Math.hypot(x,z)/(.53+.051*Math.cos(a*7)+.054*Math.sin(a*4));
    const bowl=-.056*(1-T.MathUtils.smoothstep(r,.13,.85));
    const lip=.015*Math.exp(-((r-1.0)**2)/.033)*(.63+.37*Math.cos(a*11+.5));
    const falloff=1-T.MathUtils.smoothstep(r,1.0,1.64);
    cv.setY(i,bowl+lip+falloff*.010*Math.sin(41*x+67*z)*Math.sin(64*x-53*z));
  }
  craterGeo.computeVertexNormals();
  for(const g of [floorGeo,craterGeo]){
    const floor=new T.Mesh(g,basalt);floor.position.y=floorY;floor.receiveShadow=true;scene.add(floor);
  }
  function light(col,intensity,x,y,z){const l=new T.DirectionalLight(col,intensity*.60);l.position.set(x,y,z).multiplyScalar(.32);scene.add(l);return l;}
  const key=light(0xfff0dd,1.91,-9,12,14);light(0xdfe6ff,.45,10,2,10);light(0xd0d9f4,1.77,7,7,-11);light(0xffd2a6,.83,-10,-2,-7);scene.add(key.target);
  key.castShadow=true;Object.assign(key.shadow.camera,{near:.1,far:18,left:-3.7,right:3.7,top:3.2,bottom:-3.2});key.shadow.mapSize.set(2048,2048);key.shadow.normalBias=.007;key.shadow.bias=-.00025;
  return {key,skyFlash,stageRes};
}
