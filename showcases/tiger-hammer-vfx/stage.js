import * as T from 'three';
import {EffectComposer} from 'three/addons/postprocessing/EffectComposer.js';
import {RenderPass} from 'three/addons/postprocessing/RenderPass.js';
import {ShaderPass} from 'three/addons/postprocessing/ShaderPass.js';
import {UnrealBloomPass} from 'three/addons/postprocessing/UnrealBloomPass.js';
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js';
import {studio} from './studio.js';
import {createRig,DURATION,SETTINGS} from './rigs.js';
import {decode,sample} from './motion.js';
import {fetchPack} from './packed.js';
import {Presentation} from './fx.js';
import {frozenSlice,palette} from './raw.js';
import {loadImpact,impactFrame} from './impact-view.js';
import timing from './timing.json';
import engine from './engine-id.json';

const SHA=engine.sha;
const q=new URLSearchParams(location.search), weapon='tiger-hammer';
const interactive=document.querySelector('#player-view');
const rough=q.get('size')==='rough',dim=interactive?[960,540]:rough?[768,432]:[1920,1080];
let [ow,oh]=dim;
const [w,h]=dim.map(x=>rough||interactive?x:1.5*x);
const noFX=q.has('bare'), set=SETTINGS[weapon];
const base=interactive?'data/':`${weapon}/data/`;
async function loadManifest(){
  const r=await fetch(`${base}manifest.json`,interactive?{signal:AbortSignal.timeout(35000)}:undefined);
  if(!r.ok)throw Error(`${r.status}: missing shot bake`);
  const m=await r.json();if(m.engine_sha256!==SHA)throw Error('wrong M4 snapshot');
  return m;
}
// Fail on a missing manifest before allocating WebGL resources for the local player.
const initialManifest=await loadManifest();
let impactModel,packed;
if(interactive){
  if(initialManifest.format!=='vfx3-showcase-1')throw Error('Unsupported showcase bake');
  let count=0;
  [impactModel,packed]=await Promise.all([
    loadImpact(base,initialManifest.impact),
    fetchPack(initialManifest,()=>interactive.dispatchEvent(new CustomEvent('bakeprogress',{detail:{count:++count,total:2}}))),
  ]);
}else impactModel=await loadImpact(base,initialManifest.impact);
const output=document.createElement('canvas');output.width=ow;output.height=oh;
const ctx=output.getContext('2d',{alpha:false});ctx.imageSmoothingQuality='high';
function makeStage(){
  const renderer=new T.WebGLRenderer({antialias:false,alpha:false,preserveDrawingBuffer:true,powerPreference:'high-performance'});
  renderer.setPixelRatio(1);renderer.setSize(w,h);
  renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap;output.setAttribute('aria-label',`${weapon} VFX preview`);
  document.querySelector('main').append(output);
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(36,w/h,.035,80);
  const shell=new T.Mesh(new T.SphereGeometry(1,36,24),new T.MeshBasicMaterial({color:0x8ed2fe,wireframe:true,transparent:true,opacity:.32,depthWrite:false}));
  shell.visible=false;shell.layers.set(1);scene.add(shell);
  const litStage=studio(renderer,scene,weapon,set.floor,impactModel.grid,impactModel.entry.mark.at);
  const depth=new T.WebGLRenderTarget(w,h,{depthBuffer:true,depthTexture:new T.DepthTexture(w,h,T.UnsignedIntType)});
  const size=new T.Vector2(w,h),clipToWorld=new T.Matrix4();
  const shockUniform={value:0},shockVectors=Array.from({length:4},()=>new T.Vector4()),shockPower=new Float32Array(4);
  const composer=new EffectComposer(renderer,new T.WebGLRenderTarget(w,h,{type:T.HalfFloatType,samples:0}));composer.addPass(new RenderPass(scene,camera));
  composer.addPass(new ShaderPass({uniforms:{tDiffuse:{value:null},count:shockUniform,waves:{value:shockVectors},power:{value:shockPower},aspect:{value:w/h}},
    vertexShader:'varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:`uniform sampler2D tDiffuse;uniform vec4 waves[4];uniform int count;uniform float power[4],aspect;varying vec2 v;
      void main(){vec2 delta=vec2(0.);for(int i=0;i<4;i++){if(i>=count)break;vec2 q=v-waves[i].xy;q.y/=aspect;
        float r=length(q), at=(r-waves[i].z)/waves[i].w;
        if(r>1.e-5)delta+=(q/r)*at*exp(-at*at*2.)*power[i];}
        gl_FragColor=texture2D(tDiffuse,clamp(v+vec2(delta.x,delta.y*aspect),vec2(.0),vec2(1.)));}` }));
  // ShaderPass clones values; reference the bound uniforms, not the setup object.
  const shock=composer.passes[1].uniforms;
  const bloom=new UnrealBloomPass(size,.19,.33,1.73);composer.addPass(bloom);composer.addPass(new OutputPass());
  return {renderer,scene,camera,...litStage,impactMark:impactModel.entry.mark,depth,size,clipToWorld,composer,bloom,shell,
    shockUniform:shock.count,shockVectors:shock.waves.value,shockPower:shock.power.value,shockAspect:shock.aspect};
}
const stage=makeStage(),rig=createRig(weapon,stage.scene,stage.camera);
const {renderer,scene,camera,depth,key,composer,clipToWorld}=stage;
const square=v=>Array.isArray(v)?v.map(square):v.toArray();
const timeline=(hz=30)=>Array.from({length:Math.round(DURATION*hz)+1},(_,i)=>Object.fromEntries(Object.entries(rig.pose(i/hz)).map(([k,v])=>[k,square(v)])));
window.sampleRig=timeline;
let fx=null,data=[],raw=null;
const clamp=(n)=>Math.max(0,Math.min(1,n)),ss=(a,b,x)=>{const t=clamp((x-a)/(b-a));return t*t*(3-2*t);};
const [freeze,thaw]=timing.freeze;
const centre=new T.Vector3(.060,-.128,.134),axis=new T.Vector3(0,1,0);
const atTime=t=>{
  const i=timing.anchors.findIndex((a,j)=>j&&t<=a[0]);
  if(i<0)return DURATION;
  const [a,b]=timing.anchors[i-1],[c,d]=timing.anchors[i];return b+(d-b)*clamp((t-a)/(c-a));
};
const getFrames=s=>data.map(({entry,asset})=>sample(asset,s-entry.offset/30));
function caption(line,sub,alpha){
  ctx.save();ctx.globalAlpha=alpha;ctx.textAlign='center';ctx.textBaseline='alphabetic';
  ctx.fillStyle='#eff6ff';ctx.shadowColor='rgba(0,0,0,.94)';ctx.shadowBlur=12*ow/1920;
  ctx.font=`600 ${52*ow/1920}px -apple-system, Helvetica, Arial`;
  ctx.fillText(line,ow/2,oh*.865,ow*.89);
  ctx.fillStyle='#d3e2ed';ctx.font=`600 ${35*ow/1920}px -apple-system, Helvetica, Arial`;
  if(typeof sub==='string')ctx.fillText(sub,ow/2,oh*.925,ow*.89);
  else {
    const tokens=sub.flatMap(([key,n,label],i)=>[
      ...(i?[['   ·   ','#94a2b5']]:[]),[n.toLocaleString('en-US'),palette[key]],[` ${label}`,'#d3e2ed'],
    ]);
    const width=tokens.reduce((s,[text])=>s+ctx.measureText(text).width,0);
    ctx.translate(ow/2,oh*.925);ctx.scale(Math.min(1,ow*.92/width),1);ctx.textAlign='left';
    let x=-width/2;
    for(const [text,color] of tokens){ctx.fillStyle=color;ctx.fillText(text,x,0);x+=ctx.measureText(text).width;}
  }
  ctx.restore();
}
function draw(t,enabled=true,control){
  const isolated=control?.isolated;
  const sim=control?.sim??atTime(t);rig.pose(sim);
  const orbit=.21*ss(freeze-.06,thaw+.18,t)*(1-.65*ss(thaw+.24,timing.duration-.08,t));
  const look=camera.getWorldDirection(new T.Vector3()).multiplyScalar(1.85).add(camera.position);
  camera.position.sub(centre).applyAxisAngle(axis,orbit).add(centre);
  camera.lookAt(look.sub(centre).applyAxisAngle(axis,orbit).add(centre));
  if(control?.camera){
    const [azimuth,elevation,zoom]=control.camera;
    const offset=camera.position.clone().sub(look);
    const angles=new T.Spherical().setFromVector3(offset);
    angles.theta+=azimuth;angles.phi=T.MathUtils.clamp(angles.phi+elevation,.34,1.56);
    angles.radius*=zoom;
    camera.position.setFromSpherical(angles).add(look);camera.lookAt(look);
  }
  let shake=0,flashClock=0;
  const strikes=timing.cues.filter(c=>c.id==='strike'||c.id.startsWith('restrike'));
  if(!isolated&&control?.sim==null){
    for(const [i,c] of strikes.entries()){
      const age=t-c.t;
      if(age>=0){
        shake+=(i===0?.104:i===1?.078:.052)*Math.sin(age*39)*Math.exp(-9.5*age);
        flashClock=Math.max(flashClock,[1.13,1.22,.78][i]*ss(-.016,.038,age)*Math.exp(-4.7*age));
      }
    }
    const drawAway=.083*ss(2.87,3.19,t)-.114*ss(5.1,11.4,t);
    camera.position.sub(look).multiplyScalar(1+drawAway).add(look);
    camera.position.y+=shake;
    camera.position.x+=shake*.46-.16*ss(8.54,11.4,t);
    camera.lookAt(look);
  }
  camera.updateMatrixWorld(true);
  const stop=ss(2.84,2.97,t)*(1-ss(3.13,3.22,t));
  key.intensity=1.037*(1-.71*stop);
  // Exposure opens on the impact, then recovers with the authored flash envelope.
  const hitAge=t-strikes[0].t;
  const firstFlash=ss(-.013,.030,hitAge)*Math.exp(-Math.max(0,hitAge)*5);
  const strikeExposure=flashClock*(1-.78*firstFlash);
  renderer.toneMappingExposure=.88-.26*stop+.022*strikeExposure-.29*firstFlash+.16*ss(6.15,11.4,t);
  stage.bloom.strength=.195+.14*strikeExposure;
  stage.bloom.threshold=1.60+.32*firstFlash-.10*strikeExposure;
  key.target.position.set(Math.max(0,camera.position.x)*.27,0,0);key.target.updateMatrixWorld(true);
  const active=enabled&&fx,frames=getFrames(sim),native=impactFrame(impactModel,sim);
  const reveal=active&&!isolated?(control?.raw?1:ss(freeze+.18,freeze+.28,t)*(1-ss(thaw-.18,thaw-.09,t))):0;
  const renderLook=!(control?.raw&&active);
  stage.setGround(active&&(!isolated||isolated==='trace')?native:null);
  const facts=fx?.at(frames,Boolean(active&&renderLook),isolated,native,flashClock*(1-.58*firstFlash))??{};
  stage.shell.visible=false;
  if(isolated==='shock')for(const [i,f] of frames.entries()){
    if(!f?.ns)continue;
    const d=data[i].asset.d,o=f.shock;
    stage.shell.position.set(d.getFloat32(o+4,true),d.getFloat32(o+8,true),d.getFloat32(o+12,true));
    stage.shell.scale.setScalar(d.getFloat32(o+16,true));stage.shell.visible=true;break;
  }
  camera.layers.set(0);
  if(active&&Object.values(facts).some(x=>x.cells)){
    clipToWorld.multiplyMatrices(camera.matrixWorld,camera.projectionMatrixInverse);
    renderer.setRenderTarget(depth);renderer.render(scene,camera);renderer.setRenderTarget(null);
  }
  if(renderLook){
    camera.layers.enable(1);composer.render();ctx.drawImage(renderer.domElement,0,0,ow,oh);
  }else {ctx.fillStyle='#07090f';ctx.fillRect(0,0,ow,oh);}
  if(reveal>0&&raw){
    fx.at(frames,false);raw.layer.visible=true;camera.layers.set(0);camera.layers.enable(2);
    const env=scene.environmentIntensity,glow=stage.bloom.strength;
    stage.bloom.strength=.050;
    scene.environmentIntensity=env*.66;key.intensity*=.65;composer.render();
    ctx.globalAlpha=reveal;ctx.drawImage(renderer.domElement,0,0,ow,oh);ctx.globalAlpha=1;
    scene.environmentIntensity=env;key.intensity/=.65;stage.bloom.strength=glow;raw.layer.visible=false;
    const {sparks,segments,rocks,cracks,dustCells,shocks}=raw.counts;
    caption('Frozen engine sample',[
      ['sparks',sparks,'sparks'],['segments',segments,'bolt seg.'],['rocks',rocks,'rocks'],
      ['cracks',cracks,'crack seg.'],['dustCells',dustCells,'volume cells'],['shocks',shocks,'shock'],
    ],reveal);
  }
  const end=ss(timing.title[0],timing.title[0]+.36,t)*(1-ss(timing.title[1]-.40,timing.title[1]+.34,t));
  if(end>0&&enabled&&!isolated){
    ctx.save();ctx.translate(0,oh*.033*(1-ss(timing.title[0],timing.title[0]+.50,t)));
    caption('VFX engine coded by MiniMax M4','img2threejs',end);ctx.restore();
  }
  return {ms:t*1000,sim,shake,reveal,size:[ow,oh],camera:camera.matrixWorld.toArray(),projection:camera.projectionMatrix.toArray(),model:rig.object.matrixWorld.toArray(),
    exposure:renderer.toneMappingExposure,key:key.intensity,facts,engine:active?SHA:null};
}
async function load(){
  if(!noFX){
    const m=initialManifest;
    const native=impactModel.frozen??impactFrame(impactModel,atTime(freeze));
    // Limit simultaneous reads against the local static server's accept queue.
    const loadAsset=async entry=>{
      const response=await fetch(`${base}${entry.id}.vfx`,interactive?{signal:AbortSignal.timeout(45000)}:undefined)
        .catch(cause=>{throw Error(`${entry.id}: ${cause.message}`,{cause});});
      if(!response.ok)throw Error(`${entry.id}: ${response.status}`);
      const raw=await response.arrayBuffer();
      const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',raw)),n=>n.toString(16).padStart(2,'0')).join('');
      const asset=decode(raw);if(asset.meta.socket!==entry.id||hash!==entry.sha256)throw Error(`${entry.id}: motion provenance mismatch`);
      return {entry,asset};
    };
    if(interactive){
      const [motion,frozen]=packed;
      data=motion;raw=frozenSlice(scene,frozen,frozen.map(a=>a.asset.frames[0]),h,native,set.floor);
    }else{
      for(let i=0;i<m.effects.length;i+=3)data.push(...await Promise.all(m.effects.slice(i,i+3).map(loadAsset)));
      raw=frozenSlice(scene,data,getFrames(atTime(freeze)),h,native,set.floor);
    }
    fx=new Presentation(stage,data);
    window.frozenEvidence={counts:raw.counts,samples:raw.time,dustThreshold:raw.dustThreshold,
      velocityVectorSeconds:raw.velocityVectorSeconds,sim:atTime(freeze),native:{tick:native.tick,sha256:m.impact.source_sha256??m.impact.sha256}};
  }
  window.drawShot=draw;
  if(interactive)window.sizeShot=(width,height,scale)=>{
    ow=width;oh=height;output.width=ow;output.height=oh;
    ctx.imageSmoothingQuality='high';
    stage.size.set(Math.max(1,Math.round(ow*scale)),Math.max(1,Math.round(oh*scale)));
    const {x,y}=stage.size;renderer.setSize(x,y,false);depth.setSize(x,y);composer.setSize(x,y);
    camera.aspect=ow/oh;camera.updateProjectionMatrix();stage.shockAspect.value=ow/oh;
    stage.stageRes.value.copy(stage.size);raw?.resize(y);
  };
  window.captureShot=(t,on=true,jpeg=false,control)=>{const facts=draw(t,on,control);return [facts,output.toDataURL(jpeg?'image/jpeg':'image/png',.965)];};
  window.gpuName=()=>{const gl=renderer.getContext(), ext=gl.getExtension('WEBGL_debug_renderer_info');return ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER);};
  draw(0,!noFX);window.readyShot=true;
}
const ready=load().catch(e=>{window.shotError=String(e);document.querySelector('output').textContent=String(e);throw e;});
window.film={duration:timing.duration,ready,frame(t){draw(t);renderer.getContext().readPixels(0,0,1,1,renderer.getContext().RGBA,renderer.getContext().UNSIGNED_BYTE,new Uint8Array(4));}};
