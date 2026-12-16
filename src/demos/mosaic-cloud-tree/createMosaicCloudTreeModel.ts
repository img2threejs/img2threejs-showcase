import * as T from 'three';

// Dimensions are in scene units, not metres. X/Y follow the isolated plate;
// Z and the rear crown are an interpretation, not a measured scan.
type Point = [number, number, number];
type Section = [...Point, number];
type Pad = [...Point, number, number, number, number, number];
type Shape = { vessel: [number, number][]; trunk: Section[]; pads: Pad[]; seed: number };

export const DESIGN: Shape = {
  seed: 5829,
  // Y and circumradius. Continue over the rim, then back down the inner face.
  vessel: [[0,.73],[.025,.79],[.066,.81],[.106,.8],[.15,.76],[.22,.68],
    [.265,.645],[.318,.645],[.345,.684],[.38,.714],[.409,.713],[.433,.68],
    [.451,.67],[.48,.69],[.517,.719],[1.285,1.006],[1.315,1.018],[1.325,1.06],
    [1.36,1.092],[1.419,1.099],[1.44,1.083],[1.455,1.045],[1.455,.99],
    [1.437,.972],[1.35,.943],[1.28,.914]],
  // The cut-back leader grows right above the lowest lateral, then doubles back.
  trunk: [[-.012,1.32,0,.257],[.014,1.52,.01,.21],[.041,1.765,-.04,.154],
    [.061,2.012,-.055,.134],[.021,2.254,-.026,.125],[.035,2.417,-.006,.144],
    [.009,2.584,.014,.102],[.061,2.769,.035,.099],[.096,2.937,.012,.109],
    [.065,3.182,-.025,.084],[.128,3.347,-.046,.074],[.092,3.556,-.035,.071],
    [.061,3.74,-.061,.062],[.027,3.94,-.025,.052],[-.018,4.13,.002,.046],
    [-.027,4.337,.02,.047],[.005,4.53,-.021,.039],[.025,4.758,.012,.032],
    [-.018,4.941,.024,.019],[-.041,5.124,-.01,.006]],
  // Centre, spread, height at the trunk, rise towards the right.
  pads: [
    [-.226,2.162,.684,.635,.126,.345,1.804,-.019],
    [1.026,2.344,-.111,.649,.084,.368,1.919,.066],
    [-1.038,2.559,.065,.572,.131,.372,2.114,-.045],
    [.702,2.715,-.288,.473,.068,.297,2.402,.061],
    [-.474,2.977,.427,.412,.071,.265,2.564,-.03],
    [.857,3.085,-.127,.493,.079,.293,2.787,.018],
    [-.625,3.296,.031,.489,.106,.304,2.833,.027],
    [.545,3.429,.34,.377,.073,.23,3.232,-.037],
    [.284,3.568,-.508,.375,.079,.226,3.297,.034],
    [-.441,3.722,.243,.399,.091,.275,3.454,.054],
    [.648,3.872,-.24,.389,.088,.243,3.573,.027],
    [-.573,3.993,-.279,.255,.079,.22,3.698,.025],
    [-.043,4.117,.405,.332,.105,.281,3.807,.051],
    [.574,4.326,.076,.339,.142,.36,3.852,.054],
    [-.327,4.581,.042,.395,.166,.334,4.204,-.038],
    [-.052,5.013,-.022,.451,.316,.416,4.553,.025],
  ],
};

const TAU = Math.PI * 2;
const { sin, cos, floor, abs, sqrt, max, min, pow, exp } = Math;
const vec = (x=0,y=0,z=0) => new T.Vector3(x,y,z);
const point = ([x,y,z]: number[]) => vec(x,y,z);
const mix = (a:number,b:number,t:number) => a + (b-a)*t;
const unit = (v:number) => max(0,min(1,v));
const clampTint = (c:T.Color) => c.setRGB(unit(c.r),unit(c.g),unit(c.b));

function random(seed: number) {
  return () => (seed = (Math.imul(seed,1664525)+1013904223)>>>0) / 4294967296;
}

function hash(x:number,y:number) {
  let n = Math.imul(x,374761393) + Math.imul(y,668265263);
  n = Math.imul(n ^ (n >>> 13),1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function noise(x:number,y:number) {
  const i=floor(x), j=floor(y);
  const u=x-i, v=y-j;
  return mix(mix(hash(i,j),hash(i+1,j),u),mix(hash(i,j+1),hash(i+1,j+1),u),v);
}

// All surfaces are regenerated locally. Build a tangent-space normal map from
// the same height field as the colour so mortar and bark cracks cannot drift.
type Sample = (u:number,v:number,speckle:number) => [number, number, number];
function surface(name:string,w:number,h:number,scale:number,sample:Sample) {
  const albedo = new Uint8Array(w*h*4), normals = new Uint8Array(w*h*4);
  const field = new Float32Array(w*h);
  for (let i=0; i<w*h; i++) {
    const x=i%w, y=floor(i/w);
    const [rgb,value,height]=sample((x+.5)/w,(y+.5)/h,hash(x,y));
    field[i]=height;
    for(let j=0; j<3; j++) albedo[4*i+j]=min(255,max(0,((rgb >>> (16-j*8))&255)*value));
    albedo[4*i+3]=255;
  }
  for (let i=0; i<w*h; i++) {
    const x=i%w, y=floor(i/w);
    const dx=scale*(field[x===0?i:i-1]-field[x===w-1?i:i+1]);
    const dy=scale*(field[y===0?i:i-w]-field[y===h-1?i:i+w]);
    const f=127/sqrt(1+dx*dx+dy*dy);
    normals.set([128+dx*f,128+dy*f,128+f,255],4*i);
  }
  function map(bytes:typeof albedo,label:string) {
    const tex=new T.DataTexture(bytes,w,h);
    tex.name=name+' '+label;
    tex.wrapS=tex.wrapT=T.RepeatWrapping;
    tex.magFilter=T.LinearFilter;
    tex.minFilter=T.LinearMipmapLinearFilter;
    tex.generateMipmaps=true;
    tex.anisotropy=4;
    tex.needsUpdate=true;
    return tex;
  }
  const colour=map(albedo,'pigment');
  colour.colorSpace=T.SRGBColorSpace;
  return {map:colour,normalMap:map(normals,'relief')};
}

// Six-point inlay and white porcelain petals. The negative space between
// tesserae is mortar, distinct from the hairline around each coloured band.
function inlay(x:number,y:number) {
  const r=Math.hypot(x,y), a=Math.atan2(x,y);
  const flower=abs(sin(4*a+.34));
  const star=.287/cos(Math.PI/3-abs(((a+TAU*2+Math.PI/6)%(Math.PI/3))-Math.PI/6));
  const edge=min(.635-abs(x),.5-abs(y));
  const frame=.536+.045*cos(6*a);
  if(edge<.021 || abs(r-frame)<.009) return 0x5c5047;
  if(r<.046) return 0xad804b;
  if(r<.069 || r<.195-.065*pow(flower,8)) return 0xe4dbca;
  if(r<.213) return 0x26324c;
  if(r<star*.86) {
    if(abs(r-.327)<.018 && abs(sin(3*a))<.16) return 0xeed4a8;
    return 0xbc7845;
  }
  if(r<star*.86+.012) return 0x623f32;
  if(r<frame) return 0x496590;
  const corner=Math.hypot(abs(x)-.551,abs(y)-.425);
  if(corner<.039) return 0x932d24;
  if(abs(corner-.124)<.011 || abs(corner-.225)<.01) return 0x685c58;
  return 0xc4b8a6;
}

function ceramic(panel:boolean) {
  const maps=surface(panel?'Cobalt and ochre':'Ivory chips',panel?640:384,panel?512:384,1.38,
    (u,v,s)=>{
      const sx=u*(panel?31:24), sy=v*24;
      const a=sx+.09*sin(2*sy)+.24*sin(.72*sy+.2*sx);
      const b=sy+.08*sin(3*sx)+.21*sin(.63*sx+.1*sy);
      const tile=hash(floor(a),floor(b)), patina=noise(8*u,8*v);
      const gap=min(.5-abs(a-floor(a)-.5),.5-abs(b-floor(b)-.5));
      const bevel=unit((gap-.017-.042*tile-.04*s)*11);
      const x=(u-.5)*1.27+.009*sin(54*v), y=v-.51+.004*sin(87*u);
      const rgb=panel?inlay(x,y):tile>.98?0x984e44:tile<.035?0x526a89:0xcfc6b8;
      const stain=.76+.26*patina+.18*s-.23*pow(1-v,8);
      const gain=panel && Math.hypot(x,y)<.439 ? .9+.11*tile+.12*bevel : .57+.29*tile+.34*bevel;
      return [bevel<.06?0x766b60:rgb,gain*stain,.36*bevel+.13*tile+.065*s];
    });
  return new T.MeshStandardMaterial({name:panel?'Inlaid glazed stoneware':'Aged porcelain',
    ...maps,roughness:panel?.59:.71,side:T.DoubleSide});
}

function barkMaterial() {
  const maps=surface('Furrowed hardwood',512,512,2.5,(u,v,s)=>{
    const warp=u+.05*noise(u*12,v*4)+.013*noise(u*32,v*14);
    const ridges=noise(warp*41,v*7), fine=noise(warp*158,v*53);
    const shear=noise(u*25+9,v*35);
    const split=unit((ridges-(.24+.13*shear))*3.6);
    const blotch=noise(u*11,v*6)*.47+.34*noise(u*27,v*25)+.19*fine;
    const lichen=blotch>.647 && v<.66;
    const pigment=lichen?0x5e6244:blotch>.495?0x4c4836:0x403d31;
    return [pigment,(.40+.70*split)*(.39+.48*fine+.26*s)*(.54+.91*blotch),
      .43*split+.24*fine+.13*s+.14*shear];
  });
  return new T.MeshStandardMaterial({name:'Fluted bark and lichen',...maps,
    roughness:.98,vertexColors:true,side:T.DoubleSide});
}

// Blade families sampled from the visible envelope in the source. No species
// identification and no texture pixels from the reference are assumed.
const LAMINAE = [
  { name:'Young lanceolate', width:.36, apex:.47, camber:.135, keel:.065, droop:.12, twist:.118, skew:.045 },
  { name:'Mature elliptical', width:.388, apex:.44, camber:.098, keel:.059, droop:.2, twist:-.092, skew:-.07 },
  { name:'Thin shade blade', width:.42, apex:.46, camber:.096, keel:.056, droop:.26, twist:.145, skew:.086 },
] as const;
const LEAF_ATLAS = { width:768, height:576, cell:192 };

function laminaMaterial() {
  // Atlas: three blade types × adaxial/abaxial. The underside is intentionally
  // matte and grey-olive. Secondary veins arc towards the margin and fade;
  // they are pigment/relief, not a green line painted on top of the leaf.
  const { width:w,height:h,cell:c }=LEAF_ATLAS;
  const wax=new Uint8Array(w*h*4);
  const pigmentTop=[0x99ab57,0x6e893f,0x4f6d3e];
  const pigmentBack=[0xa0ac6e,0x909b66,0x7f9066];
  const maps=surface('Lamina atlas',w,h,.74,(u,v,s)=>{
    const X=u*w,Y=v*h, type=min(2,floor(X/c)), underside=Y>=c;
    const sU=(X%c)/c,sV=(Y%c)/c;
    const x=(sU-.5)*2, e=abs(x), z=sV;
    const asymmetry=x<0?.966:1.035;
    const fine=noise(sU*37+type*5,sV*51);
    const growth=noise(sU*8+3.12*type,sV*13);
    const cells=noise(sU*126,sV*126);
    const midrib=exp(-e*e/(.00068*pow(1.14-.85*z,2)))*Math.pow(1-z,.65);
    const R=z-(.435*e-.195*e*e)*asymmetry+.018*sin(e*3.6+z*4.1);
    const number=5+type;
    const stripe=R*number;
    const d=abs(stripe-Math.round(stripe));
    const secondary=exp(-d*d/.00145)*pow(1-e,.42)*sin(Math.PI*z)*mix(.52,1,growth);
    const smallStripe=(R+.091*sin(x*4.7)+z*.204)*(2*number)+.44;
    const smallDist=abs(smallStripe-Math.round(smallStripe));
    const reticulum=exp(-smallDist*smallDist/.0038)*exp(-d*d/.087)*unit(.2+2*(growth-.35))*sin(Math.PI*z);
    const dead=type===2?unit((noise(sU*31+11,sV*39)-.76)*9)*pow(e,7):0;
    const waxPatch=.31+.20*(underside?1:0)+.13*growth+.055*cells-.07*secondary+.067*midrib;
    const i=(floor(X)+floor(Y)*w)*4;
    wax.set([255,255*unit(waxPatch),0,255],i);
    const back=underside?1:0;
    const base=(underside?pigmentBack:pigmentTop)[type];
    const widthFade=1-.13*pow(e,.9+type*.12), vertical=.87+.136*sin(z*2.3+.27*type);
    const value=widthFade*vertical*(.75+.25*growth+.088*fine+.056*cells+.032*s)+
      (.164+.071*back)*midrib+(.082+.023*back)*secondary+.017*reticulum;
    return [dead>.52?0x6b6039:base,value,
      .42*midrib+.112*secondary+.019*reticulum+.049*fine+.036*cells+.006*s];
  });
  const roughnessMap=new T.DataTexture(wax,w,h);
  roughnessMap.name='Lamina wax gradient';
  roughnessMap.magFilter=T.LinearFilter; roughnessMap.minFilter=T.LinearMipmapLinearFilter;
  roughnessMap.generateMipmaps=true; roughnessMap.needsUpdate=true;
  return new T.MeshStandardMaterial({ name:'Cuticle and underside',...maps,roughnessMap,roughness:1,
    metalness:0,side:T.FrontSide,vertexColors:false });
}

class Batch {
  positions:number[]=[];
  uv:number[]=[];
  indices:number[]=[];
  tints:number[]=[];
  add(p:T.Vector3,u:number,v:number,shade=1) {
    this.positions.push(p.x,p.y,p.z);
    this.uv.push(u,v);
    const tint=unit(shade);
    this.tints.push(tint,tint,tint);
  }
  quad(a:number,b:number,c:number,d:number) {
    this.indices.push(a,b,c,a,c,d);
  }
  geometry() {
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(this.positions,3));
    g.setAttribute('uv',new T.Float32BufferAttribute(this.uv,2));
    g.setAttribute('color',new T.Float32BufferAttribute(this.tints,3));
    g.setIndex(this.indices);
    g.computeVertexNormals();
    return g;
  }
}

function attach(parent:T.Group,name:string,b:Batch,m:T.Material) {
  const mesh=new T.Mesh(b.geometry(),m);
  mesh.name=name;
  mesh.castShadow=mesh.receiveShadow=true;
  parent.add(mesh);
  return mesh;
}

function buildPot(root:T.Group,design:Shape) {
  const stone=new T.Group();
  stone.name='Six-sided jardinière';
  root.add(stone);
  const randomStone=random(3465);
  const shell=new Batch(), panel=new Batch(), foot=new Batch();
  const corner=(side:number,r:number,y:number)=>{
    const a=TAU*(side/6-.055);
    return vec(r*sin(a),y,r*cos(a));
  };
  for(let f=0; f<6; f++) {
    let distance=0;
    for(let j=0; j<design.vessel.length-1; j++) {
      const [y,r]=design.vessel[j], [h,s]=design.vessel[j+1];
      const isPanel=y===.517;
      const batch=isPanel?panel:h<.11?foot:shell;
      const base=batch.positions.length/3;
      const v0=isPanel?0:distance;
      distance+=Math.hypot(h-y,s-r);
      const v1=isPanel?1:distance;
      batch.add(corner(f,r,y),0,v0);
      batch.add(corner(f+1,r,y),1,v0);
      batch.add(corner(f+1,s,h),1,v1);
      batch.add(corner(f,s,h),0,v1);
      batch.quad(base,base+1,base+2,base+3);
    }
  }
  attach(stone,'Cobalt rosettes',panel,ceramic(true));
  const ivory=ceramic(false);
  attach(stone,'Stepped pedestal and lip',shell,ivory);
  const trim=ivory.clone();
  trim.name='Blue porcelain foot';
  trim.color.setHex(0x547bb7);
  attach(stone,'Cobalt footing',foot,trim);
  const sole=new T.Mesh(new T.CircleGeometry(.73,6),ivory);
  sole.rotation.set(Math.PI/2,.0,.055*TAU+Math.PI/2);
  sole.name='Unglazed sole';
  stone.add(sole);

  // A low crown and grit continue all the way under the trunk collar.
  const ground=new Batch();
  const sideCount=42, rings=41;
  const position=(u:number,t:number) => {
    const face=floor(u);
    const p=corner(face,.96*t,0).lerp(corner(face+1,.96*t,0),u-face);
    p.y=1.39+.084*(1-t*t)+.02*(noise(p.x*22,p.z*22)-.5);
    return p;
  };
  for(let j=0; j<=rings; j++) {
    for(let i=0; i<=6*sideCount; i++) {
      const t=max(j,.01)/rings;
      const p=position(i/sideCount,t);
      const base=ground.positions.length/3;
      ground.add(p,p.x,p.z, (.31+.69*unit((t-.14)*2.7))*(.54+randomStone()*.78));
      if(i && j) ground.quad(base-6*sideCount-2,base-1,base,base-6*sideCount-1);
    }
  }
  const soilMap=surface('Crumbled soil',256,256,2,(x,y,f)=>[0x41362e,.48+.27*noise(x*39,y*41)+f*.61,f*.47]);
  attach(stone,'Earth',ground,new T.MeshStandardMaterial({
    ...soilMap,roughness:1,side:T.DoubleSide,vertexColors:true,name:'Dark loam',
  }));
  const gravel=new T.InstancedMesh(new T.DodecahedronGeometry(1),
    new T.MeshStandardMaterial({roughness:.97,name:'Grit and mulch'}),1540);
  gravel.name='Grit and seed husks';
  const o=new T.Object3D(), colour=new T.Color();
  for(let i=0; i<gravel.count; i++) {
    const husk=i%11===0, r=.003+.026*pow(randomStone(),3);
    const p=position(randomStone()*6,sqrt(randomStone())*.978);
    o.position.copy(p); o.position.y+=.002;
    o.rotation.set(randomStone()*.44,randomStone()*TAU,randomStone()*.42);
    o.scale.set(husk?.023:r,r*.42,husk?.005:r*.74);
    o.updateMatrix();
    gravel.setMatrixAt(i,o.matrix);
    colour.setHex(husk?0xb99b58:i%7===0?0x957350:0x4d4033);
    gravel.setColorAt(i,clampTint(colour.multiplyScalar(.37+randomStone()*.9)));
  }
  gravel.castShadow=gravel.receiveShadow=true;
  stone.add(gravel);
}

// A parallel-transport frame avoids abrupt UV turns as a knotted limb changes direction.
function sweep(batch:Batch,path:T.Vector3[],r0:number,r1:number,sides:number,seed:number) {
  let side=abs(path[1].y-path[0].y)>.02?vec(1,0,0):vec(0,1,0);
  let distance=0;
  const phase=seed*TAU;
  for(let j=0; j<path.length; j++) {
    const p=path[j], prev=path[max(j-1,0)], next=path[min(j+1,path.length-1)];
    distance+=p.distanceTo(prev);
    const t=j/(path.length-1);
    const tangent=next.clone().sub(prev).normalize();
    if(abs(tangent.dot(side))>.98) side=vec(0,0,1);
    const up=vec().crossVectors(tangent,side).normalize();
    side=vec().crossVectors(up,tangent);
    const radius=mix(r0,r1,t)*(1+.07*sin(j*1.43+phase));
    for(let k=0; k<=sides; k++) {
      const u=k/sides, a=TAU*u;
      const blade=sin(7*a+phase+distance*4)*(.041+.023*sin(distance*17+phase))+sin(3*a+phase)*.037;
      const ridge=sides>10?.036*sin(21*a+phase+distance*17)*(.72+.28*sin(distance*23)):0;
      const r=radius*(1+blade+ridge);
      const q=p.clone().addScaledVector(side,r*cos(a)).addScaledVector(up,r*sin(a));
      const i=batch.positions.length/3;
      batch.add(q,u,distance/.71+seed,.72+blade+ridge+sin(a*11+phase)*.13);
      if(j && k) batch.quad(i-sides-2,i-sides-1,i,i-1);
    }
  }
}

function stem(batch:Batch,from:T.Vector3,to:T.Vector3,r0:number,r1:number,
  rand:()=>number,steps=4,sides=5) {
  const path:T.Vector3[]=[];
  const size=from.distanceTo(to);
  const bend=vec((rand()-.5)*.19,(rand()-.59)*.23,(rand()-.5)*.21).multiplyScalar(size);
  for(let i=0; i<=steps; i++) {
    const t=i/steps;
    const p=from.clone().lerp(to,t).addScaledVector(bend,sin(Math.PI*t));
    if(i>0 && i<steps) p.addScaledVector(vec(rand()-.5,rand()-.5,rand()-.5),(steps>4?.042:.036)*size);
    path.push(p);
  }
  sweep(batch,path,r0,r1,sides,rand());
  return path;
}

function buildLeader(tree:T.Group,design:Shape,bark:T.Material) {
  const b=new Batch(), rand=random(design.seed);
  const curve=new T.CatmullRomCurve3(design.trunk.map(point));
  const trunkAt=(height:number)=>{
    let lo=0,hi=1;
    for(let j=0;j<16;j++) {
      const mid=(hi+lo)*.5;
      if(curve.getPoint(mid).y<height) lo=mid; else hi=mid;
    }
    return curve.getPoint((hi+lo)*.5);
  };
  // Use continuous rings at the swelling of the roots, knots and sawn stubs.
  const steps=167, sides=72;
  for(let j=0; j<=steps; j++) {
    const t=j/steps, k=t*(design.trunk.length-1), s=min(floor(k),design.trunk.length-2);
    const c=curve.getPoint(t);
    const r=mix(design.trunk[s][3],design.trunk[s+1][3],k-s);
    for(let n=0;n<=sides;n++) {
      const a=TAU*n/sides, twist=a+.12*sin(5*c.y+a)+.06*c.y+.066*noise(n/sides*13,c.y*8);
      const breaks=.44+.56*noise(n/sides*23,c.y*31);
      const furrow=breaks*(.066*sin(7*twist)+.041*sin(15*twist+1)+.032*sin(28*twist));
      const flare=.25*pow(1-t,19)*sin(5*a);
      const rr=r*(1+furrow+flare+.085*sin(3*twist+c.y)+.034*sin(32*c.y+6*a));
      const i=b.positions.length/3;
      b.add(vec(c.x+rr*sin(a),c.y,c.z+rr*cos(a)),n/sides,c.y/.84,
        (.75+1.3*furrow)*(.62+.34*unit((c.y-1.44)*4)));
      if(n && j) b.quad(i-sides-2,i-sides-1,i,i-1);
    }
  }
  for(let j=0; j<9; j++) {
    const a=j*2.398, r=.29+.175*rand();
    stem(b,trunkAt(1.6+rand()*.11),vec(sin(a)*r,1.407,cos(a)*r),.093,.011,rand,9,12);
  }
  for(const [h,angle] of [[2.28,-.85],[2.42,-.43],[2.64,.89],[3.16,-1.2],[3.41,.37],[3.74,-.6]]) {
    const p=trunkAt(h);
    const r=h<3?.184:.126;
    const tip=p.clone().add(vec(r*sin(angle),.063,r*cos(angle)));
    stem(b,p,tip,r*.41,r*.195,rand,5,12);
    const cut=new T.Mesh(new T.CircleGeometry(r*.194,12),bark);
    cut.name='Pruning scar '+h;
    const colour=new Float32Array(cut.geometry.getAttribute('position').count*3).fill(.36);
    cut.geometry.setAttribute('color',new T.BufferAttribute(colour,3));
    cut.position.copy(tip);
    cut.quaternion.setFromUnitVectors(vec(0,0,1),tip.clone().sub(p).normalize());
    tree.add(cut);
  }
  attach(tree,'Old leader and root flare',b,bark);
  return trunkAt;
}

// Closed-ish lamina shells with separate lit and underside UVs. A thin
// connect-to-stem petiole follows local Z; the apex droops at maturity.
function blade(type:number,detail:boolean) {
  const profile=LAMINAE[type], b=new Batch();
  const ts=detail?[0,.062,.142,.259,.376,.493,.62,.744,.836,.910,.968,1]:[0,.109,.263,.468,.667,.849,.953,1];
  const widths=detail?[-1,-.64,-.27,0,.25,.58,1]:[-1,-.40,0,.40,1], stride=widths.length;
  const uv=(x:number,t:number,back:number)=>[
    (type*LEAF_ATLAS.cell+2+x*(LEAF_ATLAS.cell-4))/LEAF_ATLAS.width,
    (back*LEAF_ATLAS.cell+2+t*(LEAF_ATLAS.cell-4))/LEAF_ATLAS.height,
  ] as const;
  const keel=(t:number)=>profile.camber*sin(Math.PI*t)-profile.droop*pow(t,5)+.022*sin(TAU*t+.1);
  const petiole=.085+type*.012;
  for(let back=0; back<2; back++) {
    for(let j=0;j<ts.length;j++){
      const t=ts[j], wave=sin(Math.PI*unit(t+.05*(t-t*t)*(1-2*profile.apex)));
      const swell=t>profile.apex?pow(wave,1.11+type*.08):pow(wave,.84+type*.12);
      const span=max(.0006,profile.width*.51*swell);
      for(let k=0;k<stride;k++){
        const q=widths[k];
        const edgeRipple=(.012*sin(47*t+type*.8)+.015*sin(19*t+3*q))*pow(abs(q),3)*swell;
        const x=(q*(span+edgeRipple)*(1+.11*q*sin(3*t+.72*type))+profile.skew*t*t*swell);
        const transverse=profile.keel*(.83*cos(q*1.61)-.55*q*q)*wave;
        const curl=.048*sin(t*7.9+type*.61+q*.64)*q*q*wave;
        const y=keel(t)+transverse+curl+(q===0?.007*wave:0)+profile.twist*q*t*wave-(back?.0031*(.38+.62*wave)*(1-.65*abs(q)):0);
        const z=petiole+(1-petiole)*t+.035*q*q*pow(swell,1.6);
        const i=b.positions.length/3;
        b.add(vec(x,y,z),...uv((q+1)/2,t,back));
        if(j && k) {
          if(back) b.quad(i-stride-1,i-stride,i,i-1);
          else b.quad(i-stride-1,i-1,i,i-stride);
        }
      }
    }
  }
  // Short turned petiole beginning exactly at the sampled parent-shoot node.
  const offset=b.positions.length/3, sides=detail?5:3, stems=detail?4:3;
  for(let j=0;j<stems;j++){
    const t=j/(stems-1);
    for(let k=0;k<sides;k++){
      const a=k*TAU/sides,r=.0101*(1-.49*t);
      b.add(vec(r*cos(a),r*sin(a)+keel(0)*t+.009*sin(Math.PI*t),t*petiole),
        ...uv(.45+.1*cos(a),.04+(k%3)*.023,k>2?1:0));
      if(j){const i=offset+j*sides+k,l=offset+j*sides+(k+1)%sides;
        b.quad(i-sides,l-sides,l,i);}
    }
  }
  const geometry=b.geometry();
  geometry.deleteAttribute('color');
  geometry.computeBoundingSphere();
  return geometry;
}


function along(points:T.Vector3[],t:number) {
  const step=unit(t)*(points.length-1),i=min(floor(step),points.length-2);
  return points[i].clone().lerp(points[i+1],step-i);
}

interface LaminaPlacement { matrix:T.Matrix4; color:T.Color }

interface Joint { node:T.Group; phase:number; flex:number; isSpray:boolean }

function growPad(index:number,pad:Pad,junction:T.Vector3,tree:T.Group,joints:Joint[],
  bark:T.Material,twig:T.Material,leaf:T.Material,geometries:T.BufferGeometry[],rand:()=>number) {
  const [x,y,z,rx,ry,rz,,slope]=pad;
  const centre=vec(x,y,z).sub(junction);
  const limb=new T.Group();
  limb.name='Limb_'+(index+1);
  limb.position.copy(junction);
  tree.add(limb);
  const phase=x*.7+z+.22*rand();
  const flex=.021+.0045*y;
  joints.push({node:limb,phase,flex,isSpray:false});
  const b=new Batch();
  const seat=centre.clone().add(vec(-x*.15,-ry-.079,-z*.075));
  const elbow=seat.clone().multiplyScalar(.49+.103*sin(4*index));
  elbow.y+=.195*(rand()-.55)+.058*cos(2.1*index);
  elbow.z+=.19*(rand()-.5);
  const start=(.025+.033*rx)*(.94+.136*cos(index*2.98));
  stem(b,vec(),elbow,start,start*.73,rand,8,12);
  stem(b,elbow,seat,start*.78,start*.46,rand,7,10);

  const pivotCount=index===15?7:5;
  const shoots=Math.ceil((420*rx*rz+44)/pivotCount);
  const spacing=TAU/pivotCount;
  const spin=TAU*rand();
  for(let k=0; k<pivotCount; k++) {
    const a=k*spacing+spin;
    const fork=seat.clone().lerp(centre,.18).add(vec(rx*.46*sin(a),0,rz*.44*cos(a)));
    stem(b,seat,fork,start*.52,start*.28,rand,5,7);
    const spray=new T.Group();
    spray.name=limb.name+'_Spray_'+(k+1);
    spray.position.copy(fork);
    limb.add(spray);
    joints.push({node:spray,phase:phase+rand()*1.7,flex:.049+rand()*.042,isSpray:true});
    const wood=new Batch(), placed:LaminaPlacement[][]=LAMINAE.map(()=>[]);
    const base=centre.clone().sub(fork);

    // Split each moving spray into four or five tapered secondary veins of
    // wood. Children root on a sampled point of a real parent, never on the
    // bounding ellipsoid. Short shoots build the irregular crown skin.
    const arms:number[]=[], axes:T.Vector3[][]=[];
    const armsN=4+(index<3?1:0);
    for(let i=0;i<armsN;i++){
      const theta=a+(i/(armsN-1)-.5)*spacing*1.28+.16*(rand()-.5);
      const r=.38+.41*rand();
      const endpoint=vec(rx*sin(theta)*r,-ry*.49+ry*.28*rand(),rz*cos(theta)*r).add(base);
      arms.push(theta);
      axes.push(stem(wood,vec(),endpoint,.009+.005*rand(),.0042,rand,6,7));
    }
    for(let s=0;s<shoots;s++) {
      const angle=a+(rand()-.5)*spacing*1.27;
      const radial=pow(rand(),.67)*(.91+.089*sin(5*angle+spin));
      const dx=sin(angle)*radial, dz=cos(angle)*radial;
      const dome=sqrt(1-radial*radial);
      const h=(.36+rand()*.84)*dome-.56;
      const rng=rand();
      const end=vec(rx*dx, h*ry*(index===0?1.95:1.61)+slope*dx-.023,rz*dz).add(base);
      if(rng<.132&&index>0&&x!==0) {
        end.x-=Math.sign(x)*min(rx*.31,abs(end.x+fork.x)*.31)*(.4+3*rng);
        end.y-=.04+.039*abs(dx);
      }
      let best=0;
      for(let arm=1;arm<arms.length;arm++) if(abs(arms[arm]-angle)<abs(arms[best]-angle)) best=arm;
      const origin=along(axes[best],unit(.35+radial*.47+.27*(rng-.36)));
      const shootLength=origin.distanceTo(end);
      const shoot=stem(wood,origin,end,min(.0037,.0016+.027*shootLength),.00081,rand,4,5);
      const n=4+floor(rand()*5), startAngle=(rand()-.5)*2.8;
      const young=rand(), flutter=rand();
      const forward=end.clone().sub(origin).normalize();
      const shootAzimuth=Math.atan2(forward.x,forward.z);
      for(let i=0;i<n;i++){
        const rank=floor(i/2), ranks=Math.ceil(n/2);
        const apical=i===n-1;
        const t=apical?1:unit(.32+.57*(rank+.16*(i%2))/max(1,ranks-1)+.064*(rand()-.45));
        const at=along(shoot,apical?.992:t);
        const phi=shootAzimuth+startAngle+(apical?flutter-.4:(i%2)*Math.PI+rank*(1.08+flutter*.48))+
          (rand()-.5)*.72;
        const shootTilt=forward.y*.18;
        const up=shootTilt-.41+.77*rand()+.43*t+(apical?.35:0);
        const below=(h<-.16 || rng<.19) && !apical;
        const type=apical||young>.82&&t>.68?0:below?2:1;
        const dir=vec(sin(phi)*cos(up),sin(up),cos(phi)*cos(up));
        const width=vec(cos(phi),0,-sin(phi)).applyAxisAngle(dir,(rand()-.5)*1.44+(below?.18:0));
        const face=vec().crossVectors(dir,width);
        const L=(.073+.076*rand())*(index===0?1.23:index>10?.89:1)*(type===0?.76:1);
        const m=new T.Matrix4().makeBasis(width,face,dir)
          .scale(vec(L*(.83+.35*rand()),L*(.66+.56*rand()),L)).setPosition(at);
        const illumination=unit(.43+.64*h+.16*t+.18*dx);
        const color=new T.Color().setRGB(.61+illumination*.39,.79+illumination*.17,.54+illumination*.24);
        // Variants are reflectance multipliers in linear space; no HDR vertex
        // colors, no invalid accessor bounds in EXT_mesh_gpu_instancing.
        color.multiplyScalar((.55+.47*rand())*(index>9?.81:index===0?1.23:1));
        if(rand()<.008) color.setRGB(.92,.69,.217);
        placed[type].push({ matrix:m,color:clampTint(color) });
      }
    }
    placed.forEach((batch,type)=>{
      if(!batch.length) return;
      const leaves=new T.InstancedMesh(geometries[type],leaf,batch.length);
      leaves.name=spray.name+'_Leaves_'+type;
      batch.forEach(({matrix,color},i)=>{leaves.setMatrixAt(i,matrix);leaves.setColorAt(i,color);});
      leaves.castShadow=leaves.receiveShadow=true;
      spray.add(leaves);
    });
    attach(spray,spray.name+'_Twigs',wood,twig);

  }
  attach(limb,limb.name+'_Scaffold',b,bark);
}

// Export the same cyclic quaternions that drive the viewer. Every moving group
// rotates about its attachment, carrying its own twigs and their leaves.
function wind(root:T.Group,joints:Joint[]) {
  const duration=12, samples=144;
  const tracks=joints.map(({node,flex,phase,isSpray})=>{
    const times:number[]=[], values:number[]=[];
    const q=new T.Quaternion(), euler=new T.Euler();
    for(let j=0; j<=samples; j++) {
      const a=TAU*j/samples;
      const gust=.57+.26*sin(2*a)+.17*cos(3*a);
      const s=flex*gust;
      const flutter=isSpray?.37*sin(13*a-5*phase):0;
      euler.set(s*(.62*sin(4*a-phase)+flutter),s*.41*cos(3*a-phase),
        s*(sin(3*a-phase)+.46*sin(5*a-phase)+flutter));
      times.push(duration*j/samples);
      q.setFromEuler(euler).toArray(values,values.length);
    }
    return new T.QuaternionKeyframeTrack(node.name+'.quaternion',times,values);
  });
  const clip=new T.AnimationClip('breeze',duration,tracks);
  root.animations=[clip];
  const mixer=new T.AnimationMixer(root), action=mixer.clipAction(clip);
  const listeners=new Set<(state:string)=>void>();
  let active='idle';
  function set(state:string) {
    active=state;
    listeners.forEach(listener=>listener(active));
  }
  const controller={
    actions:[{id:clip.name,label:'Garden breeze',loop:true}],
    get active(){return active;},
    play(id:string){if(id===clip.name){action.reset().play();set(id);}},
    stop(){action.stop();set('idle');},
    subscribe(listener:(state:string)=>void) {
      listeners.add(listener);
      listener(active);
      return ()=>listeners.delete(listener);
    },
  };
  root.userData.tick=(dt:number)=>{if(active!=='idle') mixer.update(dt);};
  root.userData.sculptRuntime={animationController:controller};
}

export function createMosaicCloudTreeModel(design=DESIGN):T.Group {
  const root=new T.Group(), tree=new T.Group();
  root.name='Mosaic cloud tree';
  tree.name='Cloud-pruned tree';
  root.add(tree);
  buildPot(root,design);
  const bark=barkMaterial(), leaf=laminaMaterial();
  // Give the photographed foreground fan true close-up silhouettes. The same
  // displaced profile and atlas cover farther leaves with fewer longitudinal cuts.
  const high=LAMINAE.map((_,type)=>blade(type,true));
  const standard=LAMINAE.map((_,type)=>blade(type,false));
  const twig=bark.clone();
  twig.name='Fine woody shoots';
  twig.color.setHex(0xbca969);
  twig.normalScale.setScalar(.5);
  const trunkAt=buildLeader(tree,design,bark);
  const joints:Joint[]=[];
  design.pads.forEach((pad,i)=>growPad(i,pad,trunkAt(pad[6]),tree,joints,
    bark,twig,leaf,i===0?high:standard,random(design.seed+129*i)));
  wind(root,joints);
  return root;
}

export function installGardenLights(scene:T.Scene) {
  const key=new T.DirectionalLight(0xfff9ed,1.99);
  key.position.set(-3.1,8,3.7);
  key.target.position.set(0,2.6,0);
  key.castShadow=true;
  key.shadow.mapSize.set(1536,1536);
  Object.assign(key.shadow.camera,{left:-3.3,right:3.3,bottom:-3.3,top:3.3,near:.1,far:14});
  key.shadow.camera.updateProjectionMatrix();
  key.shadow.normalBias=.0024;
  key.shadow.bias=-.00017;
  const rim=new T.DirectionalLight(0xeceff4,1.14);
  rim.position.set(3.5,5,-4.6);
  scene.add(key,key.target,rim,new T.HemisphereLight(0xe9f2ff,0x837461,.57));
}
