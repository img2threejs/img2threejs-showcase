import * as T from 'three';
import {ConvexGeometry} from 'three/addons/geometries/ConvexGeometry.js';
import {color,f32,u16,vec} from './motion.js';
import {Volume} from './volume.js';
import {shardMaterial} from './stone.js';

const V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z), vertex=V(), up=V(), side=V(), view=V(), tan=V(), temp=V(), c2=V();
const half=(w,kind)=>kind==='arcTree'?w*1.01:w*.81;
const tungsten=new T.Color().setRGB(1,.50,.17),lowHeat=new T.Color().setRGB(1,.19,.027);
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

// One bounded Hermite midpoint per span. The curve still passes through every
// baked knot, including branch attachments; Raw uses the untouched vertices.
function roundLead(rows){
  const arc=[];
  for(let i=0;i<rows.length-1;i++){
    const a=rows[i],b=rows[i+1],d=a.p.distanceTo(b.p);
    const da=rows[Math.max(0,i-1)].p,db=rows[Math.min(rows.length-1,i+2)].p;
    const bend=b.p.clone().sub(da).setLength(d*.09).addScaledVector(db.clone().sub(a.p).setLength(d*.09),-1);
    const c=a.c&&a.c.map((v,j)=>(v+b.c[j])*.5);
    arc.push(a,{p:a.p.clone().lerp(b.p,.5).add(bend),w:(a.w+b.w)*.5,c});
  }
  arc.push(rows.at(-1));return arc;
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
        float x=abs(v),a=(exp(-x*x*34.)*.94+exp(-x*x*5.3)*.32)*smoothstep(1.,.77,x)*c.a;
        float hot=exp(-x*x*110.)*.86; vec3 core=mix(c.rgb,vec3(max(max(c.r,c.g),c.b)),hot*.51);
        gl_FragColor=vec4(core*a*(1.+.72*hot),a);}`});
    this.mesh=new T.Mesh(geometry,mat);this.mesh.frustumCulled=false;this.mesh.layers.set(1);this.mesh.renderOrder=2;scene.add(this.mesh);
  }
  push(p,c,edge){
    if(this.n>=this.max)throw Error('path renderer capacity');const a=this.g.attributes,i=this.n++;
    a.position.setXYZ(i,p.x,p.y,p.z);a.pigment.setXYZW(i,...c);a.crossR.setX(i,edge);
  }
  line(d,paths,kind,camera,roundCorners=false){
    const rows=[];
    for(const path of paths)for(let i=rows.length?1:0;i<path.count;i++){
      const o=path.o+i*20,c=color(d,o+16),f=i/(path.count-1);
      const w=f32(d,o+12);
      const fork=path.parent>=0;
      // Retire the tip before the attachment as the baked alpha falls.
      if(fork)c[3]*=.92*(1-.70*f)*T.MathUtils.smoothstep(c[3],.036+.40*f,.23+.57*f);
      rows.push({p:V(...vec(d,o)),c,w:w*(fork?.70*(1-.77*f):1)});
    }
    const curved=roundCorners?roundLead(rows):rows;
    const points=curved.map(({p,w,c},i)=>{
      const a=curved[Math.max(0,i-1)].p,b=curved[Math.min(curved.length-1,i+1)].p;
      view.copy(camera.position).sub(p);
      tan.copy(b).sub(a);side.crossVectors(view,tan);
      if(side.lengthSq()<1e-12)side.set(0,1,0);
      // Cross-section shading follows the exported centerline; the trunk is widest at the contact.
      const u=i/Math.max(1,curved.length-1), profile=paths.length>1&&kind==='arcTree'?
        (.84-.43*u)+.18*Math.sin(u*22.5)+.21*Math.exp(-u*18):1;
      const width=w*(kind==='arcTree'?Math.min(1,.013/Math.max(w,.0001)):1);
      side.normalize().multiplyScalar(half(width*Math.max(.38,profile),kind));
      return [p.clone().add(side),p.clone().sub(side),c];
    });
    this.strip(points,1,-1);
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
  nativeArc(path,camera,floor,tick){
    const rounded=path.depth<=1&&tick>=18&&tick<=32;
    const verts=path.vertices.map(([x,y,z,w])=>({p:V(x,y+floor,z),w}));
    const rows=rounded?roundLead(verts):verts,scope=Math.pow(.61,path.depth);
    const shimmer=.87+.17*Math.sin(tick*6.43+path.id*.19)+.085*Math.cos(tick*17.3+path.id);
    const points=rows.map(({p,w},i)=>{
      const a=rows[Math.max(0,i-1)].p,b=rows[Math.min(rows.length-1,i+1)].p;
      tan.copy(b).sub(a);view.copy(camera.position).sub(p);side.crossVectors(view,tan);
      if(side.lengthSq()<1e-12)side.set(0,1,0);
      const t=i/(rows.length-1),trunk=path.depth===0;
      const bend=.30+.70*Math.abs(Math.sin(t*18.2+path.id));
      const knot=Math.pow(Math.max(0,Math.sin(t*39.0+.4*Math.sin(t*17)+path.id*.31)),8);
      const neck=(.88+.19*bend+1.0*knot)*(1-.25*t);
      side.normalize().multiplyScalar(w*neck*(trunk?1.30:path.depth===1?.77:.78));
      const alpha=(trunk?.98:.82*T.MathUtils.smoothstep(1-t,0,.29))*shimmer;
      const power=(trunk?3.32:3.77*scope)*(.58+.85*knot+.24*bend);
      const c=[1.29*power,.88*power,.44*power,alpha];
      return [p.clone().add(side),p.clone().sub(side),c];
    });
    this.strip(points,1,-1);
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
    // Static chipped silhouettes; the engine, not the viewer, supplies all motion.
    const shards=Array.from({length:4},(_,i)=>{
      const n=[5,8,6,7][i],corners=[];
      for(let j=0;j<n;j++){
        const a=j*Math.PI*2/n+.37*Math.sin(2.4*j+.8*i);
        const r=.48+.17*Math.sin(4.71*j+2.1*i)+.07*Math.cos(3.13*j);
        const x=r*Math.cos(a)*(i===1?1.3:1),z=r*Math.sin(a)*(i===2?.55:.87);
        corners.push(V(x*.80-.042,.15+.16*Math.sin(j*2.2+i),z*.81));
        corners.push(V(x*(.89+.16*Math.cos(j*2.14)),.011+.05*Math.sin(j*6.1),z*1.05));
        if((j+i)%4!==1)corners.push(V(x*.78+.081,-.23+.16*Math.cos(1.72*j),z*.68-.03));
      }
      return new ConvexGeometry(corners);
    });
    const stone=shardMaterial();
    this.chips=new T.InstancedMesh(rock,stone,3000);
    this.shards=shards.map(g=>new T.InstancedMesh(g,stone,768));
    for(const mesh of [this.chips,...this.shards]){
      mesh.frustumCulled=false;mesh.castShadow=mesh.receiveShadow=true;mesh.layers.set(1);stage.scene.add(mesh);
    }
    this.lights=Array.from({length:6},()=>{const l=new T.PointLight(0xffffff,0,3.6,2);stage.scene.add(l);return l;});
    this.loaded=loaded;
  }
  at(frames,enabled,isolated,impact,flash=0){
    const {stage}=this, lamps=[],shock=[],facts={};this.emit.forEach(a=>a.n=0);this.paths.n=0;
    stage.fissures.clear(Boolean(enabled&&(!isolated||isolated==='trace')));
    stage.impactKey.intensity=0;
    let pieces=0;const shards=this.shards.map(()=>0);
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
        if(isolated&&isolated!==(/ember/.test(entry.id)?'embers':'sparks'))continue;
        this.emit[b.blend==='add'?1:0].push(point,v,w,c);
        const power= Math.max(...c.slice(0,3))*c[3]*w*w*650;
        energy+=power;where.addScaledVector(temp.set(...point),power);lightC.r+=c[0]*power;lightC.g+=c[1]*power;lightC.b+=c[2]*power;
      }
      const chains=new Map();
      for(const path of f.paths){
        const block=asset.meta.blocks[path.block];
        if(isolated&&isolated!==block.type)continue;
        const group=path.parent<0&&entry.chains?.find(prefix=>block.id.startsWith(prefix));
        if(entry.molten)stage.fissures.trace(d,path);
        else if(group){if(!chains.has(group))chains.set(group,[]);chains.get(group).push(path);}
        else if(path.kind)this.paths.line(d,[path],block.type,stage.camera);
        else this.paths.path(d,path,block.type,stage.camera);
        for(let j=0;j<path.count;j+=2){
          const o=path.o+j*(path.kind?20:36),c=color(d,o+(path.kind?16:32)),w=f32(d,o+(path.kind?12:24)),power=Math.max(...c.slice(0,3))*c[3]*w*.82;
          energy+=power;where.addScaledVector(temp.set(...vec(d,o)),power);lightC.r+=c[0]*power;lightC.g+=c[1]*power;lightC.b+=c[2]*power;
        }
      }
      for(const segments of chains.values())this.paths.line(d,segments,'arcTree',stage.camera,entry.id.startsWith('peak-crown-'));
      if(energy>0){
        where.multiplyScalar(1/energy);lightC.multiplyScalar(1/Math.max(lightC.r,lightC.g,lightC.b,1e-8));
        if(entry.lightAt)where.set(...entry.lightAt);
        if(entry.molten)where.y+=.061;
        const power=Math.min(entry.spill??1,energy*(entry.lightAt?1.95:entry.molten?.54:.73));
        lamps.push({p:where,e:power,c:lightC,flash:Boolean(entry.lightAt)});
      }
      for(let j=0;j<f.nr;j++){
        const o=f.rigid+j*56; p.set(...vec(d,o+8));q.set(f32(d,o+32),f32(d,o+36),f32(d,o+40),f32(d,o+44));sz.setScalar(f32(d,o+48));
        const slab=asset.meta.blocks[u16(d,o+4)]?.id.startsWith('brick');
        if(isolated&&isolated!==(slab?'brick':'rock'))continue;
        const id=d.getUint32(o,true), variation=.71+(id%23)/45;
        sz.multiply(V(.70+(id%7)*.087,1.0+(id%4)*.084,.81+(id%9)*.067)).multiplyScalar(slab?.78:1);
        const family=(id*3+u16(d,o+4))%this.shards.length;
        const mesh=slab?this.shards[family]:this.chips,k=slab?shards[family]++:pieces++;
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
    if(enabled&&impact){
      const floor=stage.floorY;
      for(const b of impact.bodies){
        const slab=b.r>=.034;
        if(isolated&&isolated!==(slab?'brick':'rock'))continue;
        p.set(b.p[0],b.p[1]+floor,b.p[2]);q.fromArray(b.q);
        sz.set(b.r*2.19,b.r*1.98,b.r*2.09);
        const family=b.id%this.shards.length;
        const mesh=slab?this.shards[family]:this.chips,k=slab?shards[family]++:pieces++;
        mesh.setMatrixAt(k,m.compose(p,q,sz));
        const shade=.69+(b.id%13)*.036;
        mesh.setColorAt(k,new T.Color(.30,.294,.28).multiplyScalar(shade));
      }
      if(!isolated||isolated==='arcTree'){
        for(const arc of impact.arcs){
          this.paths.nativeArc(arc,stage.camera,floor,impact.tick);
          if(arc.parent==null&&arc.vertices.length){
            const x=arc.vertices[0],power=Math.min(4.4,arc.vertices.reduce((sum,v)=>sum+v[3],0)*16);
            lamps.push({p:V(x[0],x[1]+floor+.093,x[2]),e:power*.68,c:tungsten,flash:true});
          }
        }
      }
      if(!isolated&&impact.tick>=stage.impactMark.tick){
        const [x,z]=stage.impactMark.at;
        const age=(impact.tick-stage.impactMark.tick)/30;
        const e=flash*2.12+.71*Math.exp(-age*.23),source=V(x-.14,floor+.116,z+.127);
        lamps.push({p:source,e,c:flash>.04?tungsten:lowHeat,impact:true,flash:flash>.04});
        const spot=stage.impactKey;
        spot.position.set(x-.52,floor+.62,z+.46);
        spot.target.position.set(x+.17,floor+.26,z-.13);
        spot.intensity=flash*1.72;
        if(flash>.025)spot.shadow.needsUpdate=true;
      }
      facts.nativeImpact={pieces:impact.bodies.length,arcs:impact.arcs.length,contacts:impact.contacts.length,tick:impact.tick};
    }
    stage.fissures.finish();
    this.emit.forEach(a=>a.show());this.paths.show();
    for(const [mesh,count] of [[this.chips,pieces],...this.shards.map((mesh,i)=>[mesh,shards[i]])]){
      mesh.count=count;mesh.visible=count>0;mesh.instanceMatrix.needsUpdate=count>0;
      if(mesh.instanceColor)mesh.instanceColor.needsUpdate=count>0;
    }
    lamps.sort((a,b)=>b.e-a.e);
    for(let i=0;i<this.lights.length;i++){
      const L=this.lights[i],f=lamps[i];L.intensity=f?f.e*(f.impact?.43:f.flash?.11:.30):0;if(f){L.position.copy(f.p);L.color.copy(f.c);}
    }
    const brightest=lamps.find(x=>x.flash);
    if(brightest){const p=vertex.copy(brightest.p).project(stage.camera);stage.skyFlash.value.set(p.x,p.y,Math.min(1.1,brightest.e*.19));}
    else stage.skyFlash.value.set(0,0,0);
    for(const v of this.volumes)if(v?.mesh.visible)v.setLights(lamps);
    stage.shockUniform.value=shock.length;for(let i=0;i<Math.min(4,shock.length);i++)stage.shockVectors[i].copy(shock[i]);
    return facts;
  }
}
