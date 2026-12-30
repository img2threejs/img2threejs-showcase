import * as T from 'three';
import {createHammer,CHARGE} from './tiger-hammer/vendor/hammer.js';
import {createHead as tigerHead,GEM as HAMMER_GEM} from './tiger-hammer/vendor/head.js';
import {swingAt,onHammer,T as HAMMER_T,G,GROUND,IMPACT} from './tiger-hammer/vendor/film.js';
import {createRing} from './tiger-hammer/vendor/ring.js';
import {U as hammerUniforms} from './tiger-hammer/vendor/lib/mats.js';
export const V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
const Z=V(0,0,1), clamp=T.MathUtils.clamp, mix=T.MathUtils.lerp;
const ss=(a,b,t)=>{const x=clamp((t-a)/(b-a),0,1);return x*x*(3-2*x);};
export const DURATION=7;
export const SETTINGS={'tiger-hammer':{floor:GROUND*.106}};
function prepare(root,scale,scene){
  const outer=new T.Group();outer.scale.setScalar(scale);outer.add(root);scene.add(outer);
  root.traverse(x=>{if(x.isMesh){x.castShadow=true;x.receiveShadow=true;}});
  return outer;
}
function cameraAt(camera,at,offset,fov){
  camera.position.copy(at).add(offset);camera.fov=fov;camera.lookAt(at);camera.updateProjectionMatrix();camera.updateMatrixWorld(true);
}
export function createRig(name,scene,camera){
  if(name!=='tiger-hammer')throw new Error('Stage 1c is hammer only');
  const head=tigerHead(), hammer=createHammer(), weapon=new T.Group(), scale=.106;
  weapon.add(head.group,hammer.group);prepare(weapon,scale,scene);hammerUniforms.uHeat.value=0;hammerUniforms.uEyes.value=.22;CHARGE.uCharge.value=0;
  const ring=createRing(hammer.cordPivot,hammer.ringPivot);
  const turn=(o,p,a)=>{o.rotation.z=a;o.position.copy(p).sub(p.clone().applyAxisAngle(Z,a));};
  const strike=IMPACT.clone().multiplyScalar(scale);
  function pose(t){
    const beat=3.20;
    const as=t<2.77?mix(7.90,HAMMER_T.hold,t/2.77):t<2.94?HAMMER_T.hold:
      t<beat?mix(HAMMER_T.blow,HAMMER_T.hit,(t-2.94)/(beat-2.94)):Math.min(12.43,HAMMER_T.hit+(t-beat)*.65);
    const a=swingAt(as);weapon.rotation.z=a.a;weapon.position.copy(a.p).sub(G.clone().applyAxisAngle(Z,a.a));
    const [cord,jade]=ring(as);turn(hammer.cord,hammer.cordPivot,cord);turn(hammer.ring,hammer.ringPivot,jade);
    weapon.updateWorldMatrix(true,true);
    const swing=ss(2.89,3.25,t), orbit=ss(2.60,6.95,t), settle=ss(3.62,6.95,t);
    const rise=ss(2.90,3.045,t)*(1-ss(3.12,3.24,t));
    const at=V(-.08-.21*ss(.62,2.71,t)+.325*swing,-.012+.051*ss(.25,1.03,t)-.30*swing+.023*settle+.23*rise,-.008+.12*swing);
    const offset=V(.32-.96*orbit,.16+.13*ss(.7,2.70,t)-.131*swing-.112*settle,1.64+.13*(1-ss(.25,1.03,t))-.26*swing-.092*settle+.065*rise);
    for(const [when,amp] of [[beat,.032],[3.64,.014],[4.20,.009]]){
      if(t>=when)offset.y+=amp*Math.sin(71*(t-when))*Math.exp(-19*(t-when));
    }
    cameraAt(camera,at,offset,35+1.1*swing);
    const gem=weapon.localToWorld(HAMMER_GEM.p.clone().add(V(0,0,.08))), shaft=Array.from({length:12},(_,i)=>onHammer(V(.05,-4+8.55*i/11,.25),as).multiplyScalar(scale));
    const prongs=weapon.localToWorld(V(-2.68,4.10,.36));
    const cheek=weapon.localToWorld(V(-.19,4.64,.92));
    const throat=weapon.localToWorld(V(1.25,3.56,.68));
    return {crystal:gem,strike:strike.clone(),shaft,prongs,cheek,throat};
  }
  return {pose,object:weapon};
}
