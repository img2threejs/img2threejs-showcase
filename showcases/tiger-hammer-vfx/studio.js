import * as T from 'three';
import {createImpactGround} from './impact-view.js';
import {FissureMask} from './stone.js';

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
  vec3 clr=vec3(.0017,.0028,.0064)+vec3(.010,.025,.062)*banks*(.25+.75*calm);
  return clr+vec3(.065,.033,.011)*banks*flash.z*exp(-4.5*dot(p-flash.xy,p-flash.xy));
}`;
const panels=[[14,3,0,8,4,0xfff4e6,4.2],[2.6,12,-9,1,5,0xdbe6ff,2.6],[2.6,11,9,2,3,0xffd9b0,2.3],
 [12,1.4,0,3,-10,0xd3dcf6,2.8],[12,2,0,-8,5,0xb08a70,.9],[5,5,-7,6,7,0xffffff,1.3],
 [3,9,8,0,-6,0xe2e6f4,1.6],[3,9,-8,0,-6,0xffe0c0,1.4],[11,8,2,1,12,0x8a8f9c,.62]];
export function studio(renderer,scene,weapon,floorY,grid,impactCenter){
  const env=new T.Scene(), skyFlash={value:new T.Vector3()};
  env.add(new T.Mesh(new T.SphereGeometry(20),new T.MeshBasicMaterial({color:0x14141a,side:T.BackSide})));
  for(const [w,h,x,y,z,c,i] of panels){const m=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({color:new T.Color(c).multiplyScalar(i),side:T.DoubleSide}));m.position.set(x,y,z);m.lookAt(0,0,0);env.add(m);}
  const pm=new T.PMREMGenerator(renderer);scene.environment=pm.fromScene(env,.012).texture;pm.dispose();env.traverse(o=>{o.geometry?.dispose();o.material?.dispose();});
  scene.environmentIntensity=.43;scene.background=new T.Color(0x040609);
  renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1;
  const backdrop=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({depthWrite:false,depthTest:false,
    uniforms:{flash:skyFlash},vertexShader:'varying vec2 screen;void main(){screen=position.xy;gl_Position=vec4(screen,.995,1.);}',
    fragmentShader:`uniform vec3 flash;varying vec2 screen;${noise}${sky}void main(){gl_FragColor=vec4(storm(screen,flash),1.);}`}));
  backdrop.frustumCulled=false;backdrop.renderOrder=-10;scene.add(backdrop);
  const stageRes={value:renderer.getSize(new T.Vector2())};
  const fissures=new FissureMask();
  const basalt=new T.MeshStandardMaterial({color:0x393331,roughness:.91,metalness:.009,envMapIntensity:.07});
  basalt.onBeforeCompile=s=>{
    s.uniforms.flash=skyFlash;s.uniforms.stageRes=stageRes;
    s.uniforms.fissureField={value:fissures.texture};s.uniforms.fissureOrigin={value:fissures.origin};
    s.uniforms.fissureSpan={value:fissures.span};s.uniforms.floorDatum={value:floorY};
    s.vertexShader=s.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 stone;').replace('#include <begin_vertex>','#include <begin_vertex>\nstone=(modelMatrix*vec4(position,1.)).xyz;');
    s.fragmentShader=s.fragmentShader.replace('#include <common>',`#include <common>
      uniform vec3 flash;uniform vec2 stageRes,fissureOrigin;uniform sampler2D fissureField;
      uniform float fissureSpan,floorDatum;varying vec3 stone;${noise}${sky}
      vec2 seam(vec2 p){vec2 uv=(p-fissureOrigin)/fissureSpan;
        if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.))))return vec2(0.);
        return texture2D(fissureField,uv).rg;}
      float aggregate(vec2 p){
        vec2 q=vec2(p.x+.43*p.y,p.y-.19*p.x);
        float warp=grain(q*vec2(8.,5.))*1.3+grain(q*21.)*.27;
        vec2 bent=q+vec2(.023*warp,-.041*warp);
        float beds=grain(bent*vec2(13.,43.)+warp);
        float grains=grain(vec2(92.,81.)*bent+.38*warp);
        float pits=smoothstep(.66,.91,grain(bent*211.)*.54+grain(bent*137.+.3)*.46);
        return .53*beds+.31*grains+.16*pits;
      }`)
      .replace('#include <color_fragment>',`#include <color_fragment>
        vec2 floorPos=stone.xz;float scuff=aggregate(floorPos);
        float strat=smoothstep(.19,.80,scuff);
        float sheen=smoothstep(.74,.97,grain(floorPos*87.))*strat;
        vec2 crack=seam(floorPos);
        float strataBand=.5+.5*sin(stone.y*290.+floorPos.x*31.+scuff*5.);
        float broken=smoothstep(.005,.092,abs(stone.y-floorDatum));
        vec3 ash=mix(vec3(.25,.30,.36),vec3(.93,.86,.72),strat);
        ash=mix(ash,ash*mix(.52,1.23,strataBand),broken*.86);
        diffuseColor.rgb*=ash*(1.-.82*crack.g);`)
      .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
        roughnessFactor=clamp(.83-.17*sheen+.15*strat,.79,.98);`)
      .replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
        float relief=scuff*.69+smoothstep(.36,.61,scuff)*.73-crack.g*1.38;
        normal=normalize(normal+vec3(dFdx(relief),dFdy(relief),0.)*1.14);`)
      .replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
        float hot=pow(crack.r,1.16);
        float spread=max(max(seam(floorPos+vec2(.011,0)).r,seam(floorPos-vec2(.011,0)).r),
            max(seam(floorPos+vec2(0,.011)).r,seam(floorPos-vec2(0,.011)).r));
        vec3 deep=mix(vec3(.81,.061,.005),vec3(3.9,1.86,.47),smoothstep(.25,.89,hot));
        totalEmissiveRadiance+=deep*hot*mix(.25,1.20,scuff)+vec3(.38,.082,.012)*spread*spread*(1.-crack.g*.56);`)
      .replace('#include <opaque_fragment>',`vec2 q=gl_FragCoord.xy/stageRes*2.-1.;
        outgoingLight=mix(storm(q,flash),outgoingLight,exp(-max(0.,length(vViewPosition)-2.0)*1.41));
        #include <opaque_fragment>`);
  };
  const setGround=grid?createImpactGround(scene,floorY,basalt,grid,impactCenter):null;
  if(!setGround){
    const mesh=new T.Mesh(new T.PlaneGeometry(400,400),basalt);
    mesh.rotation.x=-Math.PI/2;mesh.position.y=floorY;mesh.receiveShadow=true;scene.add(mesh);
  }
  function light(col,intensity,x,y,z){const l=new T.DirectionalLight(col,intensity*.60);l.position.set(x,y,z).multiplyScalar(.32);scene.add(l);return l;}
  const key=light(0xd6e4ff,1.91,-9,12,14);light(0xb2cfff,.39,10,2,10);light(0x93b7ef,1.69,7,7,-11);light(0xffd1a8,.55,-10,-2,-7);scene.add(key.target);
  key.castShadow=true;Object.assign(key.shadow.camera,{near:.1,far:18,left:-3.7,right:3.7,top:3.2,bottom:-3.2});key.shadow.mapSize.set(2048,2048);key.shadow.normalBias=.007;key.shadow.bias=-.00025;
  const impactKey=new T.SpotLight(0xffb456,0,2.75,1.0,.78,2);
  impactKey.castShadow=true;impactKey.shadow.mapSize.set(1024,1024);impactKey.shadow.camera.near=.06;
  impactKey.shadow.autoUpdate=false;
  impactKey.shadow.normalBias=.005;scene.add(impactKey,impactKey.target);
  return {key,impactKey,skyFlash,stageRes,setGround,floorY,fissures};
}
