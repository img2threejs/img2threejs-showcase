import * as T from 'three';
import {LineMaterial} from 'three/addons/lines/LineMaterial.js';
import {LineSegments2} from 'three/addons/lines/LineSegments2.js';
import {LineSegmentsGeometry} from 'three/addons/lines/LineSegmentsGeometry.js';
import {f32,vec} from './motion.js';

export const palette={segments:'#87eaff',sparks:'#ffc15a',rocks:'#d8abff',cracks:'#ff7774',dustCells:'#67e5b2',shocks:'#c7e3fa'};

// No generated trajectory or object: each marker maps to a decoded record.
export function frozenSlice(scene,data,frames,height,native,floor){
  const layer=new T.Group(), counts={sparks:0,segments:0,rocks:0,cracks:0,dustCells:0,shocks:0};
  const points={bolts:[],sparks:[],rocks:[],dust:[]}, strokes={bolts:[],velocity:[],cracks:[],axes:[],fronts:[]};
  const densities=[],time=[];
  const add3=(array,p)=>array.push(...p), line=(array,a,b)=>array.push(...a,...b);
  const point=new T.Vector3(),dir=new T.Vector3(),quat=new T.Quaternion();
  const glyphs=[];
  const scale=height/1080;
  function addLines(rows,color,width,opacity){
    if(!rows.length)return;
    const g=new LineSegmentsGeometry().setPositions(rows);
    const m=new LineMaterial({color,linewidth:width*scale,transparent:true,opacity,depthWrite:false,toneMapped:false});
    glyphs.push(next=>{m.linewidth=width*next/1080;});
    const o=new LineSegments2(g,m);o.layers.set(2);o.frustumCulled=false;layer.add(o);
  }
  function addPoints(rows,color,size,opacity,density=null){
    if(!rows.length)return;
    const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(rows,3));
    if(density)g.setAttribute('density',new T.Float32BufferAttribute(density,1));
    const m=new T.ShaderMaterial({transparent:true,depthWrite:false,toneMapped:false,
      uniforms:{ink:{value:new T.Color(color)},size:{value:size*scale},opacity:{value:opacity}},
      vertexShader:`${density?'attribute float density;':''}uniform float size;varying float d;
        void main(){d=${density?'sqrt(density)':'1.'};gl_PointSize=size*(.72+.28*d);
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader:`uniform vec3 ink;uniform float opacity;varying float d;void main(){
        float a=1.-smoothstep(.32,.5,length(gl_PointCoord-.5));
        gl_FragColor=vec4(ink,a*opacity*(.39+.61*d));}`});
    glyphs.push(next=>{m.uniforms.size.value=size*next/1080;});
    const o=new T.Points(g,m);o.layers.set(2);o.frustumCulled=false;layer.add(o);
  }
  for(let i=0;i<frames.length;i++){
    const f=frames[i];if(!f)continue;
    const {asset,entry}=data[i],d=asset.d;
    time.push({id:entry.id,tick:entry.sourceTick??f.tick,offset:entry.offset,stepHz:entry.sourceStepHz??asset.meta.stepHz,sha256:entry.sha256});
    for(let j=0;j<f.nh;j++){
      const o=f.heads+j*40,p=vec(d,o+8),v=vec(d,o+20);counts.sparks++;
      add3(points.sparks,p);line(strokes.velocity,p,p.map((value,axis)=>value+v[axis]*.070));
    }
    for(const path of f.paths){
      const type=asset.meta.blocks[path.block].type;
      if(type!=='arcTree'&&type!=='trace')continue;
      counts[type==='arcTree'?'segments':'cracks']+=path.count-1;
      const lines=type==='arcTree'?strokes.bolts:strokes.cracks;
      let prev;
      for(let j=0;j<path.count;j++){
        const p=vec(d,path.o+j*20);
        if(type==='arcTree')add3(points.bolts,p);
        if(prev)line(lines,prev,p);prev=p;
      }
    }
    for(let j=0;j<f.nr;j++){
      const o=f.rigid+j*56,p=vec(d,o+8),scale=f32(d,o+48);
      quat.fromArray([f32(d,o+32),f32(d,o+36),f32(d,o+40),f32(d,o+44)]);
      counts.rocks++;add3(points.rocks,p);point.set(...p);
      for(let axis=0;axis<3;axis++){
        dir.set(0,0,0).setComponent(axis,scale*(.95-.16*axis)).applyQuaternion(quat).add(point);
        line(strokes.axes,p,dir.toArray());
      }
    }
    for(let j=0;j<f.ns;j++){
      const o=f.shock+j*28,p=vec(d,o+4),r=f32(d,o+16);
      counts.shocks++;
      if(r<=0)continue;
      // The plan-view outline represents the recorded spherical front's radius.
      for(let n=0;n<64;n+=2){
        const at=i=>[p[0]+r*Math.cos(i*Math.PI/32),p[1],p[2]+r*Math.sin(i*Math.PI/32)];
        line(strokes.fronts,at(n),at(n+1));
      }
    }
    if(asset.volume&&f.data){
      const {origin,size:[nx,ny],cell}=asset.volume;
      for(let j=0;j<f.data.length/2;j++){
        const density=f.data[j*2]/65535;
        if(density<.0625)continue;
        const x=j%nx,y=Math.floor(j/nx)%ny,z=Math.floor(j/(nx*ny));
        points.dust.push(origin[0]+(x+.5)*cell,origin[1]+(y+.5)*cell,origin[2]+(z+.5)*cell);
        densities.push(density);counts.dustCells++;
      }
    }
  }
  if(native){
    for(const arc of native.arcs){
      let last;
      for(const [x,y,z] of arc.vertices){
        const p=[x,y+floor,z];add3(points.bolts,p);
        if(last){line(strokes.bolts,last,p);counts.segments++;}
        last=p;
      }
    }
    for(const b of native.bodies){
      const p=[b.p[0],b.p[1]+floor,b.p[2]];
      quat.fromArray(b.q);counts.rocks++;add3(points.rocks,p);point.set(...p);
      for(let axis=0;axis<3;axis++){
        dir.set(0,0,0).setComponent(axis,b.r*(1.45-.18*axis)).applyQuaternion(quat).add(point);
        line(strokes.axes,p,dir.toArray());
      }
    }
  }
  addPoints(points.dust,palette.dustCells,4.5,.20,densities);
  addLines(strokes.fronts,palette.shocks,2.25,.45);
  addLines(strokes.bolts,palette.segments,4.9,.79);addPoints(points.bolts,palette.segments,5.1,.64);
  addLines(strokes.velocity,palette.sparks,2.7,.62);addPoints(points.sparks,palette.sparks,5.8,.78);
  addLines(strokes.cracks,palette.cracks,3.8,.74);
  addLines(strokes.axes,palette.rocks,3.4,.79);addPoints(points.rocks,palette.rocks,8.8,.88);
  layer.visible=false;scene.add(layer);
  return {layer,counts,time,resize:next=>glyphs.forEach(resize=>resize(next)),
    dustThreshold:.0625,velocityVectorSeconds:.070};
}
