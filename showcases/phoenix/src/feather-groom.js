import * as THREE from 'three';
import { featherPhase } from './motion.js';
import groups from './groups.json';

const { clamp, lerp } = THREE.MathUtils;
// The same curved vane is used at every scale. Generate interlocking barbs
// in material coordinates once, with mipmaps integrating subpixel filaments.
// Channels: pigment, ridge slope, rachis and coverage.
function vaneTexture(soft, pairs) {
  const w = 512, h = 256;
  const data = new Uint8Array(w*h*4);
  const smoothstep = (lo,hi,x) => THREE.MathUtils.smoothstep(x,lo,hi);
  const fract = x => x-Math.floor(x);
  const hash = x => fract(Math.sin(x*129.34+63.21)*47263.52);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const s = (i+.5)/w, t = (j+.5)/h*2-1, r = Math.abs(t);
    const sweep = (soft ? .62 : .51) * r * (.68+.32*r);
    const stem = (s-sweep)/(1-sweep);
    const phase = stem*pairs + (t < 0 ? 5.2 : .3) + .23*r*Math.sin(17*stem);
    const id = Math.floor(phase);
    const split = hash(id);
    const loose = smoothstep(.12,.84,r) * (soft ? 1. : .82);
    const length = .99 - (soft ? .39 : .22)*split - .36*smoothstep(.92,1,split);
    const lobe = fract(phase)-.5;
    const edge = 1-smoothstep(length-.085,length,r);
    const slot = smoothstep(.43-.31*loose,.53,Math.abs(lobe));
    const fine = .5+.5*Math.cos(phase*18.85+.55*r);
    const coverage = smoothstep(-.11,.06,stem)*edge*(1-slot*Math.min(1,1.31*loose))*(.94+.06*fine);
    const shaft = 1-smoothstep(.006,.042-.018*s,r);
    const q = (j*w+i)*4;
    data[q] = 255*clamp(.76+.12*hash(id+32)+.07*fine-.55*slot-.13*loose,0,1);
    data[q+1] = 255*(.5+lobe*(.65+.27*r));
    data[q+2] = 255*shaft;
    data[q+3] = 255*clamp(coverage*1.14,0,1);
  }
  const texture = new THREE.DataTexture(data,w,h);
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

function feather(family, variant) {
  const position = [], uv = [], index = [];
  const pennaceous = family === 'flight' || family === 'streamer';
  const down = family === 'down' || family === 'fine';
  const asymmetry = family === 'covert' ? .20 : .09;
  const shape = variant === 0 ? .64 : variant === 1 ? .81 : .55;
  const rows = [0,.22,.48,.72,.9,1];
  if (!pennaceous) for (const [i,s] of rows.entries()) {
    const arch = Math.sin(s*Math.PI);
    const span = (.04+.56*Math.pow(arch,shape))*(.78+.36*s);
    for (const side of [-1,0,1]) {
      const mid = .067*(variant-1)*arch;
      position.push(s, mid+side*span*(1+side*asymmetry), arch*(side ? -.19 : .19));
      uv.push(s,.5+.5*side);
      if (i && side < 1) {
        const k = i*3+side+1;
        index.push(k-3,k,k+1, k-3,k+1,k-2);
      }
    }
  }
  // Sparse unzipped filaments rise off the joined vane. The remiges and
  // streamers already have a continuous skinned web, so only add splits there.
  const count = pennaceous ? 4 : down ? 10 : 8;
  for (let k = 0; k < count; k++) {
    const side = k%2 ? 1 : -1;
    const seed = .5+.5*Math.sin(k*41.71+variant*7.26);
    const start = pennaceous ? 0 : .09+.60*k/count;
    const length = (1-start)*(.74+.25*seed);
    const first = position.length/3;
    for (const [j,t] of [0,.49,1].entries()) {
      const s = start + length*t;
      const fan = pennaceous ? (k-1.5)*.31*t : side*t*(.29+.20*seed)*(1.34-.34*t);
      const mid = .067*(variant-1)*Math.sin(s*Math.PI);
      const w = (pennaceous ? .044 : .010)*(.94-.91*t);
      for (const edge of [-1,1]) {
        position.push(s,mid+fan+w*edge,.19*Math.sin(s*Math.PI)+t*t*(seed*.31-.08));
        uv.push(s,(pennaceous ? -4. : -1.5)+.48*edge);
      }
      if (j) {
        const i = first+j*2;
        index.push(i-2,i,i+1,i-2,i+1,i-1);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(position,3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

function coatMaterial(beat, fire, soft, detail) {
  const fibres = vaneTexture(soft, soft ? 32 : 49);
  const material = new THREE.MeshStandardMaterial({
    name: 'Rachis, barbs and barbules', side: THREE.DoubleSide,
    roughness: .73, metalness: 0, alphaToCoverage: true, alphaTest: .15,
  });
  material.customProgramCacheKey = () => 'phoenix-vane';
  material.onBeforeCompile = shader => {
    shader.uniforms.uGroomBeat = beat;
    shader.uniforms.uGroomDetail = detail;
    shader.uniforms.uGroomFire = fire;
    shader.uniforms.uFibres = { value: fibres };
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>
      attribute vec2 groomFlex;
      attribute vec4 groomCamber;
      centroid varying vec3 vGroom, vFibreDir;
      varying vec2 vWebUV;
    `).replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
      float s = position.x;
      vec2 bend = groomCamber.zw * s * s * (1.25 - .25 * s);
      vec2 slope = groomCamber.zw * s * (2.5 - .75 * s);
      float lift = s * (2.3 - 1.16 * s);
      objectNormal.x -= objectNormal.y * (2.0 * groomFlex.x * s + slope.x)
                      + objectNormal.z * (groomCamber.x + 2.0 * groomCamber.y * s + 2.3 - 2.32 * s + slope.y);
      vFibreDir = normalize(mat3(modelViewMatrix) * instanceMatrix[0].xyz);
    `).replace('#include <begin_vertex>', `#include <begin_vertex>
      transformed.y += groomFlex.x * s * s + bend.x;
      transformed.z += groomCamber.x * s + groomCamber.y * s * s + lift + bend.y;
      vGroom = vec3(uv, groomFlex.y);
      vWebUV = uv;
    `);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
      uniform float uGroomFire, uGroomBeat, uGroomDetail;
      uniform sampler2D uFibres;
      centroid varying vec3 vGroom, vFibreDir;
      varying vec2 vWebUV;
    `).replace('#include <color_fragment>', `#include <color_fragment>
      vec4 fibre = textureGrad(uFibres,vGroom.xy,dFdx(vWebUV),dFdy(vWebUV));
      bool loose = vGroom.y < 0.;
      bool barb = vGroom.y < -2.5;
      if (loose) fibre = vec4(.88,.55,.0,.78);
      float t = clamp(vGroom.x,0.,1.), lip = loose ? .83 : min(1.,abs(vGroom.y*2.-1.));
      float ao = mix(.42,1.13,smoothstep(.04,.88,t));
      diffuseColor.a *= (loose ? uGroomDetail : 1.) * fibre.a * (1.-smoothstep(.93,1.,t));
      vec3 dye = diffuseColor.rgb;
      diffuseColor.rgb *= ao * (fibre.r + .23*fibre.b) * mix(1.,.19,uGroomFire);
    `).replace('#include <alphatest_fragment>', `
      // The mip-filtered texture already integrates the fibre footprint.
      // A second fwidth across MSAA centroids is unstable on tiny triangles.
      diffuseColor.a = smoothstep(alphaTest,.74,diffuseColor.a);
      if (diffuseColor.a <= 0.) discard;
    `).replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      float grain = fibre.g-.5;
      vec3 tangent = normalize(vFibreDir);
      normal = normalize(normal + cross(tangent,normal)*grain*.38);
      float rim = pow(1.0-abs(normal.z),2.6);
      // Average the grazing highlight over the projected footprint. A
      // single near-edge sample must not become a blinking white point.
      rim *= 1.-.86*smoothstep(.12,.72,fwidth(normal.z));
      float sheen = pow(max(.0,1.-abs(dot(tangent,vec3(.16,.44,.88)))),5.);
      float pulse = .76 + .24*sin(uGroomBeat-vGroom.z);
      float transmission = (.20+.8*max(.0,normal.y))*(.42+.58*lip);
      float heat = pulse*ao*ao*(.20+.72*transmission+.32*sheen)*fibre.r;
      heat *= loose ? .77 : 1.;
      float edge = rim*(.48+.52*t) + .21*sheen*lip + .10*fibre.b;
      edge *= loose ? .18 : .86;
      vec3 coal = vec3(.48,.019,.002) * (.07 + heat*.74);
      vec3 flame = dye * vec3(2.14,.89,.21) * (heat+.58*edge);
      vec3 gold = vec3(4.3,1.6,.32)*edge*edge*(.74+.5*grain);
      vec3 filament = vec3(.53,.026,.002)+dye*vec3(1.86,.86,.26)*(.80+.32*t);
      vec3 warmLight = barb ? filament : coal+flame+gold;
      totalEmissiveRadiance += uGroomFire*warmLight + dye*.065*sheen;
    `);
  };
  return material;
}

/** The visible groom owns no animation mixer: a seek or pause poses the actual source skin first. */

export function buildFeatherGroom(sourceRoot, skin, sampleColour, fire, trail, records, anchors) {
  const { position, skinIndex, skinWeight } = skin.geometry.attributes;
  const { bones, boneInverses } = skin.skeleton;
  const faces = skin.geometry.index.array;
  const group = new THREE.Group();
  group.name = 'Phoenix plumage';
  const beat = { value: 0 }, detail = { value: 1 };
  const fine = coatMaterial(beat, fire, true, detail), contour = coatMaterial(beat, fire, false, detail);
  const draw = [], templates = new Map();
  const matrix = new THREE.Matrix4(), inv = new THREE.Matrix4();
  const x = new THREE.Vector3(), y = new THREE.Vector3();
  const restX = new THREE.Vector3(), restY = new THREE.Vector3(), restZ = new THREE.Vector3();
  const bounds = new THREE.Box3();
  const packed = [], offsets = new Int32Array(position.count).fill(-1);
  function offset(i) {
    if (offsets[i] < 0) { offsets[i] = packed.length * 3; packed.push(i); }
    return offsets[i];
  }
  // Each 21-word record holds the proxy face, barycentrics, joint, two signed
  // directions, nine half-float shape parameters and the colour sample UV.
  // Detail has its own four-word record (32-bit face and two barycentrics).
  const half = THREE.DataUtils.fromHalfFloat;
  const record = 23, tint = new THREE.Color();
  let slot = 0;
  for (const [key, count] of groups) {
    const [family, variant] = key.split(':');
    const kind = `${family}:${variant}`;
    let template = templates.get(kind);
    if (!template) {
      template = feather(family, Number(variant));
      templates.set(kind, template);
    }
    const geometry = new THREE.BufferGeometry().setIndex(template.index);
    for (const [name, attribute] of Object.entries(template.attributes)) geometry.setAttribute(name, attribute);
    const flex = new Float32Array(count * 2);
    const camber = new Float32Array(count * 4);
    geometry.setAttribute('groomFlex', new THREE.InstancedBufferAttribute(flex,2));
    const dynamic = new THREE.InstancedBufferAttribute(camber,4).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('groomCamber', dynamic);
    const material = ['fine','down','soft'].includes(family) ? fine : contour;
    const feathers = new THREE.InstancedMesh(geometry, material, count);
    feathers.name = `Groom ${key}`;
    feathers.boundingSphere = new THREE.Sphere();
    feathers.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    const bind = new Float32Array(count*record);
    let reach = 0;
    for (let i = 0; i < count; i++, slot++) {
      const j = slot*21, k = anchors ? slot*4 : j;
      const map = anchors || records;
      const face = 3 * (anchors ? anchors[k] + 65536*anchors[k+1] : records[j]);
      const a = faces[face], b = faces[face+1], c = faces[face+2];
      const u = map[k+(anchors ? 2 : 1)]/65535, v = map[k+(anchors ? 3 : 2)]/65535;
      restX.fromBufferAttribute(position,b).sub(x.fromBufferAttribute(position,a)).normalize();
      restY.fromBufferAttribute(position,c).sub(x);
      restZ.crossVectors(restX,restY).normalize();
      restY.crossVectors(restZ,restX);
      x.fromArray(records,j+4).multiplyScalar(2/65535).addScalar(-1).normalize();
      y.fromArray(records,j+7).multiplyScalar(2/65535).addScalar(-1).normalize();
      const length = half(records[j+10]), width = half(records[j+11]), loft = half(records[j+12]);
      const phase = half(records[j+13]), bow = half(records[j+16]), roll = half(records[j+17]);
      bind.set([offset(a),offset(b),offset(c),u,v,1-u-v,
        x.dot(restX), x.dot(restY), x.dot(restZ), y.dot(restX), y.dot(restY), y.dot(restZ),
        length, width, loft, records[j+3], half(records[j+14]),
        Math.cos(phase+2.44)*.23, -Math.sin(phase+2.44)*.23,
        Math.cos(phase+1.14)*.49, -Math.sin(phase+1.14)*.49,
        Math.cos(phase*2.37+3.42)*.16, -Math.sin(phase*2.37+3.42)*.16],i*record);
      flex.set([half(records[j+15]),phase*.84],i*2);
      camber.set([bow,roll],i*4);
      reach = Math.max(reach, 1.12*length + width + (Math.abs(bow)+Math.abs(roll)+3)*loft);
      tint.fromArray(sampleColour(records[j+19]/65535,records[j+20]/65535)).multiplyScalar(half(records[j+18])*.87);
      feathers.setColorAt(i,tint);
    }
    group.add(feathers);
    const web = family === 'flight' || family === 'streamer' ? 0 : 5*4*3;
    draw.push({ bind, feathers, dynamic, reach, web });
  }
  const posed = new Float32Array(packed.length * 3);
  const positions = new Float32Array(posed.length);
  const joint = new Uint16Array(packed.length * 4), weight = new Float32Array(joint.length);
  for (const [i, v] of packed.entries()) {
    positions[i*3] = position.getX(v); positions[i*3+1] = position.getY(v); positions[i*3+2] = position.getZ(v);
    for (let k = 0; k < 4; k++) {
      joint[i*4+k] = skinIndex.getComponent(v,k); weight[i*4+k] = skinWeight.getComponent(v,k);
    }
  }
  const mats = new Float32Array(bones.length * 16);
  const drag = new Float32Array(trail.image.width*4);
  let last, reduced = false;
  function setTime(seconds, pixelsPerMetre = Infinity) {
    // The mip-filtered web remains. Fade separate <0.1 px filaments to
    // zero before omitting their triangles, even when zooming while paused.
    detail.value = THREE.MathUtils.smoothstep(pixelsPerMetre,580,1610);
    const changed = reduced !== (detail.value === 0);
    if (changed) {
      reduced = detail.value === 0;
      for (const { feathers, web } of draw) {
        feathers.visible = !reduced || web > 0;
        feathers.geometry.setDrawRange(0,reduced ? web : Infinity);
      }
    }
    const phase = featherPhase(seconds);
    if (phase === last && !changed) return;
    last = phase;
    beat.value = phase * Math.PI;
    sourceRoot.updateMatrixWorld(true);
    inv.copy(skin.matrixWorld).invert();
    for (let i = 0; i < bones.length; i++) {
      matrix.multiplyMatrices(bones[i].matrixWorld,boneInverses[i]).premultiply(inv).multiply(skin.bindMatrix).toArray(mats,i*16);
    }
    for (let i = 0, p = 0, j = 0; i < packed.length; i++, p += 3, j += 4) {
      const x = positions[p], y = positions[p+1], z = positions[p+2];
      let u = 0, v = 0, w = 0;
      for (let k = j; k < j+4; k++) {
        const f = weight[k];
        if (!f) continue;
        const m = joint[k]*16;
        u += f * (mats[m] * x + mats[m+4] * y + mats[m+8] * z + mats[m+12]);
        v += f * (mats[m+1] * x + mats[m+5] * y + mats[m+9] * z + mats[m+13]);
        w += f * (mats[m+2] * x + mats[m+6] * y + mats[m+10] * z + mats[m+14]);
      }
      posed[p] = u; posed[p+1] = v; posed[p+2] = w;
    }
    const frame = phase * trail.image.height / 4;
    const a = Math.floor(frame), b = (a+1) % trail.image.height, fraction = frame-a;
    const data = trail.image.data, stride = trail.image.width;

    // Interpolate the delayed motion once per bone. Use angle addition for
    // the two periodic gusts instead of three trig calls per feather.
    const sin = Math.sin(beat.value), cos = Math.cos(beat.value);
    const sin3 = Math.sin(3*beat.value), cos3 = Math.cos(3*beat.value);
    for (let j = 0; j < stride*4; j++) drag[j] = lerp(data[a*stride*4+j],data[b*stride*4+j],fraction);
    for (const { bind, feathers, dynamic, reach } of draw) {
      if (!feathers.visible) continue;
      const out = feathers.instanceMatrix.array, camber = dynamic.array;
      const lower = bounds.min, upper = bounds.max;
      bounds.makeEmpty();
      for (let i = 0, j = 0; i < feathers.count; i++, j += record) {
        // Rebuild the moving orthonormal frame from the same triangle
        // that the skinned surface draws. Scalar math keeps this loop local.
        const a = bind[j], b = bind[j+1], c = bind[j+2];
        const ax = posed[a], ay = posed[a+1], az = posed[a+2];
        const bx = posed[b]-ax, by = posed[b+1]-ay, bz = posed[b+2]-az;
        const cx = posed[c]-ax, cy = posed[c+1]-ay, cz = posed[c+2]-az;
        const u = bind[j+4], v = bind[j+5];
        const px = ax+bx*u+cx*v, py = ay+by*u+cy*v, pz = az+bz*u+cz*v;
        const idx = i*16;
        out[idx+12] = px; out[idx+13] = py; out[idx+14] = pz;
        lower.x = Math.min(lower.x,px); upper.x = Math.max(upper.x,px);
        lower.y = Math.min(lower.y,py); upper.y = Math.max(upper.y,py);
        lower.z = Math.min(lower.z,pz); upper.z = Math.max(upper.z,pz);
        const invB = 1/(Math.sqrt(bx*bx+by*by+bz*bz)||1);
        const xx = bx*invB, xy = by*invB, xz = bz*invB;
        const nx = xy*cz-xz*cy, ny = xz*cx-xx*cz, nz = xx*cy-xy*cx;
        const invN = 1/(Math.sqrt(nx*nx+ny*ny+nz*nz)||1);
        const zx = nx*invN, zy = ny*invN, zz = nz*invN;
        const yx = zy*xz-zz*xy, yy = zz*xx-zx*xz, yz = zx*xy-zy*xx;
        const na = bind[j+6], nb = bind[j+7], nc = bind[j+8];
        const da = bind[j+9], db = bind[j+10], dc = bind[j+11];
        const dx = xx*da+yx*db+zx*dc, dy = xy*da+yy*db+zy*dc, dz = xz*da+yz*db+zz*dc;
        const lx = xx*na+yx*nb+zx*nc, ly = xy*na+yy*nb+zy*nc, lz = xz*na+yz*nb+zz*nc;
        const wx = ly*dz-lz*dy, wy = lz*dx-lx*dz, wz = lx*dy-ly*dx;
        const length = bind[j+12], width = bind[j+13], loft = bind[j+14];
        out[idx] = dx*length; out[idx+1] = dy*length; out[idx+2] = dz*length;
        out[idx+4] = wx*width; out[idx+5] = wy*width; out[idx+6] = wz*width;
        out[idx+8] = lx*loft; out[idx+9] = ly*loft; out[idx+10] = lz*loft;
        const k = bind[j+15]*4, flex = bind[j+16];
        const tx = drag[k], ty = drag[k+1], tz = drag[k+2];
        const lagY = clamp((tx*wx+ty*wy+tz*wz)/width,-.19,.19);
        const lagZ = clamp((tx*lx+ty*ly+tz*lz)/loft,-.45,.45);
        camber[i*4+2] = flex*(sin*bind[j+17]+cos*bind[j+18]+lagY);
        camber[i*4+3] = flex*(sin*bind[j+19]+cos*bind[j+20]+sin3*bind[j+21]+cos3*bind[j+22]+lagZ);
      }
      bounds.getBoundingSphere(feathers.boundingSphere);
      feathers.boundingSphere.radius += reach;
      dynamic.needsUpdate = feathers.instanceMatrix.needsUpdate = true;
    }
  }
  return { group, setTime };
}
