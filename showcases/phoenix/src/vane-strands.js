import * as THREE from 'three';

// March a swept comb across each triangle of the bind skin. Crossing the
// same scalar level on a shared edge gives the same position and weights.
// This lets a filament travel from the shaft over multiple skin triangles
// without bridging slots between overlapping feathers.
export function vaneStrands(skin, sampleColour, material) {
  const { position, normal, skinIndex, skinWeight, uv, vane } = skin.geometry.attributes;
  const faces = skin.geometry.index.array;
  const level = new Float32Array(position.count), extent = new Float32Array(position.count);
  const pigment = [], lane = new Int16Array(position.count);
  for (let i = 0; i < position.count; i++) {
    if (Math.abs(vane.getW(i)) < .65) continue;
    const tail = vane.getW(i) < 0, r = vane.getX(i), u = vane.getY(i);
    const across = tail ? u : (u-Math.round(u))*THREE.MathUtils.clamp(r*.058,19,42);
    // Across a shaft or a split the swept distance has a cusp. Leave
    // those triangles to the exact per-fragment web instead of spanning it
    // with an interpolated segment on the coarser guide.
    lane[i] = (tail ? 0 : Math.round(u)*3) + Math.sign(across);
    const d = Math.abs(across);
    const sweep = d*(1.18+.22*Math.sign(across)+.023*d);
    level[i] = (r-sweep+.43*Math.sin(r*.25+d*.31))*1.45;
    extent[i] = Math.min(1,d/(tail ? 23 : 15));
    pigment[i] = sampleColour(uv.getX(i),uv.getY(i));
  }
  const segments = [];
  for (let k = 0; k < faces.length; k += 3) {
    let a = faces[k], b = faces[k+1], c = faces[k+2];
    if (!level[a] || !level[b] || !level[c]) continue;
    if (lane[a] !== lane[b] || lane[a] !== lane[c]) continue;
    if (level[a] > level[b]) [a,b] = [b,a];
    if (level[b] > level[c]) [b,c] = [c,b];
    if (level[a] > level[b]) [a,b] = [b,a];
    if (level[c]-level[a] > 48) continue;
    for (let z = Math.ceil(level[a]); z < level[c]; z++) {
      const h = Math.sin(z*37.19+Math.sin(z*1.91)*3);
      // Thin groups of joined barbs with occasional wider splits.
      if (h < -.53) continue;
      segments.push(a,b,c,z);
    }
  }

  const count = segments.length;
  const pos = new Float32Array(count*3), normals = new Float32Array(count*3);
  const colour = new Float32Array(count*3), fibre = new Float32Array(count*4);
  const joints = new Uint16Array(count*4), weights = new Float32Array(count*4);
  const indices = new Uint32Array(count/4*6);
  const p = new THREE.Vector3(), q = new THREE.Vector3(), n = new THREE.Vector3();
  const tangent = new THREE.Vector3(), delta = new THREE.Vector3(), width = new THREE.Vector3();
  const ids = new Uint16Array(8), values = new Float32Array(8);
  function crossing(i,j,z,point) {
    const t = (z-level[i])/(level[j]-level[i]);
    point.fromBufferAttribute(position,i).lerp(delta.fromBufferAttribute(position,j),t);
    return t;
  }
  function pair(offset,i,j,t,h,point) {
    const tail = vane.getW(i)<0;
    const u = THREE.MathUtils.lerp(extent[i],extent[j],t);
    n.fromBufferAttribute(normal,i).lerp(delta.fromBufferAttribute(normal,j),t).normalize();
    point.addScaledVector(n,.00009+(.00048+.00026*h)*u);
    width.crossVectors(n,tangent).normalize().multiplyScalar((.000106+.000047*h)*(1-.68*u));
    let size = 0;
    for (let k = 0; k < 8; k++) {
      const vertex = k<4 ? i : j;
      const bone = skinIndex.getComponent(vertex,k%4);
      const factor = skinWeight.getComponent(vertex,k%4)*(k<4 ? 1-t : t);
      let m = 0;
      while (m < size && ids[m] !== bone) m++;
      if (m === size) { ids[m] = bone; values[m] = 0; size++; }
      values[m] += factor;
    }
    let total = 0;
    for (let k = 0; k < 4; k++) {
      for (let l = k+1; l < size; l++) if (values[l] > values[k]) {
        [values[k],values[l]] = [values[l],values[k]];
        [ids[k],ids[l]] = [ids[l],ids[k]];
      }
      if (k >= size) values[k] = 0;
      total += values[k];
    }
    for (let k = 0; k < 2; k++) {
      const v = offset+k;
      delta.copy(point).addScaledVector(width,k ? 1 : -1).toArray(pos,v*3);
      n.toArray(normals,v*3);
      for (let channel = 0; channel < 3; channel++) {
        colour[v*3+channel] = THREE.MathUtils.lerp(pigment[i][channel],pigment[j][channel],t)*(.98+.17*h);
      }
      fibre.set([k ? 1 : -1,.24+u*.51,.23*u*u,tail?1:0],v*4);
      for (let l = 0; l < 4; l++) {
        joints[v*4+l] = ids[l];
        weights[v*4+l] = values[l]/total;
      }
    }
  }
  for (let k = 0; k < segments.length; k += 4) {
    const a = segments[k], b = segments[k+1], c = segments[k+2], z = segments[k+3];
    const i = z < level[b] ? a : b, j = z < level[b] ? b : c;
    const t = crossing(a,c,z,p), s = crossing(i,j,z,q), h = Math.sin(z*37.19+Math.sin(z*1.91)*3);
    tangent.subVectors(q,p);
    pair(k,a,c,t,h,p);
    pair(k+2,i,j,s,h,q);
    indices.set([k,k+1,k+2,k+1,k+3,k+2],k/4*6);
  }
  const geometry = new THREE.BufferGeometry();
  for (const [key,data,components] of [
    ['position',pos,3],['normal',normals,3],['color',colour,3],['fibre',fibre,4],
    ['skinIndex',joints,4],['skinWeight',weights,4],
  ]) geometry.setAttribute(key,new THREE.BufferAttribute(data,components));
  geometry.setIndex(new THREE.BufferAttribute(indices,1));
  const mesh = new THREE.SkinnedMesh(geometry,material);
  mesh.name = 'Groom long vane filaments';
  mesh.bind(skin.skeleton,skin.bindMatrix);
  mesh.frustumCulled = false;
  return mesh;
}
