import * as T from 'three';
import {color,f32,u16,vec} from './motion.js';
import {Volume} from './volume.js';

const V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z), vertex=V(), up=V(), side=V(), view=V(), tan=V(), temp=V(), c2=V();
const half=(w,kind)=>kind==='arcTree'?w*1.01:w*.81;
const blendCustom={transparent:true,depthWrite:false,premultipliedAlpha:true,blending:T.CustomBlending,blendSrc:T.OneFactor,blendDst:T.OneMinusSrcAlphaFactor};

class Heads {
  constructor(scene,max,add){
    this.max=max;this.n=0;
    const g=new T.InstancedBufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute([0,-1,0,1,-1,0,0,1,0,1,1,0],3));g.setIndex([0,1,2,2,1,3]);
    for(const [key,n] of [['center',3],['velocity',3],['size',1],['pigment',4]])g.setAttribute(key,new T.InstancedBufferAttribute(new Float32Array(max*n),n).setUsage(T.DynamicDrawUsage));
    const mat=new T.ShaderMaterial({...blendCustom,blendDst:add?T.OneFactor:T.OneMinusSrcAlphaFactor,side:T.DoubleSide,toneMapped:false,
      vertexShader:`attribute vec3 center,velocity;attribute vec4 pigment;attribute float size;varying vec4 c;varying vec2 loc;varying float trail;
      void main(){vec3 p=(viewMatrix*vec4(center,1.)).xyz,v=(viewMatrix*vec4(velocity,0.)).xyz;
        float speed=length(v.xy);vec2 axis=speed>1e-6?v.xy/speed:vec2(1.,0.), wing=vec2(-axis.y,axis.x);
        float tail=min(.138,speed*(.011+1.85*size)); trail=smoothstep(.001,.015,tail);loc=position.xy;c=pigment;
        p.xy+=axis*(position.x*(tail+2.*size)-tail-size)+wing*position.y*size;
        gl_Position=projectionMatrix*vec4(p,1.);}`,
      fragmentShader:`varying vec4 c;varying vec2 loc;varying float trail;
      void main(){float center=mix(.50,.88,trail), along=(loc.x-center)/mix(.48,.86,trail);
        float taper=mix(1.,clamp(.19+loc.x,0.,1.),trail), cross=loc.y/taper;
        float head=exp(-6.*((loc.x-center)*(loc.x-center)*mix(5.,13.,trail)+cross*cross));
        float a=exp(-cross*cross*5.0)*smoothstep(0.,mix(.34,.67,trail),loc.x)*(1.-smoothstep(center,1.,loc.x));
        a=mix(head*1.24,a,trail)*smoothstep(1.,.74,abs(cross));
        float alpha=clamp(a*c.a,0.,1.);if(alpha<.006)discard;gl_FragColor=vec4(c.rgb*alpha*(1.+.45*head),alpha);}`});
    this.mesh=new T.Mesh(g,mat);this.mesh.frustumCulled=false;this.mesh.layers.set(1);this.mesh.renderOrder=3;scene.add(this.mesh);this.g=g;
  }
  push(p,v,w,c){
    if(this.n>=this.max)throw Error('head renderer capacity');const a=this.g.attributes,i=this.n++;
    a.center.setXYZ(i,...p);a.velocity.setXYZ(i,...v);a.size.setX(i,w*.65);a.pigment.setXYZW(i,...c);
  }
  show(){this.g.instanceCount=this.n;this.mesh.visible=this.n>0;for(const a of Object.values(this.g.attributes))a.needsUpdate=true;}
}

class Paths {
  constructor(scene,max){
    const geometry=new T.BufferGeometry();this.g=geometry;this.n=0;this.max=max;
    for(const [key,n] of [['position',3],['pigment',4],['crossR',1]])geometry.setAttribute(key,new T.BufferAttribute(new Float32Array(max*n),n).setUsage(T.DynamicDrawUsage));
    const mat=new T.ShaderMaterial({...blendCustom,blendDst:T.OneFactor,side:T.DoubleSide,toneMapped:false,
      vertexShader:`attribute vec4 pigment;attribute float crossR;varying vec4 c;varying float v;void main(){c=pigment;v=crossR;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader:`varying vec4 c;varying float v;
      void main(){
        if(v>1.5){
          float x=v-3.,coverage=1.-smoothstep(.60,1.,abs(x));
          float a=coverage*c.a;
          gl_FragColor=vec4(c.rgb*a*(.37+.85*exp(-x*x*4.2)),a);return;
        }
        float x=abs(v),a=(exp(-x*x*26.)*.75+exp(-x*x*3.2)*.28)*smoothstep(1.,.77,x)*c.a;
        float hot=exp(-x*x*95.)*.78; vec3 core=mix(c.rgb,vec3(max(max(c.r,c.g),c.b)),hot*.44);
        gl_FragColor=vec4(core*a*(1.+hot*.55),a);}`});
    this.mesh=new T.Mesh(geometry,mat);this.mesh.frustumCulled=false;this.mesh.layers.set(1);this.mesh.renderOrder=2;scene.add(this.mesh);
  }
  push(p,c,edge){
    if(this.n>=this.max)throw Error('path renderer capacity');const a=this.g.attributes,i=this.n++;
    a.position.setXYZ(i,p.x,p.y,p.z);a.pigment.setXYZW(i,...c);a.crossR.setX(i,edge);
  }
  line(d,paths,kind,camera,molten=false){
    const rows=[];
    for(const path of paths)for(let i=rows.length?1:0;i<path.count;i++){
      const o=path.o+i*20,c=color(d,o+16),f=i/(path.count-1);
      const w=f32(d,o+12);
      const fork=path.parent>=0;
      // Retire the tip before the attachment as the baked alpha falls.
      if(fork)c[3]*=.68*(1-.59*f)*T.MathUtils.smoothstep(c[3],.06+.53*f,.26+.67*f);
      if(molten){
        const [x,,z]=vec(d,o);
        const veins=.35+.65*T.MathUtils.smoothstep(Math.sin(79*x+57*z)*.53+Math.sin(146*z-78*x)*.47,-.65,.42);
        c[3]*=veins*(.67+.33*Math.sin(.52+Math.PI*f*.76))*.69;
      }
      rows.push({p:V(...vec(d,o)),c,w:w*(fork?.60*(1-.69*f):molten?Math.max(.16,1-.83*f*f):1)});
    }
    const points=rows.map(({p,w,c},i)=>{
      const a=rows[Math.max(0,i-1)].p,b=rows[Math.min(rows.length-1,i+1)].p;
      if(molten)view.set(0,1,0);else view.copy(camera.position).sub(p);
      tan.copy(b).sub(a);side.crossVectors(view,tan);
      if(side.lengthSq()<1e-12)side.set(0,1,0);
      // Cross-section shading follows the exported centerline; the trunk is widest at the contact.
      const u=i/Math.max(1,rows.length-1), profile=paths.length>1&&kind==='arcTree'?
        (.84-.43*u)+.18*Math.sin(u*22.5)+.21*Math.exp(-u*18):1;
      const width=w*(molten?.64:kind==='arcTree'?Math.min(1,.011/Math.max(w,.0001)):1);
      side.normalize().multiplyScalar(half(width*Math.max(.38,profile),kind));
      return [p.clone().add(side),p.clone().sub(side),c];
    });
    this.strip(points,molten?2:1,molten?4:-1);
  }
  strip(points,left,right){
    for(let i=1;i<points.length;i++){
      const a=points[i-1],b=points[i];
      this.push(a[0],a[2],left);this.push(a[1],a[2],right);this.push(b[0],b[2],left);
      this.push(b[0],b[2],left);this.push(a[1],a[2],right);this.push(b[1],b[2],right);
    }
  }
  path(d,path,kind,camera){
    const points=[],stride=path.kind?20:36;let row;
    for(let i=0;i<path.count;i++){
      const o=path.o+i*stride,p=V(...vec(d,o)), c=color(d,o+(path.kind?16:32));
      if(path.kind){
        const a=V(...vec(d,path.o+Math.max(0,i-1)*stride)),b=V(...vec(d,path.o+Math.min(path.count-1,i+1)*stride));
        view.copy(camera.position).sub(p);tan.copy(b).sub(a);side.crossVectors(view,tan);if(side.lengthSq()<1e-12)side.set(0,1,0);
        side.normalize().multiplyScalar(half(f32(d,o+12),kind));
        row=[p.clone().add(side),p.clone().sub(side),c];
      }else{
        const f=i/(path.count-1),width=f32(d,o+24);
        const taper=T.MathUtils.smoothstep(f,0,.28)*T.MathUtils.smoothstep(1-f,0,.22);
        c[3]*=taper;
        const end=V(...vec(d,o+12));
        end.sub(p).multiplyScalar(Math.min(1,width*(.07+.93*taper)*2.6/Math.max(1e-6,end.length()))).add(p);
        row=[p,end,c];
      }
      points.push(row);
    }
    for(let i=1;i<points.length;i++){
      const a=points[i-1],b=points[i],left=path.kind?1:2,right=path.kind?-1:4;
      this.push(a[0],a[2],left);this.push(a[1],a[2],right);this.push(b[0],b[2],left);
      this.push(b[0],b[2],left);this.push(a[1],a[2],right);this.push(b[1],b[2],right);
    }
  }
  show(){this.g.setDrawRange(0,this.n);this.mesh.visible=this.n>0;for(const a of Object.values(this.g.attributes))a.needsUpdate=true;}
}

export class Presentation {
  constructor(stage,loaded){
    this.stage=stage;
    this.volumes=loaded.map(({asset,entry})=>asset.volume?new Volume(asset.volume,entry,stage):null);
    this.emit=[new Heads(stage.scene,16000,false),new Heads(stage.scene,16000,true)];this.paths=new Paths(stage.scene,52000);
    const rock=new T.IcosahedronGeometry(.64,1),p=rock.attributes.position;
    for(let i=0;i<p.count;i++){
      const [x,y,z]=[p.getX(i),p.getY(i),p.getZ(i)],j=.86+.25*Math.sin(x*11.73+y*10.2-z*14.8)+.09*Math.sin(z*24.3+y*9.4);
      p.setXYZ(i,j*(x*1.16+z*.19),j*(y*.58+x*.14),j*(z*.78-y*.22));
    }
    rock.computeVertexNormals();
    const shape=new T.Shape().moveTo(-.65,-.38).lineTo(.50,-.40).lineTo(.62,-.18).lineTo(.56,.37)
      .lineTo(-.38,.41).lineTo(-.62,.22);
    const slab=new T.ExtrudeGeometry(shape,{depth:.39,bevelEnabled:true,bevelThickness:.055,bevelSize:.049,bevelSegments:1,steps:1});
    slab.translate(0,0,-.2);slab.rotateX(Math.PI/2);
    const p2=slab.attributes.position;
    for(let i=0;i<p2.count;i++){
      const x=p2.getX(i),y=p2.getY(i),z=p2.getZ(i);
      p2.setXYZ(i,x+.15*z,y+.06*Math.sin(x*3+z*.43),z-.13*x);
    }
    slab.computeVertexNormals();
    const stone=new T.MeshStandardMaterial({color:0x655f56,roughness:.87,metalness:.027,flatShading:true});
    stone.onBeforeCompile=s=>{
      s.vertexShader=s.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 localStone;')
        .replace('#include <begin_vertex>','#include <begin_vertex>\nlocalStone=position;');
      s.fragmentShader=s.fragmentShader.replace('#include <common>','#include <common>\nvarying vec3 localStone;')
        .replace('#include <color_fragment>',`#include <color_fragment>
          float grain=sin(dot(localStone,vec3(45.3,62.1,-.75)))*sin(dot(localStone,vec3(27.4,-40.,88.1)));
          float mineral=smoothstep(-.35,.61,grain);
          diffuseColor.rgb*=mix(vec3(.56,.60,.64),vec3(1.04,1.00,.89),mineral);`);
    };
    this.chips=new T.InstancedMesh(rock,stone,3000);
    this.bricks=new T.InstancedMesh(slab,stone,768);
    for(const mesh of [this.chips,this.bricks]){
      mesh.frustumCulled=false;mesh.castShadow=mesh.receiveShadow=true;mesh.layers.set(1);stage.scene.add(mesh);
    }
    this.lights=Array.from({length:6},()=>{const l=new T.PointLight(0xffffff,0,3.6,2);stage.scene.add(l);return l;});
    this.loaded=loaded;
  }
  at(frames,enabled,isolated){
    const {stage}=this, lamps=[],shock=[],facts={};this.emit.forEach(a=>a.n=0);this.paths.n=0;let pieces=0,bricks=0;
    const p=V(),q=new T.Quaternion(),sz=V(),m=new T.Matrix4();
    for(let i=0;i<this.loaded.length;i++){
      const {asset,entry}=this.loaded[i], f=frames[i], vol=this.volumes[i];
      if(vol)vol.mesh.visible=false;
      if(!f||!enabled)continue;
      const d=asset.d, stats=facts[entry.id]={heads:f.nh,paths:f.np,pieces:f.nr,shocks:f.ns,cells:0};
      if(vol&&f.data&&(!isolated||isolated===entry.medium)){const {nonempty,hot,p}=vol.update(f.data);stats.cells=nonempty;if(hot&&entry.medium==='fire')lamps.push({p,e:Math.min(entry.spill??3,hot*.48),c:new T.Color(0xff5923)});}
      let energy=0;const where=V(),lightC=new T.Color(0,0,0);
      for(let j=0;j<f.nh;j++){
        const o=f.heads+j*40,b=asset.meta.blocks[u16(d,o+4)],c=color(d,o+36), point=vec(d,o+8),v=vec(d,o+20),w=f32(d,o+32);
        if(isolated&&isolated!==(entry.id==='hot-embers-from-rim'?'embers':'sparks'))continue;
        this.emit[b.blend==='add'?1:0].push(point,v,w,c);
        const power= Math.max(...c.slice(0,3))*c[3]*w*w*650;
        energy+=power;where.addScaledVector(temp.set(...point),power);lightC.r+=c[0]*power;lightC.g+=c[1]*power;lightC.b+=c[2]*power;
      }
      const chains=new Map();
      for(const path of f.paths){
        const block=asset.meta.blocks[path.block];
        if(isolated&&isolated!==block.type)continue;
        const group=path.parent<0&&entry.chains?.find(prefix=>block.id.startsWith(prefix));
        if(group){if(!chains.has(group))chains.set(group,[]);chains.get(group).push(path);}
        else if(path.kind)this.paths.line(d,[path],block.type,stage.camera,entry.molten);
        else this.paths.path(d,path,block.type,stage.camera);
        for(let j=0;j<path.count;j+=2){
          const o=path.o+j*(path.kind?20:36),c=color(d,o+(path.kind?16:32)),w=f32(d,o+(path.kind?12:24)),power=Math.max(...c.slice(0,3))*c[3]*w*.82;
          energy+=power;where.addScaledVector(temp.set(...vec(d,o)),power);lightC.r+=c[0]*power;lightC.g+=c[1]*power;lightC.b+=c[2]*power;
        }
      }
      for(const segments of chains.values())this.paths.line(d,segments,'arcTree',stage.camera);
      if(energy>0){
        where.multiplyScalar(1/energy);lightC.multiplyScalar(1/Math.max(lightC.r,lightC.g,lightC.b,1e-8));
        if(entry.lightAt)where.set(...entry.lightAt);
        if(entry.molten)where.y+=.061;
        const power=Math.min(entry.spill??1,energy*(entry.lightAt?1.95:entry.molten?.32:.73));
        lamps.push({p:where,e:power,c:lightC,flash:Boolean(entry.lightAt)});
      }
      for(let j=0;j<f.nr;j++){
        const o=f.rigid+j*56; p.set(...vec(d,o+8));q.set(f32(d,o+32),f32(d,o+36),f32(d,o+40),f32(d,o+44));sz.setScalar(f32(d,o+48));
        const slab=asset.meta.blocks[u16(d,o+4)]?.id.startsWith('brick');
        if(isolated&&isolated!==(slab?'brick':'rock'))continue;
        const id=d.getUint32(o,true), variation=.71+(id%23)/45;
        sz.multiply(V(.70+(id%7)*.087,1.0+(id%4)*.084,.81+(id%9)*.067)).multiplyScalar(slab?.78:1);
        const mesh=slab?this.bricks:this.chips,k=slab?bricks++:pieces++;
        mesh.setMatrixAt(k,m.compose(p,q,sz));const c=color(d,o+52);mesh.setColorAt(k,new T.Color(c[0],c[1],c[2]).multiplyScalar(variation));
      }
      for(let j=0;j<f.ns;j++){
        const o=f.shock+j*28,p=V(...vec(d,o+4)),r=f32(d,o+16),th=f32(d,o+20),imp=f32(d,o+24);
        if(r<=0||(isolated&&isolated!=='shock'))continue;
        view.setFromMatrixColumn(stage.camera.matrixWorld,0);const a=vertex.copy(p).project(stage.camera),b=up.copy(p).addScaledVector(view,r).project(stage.camera);
        c2.copy(p).addScaledVector(view,th).project(stage.camera);if(a.z>1||a.z<-1)continue;
        shock.push(new T.Vector4(.5+a.x*.5,.5+a.y*.5,Math.abs(b.x-a.x)*.5,Math.max(.002,Math.abs(c2.x-a.x)*.5)));
        stage.shockPower[shock.length-1]=Math.min(.026,imp*.019);
      }
    }
    this.emit.forEach(a=>a.show());this.paths.show();
    for(const [mesh,count] of [[this.chips,pieces],[this.bricks,bricks]]){
      mesh.count=count;mesh.visible=count>0;mesh.instanceMatrix.needsUpdate=count>0;
      if(mesh.instanceColor)mesh.instanceColor.needsUpdate=count>0;
    }
    lamps.sort((a,b)=>b.e-a.e);
    for(let i=0;i<this.lights.length;i++){
      const L=this.lights[i],f=lamps[i];L.intensity=f?f.e*(f.flash ? .145 : .30):0;if(f){L.position.copy(f.p);L.color.copy(f.c);}
    }
    const flash=lamps.find(x=>x.flash);
    if(flash){const p=vertex.copy(flash.p).project(stage.camera);stage.skyFlash.value.set(p.x,p.y,Math.min(1.6,flash.e*.21));}
    else stage.skyFlash.value.set(0,0,0);
    for(const v of this.volumes)if(v?.mesh.visible)v.setLights(lamps);
    stage.shockUniform.value=shock.length;for(let i=0;i<Math.min(4,shock.length);i++)stage.shockVectors[i].copy(shock[i]);
    return facts;
  }
}
