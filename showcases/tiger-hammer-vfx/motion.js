// Reader for the frozen M4 VFX3 container. This file never advances the simulation.
const u32=(v,o)=>v.getUint32(o,true), u16=(v,o)=>v.getUint16(o,true), f32=(v,o)=>v.getFloat32(o,true);
export const vec=(v,o)=>[f32(v,o),f32(v,o+4),f32(v,o+8)];
export const color=(v,o)=>[v.getUint8(o)*4/255,v.getUint8(o+1)*4/255,v.getUint8(o+2)*4/255,v.getUint8(o+3)/255];
export function decode(raw,offset=0,length=raw.byteLength-offset){
  const d=new DataView(raw,offset,length);
  if(u32(d,0)!==0x33584656)throw Error('expected VFX3');
  const n=u32(d,4),meta=JSON.parse(new TextDecoder().decode(new Uint8Array(raw,offset+8,n))), frames=[];
  if(meta.format!=='vfx-motion-v3')throw Error('unexpected VFX3 header');
  const volume=meta.blocks.find(x=>x.type==='volume'),cells=volume?volume.size.reduce((a,b)=>a*b,1):0;
  let o=8+((n+3)&~3);
  for(let tick=0;tick<=meta.durationTicks;tick+=meta.sampleEvery){
    const nh=u32(d,o),np=u32(d,o+4),nr=u32(d,o+8),ns=u32(d,o+12);o+=16;
    const heads=o,paths=[];o+=nh*40;
    for(let i=0;i<np;i++){
      const block=u16(d,o),id=u16(d,o+2),parent=d.getInt16(o+4,true),join=u16(d,o+6),count=u16(d,o+8),kind=u16(d,o+10);o+=12;
      if(kind>1||count<2)throw Error('invalid VFX3 path');
      paths.push({block,id,parent,join,count,kind,o});o+=count*(kind?20:36);
    }
    const rigid=o,shock=o+nr*56;o=shock+ns*28;
    const data=volume?new Uint16Array(raw,offset+o,cells*2):null;
    o+=cells*(volume?.velocityExport?16:4);
    frames.push({tick,nh,np,nr,ns,heads,paths,rigid,shock,data});
  }
  if(o!==length)throw Error('artifact length mismatch');
  return {d,meta,frames,volume};
}
export function sample(asset,seconds){
  const {stepHz,sampleEvery}=asset.meta,q=seconds*stepHz/sampleEvery;
  const i=Math.floor(q+1e-8);
  if(i<0||i>=asset.frames.length)return null;
  return asset.frames[i]; // Recipes bake at every 30 Hz capture tick, no fractional row identities.
}
export {u16,u32,f32};
