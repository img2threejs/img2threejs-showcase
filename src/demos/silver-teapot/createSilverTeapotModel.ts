// Silver Teapot procedural study and geometry by hoainho.
import * as THREE from 'three';
import type { Viewer } from '../../scene';
import { isCaptureRun } from '../../capture-run';
import { currentRoute } from '../../router';
import { demoPath } from '../../share';
import { makeEngraving } from './engraving';

const TAU = Math.PI * 2;
const Y = new THREE.Vector3(0, 1, 0);
const vector = (x: number, y: number, z = 0) => new THREE.Vector3(x, y, z);
const DEFAULTS = { handleDepth: .15, reedCount: 108 } as const;

type Material = THREE.MeshPhysicalMaterial;
type Profile = Array<[radius: number, height: number]>;

function group(parent: THREE.Group, name: string, at?: THREE.Vector3) {
  const part = new THREE.Group();
  part.name = name;
  if (at) part.position.copy(at);
  parent.add(part);
  return part;
}
function mesh<G extends THREE.BufferGeometry>(parent: THREE.Group, name: string, geo: G, mat: Material | Material[]) {
  const part = new THREE.Mesh(geo, mat);
  part.name = name; parent.add(part); return part;
}
function surface(positions: number[], indices: number[], colors: number[]) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions,3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors,3));
  geo.setIndex(indices); geo.computeVertexNormals(); return geo;
}
function lathe(parent: THREE.Group, name: string, profile: Profile, mat: Material, seg = 120, engraved = false) {
  const g = new THREE.LatheGeometry(profile.map(([r,y])=>new THREE.Vector2(r,y)), seg);
  if (engraved) {
    const uv=g.attributes.uv, p=g.attributes.position;
    for (let i=0;i<uv.count;i++) uv.setXY(i, uv.getX(i)+.5, THREE.MathUtils.clamp((p.getY(i)-.045)/1.62,0,1));
  }
  return mesh(parent,name,g,mat);
}
function directedLathe(parent: THREE.Group, name: string, a: THREE.Vector3, b: THREE.Vector3, profile: Profile, mat: Material, seg = 64) {
  const obj=lathe(parent,name,profile,mat,seg);
  obj.position.copy(a);
  obj.quaternion.setFromUnitVectors(Y,b.clone().sub(a).normalize());
  return obj;
}
function ellipse(parent: THREE.Group, name: string, at: THREE.Vector3, axis: THREE.Vector3, radii: [number, number, number], mat: Material) {
  const o=mesh(parent,name,new THREE.SphereGeometry(1,20,12),mat);
  o.position.copy(at); o.quaternion.setFromUnitVectors(Y,axis); o.scale.set(...radii);
  return o;
}

// A turned toroidal rail with diagonal flutes. The valleys and crowns share one surface.
function reededRail(parent: THREE.Group, name: string, r: number, y: number, tube: number, count: number, mat: Material) {
  const pos=[], idx=[], color=[], U=count*8, V=16;
  for (let i=0;i<U;++i) for(let j=0;j<V;++j) {
    const a=TAU*i/U, b=TAU*j/V;
    const wave=.5+.5*Math.cos(count*a+2.20*Math.sin(b)-1.05*Math.cos(b));
    const flute=wave**5, d=tube*(1-.34*flute);
    pos.push((r+d*Math.cos(b))*Math.sin(a),y+d*Math.sin(b)*.91,(r+d*Math.cos(b))*Math.cos(a));
    const c=1-.30*flute;
    color.push(c,c*(1-.018*flute),c*(1-.046*flute));
    const A=i*V+j, B=((i+1)%U)*V+j, C=i*V+(j+1)%V, D=((i+1)%U)*V+(j+1)%V;
    idx.push(A,B,C,C,B,D);
  }
  return mesh(parent,name,surface(pos,idx,color),mat);
}

// Pairs are outer and inner rail positions sampled on the visible projection. Object depth
// comes from a separate nonconstant oval section, except at the two squared ferrule seats.
const GRIP = [
  [1074,718,1100,796,.94], [1089,679,1130,784,1], [1129,638,1148,760,1.07],
  [1175,613,1158,723,1.1], [1214,593,1177,694,1.06], [1230,567,1187,687,1],
  [1228,533,1201,685,.90], [1240,535,1215,684,.89], [1256,557,1227,688,.94],
  [1255,596,1241,694,1.02], [1292,617,1258,706,1.13], [1327,651,1272,726,1.17],
  [1354,694,1286,756,1.18], [1369,740,1293,788,1.15], [1371,791,1289,829,1.11],
  [1362,850,1277,875,1.05], [1342,909,1251,920,1.00], [1308,968,1215,958,.94],
  [1265,1017,1168,992,.87], [1213,1058,1126,1019,.81], [1155,1089,1097,1036,.78],
  [1100,1108,1089,1039,.76],
];
const fromPicture = (x: number, y: number) => vector((x-774)/242,(1130-y)/230,.035);
function makeGrip(parent: THREE.Group, depth: number, mat: Material) {
  const outer = new THREE.CatmullRomCurve3(GRIP.map(([x,y])=>fromPicture(x,y)));
  const inner = new THREE.CatmullRomCurve3(GRIP.map(([, ,x,y])=>fromPicture(x,y)));
  const T=(GRIP.length-1)*6, V=40, pos=[], color=[], idx=[];
  for(let j=0;j<=T;++j) {
    const t=j/T, f=t*(GRIP.length-1), k=Math.min(Math.floor(f),GRIP.length-2);
    const thickness=THREE.MathUtils.lerp(GRIP[k][4],GRIP[k+1][4],f-k)*depth;
    const a=outer.getPoint(t), b=inner.getPoint(t);
    for(let i=0;i<V;++i) {
      const theta=TAU*i/V, c=Math.cos(theta), s=Math.sin(theta), u=(1+c)*.5;
      const y=THREE.MathUtils.lerp(b.y,a.y,u);
      // Only the actual extension above the crown narrows in depth into the scroll.
      const taper=THREE.MathUtils.smoothstep(y,2.25,2.59);
      const z=thickness*s*(1-.67*taper);
      pos.push(THREE.MathUtils.lerp(b.x,a.x,u),y,a.z+z);
      const grain=.96+.025*Math.sin(j*.21+i*.72)*Math.sin(i*1.83+j*2.13);
      color.push(grain,grain,grain);
      if(j<T) {
        const A=j*V+i,B=j*V+(i+1)%V,C=(j+1)*V+i,D=(j+1)*V+(i+1)%V;
        idx.push(A,B,C,B,D,C);
      }
    }
  }
  for(let i=1;i<V-1;i++) idx.push(0,i+1,i,T*V,T*V+i,T*V+i+1);
  return mesh(parent,'Scrolled grip • oval sections',surface(pos,idx,color),mat);
}

function ferrule(parent: THREE.Group, seat: 'Upper' | 'Lower', start: THREE.Vector3, end: THREE.Vector3, r: number, mat: Material, band: Material, gap: Material) {
  const L=start.distanceTo(end);
  const g=group(parent,`${seat} ferrule assembly`,start);
  g.quaternion.setFromUnitVectors(Y,end.clone().sub(start).normalize());
  // The inspector selects by name; the two mounts must not alias one another.
  const metal = lathe(g,`${seat} flared metal shoe`,[[0,-.028],[r*.88,-.028],[r,-.006],[r*1.01,.018],
    [r*.87,.038],[r*.84,L*.37],[r*.78,L*.79],[r*.82,L*.86],[r*.82,L*.93],[r*.78,L],
    [r*.68,L],[r*.68,L*.78],[0,L*.77]],mat,72);
  metal.scale.z=.82;
  const bead=lathe(g,`${seat} rolled ferrule rim`,[[r*.795,L-.038],[r*.835,L-.032],[r*.843,L-.020],[r*.828,L-.010],[r*.789,L-.008],[r*.795,L-.038]],band,72);
  bead.scale.z=.82;
  const pin=new THREE.Vector3(r*.39,L*.70,r*.69);
  ellipse(g,`${seat} recessed pin seat`,pin,vector(0,0,1),[.036,.012,.036],gap);
  ellipse(g,`${seat} domed pin`,pin.clone().add(vector(0,0,.009)),vector(0,0,1),[.025,.015,.025],band);
}

// Rows of small surfaced leaves rise off a separate turned finial core. The undersides
// intersect the core by design so no scale becomes a loose veneer in the orbit views.
function finialScales(parent: THREE.Group, mat: Material) {
  const rows=[[2.845,.103,9,.106],[2.897,.112,10,.105],[2.949,.108,10,.102],
    [3.003,.095,9,.096],[3.052,.079,8,.087],[3.099,.060,7,.078],[3.139,.042,6,.068]];
  const pos=[], ind=[], colors=[], U=9,V=9;
  for(let row=0;row<rows.length;++row) {
    const [y,r,count,l] = rows[row];
    for(let q=0;q<count;++q) {
      const a=TAU*(q+(row%2)*.48)/count;
      const base=pos.length/3;
      for(let j=0;j<V;++j) for(let k=0;k<U;++k) {
        const v=j/(V-1), u=k/(U-1)*2-1;
        const span=.07+.93*Math.sin(Math.PI*v)**.76;
        const ang=a+u*span*(Math.PI/count)*.99;
        const slope=(v-.36)*(.012+row*.0018);
        const swell=Math.sin(Math.PI*v)**.77*(1-u*u)**.73;
        const rim=.007*Math.sin(Math.PI*v)**.55*Math.exp(-((Math.abs(u)-.83)**2)*78);
        const R=r-slope-.012+(.024+(row%2)*.003)*swell+rim;
        pos.push(R*Math.sin(ang),y+l*(v-.28)+.015*u*u*span,R*Math.cos(ang));
        const c=.78+.21*swell+.06*Math.abs(u);
        colors.push(c,c,c*.99);
        if(j<V-1&&k<U-1) {
          const A=base+j*U+k; ind.push(A,A+1,A+U,A+U,A+1,A+U+1);
        }
      }
    }
  }
  return mesh(parent,'Staggered acanthus leaf relief',surface(pos,ind,colors),mat);
}

export function createSilverTeapotModel({ handleDepth = DEFAULTS.handleDepth, reedCount = DEFAULTS.reedCount }: {
  handleDepth?: number;
  reedCount?: number;
} = {}): THREE.Group {
  const root = new THREE.Group();
  root.name = 'Silver Teapot by hoainho';
  const metal = (name: string, color: number, metalness: number, roughness: number,
    extra?: THREE.MeshPhysicalMaterialParameters) =>
    new THREE.MeshPhysicalMaterial({ name, color, metalness, roughness, ...extra });
  const body=metal('Satin polished silver',0xf0efec,.98,.38,makeEngraving());
  const silver=metal('Turned silver',0xefeeea,.99,.19);
  const bright=metal('Mirror-beveled silver',0xf7f6f3,.99,.130);
  const band=metal('Reeded silver',0xf3f2ee,.99,.178,{vertexColors:true});
  const seam=metal('Oxidized silver in seams',0x736e62,.92,.30);
  const cavity=metal('Unpolished inner metal',0xa59f91,.99,.37);
  const grip=metal('Charcoal grip',0x222221,0,.44,{vertexColors:true,clearcoat:.16,clearcoatRoughness:.38});

  const vessel=group(root,'Vessel');
  lathe(vessel,'Turned shell with recessed underside',[[0,.042],[.808,.042],[.864,.045],[.910,.057],
    [.946,.081],[.956,.118],[.957,.18],[.951,.30],[.944,.44],[.937,.61],[.932,.79],
    [.928,.96],[.924,1.13],[.919,1.29],[.914,1.43],[.912,1.56],[.916,1.641],
    [.928,1.690],[.947,1.721],[.948,1.740],[.909,1.745],[.880,1.651],[.876,1.59],
    [.880,1.44],[.886,1.20],[.893,.97],[.897,.76],[.904,.55],[.911,.35],[.918,.18],
    [.908,.133],[.85,.101],[0,.10]],body,144,true);
  lathe(vessel,'Foot rolled fillet',[[.872,.043],[.902,.025],[.937,.014],[.971,.023],[.983,.046],
    [.976,.075],[.959,.092],[.937,.082],[.926,.052],[.872,.043]],silver);
  reededRail(vessel,'Foot • diagonal gadroon border',.946,.051,.043,reedCount,band);
  lathe(vessel,'Foot upper hairline',[[.953,.084],[.967,.085],[.969,.090],[.962,.096],[.953,.095],[.953,.084]],seam);

  const shoulder=group(vessel,'Raised shoulder and collar');
  lathe(shoulder,'Compound spun shoulder',[[.902,1.702],[.952,1.696],[.988,1.704],[1.010,1.720],[1.013,1.743],
    [1.005,1.766],[.987,1.789],[.950,1.815],[.894,1.840],[.827,1.856],[.777,1.872],
    [.741,1.895],[.712,1.922],[.675,1.967],[.649,2.009],[.645,2.061],[.651,2.098],
    [.667,2.114],[.663,2.135],[.631,2.137],[.603,2.111],[.602,2.039],[.612,1.975],
    [.649,1.915],[.724,1.851],[.797,1.827],[.884,1.793],[.911,1.765],[.902,1.702]],silver,144);
  reededRail(shoulder,'Shoulder • diagonal gadroon border',.988,1.724,.037,reedCount,band);
  lathe(shoulder,'Collar seating shadow',[[.652,2.105],[.673,2.111],[.680,2.119],[.669,2.131],[.642,2.128],[.652,2.105]],seam);

  const hingePivot=vector(.929,2.254,.005);
  const lid=group(root,'Hinged lid',hingePivot);
  const lidParts=group(lid,'Lid datum',hingePivot.clone().negate());
  lathe(lidParts,'Spun domed lid',[[0,2.222],[.486,2.221],[.618,2.211],[.689,2.147],[.743,2.117],
    [.758,2.134],[.773,2.150],[.773,2.168],[.758,2.184],[.727,2.197],[.680,2.209],
    [.647,2.227],[.627,2.258],[.618,2.287],[.598,2.322],[.561,2.362],[.514,2.397],
    [.455,2.429],[.386,2.457],[.304,2.479],[.215,2.495],[.141,2.503],[.084,2.507],[0,2.508]],bright,144);
  reededRail(lidParts,'Lid • diagonal gadroon border',.744,2.145,.034,Math.round(reedCount*.80),band);
  lathe(lidParts,'Lid bead above reeds',[[.733,2.161],[.751,2.165],[.768,2.170],[.777,2.180],
    [.769,2.187],[.748,2.187],[.733,2.178],[.733,2.161]],silver);
  const finial=group(lidParts,'Turned baluster and acanthus finial');
  lathe(finial,'Finial turned core',[[0,2.492],[.074,2.492],[.105,2.499],[.121,2.512],[.123,2.526],
    [.115,2.541],[.095,2.548],[.098,2.565],[.106,2.573],[.104,2.587],[.087,2.600],
    [.077,2.621],[.067,2.639],[.057,2.662],[.057,2.684],[.071,2.702],[.085,2.728],
    [.090,2.755],[.098,2.784],[.105,2.817],[.105,2.850],[.110,2.879],[.109,2.922],
    [.103,2.967],[.087,3.020],[.071,3.069],[.053,3.115],[.035,3.158],[.029,3.195],
    [.030,3.205],[.040,3.216],[.042,3.231],[.040,3.250],[.030,3.267],[.019,3.275],[0,3.279]],bright,88);
  finialScales(finial,band);

  const hinge=group(root,'Lid hinge and strap');
  directedLathe(hinge,'Tapering stationary hinge strap',vector(.915,1.775,.074),vector(.933,2.244,.025),
    [[0,.00],[.037,.00],[.049,.027],[.047,.059],[.032,.093],[.023,.232],[.027,.355],[.044,.429],[.053,.462],[0,.462]],silver,40).scale.z=.68;
  directedLathe(lidParts,'Upper lid hinge leaf',vector(.711,2.189,.018),hingePivot,
    [[0,0],[.044,0],[.047,.028],[.032,.079],[.031,.128],[.044,.171],[.058,.207],[.052,.239],[0,.239]],bright,48).scale.z=.76;
  directedLathe(hinge,'Rolled hinge barrel',vector(.933,2.248,-.16),vector(.933,2.248,.15),
    [[0,0],[.058,0],[.071,.015],[.073,.034],[.071,.248],[.072,.269],[.062,.290],[.049,.297],[.047,.291],[0,.288]],silver,48);
  ellipse(hinge,'Front hinge pin',vector(.933,2.248,.133),vector(0,0,1),[.046,.019,.046],bright);
  ellipse(hinge,'Hinge lower leaf rivet',vector(.919,1.816,.113),vector(0,0,1),[.025,.013,.025],bright);

  const spout=group(root,'Hollow tapered spout');
  const sp0=vector(-.839,.701,-.03), sp1=vector(-2.231,2.296,0);
  const L=sp0.distanceTo(sp1);
  const outerProfile: Profile=[[.143,0],[.158,.073],[.156,.191],[.150,.414],[.141,.680],[.130,.958],[.120,1.242],
    [.111,1.548],[.105,1.811],[.102,L-.055],[.105,L-.019],[.102,L-.006],[.096,L],[.087,L]];
  const innerProfile: Profile=[[.083,L-.008],[.082,L-.044],[.085,L-.224],[.088,L-.500],[.095,L-.935],
    [.115,.528],[.128,.192],[.127,0],[.143,0]];
  const segments=96;
  const sp=directedLathe(spout,'Spout taper, lip and returning bore',sp0,sp1,
    outerProfile.concat(innerProfile),bright,segments);
  // Lathe places one profile's indices at each azimuth. Gather each material's
  // quads contiguously so the spout draws twice instead of twice per azimuth.
  const gi = sp.geometry;
  const src = gi.getIndex()!.array;
  const reordered = new Uint16Array(src.length);
  const outerCount=(outerProfile.length-1)*6, innerCount=innerProfile.length*6;
  const stride=outerCount+innerCount, outerTotal=outerCount*segments;
  for(let i=0;i<segments;++i) {
    const at=i*stride;
    reordered.set(src.subarray(at,at+outerCount),i*outerCount);
    reordered.set(src.subarray(at+outerCount,at+stride),outerTotal+i*innerCount);
  }
  gi.setIndex(new THREE.BufferAttribute(reordered,1));
  gi.addGroup(0,outerTotal,0); gi.addGroup(outerTotal,innerCount*segments,1);
  sp.material=[bright,cavity];

  const hand=group(root,'Handle and mounts');
  const upA=vector(.898,1.51,.035), upB=vector(1.309,1.647,.040);
  const loA=vector(.895,.205,.041), loB=vector(1.355,.242,.040);
  ferrule(hand,'Upper',upA,upB,.160,silver,bright,seam);
  ferrule(hand,'Lower',loA,loB,.145,silver,bright,seam);
  makeGrip(hand,handleDepth,grip);
  ellipse(hand,'Handle upper locating pin',vector(1.349,1.619,.134),vector(0,0,1),[.014,.011,.014],bright);
  ellipse(hand,'Handle lower locating pin',vector(1.410,.210,.119),vector(0,0,1),[.014,.011,.014],bright);
  return root;
}

// Site-only binding: the portable factory never navigates or adds UI on its own.
export function mountSilverTeapotReset(base: string, viewer: Viewer): () => void {
  if (viewer.surface !== 'viewer' || isCaptureRun()) return () => {};
  const route = currentRoute(base);
  const canvas = viewer.renderer.domElement;
  const back = canvas.closest('#demo-canvas-mount')?.parentElement?.querySelector('.demo-page > .back-link');
  if (!back || route.name !== 'demo' || route.id !== 'silver-teapot') return () => {};

  const reset = document.createElement('a');
  reset.className = 'back-link';
  reset.href = demoPath(route.id, base);
  reset.textContent = 'Reset study';
  const placeReset = () => {
    reset.style.marginInlineStart = `calc(${back.getBoundingClientRect().width}px + .5rem)`;
  };
  placeReset();
  back.after(reset);
  const backSize = new ResizeObserver(placeReset);
  backSize.observe(back);

  canvas.tabIndex = 0;
  canvas.setAttribute('aria-label', 'Silver Teapot 3D view. Use arrow keys to orbit and plus or minus to zoom.');
  const offset = new THREE.Vector3();
  const spherical = new THREE.Spherical();
  const onKey = (event: KeyboardEvent): void => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const { camera, controls } = viewer;
    spherical.setFromVector3(offset.copy(camera.position).sub(controls.target));
    switch (event.key) {
      case 'ArrowLeft': spherical.theta -= Math.PI / 15; break;
      case 'ArrowRight': spherical.theta += Math.PI / 15; break;
      case 'ArrowUp': spherical.phi -= Math.PI / 15; break;
      case 'ArrowDown': spherical.phi += Math.PI / 15; break;
      case '+':
      case '=': spherical.radius *= .85; break;
      case '-': spherical.radius /= .85; break;
      default: return;
    }
    event.preventDefault();
    spherical.phi = THREE.MathUtils.clamp(spherical.phi, controls.minPolarAngle, controls.maxPolarAngle);
    spherical.radius = THREE.MathUtils.clamp(spherical.radius, controls.minDistance, controls.maxDistance);
    camera.position.copy(offset.setFromSpherical(spherical.makeSafe()).add(controls.target));
    controls.update();
  };
  canvas.addEventListener('keydown', onKey);
  return () => {
    backSize.disconnect();
    reset.remove();
    canvas.removeEventListener('keydown', onKey);
    canvas.removeAttribute('tabindex');
    canvas.removeAttribute('aria-label');
  };
}
