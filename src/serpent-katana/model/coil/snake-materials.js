// The young serpent's own look: the great serpent's materials, patched so its light wells up between all the
// scales of its back, the cold air round it draws a thin edge, its mouth never opens wide, and its surface
// relief is measured at its own size.
import { V } from '../lib/math.js';
import { K } from './path-size.js';

const SKIN = new Set(['scale', 'plate', 'spine', 'horn', 'skin', 'headScale']);
const HEAD = new Set(['skin', 'headScale']);

// Every horn drawn in towards its own root: the first ring of each is where t (aS.x) starts from zero again.
export function shortenHorns(g, k) {
  const c = g.clone(), p = c.attributes.position, t = c.attributes.aS;
  const root = V(), v = V();
  let start = 0;
  // Shrink the vertices of one horn (a..b) towards the centre of its first ring.
  const shrink = (a, b) => {
    root.set(0, 0, 0);
    let n = 0;
    for (let i = a; i < b; i++) {
      if (t.getX(i) < .02) { root.add(v.fromBufferAttribute(p, i)); n++; }
    }
    root.divideScalar(n || 1);
    for (let i = a; i < b; i++) {
      v.fromBufferAttribute(p, i).sub(root).multiplyScalar(k).add(root);
      p.setXYZ(i, v.x, v.y, v.z);
    }
  };
  // A new horn starts where aS.x drops back to zero.
  for (let i = 1; i <= p.count; i++) {
    if (i === p.count || t.getX(i) < t.getX(i - 1) - .5) { shrink(start, i); start = i; }
  }
  return c;
}

// Patch every material of the great serpent's set for the young one. `own` and `lift` are the shared uniforms.
export function patchSerpentMaterials(M, own, lift) {
  for (const name of Object.keys(M)) {
    const m = M[name];
    const base = m.onBeforeCompile;
    m.onBeforeCompile = s => {
      base(s);
      s.uniforms.uTime = own;
      s.uniforms.uLift = lift;
      // Surface relief is measured at the young serpent's own size.
      const bump = 'vec3 bumpN(vec3 n,float h){';
      s.fragmentShader = s.fragmentShader.replace(bump, `uniform float uLift;vec3 bumpN(vec3 n,float h){h*=${K.toFixed(3)};`);
      // Light wells up between all the scales of its back, not only along the god's marks, and the cold air
      // round it draws a thin edge: that is what carries it when the sword is only a hand wide on a phone.
      if (name === 'scale') {
        const from = 'vGlow=smoothstep(.12,.75,k.y)*pulse(u);';
        const to = 'vGlow=(.42+.58*smoothstep(.12,.75,k.y))*smoothstep(1.,8.,u)*(1.-smoothstep(1.7,2.3,abs(a)))*(.45+.55*pulse(u));';
        s.vertexShader = s.vertexShader.replace(from, to);
      }
      if (name === 'under') {
        s.fragmentShader = s.fragmentShader.replace('(k.y*3.5+.10*back)', '(k.y*2.2+1.6*back)');
      }
      if (name === 'scale') {
        s.fragmentShader = s.fragmentShader
          .replace('pow(rim,9.)*.55*', 'pow(rim,7.)*1.9*')
          .replace('.34*pow(1.-smoothstep(-.02,.42,t),2.)', '1.5*pow(1.-smoothstep(-.02,.46,t),2.)');
      }
      // Its mouth never opens wide, so the neck is never the dark of an open throat behind it.
      if (name === 'scale' || name === 'plate') {
        s.fragmentShader = s.fragmentShader.replaceAll('vI.y', '0.');
      }
      if (name === 'under') {
        const from = 'vB=vec4(position.x,a,s.vis,s.r);';
        const to = 'vB=vec4(position.x,a,s.vis,s.r);vIn=0.;';
        s.vertexShader = s.vertexShader.replace(from, to);
      }
      if (SKIN.has(name)) {
        // A cold edge light, and a little glow from the scales themselves.
        const rim = HEAD.has(name) ? '(e_*e_*e_*.36+.004)' : 'e_*e_*e_*e_*.30';
        const to = `diffuseColor.rgb*=uLift;{float e_=1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.);totalEmissiveRadiance+=gGlow+cIce*${rim}*uRage*gOcc;}`;
        s.fragmentShader = s.fragmentShader.replace('totalEmissiveRadiance+=gGlow;', to);
      }
      if (HEAD.has(name)) {
        s.fragmentShader = s.fragmentShader.replace('diffuseColor.rgb*=uLift;', 'diffuseColor.rgb*=uLift*1.2;');
      }
    };
    m.customProgramCacheKey = () =>
      'coil-' + name;
  }
}
