// Silver Teapot procedural engraving by hoainho.
import * as THREE from 'three';

type Point = [number, number];

// Original linework after the visible composition, not a transcription of the initials.
// Each row is an editable chain of cubic control points in the front cartouche's frame.
const SCRIPT: Point[][] = [
  [[-.6,.04],[-.85,.50],[-.53,.70],[.09,.67],[.53,.65],[.73,.48],[.65,.31],[.59,.17],[.47,.11],[.29,.10]],
  [[.28,.10],[.67,.17],[.88,-.11],[.64,-.46],[.42,-.74],[.14,-.62],[.25,-.40],[.32,-.24],[.56,-.37],[.44,-.45]],
  [[.17,.51],[.19,.29],[.04,-.07],[-.04,-.30],[-.17,-.66],[-.45,-.70],[-.46,-.46],[-.46,-.32],[-.19,-.21],[-.10,-.41]],
  [[.02,.49],[-.12,.44],[-.38,.18],[-.15,.18],[-.02,.19],[.06,.37],[.02,.49]],
  [[-.37,.09],[-.24,-.26],[-.75,-.71],[-.85,-.46],[-.95,-.25],[-.73,-.19],[-.67,-.35],[-.64,-.47],[-.72,-.51],[-.77,-.41]],
  [[-.78,-.46],[-.81,-.66],[-.54,-.65],[-.32,-.51],[-.07,-.34],[.16,-.64],[.31,-.58]],
  [[-.16,.83],[-.05,.92],[.05,.82],[.16,.91]], [[-.19,.96],[-.10,.90],[.03,.91],[.15,.82]],
];

const w = 1536, h = 512;
type Texels = Uint8Array<ArrayBuffer>;
type EngravingTexels = { albedo: Texels; roughness: Texels; bump: Texels };
let texels: EngravingTexels | undefined;

function makeTexels(): EngravingTexels {
  const depth = new Uint8Array(w * h);
  const pixelX = (x: number) => (0.5 + Math.asin(x * .51 / .954) / (2 * Math.PI)) * (w - 1);
  const pixelY = (y: number) => ((.785 + y * .535 - .045) / 1.62) * (h - 1);
  function stamp(x: number, y: number, weight: number) {
    for (let j = Math.floor(y - 2); j <= y + 2; ++j) {
      for (let i = Math.floor(x - 2); i <= x + 2; ++i) {
        const d = Math.hypot(x - i, y - j);
        if (d >= 1.62) continue;
        const n = j * w + i;
        depth[n] = Math.max(depth[n], Math.round(weight * (1 - d / 1.62)));
      }
    }
  }
  function path(points: Point[], strength: number) {
    for (let p = 0; p + 3 < points.length; p += 3) {
      const a = points[p], b = points[p + 1], c = points[p + 2], d = points[p + 3];
      const steps = Math.max(12, Math.ceil(Math.hypot(d[0]-a[0],d[1]-a[1])*360));
      for (let k = 0; k <= steps; k++) {
        const s = k / steps, r = 1 - s;
        const v = (i: 0 | 1) => r**3*a[i] + 3*r*r*s*b[i] + 3*r*s*s*c[i] + s**3*d[i];
        stamp(pixelX(v(0)), pixelY(v(1)), strength * (.77 + .23 * Math.sin(Math.PI*s)));
      }
    }
  }
  for (const p of SCRIPT) path(p, 178);
  const edge = (a: number, side: number): Point => [side*(.93+.06*Math.sin(6*a))*Math.sin(a), .94*Math.cos(a)];
  for (const side of [-1, 1]) {
    for (let i = 0; i < 17; ++i) {
      const a = .23+i*.159, A = edge(a,side), B = edge(a+.155,side);
      path([A, edge(a+.055,side), edge(a+.11,side), B], 73 + 3*(i%5));
      for (const dir of [-1, 1]) {
        const shift = dir * side * (.075+.017*Math.sin(i*2.7+dir));
        const lift = .084+.027*Math.sin(i*1.7);
        path([A, [A[0]+shift*.3,A[1]+lift*.4], [A[0]+shift*.83,A[1]+lift*.27], [A[0]+shift,A[1]+lift]], 98+(i%4)*13);
      }
    }
  }
  const albedo = new Uint8Array(w*h*4), roughness = new Uint8Array(w*h*4), bump = new Uint8Array(w*h);
  for (let y=0, i=0; y<h; ++y) for (let x=0; x<w; ++x, ++i) {
    const grain = (((Math.imul(i+1,1664525) ^ Math.imul(x+111,1013904223)) >>> 22) & 255) / 255;
    const edgeAge = Math.exp(-y/15) + .75*Math.exp(-(h-y)/7);
    const mottle = .5 + .5*Math.sin(x*.062+y*.064)*Math.cos(y*.19-x*.018);
    const incision = depth[i] / 255, warmth = edgeAge * mottle;
    const light = Math.round(252 - incision*63 - grain*2 - 19*warmth), j=i*4;
    albedo[j]=light; albedo[j+1]=light-Math.round(warmth*6); albedo[j+2]=light-Math.round(warmth*13); albedo[j+3]=255;
    roughness[j]=255; roughness[j+1]=Math.round(173 + grain*12 + incision*48 + warmth*33); roughness[j+2]=255; roughness[j+3]=255;
    bump[i]=Math.round(171 + grain*5 - incision*119);
  }
  return { albedo, roughness, bump };
}

export function makeEngraving() {
  // Share only the immutable CPU image arrays, not the disposable GPU bindings.
  const { albedo, roughness, bump } = texels ??= makeTexels();
  const texture = (data: Texels, format: THREE.PixelFormat, space: THREE.ColorSpace) => {
    const t = new THREE.DataTexture(data, w, h, format);
    t.colorSpace=space; t.wrapS=THREE.RepeatWrapping;
    t.magFilter=THREE.LinearFilter; t.minFilter=THREE.LinearMipmapLinearFilter;
    t.generateMipmaps=true; t.needsUpdate=true;
    return t;
  };
  return {
    map: texture(albedo, THREE.RGBAFormat, THREE.SRGBColorSpace),
    roughnessMap: texture(roughness, THREE.RGBAFormat, THREE.NoColorSpace),
    bumpMap: texture(bump, THREE.RedFormat, THREE.NoColorSpace),
    bumpScale: .008,
  };
}
