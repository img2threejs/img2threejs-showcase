import {decode} from './motion.js';

export async function fetchPack(manifest, progress){
  const download=async config=>{
    const r=await fetch(new URL(config.file,new URL('./data/',location.href)),{signal:AbortSignal.timeout(30000)});
    if(!r.ok||!r.body)throw Error(`${config.file}: ${r.status}`);
    const buf=await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',buf));
    if(Array.from(hash,x=>x.toString(16).padStart(2,'0')).join('')!==config.packed_sha256)throw Error(`${config.file}: checksum mismatch`);
    let offset=0;
    const assets=config.effects.map(entry=>{
      const asset=decode(buf,offset,entry.packed_bytes);offset+=entry.packed_bytes;
      if(asset.meta.socket!==entry.id)throw Error(`${entry.id}: asset name mismatch`);
      return {asset,entry};
    });
    if(offset!==buf.byteLength)throw Error(`${config.file}: length mismatch`);
    progress();return assets;
  };
  return Promise.all([download(manifest.motion),download(manifest.raw)]);
}
