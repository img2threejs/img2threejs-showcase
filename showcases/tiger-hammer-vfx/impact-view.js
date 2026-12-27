import * as T from 'three';

// Presentation bridge. No integration, collision, excavation, tessellation of arc paths, or motion here.
export async function loadImpact(base,entry){
  const r=await fetch(base+entry.file,{signal:AbortSignal.timeout(35000)});
  if(!r.ok)throw Error(`${entry.file}: ${r.status}`);
  const bytes=entry.gzip?await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer():await r.arrayBuffer();
  const sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
  if(sha!==entry.sha256)throw Error('Impact export bytes do not match the manifest');
  const model=JSON.parse(new TextDecoder().decode(bytes));
  if(model.version!==4)throw Error('Unexpected impact export version');
  if(model.heights)for(const frame of model.frames)frame.heights=model.heights[frame.heightIndex];
  return {entry,...model};
}

export function impactFrame(data,t){
  if(!data)return null;
  const start=data.entry.offset/30;
  const tick=Math.floor((t-start)*data.stepHz+1e-7);
  if(tick<0)return null;
  const frames=data.frames, wanted=Math.min(tick,frames.at(-1).tick);
  if(frames.length===frames.at(-1).tick+1)return frames[wanted];
  let lo=0,hi=frames.length;
  while(lo+1<hi){const at=(lo+hi)>>1;if(frames[at].tick<=wanted)lo=at;else hi=at;}
  return frames[lo];
}

// Same two triangles as the displayed height patch; preserve each exported trace's x,z.
export function traceHeight(grid,h,x,z){
  const [nx,nz]=grid.size,a=(x-grid.origin[0])/grid.cell,b=(z-grid.origin[1])/grid.cell;
  const i=Math.floor(a),j=Math.floor(b);
  if(!h||i<0||j<0||i>=nx-1||j>=nz-1)return 0;
  const u=a-i,v=b-j,k=j*nx+i;
  return u+v<=1?h[k]*(1-u-v)+h[k+1]*u+h[k+nx]*v:
    h[k+nx+1]*(u+v-1)+h[k+nx]*(1-u)+h[k+1]*(1-v);
}

export function createImpactGround(scene,floorY,material,grid){
  const [left,near]=grid.origin,[nx,nz]=grid.size,cell=grid.cell;
  const right=left+(nx-1)*cell,far=near+(nz-1)*cell;
  const xy=[-200,left,right,200], zz=[-200,near,far,200], floor=[],tri=[];
  for(const z of zz)for(const x of xy)floor.push(x,floorY,z);
  for(let j=0;j<3;j++)for(let i=0;i<3;i++){
    if(i===1&&j===1)continue;
    const k=j*4+i;tri.push(k,k+4,k+1,k+1,k+4,k+5);
  }
  const make=(p,tri)=>{
    const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(p,3));g.setIndex(tri);g.computeVertexNormals();
    const mesh=new T.Mesh(g,material);mesh.receiveShadow=true;scene.add(mesh);return mesh;
  };
  make(floor,tri);
  // Tessellate the heightfield for surface relief. The collider and raw proof stay unchanged.
  const ix=2*(nx-1)+1,iz=2*(nz-1)+1;
  const p=new Float32Array(ix*iz*3),idx=[],roughness=new Float32Array(ix*iz);
  for(let j=0;j<iz;j++)for(let i=0;i<ix;i++){
    const k=j*ix+i,x=left+i*cell*.5,z=near+j*cell*.5;
    p.set([x,floorY,z],k*3);
    const warp=.82*Math.sin(23.1*x-13.4*z)+.66*Math.cos(25.7*z+18.4*x);
    const plate=Math.tanh(2.6*(.65*Math.sin(52*x+27*z+warp)+.55*Math.cos(44*z-36*x+1.9*warp)));
    roughness[k]=.64*plate+.23*Math.sin(111*x+61*z+warp)+.13*Math.cos(72*x-87*z);
    if(i<ix-1&&j<iz-1)idx.push(k,k+ix,k+1,k+1,k+ix,k+ix+1);
  }
  const mesh=make(p,idx),g=mesh.geometry,pos=g.attributes.position;
  pos.setUsage(T.DynamicDrawUsage);mesh.frustumCulled=false;
  let previous;
  return frame=>{
    const h=frame?.heights;
    if(h===previous||h&&previous&&h.every((n,i)=>n===previous[i]))return;
    previous=h;
    for(let i=0;i<pos.count;i++){
      const y=traceHeight(grid,h,pos.getX(i),pos.getZ(i));
      const fracture=Math.min(.026,Math.abs(y)*.48)*roughness[i];
      pos.setY(i,floorY+y+fracture);
    }
    pos.needsUpdate=true;g.computeVertexNormals();
  };
}
