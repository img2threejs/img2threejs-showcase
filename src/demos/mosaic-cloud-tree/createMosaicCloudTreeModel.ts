import * as T from 'three';

// Editable procedural interpretation. No image maps or imported mesh.
export const DESIGN = {
  vessel: [[0,.92],[.045,1],[.09,1],[.29,.77],[.34,.65],[.41,.65],[.45,.72],
    [.49,.76],[.58,.75],[1.28,1.08],[1.36,1.14],[1.43,1.12],[1.44,1.04],[1.35,1.00],[1.27,.95]],
  trunk: [[-.02,1.30,0,.187],[.04,1.61,.01,.134],[.02,1.99,-.008,.113],
    [-.08,2.37,.025,.097],[-.11,2.74,.02,.087],[-.01,3.10,-.06,.075],
    [.09,3.48,-.07,.062],[.06,3.88,-.04,.051],[-.04,4.24,-.025,.039],
    [-.13,4.62,.015,.026],[-.23,4.94,.01,.009]],
  pads: [
    [-.20,1.87,.53,.68,.25,.39], [.81,2.15,.16,.72,.15,.29],
    [-.92,2.42,.19,.61,.16,.34], [.72,2.63,-.14,.58,.14,.26],
    [-.57,2.84,.44,.49,.12,.24], [1.04,2.99,.10,.53,.16,.27],
    [-.79,3.19,-.11,.52,.14,.26], [.23,3.39,-.52,.49,.16,.26],
    [.65,3.60,.02,.57,.19,.35], [-.45,3.87,.16,.46,.16,.30],
    [.43,4.08,.10,.56,.22,.27], [-.34,4.41,-.11,.39,.21,.29],
    [-.23,4.76,.02,.45,.34,.39]
  ]
};

function rng(seed: number) {
  let s = seed;
  return () => { s = (Math.imul(s,1664525)+1013904223)>>>0; return s/4294967296; };
}
function ceramicMap(detail: boolean) {
  const n=256, a=new Uint8Array(n*n*4), random=rng(16);
  for(let y=0;y<n;y++) for(let x=0;x<n;x++){
    const u=(x+0.5)/n, v=(y+0.5)/n;
    const px=(u-.5)*1.37, py=v-.51, r=Math.hypot(px,py), t=Math.atan2(py,px);
    const star=Math.cos(t*8), petals=Math.cos(t*6);
    let rgb=[159,157,145];
    if(detail){
      if(u<.09 || u>.91 || v<.07 || v>.93) rgb=[175,174,161];
      else if(r<.37+.041*star) rgb=[61,90,135];
      if(r>.119 && r<.25+.053*Math.cos(t*8)) rgb=[174,105,57];
      if(r<.128) rgb=[47,64,78];
      if(r<.078 + .026*petals) rgb=[181,184,171];
      if(r<.028) rgb=[151,115,73];
    }
    const dx=(x+((y/9|0)%2)*2)%9, dy=y%9;
    const mortar=dx===0||dy===0;
    const salt=Math.sin((x/9|0)*13.3+(y/9|0)*77.1)*26+(random()-.5)*14;
    const i=(x+n*y)*4;
    for(let k=0;k<3;k++) a[i+k]=mortar?108:Math.min(255,Math.max(0,rgb[k]+salt));
    a[i+3]=255;
  }
  const tex=new T.DataTexture(a,n,n);
  tex.colorSpace=T.SRGBColorSpace;
  tex.magFilter=T.LinearFilter; tex.minFilter=T.LinearMipmapLinearFilter;
  tex.generateMipmaps=true; tex.needsUpdate=true;
  return tex;
}

export function createMosaicCloudTreeModel(design = DESIGN): T.Group {
  const root=new T.Group(); root.name='Mosaic cloud tree';
  const planter=new T.Group(); planter.name='Faceted mosaic planter'; root.add(planter);
  const tree=new T.Group(); tree.name='Cloud-pruned tree'; root.add(tree);
  const tile=new T.MeshStandardMaterial({name:'Glazed medallion tesserae',map:ceramicMap(true),roughness:.48,metalness:.03,side:T.DoubleSide});
  const plain=new T.MeshStandardMaterial({name:'Weathered ivory tesserae',map:ceramicMap(false),roughness:.71,side:T.DoubleSide});
  const cobalt=new T.MeshStandardMaterial({name:'Faded cobalt footer',color:0x485978,roughness:.83,side:T.DoubleSide});
  const bark=new T.MeshStandardMaterial({name:'Ridged trunk bark',vertexColors:true,roughness:1,side:T.DoubleSide});
  const earth=new T.MeshStandardMaterial({name:'Dark loose soil',color:0x433628,roughness:1});
  const leaf=new T.MeshStandardMaterial({name:'Leaf canopy',color:0xffffff,roughness:.72,side:T.DoubleSide});
  function hex(a: number, r: number, y: number){return [Math.cos(a)*r,y,Math.sin(a)*r];}
  const polygonAngle=Math.PI/12;
  for(let face=0;face<6;face++){
    const points=[], uv=[], ix=[];
    for(let i=0;i<design.vessel.length;i++){
      const [y,r]=design.vessel[i];
      const u0=polygonAngle+face*Math.PI/3, u1=u0+Math.PI/3;
      points.push(...hex(u0,r,y),...hex(u1,r,y));
      const v=i===8?0:i===9?1:y/1.44; uv.push(0,v,1,v);
      if(i>0){const t=2*(i-1); ix.push(t,t+2,t+1,t+1,t+2,t+3);}
    }
    const g=new T.BufferGeometry(); g.setAttribute('position',new T.Float32BufferAttribute(points,3)); g.setAttribute('uv',new T.Float32BufferAttribute(uv,2)); g.setIndex(ix);
    g.clearGroups(); for(let band=0;band<design.vessel.length-1;band++) g.addGroup(6*band,6,band===8?0:band===0?2:1);
    g.computeVertexNormals();
    const side=new T.Mesh(g,[tile,plain,cobalt]); side.name='Planter panel '+(face+1); planter.add(side);
  }
  const soil=new T.Mesh(new T.CylinderGeometry(.965,.93,.11,6),earth);
  soil.rotation.y=-polygonAngle+Math.PI/2; soil.position.y=1.282; soil.name='Recessed soil'; planter.add(soil);
  const stones=new T.InstancedMesh(new T.IcosahedronGeometry(1,0),earth,220);
  const dummy=new T.Object3D(), color=new T.Color();
  const random=rng(4523);
  for(let i=0;i<220;i++){
    const a=random()*Math.PI*2,r=.82*Math.sqrt(random());
    dummy.position.set(Math.cos(a)*r,1.345,Math.sin(a)*r);
    dummy.scale.set(.014+random()*.034,.008+random()*.019,.012+random()*.028);
    dummy.rotation.set(.2,a,.3); dummy.updateMatrix(); stones.setMatrixAt(i,dummy.matrix);
    stones.setColorAt(i,color.setHSL(.098+random()*.03,.16+random()*.21,.45+random()*.46));
  }
  stones.name='Soil aggregate'; planter.add(stones);
  function limb(path: number[][], name: string, seed: number, radial = 11) {
    const curve=new T.CatmullRomCurve3(path.map(p=>new T.Vector3(p[0], p[1], p[2])));
    const steps=Math.max(7,(path.length-1)*5);
    const frames=curve.computeFrenetFrames(steps,false), vs=[], cs=[], is=[];
    for(let i=0;i<=steps;i++){
      const u=i/steps, w=u*(path.length-1), j=Math.min(path.length-2,Math.floor(w));
      const rr=path[j][3]+(path[j+1][3]-path[j][3])*(w-j), p=curve.getPointAt(u);
      for(let k=0;k<radial;k++){
        const ang=k/radial*2*Math.PI;
        const r=rr*(1+.19*Math.cos(ang*3+u*6+seed)+.11*Math.sin(ang*5-u*12+seed));
        const v=p.clone().addScaledVector(frames.normals[i],r*Math.cos(ang)).addScaledVector(frames.binormals[i],r*Math.sin(ang));
        vs.push(v.x,v.y,v.z);
        const wood=.115+.07*Math.sin(k*2.9+u*7+seed)+.07*Math.cos(ang*3+u*7.5);
        color.setHSL(.11+.051*Math.sin(ang+u),.19,Math.max(.06,wood)); cs.push(color.r,color.g,color.b);
        if(i){const a=(i-1)*radial+k,b=(i-1)*radial+(k+1)%radial;is.push(a,a+radial,b,b,a+radial,b+radial);}
      }
    }
    const geo=new T.BufferGeometry(); geo.setAttribute('position',new T.Float32BufferAttribute(vs,3));geo.setAttribute('color',new T.Float32BufferAttribute(cs,3));geo.setIndex(is);geo.computeVertexNormals();
    const mesh=new T.Mesh(geo,bark);mesh.name=name;tree.add(mesh);
  }
  limb(design.trunk,'Ribbed tapered trunk',2,25);
  for(let j=0;j<6;j++){
    const a=j*Math.PI/3+.2, x=Math.cos(a), z=Math.sin(a);
    limb([[.02,1.54,0,.095],[x*.17,1.41,z*.17,.067],[x*.37,1.337,z*.33,.015]],'Root flare '+(j+1),j);
  }
  const leafGeo=new T.BufferGeometry();
  leafGeo.setAttribute('position',new T.Float32BufferAttribute([0,0,-.58,-.34,.02,-.28,-.46,.01,.05,-.26,.04,.36,0,.12,.54,.26,.04,.36,.46,.01,.05,.34,.02,-.28,0,.10,.01],3));
  leafGeo.setIndex([8,0,1,8,1,2,8,2,3,8,3,4,8,4,5,8,5,6,8,6,7,8,7,0]);leafGeo.computeVertexNormals();
  design.pads.forEach(([x,y,z,rx,ry,rz],i)=>{
    const parent=design.trunk.reduce((a,b)=>Math.abs(b[1]-(y-.24))<Math.abs(a[1]-(y-.24))?b:a);
    const start=[...parent.slice(0,3),Math.min(.054,.032+rx*.027)];
    limb([start,[(x+parent[0])*.5,y-.19,(z+parent[2])*.55,.030],[x*.91,y-.11,z,.017],[x,y-.025,z,.004]],'Lateral branch '+(i+1),i);
    for(let b=0;b<3;b++){
      const d=(b-1)*.63;
      limb([[x*.72,y-.125,z*.91,.018],[x+d*rx*.51,y-.112,z+rz*.33*Math.sin(b*2.8),.010],[x+rx*d,y-.039,z+rz*.59*Math.sin(b*2.8),.0025]],'Twig '+(i+1)+'.'+(b+1),b,7);
    }
    const n=Math.round(245+290*rx), cluster=new T.InstancedMesh(leafGeo,leaf,n);
    const rand=rng(2026+71*i);
    for(let j=0;j<n;j++){
      const group=j%9, angle=group/9*Math.PI*2;
      const theta=rand()*Math.PI*2, u=Math.cbrt(rand()), s=2*rand()-1, h=Math.sqrt(1-s*s);
      const edge=(1+.14*Math.sin(theta*5+angle));
      const ox=Math.cos(angle)*rx*(group%3===0?.61:.43), oz=Math.sin(angle)*rz*.59;
      const l=.072+rand()*.103;
      dummy.position.set(x+ox+rx*.50*u*h*Math.cos(theta)*edge,y+ry*u*s+(group%3-1)*ry*.20,z+oz+rz*.54*u*h*Math.sin(theta)*edge);
      dummy.rotation.set((rand()-.5)*1.9,rand()*Math.PI*2,(rand()-.5)*1.7);
      dummy.scale.set(l*(.57+rand()*.20),l,l);dummy.updateMatrix();
      cluster.setMatrixAt(j,dummy.matrix);
      color.setHSL(.204+rand()*.075,.32+rand()*.22,.145+rand()*.19+(s>.2?.045:0));
      cluster.setColorAt(j,color);
    }
    cluster.name='Foliage pad '+String(i+1).padStart(2,'0'); tree.add(cluster);
  });
  return root;
}
