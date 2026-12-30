import * as T from 'three';
import {color,f32,vec} from './motion.js';

// Two channels in a rock-surface mask, rasterized only from the baked trace records:
// red = exposed incandescent material, green = cavity. No mesh ribbons in the beauty view.
export class FissureMask {
  constructor(){
    this.canvas=document.createElement('canvas');this.canvas.width=this.canvas.height=512;
    this.ctx=this.canvas.getContext('2d',{alpha:false});
    this.texture=new T.CanvasTexture(this.canvas);this.texture.colorSpace=T.NoColorSpace;
    this.texture.generateMipmaps=false;this.texture.minFilter=this.texture.magFilter=T.LinearFilter;
    this.origin=new T.Vector2(-1.30,-1.62);this.span=3.3;this.res=512/this.span;
    this.clear(false);
  }
  clear(enabled){
    this.enabled=enabled;this.lines=[];
    if(!enabled&&!this.dirty)return;
    this.dirty=true;this.ctx.globalCompositeOperation='copy';this.ctx.fillStyle='black';this.ctx.fillRect(0,0,512,512);
    this.ctx.globalCompositeOperation='lighten';this.ctx.lineCap='round';this.ctx.lineJoin='round';
  }
  trace(d,path){
    for(let i=1;i<path.count;i++){
      const a=path.o+(i-1)*20,b=a+20;
      const p=vec(d,a),q=vec(d,b),first=color(d,a+16),last=color(d,b+16);
      const intensity=(first[0]*first[3]+last[0]*last[3])*.5;
      const w=(f32(d,a+12)+f32(d,b+12))*.5;
      const length=Math.hypot(q[0]-p[0],q[2]-p[2]);
      if(length<1e-7||w<=0)continue;
      const jitter=.75+.25*Math.sin(142*p[0]+87*p[2])*Math.cos(96*p[2]-41*p[0]);
      this.lines.push([p,q,w*jitter,intensity*(.65+.42*jitter)]);
    }
  }
  finish(){
    if(!this.dirty)return;
    const {ctx,origin,res}=this;
    for(const [a,b,width,heat] of this.lines){
      ctx.beginPath();ctx.moveTo((a[0]-origin.x)*res,512-(a[2]-origin.y)*res);ctx.lineTo((b[0]-origin.x)*res,512-(b[2]-origin.y)*res);
      ctx.lineWidth=Math.min(14,Math.max(1.35,(.011+width*.37)*res));ctx.strokeStyle='rgb(0,205,0)';ctx.stroke();
      const hot=Math.round(Math.min(1,Math.max(0,heat*.75))*255);
      if(hot){ctx.lineWidth*=.32;ctx.strokeStyle=`rgb(${hot},0,0)`;ctx.stroke();}
    }
    this.texture.needsUpdate=true;this.dirty=this.enabled;
  }
}

const mineral=`
float rockHash(vec3 q){return fract(sin(dot(q,vec3(113.13,401.7,157.19)))*37668.95);}
float rockNoise(vec3 q){vec3 p=floor(q),u=fract(q);u=u*u*(3.-2.*u);
  vec2 t=vec2(0,1);
  return mix(mix(mix(rockHash(p),rockHash(p+t.yxx),u.x),mix(rockHash(p+t.xyx),rockHash(p+t.yyx),u.x),u.y),
             mix(mix(rockHash(p+t.xxy),rockHash(p+t.yxy),u.x),mix(rockHash(p+t.xyy),rockHash(p+t.yyy),u.x),u.y),u.z);
}
float rockStrata(vec3 p){float v=rockNoise(p*5.7);
  return .42*rockNoise(p*vec3(11.,48.,16.)+v*.48)+.40*rockNoise(p*35.+v)+.18*rockNoise(p*97.);}
`;

export function shardMaterial(){
  const material=new T.MeshStandardMaterial({color:0x96918a,roughness:.91,metalness:.008,flatShading:true});
  material.onBeforeCompile=s=>{
    s.vertexShader=s.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 localStone;')
      .replace('#include <begin_vertex>','#include <begin_vertex>\nlocalStone=position;');
    s.fragmentShader=s.fragmentShader.replace('#include <common>',`#include <common>\nvarying vec3 localStone;${mineral}`)
      .replace('#include <color_fragment>',`#include <color_fragment>
        vec3 stone=localStone;float rock=rockStrata(stone);
        float vein=smoothstep(.67,.83,rockNoise(stone*vec3(7.,31.,5.)+rock)*.8+rock*.25);
        float ash=smoothstep(-.03,.28,stone.y+.19*rock)*smoothstep(.32,.64,rock);
        diffuseColor.rgb*=mix(vec3(.28,.32,.35),vec3(.86,.82,.75),smoothstep(.21,.76,rock));
        diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*1.4+vec3(.050,.036,.020),max(vein*.52,ash*.77));`)
      .replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
        normal=normalize(normal+vec3(dFdx(rock),dFdy(rock),0.)*.38);`)
      .replace('#include <opaque_fragment>',`outgoingLight*=.68+.32*smoothstep(.19,.59,rock);
        #include <opaque_fragment>`);
  };
  return material;
}
